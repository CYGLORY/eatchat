import { describe, expect, it } from 'vitest';
import {
  createCollectionNamespace,
  schemaForEnvironment
} from '../../cloudfunctions/shared/collection-namespace';

describe('collection namespace', () => {
  it.each([
    ['production', 'stores', 'stores'],
    ['test', 'stores', 'test_stores'],
    ['test', 'system_meta', 'test_system_meta'],
    ['production', 'visit_videos', 'visit_videos'],
    ['test', 'visit_videos', 'test_visit_videos']
  ] as const)('maps %s logical collection %s to %s', (kind, logicalName, actualName) => {
    expect(createCollectionNamespace(kind).collection(logicalName)).toBe(actualName);
  });

  it('rejects invalid deployment namespaces and caller-controlled names', () => {
    expect(() => createCollectionNamespace('development' as never)).toThrowError(
      expect.objectContaining({ code: 'UNAVAILABLE' })
    );
    expect(() => createCollectionNamespace('test').collection('test_stores' as never)).toThrowError(
      expect.objectContaining({ code: 'INVALID_ARGUMENT' })
    );
  });

  it('projects every test collection and index through the same prefix', () => {
    const schema = schemaForEnvironment('test');
    expect(schema.collections.map((item) => item.name)).toEqual([
      'test_stores',
      'test_bloggers',
      'test_favorites',
      'test_users',
      'test_admins',
      'test_audit_logs',
      'test_system_meta',
      'test_visit_videos',
      'test_images',
      'test_store_feedback',
      'test_followers'
    ]);
    expect(schema.indexes).toContainEqual(expect.objectContaining({
      collection: 'test_stores',
      name: 'status_city_updated'
    }));
    expect(schema.indexes.every((index) => index.collection.startsWith('test_'))).toBe(true);
  });
});
