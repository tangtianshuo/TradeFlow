/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 外部身份映射、独立站授权管理及实时访问判定
 */
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'

import type { ApplicationDto, ApplicationStatusDto, GrantDto, GrantKeyDto, IdentityDto, SiteDto } from './iam.dto'

type ActiveGrant = SiteDto & { code: string, name: string, siteName: string, role: GrantDto['role'] }

const activeEmployee = 'u.deleted_at IS NULL AND u.status = true AND u.is_ai = false'
const effectiveGrants = `SELECT a.id AS "appId", a.code, a.name, s.id AS "siteId", s.name AS "siteName", g.role
  FROM system_user_app_roles g
  JOIN system_users u ON u.id = g.user_id
  JOIN system_applications a ON a.id = g.app_id
  JOIN cms_site s ON s.id = g.site_id
  WHERE ${activeEmployee} AND a.enabled = true AND s.deleted_at IS NULL AND s.status = 1`

@Injectable()
export class IamService {
  constructor(private readonly db: DataSource) {}

  async applications() {
    const applications = await this.db.query<(ApplicationDto & { id: string, enabled: boolean })[]>('SELECT id, code, name, client_id AS "clientId", enabled FROM system_applications ORDER BY code')
    const sites = await this.db.query<SiteDto[]>('SELECT app_id AS "appId", site_id AS "siteId" FROM system_application_sites')
    const grants = await this.db.query<GrantDto[]>('SELECT user_id AS "userId", app_id AS "appId", site_id AS "siteId", role FROM system_user_app_roles')
    return { applications, sites, grants }
  }

  async register({ code, name, clientId }: ApplicationDto) {
    const id = randomUUID()
    const rows = await this.db.query<unknown[]>(`INSERT INTO system_applications (id, code, name, client_id)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`, [id, code, name.trim(), clientId])
    if (!rows.length)
      throw new ConflictException('应用标识或客户端已注册')
    return id
  }

  async setStatus({ appId, enabled }: ApplicationStatusDto) {
    const [, count] = await this.db.query<[unknown[], number]>('UPDATE system_applications SET enabled = $2 WHERE id = $1', [appId, enabled])
    if (!count)
      throw new NotFoundException('应用不存在')
  }

  async bindSite({ appId, siteId }: SiteDto) {
    const rows = await this.db.query<unknown[]>(`INSERT INTO system_application_sites (app_id, site_id)
      SELECT a.id, s.id FROM system_applications a CROSS JOIN cms_site s
      WHERE a.id = $1 AND s.id = $2 AND s.deleted_at IS NULL
      ON CONFLICT (app_id, site_id) DO UPDATE SET site_id = excluded.site_id RETURNING site_id`, [appId, siteId])
    if (!rows.length)
      throw new NotFoundException('应用或站点不存在')
  }

  async unbindSite({ appId, siteId }: SiteDto) {
    await this.db.query('DELETE FROM system_application_sites WHERE app_id = $1 AND site_id = $2', [appId, siteId])
  }

  async grant({ userId, appId, siteId, role }: GrantDto) {
    const rows = await this.db.query<unknown[]>(`INSERT INTO system_user_app_roles (user_id, app_id, site_id, role)
      SELECT u.id, b.app_id, b.site_id, $4 FROM system_application_sites b
      JOIN cms_site s ON s.id = b.site_id CROSS JOIN system_users u
      WHERE u.id = $1 AND b.app_id = $2 AND b.site_id = $3 AND s.deleted_at IS NULL AND ${activeEmployee}
      ON CONFLICT (user_id, app_id, site_id) DO UPDATE SET role = excluded.role RETURNING role`, [userId, appId, siteId, role])
    if (!rows.length)
      throw new NotFoundException('员工不可用或应用未绑定该站点')
  }

  async revoke({ userId, appId, siteId }: GrantKeyDto) {
    await this.db.query('DELETE FROM system_user_app_roles WHERE user_id = $1 AND app_id = $2 AND site_id = $3', [userId, appId, siteId])
  }

  async link({ issuer, subject, userId }: IdentityDto) {
    const rows = await this.db.query<unknown[]>(`INSERT INTO system_user_identities (issuer, subject, user_id)
      SELECT $1, $2, u.id FROM system_users u WHERE u.id = $3 AND ${activeEmployee}
      ON CONFLICT DO NOTHING RETURNING user_id`, [issuer, subject, userId])
    if (!rows.length && await this.resolveIdentity(issuer, subject) !== userId)
      throw new ConflictException('身份已绑定或员工不可用')
  }

  async unlink({ issuer, subject, userId }: IdentityDto) {
    await this.db.query('DELETE FROM system_user_identities WHERE issuer = $1 AND subject = $2 AND user_id = $3', [issuer, subject, userId])
  }

  /** 仅接受认证模块已验证的签发方和主体。 */
  async resolveIdentity(issuer: string, subject: string): Promise<string | null> {
    const [row] = await this.db.query<{ id: string }[]>(`SELECT u.id FROM system_user_identities i JOIN system_users u ON u.id = i.user_id
      WHERE i.issuer = $1 AND i.subject = $2 AND ${activeEmployee}`, [issuer, subject])
    return row?.id ?? null
  }

  mine(userId: string) {
    return this.db.query<ActiveGrant[]>(`${effectiveGrants} AND u.id = $1 ORDER BY a.code, s.id`, [userId])
  }

  async requireRole(userId: string, clientId: string, siteId: string): Promise<GrantDto['role']> {
    const [row] = await this.db.query<ActiveGrant[]>(`${effectiveGrants} AND u.id = $1 AND a.client_id = $2 AND s.id = $3`, [userId, clientId, siteId])
    if (!row)
      throw new ForbiddenException('无站点访问权限')
    return row.role
  }
}
