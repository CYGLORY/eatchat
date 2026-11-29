# 云数据库结构

当前 schemaVersion: `3`。本地 `develop` 不连接云数据库；`trial` 已固定停用，不初始化 CloudBase 或访问任何集合；`release` 才访问正式集合。正式环境为 `cloudbase-d8g56garxf565ee8a`。客户端规则：所有集合均不允许直接读写，业务访问只能经过云函数。

## 正式集合

共 8 个正式集合：

| 集合 | 主要字段 | 用途与约束 |
|---|---|---|
| `stores` | `_id`、名称、分类、地址、坐标、图片、`bloggerIds`、`status`、`revision`、时间戳 | 目录门店；稳定 ID、状态、版本和搜索字段均由服务端维护。 |
| `bloggers` | `_id`、名称、简介、头像、地区、`storeIds`、`status`、`revision`、时间戳 | 目录博主；与门店关系由管理云函数原子维护。 |
| `favorites` | `_id`、`ownerId`、`storeId`、`createdAt` | 收藏仅按服务端哈希身份读写。 |
| `users` | `_id`、昵称、头像、时间戳 | 用户最小资料，仅服务端当前身份可访问。 |
| `admins` | `_id`、角色、状态、创建人哈希、时间戳 | 管理员目录；仅存哈希身份、角色和状态。 |
| `audit_logs` | `_id`、动作、对象类型和 ID、环境、管理员 ID、前后摘要、时间戳 | 管理写入审计；页面仅展示脱敏白名单字段。 |
| `system_meta` | `_id`、`schemaVersion`、环境标识、迁移和引导状态、时间戳 | 记录环境和迁移状态。 |
| `visit_videos` | `_id`、`bloggerId`、`bvid`、封面、标题、`status`、`revision`、时间戳 | 探店视频独立实体；视频信息不得回填为博主的单值字段。 |

## 索引

共 11 个索引，名称和字段顺序以 `cloudfunctions/shared/database-schema.ts` 为准：

1. `stores.status_updated`：`status` 升序、`updatedAt` 降序。
2. `stores.status_city_updated`：`status`、`cityName` 升序，`updatedAt` 降序。
3. `stores.status_local_updated`：`status`、`isLocalSpecialty` 升序，`updatedAt` 降序。
4. `bloggers.status_updated`：`status` 升序、`updatedAt` 降序。
5. `favorites.owner_created`：`ownerId` 升序、`createdAt` 降序。
6. `admins.status_role`：`status`、`role` 升序。
7. `audit_logs.created`：`createdAt` 降序。
8. `audit_logs.actor_created`：`actorAdminId` 升序、`createdAt` 降序。
9. `audit_logs.target_created`：`targetType`、`targetId` 升序，`createdAt` 降序。
10. `visit_videos.status_updated`：`status` 升序、`updatedAt` 降序。
11. `visit_videos.blogger_status_updated`：`bloggerId`、`status` 升序，`updatedAt` 降序。

`visit_videos` 的两个索引均为非唯一索引，集合权限设为 `ADMINONLY`。索引可用状态、字段顺序或权限无法回读确认时，停止迁移。

## 同环境测试逻辑集合

共享后端保留条件性的 `test_` 集合映射：若未来经独立设计和授权恢复测试函数，其只能访问 `test_stores`、`test_bloggers`、`test_favorites`、`test_users`、`test_admins`、`test_audit_logs`、`test_system_meta`、`test_visit_videos`。11 个测试索引应使用与正式索引相同的名称、字段和顺序，只替换集合名为对应的 `test_` 名称；客户端同样不可直接读写。

测试逻辑集合不会随正式迁移自动创建。当前不存在本地或云端 `test-*` 测试函数；只有获得对测试函数入口、门禁、环境变量、规则和集合的逐项明确确认后，才可重新建立或启用它们。

## schema v2 至 v3 的正式迁移边界

`database-bootstrap` 的 `inspect` 与 `plan` 是只读预检。正式迁移仅允许从已知的 schema v2 进入 schema v3：发现未知集合、未知业务文档、不同 schemaVersion、权限异常或索引不一致时停止，不迁移、不清理、不写入业务数据。

`recordVersion` 仅在 8 个集合齐全、环境类型一致且已启用的超级管理员已获授权时执行；它原子记录 `system_meta/environment.schemaVersion = 3` 和 `migration:3`。创建集合或索引失败时不自动删除、不覆盖业务数据，也不以初始化或种子恢复。
