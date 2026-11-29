# 发布与回滚清单

AppID：`wx465d3563ab869d7f`；正式环境：`cloudbase-d8g56garxf565ee8a`。

## 本地交付门禁

- [ ] `npm ci` 与 `npm run verify` 通过，包含 6 个正式云函数的本地 bundle 和产物校验。
- [ ] 文档测试与单值事实源扫描通过；视频仅以 `VisitVideo` / `visit_videos` 表达，不保留 Blogger 或 AdminBloggerDraft 的单值视频字段。
- [ ] `develop` 本地编译主包和 `package-admin`；首页、搜索、收藏、详情、定位拒绝路径按人工清单验证。
- [ ] 无真实 OpenID、AppSecret、access token、云密钥、`ADMIN_OPENIDS`、`BOOTSTRAP_ADMIN_OPENIDS`、`ALLOW_SEED=true` 或真实数据进入 Git、日志或截图。

## 正式 schema v3 迁移验收

- [ ] 已获得“允许现在迁移正式 schema v3”的明确确认；未授权时没有访问、读取或写入真实 CloudBase。
- [ ] 已部署兼容 schema v2 的 `database-bootstrap`；函数状态不是 `FunctionCreating`、超时或不明状态。
- [ ] `inspect` 和 `plan` 均为只读成功，确认唯一缺失集合为 `visit_videos`；发现未知集合、未知数据、不同 schema 或权限异常时已停止。
- [ ] 临时开启集合创建后，仅创建 `visit_videos`；成功或失败后均已关闭引导开关。
- [ ] 两个 `visit_videos` 非唯一索引字段顺序正确，集合权限为 `ADMINONLY`；8 个正式集合和 11 个索引已回读确认。
- [ ] `recordVersion` 返回 `system_meta/environment.schemaVersion = 3` 和 `migration:3` 的当前 manifestHash；随后 `verify` 回读环境元数据和人工索引核对清单。
- [ ] `admin-catalog`、`catalog` 均在迁移回读成功后才以 `APP_ENV_KIND=production` 部署；每个函数保留上一版 bundle。

## 测试逻辑隔离

- [ ] `trial`（体验版）与 `release` 均连接 `cloudbase-d8g56garxf565ee8a`，仅使用 6 个无前缀正式函数和正式集合；`develop` 使用本地仓库，体验版不得冒充开发版完成本地验收。
- [ ] 测试逻辑集合不会随正式迁移自动创建，当前不存在可调用的 `test-*` 测试函数。
- [ ] 本地产物和待部署清单中不存在 `test-*` 包装函数；共享 `APP_ENV_KIND=test` 与 `test_` 集合命名空间仅作为历史实现保留。
- [ ] 如需恢复测试后端，已建立独立任务并重新核对包装入口、门禁、环境变量、集合、索引、权限、种子和临时管理员；所有云端动作均逐项获得明确确认。

## 迁移停止与回滚

1. 迁移前仅执行只读 `inspect` 和 `plan`，记录环境 ID、集合、索引和 schemaVersion；不以正式环境替代测试环境。
2. 集合、索引、权限、回读或 `recordVersion` 任一步失败时停止；失败时不自动删除已存在或刚创建的集合、索引和迁移记录，不用初始化或种子覆盖业务数据。
3. 正式环境写入需再次确认；没有新的明确确认时，不创建、迁移、清理、写入或部署任何真实环境资源。
4. 发布异常时停止提审和扩大影响，在小程序后台恢复上一可用版本，并保留上一版函数；恢复后仅验证目录读取、详情、收藏、权限拒绝和审计日志。

所有云函数上传、权限或索引变更、初始化、种子、体验版上传、提审和正式发布均属于需确认的外部操作。隐私、服务类目、内容安全、第三方声明、审计日志、主包/分包大小和本地 storage 使用须在提审前重新核验。
