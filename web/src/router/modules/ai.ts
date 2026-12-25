/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工路由模块：智能对话工作台、员工管理、任务中心、任务详情（hidden）、凭据保管库与技能管理
 */
import type { RouteRecordRaw } from 'vue-router'

export const aiRoutes: RouteRecordRaw[] = [
  {
    path: 'ai',
    name: 'Ai',
    redirect: '/ai/workbench',
    meta: { title: 'AI员工', icon: 'ai' },
    children: [
      {
        path: 'workbench',
        name: 'AiWorkbench',
        component: () => import('@/views/ai/workbench/index.vue'),
        meta: { title: '智能对话工作台', icon: 'ai', permission: 'ai:chat:query', keepAlive: true },
      },
      {
        path: 'worker',
        name: 'AiWorker',
        component: () => import('@/views/ai/worker/index.vue'),
        meta: { title: '员工管理', icon: 'ai', permission: 'ai:worker:query', keepAlive: true },
      },
      {
        path: 'task',
        name: 'AiTask',
        component: () => import('@/views/ai/task/index.vue'),
        meta: { title: '任务中心', icon: 'ai', permission: 'ai:task:query', keepAlive: true },
      },
      {
        path: 'task/:id',
        name: 'AiTaskDetail',
        component: () => import('@/views/ai/task/detail.vue'),
        meta: { title: '任务详情', icon: 'ai', permission: 'ai:task:query', hidden: true },
      },
      {
        path: 'credential',
        name: 'AiCredential',
        component: () => import('@/views/ai/credential/index.vue'),
        meta: { title: '凭据管理', icon: 'ai', permission: 'ai:credential:manage', keepAlive: true },
      },
      {
        path: 'skill',
        name: 'AiSkill',
        component: () => import('@/views/ai/skill/index.vue'),
        meta: { title: '技能管理', icon: 'ai', permission: 'ai:chat:query', keepAlive: true },
      },
    ],
  },
]
