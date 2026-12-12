/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Outbox 全局模块：向 API 进程与 Worker 进程统一导出 OutboxService，不启动轮询循环
 */
import { Global, Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { OutboxTaskEntity } from './entities/outbox-task.entity'
import { OutboxService } from './outbox.service'

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([OutboxTaskEntity])],
  providers: [OutboxService],
  exports: [OutboxService, TypeOrmModule],
})
export class OutboxModule {}
