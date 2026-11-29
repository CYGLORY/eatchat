# ADR-002: 批量导入 CSV/XLSX（前端解析 + 逐条复用 admin-catalog 写入）

## Status
Accepted (2026-08-20)；依赖 OPEN-DECISIONS 中"门店导入唯一键"待用户拍板。

## Background

需求：Web 管理后台支持 CSV/Excel 批量导入博主+门店。唯一判定规则（用户已确认博主侧）：
`platformAccountId + name`，已存在 → 跳过主体、仅把粉丝数在原值上更新；不存在 → 新增。
需要：模板下载、上传解析、预览校验、执行导入、结果报告。

约束：
- 所有写入必须经 `admin-catalog` 并进 `audit_logs`（AGENTS.md）。
- `admin-catalog` 现有写入为单实体 action（saveBlogger/saveStore），带幂等与乐观锁。
- 现有读接口 `listBloggers/listStores` 只支持按 status 筛选，返回摘要字段
  （id/name/status/revision/updatedAt），**不含 platformAccountId/followerCount**，
  因此无法在预览阶段判断"已存在/新增"，执行更新时也无法拿到当前 revision。

## Decision

1. **解析位置：前端解析（浏览器），后端强校验**。
   - 解析库：`xlsx`（SheetJS Community Edition，Apache-2.0，仅用读取能力）。
     XLSX 用 `XLSX.read(arrayBuffer)`；CSV 先按 UTF-8 读取，失败/乱码则用
     `TextDecoder('gbk')` 解码（浏览器原生支持），再解析为行。模板下载在前端用 Blob 生成。
   - 不上传文件到后端解析：无体验收益、增加上传端点和函数包体/载荷限制风险。
   - 正确性仍由服务端保证：每一行最终都走 `admin-catalog` 的 `admin-validation` 强校验，
     前端解析只做预览与即时反馈。
   - 行数上限 2000 行/次（MVP），超出直接报错，避免长时间任务。

2. **唯一判定与预览：新增只读 action `resolveImport`**。
   在 `admin-catalog` 增加只读 action：入参为行数组（type + 唯一键），服务端按
   `platformAccountId`（博主）或唯一键（门店）做 where 查询，返回已存在行的
   `{ id, revision, followerCount, name }`。一次调用完成全部行的"新增/更新"分类，
   预览页据此展示差异并让用户确认。
   - 博主唯一键：`platformAccountId + name`（已确认）。
   - 门店唯一键：Store 模型无 platformAccountId，按 OPEN-DECISIONS 当前倾向
     `name + cityName`，**待用户确认后定稿**；ADR 其余部分不受影响。

3. **执行：逐行调用现有 `saveBlogger`/`saveStore`，不新增批量写入 action**。
   - 新增行：`expectedRevision = 0`，不传 id。
   - 更新行：先按 `resolveImport` 返回的 `revision` 作为 `expectedRevision`；
     对博主仅改 `followerCount` 与 `followerCountUpdatedAt`，其余字段保持原值
     （前端先用 `getBlogger(id)` 取原值合并后再提交）；门店已存在 → 跳过。
   - 生产环境每行 `confirmedProduction = true`（导入前二次确认对话框）。
   - 每个 action 仍产生独立 `audit_logs` 记录，幂等与乐观锁机制原样生效。

4. **并发与性能（500 行级）**：前端以有界并发 8-10 执行（如 p-limit），带进度条与
   逐行结果报告（成功/跳过/冲突/失败+原因）。500 行 ≈ 50 批 × 约 10 并发，
   预计 30-60 秒，可接受。并发不超过 10，避免冲击事务存储与平台并发限制。

5. **冲突与幂等处理**：
   - revision 冲突（其他管理员并发编辑）：该行重试一次（重新 `resolveImport` 取最新
     revision、换新 operationId 再提交）；仍冲突则记为"冲突未应用"。
   - 网络超时/结果不确定：**复用同一 operationId 重放**，靠 `operationId+inputHash`
     幂等保证不重复写入。
   - operationId 规则：`import-<jobId>-<rowIndex>-<attempt>`；同一次尝试内失败重放复用，
     进入新 attempt（内容已变）时更换，避免"操作标识已被其他请求使用"冲突。

## Consequences

正面：
- 写入路径零新增：审计、幂等、乐观锁全部沿用现有实现，风险最低。
- 预览体验即时（前端解析）；服务端强校验兜底，前端解析错误不会落库。
- 结果报告天然具备（逐行状态）。

负面：
- 500 行需要约 500 次 callFunction + 1 次 resolveImport，属于管理端可接受量级，
  但需做并发控制与进度 UI，不能全串行。
- 需要给 `admin-catalog` 增加 `resolveImport` 只读 action（小改动，需测试）。

## Related ADRs
ADR-001（认证：Web 写入身份与审计身份）；ADR-003（部署）；ADR-004（前端栈）
