# 微信原生小程序开发规则

本手册适用于本仓库的微信原生小程序，技术栈为 TypeScript、WXML 和 WXSS。根目录 `AGENTS.md` 是必须遵守的简明规则；本手册解释执行方式、检查标准和官方依据。

## 规则等级

- **平台要求**：微信平台、基础库、审核或安全机制规定的约束。
- **项目要求**：本仓库为保证一致性、安全性和可维护性制定的强制规则。
- **推荐实践**：默认采用，但在有测试证据和评审结论时可以调整。

平台限制可能随微信版本变化。涉及包体、并发、隐私接口和审核规则时，发布负责人必须复核本文末尾的官方链接。

## 项目结构

```text
miniprogram/
├─ app.ts
├─ app.json
├─ app.wxss
├─ pages/
├─ components/
├─ services/
│  ├─ request.ts
│  ├─ auth.ts
│  ├─ storage.ts
│  ├─ map.ts
│  └─ logger.ts
├─ models/
├─ utils/
└─ assets/
```

**项目要求：**

- 页面四件套保持相同路径与文件名，例如 `pages/store-detail/store-detail.{ts,json,wxml,wxss}`。
- 页面负责路由、页面状态和业务编排；组件负责可复用界面与交互；服务负责外部能力和持久化。
- 模型层定义博主、探店视频、门店、分店、收藏、打卡、评价和纠错等业务实体。
- 禁止页面直接调用数据库、拼接鉴权头或散落读写缓存。
- TabBar 页面、启动页和公共启动依赖属于主包；低频详情、投稿、反馈和管理流程进入分包。

## 页面与组件

- 简单页面使用 `Page`。需要组件生命周期、复杂 properties 或复用行为的页面可以使用 `Component` 构造器。
- 组件通过 `properties` 接收数据，通过 `triggerEvent` 输出事件。
- 组件标签使用 `food-card` 形式，不使用 `wx-` 前缀。
- 组件 WXSS 不使用 ID、属性或标签名选择器。
- 页面必须分别呈现加载、成功、空数据、错误、弱网和权限拒绝状态。

```ts
type ViewState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'empty' }
  | { status: 'error'; message: string; retryable: boolean };
```

## TypeScript 与数据模型

- API 响应、页面 `data`、组件 `properties`、事件 `detail`、路由参数和缓存记录必须有类型。
- 对网络、缓存、二维码或第三方 SDK 返回的未知数据使用 `unknown`，经过运行时校验后再转换。
- 禁止复制业务实体定义。共享实体集中放入 `models/`。
- 金额使用整数分或明确的十进制定点表示；经纬度使用统一坐标系和字段名称。

```ts
interface StoreSummary {
  id: string;
  name: string;
  cityName: string;
  categoryName: string;
  averagePriceFen: number | null;
  latitude: number;
  longitude: number;
}
```

## WXML

- 列表使用稳定实体 ID：`wx:key="id"`。仅在数据没有稳定身份且不会重排时使用索引。
- 模板只做简单展示判断，不在 WXML 中堆叠业务计算。
- 交互元素提供清晰文本或无障碍说明；装饰图片不得承担唯一信息表达。
- 事件处理函数使用动词命名，如 `handleStoreTap`、`handleRetry`。

```xml
<view wx:for="{{stores}}" wx:key="id" bindtap="handleStoreTap" data-id="{{item.id}}">
  <text>{{item.name}}</text>
</view>
```

## WXSS

- 页面样式限制在页面作用域；可复用设计变量集中管理。
- 组件样式使用类选择器，不使用 ID、属性或标签选择器。
- 固定比例媒体使用稳定尺寸或 `aspect-ratio` 等约束，避免图片加载造成布局跳动。
- 页面必须验证窄屏、长文案、空状态和系统字体放大后的布局。

## 生命周期与状态更新

- `App` 只注册一次，全局数据保持最小。
- 在 `onLoad` 解析路由参数，在 `onShow` 处理每次回前台需要刷新的状态，在 `onUnload` 释放监听、定时器和观察器。
- 异步任务返回时校验页面是否已卸载、参数是否仍有效、请求是否已被更新请求替代。
- `setData` 只发送视图所需的最小变化。非渲染缓存、请求控制器和临时映射保存在实例字段或服务中。
- 长列表分页写入；禁止在滚动或地图移动事件中无节流地全量 `setData`。
- **一个页面里由同一个实体派生的视图字段，必须只经同一个推导函数产生。** 只要存在多条会写入该实体的路径（首屏本地渲染、SWR 缓存命中、网络刷新、登录回调、提交回调……），每条路径都要调用该推导函数后再 `setData`；不得图省事只 `setData({ profile })`。
  - 反面案例（2026-10-10 实际踩到）：`pages/profile/index.ts` 的 `handleLogin()` 只写 `setData({ profile, identityLabel, … })`，漏了 `deriveProfileState()`，于是派生字段 `displayIdLabel` 从未被计算，`wx:if="{{displayIdLabel}}"` 的编号徽标**永远不显示**；而同页的 `renderCachedOrLocal()` 与 `loadProfile()` 都走了推导——**只有登录这条路径漏了**，表现为"冷启动重进能看到、刚登录完看不到"。
  - 加剧因素：这类回调常会同时刷新 `lastLoadedAt`，使 `onShow` 在刷新 TTL 内不再触发，**掩盖了缺失的推导**，让问题看起来像"云端没返回数据"。排查时先确认渲染路径是否走了推导，再去怀疑服务端。
  - 推导函数要接收它需要的**全部**输入。例如 `deriveProfileState(profile, favoriteIds, loginAvailable, authenticated)` 需要收藏列表来计算数量，传空数组会把计数显示清零。
  - 必须配一条源码级回归断言：页面中不得出现绕过推导函数的裸实体赋值（见 `tests/pages/guest-entry-and-display-id.test.ts`）。

## 网络请求与错误模型

**平台要求：**

- 生产通信使用后台配置的 HTTPS/WSS 域名；域名需要符合微信配置和备案要求。
- 根据[官方网络文档](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)，`wx.request`、`wx.uploadFile`、`wx.downloadFile` 最大并发数为 10，WebSocket 最大并发数为 5。发布前必须复核该文档。
- `success` 回调只代表收到响应，仍需检查 HTTP 状态码和业务错误码。
- 服务端响应统一使用 UTF-8。

**项目要求：**

- 所有请求经 `services/request.ts` 发出。
- 请求服务统一处理超时、取消、业务错误、登录失效、日志脱敏和用户提示。
- 自动重试只用于幂等请求和瞬时网络错误，并使用有限次数与退避策略。
- 页面卸载或条件变化时取消不再需要的请求，或忽略其过期结果。

```ts
interface ApiEnvelope<T> {
  code: string;
  message: string;
  data: T;
  requestId: string;
}
```

## 本地存储

- 根据[官方存储文档](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/storage.html)，微信本地 storage 对同一用户、同一小程序的上限为 10 MB。
- 键名使用 `app:<domain>:<schema-version>:<key>` 命名空间。
- 缓存结构变化时编写显式迁移；迁移失败应清理对应业务缓存并重新拉取，而不是让页面崩溃。
- 不保存 AppSecret、访问令牌、精确位置历史或不必要的个人信息。
- 退出登录时只清理与账户绑定的数据，不使用无差别 `clearStorage` 破坏设备级配置。

## 登录与安全

- AppSecret 和 access_token 只存在于受控后端。
- OpenID 只能作为服务端识别信息的一部分，客户端传入的 OpenID 不能直接作为授权依据。
- 服务端校验登录态、资源归属、角色、输入结构、频率和幂等性。
- 上传文件校验类型、大小、扩展名、内容和存储路径；下载和跳转地址使用允许列表。
- 日志不得记录令牌、完整手机号、精确位置、原始用户内容或其他敏感数据。

## 隐私与权限

- 在用户点击地图定位、附近门店、打卡、上传图片等功能时再申请对应权限。
- 用户拒绝后保留手动选城、手动搜索或取消上传等降级路径。
- 不循环弹出授权请求；再次授权必须由用户主动触发并说明用途。
- 提审版本实际调用的隐私接口必须与用户隐私保护指引一致。
- 上传、评价、反馈和投稿在用户明确提交之前不得传输。

## 地图与地理数据

- 门店保存结构化地址、经纬度、坐标系、城市编码和数据来源。
- 地图显示距离可以在客户端计算，打卡有效性必须由服务端重新计算并校验时间与位置异常。
- 地图移动和缩放查询使用防抖、范围参数、分页和结果去重。
- 地址或坐标纠错进入审核记录，保留旧值、提交者、审核者和更新时间。
- 地址→经纬度解析只允许在服务端发起（`admin-catalog` 的 `geocodeAddress`），走腾讯位置服务 WebService（GCJ-02），密钥只存于云函数环境变量 `TENCENT_MAP_KEY`，不得进入小程序客户端或日志。

## 业务模块边界

- 博主、探店视频、门店和分店是独立实体，以稳定 ID 建立多对多关系。
- 收藏、私藏、打卡、评价、纠错和投稿分别由专用服务处理。
- 用户评价、图片、门店投稿和纠错在审核通过前不公开。
- AI 摘要保存来源视频、模型或生成版本、生成时间，并展示“AI 生成、仅供参考”。
- 外部导航、大众点评、B站和分享入口必须处理目标不可用、取消和返回状态。

## 性能与分包

**平台要求：**

- 根据[官方分包加载文档](https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages.html)，单个主包或分包不得超过 2 MB。
- 根据[官方分包加载文档](https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages.html)，全部普通分包总大小不得超过 30 MB；服务商代开发项目按官方文档的更低限制执行。
- 根据[官方性能文档](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/)，DNS 预解析域名最多配置 5 个。

**项目要求：**

- 主包只保留启动页、TabBar 页面和启动必需资源。
- 图片按渲染尺寸压缩，列表使用缩略图，详情按需加载原图。
- 列表使用分页或增量渲染；地图标记按视野加载和聚合。
- 发布前检查启动、首次渲染、`setData`、网络、帧率和内存。
- 数值限制在每次发布前对照官方文档复核。

## 测试矩阵

| 领域 | 必测内容 |
|---|---|
| 请求 | 成功、HTTP错误、业务错误、超时、取消、登录失效 |
| 缓存 | 首次读取、旧版本迁移、损坏数据、账户切换 |
| 权限 | 首次允许、拒绝、永久拒绝、重新授权、降级路径 |
| 地图 | 无定位、定位偏差、范围查询、重复门店、坐标纠错 |
| 页面 | 加载、正常、空数据、弱网、失败、长文案、窄屏 |
| 表单 | 必填、边界值、重复提交、提交失败后内容保留 |
| 生命周期 | 后台中断、快速返回、页面卸载后的异步结果 |

## 发布检查清单

- [ ] TypeScript 类型检查、静态检查和单元测试通过。
- [ ] 微信开发者工具无编译错误和未处理警告。
- [ ] iOS、Android 和开发者工具完成主要流程验证。
- [ ] 体验版验证地图、搜索、收藏、打卡、评价和反馈流程。
- [ ] 生产 HTTPS/WSS 域名、证书、备案和超时配置正确。
- [ ] 服务类目、隐私保护指引、内容安全和第三方服务声明完整。
- [ ] 包体、分包、网络并发和 storage 使用量符合当前官方限制。
- [ ] 审核版本使用生产配置，不包含调试开关、测试账户或开发密钥。

## 官方文档

- [小程序开发框架](https://developers.weixin.qq.com/miniprogram/dev/framework/)
- [目录结构](https://developers.weixin.qq.com/miniprogram/dev/framework/structure.html)
- [小程序配置](https://developers.weixin.qq.com/miniprogram/dev/framework/config.html)
- [注册小程序](https://developers.weixin.qq.com/miniprogram/dev/framework/app-service/app.html)
- [注册页面](https://developers.weixin.qq.com/miniprogram/dev/framework/app-service/page.html)
- [自定义组件](https://developers.weixin.qq.com/miniprogram/dev/framework/custom-component/)
- [网络](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)
- [存储](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/storage.html)
- [分包加载](https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages.html)
- [用户隐私保护指引](https://developers.weixin.qq.com/miniprogram/dev/framework/user-privacy/)
- [性能与体验](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/)
- [安全开发指南](https://developers.weixin.qq.com/miniprogram/dev/framework/security.html)

## 更新规则

- 修改平台数值限制时，在提交说明中记录官方链接和复核日期。
- 新增隐私 API、第三方 SDK、外部跳转或持久化字段时，同步更新隐私、安全和发布章节。
- `AGENTS.md` 与本手册发生冲突时，先修正文档；在冲突解决前执行更严格的规则。
