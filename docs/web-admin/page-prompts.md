# 吃点啥 Web 管理后台 — 页面设计提示词 v1.0

> 设计师：颜好看 | 2026-08-20 | 框架：React 18 + Ant Design 5 + @ant-design/icons
> 配套：design-tokens.json / design-tokens.css（Token 一律引用，禁硬编码）
> 图标：下文用语义名（如"上传图标"），前端映射到 @ant-design/icons 具体组件（见文末映射表）；禁止 emoji。
> 主题：浅色（ConfigProvider token 见 design-tokens.css 注释）。

---

## 1. 登录页 `/login`

- **页面结构**：左右分屏（≥1280px）。左侧品牌区：Teal 纯色底（#0F766E，禁渐变），品牌名"吃点啥"（白字 24px semibold）+ 一句价值文案"吃点啥管理平台"（白 70% 透明度，14px）+ 底部小字"仅限平台运营人员使用"（meta 白 40%）。右侧白色区居中卡片（宽 400px）：标题"登录管理后台"（20px）+ 账号密码表单。
- **关键组件**：Form（label 外置可见，不用 placeholder 当 label）、Input、Input.Password（带眼睛切换图标）、Button type=primary block（"登录"）。
- **交互要点**：提交 → 按钮 loading；成功 → 跳转 /dashboard；失败 → 表单顶部 Alert（type=error）"用户名或密码错误"，不清空已输入内容。
- **状态处理**：Loading（按钮 loading + 禁用重复提交）；Error（Alert + 保持表单值）；无 Empty/空态。
- **空态引导**：不适用（登录无数据态）。

## 2. 布局骨架 `(Layout)`

- **页面结构**：AntD Layout。左侧 Sider 240px（--layout-sidebar-width）：顶部品牌区（logo 图标 + "吃点啥后台" 14px semibold，下边框 border-soft），下方 Menu 分组：内容管理（子菜单：博主、门店、探店视频）、数据工具（批量导入）、系统（审计日志）。右侧 Layout：Header 56px（--layout-header-height，白底、下边框）：面包屑（当前页）+ 右侧用户下拉（Avatar 首字母 + 用户名 + 下拉：退出登录）。Content：--layout-content-padding 内边距，背景 --color-bg。
- **关键组件**：Layout / Sider / Menu / Breadcrumb / Dropdown / Avatar / Space。
- **交互要点**：Menu 选中项 = 当前路由（selectedKeys 由 location 推导）；选中样式用 --color-primary-bg 底 + --color-primary 文字（ConfigProvider 自动）；用户下拉"退出登录" → 确认后 auth 登出回 /login；移动端不做适配（桌面优先）。
- **状态处理**：路由切换 Loading（React.lazy + Suspense fallback 居中 Spin）；无 Empty；Error（子路由错误边界 → 全屏"页面加载失败，重试"）。
- **空态引导**：不适用。

## 3. 概览 Dashboard `/dashboard`

- **页面结构**：页头（标题"概览" 20px）+ 4 个 KPI 卡（Card，横向 Space/grid）：博主总数、门店总数、待审核内容（数量 badge 突出）、本月新增。KPI 数字用 --text-3xl 30px + --font-mono + tabular-nums，标签 13px muted。下方两栏（flex）：左侧"待审核内容"Card（最近 10 条博主+门店合并列表：类型 Tag + 名称 + 提交时间 + "去审核"按钮），右侧"内容趋势"Card（近 30 天新增博主/门店，简单折线图，可用轻量图或表格替代，MVP 允许省略）。
- **关键组件**：Card / Statistic / Table / Tag / Badge / Button / Empty / Skeleton。
- **交互要点**：KPI 卡点击跳对应列表页；"去审核"→ 跳编辑页；趋势图仅作参考数据展示，不做钻取。
- **状态处理**：Loading（KPI 区 Skeleton 3 行）；Empty（待审核列表空 → "暂无待审核内容，一切正常" 带成功图标）；Error（整页 Alert + 重试按钮，调 getDashboard）。
- **空态引导**：待审核为空时给出正向确认而非空白，降低运营焦虑。

## 4. 博主列表 `/bloggers`

- **页面结构**：页头（标题"博主管理" + 右侧按钮组："批量导入" ghost + "新建博主" primary）+ 筛选工具栏（Card 或透明区）：状态 Select（全部/待审核/已发布/已下线/已拒绝）、覆盖城市 Cascader（省-市-区县任意粒度，前缀匹配）、关键字 Input.Search（昵称/平台账号）。下方白底 Card 内 Table：列 = 博主（Avatar 32px 圆 + 昵称 14px medium）、粉丝数（等宽右对齐，千分位）、覆盖城市（Tag 列表，最多 3 个 + "+N"）、状态（Badge，色+文字双传达）、创建时间（13px muted）、操作（编辑链接 + 更多 Dropdown：发布/下线/删除）。
- **关键组件**：Table（rowSelection）+ Tag + Badge + Dropdown + Popconfirm + Select + Input.Search + Pagination + Button。
- **交互要点**：行选择 → 顶部批量操作条（已选 N 项 + 批量发布/下线 + 清空）；发布/下线/删除均 Popconfirm 确认（删除 danger 文案含不可恢复警示）；状态切换成功 → message.success + 刷新行；分页 20/页。
- **状态处理**：Loading（Table loading 骨架）；Empty（空态图 + "暂无博主" + 双 CTA：新建博主 / 批量导入）；Error（Alert + 重试）；Edge（粉丝数超长截断，昵称超长 ellipsis + Tooltip）。
- **空态引导**：引导走"新建或批量导入"，点击直达。

## 5. 博主编辑 `/bloggers/:id`（新建共用）

- **页面结构**：页头（面包屑"博主管理 / 编辑博主" + 右侧"保存" primary + "取消" ghost）。内容两栏：左侧主表单 Card（宽度 720px）：头像 Upload（圆形 96px，点击上传，裁剪可选，未传显首字母占位）、昵称 Input（必填，unique 校验）、平台账号 Input（platformAccountId）、粉丝数 InputNumber（min 0，千分位，等宽）、简介 TextArea（rows 4）、覆盖城市（多行区域，每行 = 省-市-区县 Cascader（必选到市一级，changeOnSelect）+ 街道/村镇 Input（选填）+ 删除；"添加区域" dashed 按钮；值存完整路径字符串，如 广东省-广州市-天河区）。右侧辅助面板 Card（240px）：状态（Badge + 切换按钮 发布/下线）、创建/更新时间（Descriptions 13px muted）、操作记录入口（"查看审计"链接）、危险区（删除按钮 danger）。
- **关键组件**：Form + Upload + Input + InputNumber + Select + TextArea + Card + Descriptions + Popconfirm + Button。
- **交互要点**：昵称唯一校验（失焦或提交时校验，重复 → 字段级 error "该昵称已存在"）；保存携带 expectedRevision（乐观锁）；保存成功 → message.success + 返回列表；revision 冲突（CONFLICT）→ Modal 提示"内容已被他人修改，点击重新加载"。
- **状态处理**：Loading（表单 Skeleton）；Error（加载失败 Alert + 重试；保存失败字段级高亮）；Saved（message 反馈）；新建态（无 revision，保存即 create）。
- **空态引导**：无数据字段显示占位"—"。

## 6. 门店列表 `/stores`

- **页面结构**：同博主列表结构。Table 列 = 门店（名称 14px medium + 分类 Tag 小字）、城市、地址（ellipsis + Tooltip）、均价（¥ + 等宽右对齐）、标签（Tag 列表 ≤3 + "+N"）、状态（Badge）、操作（编辑 + 更多：发布/下线/删除）。
- **关键组件**：同博主列表 + Cascader（城市，省-市-区县，changeOnSelect 前缀匹配）。
- **交互要点**：筛选支持 分类/城市/状态/关键字（名称或地址）；唯一键 name+cityName 在新建/编辑时校验（同城市重名 → 字段级 error）；其余同博主列表。
- **状态处理**：同博主列表。
- **空态引导**：同博主列表（"暂无门店" + 新建/批量导入）。

## 7. 门店编辑 `/stores/:id`（新建共用）

- **页面结构**：同博主编辑双栏。左侧主表单：门店名称 Input（必填）、分类 Select（美食/小吃/饮品/正餐等）、城市（省-市-区县 Cascader 必选到市一级 + 街道/村镇 Input 选填，值存完整路径字符串如 广东省-广州市-天河区）、地址 Input（必填 + "地址转坐标"辅助按钮，调 geocodeAddress 回填经纬度）、经纬度（两个 InputNumber，精度 6 位，等宽）、人均消费 InputNumber（单位：元，保留两位小数）、标签 Select mode=multiple、简介 TextArea。右侧辅助面板：状态切换、更新时间、查看审计、删除（danger）。
- **关键组件**：同博主编辑 + geocode 按钮（点击 loading，成功 message 回填，失败 Alert 提示"地址未匹配，可手动填写"）。
- **交互要点**：唯一键 name+cityName 校验；地址转坐标失败不阻塞保存（可手动填经纬度或留空，MVP imagePath 同理留空）。
- **状态处理**：同博主编辑。
- **空态引导**：无。

## 8. 批量导入 `/import`

- **页面结构**：页头（标题"批量导入" + 说明 13px muted"支持 CSV / Excel，单次 ≤2000 行、≤10MB"）。AntD Steps 6 步（当前步高亮 primary）：上传文件 → 解析预览 → 列映射 → 校验修正 → 执行导入 → 结果报告。内容区为 Steps 对应面板（Card 包裹，底部操作条：上一步 ghost / 下一步 primary / 完成）。
- **Step 1 上传**：顶部实体类型选择（Segmented：博主 / 门店，切换重置后续步骤）+ Upload.Dragger（拖拽区 --radius-lg，上传图标 + "点击或拖拽文件到此处" + 格式/行数限制说明）+ "下载导入模板"链接按钮（下载对应实体 CSV 模板，含表头与示例行）。
- **Step 2 解析预览**：表头行显示类型徽章（Tag：文本/数字/日期，自动推断）+ 分隔符选择（Radio：自动检测/逗号/分号/Tab）+ 前 50 行只读 Table（--layout-table-compact 紧凑行）+ 统计（共 N 行 M 列）。GBK 文件自动按 UTF-8 读、失败回退 TextDecoder('gbk')（见 SPEC 已知坑）。
- **Step 3 列映射**：映射 Table（CSV 列名 → 目标字段 Select），按表头自动匹配（忽略大小写/下划线），必填列未映射 → 该列 Tag 红色"必填"警告，底部 Alert 提示缺失项；映射方案"保存为默认"开关（可选）。
- **Step 4 校验修正**：先调 resolveImport 预检（返回已存在行 id/revision/唯一键）；结果 Table：行号 + 唯一键值 + 预判动作 Tag（新增 success / 更新 info [博主唯一键命中，仅更粉丝数] / 跳过 muted [门店 name+cityName 命中] / 失败 danger）+ 错误信息（字段级，如"第 X 行：粉丝数非数字"）；软校验（警告）可继续，硬校验（失败）阻塞下一步；顶栏统计条：将新增 N / 更新 N / 跳过 N / 失败 M。失败行可"下载失败行 CSV"修正后重导。
- **Step 5 执行导入**：确认面板（Alert info：生产环境写操作确认 + "共 N 行将执行，M 行失败将被跳过，确定继续？"）+ 执行后 Progress 进度条 + 实时计数（已处理 X / 共 Y 行）+ 取消按钮（停止后保留已导入，进度条停止）。执行并发 p-limit 8-10，每行 operationId = import-<jobId>-<rowIndex>-<attempt> 幂等。
- **Step 6 结果报告**：统计卡（成功/更新/跳过/失败 4 个 Statistic，色区分）+ 失败明细 Table（行号 + 错误详情可展开字段级）+ "下载失败行 CSV"（含 __error 列，供修正重导）+ "完成"按钮（回列表页）。全程写审计日志（spec 已保证）。
- **关键组件**：Steps + Segmented + Upload.Dragger + Table + Select + Radio + Tag + Alert + Progress + Statistic + Popconfirm + Button。
- **交互要点**：步骤间可 Previous 返回重看（不改数据）；Step 4 预检结果到达前下一步禁用；执行中禁止切换实体类型；失败行提供下载，强调"修正后重新导入"闭环。
- **状态处理**：Loading（Step 4 预检 Spin"正在校验 N 行…"；Step 5 进度条）；Empty（上传空文件 → 即时错误"文件为空，请重新上传"；解析 0 行同理）；Error（文件格式/超限 → Dragger 下方 Alert；校验硬错误 → 阻塞 + 明细；执行行失败 → 计入失败列并继续）。
- **空态引导**：空文件/无有效行给出明确指引（"请使用模板填写后再上传"）。

## 9. 审计日志 `/audit-logs`

- **页面结构**：页头（标题"审计日志" + 说明 13px muted"记录所有写操作留痕"）+ 筛选工具栏：操作人（Select）、操作类型（Select：登录/新建/编辑/发布/下线/删除/导入）、对象类型（Select：博主/门店）、时间范围（RangePicker）+ 关键字搜索。Table 列 = 时间（13px mono，倒序默认）、操作人（Avatar 首字母 + 用户名）、操作类型（Tag：写操作 primary / 状态操作 warning / 导入 info / 删除 danger）、对象（类型 Tag + 名称）、操作详情（变更摘要，如"粉丝数 1000 → 1200"，可展开 Descriptions 前后值对比）、来源（IP，可选列）。
- **关键组件**：Table + Select + RangePicker + Tag + Descriptions（展开行）+ Pagination + Button（导出可选，MVP 不做）。
- **交互要点**：默认按时间倒序；行展开显示 before/after 前后值（Descriptions 两列对照）；分页 20/页；时间范围过滤联动查询。
- **状态处理**：Loading（Table loading）；Empty（"暂无审计记录"）；Error（Alert + 重试）；Edge（变更摘要超长 ellipsis，详情在展开行完整展示）。
- **空态引导**：无记录时提示调整筛选条件或暂无数据。

## 10. 探店视频列表 `/videos`

- **页面结构**：页头（标题"探店视频" + 右侧"新建视频" primary）。筛选工具栏：状态 Select（全部/草稿/已发布/已下线）、博主 Select（可选项，前端过滤）+ 关键字 Input.Search（BV 号/标题）。下方白底 Card 内 Table：列 = 封面（96×54 缩略图，缺失显占位）、BV 号（mono 等宽）、标题（14px medium，无标题显"—"）、博主（Avatar 24px + 昵称）、关联门店（Tag 列表 ≤2 + "+N"）、状态（Badge）、更新时间（13px muted）、操作（编辑链接 + 发布/下线）。点击行 → 编辑页。
- **关键组件**：Table + Tag + Badge + Select + Input.Search + Pagination + Button + Popconfirm。
- **交互要点**：列表接口只返回摘要（无博主名/门店名），进入列表时逐条补详情（分页内并发拉取，失败行隐式降级为占位）；发布/下线 Popconfirm 确认后调 setVisitVideoStatus；状态切换成功 → message.success + 刷新；分页 20/页。
- **状态处理**：Loading（Table loading）；Empty（"暂无探店视频" + "新建视频" CTA）；Error（Alert + 重试）；Edge（标题超长 ellipsis + Tooltip）。
- **空态引导**：引导新建，点击直达。

## 11. 探店视频编辑 `/videos/:id`（新建共用）

- **页面结构**：页头（面包屑"探店视频 / 编辑视频" + 右侧"保存" primary + "取消" ghost）。内容两栏：左侧主表单 Card（宽度 720px）：BV 号 Input（必填，`^BV[0-9A-Za-z]{10}$`，mono）、封面（云存储选择器 grid，目录 videos，未传显占位）、博主 Select（必填，切换后重置关联门店）、关联门店 Select mode=multiple（必填 ≥1，候选取当前博主已绑定门店；未绑定门店时禁用并提示先去博主编辑页绑定）、标题 Input（选填）、播放量 InputNumber（min 0）、发布时间 DatePicker（选填；标题/播放量/发布时间必须同填或同空）。右侧辅助面板 Card（240px）：状态（Badge + 切换按钮 发布/下线）、更新时间、查看审计、危险区（删除按钮 danger）。
- **关键组件**：Form + Input + Select + DatePicker + InputNumber + Card + Descriptions + Popconfirm + Button + CloudImagePicker。
- **交互要点**：切换博主 → 调 getBlogger 取该博主 storeIds 作为门店候选（失败保留原候选并提示）；BV 号失焦校验格式；保存携带 expectedRevision（乐观锁）；保存成功 → message.success + 返回列表；CONFLICT → Modal 提示重新加载。
- **状态处理**：Loading（表单 Skeleton）；Error（加载失败 Alert + 重试）；Saved（message 反馈）；新建态（无 revision，保存即 create）。
- **空态引导**：无数据字段显示占位"—"。

---

## 图标语义映射参考（前端映射到 @ant-design/icons）

| 语义名 | 建议组件（@ant-design/icons） | 尺寸规范 |
|--------|------------------------------|----------|
| 仪表盘图标 | DashboardOutlined | 16px 菜单内/20px 页头 |
| 博主图标 | UserOutlined / TeamOutlined | 16-20px |
| 门店图标 | ShopOutlined / EnvironmentOutlined | 16-20px |
| 批量导入图标 | UploadOutlined / ImportOutlined | 16-20px |
| 审计日志图标 | FileSearchOutlined / HistoryOutlined | 16-20px |
| 上传图标（拖拽区） | InboxOutlined / UploadOutlined | 48px（拖拽区大图标） |
| 下载模板图标 | DownloadOutlined | 14-16px 行内 |
| 搜索图标 | SearchOutlined | 16px |
| 新建图标 | PlusOutlined | 14-16px 按钮内 |
| 编辑图标 | EditOutlined | 14px 表格行内 |
| 发布图标 | RocketOutlined / CheckCircleOutlined | 14px 行内 |
| 下线图标 | PauseCircleOutlined / StopOutlined | 14px 行内 |
| 删除图标 | DeleteOutlined | 14px 行内（danger 色） |
| 更多操作图标 | MoreOutlined | 16px |
| 保存图标 | SaveOutlined | 14-16px 按钮内 |
| 返回图标 | ArrowLeftOutlined | 16px |
| 刷新图标 | ReloadOutlined | 16px（重试按钮） |
| 用户菜单图标 | SettingOutlined / LogoutOutlined | 16px |
| 成功图标 | CheckCircleFilled | 16px（Badge/结果） |
| 警告图标 | ExclamationCircleFilled | 16px |
| 错误图标 | CloseCircleFilled | 16px |
| 信息图标 | InfoCircleOutlined | 16px |
| 眼睛切换（密码） | EyeOutlined / EyeInvisibleOutlined | 16px |

> 规则：全项目只允许 @ant-design/icons；尺寸 16（行内/表格）/ 20（按钮内/页头）/ 24（独立大图标/拖拽区）；禁止 emoji 出现在任何功能图标位置。
