import {
  FALLBACK_BLOGGER_AVATAR_PATH,
  type MapBloggerAvatarView,
  type MapStoreItem
} from '../../components/store-map/types';
import type { Blogger } from '../../models/blogger';
import type { Store } from '../../models/store';

const MAX_VISIBLE_AVATARS = 3;

export function deriveMapStoreItems(
  stores: readonly Store[],
  bloggers: readonly Blogger[]
): MapStoreItem[] {
  const bloggersById = new Map(bloggers.map((blogger) => [blogger.id, blogger]));

  return stores.map((store) => {
    const seenIds = new Set<string>();
    const relatedAvatars = store.bloggerIds.flatMap<MapBloggerAvatarView>((bloggerId) => {
      if (seenIds.has(bloggerId)) return [];
      seenIds.add(bloggerId);
      const blogger = bloggersById.get(bloggerId);
      if (!blogger) return [];
      return [{
        id: blogger.id,
        name: blogger.name,
        avatarPath: blogger.avatarPath || FALLBACK_BLOGGER_AVATAR_PATH
      }];
    });
    const avatars = relatedAvatars.length
      ? relatedAvatars
      : [{
          id: `fallback:${store.id}`,
          name: '博主头像',
          avatarPath: FALLBACK_BLOGGER_AVATAR_PATH
        }];

    return {
      id: store.id,
      name: store.name,
      address: store.address,
      imagePath: store.imagePath,
      latitude: store.latitude,
      longitude: store.longitude,
      avatars: avatars.slice(0, MAX_VISIBLE_AVATARS),
      overflowCount: Math.max(0, relatedAvatars.length - MAX_VISIBLE_AVATARS)
    };
  });
}
