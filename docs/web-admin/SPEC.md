# Spec - 吃点啥 Web 管理后台 v1.0

> 生成日期：2026-08-20
> 基于：PRD v0.1 + 架构文档 v0.1 + UIUX v0.1（均经用户确认）
> 状态：已确认（用户 2026-08-20 确认三文档，含门店唯一键决策）
> 关联 ADR：ADR-001/002/003/004

---

## 1. 产品定义

- **一句话描述**：基于 CloudBase 现有能力搭建的 Web 管理后台，支持 CSV/Excel 批量导入博主与门店，并提供完整目录管理能力。
- **目标用户**：平台运营/内容编辑（非技术、会用 Excel）；平台负责人（审计视角）。
- **核心问题**：小程序内逐条录入博主/门店效率低，缺批量入库通道。

## 2. MVP 范围（锁定——不在此列表的功能一律不做）

| 优先级 | 功能 | 验收标准摘要 | 来源 |
|--------|------|-------------|------|
| P0 | 账号密码登录 | 登录/会话/登出/路由守卫 | F-01 |
| P0 | 博主列表 + 编辑 + 发布/下线 | Web 化，复用 admin-catalog | F-02 |
| P0 | 门店列表 + 编辑 + 发布/下线 | Web 化，复用 admin-catalog | F-03 |
| P0 | 批量导入博主/门店 | 模板下载→上传解析→预览校验→执行→结果报告 | F-04 |
| P0 | 审计日志 | 导入/编辑/发布留痕 | F-05 |
| P1 | 列表搜索/筛选/分页 | 城市/分类/状态过滤 | 迭代 |

**导入去重规则（锁定）**：
- 博主唯一键 = `platformAccountId + name`；已存在 → 跳过主体字段，仅 `followerCount` + `followerCountUpdatedAt` 在原值上更新；不存在 → 新增。
- 门店唯一键 = `name + cityName`（用户 2026-08-20 确认）；已存在 → 跳过；不存在 → 新增。

## 3. 明确不做（Out-of-Scope — 锁定）

| 不做的功能 | 原因 | 何时考虑 |
|------------|------|----------|
| 门店图片批量上传 | MVP 阶段 imagePath 留空或填云存储路径 | 有图片管理需求后 |
| 多租户 / 细粒度 RBAC | 仅 super_admin / editor 两角色够用 | 团队规模扩大后 |
| 数据导出（作模板） | 非导入闭环必需 | P1 |
| 博主↔门店关联批量维护 | 导入按单实体处理，关联通过编辑页维护 | P1 |
| 小程序 openid 鉴权路径改造 | 必须保持向后兼容 | 永不（除非安全需求） |

## 4. 技术架构（锁定 — 含版本锚定）

| 层 | 技术 | 实际版本 | 锁定原因 |
|----|------|----------|----------|
| 前端构建 | Vite | 5.x | 纯静态产物适配托管 |
| 前端框架 | React + TypeScript | 18.x + 5.x | ADR-004，团队熟 TS |
| UI 组件 | Ant Design | 5.x | 后台 CRUD 与向导开发最快 |
| 图标库 | @ant-design/icons | 5.x | 纯 SVG，与 AntD 同源，锁定一套 |
| 路由 | React Router | 6.x | SPA 路由 |
| 云 SDK | @cloudbase/js-sdk | 3.x | 登录 + callFunction |
| 解析 | xlsx (SheetJS CE) | 0.18.5 | 仅读取能力 |
| 并发 | p-limit | 4.x | 导入执行 |
| 后端 | 现有 admin-catalog 事件函数 | 现有 | 零新增服务形态 |
| 认证 | CloudBase Auth usernamePassword | 平台托管 | ADR-001 |
| 部署 | CloudBase 静态托管 | - | ADR-003 |

## 5. API 端点清单（锁定——开发时以此为唯一依据）

> 全部通过 `app.callFunction({ name: 'admin-catalog', data })` 调用，走现有事件函数。
> 架构师需产出 `openapi.yaml`（Phase 2）补充契约细节。

| action | 类型 | 功能 | 认证 | 备注 |
|--------|------|------|------|------|
| (js-sdk) signInWithPassword | - | 账号密码登录 | CloudBase Auth | 非 callFunction |
| getCapabilities | 读 | 获取环境/角色/能力 | 已登录管理员 | 现有 |
| getDashboard | 读 | 概览统计 | 已登录管理员 | 现有 |
| listBloggers / listStores / listVisitVideos | 读 | 分页列表 | 已登录管理员 | 现有，query 含 status/filter |
| getBlogger / getStore / getVisitVideo | 读 | 详情 | 已登录管理员 | 现有 |
| saveBlogger / saveStore / saveVisitVideo | 写 | 新建/更新（含 expectedRevision 乐观锁） | 已登录管理员 | 现有，写审计 |
| setBloggerStatus / setStoreStatus / setVisitVideoStatus | 写 | 发布/下线 | 已登录管理员 | 现有，写审计 |
| **deleteBlogger / deleteStore / deleteVisitVideo** | 写 | 删除（引用保护 + 关联解绑） | 已登录管理员 | **新增**，写审计 |
| listAuditLogs | 读 | 审计日志分页 | 已登录管理员 | 现有 |
| geocodeAddress | 读 | 地址转经纬度 | 已登录管理员 | 现有，需 TENCENT_MAP_KEY |
| listCloudImages | 读 | 云存储图片列表 | 已登录管理员 | 现有 |
| **createAdmin** | 写 | 管理员建档 | 仅 super_admin | **新增**，带审计 |
| **resolveImport** | 读 | 导入唯一键预检（返回已存在行 id/revision/followerCount/name） | 已登录管理员 | **新增**，只读 |
| **listAdmins** | 读 | 分页列出现有管理员（含 identityKind / role / status / canResetPassword / isSelf） | 仅 super_admin | **新增** |
| **updateAdmin** | 写 | 修改管理员角色/状态（防呆：禁改自己、禁动最后一个启用 super_admin） | 仅 super_admin | **新增**，带审计 |
| **resetAdminPassword** | 写 | 重置 web 身份管理员密码（仅 web 身份可重置，wx/历史身份不可） | 仅 super_admin | **新增**，带审计；密码重置服务未配置时返回 UNAVAILABLE |

**请求/响应契约要点**：
- 写请求统一信封：`{ action, operationId, confirmedProduction, expectedRevision, ...payload }`。
- `confirmedProduction`：生产环境写操作必须为 `true`；Web 端导入前二次确认后置 true。
- `operationId`：幂等键，`import-<jobId>-<rowIndex>-<attempt>`；同 attempt 失败重放复用。
- 错误码：FORBIDDEN / CONFLICT / NOT_FOUND / INVALID_ARGUMENT / UNAVAILABLE。

## 6. 数据库表清单（锁定）

| 表名 | 说明 | 关键字段/索引 | 归属 |
|------|------|--------------|------|
| admins | 管理员 | `_id`（小程序 `sha256(openid)` / Web `sha256('web:'+uid)`，**纯 64 hex**，见变更记录 2026-08-20b）、role、status | 现有 |
| bloggers | 博主 | id、platformAccountId、name、followerCount、regions、storeIds、status、revision | 现有 |
| stores | 门店 | id、name、cityName、category、address、lat/lng、bloggerIds、tags、status、revision | 现有 |
| visit_videos | 探店视频 | id、bvid、bloggerId、storeIds、status、revision | 现有 |
| audit_logs | 审计 | actorAdminId、action、targetType、targetId、operationId、inputHash、before/after、createdAt | 现有 |
| (CloudBase Auth) users | 登录账号 | username/password，平台托管 | 平台 |

> 注：博主 `platformAccountId`、门店 `name+cityName` 的重复防护由 resolveImport 预检 + 业务语义保证（MVP 不新增数据库索引，避免改库；如需可后续加）。

## 7. 页面清单（锁定）

| 页面 | 路由 | 核心组件 | 对应 API | 设计 Token 主题 |
|------|------|----------|----------|-----------------|
| 登录 | /login | 品牌区 + 账号密码表单 | js-sdk signInWithPassword | light |
| 布局骨架 | (Layout) | 240px 侧导航 + 顶栏 | - | light |
| 概览 | /dashboard | KPI 卡 + 待审列表 | getDashboard | light |
| 博主列表 | /bloggers | 筛选 + 表格 + 状态 Badge + 批量操作 | listBloggers / setBloggerStatus | light |
| 博主编辑 | /bloggers/:id | 主表单 + 状态面板 + 删除（危险区） | getBlogger / saveBlogger / deleteBlogger | light |
| 门店列表 | /stores | 筛选 + 表格 + 状态 Badge + 批量操作 | listStores / setStoreStatus | light |
| 门店编辑 | /stores/:id | 主表单 + 状态面板 + 删除（危险区） | getStore / saveStore / deleteStore | light |
| 批量导入 | /import | 6 步向导（上传→解析→映射→校验→执行→报告） | resolveImport / saveBlogger / saveStore | light |
| 探店视频列表 | /videos | 筛选 + 表格 + 状态 Badge + 发布/下线 | listVisitVideos / getVisitVideo / setVisitVideoStatus | light |
| 探店视频编辑 | /videos/:id | 主表单（BV/封面/博主/关联门店/元数据）+ 状态面板 + 删除 | getVisitVideo / saveVisitVideo / deleteVisitVideo | light |
| 审计日志 | /audit-logs | 表格 + 过滤 | listAuditLogs | light |

## 8. 设计 Token（锁定）

- **主色**：Teal `#0F766E`（hover `#115E59` / active `#134E4A`），每屏 CTA/选中态 ≤2 处
- **中性色**：背景 `#F8FAFC` / surface `#FFFFFF` / 边框 `#E2E8F0` / 主文 `#0F172A` / 次级 `#475569` / muted `#64748B` / meta `#94A3B8`
- **语义色**：成功 `#16A34A` / 警告 `#D97706` / 错误 `#DC2626` / 信息 `#2563EB`
- **聚焦环**：`rgba(15,118,110,0.25)`
- **字体**：Inter + Noto Sans SC + JetBrains Mono（数字 tabular-nums）
- **图标库**：@ant-design/icons（16/20/24px，全项目唯一）
- **主题**：浅色（light）
- **对标品牌**：Shopify Polaris + Stripe/Notion 克制风
- 设计师需产出 `design-tokens.json` + `design-tokens.css`（Phase 2）

## 9. 验收标准（锁定——QA 测试时以此为唯一依据，EARS 格式）

| 编号 | 功能 | EARS 格式验收标准 | 优先级 |
|------|------|-------------------|--------|
| AC-01 | 登录 | While 管理员输入正确用户名密码，系统必须建立会话并跳转 Dashboard | P0 |
| AC-02 | 登录 | If 用户名或密码错误，系统必须显示错误提示且不跳转 | P0 |
| AC-03 | 路由守卫 | When 未登录访问受保护路由，系统必须重定向到 /login | P0 |
| AC-04 | 博主导入 | While 上传含 3 行合法博主的 CSV（新账号），系统必须预判「将新增 3」并执行后全部成功写入 | P0 |
| AC-05 | 博主导入 | If 行中 platformAccountId+name 已存在，系统必须跳过主体字段且仅更新 followerCount | P0 |
| AC-06 | 博主导入 | If 行中 followerCount 非数字，系统必须行级定位报错（第 X 行：粉丝数非数字）且不写入该行 | P0 |
| AC-07 | 门店导入 | While 上传含已存在门店（name+cityName 匹配），系统必须跳过该行 | P0 |
| AC-08 | 导入执行 | When 用户确认执行，系统必须逐行调用 saveBlogger/saveStore 且每行写入 audit_logs | P0 |
| AC-09 | 导入报告 | After 导入完成，系统必须展示成功/跳过/失败计数与失败明细（可下载 CSV） | P0 |
| AC-10 | 生产写入 | When 环境为生产且写入请求 confirmedProduction 非 true，系统必须拒绝（FORBIDDEN） | P0 |
| AC-11 | 审计 | While 管理员执行任意写操作，系统必须在 audit_logs 记录 actorAdminId/action/target/时间 | P0 |
| AC-12 | createAdmin | If 非 super_admin 调用 createAdmin，系统必须拒绝 | P0 |
| AC-13 | 发布/下线 | While 管理员切换博主/门店状态，系统必须调用 setXxxStatus 并更新列表状态 Badge | P0 |
| AC-14 | 编辑乐观锁 | If 保存时 revision 已变化（expectedRevision 不匹配），系统必须返回 CONFLICT 且前端提示重新加载 | P0 |

## 10. 边界与约束

- 浏览器：现代 Chrome/Edge/Safari/Firefox（不支持 IE）。
- 响应式：桌面优先（≥1280px 设计基线），不做移动端适配。
- 导入限制：单次 ≤2000 行、≤10MB、.csv/.xlsx；CSV 支持 UTF-8 与 GBK。**resolveImport 预检单次调用 ≤1000 行（openapi maxItems:1000），2000 行需前端分片调用**；执行阶段 saveBlogger/saveStore 逐行不受此限。
- 并发：导入执行有界并发 8-10，总请求数 = 行数 + 1（resolveImport）。
- 性能目标：500 行导入 30-60s 完成，首屏 bundle 按路由 code-split。
- 安全：前端无密钥；权限判定以函数侧 admins 集合为准；生产域名需备案 + SSL。

## 11. 内嵌已知坑（从项目记忆拉取）

| 坑 | 技术栈指纹 | 根因 | 修法 |
|----|------------|------|------|
| CSV 中文乱码 | csv/encoding | 用户 Excel 另存的 CSV 常为 GBK 编码 | 先按 UTF-8 读，失败/乱码用 TextDecoder('gbk') 再解析 |
| callFunction 载荷限制 | cloudbase/js-sdk | 大 payload 可能触发平台限制 | resolveImport 一次传入全部唯一键（≤2000 行可接受）；不上传文件本体 |
| 幂等键冲突 | admin-catalog/audit | 同 operationId + 不同 inputHash 会报「操作标识已被其他请求使用」 | 重试换新 operationId；同 attempt 失败重放复用原 operationId |
| revision 乐观锁冲突 | admin-catalog | 并发编辑导致 expectedRevision 不匹配 | 该行重试一次（重取 revision + 新 operationId），仍冲突记「冲突未应用」 |
| 默认域名限流 | 静态托管 | *.tcloudbaseapp.com 有访问频率限制 | 生产绑定备案自定义域名 |
| Auth 登录方式未开启 | cloudbase/auth | usernamePassword 未在控制台开启则登录报错 | 部署前一次性配置清单（ADR-003 §3） |

## 12. 端到端验证步骤（Spec 锁定的最后一项）

```bash
# 0. 前置（一次性配置，ADR-003 §3）：开启 usernamePassword、申请 publishable key、安全域名加托管域名、函数安全规则允许已登录 Web 调用者

# 1. 构建
cd web-admin && npm install && npm run build   # 输出 dist/

# 2. 部署（本地验收可用 dev server 替代）
npm run dev    # 等待 Vite ready

# 3. 核心成功流（博主导入）
#   a. 打开 /login，账号密码登录 → 跳转 /dashboard
#   b. 进入 /import，选「博主」，下载模板，按模板填 3 行新博主（含 platformAccountId+name 唯一）
#   c. 上传 → 解析预览 → 列映射 → 校验：预判「将新增 3」
#   d. 确认执行 → 进度条 → 报告：成功 3
#   e. 断言：bloggers 集合新增 3 条，audit_logs 新增 3 条 saveBlogger 记录（actorAdminId=web:...）

# 4. 核心成功流（博主更新）
#   a. 再次上传同一 3 行但 followerCount 改为新值
#   b. 校验：预判「将更新 3」
#   c. 执行 → 断言：bloggers 中 followerCount 更新、revision+1、主体字段不变

# 5. 关键错误流
#   a. 上传 1 行 followerCount=abc → 校验阶段行级报错「第 X 行：粉丝数非数字」→ 执行时该行不写入
#   b. 未登录访问 /dashboard → 重定向 /login
#   c. 生产环境调用写入但 confirmedProduction=false → FORBIDDEN
```

## 13. 变更记录

| 日期 | 变更内容 | 原因 | 影响范围 |
|------|----------|------|----------|
| 2026-08-20 | Spec v1.0 建立 | 三文档用户确认 | 全部 |
| 2026-08-20b | 身份键写法更正：Web 管理员 `_id`/actorAdminId 为 `sha256('web:'+uid)` 纯 64 hex（非字面 `web:`+hex） | `parseAuditDocument` 强制 actorAdminId 匹配 `/^[a-f0-9]{64}$/`（audit-documents.ts:58），字面前缀会导致审计写入失败；由架构师 Phase 2 复核发现 | §6 admins 表、后端实现 |
| 2026-08-20c | 对齐小程序 package-admin 已有功能：博主/门店编辑页补全校验规则与关联多选；门店编辑新增地理编码（geocodeAddress + 地址候选回填）；Dashboard 计数对齐 storeCounts/bloggerCounts 按状态；审计/列表补 status/targetType/targetId 筛选与分页；生产环境写操作二次确认 | 用户新需求「小程序管理页面已有功能一并加进去」（Phase 3 开发中提出） | §2 MVP 范围、§7 页面清单（编辑页/Dashboard/审计/列表细节）；不新增 API 端点、不新增表 |
| 2026-08-20d | resolveImport 单次上限 1000 行（openapi maxItems:1000），2000 行文件需前端分片调用；createAdmin 入参为 identity 对象 | 后端按 openapi.yaml 锁定契约实现时的对齐（后端已交付，测试 65/65、全仓 446/446） | §10 边界与约束、§5 API 清单（resolveImport/createAdmin 入参） |
| 2026-08-20e | 新增探店视频管理页：/videos 列表（状态筛选 + 分页 + 逐条详情补全）与 /videos/:id 编辑（BV 号校验、封面云存储选择器、博主→关联门店联动、title/viewCount/publishedAt 同传同缺、发布/下线 + 乐观锁）；菜单「内容管理→探店视频」 | 用户需求「一条视频绑定多家门店」在 Web 后台无管理界面 | §7 页面清单、§5 API 清单（新增 visitVideo 行）；复用现有 admin-catalog，不新增端点/表 |
| 2026-08-20f | 新增删除能力：deleteStore/deleteBlogger/deleteVisitVideo 三个写 action（expectedRevision 乐观锁 + operationId 幂等 + 审计 before/after，after 允许 null）；删除语义——门店被探店视频引用时 CONFLICT 阻止并提示先解除引用，删除时反向解绑关联博主；博主存在视频时 CONFLICT 阻止，删除时反向解绑关联门店；视频直接删除。三个编辑页状态面板新增危险区删除按钮（Web Modal 确认 + 小程序 confirmDeleteAction 双确认） | 用户需求「门店、博主、视频管理都需要删除按钮」 | §5 API 清单、§7 页面清单（三个编辑页）；audit_logs.after 允许 null；不新增表 |
| 2026-08-21 | 新增管理员管理能力：listAdmins / updateAdmin / resetAdminPassword 三个 action（仅 super_admin）。listAdmins 分页返回 identityKind/role/status/canResetPassword/isSelf；updateAdmin 修改角色/状态，防呆禁改自己、禁动最后一个启用 super_admin；resetAdminPassword 仅 web 身份可重置（wx/历史无 identity 不可），通过 @cloudbase/manager-node `app.user.modifyUser` 调用 CloudBase Auth，凭证优先 TCB_AUTH_SECRET_ID/KEY、回退 SCF 临时凭证、缺失则 UNAVAILABLE；历史管理员 admins 文档新增可选 identity 字段，写入前校验 web 需 uid、wx 拒绝 openId；审计 targetType 新增 admin（updateAdmin/resetAdminPassword/createAdmin）。UI 落在小程序 package-admin 的 admin-manage 页（列表 + 权限修改 + 密码重置弹窗） | 用户需求「小程序管理端需要管理现有管理员的权限和密码」 | §5 API 清单（新增三 action）；§6 admins 表 identity 字段；openapi.yaml 新增 ListAdminsRequest/UpdateAdminRequest/ResetAdminPasswordRequest/AdminListItem/AdminListPage/AdminStateSummary；复用现有 admin-catalog，不新增表 |
