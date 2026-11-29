# 小程序管理功能 ↔ Web 管理后台 覆盖映射矩阵

> 日期：2026-08-20 | 依据：用户需求「当前小程序管理页面已有的功能一并加进去」
> 来源：miniprogram/package-admin（4 页面）+ miniprogram/models/admin.ts（类型）
> 状态：已全部纳入 Web Spec（变更记录 2026-08-20c），前端两批补充指令已下发

## 功能全覆盖清单

| # | 小程序功能点 | 小程序实现 | Web 版落地 | 补充指令批次 |
|---|-------------|-----------|-----------|-------------|
| 1 | 博主列表（分页加载） | dashboard-state 分页状态机 | /bloggers 列表页 | 初始 Spec |
| 2 | 门店列表（分页加载） | 同上 | /stores 列表页 | 初始 Spec |
| 3 | 博主编辑：完整表单 | blogger-editor（name/bio/avatarPath/MID/主页/粉丝数/核验时间/regions/storeIds） | /bloggers/:id | 批 1 |
| 4 | 博主校验：MID 纯数字 | validateBloggerSubmit | 同规则 | 批 1 |
| 5 | 博主校验：主页必须等于 space.bilibili.com/{MID} | 同上 | 同规则 | 批 1 |
| 6 | 博主校验：粉丝数/核验时间非负整数 | 同上 | 同规则 | 批 1 |
| 7 | regions 多分隔解析去重 | normalizeRegionsText（中文逗号/英文逗号/换行） | 同规则 | 批 1 |
| 8 | 博主关联门店多选（全量分页加载） | loadAllStores(pageSize 50 循环) + checkbox | storeIds 选择器 | 批 1 + 批 2 |
| 9 | 博主头像云存储选择器 | listCloudImages('bloggers') → grid ≤60 → 填入 avatarPath | 头像选择器 | 批 2 |
| 10 | 门店编辑：完整表单 | store-editor（name/category/人均/城市/地址/经纬度/图片/来源/tags/本地特色/关联博主/营业时间） | /stores/:id | 批 1 |
| 11 | 门店校验：必填项 | validateStoreSubmit（name/category/cityName/address/imagePath/dataSource） | 同规则 | 批 1 |
| 12 | 人均元→分转换（支持小数） | formatYuan/yuanToCents | 同规则 | 批 1 |
| 13 | 经纬度范围校验 | lat -90~90 / lng -180~180 | 同规则 | 批 1 |
| 14 | 门店地理编码（解析→候选→回填） | geocodeAddress + geocodeKeyword（去分店后缀）+ applyGeocodeCandidate（GCJ-02 六位小数） | 解析按钮 + 候选列表 | 批 1 |
| 15 | 门店关联博主多选（全量分页加载） | loadAllBloggers(pageSize 50 循环) + checkbox | bloggerIds 选择器 | 批 1 + 批 2 |
| 16 | 门店封面云存储选择器 | listCloudImages('videos') → grid ≤60 → 填入 imagePath | 封面选择器 | 批 2 |
| 17 | 图片预览失败提示 | previewHint | 同交互 | 批 2 |
| 18 | Dashboard KPI（按状态计数） | getDashboard storeCounts/bloggerCounts（draft/published/offline） | /dashboard KPI 卡 | 批 1 |
| 19 | 待审列表（draft 分页） | listBloggers/listStores status=draft | Dashboard 待审区 | 批 1 |
| 20 | 审计日志：中文化操作标签 | actionLabel 映射表 | 同映射 | 批 2 |
| 21 | 审计日志：targetType 中文 + 环境标签 + 时间格式 | toAuditViewItem | 同展示 | 批 2 |
| 22 | 审计筛选 targetType/targetId + 分页 | AdminAuditQuery | /audit-logs | 批 1 |
| 23 | 列表 status 三态筛选 + 分页 | AdminCatalogQuery(page/pageSize/hasMore) | 列表页筛选 | 批 1 |
| 24 | 权限校验（canManageCatalog/canViewAudit） | getCapabilities → permission-denied | 权限拒绝状态页 | 批 2 |
| 25 | 错误映射统一（CONFLICT/UNAVAILABLE/PERMISSION） | errorMessage | 同文案 | 批 2 |
| 26 | 生产环境二次确认 | confirmProductionAction（Modal） | 确认 Modal → confirmedProduction=true | 批 1 |
| 27 | 保存/发布/下线流程（expectedRevision 乐观锁） | handleSave/handleStatusChange | 同流程 | 批 2 |
| 28 | 管理入口（profile → dashboard） | profile 页 adminEntry | Web 登录后直达 /dashboard | 初始 Spec |
| 29 | 探店视频列表（分页加载 + 状态筛选） | listVisitVideos | /videos 列表页 | 追加（2026-08-20 视频管理） |
| 30 | 探店视频编辑：完整表单 | video-editor（bvid/封面/博主/关联门店/标题/播放量/发布时间） | /videos/:id | 追加（2026-08-20 视频管理） |
| 31 | 视频校验：BV 号格式 | `^BV[0-9A-Za-z]{10}$` | 同规则 | 追加（2026-08-20 视频管理） |
| 32 | 视频关联门店多选（博主绑定门店子集约束） | bloggerId 联动 storeIds checkbox | 同联动 | 追加（2026-08-20 视频管理） |
| 33 | 视频发布/下线流程（expectedRevision 乐观锁） | setVisitVideoStatus | 同流程 | 追加（2026-08-20 视频管理） |
| 34 | 门店/博主/视频删除（双确认 + 引用保护 + 审计） | confirmDeleteAction → delete* | 三个编辑页危险区删除按钮 | 追加（2026-08-20 删除能力） |
| 35 | 管理员列表（分页加载 + 身份/角色/状态/可否重置/是否自己） | listAdmins | /admins 列表（规划中） | 追加（2026-08-21 管理员管理） |
| 36 | 管理员权限修改（角色/状态，防呆禁改自己、禁动最后 super_admin） | updateAdmin | 编辑弹窗/页（规划中） | 追加（2026-08-21 管理员管理） |
| 37 | Web 管理员密码重置（仅 web 身份，wx/历史身份不可） | resetAdminPassword | 重置入口（规划中） | 追加（2026-08-21 管理员管理） |

## 范围说明

- **探店视频（visit_video）**：Web 端管理页已于 2026-08-20 落地（/videos 列表 + /videos/:id 编辑）；小程序管理端同步实现 video-editor 页面。
- **不新增 API 端点/数据表**：全部功能复用现有 admin-catalog action（list*/get*/save*/set*Status/geocodeAddress/listCloudImages/getCapabilities/getDashboard/listAuditLogs）。
- 审核（audit_logs 查看）在 Web 版即 /audit-logs 页。

## 文档索引

- 需求/功能：docs/web-admin/PRD.md
- 契约：docs/web-admin/SPEC.md（含 2026-08-20c 变更记录）、openapi.yaml
- 设计：design-tokens.json / design-tokens.css / page-prompts.md
- 决策：docs/decisions/ADR-001~004
