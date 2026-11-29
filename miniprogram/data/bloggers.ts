import type { Blogger } from '../models/blogger';

type LocalBloggerInput = Omit<Blogger, 'status' | 'revision' | 'createdAt'>;

function defineBlogger(value: LocalBloggerInput): Blogger {
  return {
    ...value,
    status: 'published',
    revision: 1,
    createdAt: value.updatedAt
  };
}

export const BLOGGERS: readonly Blogger[] = [
  defineBlogger({
    id: 'blogger-bilibili-1781681364',
    name: '特厨魏味-',
    bio: '',
    avatarPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/bloggers/blogger-1781681364-avatar.jpg',
    followerLabel: '52.5w粉丝',
    followerCount: 525000,
    followerCountUpdatedAt: 1_786_283_592_000,
    platform: 'bilibili',
    platformAccountId: '1781681364',
    platformUrl: 'https://space.bilibili.com/1781681364',
    regions: ['沈阳'],
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  }),
  defineBlogger({
    id: 'blogger-bilibili-403082144',
    name: 'JASON刘雨鑫',
    bio: '',
    avatarPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/bloggers/blogger-bilibili-403082144.jpg',
    followerLabel: '75.1w粉丝',
    followerCount: 751000,
    followerCountUpdatedAt: 1_786_283_592_000,
    platform: 'bilibili',
    platformAccountId: '403082144',
    platformUrl: 'https://space.bilibili.com/403082144',
    regions: ['沈阳'],
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  }),
  defineBlogger({
    id: 'blogger-bilibili-598747718',
    name: '南北饭斗罗',
    bio: '',
    avatarPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/bloggers/blogger-bilibili-598747718.jpg',
    followerLabel: '39.2w粉丝',
    followerCount: 392000,
    followerCountUpdatedAt: 1_786_283_592_000,
    platform: 'bilibili',
    platformAccountId: '598747718',
    platformUrl: 'https://space.bilibili.com/598747718',
    regions: ['沈阳'],
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  }),
  defineBlogger({
    id: 'blogger-bilibili-33878413',
    name: '睿哥有点小食力',
    bio: '',
    avatarPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/bloggers/blogger-bilibili-33878413.jpg',
    followerLabel: '42.0w粉丝',
    followerCount: 420000,
    followerCountUpdatedAt: 1_786_283_592_000,
    platform: 'bilibili',
    platformAccountId: '33878413',
    platformUrl: 'https://space.bilibili.com/33878413',
    regions: ['沈阳'],
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  })
];
