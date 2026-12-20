import { MigrationInterface, QueryRunner } from 'typeorm'

// 内置技能模板固定 id（段位 …0901 起，见 docs/AI员工/AI员工整体方案设计.md §5）
const SKILL_INQUIRY = '00000000-0000-4000-8000-000000000901'
const SKILL_FOLLOWUP = '00000000-0000-4000-8000-000000000902'
const SKILL_WEEKLY = '00000000-0000-4000-8000-000000000903'

const INQUIRY_INSTRUCTIONS = [
  '你正在执行「询盘回复起草」技能：',
  '1. 先用 lookup_customers / lookup_inquiries / search_products 查证客户与商品事实，禁止编造规格与价格；',
  '2. 草稿用英文，结构：致谢 → 需求确认 → 商品要点（引用真实商品编码与品牌）→ 报价与 MOQ（缺数据标注 [TBC] 待确认）→ 跟进问题清单（3-5 条）；',
  '3. 语气专业礼貌，避免过度承诺交期与认证；',
  '4. 结论中附「引用了哪些数据来源」清单。',
].join('\n')

const FOLLOWUP_INSTRUCTIONS = [
  '你正在执行「跟单催办」技能：',
  '1. 先用 query_orders 查证订单编号、币种与履约/回款状态，禁止编造；',
  '2. 催办信用英文，结构：订单引用（编号）→ 现状确认 → 明确诉求（预计出货日期 / 水单）→ 友好的截止提示；',
  '3. 语气坚定但不威胁，避免信用证/法律条款表述；',
  '4. 结论中给出建议的跟进时间点。',
].join('\n')

const WEEKLY_INSTRUCTIONS = [
  '你正在执行「周报汇总」技能：',
  '1. 用只读工具查询周期内订单与询盘动态，数据以工具返回为准；',
  '2. 输出中文周报，结构：本周概览（3 句内）→ 询盘动态 → 订单与履约 → 风险与待办 → 下周建议；',
  '3. 数字必须来自工具结果，查不到的写「暂无数据」；',
  '4. 总长度控制在 600 字内。',
].join('\n')

export class CreateAiSkills1797800000000 implements MigrationInterface {
  name = 'CreateAiSkills1797800000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "ai_skills" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "name" character varying(60) NOT NULL, "title" character varying(80) NOT NULL, "description" character varying(300) NOT NULL DEFAULT '', "instructions" text NOT NULL, "version" integer NOT NULL DEFAULT '1', "source" character varying(20) NOT NULL DEFAULT 'generated', "status" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_ai_skills_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_ai_skills_name" ON "ai_skills" ("name") WHERE deleted_at IS NULL`)
    await queryRunner.query(`CREATE TABLE "ai_worker_skills" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "creator" uuid, "create_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updater" uuid, "update_time" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "worker_id" uuid NOT NULL, "skill_id" uuid NOT NULL, "enabled" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_ai_worker_skills_id" PRIMARY KEY ("id"))`)
    await queryRunner.query(`CREATE UNIQUE INDEX "uk_ai_worker_skill" ON "ai_worker_skills" ("worker_id", "skill_id") WHERE deleted_at IS NULL`)

    // 内置技能模板种子（source=builtin，固定 id）
    await queryRunner.query(
      `INSERT INTO "ai_skills" ("id", "name", "title", "description", "instructions", "source", "status")
       VALUES ($1, 'inquiry_reply', '询盘回复起草', '阅读询盘内容与商品库信息，起草专业外贸英文回复', $2, 'builtin', true)`,
      [SKILL_INQUIRY, INQUIRY_INSTRUCTIONS],
    )
    await queryRunner.query(
      `INSERT INTO "ai_skills" ("id", "name", "title", "description", "instructions", "source", "status")
       VALUES ($1, 'order_followup', '跟单催办', '针对逾期或临期订单起草礼貌而明确的跟单催办信', $2, 'builtin', true)`,
      [SKILL_FOLLOWUP, FOLLOWUP_INSTRUCTIONS],
    )
    await queryRunner.query(
      `INSERT INTO "ai_skills" ("id", "name", "title", "description", "instructions", "source", "status")
       VALUES ($1, 'weekly_digest', '周报汇总', '汇总周期内的询盘/订单/跟进动态，输出结构化中文周报', $2, 'builtin', true)`,
      [SKILL_WEEKLY, WEEKLY_INSTRUCTIONS],
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "ai_skills" WHERE "id" IN ($1, $2, $3)`, [SKILL_INQUIRY, SKILL_FOLLOWUP, SKILL_WEEKLY])
    await queryRunner.query(`DROP INDEX "public"."uk_ai_worker_skill"`)
    await queryRunner.query(`DROP TABLE "ai_worker_skills"`)
    await queryRunner.query(`DROP INDEX "public"."uk_ai_skills_name"`)
    await queryRunner.query(`DROP TABLE "ai_skills"`)
  }
}
