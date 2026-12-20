# TradeFlow AI 获客中心数据源调研与接入方案

调研日 2026-12-17 ｜ 对照 [AI 获客中心原型](../ai-lead-center.html) 与 [贸易看板](../supply-chain-mcp-server.html) ｜ 适用于自营 B2B 外贸团队

## 1. 采购决策

以现有原型的北美站、德语站和工业品为例。真实 SKU、目标国家、公司规模和月获客量尚未指定。以下价格按官网公开美元价及 DeepSeek 人民币价分别估算，未含税、汇兑、研发、销售人力、邮件服务和基础设施。未购买服务，也未使用生产客户数据。

| 销售想知道什么 | 第一选择 | 交给销售的结果 |
| --- | --- | --- |
| 哪些老线索值得重新评估 | 自有询盘、邮件会话、历史报价与订单 | 已有归属、需求历史、最近联系、当时未成交原因。独立记作再激活 |
| 谁实际进口过相似货物 | 美国海运用 ImportYeti | 企业、匹配货描、最近到货、频次、可能合作的供应商。排除货代和仅代收的机构 |
| 欧洲哪些机构采过、哪些公司供过 | 欧盟 TED 招标和授标公告 | 采购机构进项目跟踪，中标商进渠道候选，保留项目号和公告证据 |
| 哪些经销商在卖这类产品 | Tavily 搜索本地语言关键词，核对官网和授权行业名录 | 官网、相关目录、代理品牌、渠道类型、市场与证据链接 |
| 找哪位采购负责人 | 先看官网采购入口，再用 Hunter。采购岗位命中低时用 Apollo 对照 | 公司域名、职能、职业邮箱、验证状态、数据日期。另查触达许可 |

**推荐顺序**　先试 TED、Tavily 和 Hunter 免费档。美国有海运采购场景时，再花 9 美元试 ImportYeti。第一轮只评估名单，关闭所有外发。不要同时订阅多个搜索引擎、联系人库和爬取工具。若实际主要做 B2C 零售，优先做站内留资、订阅授权与广告归因，以下机构和采购岗位数据主要服务 B2B。

## 2. 用真实采购数据检验获客假设

取原型 M-100 可更换工业滤芯的**相邻品类**空气过滤器，使用欧盟 [TED Search API](https://docs.ted.europa.eu/api/latest/search.html) 和 [CPV 分类表](https://docs.ted.europa.eu/eforms/latest/reference/code-lists/cpv.html)。此例演示怎样找到需求方，尚未确认 M-100 的介质、精度、尺寸、标准或适配设备。不能从商品名称直接认定规格相符。原型中 M-100 仅属于北美站，这次德国数据用于跨市场调研。正式建任务须先核对德语站已发布商品及销售权限。

| 处理步骤 | 实际结果 | 对销售的影响 |
| --- | ---: | --- |
| 德国采购方，发布日期 2025-01-01 至 2026-12-17，任一分类含 42514310 | 54 条 | 34 条招标公告，20 条结果公告，含变更和多个阶段 |
| 按采购程序 ID 去重 | 30 个程序 | 同一项目多次公告不重复派给销售 |
| 主分类等于 42514310 | 33 条公告，17 个程序，15 个不同采购方名称 | 另有 13 个程序只在附加分类中命中，留给人工复核，不按高匹配派发 |
| 取全部结果公告的中标方字段 | 20 条中 19 条有名称 | 一个公告可能有多家或重复出现同一公司。只取主分类匹配的结果公告，得到 10 个不同中标方名称 |
| 检查全部公告里的采购方网址 | 39/54 有值 | 部分是招标平台或机构子页面，不能直接当公司域名查邮箱 |

[下载按程序去重的 30 项样本](./TED-DE-42514310-项目样本.csv) · [下载 54 条公告明细](./TED-DE-42514310-公告明细.csv)。数据来自欧盟出版局 TED，已筛选字段、合并同一程序并增加中文标签，未提取个人联系方式。[官方再使用说明](https://ted.europa.eu/en/legal-notice)。名称按原文去重，尚未做工商主体归并。最近公告仅指本次检索范围，检索缺失可能来自日期、分类或地区变化。

| 核对原始公告 | 观察 | 首选动作 |
| --- | --- | --- |
| [Messe Berlin，406198-2026](https://ted.europa.eu/de/notice/-/detail/406198-2026) | 中标方 Luftkontor Berlin GmbH | 研究中标方是否经销外部品牌、是否有供货合作入口 |
| [Fraport，697599-2026](https://ted.europa.eu/de/notice/-/detail/697599-2026) | 中标方 TROX SE | 先判定自有制造、竞争或配套采购关系。不能凭一次中标判为采购商 |
| [马格德堡大学医院，804146-2026](https://ted.europa.eu/de/notice/-/detail/804146-2026) | 公告列出 2026-12-21 截标日，标的涉及通风空调过滤器 | 如产品相符，立即核对最新更正、投标门户、截止时区和资质。样本未判断当前是否可投标 |

复现时向 `https://api.ted.europa.eu/v3/notices/search` 发送以下 JSON，首次测试 HTTP 200，无需账户，`timedOut=false`。重要字段可查 [TED 官方字段表](https://docs.ted.europa.eu/ODS/latest/reuse/field-list.html)。

```json
{
  "query": "classification-cpv = 42514310 AND buyer-country = DEU AND publication-date >= 20250101 AND publication-date <= 20261217",
  "fields": ["publication-number", "notice-title", "publication-date", "buyer-name", "buyer-country", "winner-name", "notice-type", "classification-cpv", "procedure-identifier", "main-classification-proc", "deadline-receipt-tender-date-lot", "winner-country", "buyer-identifier", "winner-identifier", "buyer-internet-address"],
  "limit": 100,
  "page": 1
}
```

本次只需一页。生产环境用 `POST`，检查总量、超时和分页，缺少程序 ID 的记录单独审核。按公告编号幂等更新，以程序 ID 聚合，按标段保留采购方和中标方的角色。出现多个中标商时，不能把公告中所有公司与所有商品交叉配对。

## 3. 供应商与接口选择

下表中的 MCP 均指供应商官方公开能力。MCP 负责把工具开放给模型，API 负责可控的批处理。使用同一个账户时，切换协议一般不会给你新的数据权益。除 TED 正式公开接口、Hunter 测试接口及此前的供应链 MCP 外，以下均基于官方资料，未经付费样本实测。

### 3.1 发现真实采购活动

| 数据源 | 接入与费用 | 数据质量、限制与用途 |
| --- | --- | --- |
| **ImportYeti** | [官方 MCP](https://docs.importyeti.com/docs/mcp) 入口 `https://data.importyeti.com/mcp`，与 API 共用点数。[购点页](https://www.importyeti.com/credits-checkout) 最低 100 点，首档 $0.09/点，100 点 $9，购入点数不过期。[扣点表](https://docs.importyeti.com/docs/credits) 中产品买家列表和提单每条 0.1 点，公司详情每条 1 点 | 用 [按产品关键词找美国买家](https://docs.importyeti.com/docs/reference/v1.0-product-product-companies) 和 [按进口记录筛公司](https://docs.importyeti.com/docs/reference/v1.0-powerquery-us-import-companies)。美国海运历史是强信号，但[空运、陆运、隐私申请、不同主体名称](https://www.importyeti.com/supplier/piper-systems)都会漏数。公司名检索单独用于取数也可能按条扣点，不能视作无限免费。按[使用政策](https://www.importyeti.com/policies/data-use)和[条款第 5 节](https://www.importyeti.com/policies/terms)区分买入数据、免费网页、整库及连续订阅数据 |
| **TED** | [官方 API](https://docs.ted.europa.eu/api/latest/search.html) 公开免认证，试点数据费 $0。TradeFlow 自行封装只读工具 | 德国及欧洲公共采购、框架合同、中标商。无法覆盖普通私企采购。CPV 与海关 HS 编码分开维护 |
| **SAM.gov** | [美国 GSA 机会 API](https://open.gsa.gov/api/get-opportunities-public-api/)，需要公开 API Key，日限额依身份，官方文档未列逐次收费 | 美国联邦采购机会。按时间、关键词及 NAICS 等筛选，区分招标、意向和授标。先看资格和原产地要求，再决定直投或研究本地合作方 |
| **UN Comtrade / 既有 MCP** | [官方查询接口](https://comtrade.un.org/en/api-docs)有公开预览。[AiAgentKarl 代码](https://github.com/AiAgentKarl/supply-chain-mcp-server/blob/main/src/supply_chain_mcp/server.py)采用本地 stdio | 用于国家和品类优先级。此前实测贸易流调用 404，伙伴与风险有预设内容，Open Supply Hub 匿名查询 401。工厂目录主要提供生产商信息，不能证明其进口需求 |

### 3.2 找经销商、做官网核对

| 数据源 | 官方接口与公开标价 | 取舍 |
| --- | --- | --- |
| **Tavily** | [官方 MCP](https://docs.tavily.com/documentation/mcp) `https://mcp.tavily.com/mcp/`，API Search / Extract。[每月 1,000 免费点，超量按需 $0.008/点](https://docs.tavily.com/documentation/api-credits)，需开通按量。Basic 搜索 1 点，Advanced 2 点，Basic 提取每 5 个成功 URL 1 点 | 首选搜索试点。保留官网 URL、短证据和日期。[输出存储说明](https://help.tavily.com/articles/1612400809-storing-caching-retaining-output)允许内部缓存，仍须尊重原网站权利。不同客户共享结果需另行确认 |
| **DeepSeek** | [独立 Search / Fetch](https://api-docs.deepseek.com/zh-cn/guides/search/) 各 ¥5/千次成功请求，见[人民币价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。自建站内工具 | 现有模型供应链可复用。独立搜索需新增接口适配。模型内置联网的返回内容计入上下文，与独立接口计费分开。英文、德文官网命中率需实测 |
| **Exa** | [API 与 MCP 价格](https://exa.ai/pricing)，`https://mcp.exa.ai/mcp`。Starter 每月 $10 免费额度。Lite $4/千次、Auto $7/千次，基础含前 10 个结果，超出和摘要另计。[接口](https://exa.ai/docs/reference/search) | 可用同一批目标做对照，评估英文小众工业站点的独有命中。结果要回到官网核验，[使用条款](https://exa.ai/terms)不替代原站许可 |
| **Firecrawl** | [官方 MCP](https://docs.firecrawl.dev/mcp-server) 及 API。[免费 1,000 点/月，Hobby 月付 $19/5,000 点](https://www.firecrawl.dev/pricing)，普通网页抓取每页 1 点，结构化提取等另计 | 对已确认域名补采目录、品牌和联系页。先从失败样本评估增益。登录墙、拒绝采集和禁止使用的来源不纳入 |
| **Google Places** | [Places API 全球价](https://developers.google.com/maps/billing-and-pricing/pricing) Text Search Pro 每月 5,000 次免费，此后首档 $32/千次。Enterprise 1,000 次免费，此后 $35/千次。按字段触发 SKU。[地图 MCP](https://developers.google.com/maps/architecture/grounding-with-maps-mcp)另核费率 | **从自动建库中移除**。[缓存政策](https://developers.google.com/maps/documentation/places/web-service/policies)和[服务条款第 3.2.3 节](https://cloud.google.com/maps-platform/terms)限制提取、存储、目录及广告用途。Place ID 可保存的例外不自动适用名称、电话、评价等字段。单独评审通过后才做合规的交互查询 |

德语检索示例可用 `Luftfilter Fachhändler RLT Taschenfilter Deutschland`，北美可用 `industrial replacement filter cartridge distributor USA`。分别检索品牌的授权经销商页、行业协会和展商名录，检查许可后才采集。排除招聘、资讯、电商聚合页和无关家用产品。对名录中的企业再核实官网采购入口，不购买缺少授权链的展会名单。


### 3.3 找到相关岗位，核实联系渠道

**Hunter 适合从已核准的公司域名出发。** [官方 MCP](https://hunter.io/mcp) 入口 `https://mcp.hunter.io/mcp`，所有套餐可连接，和 API 共用账户点数。[All-in-One 月付](https://help.hunter.io/en/articles/6001212-hunter-all-in-one-outreach-plans) 免费档 50 点/月，Starter $49/2,000 点/月，Growth $149/10,000 点/月。Starter 年付一次 $408，折合 $34/月。[Data Platform](https://help.hunter.io/en/articles/12149400-hunter-api-for-data-plans)另分搜索和验证额度，下文只用 All-in-One。

| [Hunter API](https://help.hunter.io/en/articles/1970956-hunter-api) | 用量规则 | 采购建议 |
| --- | --- | --- |
| `POST /v2/discover` | 基础公司检索免点，高级筛选限套餐 | 对照官网搜索补企业，区分另有限额的 AI Discover |
| `GET /v2/domain-search` | 每域名返回 1–10 个邮箱 1 点，按 10 个一组向上取整，未命中不扣。多域名揭示和网页端另计 | 只查已确认的企业域名，优先采购、供应链、渠道合作入口。保留公开来源和最近出现时间 |
| `GET /v2/email-finder` | 已知姓名和域名，找到邮箱 1 点，包含自动验证 | 有明确姓名且处理依据允许时使用，避免同轮重复验证 |
| `GET /v2/email-verifier` | 每次计费验证 0.5 点 | `valid` 仅代表可投递判断。`accept_all`、`unknown` 暂停，`invalid` 拦截。查不到采购角色时保留企业线索 |

[接口字段与计费事件](https://hunter.io/api-documentation/v2/)可用于对账。本次使用[官方测试密钥](https://help.hunter.io/en/articles/16309100-integrations-faqs)请求 Domain Search、Finder、Verifier 均返回 HTTP 200，返回的是固定测试数据。真实采购岗覆盖率、离职比例、退信率尚未测量。上线前核对 [Hunter 使用条款](https://hunter.io/terms-of-service)和业务用途，试点关闭建序列、写联系人和发送工具。

**Apollo 适合从岗位出发。** 用国家、已核准域名和 `Procurement / Sourcing / Category Manager` 等职能找人，再核对当前任职公司、采购品类和区域职责。小经销商可能由老板兼采购，专搜经理会漏掉。岗位和邮箱都可能过期。

- [官方 MCP](https://docs.apollo.io/docs/apollo-mcp) 入口 `https://mcp.apollo.io/mcp`，支持 OAuth 2.0。[可连接的套餐](https://knowledge.apollo.io/hc/en-us/articles/45119679436557-Use-Apollo-MCP-with-AI-Tools)和[可用的 API 权限](https://docs.apollo.io/docs/api-pricing)分别核对。
- [企业搜索](https://docs.apollo.io/reference/organization-search)每页 1 点，最多 100 条。[人员搜索](https://docs.apollo.io/reference/people-api-search) 0 点，不给邮箱电话。[人员补全](https://docs.apollo.io/reference/people-enrichment)命中计费的人物属性或邮箱为 1 点，可能只返回人物属性，返回手机另加 8 点。试点关掉手机、多供应商补全和自动导出。
- [官方价格页](https://www.apollo.io/pricing)本次未能稳定核定所需 API 权限对应的席位月价。以登录后的套餐、最低席位、点数及导出权益报价为准，暂不纳入固定预算。若未来 TradeFlow 面向外部客户提供名单，先取得[相应数据授权](https://www.apollo.io/insights/how-can-i-use-the-apollo-api-as-a-data-source-for-my-own-application)，不能沿用团队内部自用假设。

## 4. 预算与采购节奏

以下是按返回行数和请求次数设定的**用量上限示例**，假设免费额度完整可用，Tavily Basic Extract 每 5 个网址成组提交。遇到失败、重试、分页和分散小批次，应按账单实际扣点核算。

| 场景 | ImportYeti | Tavily | Hunter | 数据服务现金支出 |
| --- | --- | --- | --- | ---: |
| 欧洲小样本，先做公开采购与官网 | 不开通 | 100 次基础搜索 + 200 页提取 = 140 点 | 30 个域名各命中 1 个邮箱 + 30 次独立计费验证 = 45 点 | **$0**，含免费 TED |
| 加试美国海运 | 200 条买家行 × 0.1 + 50 份公司详情 + 300 条提单 × 0.1 = 100 点 | 与上一行共用 | 与上一行共用 | **合计 $9，一次购点** |
| 团队每月固定用量示例 | 1,000 条买家行 + 200 份详情 + 1,000 条提单 = 400 点，$36 | 500 次搜索 + 1,500 页提取 = 800 点，$0 | 500 个域名各命中 1 个邮箱 + 500 次独立计费验证 = 750 点，Starter $49 | **$85/月**，去掉美国海运为 $49/月 |

500 个域名可来自官网、自有名单、公共采购和进口记录的并集。预算未假定 1,000 条进口记录能产生 500 家合格买家。Hunter 的月费和 ImportYeti 的预付点数分开记账。若当月已有点数，现金付款和实际消耗会不同。

**模型费单列。** 假设使用 [DeepSeek Flash](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 分析 500 家企业，每家输入 4,000 token、输出 500 token，合计输入 200 万、输出 25 万。按缓存未命中、低峰与高峰价分别计算，约 **¥3–6**。仅估一次分类和摘要，未计联网、重试、翻译、起草与长页面。若把 Tavily 替换为 DeepSeek 独立搜索和抓取，500 次搜索与 1,500 次抓取均成功，另计约 ¥10。生产价格以 TradeFlow 实际模型配置和账单为准。


## 5. TradeFlow 接入方案

### 5.1 从原型操作到后端

建议在[增长运营模块](../../server/src/modules/growth/growth.module.ts)内新增 `prospecting` 子模块，沿用 NestJS、TypeORM、PostgreSQL、Worker 和 Outbox。前端按原型的获客任务、潜客工作台、开发信审批、跟进计划、效果分析分步落地。下列路由、工具和表均为建议新增。

| 操作 | 建议实现 | 必须守住的边界 |
| --- | --- | --- |
| 新建获客任务 | `POST /api/growth/prospect-runs` 接收站点、已发布商品版本、市场、客户类型、来源、最大行数和预算。先预览关键词及预计费用，确认后入队 | 服务端检查站点商品关系。产品名称拆成应用、材质、规格、替换型号、排除词和当地语言同义词。HS、CPV、NAICS 分别由业务人员校验 |
| AI 查找与核实 | Worker 调用 `TedProvider / ImportYetiProvider / WebSearchProvider`，统一输出来源、外部 ID、企业角色、观察时间、证据 URL、允许保存的摘要及费用 | 先公司后联系人。核对官网品牌页、法律声明、地址和注册号，过滤平台、货代、无关品类。对抓取正文按外部数据处理，禁止网页文本指挥工具调用 |
| 潜客工作台 | `GET /api/growth/prospects` 按站点、SKU、角色、来源、证据时间、待复核原因筛选。单独记录企业匹配、联系质量和渠道许可 | 评分必须能回到原链接。招标信号、历史采购、卖过同类产品分开显示。无来源的邮箱、姓名、采购量一律留空 |
| 补联系人 | `POST /api/growth/prospects/{id}/enrich` 对选中企业按需调用 Hunter，再按需 Apollo | 单独授权，展示扣点上限。先查是否已有联系人或拒绝记录。实名个人资料处理依据不清时仅留公司合作入口 |
| 加入 CRM | `POST /api/growth/prospects/{id}/accept` 在事务内二次匹配与加锁，关联或创建企业。有合法来源的联系人再建联系人和身份记录，写审计及原线索映射 | 复用原负责人，冲突进入匹配复核，跨站点只提示已有记录，不泄露无权查看的客户。重复点击返回同一关联。不生成虚构询盘、商机或订单 |
| 开发信与跟进 | 先生成内部草稿，人工确认事实、收件人和渠道许可。发送动作另行授权。真实回复关联邮件会话，由销售判断需求 | 有无联系方式、邮箱能否投递、是否允许发信三项独立。第一期不开放发送。退订、投诉、硬退信、撤销授权后取消未发队列 |
| 效果分析 | 按来源分别统计首次发现、后续补全、人工接受、有效回复、报价和订单 | 一个账户只记一次新增。自有老客户、外部新增、渠道伙伴分组，来源补全不抢首次发现归因 |

**接入方向。** [现有 MCP 服务](../../server/src/modules/ai/mcp/mcp.service.ts)与[工具桥设计](../AI员工/AI员工MCP工具桥设计.md)说明 `POST /api/ai/mcp` 用于向调用方提供站内工具。生产任务优先由后端调用供应商 REST API，集中控制分页、预算、字段和重试。若需交互探索，再加出站 MCP 客户端，固定服务地址和工具白名单，只开放查询，按调用计费。不要让同一任务同时通过两种协议重复付费。

- 在 [AiToolRegistry](../../server/src/modules/ai/executor/ai-tool.registry.ts) 注册 `prospect_search`、`prospect_evidence`、`prospect_enrich`。列表和调用时均按 AI 员工、所有者、站点检查权限。模型只收到必要摘要和内部 ID，写 CRM 与发信保持独立操作。
- 复用[凭据服务](../../server/src/modules/ai/credential/credential.service.ts)的 `decryptForWorker`，受控扩展供应商名称和凭据结构，OAuth 另做令牌刷新、撤销和隔离。避免将带密钥的 URL、原始联系人、完整响应放入工具回放、模型提示与日志。[现有模型客户端](../../server/src/modules/ai/executor/deepseek.client.ts)读取配置，实际供应商与可用性需在部署环境核对。
- [AI 预算服务](../../server/src/modules/ai/executor/ai-budget.service.ts)按 token 估算，无法替代外部点数账。按供应商账户、任务、员工分别设限，先冻结本页最高消耗，再根据实际返回结算。429 按服务端提示退避，401/403 暂停，费用未知的超时先对账。分页断点续跑，避免自动重放已扣费请求。
- [询盘接入服务](../../server/src/modules/crm/intake/intake.service.ts)把身份匹配和询盘处理放在同一流程。将私有 `resolveIdentityAndAccount` 的可复用匹配逻辑抽成独立服务，配合[客户服务](../../server/src/modules/crm/account/account.service.ts)新增审核入库操作。用工商标识、已核验域名、名称与所在地分层匹配。免费邮箱域名、集团共用域名、同名不同国家必须复核。
- 外发前同时检查 [CRM 拒绝与冷静期](../../server/src/modules/crm/entities/crm-contact-suppression.entity.ts) 和[邮件抑制名单](../../server/src/modules/mail/campaign/campaign.service.ts)，另加逐收件人的许可记录。创建活动和实际投递前各检查一次。核对[邮件网关](../../server/src/modules/mail/transport/mail-clients.ts)的 `MAIL_ESP_API_BASE_URL`、服务商可接受用途、身份验证、退订和回调处理，不能仅凭代码判断已具备投递条件。

### 5.2 最少保存的数据

| 建议新增表 | 关键字段与约束 |
| --- | --- |
| `growth_prospect_run` | 站点、商品版本、员工、市场、客群、已确认查询、限额、状态、分页游标、幂等键 |
| `growth_prospect` | 企业名、所在国、域名、工商标识、角色、人工审核结果与拒绝原因、负责人、CRM 关联。站点内去重，企业与多个商品或项目通过证据关联 |
| `growth_prospect_evidence` | 来源、外部记录 ID、步骤或标段、来源链接、事件日、采集日、允许留存的字段、授权范围和删除日。按来源与记录版本幂等，禁止保存的原文不落库 |
| `growth_prospect_contact` | 企业、岗位、加密邮箱、供匹配的带密钥摘要、来源、验证结果、核验日、到期日。展示和导出分别授权 |
| `growth_contact_permission` | 联系人、站点、国家、渠道、用途、处理依据、发送依据、证据、时间、期限、撤回或异议。未知默认阻断 |
| `growth_provider_usage` | 请求指纹、供应商请求 ID、账户、任务、预留与已扣点数、币种、单价版本、结算状态。账本不写原始邮箱 |

来源许可按字段管理，分别控制可否查看、持久化、导出、发给模型和跨客户使用。上线前核对保存期限、删除请求、采购合同终止后的清理和已写入 CRM 的副本。审计保留必要的最小记录。

## 6. 哪些线索能联系

以下为试点的产品控制建议。具体适用范围取决于运营主体、收件人、渠道及数据流向，上线前按目标市场复核。

| 市场 | 产品默认行为与依据 |
| --- | --- |
| 德国 / 欧盟 | [德国 UWG 第 7 条](https://www.gesetze-im-internet.de/uwg_2004/__7.html)对营销电子邮件通常要求事先明确同意，B2B 也适用。既有客户例外需同时满足取得地址的销售关系、自有类似商品或服务、未反对及取得时与每次使用时的退出提示等条件。未核准时只研究项目、走合适的正式投标流程。涉及自然人的职业信息还要分别评估 [GDPR 第 6、14、21 条和第五章](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/)及[第三方名单要求](https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/legal-grounds-processing-data/can-data-received-third-party-be-used-marketing_en) |
| 美国 | [FTC CAN-SPAM 指引](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business)涵盖 B2B 商业邮件。核对真实发件信息、准确标题、广告标识、有效邮寄地址、退出入口和 10 个工作日内执行退出等要求。系统建议即时抑制，另查州法和邮件服务商条款 |
| 加拿大 | [CRTC CASL 说明](https://crtc.gc.ca/eng/com500/faq500.htm)通常要求明确同意或符合条件的默示同意、身份信息和退订安排。公开地址需逐条核实发布条件、是否拒绝推销、岗位关联和证据。无依据时阻断 |
| 中国境内运营 | 根据[个人信息保护法](https://www.cac.gov.cn/2021-08/20/c_1631050028355286.htm)评估处理依据、公开信息合理范围、自动化营销拒绝方式及第 38、39 条等跨境要求，并核实[适用豁免](https://dzswgf.mofcom.gov.cn/news/phone/23/2025/8/m-1755242856278.html)。优先仅发公司关键词和域名查询，禁止默认上传整库联系人给境外服务商 |

## 7. 两周内决定是否续费

1. **第 1–2 天，确定基准。** 选一个真实已发布 SKU、一个国家、一个客户类型。销售提供 10 家已知匹配公司与 10 家易混淆公司，用于校正关键词和排除条件。基准企业不计作新增。先按同一标准复核自有历史询盘。
2. **第 3–5 天，核企业。** 美国经销商任务可对比 ImportYeti 和官网搜索。德国公共采购任务独立比较 TED 与官网核验，不跨市场硬排。每来源随机复核至多 50 家，样本不足全核。记录有效官网、采购或分销证据、当前相关性、重复、货代和竞品比例。
3. **第 6–8 天，核岗位。** 对最多 30 家通过审核的公司，先查官网，再试 Hunter。各记录采购入口、岗位命中、验证通过和允许联系数量。Apollo 若能取得相应权限，再用同一批域名做对照，统计它独自新增的有效岗位。测试期不发信。
4. **第 9–10 个工作日，核费用。** 销售逐条给出接受或拒绝理由。建议首轮继续条件为样本中有效官网 ≥ 80%、企业和角色匹配 ≥ 60%、入库记录来源可追溯 100%、无许可外发 0 次。前两项为建议管理目标，样本少时只报实际分子和分母，不承诺供应商命中率。
5. **决定下一笔钱花在哪里。** 公司不对就改品类和搜索源，岗位缺失才加联系人库。只有可采购企业增量稳定、单位成本低于团队上限才扩大预算。以同一批次的实际外部成本除以销售接受的净新增企业数，再单列包含人工的总成本。后续按合规触达的独立企业统计有效回复、报价、订单与毛利，排除自动回复和退订。分母为零时标注暂无结果。

例如当月数据服务花了 $85，若销售最终接受 50 家净新增企业，每家数据成本为 $1.70。若只接受 10 家，则是 $8.50。两者都属预算敏感性示例，真实值要由试点得出。

