# 第三方凭据清单

本文列出项目**所有需要第三方密钥/凭据的位置**，以及每个凭据的作用、读取代码、配置方式和机密性。
**本文不含任何真实密钥值**，只写变量名与位置。

> 结论先行：真正需要你申请的第三方密钥只有 **3 个**——云开发 publishable key、腾讯位置服务 key、百度地图 AK（+ 配套 SK）。
> 微信 AppSecret **不需要**；云开发的运行时临时凭据由平台**自动注入**。

## 一、总览

| # | 第三方服务 | 变量 / 标识 | 读取位置 | 配置在哪 | 必需性 | 机密性 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 微信小程序 | AppID `wx465d3563ab869d7f` | `project.config.json:2` | 项目配置（开发者工具绑定） | 必需 | **公开**标识 |
| 2 | 微信云开发 | 环境 ID `cloudbase-d8g56garxf565ee8a` | `miniprogram/config/environment.ts:4`、`web-admin/src/services/cloudbase.ts`、云函数 `TCB_ENV` | 客户端代码内 | 必需 | **客户端可见** |
| 3 | 微信云开发 | `VITE_CLOUDBASE_PUBLISHABLE_KEY` | `web-admin/src/services/cloudbase.ts:11` | `web-admin/.env.local`（构建时） | 管理后台必需 | **半机密**（应构建注入） |
| 4 | 微信云开发 | `TCB_AUTH_SECRET_ID` / `TCB_AUTH_SECRET_KEY` / `TCB_AUTH_SESSION_TOKEN`<br>`TENCENTCLOUD_SECRETID` / `TENCENTCLOUD_SECRETKEY` / `TENCENTCLOUD_SESSIONTOKEN` / `TENCENTCLOUD_EXPIRETIME` | `cloudfunctions/admin-catalog/src/index.ts:30-32`<br>`cloudfunctions/admin-catalog/src/storage.ts:52-56,170-172,213-215` | **平台自动注入，无需配置** | 必需 | 机密（自动轮换） |
| 5 | 腾讯位置服务 | `TENCENT_MAP_KEY` | `cloudfunctions/admin-catalog/src/handler.ts:1095` → `geocoder.ts` | 云函数 `admin-catalog` 环境变量 | 仅「地址解析」用 | **机密** |
| 6 | 百度地图开放平台 | `BAIDU_MAP_AK` + `BAIDU_MAP_SK` | `cloudfunctions/baidu-maps-proxy/index.js` | 云函数 `baidu-maps-proxy` 环境变量 | 仅后台选址检索用 | **机密**（AK 与 SK 配套） |
| 7 | Bilibili | 无需密钥 | `scripts/bili-proxy.py` | — | 非必需 | — |
| 8 | 微信 AppSecret | **不需要** | 代码中无 `cgi-bin` / `access_token` / `code2Session` 调用 | — | — | — |
| 9 | MySQL | **已不依赖** | 仓库内已无 `mysql` 引用 | — | — | — |

另有 2 个**可选**环境变量（都有默认值，可不配）：

| 变量 | 默认值 | 位置 | 用途 |
| --- | --- | --- | --- |
| `STORAGE_BUCKET` | `<envId>-1454002925` 形态的桶名 | `admin-catalog/src/storage.ts:41` | 覆盖云存储桶 |
| `TCB_REGION` | `ap-shanghai` | `admin-catalog/src/storage.ts:44` | 覆盖存储地域 |
| `APP_ENV_KIND` | 无（须显式） | `admin-catalog/src/index.ts:61`、`handler.ts:172` | `test` / `production`，决定集合命名空间 |

## 二、逐项说明

### 1. 微信小程序 AppID（公开标识）

- **用途**：开发者工具识别小程序、真机预览与上传。
- **位置**：`project.config.json:2` 的 `appid`。
- **机密性**：**不是密钥**。任何人抓到你的小程序网络请求都能看到 AppID。
- **配对密钥**：AppSecret —— **本项目不用**（见第 8 项）。

### 2. 微信云开发 环境 ID（客户端可见）

- **用途**：小程序与管理后台初始化云开发环境。
- **位置**：
  - `miniprogram/config/environment.ts:4` → `CLOUD_ENV_ID`
  - `web-admin/src/services/cloudbase.ts` → `CLOUDBASE_ENV_ID`
  - 云函数内由 `TCB_ENV` 提供
- **机密性**：**不是密钥**。每个小程序的 `cloud://` 资源 ID 里都含它；环境到期释放后即失效。

### 3. 云开发 publishable key（半机密，构建时注入）

- **用途**：管理后台（浏览器端）通过 `@cloudbase/js-sdk` 调用云函数时的环境标识凭据。
- **变量**：`VITE_CLOUDBASE_PUBLISHABLE_KEY`
- **读取**：`web-admin/src/services/cloudbase.ts:11`
- **配置**：`web-admin/.env.local`（**已被 gitignore**，不入库）
- **注入方式**：Vite 自动把 `web-admin/.env.local` 中 `VITE_` 前缀的变量注入 `import.meta.env`，构建时内联进产物。模板见 `web-admin/.env.example`（值为空）。
- **缺失后果**：后台所有云函数调用失败；`scripts/verify-web-admin-dist.mjs` 会在构建后校验并报错。
- **获取**：CloudBase 控制台 → 环境 → 访问管理。
- **机密性**：设计上可公开（会出现在前端产物里），但**不要写进仓库或文档**，应按构建注入处理。

### 4. 云开发运行时临时凭据（自动注入，无需申请）

- **变量**：`TCB_AUTH_SECRET_ID` / `TCB_AUTH_SECRET_KEY` / `TCB_AUTH_SESSION_TOKEN`，
  以及等价前缀 `TENCENTCLOUD_SECRETID` / `TENCENTCLOUD_SECRETKEY` / `TENCENTCLOUD_SESSIONTOKEN` / `TENCENTCLOUD_EXPIRETIME`。
- **读取**：`admin-catalog/src/index.ts:30-32`（优先 `TCB_AUTH_*`，回退 `TENCENTCLOUD_*`）、
  `admin-catalog/src/storage.ts`（COS 直连用的临时密钥）。
- **配置**：**不需要你做任何事**。云函数运行时由平台注入短时凭据，到期自动轮换。
- **注意**：本地跑测试或脚本时没有这些变量，需要换成你自己账号的长期密钥——但**只能放在本地环境变量里，不能提交**。

### 5. 腾讯位置服务 key（机密）

- **用途**：管理后台「地址解析」把中文地址转成坐标（`apis.map.qq.com` 的地点检索与地址解析）。
- **变量**：`TENCENT_MAP_KEY`
- **读取链路**：`admin-catalog/src/handler.ts:1095` 取 `environment.TENCENT_MAP_KEY` →
  传给 `geocoder.ts` → 请求 `https://apis.map.qq.com/ws/place/v1/search` 与 `/ws/geocoder/v1/`。
- **接口入口**：云函数 `admin-catalog` 的 `geocodeAddress` 动作（`admin-validation.ts:47` 白名单）。
- **配置**：CloudBase 控制台 → 云函数 `admin-catalog` → 配置 → 环境变量。
  **测试与正式环境要分别配置**，且值不得写入仓库。
- **缺失后果**：只有「地址解析/选址」功能不可用，其余功能正常。
- **获取**：腾讯位置服务控制台申请 key，并在控制台配置调用来源限制。
- **部署校验**：部署后需回读确认 `APP_ENV_KIND`、`TENCENT_MAP_KEY` 未被覆盖（见 `docs/deployment/cloud-development.md`）。

### 6. 百度地图 AK + SK（机密）

- **用途**：管理后台选址检索的另一个数据源，由云函数代理转发（绕过浏览器 CORS）。
- **变量**：`BAIDU_MAP_AK`、`BAIDU_MAP_SK`
- **读取**：`cloudfunctions/baidu-maps-proxy/index.js`
- **签名机制**：AK 开启了 **SN 签名校验**，`sn = md5(urlencode(path?params) + sk)`，
  因此 **AK 与 SK 必须配套**，缺一个都调用不通；签名串里参数顺序与编码必须与实际请求完全一致。
- **接口形态**：`event.action = 'search' | 'detail'`，另有 `query` / `region` / `uid` 参数。
- **配置**：CloudBase 控制台 → 云函数 `baidu-maps-proxy` → 配置 → 环境变量。
- **缺失后果**：仅影响后台「百度选址检索」这一条路径。
- **获取**：百度地图开放平台 → 应用管理 → 创建应用（服务端类型）→ 得到 AK 与 SK。

> ✅ **本仓库的现状**：`cloudfunctions/baidu-maps-proxy/index.js` 中 AK 与 SK **都从环境变量读取**，
> 源码内不含任何明文，可直接开源。你在部署时把自己的 AK/SK 填进云函数环境变量即可。

### 7. Bilibili（无需密钥）

- `scripts/bili-proxy.py` 只访问 Bilibili 公开接口，`wbi` 签名所需的两个 key 由公开接口实时派生
  （`get_wbi_keys()`），**不依赖 Cookie、SESSDATA 或账号密钥**。
- 可调参数（非密钥）：`BILI_MIN_INTERVAL_MS`、`BILI_RETRY_BACKOFF_MS`，用于限速与重试退避。

### 8. 微信 AppSecret（明确不需要）

- 代码中**没有** `cgi-bin/token`、`access_token`、`code2Session` 等需要 AppSecret 的服务端调用。
- 身份识别走云函数运行时自带的 `openid`（`wx-server-sdk` 提供），再把 openid 哈希成 `ownerId`。
- **结论**：不要给任何云函数配置 AppSecret，配了也是多余且增加泄露面。

### 9. MySQL（已移除）

- 仓库内已无 `mysql` 依赖或连接代码；仅在一条历史脚本注释里出现过 MySQL 字样。
- 若你手上还有旧的 MySQL 口令，属于历史遗留凭据，应作废。

## 三、配置位置速查

| 场景 | 配置位置 | 是否入库 |
| --- | --- | --- |
| 管理后台前端 | `web-admin/.env.local`（复制 `.env.example` 后填值） | **否**（gitignore） |
| 云函数（`admin-catalog`） | CloudBase 控制台 → 该函数 → 配置 → 环境变量：`APP_ENV_KIND`、`TENCENT_MAP_KEY`（可选 `STORAGE_BUCKET`/`TCB_REGION`） | **否** |
| 云函数（`baidu-maps-proxy`） | CloudBase 控制台 → 该函数 → 配置 → 环境变量：`BAIDU_MAP_AK`、`BAIDU_MAP_SK` | **否** |
| 小程序 | `project.config.json`（AppID）；`miniprogram/config/environment.ts`（环境 ID） | 是（均为公开标识） |
| 本地脚本/测试 | 你自己的 shell 环境变量 | **否** |

## 四、自检方法

```powershell
# 1) 全仓库扫一遍是否混入明文密钥（只报位置，不打印值）
node outputs/audit-secrets.mjs .

# 2) 后台构建产物是否已注入 publishable key（未注入会直接报错）
npm run build --prefix web-admin
node scripts/verify-web-admin-dist.mjs web-admin/dist

# 3) 云函数环境变量是否被部署覆盖（部署后必查）
#    CloudBase 控制台 → 云函数 → 配置 → 环境变量，确认 APP_ENV_KIND / TENCENT_MAP_KEY / BAIDU_MAP_* 仍在
```

## 五、轮换建议（按优先级）

| 优先级 | 凭据 | 原因 |
| --- | --- | --- |
| **高** | 若你用旧项目遗留的百度地图 AK/SK | 旧值曾以明文存在于开发库历史中，应按泄露对待，重新申请一对新的 |
| **高** | 若你复用旧项目的 `TENCENT_MAP_KEY` | 同上，建议重新申请 |
| 中 | 你新申请的 publishable key | 会内联进前端产物，属半公开；按构建注入、不写进仓库即可 |
| 低 | AppID / 环境 ID | 公开标识，无需轮换 |

> 首次部署请直接申请**全新**的 AK/SK 与位置服务 key，不要沿用任何历史值。

## 六、本仓库的安全状态

本仓库（GitHub：`CYGLORY/eatchat`）已按以下方式处理凭据：

- **不含任何密钥值**：对整个仓库（含 git 历史）做过完整扫描确认；
- `baidu-maps-proxy` 的 AK/SK 均从环境变量读取，源码无明文；
- `web-admin/.env.example` 只保留空值模板；
- AppID 与环境 ID 作为**公开标识**保留，方便直接用开发者工具打开项目。

复现部署时，你需要按第三节把上表中的 3 个真实密钥填进**自己的**环境。
