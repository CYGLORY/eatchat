# B 站探店视频正式导入生产升级与迁移证据

更新时间：2026-07-31

正式环境：`cloudbase-d8g56garxf565ee8a`

## 文档职责

本文记录正式超级管理员升级和 schema v3 数据库迁移的当前生产证据，补齐两份实施计划与真实环境之间的状态覆盖。本文只证明明确列出的已验证结果，不把资源存在、本地测试或历史部署记录等同于线上 bundle、正式函数调用、release 页面或真机验收。

关联文档：

- [正式环境首个超级管理员受控升级计划](../superpowers/plans/2026-07-30-production-super-admin-promotion.md)
- [B 站探店视频正式数据导入计划](../superpowers/plans/2026-07-30-bilibili-visit-video-production-import.md)
- [当前项目问题台账](../project-issues.md)
- [项目当前进度](../project-progress.md)

## 当前结论

| 范围 | 状态 | 已验证结果 | 尚未完成 |
| --- | --- | --- | --- |
| 超级管理员升级 Tasks 1–4 | 已完成 | 当前事实基线确认唯一管理员为启用的 `super_admin`，`system_meta/bootstrap_admin` 存在 | 线上函数与部署提交、bundle 校验值仍需 BE-001 补证 |
| 超级管理员升级 Task 5 | 部分完成 | schema v3 数据库结构、权限和元数据已一致；6 个正式函数版本绑定和正式 `admin-catalog.getCapabilities` 均已完成 | `database-bootstrap.verify` 尚未形成函数级正式证据 |
| 视频导入 Tasks 1–7 | 已完成 | schema v3、本地服务端契约、管理与公开读取、页面和中文部署文档已有本地测试证据 | 不替代正式函数或页面验收 |
| 视频导入 Task 8 | 部分完成 | 8 集合、11 业务索引、8 个 `ADMINONLY` 权限、schemaVersion 3、`migration:3`、正式函数版本绑定和管理员能力均已回读 | `database-bootstrap.verify` 仍未形成函数级正式证据 |
| 视频导入 Task 9 | 已完成 | 两家门店、一个博主、两条视频均以草稿写入，五条审计和独立回读通过 | 无 |
| 视频导入 Task 10 | 部分完成 | 五个实体已发布，正式公开查询、数据库和 10 条审计回读通过 | release 页面、体验版和真机验收 |

## 授权与操作边界

- 用户已于 2026-07-31 明确授权执行 DB-001 至 DB-004 的正式环境变更和只读回查。
- DB-001 至 DB-004 授权下的云端修改仅包括：为 `visit_videos` 创建两个非唯一索引，并把集合权限从 `PRIVATE` 改为 `ADMINONLY`。
- 上述数据库结构操作未写入任何业务文档，未修改 `system_meta`、管理员、云函数、函数环境变量、路由、计费设置或其他集合；后续 Task 9 的独立授权和写入结果见下文专节。
- `relation_data_depart`、`sys_department`、`sys_user` 未执行结构、权限或数据操作。
- 后续用户已于 2026-07-31 要求 BE-004 等待复核并执行下一项任务，本次据此只执行 Task 9 的五个正式草稿写入和只读验收；不覆盖 Task 10 发布、覆盖、删除、图片上传、域名配置或其他生产变更。
- 随后用户再次要求该项等待复核并执行下一项任务；执行前已明确告知将下一项解释为 DATA-002 / Task 10。本次只发布五个既有草稿并执行公开查询、审计和独立回读，不上传体验版、不提审、不发布小程序版本，不修改域名、云存储、函数、权限或数据库结构。

## schema v3 数据库证据

### 操作前复核

- 环境状态：`NORMAL`，运行模式为 NoSQL，数据库实例状态为 `RUNNING`。
- 集合总数：11；项目 schema 集合为 8 个，另外 3 个集合归属仍待 DB-005 确认。
- `visit_videos` 文档数为 0，操作前仅有 `_id_`、`_openid_1` 两个默认索引，权限为 `PRIVATE`。

### DB-001

- 创建请求 ID：`4d96bcab-784f-4d99-a642-2efcf9e8f818`。
- 独立回读请求 ID：`ab9d35d0-5bce-4948-ac1d-40c27ea89171`。
- 结果：`visit_videos.status_updated` 为 `status ASC`、`updatedAt DESC`，`Unique=false`。

### DB-002

- 创建请求 ID：`5a32f548-5efe-4cd4-a7e2-4464e6b41a18`。
- 独立回读请求 ID：`b4baa84b-f757-467c-b58b-ee1dcf443389`。
- 结果：`visit_videos.blogger_status_updated` 为 `bloggerId ASC`、`status ASC`、`updatedAt DESC`，`Unique=false`。

### DB-003

- 权限更新请求 ID：`85866a7a-36e0-449d-886e-b15e775701da`。
- 独立回读请求 ID：`2126aa2b-c518-4d3a-a003-6c752c340b45`。
- 结果：`visit_videos` ACL 为 `ADMINONLY`。

### DB-004

- 8 个项目业务集合全部存在：`stores`、`bloggers`、`visit_videos`、`favorites`、`users`、`admins`、`audit_logs`、`system_meta`。
- 11 个业务索引的名称、字段顺序、方向和非唯一属性全部与仓库 `DATABASE_SCHEMA` 一致；平台默认 `_id_`、`_openid_1` 不计入业务索引总数。
- 8 个项目集合逐项回读为 `ADMINONLY`。
- `system_meta/environment` 回读为 `kind=production`、`schemaVersion=3`。
- `system_meta/bootstrap_admin` 存在。
- `system_meta/migration:3` 回读为版本 3，manifestHash 为 `c0d01950b35e22cfe3211b586c5156016dba6d141dce630247d05f88d2046ee1`。
- 本次只读取上述元数据，没有回退、覆盖或重新登记版本记录。

## Task 9 正式草稿导入证据

### 来源与写入前门禁

- B 站公开接口刷新时间为 `2026-07-31 14:50:48.119 +08:00`。两个视频接口和粉丝接口的 code 均为 0，两个 owner MID 均为 `1781681364`，昵称均为“特厨魏味-”，头像非空，粉丝数为 `523088`。
- B 站接口返回的两张封面 URL 使用 HTTP。为满足生产 HTTPS 边界，写入值只把 scheme 规范化为 HTTPS，未改变主机和路径；两个 HTTPS 地址分别返回 `200 image/jpeg`，内容大小为 79854 和 66209 字节，SHA-256 分别为 `cb94530ac668d70f823c1d6020671c4e6b5f60c19d4f005d855f4be09f8680a0`、`6d62e5ccbb7007e1a69edf7b88a2ccfb1448395efe7beacb8d81ce7d987f5218`。
- CloudBase 环境和数据库状态正常，`system_meta/environment` 为 `production/schemaVersion=3`，唯一启用管理员为 `super_admin`。当前微信登录态的正式 `admin-catalog.getCapabilities` 返回成功。
- 写入前通过正式管理函数串行确认五个确定性 ID 全部为 `NOT_FOUND`；独立数据库查询同样确认目标实体和对应审计均不存在。

### 串行写入结果

- `2026-07-31 15:01:08` 至 `15:01:16 +08:00`，通过正式 `admin-catalog` 依次执行 2 个 `saveStore`、1 个 `saveBlogger` 和 2 个 `saveVisitVideo`。所有调用均使用计划固定的 operationId、`expectedRevision=0` 和 `confirmedProduction=true`，开发者工具逐项返回成功，未执行状态发布调用。
- 两家门店：`store-xiamen-asan-dapaidang-yueyangxili`、`store-jieyang-luji-niurou-xincuiyuan` 均为 `draft/revision 2`；revision 2 来自博主创建事务同步双向关系，`bloggerIds` 均且仅包含 `blogger-bilibili-1781681364`。
- 博主：`blogger-bilibili-1781681364` 为 `draft/revision 1`，平台、MID、主页、头像、粉丝数、核验时间、地区和两个门店关系均与刷新输入一致。
- 视频：`video-bilibili-BV1F93i6AETB`、`video-bilibili-BV1LrKP6pEMT` 均为 `draft/revision 1`，BVID、服务端派生 sourceUrl、HTTPS 封面、博主和各自门店关系均正确。

### 独立回读与草稿隔离

- 实体回读请求 ID：门店 `917d8cfa-054b-472a-a535-317a04d6eccb`，博主 `3ddf1b90-ff68-4a9f-90e6-b06af8385f72`，视频 `83464f58-e334-45b4-a83a-f5557c0cfc89`。字段、状态、revision 和关系均与上述结论一致。
- 审计回读请求 ID 为 `f3609635-349d-4e31-93c8-891b671d521e`。五个目标恰有 5 条 `environmentKind=production` 的创建审计：2 条 `saveStore`、1 条 `saveBlogger`、2 条 `saveVisitVideo`。证据不记录 actor 标识、原始 OpenID、令牌或完整请求。
- 四个集合的完整总数回读为：`stores=2`、`bloggers=1`、`visit_videos=2`、`audit_logs=5`，与本次新增量完全一致，没有发现额外业务实体或审计。
- 正式 `catalog.listStores`、`catalog.listBloggers` 和按该博主执行的 `catalog.listVisitVideos` 均调用成功且返回空列表，证明五个草稿未泄露到公开目录。
- 微信开发者工具中的五次创建响应和独立数据库、审计回读均已通过。补充的管理接口二次输入因控制台未重新暴露可确认焦点而停止，没有盲目重发；该界面限制不影响已完成的实体、审计和公开过滤证据。
- Task 9 已完成，DATA-001 可关闭。在该时点 Task 10 / DATA-002 仍为 `待授权`，本节不代表任何实体已发布；后续授权和发布结果见下一节。

## Task 10 正式发布、公开调用与审计证据

### 发布前门禁

- 正式环境重新绑定为 `cloudbase-d8g56garxf565ee8a`，CloudBase 认证和环境状态均为 `READY`。
- 独立数据库回读确认两家门店为 `draft/revision 2`，博主和两条视频为 `draft/revision 1`；BVID、HTTPS 封面、双向关系、地址和坐标均与 Task 9 证据一致。
- 五个固定发布 operationId 在 `audit_logs` 中均不存在，未使用旧 revision 尝试覆盖。

### 串行发布结果

- `2026-07-31 15:22:30` 至 `15:22:40 +08:00`，在微信开发者工具当前微信登录态中通过正式 `admin-catalog` 串行执行 2 个 `setStoreStatus`、1 个 `setBloggerStatus` 和 2 个 `setVisitVideoStatus`，均携带计划固定的 operationId、预期 revision 和 `confirmedProduction=true`。
- `store-xiamen-asan-dapaidang-yueyangxili`、`store-jieyang-luji-niurou-xincuiyuan` 均返回并回读为 `published/revision 3`。
- `blogger-bilibili-1781681364`、`video-bilibili-BV1F93i6AETB`、`video-bilibili-BV1LrKP6pEMT` 均返回并回读为 `published/revision 2`。
- 五次调用依次输出 `TASK10_PUBLISH_OK`，最后输出 `TASK10_PUBLISH_COMPLETE 5`；没有自动下线、删除或补偿写入。

### 正式公开查询

- `catalog.getBlogger` 调用成功，返回博主 ID、昵称、头像、`52.3万粉丝`、B 站 MID、主页、地区、两个门店关系和 `published/revision 2`。
- 按该博主执行 `catalog.listVisitVideos` 恰返回两条：`BV1F93i6AETB` 对应厦门门店，`BV1LrKP6pEMT` 对应揭阳门店；两条均为 `published/revision 2`，sourceUrl 和 HTTPS 封面正确。
- 使用“阿三大排档”和“卢记牛肉”分别执行 `catalog.listStores`，各自恰返回目标门店；地址、GCJ-02 坐标、HTTPS 首图和博主关系正确，均为 `published/revision 3`。
- 正式公开响应未出现 `_id`、`searchText`、actor、operationId 或审计内容；查询请求 ID 分别为 `3fd99621-20df-429a-a1dc-296c2e154851`、`483b83bf-08af-4d05-bb9e-0641a089e168`、`f1f06855-2342-436f-a26d-9f16b7d88874`、`48f4fedd-9ce3-4b6e-9b30-643a65be28f2`。

### 独立数据库与审计回读

- 实体回读请求 ID：门店 `8f6ed771-6fa6-459b-a865-f93f3cb03596`，博主 `162b74ed-bbc2-44f2-85f1-ffa37de98f7d`，视频 `65403fec-39df-4485-9be1-3a0d44a82c95`。
- 审计回读请求 ID 为 `c642801c-db0e-4f2a-9860-a6571eda1e33`。五个目标合计恰有 10 条审计：5 条 Task 9 创建审计和 5 条 Task 10 发布审计；每个发布 operationId 恰出现一次，动作、targetType、before/after 状态和 revision 变化正确。
- 完整集合总数请求 ID 分别为 `ee969aa4-1f16-4d78-b18c-1deac39fde69`、`4a24ff33-3453-42d4-a404-9916598cca04`、`61429c13-a2e2-47ab-b9d2-89d8b8564912`、`93ee6558-0aec-424f-ae88-1aee8e2ccc77`；结果为 `stores=2`、`bloggers=1`、`visit_videos=2`、`audit_logs=10`。
- 证据文档不记录 actor 标识、原始 OpenID、令牌或完整调用请求。

### 页面验收边界

- 当前微信开发者工具运行的是 `develop`，仓库 `resolveCloudEnvironment()` 将其固定映射为本地仓库；当前模拟器中的本地示例数据不能作为正式页面证据。
- 因此本次不把 release 页面、B 站图片域名策略、体验版、iOS 或 Android 记为已验收，也未通过临时改代码或关闭域名校验绕过该边界。
- DATA-002 的正式数据发布、公开查询和审计验收已完成并可关闭；Task 10 仍因页面步骤未执行记为部分完成，页面和图片域名问题继续由 FE-001、FE-002 跟踪。

## 本地验证

- `tests/cloud/database-schema.test.ts`：8 个用例通过。
- `tests/docs/deployment-docs.test.ts`：2 个用例通过。
- `cloudfunctions/database-bootstrap/src/handler.test.ts`：67 个用例通过。
- 上述 3 个定向文件合计 77 个用例通过；本轮 `npm run verify` 进一步通过 TypeScript、ESLint、35 个测试文件的 365 个用例、6 个正式云函数构建和产物校验。
- 四份本轮文档的 Markdown 相对链接检查通过，问题台账 19 项固定字段检查通过，`git diff --check` 通过。
- CloudBase 语义复核未发现新增客户端直连权限、PG/MySQL 误路由、身份绕过或绕过云函数的全局数据访问；发布仍经过服务端微信身份、管理员和环境校验、生产确认、revision、事务及审计边界。当前环境明确为 NoSQL，`ADMINONLY` 与项目服务端访问边界一致。

## 未验证与剩余问题

- 6 个现网正式函数的代码包均已与具体 Git 提交和 bundle 哈希绑定，BE-001 已关闭；本项不再作为未验证缺口。
- 已通过 CLS 完成 6 个函数同一连续 24 小时时间窗的日志核验，BE-002 已关闭；其中一次 `admin-catalog` 的 `UNAVAILABLE` 已拆为 BE-004。
- 已回读微信开发者工具、小程序 SDK 和微信服务端认证的正式 `admin-catalog.getCapabilities` 成功记录，BE-003 已关闭；该证据不替代 release UI 验收。
- `admin-catalog`、`catalog` 已受控重部署并与提交绑定；`database-bootstrap` 也已有 bundle 绑定，但尚缺 `database-bootstrap.verify` 的函数级正式调用证据，因此原 Task 5 / 视频 Task 8 仍保持部分完成。
- `ALLOW_ADMIN_PROMOTION`、`ALLOW_DATABASE_BOOTSTRAP` 的当前线上配置未在本次授权范围内重新读取；不得仅凭数据库结果推断环境变量状态。
- Task 9 已完成；Task 10 的正式数据发布、公开查询、数据库和审计回读已完成，release 页面步骤未执行。
- release、体验版、iOS、Android 和 B 站封面生产域名兼容性均未验收。

## 后续入口

1. BE-001 至 BE-003 已关闭；继续等待 BE-004 的连续观察到期复核。
2. Task 9、DATA-001 已关闭，后续不得重复创建五个确定性实体。
3. Task 10 的数据发布子阶段和 DATA-002 已关闭；下一步为 FE-001、FE-002 的 release、体验版和真机验收，任何上传、提审、域名或图片迁移仍需单独授权。
4. 任何失败都保留当前资源状态并停止，不自动删除索引、集合、迁移记录或正式数据。
