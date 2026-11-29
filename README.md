# 吃点啥 · eatchat

一个「跟着美食博主找店」的微信小程序：把 B 站等平台的探店视频整理成结构化门店数据，
用户可以按博主、城市和距离找店、收藏、签到，并在小程序里维护自己的资料。

本项目为个人作品归档，**云端环境到期后已停止运行**，代码以 MIT 许可开源，供学习与参考。

---

## 功能

| 模块 | 说明 |
| --- | --- |
| 首页 · 地图 | 展示全部门店标记，按缩放比例尺分级聚类；点击标记查看门店 |
| 首页 · 门店列表 | 支持「最新 / 距离」排序与翻页 |
| 博主 | 博主列表、关注/取关、按关键词搜索 |
| 博主详情 | 常去城市、探店门店、关联视频、地图定位 |
| 门店详情 | 门店信息、到访博主、收藏、签到（服务端校验距离） |
| 探店视频 | 视频与门店、博主关联展示 |
| 我的 | 微信登录、CS 编号（`CS01` 起）、头像与昵称修改（每自然月 3 次，服务端事务强制）、收藏与关注入口、反馈 |
| 管理后台 | Web 端门店/博主/视频维护、批量导入、管理员与审计日志 |

## B 站采集（可选功能，当前仅本地可用）

管理后台的「B站一键采集」有两套实现，**状态不同**：

| 方案 | 位置 | 状态 |
| --- | --- | --- |
| **本地代理** | `scripts/bili-proxy.py` | ✅ **可用**（推荐） |
| 云端爬虫 | `cloudfunctions/admin-catalog/src/bilibili-fetch.ts` | ⚠️ **当前不可用** |

**云端为什么不可用**：云函数出站 IP 属于腾讯云机房**共享网段**，B 站对该网段风控严格，
实测持续返回 `412` / `-412` / `-799`，代码内置的 3 次退避重试无法绕过。
因此管理后台已改为**只调用本地代理**，不再回退云函数。

**本地代理怎么用**：

```powershell
python scripts/bili-proxy.py          # 默认监听 0.0.0.0:9090，仅需 Python 标准库
```

然后在后台「B站一键采集」页顶部「代理设置」填 `http://localhost:9090` 并保存。

**要恢复云端采集**：需要**手动配置一台可靠的服务器**（固定公网 IP 且未被风控）。
最省事的做法是把 `bili-proxy.py` 部署到那台服务器，再把后台代理地址指向它
（当前代码没有内置云函数出站代理支持）。

> 完整步骤、接口清单、跨机/隧道用法与排错，见 **[B 站采集使用说明](docs/bilibili-capture.md)**。

## 技术栈

- **小程序**：原生微信小程序，TypeScript + WXML + WXSS
- **云开发**：微信 CloudBase —— 云函数（`wx-server-sdk`）、数据库、云存储
- **管理后台**：React 18 + Vite 5 + Ant Design 5 + `@cloudbase/js-sdk`
- **质量门禁**：TypeScript（`tsc --noEmit`）、ESLint 9、Vitest 3

## 目录结构

```
miniprogram/            小程序源码（页面、组件、服务、模型、工具）
cloudfunctions/         云函数（catalog / profile / admin-catalog / baidu-maps-proxy 等）
  shared/               云函数共用校验与错误封装
web-admin/              管理后台（React + Vite）
tests/                  单元测试与守卫测试
scripts/                构建、资源生成、版本与校验脚本
docs/                   架构决策（ADR）、部署手册、开发规范
```

## 本地运行

### 1. 小程序

```bash
npm ci
```

用微信开发者工具打开仓库根目录（`project.config.json` 所在目录）即可。
`develop` 环境默认使用本地种子数据（`miniprogram/data/`），无需云端服务即可浏览页面。

### 2. 云函数

```bash
npm run cloud:build     # 用 esbuild 打包每个云函数
npm run cloud:verify    # 校验产物
```

打包产物需在微信开发者工具中上传部署到**你自己的** CloudBase 环境，
并按下文配置环境变量。

### 3. 管理后台

```bash
cd web-admin
npm ci
cp .env.example .env.local   # 填入你自己的 CloudBase publishable key
npm run dev
```

## 环境变量

**前端（`web-admin/.env.local`）**

| 变量 | 说明 | 必需 |
| --- | --- | --- |
| `VITE_CLOUDBASE_PUBLISHABLE_KEY` | CloudBase 环境的 publishable key（Web 端初始化用） | 管理后台必需 |

**云函数（在 CloudBase 控制台的函数配置里设置，不要写进代码）**

| 变量 | 所在的函数 | 说明 | 必需 |
| --- | --- | --- | --- |
| `BAIDU_MAP_AK` | `baidu-maps-proxy` | 百度地图开放平台 AK（后台选址检索） | 用该功能时必需 |
| `BAIDU_MAP_SK` | `baidu-maps-proxy` | 百度地图 SK，用于 SN 签名校验（与 AK 配套） | 同上 |
| `TENCENT_MAP_KEY` | `admin-catalog` | 腾讯位置服务 key（后台地址解析） | 用该功能时必需 |
| `APP_ENV_KIND` | `admin-catalog` | `test` / `production`，决定集合命名空间 | 必需 |

> 云开发的运行时临时凭据（`TCB_AUTH_*` / `TENCENTCLOUD_*`）由平台**自动注入**，无需配置。
> 微信 AppSecret **不需要**——本项目没有任何需要它的服务端接口。

**需要密钥的完整位置清单（含代码行号、缺失后果、轮换建议）见
[第三方凭据清单](docs/third-party-credentials.md)。**

> 仓库中不含任何真实密钥。若要部署到自己的环境，请申请全新的 AK/SK 与位置服务 key。

## 测试与门禁

```bash
npm run typecheck   # 类型检查
npm run lint        # ESLint（0 warning 策略）
npm test            # Vitest
npm run verify      # 以上三项 + 云函数构建与产物校验
```

### 已知问题

`tests/config/environment.test.ts` 有 **3 个用例失败**，原因是测试用的 `wx` mock
未实现 `wx.cloud.callFunction`，而应用启动时会做云环境预热。这是已知未修问题，
**没有通过跳过或删除用例来掩盖**。

## 设计说明

- **服务端可信**：所有越权边界在云函数侧校验 —— 身份由 `requireOpenId` 取得并
  哈希为 `ownerId`，拒绝客户端传入的 `openId`/`ownerId`；签到距离、资料修改配额
  均在服务端事务内判定。
- **派生视图单一来源**：同一展示字段只允许由一个推导函数产生，避免多处逻辑漂移。
- **集合命名空间**：通过 `createCollectionNamespace(kind)` 统一前缀，测试环境使用 `test_`。
- **分页上限**：服务端单次查询硬上限 20 条，需要全量时走显式的 `all` 参数。

更多约定见 `docs/`：
[微信小程序开发规则](docs/wechat-mini-program-development-rules.md) ·
[架构决策](docs/decisions/) ·
[部署手册](docs/deployment/) ·
[发布检查清单](docs/release-checklist.md)

## 声明

> ⚠️ **请先阅读 [免责声明与使用限制](DISCLAIMER.md)。**

- 本项目为个人学习与作品归档，与任何视频平台、博主或门店**无隶属关系**。
- `miniprogram/data/` 下的示例数据仅用于演示页面结构，其中的名称与地址来源于公开信息。
- 门店坐标、营业信息等请以实际为准。
- 仓库包含**采集类示例代码**（`cloudfunctions/admin-catalog/src/bilibili-fetch.ts`、
  `scripts/bili-proxy.py`），仅作技术示例，**不得用于大规模抓取或规避平台限制**；
  使用即表示你自行遵守平台条款并承担相应责任。

## 许可证

[MIT](LICENSE)
