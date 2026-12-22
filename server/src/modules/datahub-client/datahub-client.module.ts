/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: NovaDataHub 开放网关客户端模块：无库依赖的纯集成层，消费方（获客 / AI worker）按需引入
 */
import { Module } from '@nestjs/common'

import { DatahubClientService } from './datahub-client.service'

@Module({
  providers: [DatahubClientService],
  exports: [DatahubClientService],
})
export class DatahubClientModule {}
