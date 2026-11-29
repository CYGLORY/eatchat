# B 站采集使用说明

> 采集功能有**两套实现**：本地代理（可用）与云端爬虫（当前不可用）。本文说明现状、原因与操作步骤。
> 使用前请先阅读 [免责声明与使用限制](../DISCLAIMER.md)。

## 一、现状一览

| 方案 | 代码位置 | 状态 | 网络出口 |
| --- | --- | --- | --- |
| **本地代理**（推荐） | `scripts/bili-proxy.py` | ✅ **可用** | 你本机的网络 |
| 云端爬虫 | `cloudfunctions/admin-catalog/src/bilibili-fetch.ts` | ⚠️ **当前不可用** | 腾讯云机房（共享 IP） |

**管理后台实际只调用本地代理**：`web-admin/src/pages/CaptureCreate.tsx` 中明确写着
「仅走本地 Python 代理……不使用云端 B站 接口」，本地代理不可用时直接报错，**不会**回退云函数。

## 二、云端爬虫为什么不可用

云函数跑在腾讯云机房，**出站 IP 是共享且会变化的**，B 站对机房 IP 段风控严格。代码本身已尽力防护：

| 机制 | 实现 |
| --- | --- |
| 重试次数 | `MAX_RETRY = 3` |
| 风控识别 | 命中 `412` / `-412` / `-799` 后退避重试 |
| 退避时长 | 第 N 次重试等待 `RETRY_BACKOFF_MS × N`（对齐 Python 的 10s/20s） |
| 可调参数 | `BILI_RETRY_BACKOFF_MS`（测试可设 0 关闭）、`BILI_MIN_INTERVAL_MS` |
| 请求伪装 | 复用页面 UA / `Referer` / `Origin` |

但在共享 IP 下重试通常无效，典型表现：

- `B站接口请求失败（HTTP 412）`
- `B站接口返回异常：code -412 / -799`
- `获取 WBI 密钥失败`（`nav` 接口被拦）
- 云函数侧统一返回 `UNAVAILABLE`

云函数里的 `fetchBilibili` 动作目前仍然部署着（`admin-validation.ts` 白名单内），
但**已无调用方**，保留仅为兼容历史。

## 三、要恢复云端采集，需要手动配置可靠的服务器

核心问题不是代码，而是**出口 IP**。要让云端方案可用，需要满足：

1. 一台**固定公网 IP** 的服务器（VPS / 独立出口），且该 IP **未被 B 站风控**；
2. 该服务器能正常访问 `api.bilibili.com`；
3. 选定落地方式。

### 两种落地方式

| 方式 | 做法 | 评价 |
| --- | --- | --- |
| **A. 给云函数加出站代理** | 改 `bilibili-fetch.ts`，让 `https.request` 走你服务器的 HTTP/SOCKS 代理 | 需改代码，且云函数默认带宽/超时受限 |
| **B. 把采集服务搬到那台服务器**（推荐） | 直接把 `scripts/bili-proxy.py` 部署到服务器上运行，后台「代理设置」填该服务器的地址 | **无需改代码**，改动最小，也最稳 |

> 当前代码**没有**内置出站代理支持，所以方式 A 需要额外开发；方式 B 是现成可用的路径。

### 配置完成后的验证

```powershell
# 在能访问该服务器的机器上，用一个真实博主 UID 测试
curl "http://<服务器地址>:9090/fetch?uid=<博主UID>"
# 期望返回 {"ok":true,"data":{...}}
```

返回 `ok:true` 即说明链路与风控都通过；返回 `500` + 错误信息则为上游被拦。

## 四、本地（电脑）代理怎么用

### 4.1 前置条件

- **Python 3.8+**，且**只需标准库**（`base64` / `hashlib` / `json` / `urllib` / `http.server`），
  **不需要 `pip install` 任何包**；
- 本机能正常访问 B 站网页。

### 4.2 启动

在仓库根目录执行：

```powershell
python scripts/bili-proxy.py                  # 默认监听 0.0.0.0:9090
python scripts/bili-proxy.py --port 8080      # 端口被占用时换一个
```

看到下面这行即为启动成功：

```
B站本地代理已启动: http://localhost:9090
```

保持这个窗口开着（关掉窗口 = 代理停止）。

### 4.3 在管理后台配置

1. 打开管理后台 → **「B站一键采集」**页面；
2. 页面顶部找到 **「代理设置」**，填入 `http://localhost:9090`；
3. 点**保存**（配置存在浏览器 `localStorage`，键名 `bili_proxy_url`，默认值即 `http://localhost:9090`）；
4. 点**「测试」**按钮探测连通性（内部走 `probeBilibiliProxy`，6 秒超时）——
   只要代理有响应就算连通，即使返回 4xx/5xx。

### 4.4 开始采集

**单条采集**：填 **UID** 或 **BV 号** → 采集 → 自动填充昵称、头像、粉丝数、最新视频标题/封面。

**批量导入**：在博主批量导入弹窗里同样走本地代理；若博主已存在会提示「仅更新粉丝数」。

**图片**：代理会把 `i0.hdslb.com` 等图片下载后转成 base64 回传，
由后台再上传到云存储（走 `/upload-image` 接口），因此图片不受浏览器跨域限制。

### 4.5 接口清单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/fetch?uid=123` | 按 UID 返回博主信息（含最近视频） |
| GET | `/fetch?bvid=BVxxxx` | 按 BV 号返回**视频作者**的信息 |
| GET | `/upload-image?url=<图片地址>&dir=bloggers` | 下载图片并返回 `base64` / `contentType` / `size` |
| GET | `/fetch-image?url=<图片地址>` | 直接返回图片字节流 |

统一返回结构：`{ ok: true, data: {...} }`，失败为 `{ ok: false, error: "..." }`。

### 4.6 跨机 / 远程使用

- 代理默认监听 `0.0.0.0`，**同一局域网内**可用 `http://<本机内网IP>:9090` 填入代理设置；
- 跨公网用隧道（后台界面也提示了这种做法）：

```powershell
cloudflared tunnel --url http://localhost:9090
```

把生成的 `https://xxx.trycloudflare.com` 地址填进「代理设置」即可。

> ⚠️ **该代理没有任何鉴权**。它会把 B 站数据转发给任何能访问到它的人。
> 只在本机、内网或**临时**隧道里使用；用完关闭，**不要长期暴露在公网**。

### 4.7 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `本地 B站 代理不可用：…（请确认本地 Python 代理已启动，且代理地址正确）` | 代理没启动 / 地址或端口不对 | 先启动脚本；确认后台填的端口与 `--port` 一致 |
| `HTTP 412` / `code -412` / `-799` | 被 B 站风控 | 降低采集频率、隔一会儿再试、换网络（如切手机热点） |
| 端口被占用 | 9090 已被其它程序占用 | `python scripts/bili-proxy.py --port 8080` |
| 换了台机器就连不上 | 后台仍填着上一台的地址 | 改成当前机器的 IP 或新隧道地址 |
| 采集成功但头像是空白 | 图片接口失败或被防盗链拦 | 看 `/upload-image` 的返回错误；必要时手动上传头像 |
| 浏览器控制台报 CORS | 直接访问了 B 站接口而非代理 | 确认走的是「代理设置」里的地址 |

## 五、相关文件

| 文件 | 作用 |
| --- | --- |
| `scripts/bili-proxy.py` | 本地代理实现（标准库、WBI 签名、限速） |
| `cloudfunctions/admin-catalog/src/bilibili-fetch.ts` | 云端爬虫（当前不可用，保留兼容） |
| `web-admin/src/services/api.ts` | `fetchBilibiliProxy` / `probeBilibiliProxy` / 代理地址读写 |
| `web-admin/src/pages/CaptureCreate.tsx` | 「B站一键采集」页面与「代理设置」UI |
| `web-admin/src/pages/import/BloggerCaptureModal.tsx` | 批量导入里的采集入口 |

## 六、免责声明

采集功能的用途边界与责任归属见 [DISCLAIMER.md](../DISCLAIMER.md)。
无论走本地代理还是云端，都必须遵守平台协议，**不得用于大规模抓取或规避平台限制**。
