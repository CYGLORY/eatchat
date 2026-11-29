import { describe, expect, it } from 'vitest';
import type { Blogger } from '../../miniprogram/models/blogger';
import type { VisitVideo } from '../../miniprogram/models/visit-video';
import {
  buildOtherBloggerVisitCards,
  latestPublishedVideo,
  resolveVideoCover,
  type BloggerVisitSource
} from '../../miniprogram/pages/store-detail/store-detail-state';

function blogger(id: string, overrides: Partial<Blogger> = {}): Blogger {
  return {
    id,
    name: `博主 ${id}`,
    bio: '',
    avatarPath: `/assets/avatars/${id}.jpg`,
    followerLabel: '1.2w粉丝',
    regions: ['沈阳'],
    storeIds: ['store-1'],
    status: 'published',
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  };
}

function video(id: string, bloggerId: string, overrides: Partial<VisitVideo> = {}): VisitVideo {
  return {
    id,
    platform: 'bilibili',
    bvid: `BV-${id}`,
    sourceUrl: `https://www.bilibili.com/video/BV-${id}`,
    coverPath: `/assets/videos/${id}.jpg`,
    title: `视频 ${id}`,
    bloggerId,
    storeIds: ['store-1'],
    status: 'published',
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  };
}

describe('store detail blogger visit state', () => {
  it('excludes the current blogger and keeps the related blogger order', () => {
    const sources: BloggerVisitSource[] = [
      { blogger: blogger('current'), videos: [video('current', 'current')] },
      {
        blogger: blogger('other-a'),
        videos: [
          video('old', 'other-a', { publishedAt: 10, updatedAt: 100 }),
          video('new', 'other-a', { publishedAt: 20, updatedAt: 20 })
        ]
      },
      { blogger: blogger('other-b'), videos: [] }
    ];

    const cards = buildOtherBloggerVisitCards(sources, 'current', '/assets/stores/fallback.jpg');

    expect(cards.map((card) => card.bloggerId)).toEqual(['other-a', 'other-b']);
    expect(cards[0]).toMatchObject({
      coverPath: '/assets/videos/new.jpg',
      titleLabel: '视频 new'
    });
    expect(cards[1]).toMatchObject({
      coverPath: '/assets/stores/fallback.jpg',
      titleLabel: '探过这家店'
    });
  });

  it('includes every related blogger when there is no current blogger context', () => {
    const sources: BloggerVisitSource[] = [
      { blogger: blogger('first'), videos: [video('first', 'first')] },
      { blogger: blogger('second'), videos: [video('second', 'second')] }
    ];

    expect(buildOtherBloggerVisitCards(sources, '', '/fallback.jpg').map((card) => card.bloggerId))
      .toEqual(['first', 'second']);
  });

  it('selects the latest published video before applying the cover fallback', () => {
    const videos = [
      video('draft', 'blogger-1', { status: 'draft', publishedAt: 100 }),
      video('missing-cover', 'blogger-1', { coverPath: '', publishedAt: 90 }),
      video('fallback-time', 'blogger-1', { publishedAt: undefined, updatedAt: 70 }),
      video('latest', 'blogger-1', { publishedAt: 80, updatedAt: 10 })
    ];

    expect(resolveVideoCover(videos)).toBe('');

    const cards = buildOtherBloggerVisitCards(
      [{ blogger: blogger('blogger-1'), videos }],
      '',
      '/assets/stores/fallback.jpg'
    );
    expect(cards[0]).toMatchObject({
      coverPath: '/assets/stores/fallback.jpg',
      titleLabel: '视频 missing-cover'
    });
  });

  it('uses updated time as a stable tie-breaker for equal publish times', () => {
    const videos = [
      video('first', 'blogger-1', { publishedAt: 80, updatedAt: 10 }),
      video('second', 'blogger-1', { publishedAt: 80, updatedAt: 20 })
    ];

    expect(resolveVideoCover(videos)).toBe('/assets/videos/second.jpg');
  });

  it('exposes the latest published video so callers can read its bvid alongside the cover', () => {
    const videos = [
      video('draft', 'blogger-1', { status: 'draft', publishedAt: 100 }),
      video('latest', 'blogger-1', { publishedAt: 90, updatedAt: 10 })
    ];

    const hero = latestPublishedVideo(videos);

    expect(hero?.bvid).toBe('BV-latest');
    expect(hero?.coverPath).toBe('/assets/videos/latest.jpg');
  });

  it('keeps the hero bvid aligned with the cover path when both come from the same source video', () => {
    const videos = [video('single', 'blogger-1', { publishedAt: 50 })];

    const hero = latestPublishedVideo(videos);

    expect(hero?.coverPath).toBe(resolveVideoCover(videos));
    expect(hero?.bvid).toMatch(/^BV-single$/);
  });
});
