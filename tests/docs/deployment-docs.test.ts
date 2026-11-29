import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
const files = ['docs/deployment/cloud-development.md', 'docs/deployment/database-schema.md', 'docs/deployment/release-checklist.md'];
describe('deployment documentation',()=>{
  it('records fixed environments, resources, protections, and rollback',async()=>{
    const text=(await Promise.all(files.map(file=>readFile(file,'utf8')))).join('\n');
    for(const value of ['wx465d3563ab869d7f','cloudbase-d8g56garxf565ee8a','stores','bloggers','favorites','users','catalog','profile','seed-dev-data','ALLOW_SEED','ADMIN_OPENIDS','回滚','AppSecret']) expect(text).toContain(value);
  });

  it('defines schema v3, environment isolation, and confirmation boundaries', async () => {
    const [cloudDevelopment, databaseSchema, releaseChecklist] = await Promise.all(files.map(file => readFile(file, 'utf8')));
    for (const value of [
      'schemaVersion: `3`', '`admins`', '`audit_logs`', '`system_meta`', '`visit_videos`',
      '`test_visit_videos`', '11 个索引', 'ADMINONLY'
    ]) {
      expect(databaseSchema).toContain(value);
    }
    for (const value of [
      '本地实现不创建云环境', 'APP_ENV_KIND=test', 'APP_ENV_KIND=production',
      '正式版连接 `cloudbase-d8g56garxf565ee8a`', 'inspect', 'plan', 'recordVersion',
      'FunctionCreating', '先部署兼容 schema v2 的 `database-bootstrap`'
    ]) {
      expect(cloudDevelopment).toContain(value);
    }
    for (const value of [
      '正式环境写入需再次确认', '失败时不自动删除', '审计日志', '隐私',
      '测试逻辑集合不会随正式迁移自动创建', '`trial`（体验版）与 `release` 均连接',
      '本地产物和待部署清单中不存在 `test-*` 包装函数'
    ]) {
      expect(releaseChecklist).toContain(value);
    }
  });
});
