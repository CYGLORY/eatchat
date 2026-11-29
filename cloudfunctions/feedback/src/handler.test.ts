import { describe, expect, it } from 'vitest';
import { hashOpenId } from '../../shared/identity';
import type { StoredStoreFeedbackDocument } from '../../shared/feedback-documents';
import type { StoreFeedback } from '../../../miniprogram/models/feedback';
import type { StoreFeedbackDataSource } from './feedback-data-source';
import { handleFeedback } from './handler';

interface RecordingSource extends StoreFeedbackDataSource {
  submitted: StoredStoreFeedbackDocument[];
  published: boolean;
}

function recordingSource(options: { published?: boolean; existing?: StoreFeedback[] } = {}): RecordingSource {
  const submitted: StoredStoreFeedbackDocument[] = [];
  return {
    submitted,
    published: options.published !== false,
    async getPublishedStore(storeId) {
      return this.published && storeId === 'store-1';
    },
    async submit(document) {
      submitted.push(document);
    },
    async listByOwnerIdHash(ownerIdHash) {
      return (options.existing ?? []).filter(() => ownerIdHash.length > 0);
    },
    async countByOwnerIdHash(ownerIdHash, since) {
      const items = (options.existing ?? []).filter(() => ownerIdHash.length > 0);
      return {
        total: items.length,
        unread: items.filter((item) => item.status !== 'pending' && (item.handledAt ?? 0) > since).length
      };
    }
  };
}

const context = { openId: 'raw-openid', requestId: 'request-1' };

describe('feedback handler', () => {
  it('submits a pending feedback with hashed owner identity', async () => {
    const source = recordingSource();
    const result = await handleFeedback(
      {
        action: 'submit',
        storeId: 'store-1',
        storeName: '测试门店',
        type: 'address',
        description: '地址写错了',
        imagePaths: []
      },
      context,
      source
    );

    expect(result.ok).toBe(true);
    expect(source.submitted).toHaveLength(1);
    const stored = source.submitted[0];
    expect(stored.status).toBe('pending');
    expect(stored.ownerIdHash).toBe(hashOpenId('raw-openid'));
    expect(stored.storeId).toBe('store-1');
    expect(result.data).toMatchObject({ status: 'pending' });
  });

  it('rejects client-provided ownership fields', async () => {
    const source = recordingSource();
    const result = await handleFeedback(
      {
        action: 'submit',
        storeId: 'store-1',
        storeName: '测试门店',
        type: 'address',
        description: '地址写错了',
        imagePaths: [],
        ownerIdHash: 'forged'
      },
      context,
      source
    );

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    expect(source.submitted).toHaveLength(0);
  });

  it('rejects invalid feedback type', async () => {
    const source = recordingSource();
    const result = await handleFeedback(
      { action: 'submit', storeId: 'store-1', storeName: '门店', type: 'spam', description: 'x', imagePaths: [] },
      context,
      source
    );

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('rejects feedback for an unpublished or missing store', async () => {
    const source = recordingSource({ published: false });
    const result = await handleFeedback(
      { action: 'submit', storeId: 'store-1', storeName: '门店', type: 'hours', description: '时间不对', imagePaths: [] },
      context,
      source
    );

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('NOT_FOUND');
  });

  it('lists the current user feedback', async () => {
    const existing: StoreFeedback[] = [
      {
        id: 'f1',
        storeId: 'store-1',
        storeName: '测试门店',
        type: 'address',
        description: '地址写错了',
        imagePaths: [],
        status: 'pending',
        createdAt: 1
      }
    ];
    const source = recordingSource({ existing });
    const result = await handleFeedback({ action: 'listMine' }, context, source);

    expect(result.ok).toBe(true);
    expect(result.data).toEqual(existing);
  });

  it('rejects unknown actions', async () => {
    const source = recordingSource();
    const result = await handleFeedback({ action: 'delete' }, context, source);
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('counts total and unread feedback without listing documents', async () => {
    const existing: StoreFeedback[] = [
      { id: 'f1', storeId: 'store-1', storeName: 'A', type: 'address', description: 'x', imagePaths: [], status: 'resolved', createdAt: 1, handledAt: 200 },
      { id: 'f2', storeId: 'store-1', storeName: 'B', type: 'hours', description: 'y', imagePaths: [], status: 'rejected', createdAt: 2, handledAt: 150 },
      { id: 'f3', storeId: 'store-2', storeName: 'C', type: 'other', description: 'z', imagePaths: [], status: 'pending', createdAt: 3 }
    ];
    const source = recordingSource({ existing });

    const result = await handleFeedback({ action: 'countMine', since: 100 }, context, source);
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ total: 3, unread: 2 });

    const allRead = await handleFeedback({ action: 'countMine', since: 999 }, context, source);
    expect(allRead.data).toEqual({ total: 3, unread: 0 });
  });
});
