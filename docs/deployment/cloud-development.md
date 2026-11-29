# 吃点啥云开发部署手册

适用 AppID：`wx465d3563ab869d7f`。本手册记录人工执行步骤；本地实现不创建云环境、部署函数、修改规则或写入数据。

## 环境边界

| 小程序版本 | 运行模式 | 允许连接的环境 |
|---|---|---|
| `develop` | 本地 | 不连接 CloudBase。 |
| `trial` | 停用 | 不初始化 CloudBase、不调用云函数、不回退本地假数据，也不改指正式资源。 |
| `release` | 云端 | 正式版连接 `cloudbase-d8g56garxf565ee8a`，仅调用无前缀正式函数和正式集合。 |

客户端不会解析或生成 `test-*` 函数名。正式函数固定使用 `APP_ENV_KIND=production`；集合名、前缀和环境类型不得由客户端传入。共享后端仍保留 `APP_ENV_KIND=test` 与 `test_` 集合命名空间实现，仅作为历史隔离能力，不代表当前存在可调用的测试函数或体验版后端。

当前正式函数固定为 `catalog`、`favorites`、`profile`、`admin-catalog`、`database-bootstrap`、`seed-dev-data`。本地构建和产物校验清单必须与这 6 个名称一致。

## 本地检查

在仓库根目录运行：

```powershell
npm ci
npm run verify
```

预期：类型检查、Lint、全部测试、6 个正式云函数 bundle 和构建产物检查全部通过。生成的 `cloudfunctions/*/index.js` 已被 Git 忽略。

## 正式 schema v3 迁移（人工、逐项确认）

开始前必须取得“允许现在迁移正式 schema v3”的明确确认，并记录当前 Git 脏文件边界和构建产物结果。未取得确认不得执行任何真实 CloudBase 操作。

1. 先部署兼容 schema v2 的 `database-bootstrap`，入口保持 `index.main`，环境变量为 `APP_ENV_KIND=production`。若函数显示 `FunctionCreating`、超时或状态不明确，立即停止并只读刷新，不调用下一步。
2. 从微信开发者工具执行只读 `inspect` 和 `plan`。预期报告代码 schemaVersion 3、环境 production、已有 schemaVersion 2，且唯一缺失正式集合为 `visit_videos`。发现未知集合、未知业务文档、不同 schema 或权限异常时停止。
3. 临时启用 `ALLOW_DATABASE_BOOTSTRAP=true`，仅执行一次 `applyCollections` 创建缺失的 `visit_videos`。预期 `createdCollections` 仅包含该集合，不创建管理员，不改现有业务文档；无论成功或失败，立即关闭该开关再调查。
4. 在 CloudBase 控制台创建 `visit_videos.status_updated`（`status` 升序、`updatedAt` 降序）和 `visit_videos.blogger_status_updated`（`bloggerId`、`status` 升序、`updatedAt` 降序）两个非唯一索引，并将集合权限设为 `ADMINONLY`。索引状态、字段顺序或权限无法确认时停止。
5. 回读集合、索引和权限；确认 8 个正式集合和 11 个索引均符合 `database-schema.md` 后，调用 `recordVersion` 登记 schemaVersion 3，并从该调用返回的 `migration:3` 记录保存 manifestHash；再调用 `verify` 回读 `system_meta/environment` 和人工索引核对清单。
6. 仅在上述回读全部成功后，依次部署 v3 `admin-catalog` 和 `catalog`，两者均使用 `APP_ENV_KIND=production`。每个函数状态明确正常后才继续，并保留上一版 bundle 作为函数级恢复点。

正式写入需再次确认。迁移失败时停止后续步骤，不自动删除集合、索引、迁移记录或任何既有业务数据。

## 测试逻辑命名空间

2026-07-31 已删除本地 6 个 `test-*` 包装入口及共享测试函数门禁，云端同名测试函数此前也已按授权删除。`trial` 当前明确不可用，不会初始化 CloudBase、调用 SDK、回退本地假数据或访问正式函数。

共享后端保留 `APP_ENV_KIND=test` 与 `test_` 集合命名空间实现，以便追溯历史测试隔离设计。恢复测试入口必须建立独立任务，重新设计包装入口、门禁、环境变量和验收流程，并对任何部署、集合、索引、权限或数据操作逐项取得明确授权；不得把 `trial` 直接改指正式函数。

正式迁移不创建 `test_visit_videos` 或其他 `test_*` 集合。任何未来测试种子都不得写入正式集合；测试结束后的开关关闭、临时管理员清理和数据保留策略必须在重新启用方案中重新确认。

## 地址解析（geocodeAddress）

门店编辑器“🔍 按店名/地址解析坐标”调用 `admin-catalog` 的 `geocodeAddress` action，由服务端代理腾讯位置服务 WebService API（地点搜索 `ws/place/v1/search`，无结果时回退地址解析 `ws/geocoder/v1`），返回 GCJ-02 坐标供编辑器回填。坐标、地址与门店其余字段一样通过 `saveStore` 落库并进入审核记录。

前置条件（人工、一次性）：

1. 注册/登录[腾讯位置服务](https://lbs.qq.com)，创建应用并生成 Key（WebService API，需开启 WebService 功能；个人开发者默认额度足够门店录入场景）。
2. 在 CloudBase 控制台为 `admin-catalog` 函数配置环境变量 `TENCENT_MAP_KEY=<Key>`（测试与正式环境分别配置，值不得提交仓库）。
3. 重新部署 `admin-catalog`（仍使用 `APP_ENV_KIND=production`）。未配置该环境变量时，`geocodeAddress` 返回 `UNAVAILABLE/地图解析服务未配置`，不影响其他管理功能。

可选：在腾讯位置服务控制台开启 SN 签名校验（需在代码中同步实现签名，当前实现使用纯 Key 鉴权）。

## Web 管理后台部署（2026-08-20，提交 `8f72b05`）

Web 后台（`web-admin/`）通过 `@cloudbase/js-sdk` callFunction 直连 `admin-catalog`。已完成的部署与配置：

1. 静态托管部署 SPA：`tcb hosting deploy ./dist -e cloudbase-d8g56garxf565ee8a --json`，62/62 文件；访问地址 `https://cloudbase-d8g56garxf565ee8a-1454002925.tcloudbaseapp.com`。
2. Auth：`tcb env login get` 确认 `UserNameLogin=true`（usernamePassword 已开启）、匿名/邮箱/手机登录关闭。
3. 安全域名：`tcb cors list` 确认托管域名已在白名单（2026-07-14 配置）。
4. publishable key：`tcb env apikey create "web-admin-spa"` 创建（KeyId `wS5MSgztTzWGJGdcF8701w`）；前端构建时经 `VITE_CLOUDBASE_PUBLISHABLE_KEY` 环境变量注入（`web-admin/src/services/cloudbase.ts`），值不提交仓库。
5. 函数代码部署：临时 cloudbaserc.json（仅本地、用后删除，避免 CLI 交互确认且不覆盖环境变量）执行 `tcb fn deploy admin-catalog --force --dir <函数目录> -e cloudbase-d8g56garxf565ee8a --json`。部署后回读确认 `Nodejs20.19`、`index.main`、`APP_ENV_KIND=production`、`TENCENT_MAP_KEY` 均保持不变，ModTime 更新为 2026-08-20 14:40:10，CodeSize `10383868`。待部署文件 SHA-256：`index.js=6F66B61FD5149A455DD327D53DAA637479061103A14F0B4BF7BFBB797555D549`、`package.json=4DFA741F7EB4D6AD0DE5A19320F49FD3FEED18E16CEDED6FD48A3C60473CE311`。
6. 最小调用验证：无身份 `getCapabilities` 返回 `UNAUTHENTICATED/无法确认用户身份`，与部署前行为一致，微信 openid 路径未回退。

身份解析（`admin-catalog`）：微信调用取 `getWXContext().OPENID` 经 SHA-256 哈希为管理员键；Web 调用优先取平台用户 `uid` 生成 `sha256('web:'+uid)` 候选键，二者任一匹配 `admins` 集合即可授权。Web 首次登录需现有微信 super_admin 调 `createAdmin` 建档。

注意事项：CLI 3.7.3 的 `tcb fn deploy` 在函数已存在时会进入交互式确认（`Update with merged config`），非交互环境会挂起；用临时 cloudbaserc.json 可跳过。`tcb hosting list`/`hosting detail` 新语法下同样会进入交互式环境选择。

### 发布 web-admin 前必须校验产物（2026-09-11 补充）

`VITE_CLOUDBASE_PUBLISHABLE_KEY` 来自**被 gitignore 的 `web-admin/.env.local`**（不入库）。该文件缺失时 `vite build` **不报错**，而是静默把 key 编译成空字符串 `accessKey:""`，产物看起来完全正常、能上传、`index.html` 也能打开——但线上所有 `callFunction` 调用都会失败。此坑已实际发生过一次（把线上正常后台打成故障版）。

发布前一律先跑校验，退出码非 0 就**不要部署**：

```powershell
cd web-admin; npm run build; npm run predeploy
```

`npm run predeploy` 会检查：入口内嵌的 publishable key 非空、入口引用的 chunk 都在 `dist/` 里、以及不存在 `callFunction` 误取 `data` 字段的已知回归。

若 `.env.local` 丢失导致校验不通过：从**仍带 key 的历史线上产物**里取回（`tcb hosting deploy` 只增不删，旧 chunk 仍在托管目录中），写入 `.env.local` 后重新构建：

```powershell
node outputs/restore-publishable-key.mjs            # 默认读 index-CrXiqe2z.js
node outputs/restore-publishable-key.mjs <旧入口>.js  # CDN 已刷掉该文件时换一个
```

该脚本只把值写进被忽略的 `.env.local`，不打印、不落库。若旧产物也已被清掉，只能到 CloudBase 控制台「环境 → 登录授权 → API Key」重新查看/新建 `web-admin-spa` 的 publishable key。

验证线上是否带 key（不打印凭据，只看长度）：`node outputs/verify-deploy.mjs`。

### 百度地图代理的 SN 签名编码（2026-09-11 修复）

`cloudfunctions/baidu-maps-proxy/index.js` 是**手写 JS、没有 TS 源**，因此既不被 `scripts/build-cloudfunctions.mjs` 构建、也被 eslint 的 `cloudfunctions/**/index.js` 忽略规则排除——改动它不会经过任何门禁，排查时容易漏看。

签名算法主体（官方[附录 sn 计算算法](https://lbsyun.baidu.com/faq/api?title=lbscloud/api/appendix)）：`sn = MD5(encodeURIComponent(path + '?' + query + sk))`。**这一层没错**——用官方文档给出的已知 AK/SK 反推，`encodeURIComponent(wholeStr) + sk` 的 MD5 恰好等于文档给出的 `7de5a22212ffaa9e326444c75a58f9a0`。

**坑在参数值的编码**：`encodeURIComponent` 会保留 `! ' ( ) *` 这五个 RFC3986 子分隔符，而百度服务端按 RFC3986 处理，于是**参数值里出现这些字符时返回 `status 211 APP SN校验失败`**。受影响的是真实 B 站门店名，例如：

- `外婆家(西湖断桥店)`
- `星巴克(杭州九堡龙湖国芳天街店)`
- `海底捞火锅(杭州湖滨银泰店)`
- 含 `'` 或 `*` 的店名

对真实接口逐个变体发送的受控实验结果：参数值用 `encodeURIComponent` → 211；参数值原样参与 sn → 211；参数值改用 **RFC3986（括号编码为 `%28`/`%29`）→ status 0 成功**。且「参与 sn 计算的字符串」与「实际请求 URL」**必须是同一套编码**。

修复即函数 `encodeParameter()`：在 `encodeURIComponent` 基础上补转义 `[!'()*]`。回归测试见 `tests/cloudfunctions/baidu-maps-sn.test.ts`（直接从 `index.js` 抽取实现来测，避免两边漂移）。

### ⚠️ 云函数返回体不能用 `code` 作为业务字段（2026-09-11 踩坑）

`@cloudbase/js-sdk` v3 的 `callFunction` 内部有这一行：

```js
if (A.code) return [2, q(e, null, A)];   // functions/dist/index.esm.js
```

只要返回体里 **`code` 为真值**（连字符串 `'OK'` 也算），SDK 就把**成功的业务响应判定为错误信封**，只把 `{ requestId, code, message }` 交给调用方，真正的业务数据被丢掉。调用方看到的是 `result === undefined` 且 `message === undefined`，于是只能报一句无意义的「云函数返回异常」。

排查这个坑最耗时的地方在于：**同一函数用 CLI `tcb fn invoke` 完全正常**（CLI 不走 SDK 那层），所以「CLI 实测通过」完全不能证明浏览器端可用。

因此 `src/cloudfunctions/baidu-maps-proxy/index.js` 的返回体统一改为 `{ ok: boolean, ... }`，并在文件头写明禁用 `code` 的原因。新增/修改任何客户端通过 SDK 调用的云函数时都要遵守这条。

另注：函数级安全规则（控制台 → 云函数 → 权限控制）只对**客户端 SDK 调用**生效，CLI/管理端调用不受限；规则值支持 `true`、`false`、`"auth != null"`、`"auth.loginType != 'ANONYMOUS' && auth != null"`，且需注意 `*` 通配与具体函数名的匹配优先级。无权限时网关返回 `EXCEED_AUTHORITY`（同样以 `{ code, message }` 形式 resolve，不是 reject）。




## 不得提交与回退

禁止提交 AppSecret、access token、云密钥、`ADMIN_OPENIDS`、`BOOTSTRAP_ADMIN_OPENIDS`、真实 OpenID、真实用户数据、`project.private.config.json` 和生成的函数 bundle；这些值也不得出现在日志或截图中。

函数部署失败时停止后续部署，保留上一版函数；体验验证失败时不提审。完整回滚和迁移停止条件见 `release-checklist.md`。
