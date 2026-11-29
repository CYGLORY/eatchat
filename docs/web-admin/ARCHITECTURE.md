# 架构设计文档 - 吃点啥 Web 管理后台 v0.1

> 产出：高见远（首席架构师）| 汇编：大湾区靓仔（项目总监）
> 日期：2026-08-20 | 状态：待用户确认
> 关联 ADR：ADR-001（认证）、ADR-002（导入）、ADR-003（部署）、ADR-004（前端栈）

---

## 1. 架构总览

**方案 C 变体**：Web 静态托管 SPA + `@cloudbase/js-sdk` 账号密码登录 + `app.callFunction` 直连现有 `admin-catalog` 事件函数。

- 不新建 HTTP 函数、不配置网关、不手写 token。
- 写入 100% 走原 `admin-catalog` 审计闭环，小程序 openid 路径零改动。

```
浏览器 SPA (Vite+React+AntD)
   │  @cloudbase/js-sdk
   │  1. signInWithPassword(username, password)   ← CloudBase Auth 平台托管
   │  2. app.callFunction({ name: 'admin-catalog', data })
   ▼
CloudBase 网关（校验会话，注入可信身份 openId/uid）
   ▼
admin-catalog 事件函数
   ├─ authorize(): 候选键鉴权（openid 路径不变 + web: 路径新增）
   ├─ 读：listBloggers/listStores/listVisitVideos/listAuditLogs/getDashboard/get*（原有）
   ├─ 写：saveBlogger/saveStore/saveVisitVideo/setStatus（原有，审计+幂等+乐观锁）
   ├─ 新增：createAdmin（super_admin 建档，带审计）
   └─ 新增：resolveImport（只读，导入唯一键预检）
```

## 2. 认证方案（ADR-001）

| 项 | 结论 |
|----|------|
| 登录方式 | CloudBase Auth 原生 `usernamePassword`（`signInWithPassword`），token 签发/校验/过期/刷新全平台托管，前端零密钥 |
| 路由守卫 | `auth.getSession()` 判断真实登录态 |
| 身份注入 | 扩展 `CloudFunctionContext{openId?, uid?, customUserId?, requestId}`；`index.ts` 用 node-sdk `auth.getUserInfo()` 解析 |
| 鉴权候选键 | 小程序：`hashOpenId(openId)`（不变）；Web：`'web:' + sha256(uid)` |
| 管理员建档 | 新增 `createAdmin` action（仅 super_admin，带审计）写 `admins` 集合 |
| 审计身份 | Web 管理员 `actorAdminId = web:<sha256(uid)>`，幂等键按管理员生效 |

## 3. 技术选型对比矩阵（ADR-004）

| 层 | 技术 | 版本锚定 | 决策 |
|----|------|----------|------|
| 前端框架 | Vite + React 18 + TS | react@18.x / vite@5.x / ts@5.x | 采用 |
| UI 组件 | Ant Design 5 | antd@5.x | 采用 |
| 图标库 | **@ant-design/icons**（纯 SVG） | @ant-design/icons@5.x | 采用（统一锁定一套，禁 emoji） |
| 路由 | React Router | react-router-dom@6.x | 采用 |
| 云 SDK | @cloudbase/js-sdk | @cloudbase/js-sdk@3.x | 采用 |
| 解析 | xlsx (SheetJS CE) + TextDecoder('gbk') | xlsx@0.18.5 | 采用（前端解析，后端强校验） |
| 并发 | p-limit | p-limit@4.x | 采用（导入执行） |
| 备选 | Vue3 + Element Plus | - | 团队更熟 Vue 时可重评 |

## 4. 批量导入技术方案（ADR-002）

| 环节 | 方案 |
|------|------|
| 解析 | 前端解析：XLSX 用 `XLSX.read()`；CSV 先 UTF-8，失败则 `TextDecoder('gbk')` 再解析；模板前端 Blob 生成 |
| 行数上限 | 2000 行/次（MVP），超出报错 |
| 唯一预检 | 新增只读 action `resolveImport`：一次调用按唯一键返回已存在行 `{id, revision, followerCount, name}`，分类「新增/更新/跳过」 |
| 执行 | 逐行复用现有 `saveBlogger`/`saveStore`（不新增批量写 action）；有界并发 8-10（p-limit）；500 行约 30-60s |
| 更新博主 | 仅改 `followerCount` + `followerCountUpdatedAt`，其余字段保持原值（先 `getBlogger` 取原值合并） |
| 门店已存在 | 跳过 |
| 生产环境 | 每行 `confirmedProduction = true`（导入前二次确认） |
| revision 冲突 | 该行重试一次（重取 revision + 新 operationId），仍冲突记为「冲突未应用」 |
| 网络不确定 | 复用同一 operationId 重放，靠 `operationId + inputHash` 幂等 |
| operationId | `import-<jobId>-<rowIndex>-<attempt>` |

## 5. 部署方案（ADR-003）

| 项 | 结论 |
|----|------|
| 形态 | `vite build` → CloudBase 静态托管（`tcb hosting:deploy ./dist -e cloudbase-d8g56garxf565ee8a`） |
| 开发/验收 | 默认域名 `*.tcloudbaseapp.com`（有访问频率限制，仅测试用） |
| 生产 | 绑定已备案自定义域名 + HTTPS |
| 一次性配置 | 开启 usernamePassword 登录；申请 publishable key；安全域名加托管域名；`admin-catalog` 函数安全规则允许已登录 Web 调用者；生产域名备案 + SSL |

## 6. 不可行警告

- 方案 A（HTTP 访问 + 自签 token）与方案 B（新建 web-admin HTTP 函数）均可实现但劣于 C：A 需自建 token 且网关不注入用户身份；B 复制写入逻辑产生第二写路径，违反审计闭环。均已否决（ADR-003）。
- 静态托管默认域名有访问频率限制，**生产必须绑定备案自定义域名**（CloudBase 官方要求）。

## 7. 待实现期任务

- `admin-catalog` 改动：身份解析（openId/uid）+ `createAdmin` + `resolveImport`，需补测试。
- 前端 spec 钉版本：react18 / antd5 / vite5 / xlsx0.18.5 / p-limit4 / @cloudbase/js-sdk3。
