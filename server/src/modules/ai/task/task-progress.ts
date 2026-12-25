import type { EntityManager } from 'typeorm'

import type { OutboxService } from '../../../worker/outbox.service'
import {
  AI_APPROVAL_KIND_CODE_EXEC, AI_APPROVAL_STATUS, AI_MESSAGE_CONTENT_TYPE, AI_MESSAGE_SENDER,
  AI_OUTBOX_TASKS, AI_TASK_RUN_KEY_PREFIX, AI_TASK_STATUS,
} from '../ai.constants'
import { writeMessage } from '../chat/write-message'
import type { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { notifyStream } from '../stream/ai-stream.service'

const settled = new Set<number>([AI_TASK_STATUS.COMPLETED, AI_TASK_STATUS.FAILED, AI_TASK_STATUS.CANCELLED])

/** 与子任务终态同事务，先锁父任务再读兄弟状态，防止同时撤单和完成漏掉汇总。 */
export async function advancePlan(manager: EntityManager, outbox: OutboxService, child: AiTaskEntity) {
  if (!child.parentTaskId || !settled.has(child.status))
    return
  const repo = manager.getRepository(AiTaskEntity)
  const parent = await repo.findOne({ where: { id: child.parentTaskId }, lock: { mode: 'pessimistic_write' } })
  if (parent?.status !== AI_TASK_STATUS.RUNNING)
    return
  const siblings = await repo.find({ where: { parentTaskId: parent.id }, order: { planOrder: 'ASC' } })
  const next = siblings.find(item => !settled.has(item.status))
  if (next && next.status !== AI_TASK_STATUS.DRAFT)
    return
  const taskId = next?.id ?? parent.id
  const action = next ? 'run' : 'orchestrate'
  await outbox.enqueue({
    taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
    idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${taskId}:${action}`,
    connectionKey: `ai-worker:${parent.workerId}`,
    payload: { taskId, action },
  }, manager)
}

export async function publishTaskState(manager: EntityManager, task: AiTaskEntity, approval?: AiApprovalEntity) {
  const worker = await manager.getRepository(AiWorkerEntity).findOne({ where: { id: task.workerId } })
  if (!worker)
    return
  const pending = task.status === AI_TASK_STATUS.AWAITING_APPROVAL
  const script = approval?.actionSnapshot.kind === AI_APPROVAL_KIND_CODE_EXEC
  const labels: Record<number, string> = {
    [AI_TASK_STATUS.AWAITING_APPROVAL]: script ? '脚本待审批' : '产出待审批',
    [AI_TASK_STATUS.RUNNING]: script ? '脚本已批准，恢复执行' : '等待子任务完成',
    [AI_TASK_STATUS.COMPLETED]: '已完成',
    [AI_TASK_STATUS.FAILED]: '已失败',
    [AI_TASK_STATUS.CANCELLED]: approval?.status === AI_APPROVAL_STATUS.EXPIRED
      ? '审批已过期，已取消'
      : approval?.status === AI_APPROVAL_STATUS.REJECTED ? '审批已拒绝，已取消' : '已取消',
  }
  const summary = `${worker.name} · ${task.title}（${labels[task.status]}）`
  await notifyStream(manager, worker.ownerUserId, {
    type: pending ? 'approval.pending' : 'task.changed',
    taskId: task.id,
    conversationId: task.conversationId ?? undefined,
    status: task.status,
    stepCount: task.stepCount,
    summary,
  })
  if (!task.conversationId)
    return
  const completed = task.status === AI_TASK_STATUS.COMPLETED
  const card = pending && approval
  await writeMessage(manager, task.conversationId, {
    senderType: completed ? AI_MESSAGE_SENDER.WORKER : AI_MESSAGE_SENDER.SYSTEM,
    senderId: completed ? worker.id : null,
    contentType: card ? AI_MESSAGE_CONTENT_TYPE.APPROVAL : completed ? AI_MESSAGE_CONTENT_TYPE.TEXT : AI_MESSAGE_CONTENT_TYPE.NOTICE,
    taskRef: task.id,
    content: card
      ? { text: `${worker.name} · ${task.title}`, approvalId: card.id, kind: card.actionSnapshot.kind,
          resultSummary: script ? null : card.actionSnapshot.resultSummary }
      : { text: [summary, task.resultSummary ?? task.lastError].filter(Boolean).join('\n') },
  })
}
