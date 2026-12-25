# AI 员工架构师与 Grill 造人机制设计

## 1. 需求背景

随着 TradeFlow 平台内置工具集扩展至 CRM、订单履约、增长潜客、商品中心（PIM）、站群管理（CMS）与系统异步队列（Outbox）六大业务域，企业管理者希望能够通过自然语言定制不同岗位的专属 AI 员工（如询盘分诊背调员、大客户跟单专员、潜客开发研究员、独立站内容运营等），而无需手工挑选几十项底层权限码与编写复杂的 Markdown 技能说明书。

为此，系统引入一名元级 AI 员工——**「AI 员工架构师」**，采用 **Grill（苏格拉底式逐层深挖面试）** 协作流：先盘点平台真实能力边界，通过紧凑高价值的追问厘清用户模糊诉求中的岗位边界、权限红线与工作流细节，待蓝图对齐并获主人明确确认后，**一站式自动生成配套技能包（`AiSkill`）、创建新 AI 员工卡（联动服务账号与专属角色授权）并完成技能装载**。

---

## 2. 核心交互流程（Grill → Blueprint → Provision）

```mermaid
sequenceDiagram
    participant U as 主人（管理者）
    participant W as AI 员工架构师（deepseek-flash）
    participant T as 元级造人工具集（AiToolRegistry）
    participant DB as PostgreSQL（Workers / Skills / IAM）

    U->>W: 提出模糊造人诉求（如“想做一个外贸询盘跟进员工”）
    W->>T: 1. inspect_ai_blueprint_catalog()
    T-->>W: 返回现网已有员工、已有技能、全部可用工具及主人可授予权限集
    W-->>U: 2. Grill 深挖追问（每次聚焦 1~2 个关键决策点，附推荐选项）
    U->>W: 回答岗位细节与红线偏好
    W-->>U: 3. 输出《新 AI 员工与专属技能铸造蓝图》请求最终确认
    U->>W: 明确确认（“确认按此方案创建”）
    W->>T: 4. provision_ai_worker(confirmProvision=true, newSkills=[...])
    T->>DB: 同源创建/更新技能包 + 建 is_ai 服务账号与专属角色 + 最小集授权 + 装载技能
    T-->>W: 返回新员工详情与已挂载技能清单（派生 worker_created 卡片）
    W-->>U: 5. SSE 弹出「新 AI 员工已就绪」交互卡片（支持一键切换与新员工开聊）
```

---

## 3. 详细技术方案

### 3.1 轻对话技能注入与多轮记忆增强（`LightChatService`）

1. **单聊装载员工技能说明书**：`LightChatService` 注入 `AiSkillService`，在 `buildSystemPrompt(worker)` 中实时加载当前员工启用的全部技能（`instructions` + `toolHints`），使单聊模式与异步任务模式遵循同一套技能 SOP。
2. **多轮面试上下文扩展**：将单聊历史上下文窗口从最近 6 条扩展至最近 14 条，保障 3~6 轮 Grill 问答与最终蓝图确认上下文完整连贯。

### 3.2 三项元级架构师受控工具（`ai-architect.tools.ts`）

| 工具名 | 所需权限点 | 核心职责与安全护栏 |
|---|---|---|
| `inspect_ai_blueprint_catalog` | `ai:worker:query` | 盘点当前主人名下已有 AI 员工、平台现有技能包、当前可用工具目录（仅展示主人拥有对应权限的工具）、可用模型提供商及按模块分组的可授予权限码，杜绝编造不存在的工具或越权权限码。 |
| `upsert_ai_skill_package` | `ai:skill:manage` | 独立新增或迭代更新单个 Prompt 型技能包（校验 `^[a-z][a-z0-9_]{1,59}$` 标识、工具目录白名单、单技能 `≤ 8` 个随挂工具及 `confirmSave === true` 门禁）。 |
| `provision_ai_worker` | `ai:worker:save` | 一站式铸造新 AI 员工：强制要求 `confirmProvision === true`（且同时二次校验员工自身拥有 `ai:worker:grant` 与 `ai:skill:manage`）；批量创建或更新 `newSkills`、合并复用既有技能（总装载数 `≤ 8`）、**自动补齐所挂载技能随挂工具对应的 `TOOL_PERMISSION_MAP` 权限码**并与主人权限集取交集校验，最终调用 `AiWorkerService.create` 联动建立 `is_ai=true` 服务账号、专属角色及 `ai_worker_skills` 绑定。 |

### 3.3 Grill 面试技能规范（`grill_worker_architect`）

装载于「AI 员工架构师」的核心技能严格规定四步法则：
1. **先查后问（Look Before You Grill）**：首轮必先调用 `inspect_ai_blueprint_catalog`，掌握平台真实工具面与已有员工，绝不向用户提系统不支持的空洞能力（如直接操作微信个人号等系统无工具的能力，需诚实说明替代边界）。
2. **聚焦深挖（One High-Leverage Batch at a Time）**：禁止一次抛出十几个发散问题；每轮仅围绕最关键的未决分叉提问（每次 1~2 个核心问题，给出 `A（推荐） / B / C` 具体选项及取舍理由），重点压实：**核心触发场景与产出物形态**、**数据范围与高危动作边界（是否开启代码沙箱/任务编排/月度预算）**、**技能 SOP 的防幻觉查证步骤**。若用户明确表示“直接按推荐方案定”，则立即收敛出蓝图。
3. **蓝图对齐门禁（Blueprint Gate）**：在调用 `provision_ai_worker` 之前，必须先用清晰的 Markdown 表格展示《新 AI 员工与技能铸造蓝图》（含员工名、职责人设、权限模块、开关配置、拟生成的每个技能名称/随挂工具/核心 SOP 步骤），并等待用户明确回复“确认/可以/开始创建”。**严禁在未获确认前擅自传 `confirmProvision=true`**。
4. **最小权限与技能工具对齐**：只授予岗位必需的权限码，且每个新生成的技能说明书（`instructions`）不少于 150 字，必须包含：① 标准作业步骤、② 工具查证要求、③ 输出格式规范、④ 严禁编造与操作红线。

### 3.4 前端「新 AI 员工已就绪」类型卡片（`worker_created`）

1. 后端 [ai-card-extractor.ts](file:///Volumes/拓展/Projects/TradeFlow/server/src/modules/ai/executor/ai-card-extractor.ts) 识别 `provision_ai_worker` 成功输出，自动派生 `kind: 'worker_created'` 卡片载荷（员工 ID、名称、服务账号、模型、能力徽标、授权数量与已装载技能列表）。
2. 前端 [AiTypedCards.vue](file:///Volumes/拓展/Projects/TradeFlow/web/src/components/AiAssistant/AiTypedCards.vue) 渲染专属青碧主题员工名片卡，内置**「立即与新员工对话 →」**主按钮（点击自动建立/打开该新员工的单聊会话并切换画布）与**「查看员工管理 ↗」**按钮。

---

## 4. 安全与权限边界

1. **严格权限委托（Delegation）**：`provision_ai_worker` 创建的新员工归属于当前主人（`ctx.scope.userId`），所授权限绝不可超出主人自身拥有的权限集合；且默认**不向被造出的普通业务员工转授 `ai:worker:save` / `ai:worker:grant` / `ai:skill:manage`**（防无限递归自增殖，除非主人显式要求并确认）。
2. **确认门禁双重约束**：既有 Prompt 层蓝图确认规范，也有工具执行层 `confirmProvision === true` 硬校验。

---

## 5. 验收标准

1. 在上海生产环境完成「AI 员工架构师」及其专属技能部署配置。
2. 实测多轮对话：首轮提出造人模糊需求时，架构师先盘点工具目录并以 Grill 方式提出带推荐项的精准追问（不提前落库）；次轮回答并确认后，架构师自动生成专属技能包、创建新员工并输出 `worker_created` 卡片；随即与新创建的 AI 员工实测对话，验证其专属技能与工具权限真实生效。
