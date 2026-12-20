import type { ExecutionContext } from '@nestjs/common'
import { validate } from 'class-validator'
import type { DataSource, QueryRunner } from 'typeorm'

import { OPERATE_LOG_METADATA } from '../../../common/decorators/operate-log.decorator'
import { CreateIam1798900000000 } from '../../../migrations/1798900000000-CreateIam'
import type { PermissionService } from '../permission.service'
import { IamAdminGuard, IamController } from './iam.controller'
import { GrantDto, IdentityDto } from './iam.dto'
import { IamService } from './iam.service'

it('仅启用的全局超管可管理身份，站点管理员不可代管', async () => {
  const roles = ['admin']
  const guard = new IamAdminGuard({ getUserRoleCodes: () => Promise.resolve(roles) } as unknown as PermissionService)
  const ctx = { switchToHttp: () => ({ getRequest: () => ({ user: { id: 'employee' } }) }) } as ExecutionContext
  await expect(guard.canActivate(ctx)).rejects.toThrow('仅平台超级管理员')
  roles.push('super_admin')
  await expect(guard.canActivate(ctx)).resolves.toBe(true)
})

it.each(['link', 'unlink'] as const)('身份操作 %s 记录审计事件并隐藏身份参数', (action) => {
  const handler: unknown = Object.getOwnPropertyDescriptor(IamController.prototype, action)?.value
  if (typeof handler !== 'function')
    throw new Error('身份管理方法不存在')
  expect(Reflect.getMetadata(OPERATE_LOG_METADATA, handler))
    .toMatchObject({ module: '统一身份', omitParams: true })
})

it('拒绝不安全的签发方和平台角色', async () => {
  const identity = Object.assign(new IdentityDto(), { issuer: 'http://example.org', subject: 'a' })
  expect((await validate(identity)).map(e => e.property)).toContain('issuer')
  const grant = Object.assign(new GrantDto(), { role: 'super_admin' })
  expect((await validate(grant)).map(e => e.property)).toContain('role')
})

// Node 22.13+ 的内存数据库执行实际迁移和业务 SQL，适配 PG 参数及 UPDATE 返回格式。
const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
const integration = sqlite ? describe : describe.skip
integration('应用与站点授权关系', () => {
  let db: import('node:sqlite').DatabaseSync
  let iam: IamService
  let appId: string
  const migration = new CreateIam1798900000000()
  const query = (sql: string, values: (string | boolean)[] = []) => {
    const statement = db.prepare(sql)
    const params = Object.fromEntries(values.map((v, i) => [`$${i + 1}`, typeof v === 'boolean' ? Number(v) : v]))
    if (/^(UPDATE|DELETE)/.test(sql))
      return Promise.resolve([[], statement.run(params).changes])
    return Promise.resolve(statement.all(params))
  }
  const runner = { query } as unknown as QueryRunner
  beforeEach(async () => {
    db = new sqlite!.DatabaseSync(':memory:')
    db.exec(`PRAGMA foreign_keys = ON;
      CREATE TABLE system_users (id text PRIMARY KEY, status boolean, is_ai boolean, deleted_at text);
      CREATE TABLE cms_site (id text PRIMARY KEY, name text, status integer, deleted_at text);
      INSERT INTO system_users VALUES ('u',true,false,NULL),('v',true,false,NULL),('ai',true,true,NULL);
      INSERT INTO cms_site VALUES ('a','站点甲',1,NULL),('b','站点乙',1,NULL);`)
    await migration.up(runner)
    iam = new IamService({ query } as unknown as DataSource)
    appId = await iam.register({ code: 'cms', clientId: 'client', name: '后台' })
    for (const siteId of ['a', 'b'])
      await iam.bindSite({ appId, siteId })
  })
  afterEach(() => db.close())

  it('应用默认关闭，角色按员工、应用和站点隔离，撤权立即生效', async () => {
    const key = { appId, userId: 'u', siteId: 'a' }
    await iam.grant({ ...key, role: 'admin' })
    await iam.grant({ ...key, siteId: 'b', role: 'viewer' })
    expect(await iam.mine('u')).toEqual([])
    await iam.setStatus({ appId, enabled: true })
    expect(await iam.requireRole('u', 'client', 'a')).toBe('admin')
    expect(await iam.requireRole('u', 'client', 'b')).toBe('viewer')
    const other = await iam.register({ code: 'other', clientId: 'other', name: '另一个后台' })
    await iam.bindSite({ appId: other, siteId: 'a' })
    await iam.setStatus({ appId: other, enabled: true })
    await expect(iam.requireRole('u', 'other', 'a')).rejects.toThrow()
    expect(await iam.mine('v')).toEqual([])
    await iam.grant({ ...key, role: 'editor' })
    expect(await iam.requireRole('u', 'client', 'a')).toBe('editor')
    await iam.revoke(key)
    await expect(iam.requireRole('u', 'client', 'a')).rejects.toThrow()
    expect(await iam.mine('u')).toHaveLength(1)
    await iam.setStatus({ appId, enabled: false })
    expect(await iam.mine('u')).toEqual([])
  })

  it('解除关联清除授权，重绑不恢复', async () => {
    const key = { appId, siteId: 'a', userId: 'u', role: 'admin' } as const
    await iam.grant(key)
    await iam.unbindSite(key)
    await expect(iam.grant(key)).rejects.toThrow()
    await iam.bindSite(key)
    expect((await iam.applications()).grants).toEqual([])
    await migration.down(runner)
    await migration.up(runner)
    expect((await iam.applications()).applications).toEqual([])
  })

  it('禁止覆盖身份及跨签发方匹配，解绑精确到员工', async () => {
    const id = { issuer: 'https://login.example.org', subject: '123', userId: 'u' }
    await iam.link(id)
    await iam.link(id)
    await expect(iam.link({ ...id, userId: 'v' })).rejects.toThrow()
    await expect(iam.link({ ...id, subject: '456' })).rejects.toThrow()
    await iam.unlink({ ...id, userId: 'v' })
    expect(await iam.resolveIdentity(id.issuer, '123')).toBe('u')
    expect(await iam.resolveIdentity('other', '123')).toBeNull()
    await iam.unlink(id)
    expect(await iam.resolveIdentity(id.issuer, '123')).toBeNull()
  })

  it('禁用站点或员工立即失权，AI 账号不可绑定', async () => {
    const key = { appId, userId: 'u', siteId: 'a', role: 'editor' } as const
    await expect(iam.grant({ ...key, userId: 'ai' })).rejects.toThrow()
    await iam.setStatus({ appId, enabled: true })
    await iam.grant(key)
    db.exec('UPDATE cms_site SET status = 2')
    expect(await iam.mine('u')).toEqual([])
    db.exec('UPDATE cms_site SET status = 1; UPDATE system_users SET status = false')
    expect(await iam.mine('u')).toEqual([])
  })
})
