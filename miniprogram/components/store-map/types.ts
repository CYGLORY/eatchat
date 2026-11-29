export interface MapBloggerAvatarView {
  id: string;
  name: string;
  avatarPath: string;
}

export const FALLBACK_BLOGGER_AVATAR_PATH = '/assets/avatars/visitor.png';

export interface MapStoreItem {
  id: string;
  name: string;
  address: string;
  imagePath: string;
  latitude: number;
  longitude: number;
  avatars: MapBloggerAvatarView[];
  overflowCount: number;
}
