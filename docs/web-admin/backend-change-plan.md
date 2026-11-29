# Web 管理后台后端改动方案（admin-catalog 扩展）

> 面向后端实现。契约以 `docs/web-admin/openapi.yaml` 为准，本文件描述代码级改动点与测试用例。
> 关联：ADR-001（认证）、ADR-002（导入）。

## 1. 身份解析（index.ts）

现状：`index.ts` 只用 `cloud.getWXContext().OPENID` 注入 `{ openId, requestId }`。

改动：
- 引入 `@cloudbase/node-sdk`，在 `main` 中读取调用方身份：
  ```ts
  import tcb from '@cloudbase/node-sdk';
  const userInfo = tcb.init({ env: cloud.DYNAMIC_CURRENT_ENV }).auth().getUserInfo();
  // 返回 { openId, appId, uid, customUserId }
  ```
- `CloudFunctionContext` 扩展为 `{ openId?, uid?, customUserId?, requestId }`：
  - `openId`：优先 `userInfo.openId`，缺省回退 `cloud.getWXContext().OPENID`（小程序路径向后兼容）。
  - `uid`：`userInfo.uid`（Web 账号密码登录时存在，openId 为空）。
  - `customUserId`：`userInfo.customUserId`（自定义登录时为开发者自定义 ID；本方案不使用，保留扩展位）。

约束：`@cloudbase/node-sdk` 需加入 `admin-catalog/package.json` 依赖；两套 SDK 读同一注入上下文，
互不冲突。不要回显 `userInfo` 或任何上下文到响应（安全约束）。

## 2. 鉴权（handler.ts authorize()）

候选键集合鉴权，任一命中且 `status=enabled` 即授权：

```ts
const candidates: string[] = [];
if (context.openId) candidates.push(hashOpenId(context.openId)); // 小程序（现状）
if (context.uid) candidates.push(sha256('web:' + context.uid));   // Web
for (const candidate of candidates) {
  const admin = await source.getAdmin(candidate);
  if (admin && admin._id === candidate && admin.status === 'enabled') {
    return { adminId: candidate, environmentKind, role: admin.role };
  }
}
throw new CloudFunctionError('FORBIDDEN', '没有管理员权限');
```

要点：
- **身份键必须是 64 位 hex**：`parseAuditDocument` 对 `actorAdminId` 强制
  `/^[a-f0-9]{64}$/`。Web 键 = `sha256('web:' + uid)`（前缀进哈希输入，不进存储 ID），
  不能写成字面 `'web:' + sha256(uid)`，否则每条审计写入校验失败。
- 候选键遍历顺序：先小程序后 Web；同一次请求两个候选同时命中时以先命中者为准
  （实际不会同时命中，因为小程序调用 uid 为空、Web 调用 openId 为空）。
- `requireOpenId` 仅保留给小程序路径；Web 路径不得依赖 openId。

## 3. createAdmin（新增写 action，仅 super_admin）

请求（见 openapi `CreateAdminRequest`）：
```
{ action:'createAdmin', identity:{kind:'web'|'wx', uid?|openId?}, role, status,
  operationId, confirmedProduction, expectedRevision:0 }
```
实现要点：
- 权限：`authorization.role === 'super_admin'`，否则 FORBIDDEN。
- 身份键：`kind==='web'` → `sha256('web:'+uid)`；`kind==='wx'` → `hashOpenId(openId)`。
- 写 `admins` 文档：`{ _id: key, role, status, createdByAdminId: authorization.adminId,
  createdAt, updatedAt }`；已存在同 `_id` → CONFLICT（或按 operationId 幂等返回既有结果）。
- 审计：需扩展 `cloudfunctions/shared/audit-documents.ts`：
  - `AuditAction` 增 `'createAdmin'`；
  - `AuditTargetType` 增 `'admin'`；
  - `StoredAuditDocument.before/after` 联合类型增管理员摘要值
    （`{ _id, role, status }`），`parseTarget` 支持 `'admin'`；
  - `before=null`，`after=管理员摘要`，`targetId=key`。
- 幂等：复用 `auditId(environmentKind, adminId, operationId)` + `inputHash` 机制；
  重复 operationId 返回首次结果。

## 4. resolveImport（新增只读 action）

请求（见 openapi `ResolveImportRequest`）：
```
{ action:'resolveImport', type:'blogger'|'store', rows:[{rowIndex, ...唯一键字段}] }
```
唯一键：
- blogger：`platformAccountId`（精确）+ `name`（精确）。
- store：`name`（精确）+ `cityName`（精确）。

查询策略（一次调用完成全部分类）：
- blogger：`bloggers.where({ platformAccountId: _.in(uniqueIds) }).get()` 一次取回，
  在内存按 `platformAccountId` 分组；对每个命中行再校验 `name` 是否一致，
  不一致时 `exists=true, nameMatches=false`（导入应跳过并告警，避免同 UID 重复建档）。
- store：`stores.where({ name: _.in(uniqueNames) }).get()` 一次取回，在内存按
  `name + cityName` 分组匹配（MVP 不新增索引，门店量级小，可接受）。
- 使用 `db.command.in`；单次 ≤2000 行（对齐导入上限）。若实现期平台对 in 列表长度有限制，
  前端分片多次调用即可（API 不感知）。

出参（每行）：
```
{ rowIndex, exists, id?, revision?, name?, followerCount?, nameMatches? }
```
- `exists=true` 返回 `id` + `revision`（作为后续 save 的 `expectedRevision`）；
  blogger 额外返回 `followerCount`（仅更新原值）。
- 未命中返回 `{ rowIndex, exists:false }`。

只读：不写库、不写审计；仍走 `authorize()`（未授权返回 FORBIDDEN）。

## 5. 测试用例清单（handler.test.ts 需补）

| # | 场景 | 输入 | 断言 |
|---|------|------|------|
| 1 | Web 身份授权 | context={uid, openId 空}，admins 存在 `sha256('web:'+uid)` 且 enabled | 通过，返回 role |
| 2 | Web 身份未建档 | 同上但 admins 无此键 | FORBIDDEN |
| 3 | Web 身份被禁用 | admins 存在但 status=disabled | FORBIDDEN |
| 4 | 小程序路径回归 | context={openId}，admins 存在 `hashOpenId(openId)` | 通过（现有用例保持绿） |
| 5 | createAdmin 权限 | catalog_admin 调用 | FORBIDDEN |
| 6 | createAdmin 正常 | super_admin + identity.kind=web | admins 写入 + audit_logs 增 createAdmin 记录 |
| 7 | createAdmin 身份键 | kind=web 与 kind=wx | `_id` 分别为 sha256('web:'+uid)/hashOpenId(openId) |
| 8 | createAdmin 幂等 | 同 operationId 重放 | 返回首次结果，不重复建档 |
| 9 | createAdmin 生产门禁 | production 且 confirmedProduction=false | FORBIDDEN |
| 10 | resolveImport blogger 分类 | 混有新增/已存在行 | exists 正确；已存在返回 revision+followerCount+nameMatches=true |
| 11 | resolveImport blogger name 不符 | 同 platformAccountId 不同 name | exists=true, nameMatches=false |
| 12 | resolveImport store 分类 | name+cityName 精确匹配/不匹配 | exists 正确 |
| 13 | resolveImport rowIndex 回传 | 乱序 rows | results 按 rowIndex 对应原行 |
| 14 | resolveImport 越界 | rows 空 / 超 2000 | INVALID_ARGUMENT |
| 15 | resolveImport 未授权 | 非管理员 | FORBIDDEN |

## 6. 对 SPEC 的一处更正建议

SPEC §6 表格 `admins._id` 写为「Web `web:sha256(uid)`」。字面含义（`'web:'` 前缀 + hex）
会触发审计 `parseHash` 校验失败（必须 64 位 hex）。正确写法为
**`sha256('web:' + uid)`（前缀参与哈希输入，存储 ID 为纯 64 hex）**。
请 PM 在 Spec 变更记录补一行更正，避免实现歧义。
