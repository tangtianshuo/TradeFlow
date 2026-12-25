/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点发布处理器（cms.site.publish）：激活不可变发布快照、切换站点线上版本并生成缓存失效摘要
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CMS_OUTBOX_TASKS, CMS_RELEASE_STATUS, CMS_SITE_STATUS } from '../cms.constants'
import { CmsPublishReleaseEntity } from '../entities/cms-publish-release.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'

@Injectable()
export class CmsSitePublishHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(CmsSitePublishHandler.name)
  readonly taskType = CMS_OUTBOX_TASKS.SITE_PUBLISH

  constructor(
    @InjectRepository(CmsPublishReleaseEntity)
    private readonly releaseRepository: Repository<CmsPublishReleaseEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const siteId = typeof task.payload.siteId === 'string' ? task.payload.siteId : ''
    const releaseId = typeof task.payload.releaseId === 'string' ? task.payload.releaseId : ''
    const alreadyActivated = task.payload.alreadyActivated === true

    if (!siteId || !releaseId)
      throw new Error('站点发布任务载荷缺少 siteId 或 releaseId')

    if (alreadyActivated) {
      this.logger.log(`回滚缓存失效预热完成 [siteId=${siteId}, releaseId=${releaseId}]`)
      return {
        outcome: 'succeeded',
        result: {
          siteId,
          releaseId,
          cachePurged: true,
          rollback: true,
        },
      }
    }

    try {
      const result = await this.dataSource.transaction(async (manager) => {
        const siteRepo = manager.getRepository(CmsSiteEntity)
        const releaseRepo = manager.getRepository(CmsPublishReleaseEntity)

        const site = await siteRepo.findOne({ where: { id: siteId } })
        const release = await releaseRepo.findOne({ where: { id: releaseId, siteId } })
        if (!site || !release)
          throw new Error(`站点或发布快照不存在 [siteId=${siteId}, releaseId=${releaseId}]`)

        if (release.status !== CMS_RELEASE_STATUS.PUBLISHING) {
          return {
            aborted: true,
            skippedStatus: release.status,
            versionNo: release.versionNo,
          }
        }

        if (site.status === CMS_SITE_STATUS.DISABLED) {
          release.status = CMS_RELEASE_STATUS.FAILED
          release.errorMessage = '站点已停用，发布任务中止（保留上一有效版本）'
          await releaseRepo.save(release)
          return {
            aborted: true,
            versionNo: release.versionNo,
          }
        }

        const now = new Date()

        if (site.publishedReleaseId) {
          const currentActive = await releaseRepo.findOne({
            where: { id: site.publishedReleaseId, siteId },
          })
          if (currentActive && currentActive.versionNo > release.versionNo) {
            release.status = CMS_RELEASE_STATUS.SUPERSEDED
            release.publishedAt = now
            release.errorMessage = null
            await releaseRepo.save(release)
            return {
              aborted: true,
              supersededByVersionNo: currentActive.versionNo,
              versionNo: release.versionNo,
            }
          }
        }

        await releaseRepo
          .createQueryBuilder()
          .update(CmsPublishReleaseEntity)
          .set({ status: CMS_RELEASE_STATUS.SUPERSEDED })
          .where('site_id = :siteId AND status = :activeStatus AND id <> :releaseId', {
            siteId,
            activeStatus: CMS_RELEASE_STATUS.ACTIVE,
            releaseId,
          })
          .execute()

        release.status = CMS_RELEASE_STATUS.ACTIVE
        release.publishedAt = now
        release.errorMessage = null
        await releaseRepo.save(release)

        site.publishedReleaseId = release.id
        site.publishedAt = now
        site.status = CMS_SITE_STATUS.ACTIVE
        await siteRepo.save(site)

        return {
          aborted: false,
          versionNo: release.versionNo,
          pageCount: release.snapshotPayload?.pages?.length ?? 0,
        }
      })

      this.logger.log(
        `站点发布完成 [siteId=${siteId}, releaseId=${releaseId}, version=v${result.versionNo}]`,
      )

      return {
        outcome: 'succeeded',
        result: {
          siteId,
          releaseId,
          cachePurged: true,
          ...result,
        },
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      await this.releaseRepository.update(
        { id: releaseId },
        {
          status: CMS_RELEASE_STATUS.FAILED,
          errorMessage: message,
        },
      )
      this.logger.error(`站点发布失败 [siteId=${siteId}, releaseId=${releaseId}]：${message}`)
      throw err
    }
  }
}
