# ADR-004: Web 管理后台前端技术栈（Vite + React 18 + TS + Ant Design）

## Status
Accepted (2026-08-20)

## Background

「吃点啥」已有小程序（原生 TypeScript/WXML）与云函数（TypeScript）代码库。
Web 管理后台需要：列表、编辑、发布/下线、审计日志、CSV/XLSX 导入、账号密码登录。
MVP 选型原则：团队熟悉度优先、生态成熟、部署成本低（见 mvp-stack 矩阵）。

## Decision

采用 **Vite + React 18 + TypeScript + Ant Design 5 + React Router**，图标库锁定
**@ant-design/icons**（纯 SVG、随 AntD 生态、按需打包；全项目统一，禁止 emoji 图标）。

1. 对比矩阵（MVP 评分）：

| 方案 | 适用 | MVP 速度 | 生态 | 决策 |
|------|------|----------|------|------|
| Vite + React 18 + AntD | 管理后台/工具 | 高 | 高 | 采用 |
| Vite + Vue 3 + Element Plus | 中后台 | 高 | 中高 | 备选（团队更熟 Vue 时） |
| Next.js 14 | SaaS/内容站 | 中 | 高 | 不采用（无 SSR 需求，部署路径变重） |
| 原生小程序复用（Taro/uni-app 渲染 H5） | 多端 | 低 | 中 | 不采用（AGENTS.md 禁止引入跨端框架） |

2. 关键依赖（实现时按实际安装版本锚定）：
   - `react@18.x`、`react-dom@18.x`、`react-router-dom@6.x`
   - `antd@5.x`、`@ant-design/icons@5.x`
   - `@cloudbase/js-sdk@3.x`（登录 + callFunction）
   - `xlsx@0.18.5`（SheetJS CE，仅解析；CSV GBK 用 `TextDecoder('gbk')` 前置解码）
   - 并发控制 `p-limit@4.x`（导入执行）
   - 构建 `vite@5.x`、`typescript@5.x`、`eslint`（沿用仓库既有 eslint 配置风格）

3. 工程结构约束（对齐 `code-organization` 规范，单文件 ≤300 行、按资源分包）：
   - `src/pages/`：login、dashboard、bloggers、stores、audit-logs、import
   - `src/components/`：复用 UI（列表、表单、状态标签、导入向导）
   - `src/services/`：cloudbase 客户端封装（登录会话、callFunction 封装、错误映射）
   - `src/models/`：与 `miniprogram/models` 对应的 TS 类型（博主/门店/审计）
   - 图标只允许来自 `@ant-design/icons`，禁止在代码/文案中出现 emoji 图标。

4. 状态与数据流：路由守卫用 `auth.getSession()`；服务端状态用 TanStack Query（可选，
   列表/导入进度受益明显）；不引入全局状态库（MVP 不需要）。

## Consequences

正面：
- AntD 自带 Table/Form/Upload/Modal/消息反馈，管理后台 CRUD 与导入向导开发最快。
- 图标库与组件库同源，风格统一；React + TS 与现有云函数 TypeScript 栈一致，心智负担低。
- Vite 构建产物为纯静态，天然适配 ADR-003 静态托管。

负面：
- AntD 体积较大，需按路由 code-split（`React.lazy`），首屏控制在可接受范围。
- 若团队对 Vue 更熟，本决策应被重新评估（Vue 3 + Element Plus 为等价备选）。

## Related ADRs
ADR-001（认证）；ADR-002（导入）；ADR-003（部署）
