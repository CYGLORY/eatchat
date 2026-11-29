# OPEN-DECISIONS — 悬而未决登记册

> 规则：只追加 + 就地关闭（OPEN → RESOLVED，补 Resolution 字段）。每次 Phase 开始时复现未决项。
> 状态汇总：0 未决 + 1 已决

| Date | Source | Open Item | Related Constraints | Current Leaning | Blocked By | Resolves When | Status |
|------|--------|-----------|---------------------|-----------------|------------|---------------|--------|
| 2026-08-20 | Phase 1 (PM) | 门店导入唯一键 | Store 模型无 platformAccountId（博主才有 B站UID），按"uid+昵称"去重规则无法直接套用到门店 | 门店唯一键 = name + cityName（如"阿三大排档+厦门市"），冲突时跳过主体、保留现有数据 | 等用户在三文档确认时拍板 | 用户确认后 | RESOLVED (2026-08-20: 用户确认门店唯一键 = name + cityName，冲突跳过) |
