/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工（ai）模块装配：注册实体、权限点，导出 Outbox 处理器供 worker 进程登记
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { AiApprovalController } from './approval/approval.controller'
import { AiApprovalService } from './approval/approval.service'
import { AiAttachmentController } from './attachment/ai-attachment.controller'
import { AiAttachmentService } from './attachment/ai-attachment.service'
import { AiChatController } from './chat/chat.controller'
import { AiChatService } from './chat/chat.service'
import { AiCredentialController } from './credential/credential.controller'
import { AiCredentialService } from './credential/credential.service'
import { CrmAiTriagePortService } from './crm-ai-triage-port.service'
import { AiApprovalEntity } from './entities/ai-approval.entity'
import { AiConversationMemberEntity } from './entities/ai-conversation-member.entity'
import { AiConversationEntity } from './entities/ai-conversation.entity'
import { AiCredentialEntity } from './entities/ai-credential.entity'
import { AiMessageEntity } from './entities/ai-message.entity'
import { AiMonthlyUsageEntity } from './entities/ai-monthly-usage.entity'
import { AiSkillEntity } from './entities/ai-skill.entity'
import { AiTaskEventEntity } from './entities/ai-task-event.entity'
import { AiTaskEntity } from './entities/ai-task.entity'
import { AiWorkerSkillEntity } from './entities/ai-worker-skill.entity'
import { AiWorkerEntity } from './entities/ai-worker.entity'
import { AgentLoopService } from './executor/agent-loop.service'
import { AiBudgetService } from './executor/ai-budget.service'
import { AiOrchestratorService } from './executor/ai-orchestrator.service'
import { AiTaskDispatchHandler } from './executor/ai-task-dispatch.handler'
import { AiToolRegistry } from './executor/ai-tool.registry'
import { LightChatService } from './executor/light-chat.service'
import { AiSandboxClient } from './executor/sandbox/sandbox.client'
import { McpController } from './mcp/mcp.controller'
import { McpService } from './mcp/mcp.service'
import { AI_MODULE_NAME, AI_PERMISSIONS } from './permissions'
import { NotificationModule } from '../notification/notification.module'
import { DeepseekClient } from './executor/deepseek.client'
import { RouterAgentService } from './executor/router-agent.service'
import { AiSkillController } from './skill/ai-skill.controller'
import { AiSkillService } from './skill/ai-skill.service'
import { AiStreamController } from './stream/ai-stream.controller'
import { AiStreamService } from './stream/ai-stream.service'
import { AiTaskController } from './task/task.controller'
import { AiTaskService } from './task/task.service'
import { AiWorkerController } from './worker/worker.controller'
import { AiWorkerService } from './worker/worker.service'
import { OutboxTaskEntity } from '../../worker/entities/outbox-task.entity'
import { CmsModule } from '../cms/cms.module'
import { CmsSiteEntity } from '../cms/entities/cms-site.entity'
import { CrmAiTriagePortRegistry } from '../crm/crm-ports.registry'
import { CrmModule } from '../crm/crm.module'
import { CrmAccountEntity } from '../crm/entities/crm-account.entity'
import { CrmContactEntity } from '../crm/entities/crm-contact.entity'
import { CrmInquiryAttachmentEntity } from '../crm/entities/crm-inquiry-attachment.entity'
import { CrmInquiryItemEntity } from '../crm/entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../crm/entities/crm-opportunity.entity'
import { CrmSiteIntakePolicyEntity } from '../crm/entities/crm-site-intake-policy.entity'
import { CrmTodoEntity } from '../crm/entities/crm-todo.entity'
import { GrowthAiProviderEntity } from '../growth/entities/growth-ai-provider.entity'
import { ProspectEvidence } from '../growth/prospect/prospect.entity'
import { OrderSalesOrderEntity } from '../order/entities/order-sales-order.entity'
import { PimProductEntity } from '../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../pim/entities/pim-sku.entity'
import { PimModule } from '../pim/pim.module'
import { RolePermissionEntity } from '../system/entities/role-permission.entity'
import { RoleEntity } from '../system/entities/role.entity'
import { UserRoleEntity } from '../system/entities/user-role.entity'
import { UserEntity } from '../system/entities/user.entity'
import { PermissionRegistry } from '../system/permissions'

const AI_ENTITIES = [
  AiWorkerEntity,
  AiTaskEntity,
  AiTaskEventEntity,
  AiApprovalEntity,
  AiCredentialEntity,
  AiConversationEntity,
  AiConversationMemberEntity,
  AiMessageEntity,
  AiSkillEntity,
  AiWorkerSkillEntity,
  AiMonthlyUsageEntity,
  // 服务账号联动：system 用户 / 角色域实体（写入侧）
  UserEntity,
  RoleEntity,
  RolePermissionEntity,
  UserRoleEntity,
  // 内置工具依赖的业务实体仓储
  GrowthAiProviderEntity,
  ProspectEvidence,
  OrderSalesOrderEntity,
  CrmAccountEntity,
  CrmContactEntity,
  CrmInquiryEntity,
  CrmInquiryItemEntity,
  CrmInquiryAttachmentEntity,
  CrmOpportunityEntity,
  CrmTodoEntity,
  CrmSiteIntakePolicyEntity,
  PimProductEntity,
  PimSkuEntity,
  PimSiteProductEntity,
  CmsSiteEntity,
  OutboxTaskEntity,
]

@Module({
  imports: [NotificationModule, PimModule, CmsModule, CrmModule, TypeOrmModule.forFeature(AI_ENTITIES)],
  controllers: [
    AiWorkerController,
    AiTaskController,
    AiApprovalController,
    AiCredentialController,
    AiChatController,
    AiAttachmentController,
    AiStreamController,
    AiSkillController,
    McpController,
  ],
  providers: [
    AiWorkerService,
    AiChatService,
    AiAttachmentService,
    AiSkillService,
    AiTaskService,
    AiApprovalService,
    AiCredentialService,
    AiToolRegistry,
    McpService,
    DeepseekClient,
    AiSandboxClient,
    AgentLoopService,
    AiBudgetService,
    AiOrchestratorService,
    LightChatService,
    RouterAgentService,
    AiStreamService,
    AiTaskDispatchHandler,
    CrmAiTriagePortService,
  ],
  // Outbox 处理器由 WorkerModule 注入登记（见 worker.module.spec 的装配契约守护）
  exports: [AiTaskDispatchHandler, AiTaskService, CrmAiTriagePortService],
})
export class AiModule implements OnModuleInit {
  constructor(
    private readonly crmAiTriagePortService: CrmAiTriagePortService,
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
    @Optional()
    private readonly crmAiTriagePortRegistry?: CrmAiTriagePortRegistry,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: AI_MODULE_NAME,
        points: AI_PERMISSIONS,
      })
    }

    if (this.crmAiTriagePortRegistry && !this.crmAiTriagePortRegistry.hasPort()) {
      this.crmAiTriagePortRegistry.register(this.crmAiTriagePortService)
    }
  }
}
