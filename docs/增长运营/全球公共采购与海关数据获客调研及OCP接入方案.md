# TradeFlow 全球公共采购与海关数据获客调研及 OCP 接入方案

调研快照 2026-12-17 · 面向外贸 B2B 自营团队、产品和研发 · 决策记录与拟议方案

> **当前进度**　已统计 OCP 全部 137 个目录条目，并匿名抽查英国、德国、巴西共 2,399 条采购流程。全量下载、独立企业去重、正式导入和 HTML 交互看板待实施。本文没有把目录统计当作入库验收结果，也没有产生付费查询或对外联系。

**阅读入口**　[数据规模](#inventory) · [覆盖市场](#markets) · [授权筛选](#license) · [三国试点](#pilot) · [海关及联系人](#enrichment) · [TradeFlow 接入](#integration) · [看板和验收](#dashboard) · [137 项逐源清单](#appendix)

关联资料：[获客中心原型](../ai-lead-center.html) · [数据源调研与接入方案](./AI获客中心数据源调研与接入方案.md) · [一期与二期企业发现](./AI获客中心一期与二期设计.md) · [三期联系人与客户入库](./AI获客中心三期联系人与客户入库设计.md)

## 1. 业务决策

**首期先用英国 Find a Tender、德国 BMI 和巴西联邦采购建立历史项目与中标企业索引。** 三个数据集标示共 2,064,540 个招标对象、2,155,555 个授标对象，压缩包合计约 1.54 GiB，目录下载费用为零。英国和德国适合验证欧洲工业品的采购链路，巴西可以检验葡语商品检索和本地分类。三国名单来自本次讨论，实际投放市场和 SKU 仍待销售确认。

| 销售要回答的问题 | 优先证据 | 后续动作 |
| --- | --- | --- |
| 哪些单位有需求，何时采购 | 采购计划、公告、标段及更正 | 回原平台确认最新状态、投标资格和交付要求 |
| 哪些本地企业可能向我们采购 | 中标人、合同品类、履约期和重复中标情况 | 判断制造商、竞争对手、经销商或工程总包的角色 |
| 谁采购过相似进口商品 | ImportYeti 美国海运提单或墨西哥报关记录 | 仅在覆盖的贸易流向上查询，排除货代、自有子公司及物流代收 |
| 产品是否适合 | 采购技术规范、品牌与型号、网站目录、已发布商品版本 | 标出硬性差距，按规格、证书和服务能力复核 |
| 应联系谁 | 官网采购入口、现任岗位证据、工作邮箱验证 | 先核实主体，再按需查人，确认联系依据后进入审核 |

优先考虑两种生意。满足当地资质时跟进公开项目。存在本地安装、服务或认证门槛时，研究有同类履约历史的当地经销商和承包商。中标记录本身无法证明企业有进口需要、愿意更换供应商或还有未采购的数量。历史询盘再激活单列，避免计为新增潜客。

### 1.1 数据源如何配合

```mermaid
flowchart TD
    A[OCP 历史采购快照] --> C[项目和标段索引]
    B[各国官方公告与更正] --> C
    C --> D[采购方与截止时间]
    C --> E[授标与中标企业]
    F[站点商品和规格] --> G[分类匹配与技术复核]
    D --> G
    E --> G
    G --> H[企业去重与角色研判]
    I[官网和适用的海关记录] --> H
    H --> J[站点潜客池与证据]
    J --> K[按需查找采购岗位与验证邮箱]
    J --> L[仅企业入库]
    K --> M[人工审核后录入 CRM]
    L --> M
```

<a id="inventory"></a>

## 2. OCP 能拿到多少数据

[Open Contracting Partnership](https://www.open-contracting.org/) 推动公共采购数据开放。[OCDS](https://standard.open-contracting.org/latest/en/) 是描述采购计划、招标、授标、合同及执行信息的标准。[Data Registry](https://data.open-contracting.org/en/) 汇集不同发布方的数据，提供按采购流程合并的快照，字段通常取合并后的最新值。追查历次更正、撤销或标段演变时需保留历史版本并核对原公告。

### 2.1 统计方法和边界

1. 从[官方搜索目录](https://data.open-contracting.org/en/search/)取得 137 个不同的 publication ID，逐页读取覆盖日期、许可链接、下载包标示大小及 “Data available” 对象计数。快照明细见附录。目录会变化，后续复查应记录抓取时间。
2. 按对象分别加总，未跨来源、集团或采购流程去重。一个流程可能只有合同，也可能有多项授标、多名供应商、多次修订。采购流程总量需另按实际文件中的 `ocid` 和跨源映射复算。参与方及供应商在不同流程中可重复。
3. 依各页面标示的 KB、MB、GB 以 1024 进位估算 JSONL 压缩包体积，四舍五入误差以实际字节数校正。136 个来源有文件大小。[乌克兰 Prozorro](https://data.open-contracting.org/en/publication/154) 指向原生 API，目录未提供全量包或对象统计，排除在加总之外。
4. 日期采用数据覆盖区间的末日。抓取日、最后一条数据日期、授标日期和截止日各自保留。下表的“有记录”只表示来源有该对象，不能推断每个项目都填了相应字段。

| 目录对象 | 汇总数量 | 有记录的数据集 | 解读 |
| --- | ---: | ---: | --- |
| 参与方 Parties | 160,820,739 | 133 | 包含买方、代理、投标人、供应商等不同角色 |
| 采购计划 Planning | 17,239,481 | 66 | 可能出现早期预算，需核实是否已转入正式招标 |
| 招标 Tenders | 61,329,755 | 134 | 包含历史数据，不等同于当前可投项目 |
| 招标明细 Tender items | 124,578,702 | 110 | 商品、服务或工程条目，需要按标段关联 |
| 授标 Awards | 66,536,841 | 130 | 核对授标状态、时间和适用标段 |
| 供应商 Suppliers | 63,123,606 | 124 | 跨流程重复，不能当作独立企业数 |
| 合同 Contracts | 26,912,236 | 92 | 合同额与预算、框架上限、实际付款需分开 |
| 文件 Documents | 161,728,456 | 109 | 文件记录或链接，未保证附件可访问或可转存 |

### 2.2 新鲜度

目录标记 83 个来源已由发布方停更。按目录时间筛选，近一年有记录的 41 个，近半年 33 个，近一个月 16 个。时间窗口相互包含。一个仍在抓取的来源也可能长期没有新业务日期，近期有记录的来源也可能刚刚停更。两种检查必须并用。

将发布方更新频率、OCP 实际抓取频率、业务覆盖末日分列。历史采购画像可接受较慢的快照。临期预警和投标判断依赖原始门户的补遗、更正、撤回及当地时区。只有原公告状态、截止时间和资格条件核实后才显示可跟进状态。

<a id="markets"></a>

## 3. 覆盖市场及替代来源

目录提供 71 个国家或地区条目，另有 Europe 跨国分类。下表为便于销售使用的自行分组，格鲁吉亚、吉尔吉斯斯坦放在亚洲及周边。目录出现某国有时只意味着覆盖一个市、省、特定行业或历史试点，详见附录。

| 市场 | 来源数 | 招标对象 | 国家、地区及范围 |
| --- | ---: | ---: | --- |
| 欧洲各国 | 53 | 24,046,294 | 阿尔巴尼亚、奥地利、比利时、保加利亚、克罗地亚、塞浦路斯、捷克、丹麦、爱沙尼亚、芬兰、法国、德国、希腊、匈牙利、冰岛、爱尔兰、意大利、科索沃、拉脱维亚、立陶宛、卢森堡、马耳他、摩尔多瓦、荷兰、北马其顿、挪威、波兰、葡萄牙、罗马尼亚、塞尔维亚、斯洛伐克、斯洛文尼亚、西班牙、瑞典、瑞士、乌克兰、英国 |
| 欧洲跨国 | 2 | 4,055,661 | OpenTender 整理的 TED 及欧盟机构数据，可能与国别数据重合，有非商业条款 |
| 拉丁美洲及加勒比 | 43 | 27,468,872 | 阿根廷、玻利维亚、巴西、智利、哥伦比亚、哥斯达黎加、多米尼加共和国、厄瓜多尔、危地马拉、洪都拉斯、墨西哥、巴拿马、巴拉圭、秘鲁、乌拉圭 |
| 亚洲及周边 | 10 | 2,911,407 | 印度、印度尼西亚、尼泊尔、泰国、中国台湾地区、吉尔吉斯斯坦、格鲁吉亚 |
| 非洲 | 23 | 1,184,489 | 加纳、肯尼亚、利比里亚、尼日利亚、卢旺达、南非、坦桑尼亚、乌干达、赞比亚 |
| 美国及加拿大 | 4 | 753,147 | 美国仅波特兰市，加拿大含魁北克、蒙特利尔和早期联邦试点 |
| 大洋洲 | 2 | 909,885 | 澳大利亚联邦及新南威尔士州 |

### 3.1 按市场补齐实时公告

| 市场 | 官方来源 | 建议接入方式 |
| --- | --- | --- |
| 欧洲 | [TED Search API](https://docs.ted.europa.eu/api/latest/search.html) | 免认证查询已发布公告，按 CPV、采购方国家和时间检索，和德国 BMI 做交叉查重 |
| 英国 | [Find a Tender、Contracts Finder](https://www.gov.uk/government/publications/open-contracting) | 读 OCDS API，衔接历史数据与最新公告，另核查苏格兰等来源 |
| 美国 | [SAM.gov](https://open.gsa.gov/api/get-opportunities-public-api/) | 按账户申请 Key，按日配额查询联邦采购，州及地方采购另补 |
| 加拿大 | [CanadaBuys](https://canadabuys.canada.ca/en/procurement-and-contracting-data) | 分别下载招标和授标文件，避免拿已停更的联邦试点代表全国 |
| 澳大利亚、新加坡 | [AusTender](https://sellingtogov.finance.gov.au/faq/using-austender)、[GeBIZ](https://www.gebiz.gov.sg/)、[新加坡历史授标](https://data.gov.sg/datasets/d_acde1106003906a75c3fa052592f2fcb/view) | 订阅机会和检索结果。历史开放数据截至 2026 年 3 月，单独记录时效 |
| 巴西、南非 | [PNCP](https://www.gov.br/pncp/pt-br/acesso-a-informacao/copy_of_dados-abertos)、[eTenders](https://data.etenders.gov.za/) | 采用各自开放接口或批量文件。PNCP 与 OCP 巴西联邦采购的行政范围需逐条核对 |
| 印度、沙特、中国 | [CPPP](https://eprocure.gov.in/epublish/app)、[Etimad](https://tenders.etimad.sa/Tender/AllTendersForVisitor)、[中国政府采购意向](https://cgyx.ccgp.gov.cn/cgyx/pub/projSearch) | 先用公开网页、官方提醒和允许的下载。自动化前核实接口、限额、许可与文件访问条件 |
| 国际组织 | [UNGM](https://help.ungm.org/hc/en-us/articles/360012821740-How-to-access-procurement-opportunities-on-UNGM) | 免费检索公开采购需求，核对供应商注册、预审及提交平台 |

<a id="license"></a>

## 4. 免费批量下载和商业使用边界

[OCP 网站说明](https://data.open-contracting.org/en/)区分网站内容许可和发布方数据许可。目录文件可访问，只能证明下载渠道可用。企业内部商业获客、上传第三方模型、公开展示、向其他客户提供下载、资料转售和邮件触达应分别核对。附件和个人信息还可能受独立限制。

| 许可链接分组 | 来源数 | 建议 |
| --- | ---: | --- |
| [CC BY 各版本](https://creativecommons.org/licenses/by/4.0/) | 24 | 进入候选，保留发布者、来源、具体许可版本与加工说明 |
| [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 6 | 进入候选，仍保留溯源，另审个人信息、商标等第三方权利 |
| [PDDL](https://opendatacommons.org/licenses/pddl/) | 17 | 进入候选，单独核查数据库中每类内容的权利 |
| [英国 OGL](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) | 4 | 进入候选，按来源要求署名，确认个人信息和第三方权利排除项 |
| [CC BY-NC-SA](https://creativecommons.org/licenses/by-nc-sa/4.0/) | 41 | 商业获客默认停用，取得另外授权或改用许可适合的独立来源 |
| 许可链接缺失 | 10 | 核实原发布方的条款、覆盖对象及版本 |
| 其余定制许可、相同方式共享等 | 35 | 分别核查，不能将此组一概判作禁止商用 |

同一国家可能有完全不同的许可。例如[德国联邦采购 BMI](https://data.open-contracting.org/en/publication/136) 标注 CC0，[德国 OpenTender](https://data.open-contracting.org/en/publication/53) 和 [OpenTender 整理的 TED](https://data.open-contracting.org/en/publication/150) 带 NC 条件。切换来源时重新保存原始证据和许可，避免沿用受限数据。不得将整套 OCP 数据统一标为 CC BY 4.0。

### 4.1 按步骤缩小候选范围

| 筛选条件 | 来源数 | 招标 | 授标 | 合同 | 供应商记录 | 压缩包约 GiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 全目录，缺失统计不计入合计 | 137 | 61,329,755 | 66,536,841 | 26,912,236 | 63,123,606 | 39.11 |
| 仅 CC BY、CC0、PDDL、英国 OGL | 51 | 31,710,937 | 31,044,772 | 21,652,008 | 30,538,337 | 20.33 |
| 上一组中未标停更，且覆盖末日 ≥ 2025-12-17 | 25 | 16,295,440 | 17,157,453 | 8,985,380 | 16,794,518 | 12.05 |
| 本轮选定的英、德、巴三个来源 | 3 | 2,064,540 | 2,155,555 | 504,900 | 2,166,435 | 1.54 |

每一行统计入选来源的**全部历史记录**。日期门槛作用于来源级别，不能把 1,630 万条理解成最近一年新增。25 个候选中还包括单一城市和单日数据。正式启用需核实覆盖范围、当前可用性、商业场景和样本质量。

<a id="pilot"></a>

## 5. 英国、德国、巴西的首期数据

### 5.1 数据源与文件

| 来源 | 覆盖日期 | 招标 | 授标 | 合同 | 供应商记录 | 全量包标示大小 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [英国 Find a Tender，41](https://data.open-contracting.org/en/publication/41) | 2021-01-01 至 2026-12-11 | 223,066 | 282,617 | 253,803 | 458,635 | 224.4 MB |
| [德国联邦采购 BMI，136](https://data.open-contracting.org/en/publication/136) | 2020-10-14 至 2026-12-16 | 954,806 | 292,092 | 251,097 | 126,516 | 478.2 MB |
| [巴西联邦采购，157](https://data.open-contracting.org/en/publication/157) | 2021-08-10 至 2026-11-23 | 886,668 | 1,580,846 | 0 | 1,581,284 | 875.3 MB |

| 发布方 | 全部历史 | 2026 年文件 | 登记库抓取节奏 | 调研日所示许可 |
| --- | --- | --- | --- | --- |
| 英国 | [全量](https://data.open-contracting.org/en/publication/41/download?name=full.jsonl.gz) | [年度](https://data.open-contracting.org/en/publication/41/download?name=2026.jsonl.gz) | 每周 | OGL 3.0 |
| 德国 | [全量](https://data.open-contracting.org/en/publication/136/download?name=full.jsonl.gz) | [年度](https://data.open-contracting.org/en/publication/136/download?name=2026.jsonl.gz) | 每日 | CC0 1.0 |
| 巴西 | [全量](https://data.open-contracting.org/en/publication/157/download?name=full.jsonl.gz) | [年度](https://data.open-contracting.org/en/publication/157/download?name=2026.jsonl.gz) | 每月 | CC BY 4.0 |

上表提供下载入口，当前仅测试了年度文件的开头。巴西的合同对象为零表明该快照未提供此类对象，不能理解为没有签约。全量压缩文件采用 JSON Lines，每行通常是一条合并后的采购流程。CSV 压缩包将对象拆分成多张表，Excel 受行数限制。生产导入优先选择 JSONL.GZ。

### 5.2 实际抽样方法和结果

向每个 2026 年包发出匿名请求，读取开头最多 2 MiB 压缩数据，增量解压，舍弃末尾可能不完整的一行，每源最多解析 1,000 行。英国样本解析 399 行。没有登录、付费或调用 Hunter、Apollo 获取真实联系人。以下是便利抽样，不能外推为国家覆盖率。

| 样本指标，单位为采购流程 | 英国 | 德国 | 巴西 |
| --- | ---: | ---: | ---: |
| 成功解析，有 ocid | 399 | 1,000 | 1,000 |
| 存在招标标题 | 399 | 1,000 | 1,000 |
| 有采购方名称 | 399 | 999 | 1,000 |
| 有招标明细 | 399 | 1,000 | 964 |
| 包含授标对象 | 366 | 772 | 831 |
| 能从授标供应商引用取得至少一个名称 | 359 | 55 | 831 |
| 参与方中有具名 supplier 角色 | 358 | 729 | 831 |
| 招标对象有截止时间 | 348 | 0 | 435 |
| 招标明细中至少一项以 CPV 分类 | 1 | 991 | 0 |
| 招标对象有文档记录 | 206 | 893 | 0 |

**字段判断方法**

- 直接授标关联取 `awards[].suppliers[].name`，缺名时按该引用的 `id` 回查本条流程的 `parties[].id` 与名称。另行计算 `parties[].roles` 含 `supplier` 且有名称的流程数。两项可能重叠，不能相加。抽样只检查字段，未逐条核定授标状态有效。
- 英国需同时解析 `tender.classification` 与 `tender.items[].classification`。仅看明细会漏掉大量类别信息。英国同一业务项目可能分散到不同 OCID，保留关联标识并复核。
- 德国优先检查标段、关联文件和原公告。顶层 `tender.tenderPeriod.endDate` 在样本中为空，不能把项目一律归为过期或在招。授标关联不足时，只列出待核实的供应商角色。目录亦提示存在标识符缺失与重复情况。
- 巴西明细出现 CNBS。需要葡语同义词、本地编码与商品映射。没有结构化合同或附件时提供原平台入口，不补造链接、金额或联系方式。
- 所有来源都必须区分买方、采购代理、投标人、供应商和确定中标人。采购方国家、履约地、企业注册地分别保存。

### 5.3 从公告追到潜在客户的示例

已有的[德国 TED 公告明细](./TED-DE-42514310-公告明细.csv)及[按程序合并的样本](./TED-DE-42514310-项目样本.csv)采用 CPV 42514310 空气过滤器。2025-01-01 至 2026-12-17 共 54 条公告、30 个程序。要求主分类符合后剩 33 条、17 个程序、15 个不同采购方名称和 10 个不同中标方名称。该测试来自 TED，独立于上面的 OCP 抽样，不能把两份结果相加。

| 可复查证据 | 商业判断 |
| --- | --- |
| [柏林展览公司与 Luftkontor Berlin GmbH](https://ted.europa.eu/de/notice/-/detail/406198-2026) | 先研究中标商是否接受外部过滤产品供应，再核对品类、规格、资质与合作入口 |
| [Fraport 与 TROX SE](https://ted.europa.eu/de/notice/-/detail/697599-2026) | 自有制造、竞争或供应链合作均有可能，需另查官网和采购信息 |
| [英国哈德斯菲尔德大学过滤器供应项目](https://www.find-tender.service.gov.uk/Notice/024721-2024/PDF#page=3) | 历史项目预计不含税 25 万英镑，适合研究需求与周期，不列作当前机会 |
| [英国 HEPA 过滤器框架前期市场沟通](https://www.find-tender.service.gov.uk/Notice/015309-2025/PDF#page=2) | 估值 6,977,251 英镑，阶段为前期沟通，不能计为成交金额或当前可投项目 |

工业滤芯与通风空气过滤器只是相邻品类。示例商品 M-100 在原型中仅属北美站。正式运行时从目标站点读取已发布商品，确认介质、精度、尺寸、接口、适用设备与认证。

<a id="enrichment"></a>

## 6. 海关数据与采购联系人如何补充

### 6.1 ImportYeti 的范围

[官方数据集说明](https://www.importyeti.com/dataset-info)和[API 目录](https://docs.importyeti.com/docs/reference)列出美国进出口提单、墨西哥进出口报关单及相关企业查询。英国、德国、巴西企业只有在相关贸易流向中出现，才可能用它补充证据。检索无结果仍可能存在采购活动。

| 数据集 | 官方覆盖和更新说明 | 可用于判断 | 主要缺口 |
| --- | --- | --- | --- |
| 美国进口 | 2015 年起，日更 | 收发货企业、提单及主单、货描、到港日、港口、TEU、重量、箱号和合作历史 | 主要是海运，缺少空陆运和隐私记录，货值通常缺失，部分 CIF 除外 |
| 美国出口 | 2015 年起，月更，延迟 30–60 天 | 出口商、货物、目的国、运输特征 | 缺收货方及通知方名称 |
| 墨西哥进出口 | 2021 年起，月更，约延迟 60 天 | 商品描述、HS/HTS、商业数量及单位、申报价值、贸易术语、报关行及运输方式 | 官方称约 85% 记录缺境外主体名，单位、币种和组合商品要核实 |
| 美国清关 | 约近三年，月更，约延迟一年 | 清关状态、口岸和代理背景 | 缺商品与供应商细节，本次未核到独立公共查询接口 |

例如[墨西哥进口接口样例](https://docs.importyeti.com/docs/reference/v1.0-powerquery-mx-import-declarations)展示变压器铁芯、HS 850490、商业数量 7 件、申报美元价值 51,548.91，境外供应商名称缺失。申报价值不能直接作为合同成交价。美国可从[产品找买家](https://docs.importyeti.com/docs/reference/v1.0-product-product-companies)、[按提单筛进口商](https://docs.importyeti.com/docs/reference/v1.0-powerquery-us-import-companies)，也可从已知同行的英文公司名反查历史收货企业。

建议按产品关键词、排除词、日期、市场与可用编码筛选。先处理主分单重复与货代，再计算最近到港、近一年频率、主要合作方占比及新增供应商。到港时间与订单时间之间存在运输周期。供应商变化和补货预测只作线索，不能写成已确认的采购意向。

### 6.2 200 万条海关数据的成本

按[官方购点页](https://www.importyeti.com/credits-checkout)与[扣点表](https://docs.importyeti.com/docs/credits)的 2026-12-17 调研值，API 与[官方 MCP](https://docs.importyeti.com/docs/mcp)共享点数。最低 100 点，列表和提单常见费用为每行 0.1 点，企业详情 1 点。名称检索单独用于取数也可能产生费用。

| 一次购点档位上限 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 | 100,000 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 美元/点 | 0.090 | 0.075 | 0.060 | 0.045 | 0.040 | 0.035 |

| 场景 | 点数 | 美元 | 人民币约值 |
| --- | ---: | ---: | ---: |
| 200 条买家列表、50 份企业详情、300 条提单 | 100 | 9 | 60 |
| 200 万条提单，或同等数量的列表行 | 200,000 | 7,000 | 46,961 |
| 200 万份企业详细档案 | 2,000,000 | 70,000 | 469,609 |

后两项按每点 0.035 美元线性外推，超过 10 万点须向企业销售询价，不能当作成交报价。按[调研日汇率中间价](https://news.smm.cn/news/URH3MERPKGNCMYEMTKR26WK7P7GI5YFOOTWVDBI)每美元 6.7087 元折算，未含税、支付差价、存储或研发。讨论中的 3 万至 5 万元属于谈判目标。批量许可、持续数据供应、留存和再分发按[数据使用政策](https://www.importyeti.com/policies/data-use)另核。OCP 招标对象与海关提单的业务口径不同，不宜按条数直接评估替代价值。

### 6.3 按企业查人，避免按提单重复付费

- **先核企业。** 用官网法律声明、注册号、所在地和品牌目录确认当地实体。Tavily 或 DeepSeek 可帮助定位公开来源。网站与集团共用域名、货代、贸易商及总部子公司需人工判断。
- **Hunter 优先复用已有流程。** [Domain Search](https://help.hunter.io/en/articles/1970956-hunter-api)按域名每返回 1–10 个邮箱 1 点，独立验证每次计费 0.5 点。已知姓名和域名时 Email Finder 命中 1 点并自动验证，该接口属于可选扩展。2 万个已有邮箱全部计费验证需 1 万点，2 万次 Finder 全部命中需 2 万点。两种方案分别计价。
- **Apollo 可增强岗位发现。** [People Search](https://docs.apollo.io/reference/people-api-search)按域名、岗位、职级、区域搜候选，符合账户要求时查询 0 点，不返回邮箱和电话。域名可能对应前雇主。[People Enrichment](https://docs.apollo.io/reference/people-enrichment)命中计费人物资料或邮箱通常 1 点，可能只有人物属性，手机另加 8 点。实际权限与席位价按账号核实。试点关闭手机和额外供应商补全。
- **目标职能。** 优先 Procurement、Purchasing、Sourcing、Strategic Buyer、Category Manager，按商品类型核实涵盖的部门和辖区。小型经销商可同时查 Owner 或 Founder。采购代理、公开招标答疑联系人与实际采购决策人区分展示。
- **成本控制。** 建议高价值企业先查 1–2 人，证据充分再扩展至 3 人。200 万条记录经去重、排除和复核后若只保留 1 万家企业，每家 2 人只需处理 2 万人。这是敏感性演算，实际去重率、岗位命中率和回复率均未实测。
- **联系准入。** 工作邮箱验证通过只支持可投递判断。全域接收、未知、无效、已拒绝、冷静期或任职不清不得按确定联系人推进。现有三期规则要求单独验证，外部服务返回的结果不能绕过内部准入。按市场独立核对个人信息处理、发送依据、退订和跨境要求。详见[原报告第 6 节](./AI获客中心数据源调研与接入方案.md)。

<a id="integration"></a>

## 7. 接入 TradeFlow 的技术方案

### 7.1 当前代码与新增边界

以下按调研时工作区代码核对，仅描述当前可见实现，未确认部署版本或生产密钥。

| 当前入口 | 可以复用 | 拟增加 |
| --- | --- | --- |
| [任务参数](../../server/src/modules/growth/prospect/prospect.dto.ts)和[来源适配器](../../server/src/modules/growth/prospect/prospect-sources.ts) | ted、tavily、importyeti 三个来源，站点、市场、商品、日期、结果上限 | 增加 ocp 来源和授权范围内的本地索引查询。当前单页最多 100 条，批量同步走独立任务 |
| [任务处理](../../server/src/modules/growth/prospect/prospect.handler.ts)及[潜客服务](../../server/src/modules/growth/prospect/prospect.service.ts) | 任务、审核、站点范围、潜客池、来源证据 | 将本地查询结果转换为企业候选，保存原始项目、标段和来源版本，保护既有审核结论 |
| [实体定义](../../server/src/modules/growth/prospect/prospect.entity.ts) | growth_prospect_run、growth_prospect、growth_prospect_evidence，已有 buyer、winner、importer、website 角色 | 只有明确授标关联才能生成 winner，供应商角色待核时存放在采购索引或新增单独候选角色 |
| [Hunter 服务](../../server/src/modules/growth/prospect/hunter.service.ts)及[客户入库](../../server/src/modules/growth/prospect/prospect-crm.service.ts) | 人工确认付费、站点权限、候选查找、独立验证、仅企业或企业加联系人入库 | OCP 数据同步不触发补全和发信，复用已有审核入口。Apollo 尚属候选 |
| [AI 工具注册](../../server/src/modules/ai/executor/ai-tool.registry.ts)与[MCP 桥](../../server/src/modules/ai/mcp/mcp.service.ts) | 按 AI 员工授权开放站内工具 | 可提供只读项目查询、证据核实和企业画像。批处理直接用 HTTPS 下载和后端 Worker，无需依赖第三方 MCP |

当前 Hunter 设计按域名 24 小时复用查询、超过 30 天重新验证，候选快照加密。入库时检查站点、CRM 数据范围和企业冲突，保留原负责人。没有联系人也可只建企业。不通过询盘接入创建虚构询盘、分单、商机或 SLA。相关权限、预算及异常处理沿用[三期设计](./AI获客中心三期联系人与客户入库设计.md)。

### 7.2 建议增加的采购索引

| 拟新增表 | 最小职责 |
| --- | --- |
| `growth_procurement_source` | 发布方、数据集 ID、地域、授权原文和版本、商业用途审核结果、同步频率、覆盖末日、状态 |
| `growth_procurement_sync` | 来源、全量或年度分片、下载时间、响应元数据、字节数、SHA-256、解析和拒绝行数、任务状态、可回退版本 |
| `growth_procurement_process` | 来源与 OCID、原始 ID、标题、语言、买方、采购阶段、日期、原公告 URL、快照版本 |
| `growth_procurement_item` | 项目、标段和条目标识、原分类体系、编码、原文、数量、单位、规格 |
| `growth_procurement_award` | 项目、授标 ID、状态、日期、金额和币种、关联标段及供应商引用。多对多关系用关联表或保留原引用数组 |
| `growth_procurement_contract` | 合同 ID、授标引用、金额、币种、签署及履约期，保留修订关系 |
| `growth_procurement_party` | 流程内参与方 ID、角色、注册地和登记标识、名称、企业归并结果与置信依据 |
| `growth_procurement_document` | 文档类型、原始 URL、语言、访问条件、核对时间，默认只存索引 |
| `growth_procurement_match` | 站点、已发布商品版本、项目与标段、匹配理由、硬性条件、审核状态和关联潜客 ID |

### 7.3 同步、质量和成本

1. **登记来源。** 记录许可、发布方署名、是否可内部处理、展示、导出及交由外部模型。许可缺失、变更或来源停更时告警。更新频率取实际 OCP 抓取周期。
2. **先按年验证，再首次全量。** 由独立 Worker 按来源限并发，校验下载响应、文件长度、压缩完整性和哈希。流式解压、按行解析、批次写暂存表。保留失败行号和原因，核实后原子切换可用版本。不得将整包读入浏览器或模型。
3. **更新时可重跑。** 基于来源、[OCID](https://standard.open-contracting.org/latest/en/schema/identifiers/)和版本保留快照，按行内容摘要替换变化记录。跨年采购可能更新旧分片，按发布方切分口径复查重叠年份，定期全量对账。年度与全量文件不能直接叠加。缺失 ID、重复授标号、同流程标段冲突单独隔离。
4. **实体与证据分层。** 流程内的 party ID 不能跨项目充当企业统一 ID。优先国家、登记体系、注册号，辅以官网、规范化名称和地址。跨来源相同业务用原项目编号、买方、标题、日期及标段交叉核验。集团和子公司分开。跨站点不能暴露客户或销售记录。
5. **先筛选再调用模型。** 用市场、日期、原生编码和商品同义词做规则筛选。保留 CPV、HS、UNSPSC、CNBS 等原始分类，禁止将不同标准的相同数字视为同类。仅对入围项目摘要、翻译、比对硬性要求，模型所有断言需有字段或文件依据。外部文件内容不能改变工具权限。
6. **金额不重复累加。** 预算、最高框架金额、授标、合同、付款分栏。一个授标关联多家公司时不把整笔金额记给每家。总额按币种分组，换算时保存汇率来源和日期，空值显示未知。业务提醒优先截止时间、必要资质和原公告核对状态。
7. **评估收益。** 各来源独立统计可核实企业率、销售接受的净新增企业数、重复率、有效岗位率、可联系率及每家接受成本。后续有授权外发时再跟踪有效回复、报价、订单和毛利。分母为零显示暂无结果。

### 7.4 容量与费用假设

| 范围 | 压缩文件 | 初估 CPU / 内存 | 建议预留磁盘 |
| --- | ---: | --- | ---: |
| 英德巴三源 | 1.54 GiB | 4 核 / 8–16 GB | 50–100 GB |
| 25 个候选 | 12.05 GiB | 8 核 / 32 GB | 300–500 GB |
| 51 个授权初筛来源 | 20.33 GiB | 16 核 / 64 GB | 500 GB–1 TB |

这些是讨论中的试算值，未经压测。建议先用一个年度分片测出每万条解压体积、表及索引膨胀、写入吞吐、备份、日志与双版本峰值。仅在确认容量后扩容。目录下载费用可为零，实际还需计算存储、网络、翻译、模型、付费联系人和销售核实的人力。

<a id="dashboard"></a>

## 8. 待实施的真实数据 HTML 看板

**目标**　销售从国家、产品和采购项目出发，查看中标企业、授标证据、可核实的采购规模与下一步动作。首版使用三个真实来源，仅用于查看，不执行付费补全、发信或 CRM 写入。

| 视图 | 交互和字段 | 防止误读 |
| --- | --- | --- |
| 总览 | 国家、数据时间、品类、采购阶段联动。展示独立采购流程数、授标数、已确认供应商数、缺失率和趋势 | 固定显示全量、筛选后或抽样范围，随筛选更新分母和日期口径 |
| 项目列表 | 按标题、原文、分类、买方和项目编号搜索，可按截止日和金额排序 | 日期缺失、已过期、已撤销、市场调研、有效授标分别标识 |
| 项目详情 | 原文和中文摘要、商品、标段、时间线、金额、原文链接、关联企业、数据集及 OCID | 金额币种常显，原文无链接时提供目录和原标识，不虚构入口 |
| 中标企业 | 搜索企业，按有效授标次数、涉及买方数、最近授标时间筛选。点击回到具体项目和标段 | 角色候选与确认中标分列，归并不确定时采用原名称并标明未去重 |
| 采购机构 | 采购品类、历史节奏、供应商分布、项目清单 | 合同到期仅提供研判依据，不能推定续标 |
| 数据质量与来源 | 许可、归属、采集日期、实际行数、异常、字段缺失、来源冲突 | 单独展示目录数、解析数、去重数和已核准记录数 |

**交付形式建议**　纯单文件 HTML 用明确标注的真实代表性子集和离线聚合，便于分享。若要求检索全部三国明细，采用本地只读索引配合分页接口，HTML 仅加载当前筛选结果。两个版本都要清晰标注查询范围和数据日期，禁止用模拟企业填补真实数据缺口。

**验收清单**

- [ ] 保存三份来源清单、下载时间、版本、字节数、校验值和许可摘要，记录实际完成的分片。
- [ ] 逐源比对目录与导入结果。记录行数、去重数、解析失败、来源更新及统计口径差异。重复导入同一快照不增加独立项目或企业。
- [ ] 各国至少抽查十条，覆盖有效授标、多标段、撤销、无中标人和无截止时间。抽查数是建议目标，缺少对应场景时单独说明。
- [ ] 可从企业反查授标、项目和原始来源。仅有参与方角色的结果不得计入已确认中标。
- [ ] 验证筛选、日期区间、币种、中文与本地语言检索、分页、空态、重置、来源链接和授权署名。导出时遵守许可、最小化个人信息并防止表格公式注入。
- [ ] 评估三国数据分别能找到多少相关企业及销售可接受的新增企业，再决定是否扩到 25 个来源。全量下载、看板和接入均未在本次文档工作中执行。

<a id="appendix"></a>

## 附录 A　137 个数据集的逐源核对清单

来源为 2026-12-17 的 OCP 目录元数据。点击编号可查看发布方说明、质量问题、许可和下载入口。按目录地区及名称排列。采购数为历史对象数，单位为条，未跨源去重。末列为 JSONL 全量包的页面标示大小。短横线表示目录未给出相应文件或数量。原始标示为 0 的对象仍保留 0。

**筛选标记**　“三国”是首期 3 个来源，连同“近期”组成 25 个候选。再加“初筛”构成 51 个许可候选。“另审”是其他许可或许可链接缺失，“限非商用”指带 NC 条件。“停更”单独标示，与前述分组并存。所有许可判定均以实际发布方的条款为准。


### A–E

| ID | 目录名称 | 覆盖期 | 许可 | 筛选 | 招标 | 授标 | 合同 | 供应商 | 压缩包 |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| [134](https://data.open-contracting.org/en/publication/134) | Albania · Public Procurement Commission (PPC) | 2020-11-02 至 2025-11-18 | 未列链接 | 另审 · 停更 | 3,293 | 0 | 0 | 0 | 734.1 KB |
| [17](https://data.open-contracting.org/en/publication/17) | Argentina · Dirección General de Compras y Contrataciones (Ciudad de Buenos Aires) | 2022-01-03 至 2022-06-08 | CC BY | 初筛 · 停更 | 23,298 | 13,835 | 13,835 | 13,835 | 3.6 MB |
| [137](https://data.open-contracting.org/en/publication/137) | Argentina · Dirección General de Contrataciones y Gestión de Bienes (Provincia de Mendoza) | 2023-10-22 至 2026-01-04 | CC BY | 近期 | 22,851 | 47,304 | 47,304 | 47,304 | 16.2 MB |
| [18](https://data.open-contracting.org/en/publication/18) | Argentina · Dirección Nacional de Vialidad | 2023-12-20 至 2023-12-20 | CC BY | 初筛 · 停更 | 277 | 235 | 234 | 102 | 515.2 KB |
| [19](https://data.open-contracting.org/en/publication/19) | Australia · Department of Finance | 2004-07-21 至 2026-12-11 | CC BY | 近期 | 880,494 | 880,510 | 880,510 | 884,963 | 250.9 MB |
| [11](https://data.open-contracting.org/en/publication/11) | Australia · New South Wales · Treasury | 2005-12-13 至 2025-02-28 | CC BY | 初筛 · 停更 | 29,391 | 15,941 | 0 | 15,941 | 32.0 MB |
| [46](https://data.open-contracting.org/en/publication/46) | Austria · OpenTender | 2006-01-01 至 2025-01-01 | BY-NC-SA | 限非商用 · 停更 | 181,741 | 143,940 | 78,480 | 145,531 | 66.9 MB |
| [47](https://data.open-contracting.org/en/publication/47) | Belgium · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 119,458 | 104,050 | 0 | 104,221 | 66.2 MB |
| [20](https://data.open-contracting.org/en/publication/20) | Bolivia · Agencia de Gobierno Electrónico y Tecnologías de Información y Comunicación (AGETIC) | 2019-01-04 至 2020-12-02 | 其他 | 另审 · 停更 | 90 | 107 | 106 | 107 | 21.1 KB |
| [153](https://data.open-contracting.org/en/publication/153) | Brazil · Medicamentos Transparentes | 2021-09-29 至 2026-09-30 | CC BY | 近期 | 86,068 | 204,869 | 0 | 206,165 | 51.3 MB |
| [157](https://data.open-contracting.org/en/publication/157) | Brazil · Secretaria de Gestão e Inovação do Ministério da Gestão e da Inovação em Serviços Públicos - Compras Públicas do Governo Federal | 2021-08-10 至 2026-11-23 | CC BY | 三国 | 886,668 | 1,580,846 | 0 | 1,581,284 | 875.3 MB |
| [44](https://data.open-contracting.org/en/publication/44) | Bulgaria · OpenTender | 2007-01-04 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 259,766 | 378,309 | 16,164 | 366,197 | 239.7 MB |
| [162](https://data.open-contracting.org/en/publication/162) | Bulgaria · Public Procurement Agency (PPA) | 2026-01-02 至 2026-11-18 | CC0 | 近期 | 29,416 | 35,088 | 35,630 | 33,512 | 36.3 MB |
| [4](https://data.open-contracting.org/en/publication/4) | Canada · Buyandsell.gc.ca | 2013-04-19 至 2015-11-18 | 其他 | 另审 · 停更 | 16,379 | 31,134 | 50,107 | 31,134 | 40.8 MB |
| [79](https://data.open-contracting.org/en/publication/79) | Canada · Québec · Secrétariat du Conseil du trésor | 2004-05-31 至 2026-11-30 | CC BY | 近期 | 415,481 | 572,214 | 414,709 | 574,076 | 174.9 MB |
| [21](https://data.open-contracting.org/en/publication/21) | Canada · Ville de Montréal | 2011-08-27 至 2025-12-05 | CC BY | 初筛 · 停更 | 305,922 | 305,922 | 0 | 305,922 | 66.5 MB |
| [144](https://data.open-contracting.org/en/publication/144) | Chile · Dirección de Compras y Contratación Pública - API | 2022-01-03 至 2026-11-16 | CC0 | 近期 | 2,828,674 | 2,872,869 | 70,317 | 2,938,422 | 1.8 GB |
| [10](https://data.open-contracting.org/en/publication/10) | Chile · Dirección de Compras y Contratación Pública - Historical | 2018-12-31 至 2022-04-07 | CC0 | 初筛 · 停更 | 861,283 | 796,467 | 39,404 | 1,021,742 | 2.3 GB |
| [61](https://data.open-contracting.org/en/publication/61) | Colombia · Agencia Nacional de Contratación Pública (Colombia Compra Eficiente) | 2011-01-01 至 2022-04-20 | PDDL | 初筛 · 停更 | 11,490,134 | 10,576,173 | 10,576,172 | 10,498,983 | 5.0 GB |
| [108](https://data.open-contracting.org/en/publication/108) | Colombia · Agencia Nacional de Infraestructura Colombia (ANI) | 2021-09-01 至 2021-09-06 | PDDL | 初筛 · 停更 | 42 | 0 | 270 | 0 | 34.9 KB |
| [16](https://data.open-contracting.org/en/publication/16) | Costa Rica · Poder Judicial | 2018-01-09 至 2023-12-19 | CC BY | 初筛 | 11,991 | 9,688 | 15,692 | 10,678 | 10.7 MB |
| [80](https://data.open-contracting.org/en/publication/80) | Croatia · Narodne Navine d.d. | 2018-01-02 至 2026-07-30 | 未列链接 | 另审 | 302,465 | 302,465 | 302,465 | 302,465 | 33.4 MB |
| [45](https://data.open-contracting.org/en/publication/45) | Croatia · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 96,610 | 200,833 | 0 | 191,664 | 59.9 MB |
| [48](https://data.open-contracting.org/en/publication/48) | Cyprus · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 12,447 | 14,593 | 0 | 14,633 | 6.5 MB |
| [12](https://data.open-contracting.org/en/publication/12) | Czech Republic · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 292,081 | 465,427 | 0 | 514,566 | 189.6 MB |
| [49](https://data.open-contracting.org/en/publication/49) | Denmark · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 56,287 | 79,672 | 0 | 79,026 | 41.4 MB |
| [22](https://data.open-contracting.org/en/publication/22) | Dominican Republic · Dirección General de Contrataciones Públicas (DGCP) | 2015-03-27 至 2026-09-23 | ODbL | 另审 | 583,549 | 566,151 | 646,180 | 642,175 | 404.4 MB |
| [110](https://data.open-contracting.org/en/publication/110) | Ecuador · Servicio Nacional de Contratación Pública de Ecuador (SERCOP) | 2015-01-05 至 2026-11-09 | CC BY | 近期 | 2,231,165 | 2,243,110 | 2,167,009 | 2,243,100 | 1.0 GB |
| [50](https://data.open-contracting.org/en/publication/50) | Estonia · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 187,014 | 217,393 | 40,976 | 201,670 | 84.1 MB |
| [94](https://data.open-contracting.org/en/publication/94) | Europe · EU Institutions (OpenTender) | 2007-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 22,433 | 36,812 | 0 | 36,680 | 18.1 MB |
| [150](https://data.open-contracting.org/en/publication/150) | Europe · Tenders Electronic Daily (OpenTender) | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 4,033,228 | 6,804,375 | 0 | 7,181,961 | 3.2 GB |

### F–L

| ID | 目录名称 | 覆盖期 | 许可 | 筛选 | 招标 | 授标 | 合同 | 供应商 | 压缩包 |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| [51](https://data.open-contracting.org/en/publication/51) | Finland · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 87,649 | 136,989 | 0 | 145,414 | 77.9 MB |
| [23](https://data.open-contracting.org/en/publication/23) | France · Direction interministérielle du numérique et du système d'information et de communication de l'État (DINSIC) | 1980-11-22 至 2025-02-01 | 其他 | 另审 | 0 | 519,020 | 519,020 | 584,127 | 64.8 MB |
| [54](https://data.open-contracting.org/en/publication/54) | France · OpenTender | 2005-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 1,673,731 | 1,456,207 | 0 | 1,494,533 | 797.9 MB |
| [52](https://data.open-contracting.org/en/publication/52) | Georgia · OpenTender | 2010-11-12 至 2025-01-01 | BY-NC-SA | 限非商用 · 停更 | 483,801 | 327,728 | 75,695 | 327,742 | 212.9 MB |
| [24](https://data.open-contracting.org/en/publication/24) | Georgia · State Procurement Agency (SPA) | 2010-12-02 至 2019-06-25 | CC0 | 初筛 · 停更 | 275,439 | 183,794 | 183,794 | 183,794 | 80.6 MB |
| [53](https://data.open-contracting.org/en/publication/53) | Germany · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 784,790 | 825,640 | 0 | 839,594 | 549.6 MB |
| [136](https://data.open-contracting.org/en/publication/136) | Germany · Procurement Office of the Federal Ministry of the Interior (BMI) | 2020-10-14 至 2026-12-16 | CC0 | 三国 | 954,806 | 292,092 | 251,097 | 126,516 | 478.2 MB |
| [85](https://data.open-contracting.org/en/publication/85) | Ghana · Public Procurement Authority (PPA) | 2019-08-23 至 2026-06-15 | 其他 | 另审 | 7,058 | 8,959 | 8,344 | 8,959 | 4.2 MB |
| [161](https://data.open-contracting.org/en/publication/161) | Greece · Diavgis | 2026-03-01 至 2026-12-02 | CC BY | 近期 | 444,230 | 1,685,746 | 1,505,605 | 1,343,351 | 307.6 MB |
| [55](https://data.open-contracting.org/en/publication/55) | Greece · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 71,116 | 98,260 | 0 | 100,773 | 62.7 MB |
| [142](https://data.open-contracting.org/en/publication/142) | Guatemala · Ministerio de Finanzas Públicas | 2015-01-06 至 2026-12-02 | CC BY | 近期 | 2,572,344 | 2,043,837 | 142,384 | 2,044,132 | 2.4 GB |
| [113](https://data.open-contracting.org/en/publication/113) | Honduras · Instituto de Acceso a la Información Pública (IAIP) | 2020-04-17 至 2023-03-22 | CC BY | 初筛 · 停更 | 387,953 | 388,592 | 388,522 | 0 | 88.2 MB |
| [122](https://data.open-contracting.org/en/publication/122) | Honduras · Oficina Normativa de Contratación y Adquisiciones del Estado (ONCAE) | 2005-11-02 至 2026-12-01 | CC BY | 近期 | 853,159 | 604,429 | 394,947 | 328,083 | 287.7 MB |
| [123](https://data.open-contracting.org/en/publication/123) | Honduras · Secretaría de Finanzas de Honduras (SEFIN) | 2012-01-05 至 2026-09-21 | CC BY | 近期 | 0 | 953,140 | 953,140 | 1,003,295 | 308.6 MB |
| [25](https://data.open-contracting.org/en/publication/25) | Honduras · Sistema de Información y Seguimiento de Obras y Contratos (SISOCS) | 2018-02-07 至 2018-07-16 | PDDL | 初筛 · 停更 | 12 | 27 | 27 | 0 | 98.8 KB |
| [56](https://data.open-contracting.org/en/publication/56) | Hungary · OpenTender | 2005-01-05 至 2025-01-01 | BY-NC-SA | 限非商用 · 停更 | 223,145 | 273,728 | 88,271 | 274,026 | 187.3 MB |
| [57](https://data.open-contracting.org/en/publication/57) | Iceland · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 3,959 | 4,717 | 0 | 4,688 | 1.8 MB |
| [131](https://data.open-contracting.org/en/publication/131) | India · Assam State Government Finance Department | 2022-09-29 至 2022-09-29 | 其他 | 另审 · 停更 | 34,232 | 0 | 0 | 0 | 1.9 MB |
| [77](https://data.open-contracting.org/en/publication/77) | India · Himachal Pradesh - CivicDataLab | 2020-08-25 至 2020-08-25 | CC BY | 初筛 · 停更 | 3,791 | 4,211 | 0 | 4,211 | 811.2 KB |
| [101](https://data.open-contracting.org/en/publication/101) | Indonesia · Indonesia Corruption Watch (ICW) | 1970-01-01 至 2025-07-30 | ODbL | 另审 | 1,303,374 | 1,086,425 | 0 | 1,086,441 | 201.0 MB |
| [58](https://data.open-contracting.org/en/publication/58) | Ireland · OpenTender | 2004-01-20 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 153,777 | 43,223 | 0 | 43,353 | 70.1 MB |
| [117](https://data.open-contracting.org/en/publication/117) | Italy · Autorità Nazionale Anticorruzione (ANAC) | 2020-01-01 至 2025-05-01 | CC BY | 初筛 | 427,306 | 241,523 | 136,630 | 289,004 | 130.9 MB |
| [141](https://data.open-contracting.org/en/publication/141) | Italy · Ministry of Infrastructure and Transport | 2022-01-04 至 2024-01-10 | 其他 | 另审 · 停更 | 3,385 | 7,080 | 0 | 6,773 | 2.1 MB |
| [28](https://data.open-contracting.org/en/publication/28) | Italy · OnData | 2020-10-15 至 2020-10-15 | CC BY | 初筛 · 停更 | 61,958 | 61,958 | 61,958 | 64,459 | 12.8 MB |
| [87](https://data.open-contracting.org/en/publication/87) | Italy · OpenTender | 2007-01-02 至 2024-03-13 | BY-NC-SA | 限非商用 · 停更 | 3,713,206 | 2,337,981 | 0 | 2,300,163 | 3.3 GB |
| [13](https://data.open-contracting.org/en/publication/13) | Kenya · Makueni County | 2021-04-30 至 2022-02-19 | BY-NC-SA | 限非商用 · 停更 | 796 | 728 | 705 | 728 | 564.5 KB |
| [147](https://data.open-contracting.org/en/publication/147) | Kenya · Public Procurement Regulatory Authority (PPRA) | 2018-07-27 至 2026-11-30 | 未列链接 | 另审 | 265,143 | 109,781 | 109,781 | 80,481 | 41.0 MB |
| [115](https://data.open-contracting.org/en/publication/115) | Kosovo · Public Procurement Regulatory Commission (PPRC) | 2016-03-25 至 2026-03-06 | 未列链接 | 另审 | 75,710 | 0 | 0 | 0 | 22.4 MB |
| [29](https://data.open-contracting.org/en/publication/29) | Kyrgyzstan · Ministry of Finance, Public Procurement Department | 2022-01-02 至 2022-09-07 | 未列链接 | 另审 · 停更 | 753,825 | 2,101,141 | 499,342 | 0 | 996.3 MB |
| [60](https://data.open-contracting.org/en/publication/60) | Latvia · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 160,783 | 326,092 | 0 | 315,385 | 83.4 MB |
| [156](https://data.open-contracting.org/en/publication/156) | Liberia · Public Procurement and Concessions Commission (PPCC) | 2024-12-18 至 2026-12-01 | 其他 | 另审 | 1,554 | 429 | 0 | 429 | 712.3 KB |
| [68](https://data.open-contracting.org/en/publication/68) | Lithuania · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 204,049 | 169,585 | 25,255 | 171,080 | 103.5 MB |
| [69](https://data.open-contracting.org/en/publication/69) | Luxembourg · OpenTender | 2006-01-01 至 2024-12-30 | BY-NC-SA | 限非商用 · 停更 | 13,307 | 8,419 | 0 | 8,499 | 5.6 MB |

### M–R

| ID | 目录名称 | 覆盖期 | 许可 | 筛选 | 招标 | 授标 | 合同 | 供应商 | 压缩包 |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| [70](https://data.open-contracting.org/en/publication/70) | Malta · OpenTender | 2006-01-01 至 2024-12-30 | BY-NC-SA | 限非商用 · 停更 | 11,494 | 8,421 | 0 | 8,527 | 4.4 MB |
| [112](https://data.open-contracting.org/en/publication/112) | Mexico · Comisión Estatal para el Acceso a la Información Pública Sinaloa (CEAIP) | 2022-07-14 至 2023-06-06 | 其他 | 另审 · 停更 | 7 | 8 | 8 | 8 | 17.8 KB |
| [114](https://data.open-contracting.org/en/publication/114) | Mexico · Comisión de Transparencia y Acceso a la Información del Estado de Nuevo León (COTAI) | 2021-03-04 至 2024-08-16 | 其他 | 另审 · 停更 | 90 | 91 | 104 | 91 | 153.3 KB |
| [84](https://data.open-contracting.org/en/publication/84) | Mexico · Instituto Duranguense de Acceso a la Información Pública y de Protección de Datos Personales (IDAIP) | 2021-08-04 至 2024-06-10 | 其他 | 另审 · 停更 | 81 | 82 | 83 | 83 | 78.0 KB |
| [83](https://data.open-contracting.org/en/publication/83) | Mexico · Instituto Estatal de Transparencia, Acceso a la Información Pública y Protección de Datos Personales de Yucatán (INAIP) | 2021-03-25 至 2025-07-22 | 其他 | 另审 | 143 | 142 | 143 | 142 | 242.9 KB |
| [31](https://data.open-contracting.org/en/publication/31) | Mexico · Instituto Nacional de Transparencia, Acceso a la Información y Protección de Datos Personales (INAI) | 2020-05-28 至 2025-02-21 | 其他 | 另审 · 停更 | 1,272 | 1,343 | 1,355 | 1,242 | 1.8 MB |
| [100](https://data.open-contracting.org/en/publication/100) | Mexico · Instituto Veracruzano de Acceso a la Información y Protección de Datos Personales (IVAI) | 2021-08-04 至 2024-06-22 | 其他 | 另审 · 停更 | 18 | 26 | 25 | 30 | 122.4 KB |
| [95](https://data.open-contracting.org/en/publication/95) | Mexico · Instituto Zacatecano de Transparencia, Acceso a la Información y Protección de Datos Personales (IZAI) | 2021-05-12 至 2024-02-27 | 其他 | 另审 · 停更 | 98 | 98 | 100 | 24 | 71.3 KB |
| [96](https://data.open-contracting.org/en/publication/96) | Mexico · Instituto de Acceso a la Información Pública para el Estado de Guanajuato (IACIP) | 2024-03-22 至 2024-03-22 | 其他 | 另审 · 停更 | 1 | 2 | 1 | 1 | 2.2 KB |
| [98](https://data.open-contracting.org/en/publication/98) | Mexico · Instituto de Acceso a la Información Pública y Protección de Datos Personales del Estado de Oaxaca (IAIPOXACA) | 2021-08-20 至 2021-11-12 | 其他 | 另审 · 停更 | 3 | 3 | 3 | 3 | 19.8 KB |
| [99](https://data.open-contracting.org/en/publication/99) | Mexico · Instituto de Acceso a la Información y Protección de Datos Personales de Quintana Roo (IDAIPQROO) | 2021-09-14 至 2023-07-14 | 其他 | 另审 · 停更 | 4 | 4 | 4 | 4 | 5.4 KB |
| [97](https://data.open-contracting.org/en/publication/97) | Mexico · Instituto de Transparencia, Acceso a la Información Pública y Protección de Datos Personales del Estado de México y Municipios (INFOEM) | 2023-05-22 至 2023-11-17 | 其他 | 另审 · 停更 | 13 | 13 | 16 | 17 | 20.3 KB |
| [109](https://data.open-contracting.org/en/publication/109) | Mexico · Instituto de Transparencia, Acceso a la Información Pública y Protección de Datos Personales del Estado de Puebla (ITAIPUE) | 2021-11-03 至 2021-11-03 | 其他 | 另审 · 停更 | 4 | 4 | 4 | 4 | 6.6 KB |
| [111](https://data.open-contracting.org/en/publication/111) | Mexico · Instituto de Transparencia, Acceso a la Información Pública, Protección de Datos Personales y Rendición de Cuentas de la Ciudad de México (INFOCDMX) | 2021-09-22 至 2025-10-14 | 其他 | 另审 · 停更 | 173 | 172 | 181 | 187 | 83.4 KB |
| [148](https://data.open-contracting.org/en/publication/148) | Mexico · Municipio de Guadalajara | 2023-04-19 至 2026-04-29 | 其他 | 另审 | 200 | 265 | 274 | 280 | 941.2 KB |
| [33](https://data.open-contracting.org/en/publication/33) | Mexico · QuiénEsQuién.Wiki | 2022-03-03 至 2022-03-03 | BY-NC-SA | 限非商用 · 停更 | 1,661 | 1,661 | 1,661 | 1,697 | 570.3 KB |
| [132](https://data.open-contracting.org/en/publication/132) | Mexico · Secretaría Ejecutiva del Sistema Estatal Anticorrupción de Aguascalientes (SESEA) | 2025-11-04 至 2025-11-04 | BY-NC-SA | 限非商用 | 702 | 817 | 837 | 817 | 1.3 MB |
| [149](https://data.open-contracting.org/en/publication/149) | Mexico · Secretaría de Administración del Gobierno del Estado de Nuevo León | 2024-01-25 至 2026-09-11 | BY-NC-SA | 限非商用 | 22,139 | 21,691 | 12,404 | 21,691 | 7.8 MB |
| [32](https://data.open-contracting.org/en/publication/32) | Mexico · Secretaría de Movilidad y Planeación Urbana del Estado de Nuevo León | 2021-08-06 至 2025-01-29 | 其他 | 另审 | 379 | 368 | 364 | 365 | 5.9 MB |
| [34](https://data.open-contracting.org/en/publication/34) | Moldova · Ministry of Finance | 2018-10-18 至 2026-11-26 | 其他 | 另审 | 243,553 | 306,727 | 0 | 284,504 | 263.8 MB |
| [35](https://data.open-contracting.org/en/publication/35) | Nepal · Dhangadhi Sub-Metropolitan City | 2018-11-22 至 2023-08-09 | 未列链接 | 另审 | 3,525 | 3,525 | 3,525 | 1,730 | 606.2 KB |
| [36](https://data.open-contracting.org/en/publication/36) | Nepal · Public Procurement Monitoring Office (PPMO) | 2016-05-03 至 2018-08-13 | 未列链接 | 另审 · 停更 | 4,872 | 0 | 0 | 0 | 704.3 KB |
| [133](https://data.open-contracting.org/en/publication/133) | Netherlands · Ministry of Economic Affairs and Climate Policy | 2016-01-04 至 2026-10-01 | CC0 | 近期 | 139,654 | 146,382 | 147,706 | 149,184 | 70.3 MB |
| [71](https://data.open-contracting.org/en/publication/71) | Netherlands · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 156,211 | 160,081 | 0 | 164,866 | 86.5 MB |
| [107](https://data.open-contracting.org/en/publication/107) | Nigeria · Abia State | 2018-03-05 至 2021-10-21 | PDDL | 初筛 · 停更 | 113 | 113 | 113 | 113 | 37.0 KB |
| [127](https://data.open-contracting.org/en/publication/127) | Nigeria · Anambra State | 2014-03-10 至 2025-02-07 | PDDL | 初筛 | 182 | 182 | 182 | 182 | 66.3 KB |
| [37](https://data.open-contracting.org/en/publication/37) | Nigeria · Budeshi | 2016-09-28 至 2021-11-30 | BY-SA | 另审 · 停更 | 4,536 | 10,785 | 10,749 | 10,713 | 1.0 MB |
| [64](https://data.open-contracting.org/en/publication/64) | Nigeria · Bureau of Public Procurement (BPP) | 2021-05-03 至 2026-10-28 | 其他 | 另审 | 17,633 | 17,431 | 17,055 | 17,431 | 13.4 MB |
| [105](https://data.open-contracting.org/en/publication/105) | Nigeria · Cross River State | 2019-08-20 至 2021-06-18 | PDDL | 初筛 · 停更 | 16 | 16 | 16 | 16 | 9.7 KB |
| [86](https://data.open-contracting.org/en/publication/86) | Nigeria · Ebonyi State | 2020-04-06 至 2025-04-16 | PDDL | 初筛 · 停更 | 470 | 470 | 470 | 470 | 149.4 KB |
| [102](https://data.open-contracting.org/en/publication/102) | Nigeria · Edo State | 2018-04-17 至 2021-12-23 | PDDL | 初筛 · 停更 | 466 | 466 | 0 | 0 | 151.1 KB |
| [116](https://data.open-contracting.org/en/publication/116) | Nigeria · Ekiti State | 2021-09-25 至 2023-07-24 | PDDL | 初筛 | 25 | 15 | 12 | 0 | 45.7 KB |
| [104](https://data.open-contracting.org/en/publication/104) | Nigeria · Enugu State | 2021-08-20 至 2022-06-30 | PDDL | 初筛 · 停更 | 359 | 359 | 359 | 359 | 80.4 KB |
| [103](https://data.open-contracting.org/en/publication/103) | Nigeria · Gombe State | 2021-01-01 至 2023-05-19 | PDDL | 初筛 · 停更 | 131 | 134 | 134 | 134 | 35.2 KB |
| [118](https://data.open-contracting.org/en/publication/118) | Nigeria · Osun State | 2019-06-01 至 2026-07-13 | PDDL | 近期 | 492 | 492 | 492 | 492 | 130.7 KB |
| [106](https://data.open-contracting.org/en/publication/106) | Nigeria · Oyo State | 2019-01-30 至 2022-07-24 | 其他 | 另审 · 停更 | 304 | 0 | 0 | 0 | 39.0 KB |
| [125](https://data.open-contracting.org/en/publication/125) | Nigeria · Plateau State | 2022-09-19 至 2025-03-26 | 未列链接 | 另审 · 停更 | 166 | 140 | 16 | 140 | 24.7 KB |
| [163](https://data.open-contracting.org/en/publication/163) | Nigeria · Taraba State · Bureau of Public Procurement | 2026-10-30 至 2026-10-30 | PDDL | 近期 | 209 | 205 | 205 | 205 | 32.2 KB |
| [138](https://data.open-contracting.org/en/publication/138) | North Macedonia · OpenTender | 2011-01-03 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 260,901 | 14,277 | 1,313 | 14,193 | 125.7 MB |
| [72](https://data.open-contracting.org/en/publication/72) | Norway · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 82,893 | 62,972 | 0 | 63,378 | 48.5 MB |
| [120](https://data.open-contracting.org/en/publication/120) | Panama · Dirección General de Contrataciones Públicas | 2013-11-01 至 2024-04-11 | PDDL | 初筛 · 停更 | 345,640 | 37,436 | 0 | 37,425 | 137.1 MB |
| [63](https://data.open-contracting.org/en/publication/63) | Paraguay · Dirección Nacional de Contrataciones Públicas (DNCP) | 2011-01-03 至 2026-08-19 | CC BY | 近期 | 246,686 | 274,638 | 268,921 | 275,126 | 1.6 GB |
| [62](https://data.open-contracting.org/en/publication/62) | Paraguay · Ministerio de Hacienda | 2022-12-21 至 2022-12-22 | 其他 | 另审 · 停更 | 48,054 | 48,079 | 85,132 | 0 | 66.5 MB |
| [78](https://data.open-contracting.org/en/publication/78) | Peru · Central de Compras Perú Compras | 2021-08-02 至 2023-11-30 | 其他 | 另审 | 369,515 | 369,515 | 369,515 | 369,515 | 39.1 MB |
| [135](https://data.open-contracting.org/en/publication/135) | Peru · Organismo Especializado para las Contrataciones Públicas Eficientes (OECE) | 2003-01-01 至 2026-10-03 | CC BY | 近期 | 2,760,591 | 2,015,970 | 1,325,522 | 2,006,734 | 1.8 GB |
| [73](https://data.open-contracting.org/en/publication/73) | Poland · OpenTender | 2006-01-01 至 2022-08-22 | BY-NC-SA | 限非商用 · 停更 | 2,391,220 | 3,064,112 | 0 | 3,042,172 | 2.6 GB |
| [38](https://data.open-contracting.org/en/publication/38) | Portugal · Institute of Public Procurement, Real Estate and Construction (IMPIC) | 2019-11-25 至 2020-04-01 | CC BY | 初筛 · 停更 | 1,153,039 | 1,182,080 | 1,182,080 | 1,182,080 | 417.3 MB |
| [74](https://data.open-contracting.org/en/publication/74) | Portugal · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 1,752,900 | 1,597,710 | 1,480,413 | 1,599,699 | 554.1 MB |
| [75](https://data.open-contracting.org/en/publication/75) | Romania · OpenTender | 2007-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 448,018 | 1,006,432 | 0 | 1,039,620 | 395.3 MB |
| [145](https://data.open-contracting.org/en/publication/145) | Rwanda · Public Procurement Authority (RPPA) | 2013-12-14 至 2026-11-24 | BY-NC-SA | 限非商用 | 51,676 | 57,789 | 48,474 | 195,398 | 357.7 MB |

### S–Z

| ID | 目录名称 | 覆盖期 | 许可 | 筛选 | 招标 | 授标 | 合同 | 供应商 | 压缩包 |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| [139](https://data.open-contracting.org/en/publication/139) | Serbia · OpenTender | 2020-07-10 至 2022-05-26 | BY-NC-SA | 限非商用 · 停更 | 63,741 | 100,832 | 89,407 | 100,727 | 33.7 MB |
| [88](https://data.open-contracting.org/en/publication/88) | Slovakia · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 735,690 | 716,568 | 508,972 | 718,436 | 240.3 MB |
| [82](https://data.open-contracting.org/en/publication/82) | Slovenia · Ministry of Public Administration | 2017-02-23 至 2024-01-18 | PDDL | 初筛 · 停更 | 25,142 | 56,187 | 56,187 | 95,359 | 12.1 MB |
| [93](https://data.open-contracting.org/en/publication/93) | Slovenia · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 133,595 | 378,958 | 0 | 447,042 | 87.5 MB |
| [143](https://data.open-contracting.org/en/publication/143) | South Africa · National Treasury | 2017-02-01 至 2026-09-19 | PDDL | 近期 | 35,309 | 9,551 | 1,691 | 9,551 | 11.1 MB |
| [1](https://data.open-contracting.org/en/publication/1) | Spain · Municipality of Zaragoza | 2016-07-27 至 2025-03-13 | 其他 | 另审 | 3,317 | 3,081 | 2,881 | 3,081 | 1.4 MB |
| [89](https://data.open-contracting.org/en/publication/89) | Spain · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 4,198,472 | 4,483,165 | 6 | 3,077,506 | 1.4 GB |
| [90](https://data.open-contracting.org/en/publication/90) | Sweden · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 163,041 | 240,956 | 0 | 238,615 | 90.7 MB |
| [91](https://data.open-contracting.org/en/publication/91) | Switzerland · OpenTender | 2006-01-01 至 2024-12-31 | BY-NC-SA | 限非商用 · 停更 | 149,176 | 43,835 | 0 | 47,689 | 70.7 MB |
| [160](https://data.open-contracting.org/en/publication/160) | Taiwan · Agency Against Corruption (AAC) | 2008-04-10 至 2026-09-01 | 未列链接 | 另审 | 165 | 169 | 169 | 224 | 27.1 KB |
| [152](https://data.open-contracting.org/en/publication/152) | Tanzania · Public Procurement Regulatory Authority (PPRA) | 2022-02-22 至 2026-02-08 | BY-SA | 另审 | 547,332 | 308,769 | 21,312 | 308,769 | 357.3 MB |
| [158](https://data.open-contracting.org/en/publication/158) | Thailand · Bangkok Metropolitan Administration (BMA) | 2026-10-12 至 2026-10-12 | CC BY | 近期 | 48,383 | 5,363 | 48,383 | 3,548 | 6.7 MB |
| [130](https://data.open-contracting.org/en/publication/130) | Uganda · Public Procurement and Disposal of Public Assets Authority (PPDA) | 2015-07-31 至 2026-11-20 | 其他 | 另审 | 71,845 | 160,210 | 142,831 | 159,231 | 22.7 MB |
| [154](https://data.open-contracting.org/en/publication/154) | Ukraine · Prozorro | 2015-02-04 至 2025-09-08 | 未列链接 | 另审 | — | — | — | — | — |
| [128](https://data.open-contracting.org/en/publication/128) | United Kingdom · Contracts Finder | 2020-01-07 至 2026-12-02 | OGL | 近期 | 387,282 | 311,551 | 0 | 393,913 | 237.9 MB |
| [41](https://data.open-contracting.org/en/publication/41) | United Kingdom · Find a Tender Service | 2021-01-01 至 2026-12-11 | OGL | 三国 | 223,066 | 282,617 | 253,803 | 458,635 | 224.4 MB |
| [92](https://data.open-contracting.org/en/publication/92) | United Kingdom · OpenTender | 2006-01-01 至 2025-01-01 | BY-NC-SA | 限非商用 · 停更 | 660,914 | 663,937 | 0 | 674,801 | 368.4 MB |
| [39](https://data.open-contracting.org/en/publication/39) | United Kingdom · Scottish Procurement and Commercial Directorate (SPCD) | 2019-01-03 至 2026-11-27 | OGL | 近期 | 54,373 | 54,372 | 52,137 | 102,655 | 81.5 MB |
| [119](https://data.open-contracting.org/en/publication/119) | United Kingdom · Wales · Sell2Wales | 2022-04-01 至 2026-03-06 | OGL | 初筛 · 停更 | 11,117 | 11,495 | 10,537 | 19,010 | 11.2 MB |
| [155](https://data.open-contracting.org/en/publication/155) | United States · Procurement Services of the City of Portland | 2015-04-29 至 2026-03-10 | PDDL | 近期 | 15,365 | 10,243 | 10,243 | 10,252 | 22.3 MB |
| [43](https://data.open-contracting.org/en/publication/43) | Uruguay · Agencia Reguladora de Compras Estatales (ARCE) (API) | 2017-11-30 至 2026-10-11 | 其他 | 另审 | 246,870 | 796,647 | 0 | 796,647 | 180.5 MB |
| [42](https://data.open-contracting.org/en/publication/42) | Uruguay · Agencia Reguladora de Compras Estatales (ARCE) (Historical) | 1970-01-01 至 2024-12-31 | 其他 | 另审 | 584,970 | 1,652,763 | 0 | 1,568,711 | 310.6 MB |
| [3](https://data.open-contracting.org/en/publication/3) | Zambia · Public Procurement Authority (ZPPA) | 2016-08-10 至 2026-05-29 | CC BY | 近期 | 178,674 | 30,015 | 13,625 | 30,020 | 91.6 MB |
