/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立 Worker 进程入口：初始化 Nest ApplicationContext 并启动 Outbox 轮询消费
 */
import 'reflect-metadata'

import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'

import { OutboxSchedulerService } from './outbox.scheduler'
import { WorkerAppModule } from './worker.module'
import { WorkerRunner } from './worker.runner'

async function bootstrapWorker() {
  const app = await NestFactory.createApplicationContext(WorkerAppModule)
  app.enableShutdownHooks()

  const runner = app.get(WorkerRunner)
  runner.start()

  // 周期任务调度：SLA 扫描、补货提醒、应收逾期、GSC 同步与邮箱自动收信
  const scheduler = app.get(OutboxSchedulerService)
  scheduler.start()

  const logger = new Logger('BootstrapWorker')
  logger.log(`TradeFlow Worker 已启动（workerId=${runner.workerId}）`)
}

void bootstrapWorker()
