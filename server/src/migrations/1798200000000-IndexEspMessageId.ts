import type { MigrationInterface, QueryRunner } from 'typeorm'

export class IndexEspMessageId1798200000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`CREATE INDEX idx_mail_esp_event_message
      ON mail_esp_webhook_event (provider_code, btrim(raw_payload ->> 'message_id'))
      WHERE deleted_at IS NULL`)
  }

  async down(runner: QueryRunner) {
    await runner.query('DROP INDEX idx_mail_esp_event_message')
  }
}
