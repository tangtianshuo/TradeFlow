/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 独立站应用、员工身份映射和站点授权
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateIam1798900000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE system_applications (
      id uuid PRIMARY KEY,
      code varchar(64) NOT NULL UNIQUE,
      name varchar(120) NOT NULL,
      client_id varchar(128) NOT NULL UNIQUE,
      enabled boolean NOT NULL DEFAULT false
    )`)
    await db.query(`CREATE TABLE system_user_identities (
      issuer varchar(512) NOT NULL,
      subject varchar(255) NOT NULL,
      user_id uuid NOT NULL REFERENCES system_users(id),
      PRIMARY KEY (issuer, subject),
      UNIQUE (user_id, issuer)
    )`)
    await db.query(`CREATE TABLE system_application_sites (
      app_id uuid NOT NULL REFERENCES system_applications(id),
      site_id uuid NOT NULL REFERENCES cms_site(id),
      PRIMARY KEY (app_id, site_id)
    )`)
    await db.query(`CREATE TABLE system_user_app_roles (
      user_id uuid NOT NULL REFERENCES system_users(id),
      app_id uuid NOT NULL,
      site_id uuid NOT NULL,
      role varchar(16) NOT NULL CHECK (role IN ('viewer','editor','admin')),
      PRIMARY KEY (user_id, app_id, site_id),
      FOREIGN KEY (app_id, site_id) REFERENCES system_application_sites(app_id, site_id) ON DELETE CASCADE
    )`)
    await db.query('CREATE INDEX idx_iam_app_site ON system_user_app_roles(app_id, site_id)')
  }

  async down(db: QueryRunner) {
    for (const table of ['system_user_app_roles', 'system_application_sites', 'system_user_identities', 'system_applications'])
      await db.query(`DROP TABLE ${table}`)
  }
}
