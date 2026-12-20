# AI 获客中心服务配置

## 目的与范围

在「增长运营 → AI 获客中心 → 服务配置」管理 Hunter、Tavily、ImportYeti 和 AI 回复分析。服务与扣点上限沿用部署级共享口径，影响所有站点。页面需获客查询权限，读写配置另需 `growth:prospect:settings`。不更改业务员原有的搜索、扣点、邮箱验证、发信或客户访问权限。

## 获取密钥

| 服务 | 官方入口 | 操作 |
| --- | --- | --- |
| Hunter | [API Keys](https://hunter.io/api-keys)、[帮助](https://help.hunter.io/en/articles/1970956-hunter-api) | 登录后进入账户 API 区，建议为 TradeFlow 创建独立密钥，确认套餐支持域名搜索与邮箱验证 |
| Tavily | [控制台](https://app.tavily.com/)、[快速开始](https://docs.tavily.com/documentation/quickstart) | 登录后在 API Keys 取用或新建专用密钥 |
| ImportYeti | [官网](https://www.importyeti.com/)、[官方指引](https://docs.importyeti.com/docs/getting-started) | 注册邮箱后登录，依次进入 My Account、Settings、API Credits Settings，查看 API Key、剩余数据点和产品查询权限 |

只通过 HTTPS 或受信任的本机页面录入。上海机若尚无 HTTPS，可在拥有 SSH 权限的电脑执行 `ssh -N -L 127.0.0.1:18080:127.0.0.1:8080 ubuntu@123.206.121.79`，保持连接，使用 [本机后台](http://127.0.0.1:18080/growth/prospect) 重新登录并配置。不要在公网 HTTP 页面、聊天或工单中填写密钥。保存不发起付费请求，已配置不代表已通过供应商认证。轮换成功后在服务商控制台撤销旧密钥。

## 接口与存储

- `GET /api/growth/prospect-settings` 返回各项来源、版本、配置和启用状态、环境变量是否可用、既有每日限额及增长模型可用状态。没有任何明文、密文或尾号。
- `PUT /api/growth/prospect-settings/:name` 单项保存，提交 `revision`、`mode`。供应商支持 `custom`（必须提供新的 `apiKey`）、`off`（删除后台密钥并停用）、`inherit`（删除覆盖并恢复环境配置）。回复分析支持 `on/off/inherit`。按版本原子更新，冲突要求刷新。审计只留路径、操作者、时间和结果，跳过请求参数。
- `growth_prospect_setting` 每项一行，记录 name、mode、encrypted_key、revision、updated_by、updated_at。沿用 CredentialsCryptoService 及生产主密钥。未配置时继承环境，显式关闭优先于环境，解密失败保持关闭。配置不进入通用参数、任务载荷、浏览器持久存储或业务报表。
- API 入队及 Worker 执行前读取同一数据库，下一次调用生效，已在途的请求无法追回。每日扣点上限沿用服务器环境，零额度继续禁用。AI 分析默认继承 PROSPECT_REPLY_AI_ENABLED，打开前提示脱敏回复将发往已启用的增长模型，缺少模型时保留本地规则。开关不改变自动询盘、发信审批或手动生成开发信的逻辑。

## 验收

无配置权限不展示入口，直接请求受权限保护。覆盖新增、轮换、显式关闭、恢复继承、并发修改、错误密文、额度关闭、AI 开关和无站点场景。检查普通来源接口与管理接口均不回传密钥，保存及校验失败不记录请求体。
