/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立 Worker 根模块与进程模块：共享配置、数据库、加密、存储与 Outbox 能力，不开启 HTTP 监听
 */
import { Logger, Module } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { TypeOrmModule } from '@nestjs/typeorm'
import type { DataSourceOptions } from 'typeorm'

import { OutboxModule } from './outbox.module'
import { WorkerHandlerRegistry } from './worker-handler.registry'
import { WorkerRunner } from './worker.runner'
import { CryptoModule } from '../common/crypto/crypto.module'
import { SnakeNamingStrategy } from '../common/orm/snake-naming.strategy'
import { StorageModule } from '../common/storage/storage.module'
import { AuditSubscriber } from '../common/subscribers/audit.subscriber'
import configuration from '../config/configuration'

@Module({
  imports: [OutboxModule],
  providers: [WorkerHandlerRegistry, WorkerRunner],
  exports: [WorkerHandlerRegistry, WorkerRunner],
})
export class WorkerModule {}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [configuration],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const isProduction = configService.get<string>('env') === 'production'
        const synchronizeRequested = configService.get<boolean>('database.synchronize')
        if (isProduction && synchronizeRequested) {
          new Logger('WorkerAppModule').warn('生产环境已强制关闭 DB_SYNC，请使用 migration:run')
        }
        return {
          type: configService.get<DataSourceOptions['type']>('database.type') ?? 'postgres',
          host: configService.get<string>('database.host'),
          port: configService.get<number>('database.port'),
          username: configService.get<string>('database.username'),
          password: configService.get<string>('database.password'),
          database: configService.get<string>('database.database'),
          autoLoadEntities: true,
          synchronize: !isProduction && (synchronizeRequested ?? false),
          namingStrategy: new SnakeNamingStrategy(),
          subscribers: [AuditSubscriber],
        } as DataSourceOptions
      },
    }),
    CryptoModule,
    StorageModule,
    WorkerModule,
  ],
})
export class WorkerAppModule {}
