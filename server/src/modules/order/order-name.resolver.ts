/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 订单域展示名称批量解析服务：站点/客户/联系人/商机/用户名称批量查询去重
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { CmsSiteEntity } from '../cms/entities/cms-site.entity'
import { CrmAccountEntity } from '../crm/entities/crm-account.entity'
import { CrmContactEntity } from '../crm/entities/crm-contact.entity'
import { CrmOpportunityEntity } from '../crm/entities/crm-opportunity.entity'
import { UserEntity } from '../system/entities/user.entity'

/** 名称解析结果映射集合 */
export interface OrderNameMaps {
  siteNames: Map<string, string>
  companyNames: Map<string, string>
  contactNames: Map<string, string>
  oppNos: Map<string, string>
  userNames: Map<string, string>
}

export interface OrderNameRefs {
  siteIds?: (string | null | undefined)[]
  accountIds?: (string | null | undefined)[]
  contactIds?: (string | null | undefined)[]
  opportunityIds?: (string | null | undefined)[]
  userIds?: (string | null | undefined)[]
}

@Injectable()
export class OrderNameResolver {
  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectRepository(CrmContactEntity)
    private readonly contactRepo: Repository<CrmContactEntity>,
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  /** 批量解析各维度展示名称（空值过滤、id 去重，逐维度并行查询） */
  async loadMaps(refs: OrderNameRefs): Promise<OrderNameMaps> {
    const uniq = (values?: (string | null | undefined)[]): string[] =>
      [...new Set((values ?? []).filter((v): v is string => !!v))]

    const [sites, accounts, contacts, opps, users] = await Promise.all([
      uniq(refs.siteIds).length
        ? this.siteRepo.find({ where: { id: In(uniq(refs.siteIds)) } })
        : Promise.resolve([]),
      uniq(refs.accountIds).length
        ? this.accountRepo.find({ where: { id: In(uniq(refs.accountIds)) } })
        : Promise.resolve([]),
      uniq(refs.contactIds).length
        ? this.contactRepo.find({ where: { id: In(uniq(refs.contactIds)) } })
        : Promise.resolve([]),
      uniq(refs.opportunityIds).length
        ? this.oppRepo.find({ where: { id: In(uniq(refs.opportunityIds)) } })
        : Promise.resolve([]),
      uniq(refs.userIds).length
        ? this.userRepo.find({ where: { id: In(uniq(refs.userIds)) } })
        : Promise.resolve([]),
    ])

    return {
      siteNames: new Map(sites.map(site => [site.id, site.name])),
      companyNames: new Map(accounts.map(account => [account.id, account.companyName])),
      contactNames: new Map(contacts.map(contact => [contact.id, contact.fullName])),
      oppNos: new Map(opps.map(opp => [opp.id, opp.oppNo])),
      userNames: new Map(users.map(user => [user.id, user.nickname])),
    }
  }
}
