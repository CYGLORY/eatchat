# 正式云函数只读核验记录

核验日期：2026-07-31 至 2026-08-01

环境：`cloudbase-d8g56garxf565ee8a`

授权范围：先执行 BE-001 至 BE-003 的生产只读检查；后续用户明确授权修改并部署 BE-004 的安全诊断补丁，以及从已提交 worktree 受控重部署 `catalog`、`admin-catalog` 并云端回读。2026-08-01 的 BE-004 到期复核只查询认证、环境和 CLS，并更新本地证据文档。除已记录的两类函数代码更新外，本文件所述核验未写入数据库，未变更权限、环境配置、路由、日志配置或其他函数。

## 环境与函数清单

- CloudBase MCP 已登录并绑定目标环境；环境状态为 `NORMAL`，运行模式为 NoSQL。
- 当前仅有 6 个正式云函数，全部为 Event 类型、`Active/Available`、`Nodejs20.19`、入口 `index.main`，且唯一环境变量为 `APP_ENV_KIND=production`。
- 已取得每个线上 bundle 的平台 SHA-256。该 SHA-256 是云端包指纹；本地 `index.js` 的 SHA-256 不等价于包含依赖和打包元数据的云端 ZIP，不能据此推断二者相同。

| 函数 | 云端修改时间 | 平台 bundle SHA-256 | 已验证部署来源 |
| --- | --- | --- | --- |
| `catalog` | 2026-07-31 14:05:04 | `d1510cb17db3a15c652dbc6a2b809475702095819a60f4bf229796f8ee03b281` | `f2049c732dc70b2c4d9bebc1f10ac6deed53f625`（受控重部署） |
| `favorites` | 2026-07-29 20:46:34 | `7e0bb1d8a4a94be85fdd9275cca7961c1ba4abdb332d9d2e0cf3ed2478bfc6a7` | `3b844f257bbc7c90446760b7c2912175642c0c88` |
| `profile` | 2026-07-29 20:49:17 | `6a890c953a4c831931e0018dc53246925d27ac574924d5238d45de1a1526e6b7` | `3b844f257bbc7c90446760b7c2912175642c0c88` |
| `admin-catalog` | 2026-07-31 14:04:31 | `cdd2c449553db75bfa1ff46907d4424c657f4da04a04de1ab22c9a02921af122` | `f2049c732dc70b2c4d9bebc1f10ac6deed53f625`（受控重部署） |
| `database-bootstrap` | 2026-07-30 18:40:11 | `ed949ac94e780a5fc995729997574cf2d6e257c4e235a74dd3462a3644c330da` | `ee271fa54e18819cb42235fb2f23037bb47724c1` |
| `seed-dev-data` | 2026-07-29 20:56:16 | `5997e128e7a4cd209f34d5d3ba18d4bc6f016055b8d089b817424e500dffd3f0` | `3b844f257bbc7c90446760b7c2912175642c0c88`（已重建匹配） |

历史重建和本次受控部署共同形成 6 个正式函数的提交绑定。`admin-catalog` 的测试请求诊断和事务诊断分别源自 `63ad05c`、`1c46b4d`，并已随 `f2049c7` worktree 完整构建上线。后续仍应由 CI 或受控部署脚本持续生成提交、构建命令、本地入口文件 SHA-256、更新请求和云端 ZIP SHA-256 清单。

## 2026-07-31 bundle 重建与提交比对

- 本轮仅执行只读下载、解包和历史提交重建，使用 `esbuild`，参数为 `target=node18`、`platform=node`、`format=cjs`、`sourcemap=false`、`external=wx-server-sdk`；临时文件位于 `.codex-tmp/be001/`，不作为项目产物提交。
- 云端 ZIP 已保存并计算 SHA-256，均与上表平台指纹一致。重建结果如下：

| 函数 | 重建结果 | 可绑定提交 |
| --- | --- | --- |
| `favorites` | 逐字节匹配云端 ZIP | `3b844f257bbc7c90446760b7c2912175642c0c88` |
| `profile` | 逐字节匹配云端 ZIP | `3b844f257bbc7c90446760b7c2912175642c0c88` |
| `database-bootstrap` | 逐字节匹配云端 ZIP | `ee271fa54e18819cb42235fb2f23037bb47724c1` |
| `seed-dev-data` | 逐字节匹配云端 ZIP | `3b844f257bbc7c90446760b7c2912175642c0c88` |
| `catalog` | 当前 Git 历史未匹配 | 已扫描 `3ba5cfd`、`a793f4d`、`2fc9649`、`6b5f97e`、`3b844f2`、`3c3fa74`、`ae7a9ea` |
| `admin-catalog` | 当前 Git 历史未匹配 | 已扫描 `89bd82b`、`b52c169`、`3b844f2`、`423d3d8`、`2209c1f`、`ae7a9ea`、`1c46b4d` |

`admin-catalog` 原线上 v2 bundle 含事务诊断但不含本地测试请求字段诊断，说明它来自线上 v2 基线的临时补丁，不能绑定到当时的完整 Git 提交。该历史差异已通过下节受控重部署收口。

该轮历史调查未部署、不修改函数配置、不写数据库、不修改权限、不推送。后续受控重部署已另获用户明确授权。

## 2026-07-31 `catalog`、`admin-catalog` 受控重部署

- 部署来源：从提交 `f2049c732dc70b2c4d9bebc1f10ac6deed53f625` 建立 detached worktree。部署前只读回读 `system_meta/environment.schemaVersion=3`（请求 ID `6f72eb04-173f-4382-a8ca-cc8b9c992fbc`）和 `migration:3`（请求 ID `c2f6e24b-8117-4d96-863f-8adbb0397676`），manifestHash 为 `c0d01950b35e22cfe3211b586c5156016dba6d141dce630247d05f88d2046ee1`。
- 本地门禁：detached worktree 的 TypeScript 类型检查和 Lint 通过；两函数及数据库 schema 定向测试为 `3/3` 文件、`69/69` 用例通过，`cloud:build`、`cloud:verify` 通过。全量测试的 `34/35` 文件、`364/365` 用例通过，唯一失败为无关的前端 WXML CRLF 精确文本断言；主工作区同一提交的全量 `35/35`、`365/365` 已通过。
- 待部署文件：`catalog/index.js` SHA-256 为 `d3597421ae7dba17b2753586610a846ae5c251524afa720548f2950c3516dd31`，`package.json` 为 `185548cfd8cf67419421ce41cdaa65461ec3de162c6b7ef2e2e1c6a21b4492d0`；`admin-catalog/index.js` 为 `9c2cfa1b5c0d327575b86e651892049eaba13089a83d96dedfc76dc781f8fbc7`，`package.json` 为 `eb2a21603b6c787996450399e2876b75592fdeae2ce9af9c12e3bb7fe7fcda44`。
- 更新请求：`admin-catalog` 为 `64efb980-835f-4f5a-8bdc-f586f763710f`，随后 `catalog` 为 `c889cb50-cd5c-494b-acef-133c5056e0f9`。每个函数部署后均先回读为 `Active`、Event、`Nodejs20.19`、`index.main`、代码安装成功，且唯一环境变量仍为 `APP_ENV_KIND=production`；状态回读请求分别为 `489eba6e-2105-48d4-b5c3-d51ffac146be`、`5ef1705a-7a2c-404c-a81e-549ff9f22c43`。
- 云端包：`admin-catalog` ZIP SHA-256 为 `cdd2c449553db75bfa1ff46907d4424c657f4da04a04de1ab22c9a02921af122`，`catalog` 为 `d1510cb17db3a15c652dbc6a2b809475702095819a60f4bf229796f8ee03b281`。下载回读请求分别为 `84303103-f45b-4dd7-a607-19cb5375e715`、`71bf3e80-4142-44ec-95e2-e83c1de137b9`；两个 ZIP 各有 6405 个条目，根目录仅 `index.js`、`package.json`，这两个文件的 SHA-256 与 worktree 待部署文件逐字节一致。
- 内容回读：`catalog` 包含 `listVisitVideos` 和 `visit_videos`；`admin-catalog` 包含 `saveVisitVideo`、`admin-catalog-write-transaction-failure` 和测试环境请求字段诊断。最终函数列表请求 ID 为 `b2a2d039-4b80-442a-ad66-6609669f7f0e`，仅有 6 个正式函数且全部 `Active`。
- 最小调用：`catalog.listStores` 使用 `page=1,pageSize=1` 返回成功空列表，请求 ID `00f6029b-9a37-490f-8fa5-55a9cfbc1095`；无微信用户上下文的 `admin-catalog.getCapabilities` 返回预期 `UNAUTHENTICATED`，请求 ID `d0d37f1c-2b11-44d8-909a-8267a4830a15`。两次调用均未写入业务数据。
- 授权边界：本次只更新两个正式函数代码并只读回查；未修改运行时、入口、环境变量、权限、路由、数据库、其他函数或业务数据，未推送 Git。旧云端 ZIP 已在部署前保存为函数级恢复点。BE-001 已关闭；BE-004 的观察归因仍独立处理中。

## 24 小时日志核验

连续窗口：2026-07-30 11:42:15 至 2026-07-31 11:42:15。

- CLS 已开通。逐函数日志接口仍提示当前开发者工具版本不支持更多日志检索；改用 CLS 按函数完成记录回查。
- `catalog`、`favorites`、`profile`、`seed-dev-data`：窗口内无完成执行报告，未观察到运行时错误。
- `database-bootstrap`：15 条完成报告，7 条成功；其余为 1 条 `UNAUTHENTICATED`、5 条 `FORBIDDEN`、2 条 `INVALID_ARGUMENT`，均属于身份、门禁或输入拒绝路径。最长完成时长为 1048 ms。
- `admin-catalog`：3 条完成报告，1 条成功、1 条 `INVALID_ARGUMENT`、1 条 `UNAVAILABLE`。`UNAVAILABLE` 的请求正文不在脱敏证据范围内，无法仅凭日志确定根因，已作为 BE-004 单独跟踪。最长完成时长为 254 ms。

## BE-004 定向只读回查

- 授权范围：用户已授权继续生产只读调查；未调用业务写入、未部署或修改函数，未修改数据库、权限、日志配置或环境配置。
- 2026-07-30 全天 CLS 聚合显示，`admin-catalog` 的该类 `UNAVAILABLE` 仅对应 1 个不同的函数请求；同日命中 3 条是同一执行的响应、结束和完成报告，不是三次调用。2026-07-31 00:00 至本次查询时未发现新的同类完成请求。
- 该请求来自已认证的微信开发者工具调用。网关状态和函数完成状态均为成功，且无重试；`UNAVAILABLE` 是业务响应中的错误码。该调用发生冷启动，初始化 616 ms，函数执行 254 ms，内存使用约 24.5 MB。
- 线上函数详情返回的已部署代码显示，“管理员目录服务暂时不可用”只在写入事务捕获到非 `CloudFunctionError` 时生成。因此可确定为一次写入事务内的未分类异常，而不能确定为平台不可用、未认证或普通输入拒绝。CLS 没有记录请求 action、异常类型或底层数据源错误，不能在不新增安全诊断的前提下进一步归因。
- 本节未记录原始用户标识、请求体、请求 ID、网络地址、临时下载地址或令牌。BE-004 继续处理中；安全诊断代码与部署曾需要单独授权。

## BE-004 安全诊断补丁与部署回读

- 部署范围：2026-07-31 在用户明确授权下，仅更新正式 Event 函数 `admin-catalog` 的代码。线上原 v2 bundle 的 SHA-256 为 `803caef6b1a079c63eeec62b759516768f41d6456f8ebb3e68a35c2602bec983`；工作区同名函数包含尚未授权上线的 schema v3 视频 API 和用户未提交改动，未直接部署工作区产物。
- 最小补丁：以该线上 v2 bundle 为基线，仅为写入事务异常增加结构化 `console.info` 诊断。固定字段为 `diagnostic`、`requestId`、`action`、`stage`、`failureKind`、`errorCode`；`failureKind` 仅为 `dependency_unavailable` 或 `unexpected_exception`。日志不包含底层异常文本、原始身份、请求体、网络地址或临时下载地址。
- 部署后回读：函数已收敛为 `Active/Available`，仍为 Event、`Nodejs20.19`、入口 `index.main`，且唯一环境变量仍为 `APP_ENV_KIND=production`。新平台 bundle SHA-256 为 `cc479f86cd4b03e76b5a4f8c42247f1be4427c9fc9a3f1ce491309db5bc5a5ca`；已回读部署产物包含 `admin-catalog-write-transaction-failure`。
- 无写入验证：无用户上下文的只读 `getCapabilities` 调用返回预期 `UNAUTHENTICATED`，未以生产写入操作触发诊断日志。该结果只证明函数可执行且身份门禁未回退，不证明写入事务路径无故障。
- 结论：诊断能力已部署，BE-004 仍需在真实 release 管理流程出现同类失败时安全关联日志，或完成连续观察期后再判定是否关闭。该最小补丁当时不能建立线上 bundle 与 Git 提交的可信绑定；后续 `f2049c7` 受控重部署已补齐 BE-001，并继续保留同一脱敏诊断。
- 本地提交：事务诊断及其脱敏测试已提交为 `1c46b4d`；当时不等同于线上 bundle `cc479f86...` 的可复现部署来源。当前 `admin-catalog` 已由 `f2049c7` 完整构建上线，当前云端 ZIP SHA-256 为 `cdd2c449553db75bfa1ff46907d4424c657f4da04a04de1ab22c9a02921af122`。

## BE-004 连续观察阶段一

- 观察边界：以当前完整 bundle 上线时间 `2026-07-31 14:04:31 +08:00` 为连续窗口起点，本次查询截至 `2026-07-31 14:38:19 +08:00`，累计约 34 分钟；尚未达到 24 小时验收门槛。
- 环境前置：CloudBase 认证和环境绑定均为 `READY`，目标环境 `cloudbase-d8g56garxf565ee8a` 为 `NORMAL`，CLS 日志服务已开通。本次只执行 CLS 和函数状态只读查询。
- 关键词结果：`UNAVAILABLE`、`admin-catalog-write-transaction-failure`、`dependency_unavailable`、`unexpected_exception` 在该窗口均为零命中。
- 调用归类：窗口内仅有 1 个不同的 `admin-catalog` 函数请求。平台执行状态成功、无重试、耗时 6 ms；业务响应为 `UNAUTHENTICATED`，可确定在身份校验处结束，未进入管理写入事务，不能视为 BE-004 同类失败或诊断实例。
- 工具边界：逐函数日志接口仍返回“当前版本不支持更多日志检索”，本次继续以 CLS 的 `function_name`、`request_id` 和日志关键词完成交叉回查。
- 阶段结论：当前完整 bundle 上线后暂未观察到同类失败，但观察期不足，BE-004 保持 `处理中`。已建立 `2026-08-01 14:10 +08:00` 的一次性自动复核；到期后必须查询不少于完整 24 小时的同一窗口，再按验收标准决定是否关闭。
- 脱敏与授权：文档不保留平台请求 ID、业务请求 ID、用户标识、请求体、网络地址、令牌或底层异常文本。本阶段未调用生产业务写入，未修改函数、数据库、权限、路由、日志配置或环境配置。

## BE-004 连续观察阶段二与关闭

- 观察边界：本次复核时刻为 `2026-08-01 14:10:02 +08:00`。从当前完整 bundle 上线时间 `2026-07-31 14:04:31 +08:00` 起算，CLS 查询覆盖连续 24 小时 5 分 31 秒，超过约定的 24 小时门槛。
- 环境前置：CloudBase 管理认证为 `READY`，当前绑定环境为 `cloudbase-d8g56garxf565ee8a`；环境详情回读为 `NORMAL`，NoSQL 实例为 `RUNNING`，CLS 日志服务已开通。
- 目标故障：分别检索 `UNAVAILABLE`、`admin-catalog-write-transaction-failure`、`dependency_unavailable`、`unexpected_exception`，并使用限定 `admin-catalog` 的组合查询复核，五次查询均为零命中、`ListOver=true`、无翻页上下文。因此没有目标故障请求需要进一步关联归因。
- 请求完整性：限定 `function_name=admin-catalog` 的 START、Response、END 聚合计数均为 17；Response 聚合显示 17 次均为 `status_code=200`、`ret_code=0`，未发现平台执行失败或缺失结束记录。
- 业务分类：17 次请求中 11 次 `ok=true`、6 次 `ok=false`。失败信封按脱敏请求关联 ID 回查如下；只保留首尾各 4 位，不保留原始身份、请求体或响应数据。

| 脱敏关联 ID | 业务分类 | 耗时 | 归因 |
| --- | --- | ---: | --- |
| `d0d3...0a15` | `UNAUTHENTICATED` | 6 ms | 无微信用户上下文的部署后 `getCapabilities` 探测，止于身份校验 |
| `42eb...b1b1` | `NOT_FOUND` | 274 ms | DATA-001 写入前目标实体不存在检查 |
| `3e06...879d` | `NOT_FOUND` | 132 ms | DATA-001 写入前目标实体不存在检查 |
| `3689...3830` | `NOT_FOUND` | 150 ms | DATA-001 写入前目标实体不存在检查 |
| `9c22...32dd` | `NOT_FOUND` | 127 ms | DATA-001 写入前目标实体不存在检查 |
| `fa12...5b15` | `NOT_FOUND` | 131 ms | DATA-001 写入前目标实体不存在检查 |

- 成功请求：其余 11 次与既有时间线一致，分别为 1 次正式 `getCapabilities`、DATA-001 的 5 次正式草稿写入及 DATA-002 的 5 次正式发布。本次仅回查既有日志，没有重放任何调用。
- 关闭结论：当前诊断 bundle 上线后的完整窗口内不存在未解释 `UNAVAILABLE` 或安全诊断命中，满足 BE-004 验收标准，状态改为 `已关闭`。2026-07-30 的历史异常只能保留为“旧 bundle 写入事务内未分类异常”，没有证据恢复其底层根因；后续如出现任一目标标识，应作为新事件按脱敏关联 ID 重新登记。
- 授权边界：本阶段没有调用正式函数，没有生产写入，也没有修改函数、数据库、权限、路由、日志或环境配置。

## 正式管理员能力调用

CLS 在窗口内回读到一条来自微信开发者工具、小程序 SDK、微信服务端认证的 `admin-catalog.getCapabilities` 成功记录。脱敏响应为：

```text
environmentKind=production
role=super_admin
canManageCatalog=true
canViewAudit=true
requiresProductionConfirmation=true
```

本次管理端只读调用同一 action 返回 `UNAUTHENTICATED`，符合其不携带微信小程序用户上下文的预期，不能替代上述真实微信调用。稳定版开发者工具未提供可操作窗口，且本机没有 Nightly `wechatide`；未尝试登录、上传、预览或发布。
