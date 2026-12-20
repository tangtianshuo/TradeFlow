import { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateAiChatTables1797500000000 implements MigrationInterface {
  name = 'CreateAiChatTables1797500000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // AI 会话
    await queryRunner.query(`CREATE TABLE "ai_conversations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "type" smallint NOT NULL DEFAULT '1', "title" character varying(120) NOT NULL, "owner_user_id" uuid NOT NULL, "last_message_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_ai_conversations_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE INDEX "idx_ai_conversations_owner_time" ON "ai_conversations" ("owner_user_id", "last_message_at") `)
    // AI 会话成员
    await queryRunner.query(`CREATE TABLE "ai_conversation_members" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "conversation_id" uuid NOT NULL, "member_type" smallint NOT NULL, "member_id" uuid NOT NULL, CONSTRAINT "PK_ai_conversation_members_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_ai_conversation_member" ON "ai_conversation_members" ("conversation_id", "member_type", "member_id") WHERE deleted_at IS NULL`)
    // AI 会话消息
    await queryRunner.query(`CREATE TABLE "ai_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "conversation_id" uuid NOT NULL, "seq" integer NOT NULL, "sender_type" smallint NOT NULL, "sender_id" uuid, "content_type" smallint NOT NULL DEFAULT '0', "content" jsonb NOT NULL DEFAULT '{}'::jsonb, "task_ref" uuid, "token_input" integer NOT NULL DEFAULT '0', "token_output" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_ai_messages_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_ai_messages_conversation_seq" ON "ai_messages" ("conversation_id", "seq")`)
    // 任务来源会话回填
    await queryRunner.query(`ALTER TABLE "ai_tasks" ADD "conversation_id" uuid`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ai_tasks" DROP COLUMN "conversation_id"`)
    await queryRunner.query(`DROP INDEX "public"."uk_ai_messages_conversation_seq"`)
    await queryRunner.query(`DROP TABLE "ai_messages"`)
    await queryRunner.query(`DROP INDEX "public"."uk_ai_conversation_member"`)
    await queryRunner.query(`DROP TABLE "ai_conversation_members"`)
    await queryRunner.query(`DROP INDEX "public"."idx_ai_conversations_owner_time"`)
    await queryRunner.query(`DROP TABLE "ai_conversations"`)
  }
}
