# ADR-001: Web 管理后台认证方案（CloudBase Auth 用户名密码 + admin-catalog 身份扩展）

## Status
Accepted (2026-08-20)

## Background

「吃点啥」管理能力目前只存在于微信小程序端，由事件云函数 `admin-catalog` 承载。
该函数当前鉴权路径：`cloud.getWXContext().OPENID` → `hashOpenId(openId)` →
查 `admins` 集合（`_id = hashOpenId(openId)`，`status=enabled`）→ 通过后执行读写。
所有写操作（saveStore/saveBlogger/saveVisitVideo/setStatus）均写入 `audit_logs`，
并带 `operationId + inputHash` 幂等与 `expectedRevision` 乐观锁。

现在需要 Web 管理后台（浏览器）以账号密码登录。浏览器没有微信 OPENID，
但写入必须继续走 `admin-catalog` 的审计闭环，且不得破坏小程序端现有 openid 鉴权路径。

候选方案：
- A. 给 `admin-catalog` 配置 HTTP 访问，Web 端自签 token，云函数校验 token（保留 openid 路径）。
- B. 新建 `web-admin` 云函数（HTTP 触发）承载 Web API，内部复用写入逻辑 + token 鉴权。
- C. CloudBase Web SDK 匿名登录 + 自定义登录票据（createTicket）。

## Decision

采用 **CloudBase Auth 原生「用户名密码」登录（方案 C 的简化版），不做自签 token、不新建 HTTP 函数**：

1. **登录**：Web SPA 使用 `@cloudbase/js-sdk`，`auth.signInWithPassword({ username, password })`
   完成账号密码登录。token（access_token/refresh_token）的签发、校验、过期、自动刷新全部由
   CloudBase Auth 平台托管，不在前端保存任何密钥，不用自写 JWT 逻辑。路由守卫用
   `auth.getSession()` 的 `data.session` 判断真实登录态（不用已废弃的 `getLoginState()`）。

2. **调用后端**：SPA 复用现有事件函数 `admin-catalog`，通过
   `app.callFunction({ name: 'admin-catalog', data })` 调用。**不新建 HTTP 函数、
   不配置 HTTP 网关路由**。CloudBase 网关校验调用方会话后，把可信身份注入函数上下文。

3. **函数内身份解析（唯一必须改动点）**：扩展 `CloudFunctionContext` 为
   `{ openId?, uid?, customUserId?, requestId }`。`index.ts` 中：
   - 小程序路径保持不变：`cloud.getWXContext().OPENID`。
   - 新增 Web 路径：用 `@cloudbase/node-sdk` 的 `app.auth().getUserInfo()` 读取
     `{ openId, uid, customUserId }`（Web 账号密码登录时 `openId` 为空、`uid` 存在）。
   `authorize()` 改为按候选键集合鉴权：
   - 小程序候选键：`hashOpenId(openId)`（与现状完全一致，向后兼容）。
   - Web 候选键：`sha256('web:' + uid)`。
   对每个候选键执行 `getAdmin(candidate)`，命中且 `status=enabled` 即授权；
   `adminId = 候选键`。

   ⚠️ 关键约束：`parseAuditDocument` 对 `actorAdminId` 强制 `/^[a-f0-9]{64}$/`（64 位 hex）。
   因此 Web 身份键**必须**是纯 64 位 hex（`sha256('web:' + uid)`），不能在 ID 中出现
   `'web:'` 字面前缀，否则每条审计写入都会校验失败。小程序/Web 的区分靠"哈希输入前缀"
   而非"存储 ID 前缀"，两者不冲突。

4. **Web 管理员建档**：在 `admin-catalog` 新增 `createAdmin` action（仅 super_admin 可调，
   带审计）。入参为 `{ identity: {kind:'web', uid} | {kind:'wx', openId}, role, status,
   operationId, confirmedProduction }`；服务端计算身份键（web→`sha256('web:'+uid)`，
   wx→`hashOpenId(openId)`）写入 `admins` 集合并记录 `audit_logs`（需扩展审计模型：
   `AuditAction` 增 `createAdmin`、`AuditTargetType` 增 `admin`、before/after 联合类型
   增管理员摘要值）。这保证"所有库写入均经 admin-catalog 且带审计"的 AGENTS.md 硬约束
   不被绕过。CloudBase Auth 侧的账号创建（用户名+密码）属身份供给，走控制台或
   `manageAppAuth(action="createUser")`，与目录数据写入无关。

## Consequences

正面：
- 零自研认证代码：密码哈希、token 签发/刷新/过期全部由 CloudBase Auth 托管，无密钥泄露面。
- Web 写操作仍走原 `admin-catalog` 事务路径，`audit_logs`、`operationId+inputHash` 幂等、
  `expectedRevision` 乐观锁 100% 保留；小程序 openid 路径零改动。
- 审计身份稳定：Web 管理员 `actorAdminId = sha256('web:'+uid)`（64 hex，满足审计 schema），
  幂等键 `sha256(environmentKind:adminId:operationId)` 按管理员生效。
- 相比方案 A/B：不手写 token 校验、不复制写入逻辑，改动面最小。

负面：
- 需要一次性控制台配置：开启 `usernamePassword` 登录方式、申请 publishable key、配置安全域名、
  调整 `admin-catalog` 函数安全规则允许已登录 Web 调用者。
- `admin-catalog` 需做一次小范围、可测试的扩展（身份解析 + createAdmin），改动面需测试覆盖。
- 同一人同时使用小程序与 Web 会产生两个管理员文档（两个审计身份）；MVP 接受，后续如需合并
  可再加 `loginKeys` 数组（单文档多平台身份），不在本次范围。

## Related ADRs
ADR-003（部署方案：静态托管 + js-sdk callFunction）
