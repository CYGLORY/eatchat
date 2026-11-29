# Project Rules

## Scope And Stack

- This repository targets a native WeChat Mini Program using TypeScript, WXML, and WXSS.
- Follow WeChat official documentation first. Treat this file as the project-specific mandatory layer.
- Do not add uni-app, Taro, React, Vue, or another cross-platform framework unless the user explicitly approves a stack change.
- Do not include `吃咩Plus` in the product scope.
- Read `docs/wechat-mini-program-development-rules.md` before changing architecture, networking, storage, permissions, maps, authentication, performance, or release behavior.

## Project Structure

- Keep `app.ts`, `app.json`, and `app.wxss` at the Mini Program source root.
- Place pages under `miniprogram/pages/<page-name>/`; a page's `.ts`, `.json`, `.wxml`, and `.wxss` files must share the same path and base name.
- Place reusable UI under `miniprogram/components/` and reusable non-UI logic under focused `services/`, `models/`, and `utils/` modules.
- Keep request, authentication, storage, map, and logging responsibilities in separate modules.
- Keep TabBar pages and shared startup resources in the main package; place low-frequency feature domains in subpackages.
- Do not create a new abstraction unless it removes real duplication or isolates a meaningful responsibility.

## TypeScript And Data

- Type API responses, page data, component properties, custom events, route options, and storage records.
- Do not use `any` without a documented interoperability reason. Prefer `unknown` plus validation for untrusted values.
- Define each business entity once in the shared model layer. Pages must not redeclare divergent copies of the same entity.
- Validate HTTP status, business status, and response shape before writing network data to page state.
- Keep non-rendered and transient values outside `data`.

## Pages, Components, And Styles

- Pages handle routing, page state, and orchestration. Reusable interactions belong in custom components.
- Components accept inputs through `properties` and emit results through custom events; they must not mutate parent page data.
- Use lowercase component tags with hyphens. Do not use the reserved `wx-` prefix.
- Do not use ID selectors, attribute selectors, or tag selectors in component WXSS.
- Use stable `wx:key` values for lists; do not use the array index when an entity ID exists.
- Keep user-visible loading, empty, error, weak-network, and permission-denied states distinct.

## Lifecycle And State Updates

- Register the global application once and keep global state minimal.
- Start page-specific work in the appropriate page lifecycle and release listeners, timers, observers, and pending work when the page unloads.
- Do not update page state after unload.
- Send only view-required, minimal fields through `setData`; do not perform frequent full-object or full-list updates.
- Guard asynchronous results against stale route parameters and superseded requests.

## Network, Storage, And Security

- Production requests must use configured, ICP-filed HTTPS or WSS domains. Never rely on the developer-tool domain-validation bypass.
- Route requests through one request service that handles timeout, cancellation, HTTP status, business errors, login expiry, and user-safe messages.
- Never put AppSecret, access tokens, backend credentials, or privileged WeChat API calls in the Mini Program client.
- The server must validate identity, resource ownership, input shape, and authorization; never trust client-calculated permissions or distances.
- Namespace and version local-storage keys. Implement explicit migrations when a stored schema changes.
- Do not store secrets, precise-location history, or unnecessary personal information locally.

## Privacy And Permissions

- Request location, camera, album, and user-information permissions only in response to a user action that needs them.
- Provide a usable denial and error path. Do not repeatedly prompt users who decline.
- Keep the submitted privacy protection guide consistent with the privacy APIs used by the reviewed build.
- Use precise location only for maps, nearby stores, navigation, and check-in flows that visibly require it.
- Do not upload a file or transmit user-entered content until the user performs the explicit submit action.

## Product Boundaries

- Model bloggers, visit videos, stores, and store branches as separate entities connected by stable IDs.
- Store structured addresses and coordinates for stores; coordinate corrections require an auditable review record.
- Keep favorites, private stores, check-ins, reviews, corrections, and submissions behind dedicated service interfaces.
- Verify check-in distance on the server; a client distance is display-only evidence.
- Moderate user reviews, images, store submissions, and corrections before public display.
- Label AI-generated summaries as AI-generated and for reference only; retain the source video and generation version.

## Performance And Packaging

- Keep startup code and assets out of the main package unless the launch or TabBar flow needs them.
- Compress images to their rendered size, use thumbnails in lists, and load original media only on demand.
- Paginate or incrementally render long lists. Do not send an entire large result set through one `setData` call.
- Keep request concurrency below the current WeChat platform limit and show explicit timeout and interrupted states.
- Recheck package-size and API limits against the official documentation before release.

## Quality Gates

- Type checking, linting, unit tests, and document validation must pass before commit.
- Test request mapping, storage migration, geographic distance, permission denial, and stale asynchronous response logic.
- Verify major flows in WeChat DevTools and on current iOS and Android WeChat clients.
- Before review submission, verify service categories, privacy declarations, request domains, content moderation, third-party declarations, and production configuration.
- Experience-build verification must pass before submitting the production review build.

## Change Discipline

- Preserve unrelated user changes and keep edits scoped to the requested feature.
- Update `docs/wechat-mini-program-development-rules.md` when a platform rule or project-wide convention changes.
- Cite the official WeChat document and review date when changing a numeric platform limit.

## Git Repository Guard

- An external process (WorkBuddy safe-delete mechanism) repeatedly deletes `.git/refs/heads/` files. Before ANY git operation (`add` / `commit` / `log` / `status` / `diff`), run: `node scripts/git-ref-guard.mjs --fix`.
- When git reports `no commits yet`, `current branch appears to be broken`, or `ambiguous argument 'HEAD'`, the branch ref file is missing — run the guard script; it rebuilds the ref from reflog/packed-refs automatically.
- Never run `rm -rf .git` or other destructive git surgery before confirming the guard script cannot recover the branch ref.
- Persist the branch ref in BOTH `.git/refs/heads/codex/home-map-location` and `.git/packed-refs` (sorted by refname, full 40-char SHA); keep them in sync so losing either one is survivable.
- `packed-refs` must stay sorted by refname and use full SHAs; a 7-char abbreviation or wrong order makes git report `BUG: refs/packed-backend.c`.

---

# 中文翻译：项目规则

## 范围与技术栈

- 本仓库面向使用 TypeScript、WXML 和 WXSS 开发的原生微信小程序。
- 优先遵循微信官方文档，并将本文件视为项目级强制规则。
- 除非用户明确批准更改技术栈，否则不得引入 uni-app、Taro、React、Vue 或其他跨平台框架。
- 产品范围不得包含 `吃咩Plus`。
- 在更改架构、网络、存储、权限、地图、身份验证、性能或发布行为之前，必须阅读 `docs/wechat-mini-program-development-rules.md`。

## 项目结构

- 将 `app.ts`、`app.json` 和 `app.wxss` 保留在小程序源码根目录。
- 页面放在 `miniprogram/pages/<page-name>/` 下；同一页面的 `.ts`、`.json`、`.wxml` 和 `.wxss` 文件必须位于相同路径，并使用相同的基本文件名。
- 可复用 UI 放在 `miniprogram/components/` 下；可复用的非 UI 逻辑放在职责明确的 `services/`、`models/` 和 `utils/` 模块中。
- 请求、身份验证、存储、地图和日志职责必须分别置于独立模块中。
- TabBar 页面和共享启动资源保留在主包中；低频功能域放入分包。
- 除非新抽象能够消除实际重复或隔离具有明确意义的职责，否则不要创建新抽象。

## TypeScript 与数据

- 为 API 响应、页面数据、组件属性、自定义事件、路由参数和存储记录定义类型。
- 除非存在有文档说明的互操作原因，否则不得使用 `any`。对于不可信值，优先使用 `unknown` 并进行验证。
- 每个业务实体只在共享模型层定义一次。页面不得重新声明同一实体的差异化副本。
- 将网络数据写入页面状态前，必须验证 HTTP 状态、业务状态和响应结构。
- 不参与渲染的值和临时值必须放在 `data` 之外。

## 页面、组件与样式

- 页面负责路由、页面状态和流程编排；可复用交互应放入自定义组件。
- 组件通过 `properties` 接收输入，并通过自定义事件输出结果；组件不得修改父页面数据。
- 组件标签使用带连字符的小写形式，不得使用保留的 `wx-` 前缀。
- 组件 WXSS 中不得使用 ID 选择器、属性选择器或标签选择器。
- 列表必须使用稳定的 `wx:key` 值；当实体 ID 存在时，不得使用数组索引。
- 面向用户的加载、空数据、错误、弱网和权限被拒绝状态必须明确区分。

## 生命周期与状态更新

- 全局应用只注册一次，并将全局状态保持在最小范围。
- 在适当的页面生命周期中启动页面专属工作，并在页面卸载时释放监听器、定时器、观察器和待处理任务。
- 页面卸载后不得再更新页面状态。
- 通过 `setData` 仅发送视图所需的最少字段；不得频繁更新完整对象或完整列表。
- 必须防止过期路由参数或已被取代的请求所产生的异步结果生效。

## 网络、存储与安全

- 生产请求必须使用已配置且完成 ICP 备案的 HTTPS 或 WSS 域名，绝不能依赖开发者工具中的域名校验绕过选项。
- 所有请求统一通过一个请求服务处理，该服务负责超时、取消、HTTP 状态、业务错误、登录失效以及对用户安全友好的提示。
- 绝不能将 AppSecret、访问令牌、后端凭据或需要特权的微信 API 调用放入小程序客户端。
- 服务端必须验证身份、资源所有权、输入结构和授权；绝不能信任客户端计算的权限或距离。
- 本地存储键必须使用命名空间并带版本号；存储结构发生变化时，必须实现显式迁移。
- 不得在本地存储密钥、精确位置历史或非必要的个人信息。

## 隐私与权限

- 仅在用户执行确实需要相应权限的操作后，才请求位置、相机、相册和用户信息权限。
- 必须提供可用的拒绝处理和错误处理路径，不得反复提示已经拒绝授权的用户。
- 提交的隐私保护指引必须与送审版本使用的隐私 API 保持一致。
- 仅在地图、附近门店、导航和签到等明显需要精确位置的流程中使用精确位置。
- 在用户明确执行提交操作之前，不得上传文件或传输用户输入的内容。

## 产品边界

- 将博主、探店视频、门店和门店分店建模为独立实体，并通过稳定 ID 建立关联。
- 门店必须存储结构化地址和坐标；坐标修正必须留有可审计的审核记录。
- 收藏、私藏门店、签到、评价、纠错和投稿必须分别通过专用服务接口处理。
- 签到距离必须由服务端验证；客户端距离仅作为展示证据。
- 用户评价、图片、门店投稿和纠错在公开展示前必须经过内容审核。
- AI 生成的摘要必须标注为由 AI 生成且仅供参考，并保留来源视频和生成版本。

## 性能与分包

- 除非启动流程或 TabBar 流程需要，否则不要将启动代码和资源放入主包。
- 图片应压缩到实际渲染尺寸；列表中使用缩略图，仅在需要时加载原始媒体。
- 长列表应分页或增量渲染，不得通过一次 `setData` 发送完整的大型结果集。
- 请求并发数必须低于微信平台当前限制，并明确展示超时和中断状态。
- 发布前必须根据官方文档重新核对包体积和 API 限制。

## 质量门禁

- 提交前，类型检查、代码检查、单元测试和文档验证必须全部通过。
- 必须测试请求映射、存储迁移、地理距离、权限拒绝和过期异步响应处理逻辑。
- 必须在微信开发者工具以及当前的 iOS 和 Android 微信客户端上验证主要流程。
- 提交审核前，必须核验服务类目、隐私声明、请求域名、内容审核、第三方声明和生产环境配置。
- 提交生产审核版本前，体验版验证必须通过。

## 变更纪律

- 保留用户无关的现有改动，并将修改范围限定在请求的功能内。
- 平台规则或项目级约定发生变化时，更新 `docs/wechat-mini-program-development-rules.md`。
- 更改平台数值限制时，必须引用微信官方文档并注明核查日期。

## Git 仓库保护

- 外部进程（WorkBuddy safe-delete 机制）会反复删除 `.git/refs/heads/` 目录下的文件。**任何 git 操作（add / commit / log / status / diff）之前，必须先运行：`node scripts/git-ref-guard.mjs --fix`。**
- 当 git 报 `no commits yet`、`current branch appears to be broken` 或 `ambiguous argument 'HEAD'` 时，说明分支引用文件已丢失——运行巡检脚本，它会自动从 reflog / packed-refs 重建引用。
- 在确认巡检脚本无法恢复分支引用之前，**严禁**执行 `rm -rf .git` 或其他破坏性 git 操作。
- 分支引用必须**双写持久化**：`.git/refs/heads/codex/home-map-location` 和 `.git/packed-refs`（按 refname 排序、完整 40 位 SHA）同时保留，任一丢失都可恢复。
- `packed-refs` 必须按 refname 排序且使用完整 SHA；写成 7 位缩写或顺序错误会导致 git 报 `BUG: refs/packed-backend.c`。
