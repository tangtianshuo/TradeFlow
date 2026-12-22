import { describe, expect, it } from '@jest/globals'
import 'reflect-metadata'

import { WorkerModule } from './worker.module'
import { CmsModule } from '../modules/cms/cms.module'
import { CmsSitePublishHandler } from '../modules/cms/publish/site-publish.handler'
import { CmsDomainVerifyHandler } from '../modules/cms/site/domain-verify.handler'
import { CrmModule } from '../modules/crm/crm.module'
import { CrmDeliveryAfterSalesHandler } from '../modules/crm/lifecycle/delivery-after-sales.handler'
import { CrmRecommendationDispatchHandler } from '../modules/crm/lifecycle/recommendation-dispatch.handler'
import { CrmRecommendationScanDueHandler } from '../modules/crm/lifecycle/recommendation-scan-due.handler'
import { CrmAttachmentScanHandler } from '../modules/crm/routing/attachment-scan.handler'
import { CrmSlaCheckHandler } from '../modules/crm/routing/sla-check.handler'
import { GrowthAiGenerateHandler } from '../modules/growth/ai/ai-generate.handler'
import { GrowthBoardSyncHandler } from '../modules/growth/board/board-sync.handler'
import { GrowthModule } from '../modules/growth/growth.module'
import { GrowthGscSyncHandler } from '../modules/growth/gsc/gsc-sync.handler'
import { FollowWriter } from '../modules/growth/prospect/follow-writer'
import { HunterService } from '../modules/growth/prospect/hunter.service'
import { ProspectHandler } from '../modules/growth/prospect/prospect.handler'
import { MailEspBatchSendHandler } from '../modules/mail/delivery/esp-batch-send.handler'
import { MailSmtpSendHandler } from '../modules/mail/delivery/smtp-send.handler'
import { MailImapSyncHandler } from '../modules/mail/inbound/imap-sync.handler'
import { MailIntakeRetryHandler } from '../modules/mail/inbound/intake-retry.handler'
import { MailModule } from '../modules/mail/mail.module'
import { NotificationModule } from '../modules/notification/notification.module'
import { NotificationWecomSendHandler } from '../modules/notification/wecom-send.handler'
import { OrderReceivableOverdueHandler } from '../modules/order/finance/receivable-overdue.handler'
import { OrderModule } from '../modules/order/order.module'
import { OrderQuoteMailSendHandler } from '../modules/order/quote/quote-mail-send.handler'
import { PimMediaFetchHandler } from '../modules/pim/media/media-fetch.handler'
import { PimModule } from '../modules/pim/pim.module'

describe('WorkerModule 装配契约', () => {
  // WorkerModule 构造器逐个注入的业务 Outbox 处理器 → 宿主业务模块
  const HANDLER_HOSTS: [unknown, object][] = [
    [PimMediaFetchHandler, PimModule],
    [CmsDomainVerifyHandler, CmsModule],
    [CmsSitePublishHandler, CmsModule],
    [FollowWriter, GrowthModule],
    [HunterService, GrowthModule],
    [ProspectHandler, GrowthModule],
    [GrowthAiGenerateHandler, GrowthModule],
    [GrowthGscSyncHandler, GrowthModule],
    [GrowthBoardSyncHandler, GrowthModule],
    [CrmAttachmentScanHandler, CrmModule],
    [CrmSlaCheckHandler, CrmModule],
    [CrmDeliveryAfterSalesHandler, CrmModule],
    [CrmRecommendationDispatchHandler, CrmModule],
    [CrmRecommendationScanDueHandler, CrmModule],
    [NotificationWecomSendHandler, NotificationModule],
    [MailImapSyncHandler, MailModule],
    [MailIntakeRetryHandler, MailModule],
    [MailSmtpSendHandler, MailModule],
    [MailEspBatchSendHandler, MailModule],
    [OrderReceivableOverdueHandler, OrderModule],
    [OrderQuoteMailSendHandler, OrderModule],
  ]

  it('每个 Worker 注入的处理器必须由宿主业务模块 export（漏 export 时 worker 进程启动即崩）', () => {
    // 回归守护：OrderModule 未 export 两个 order 处理器时，上海生产 worker 容器曾陷入 DI 崩溃重启循环
    // （worker 入口不经 AppModule 装配，server e2e 无法覆盖，只能靠本契约在单测层拦住）
    for (const [handler, hostModule] of HANDLER_HOSTS) {
      const exported = (Reflect.getMetadata('exports', hostModule) ?? []) as unknown[]
      expect(exported).toContain(handler)
    }
  })

  it('宿主模块清单应与 WorkerModule imports 的业务模块集合一致（防新增 handler 领错宿主）', () => {
    const imports = (Reflect.getMetadata('imports', WorkerModule) ?? []) as unknown[]
    const hostModules = HANDLER_HOSTS.map(([, host]) => host)
    for (const host of hostModules) {
      expect(imports).toContain(host)
    }
  })
})
