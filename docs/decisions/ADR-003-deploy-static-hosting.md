# ADR-003: Web 管理后台部署方案（CloudBase 静态托管 + js-sdk callFunction）

## Status
Accepted (2026-08-20)

## Background

需要把 Web 管理后台部署在 CloudBase 现有能力上（环境 `cloudbase-d8g56garxf565ee8a`），
并让浏览器安全调用现有 `admin-catalog` 事件云函数。候选形态：
- A. 给 `admin-catalog` 配 HTTP 访问服务（网关），Web 端直接 HTTP 调用 + 自签 token。
- B. 新建 `web-admin` HTTP 函数承载 Web API。
- C. 静态托管 SPA + `@cloudbase/js-sdk` `app.callFunction` 直连现有事件函数。

## Decision

采用 **方案 C：SPA 部署到 CloudBase 静态网站托管，前端用 `@cloudbase/js-sdk` 的
`app.callFunction` 调用现有 `admin-catalog`**，不新建 HTTP 函数、不配置 HTTP 网关路由。

1. **前端产物**：`vite build` 输出 `dist/`，部署到静态托管。
   - 开发/验收：默认域名 `*.tcloudbaseapp.com`（有访问频率限制，仅测试用）。
   - 生产：绑定已备案自定义域名 + HTTPS（CloudBase 官方建议），并在静态托管开启安全配置。
   - 部署命令（任选）：`tcb hosting:deploy ./dist -e cloudbase-d8g56garxf565ee8a`
     或 `tcb app deploy --framework vite -e ...`，或控制台上传。

2. **后端调用**：SPA 初始化 `@cloudbase/js-sdk`（`env` + `region` + publishable key），
   登录后 `app.callFunction({ name: 'admin-catalog', data })`。网关校验会话并注入可信身份，
   函数侧按 ADR-001 解析身份，写入仍走原事务与审计路径。

3. **一次性配置项（人工，部署前完成）**：
   - 开启 `usernamePassword` 登录方式；申请 publishable key（公开，可内嵌 SPA）。
   - 环境「安全域名」加入静态托管访问域名（js-sdk Web 调用需要）。
   - `admin-catalog` 函数安全规则允许已登录 Web 调用者（默认规则会拒绝匿名/未授权调用者）。
   - 生产域名 ICP 备案 + SSL 证书。

4. **明确不采用 A/B 的理由**：
   - A（HTTP 访问 + 自签 token）：需要自建 token 签发/校验/过期逻辑，安全面大，
     且网关直连不会注入 CloudBase 用户身份，等于放弃平台鉴权。
   - B（新 web-admin HTTP 函数）：需要复制 `admin-catalog` 的写入+审计逻辑，
     出现第二套写路径，违反"写入唯一入口"的审计闭环原则；HTTP 函数还需显式凭据与网关路由。

## Consequences

正面：
- 复用现有事件函数零改动（除 ADR-001 的身份解析扩展），审计闭环不变。
- 无新增服务形态：不引入 HTTP 函数/网关路由/CloudRun，运维面最小。
- 静态托管免费额度可覆盖 MVP；HTTPS 由平台提供。
- SPA 中仅含 publishable key（设计上公开），无任何密钥泄露面。

负面：
- 默认域名有访问频率与稳定性限制，生产必须绑定备案自定义域名。
- 前端 bundle 不能内置任何管理密钥；所有权限判定仍以函数侧 `admins` 集合为准。

## Related ADRs
ADR-001（认证）；ADR-002（导入）；ADR-004（前端栈）
