import type { Blogger } from '../../models/blogger';
import type { VisitVideo } from '../../models/visit-video';
import { minRegionLabel } from '../../utils/format';

export interface BloggerVisitSource {
  blogger: Blogger;
  videos: readonly VisitVideo[];
}

export interface StoreVisitBloggerCard {
  id: string;
  bloggerId: string;
  name: string;
  avatarPath: string;
  followerLabel: string;
  regionsLabel: string;
  coverPath: string;
  titleLabel: string;
}

function videoTimestamp(video: VisitVideo): number {
  return video.publishedAt ?? video.updatedAt;
}

export function latestPublishedVideo(videos: readonly VisitVideo[]): VisitVideo | undefined {
  const publishedVideos = [...videos]
    .filter((video) => video.status === 'published')
    .sort((left, right) =>
      videoTimestamp(right) - videoTimestamp(left) || right.updatedAt - left.updatedAt
    );
  return publishedVideos[0];
}

export function resolveVideoCover(videos: readonly VisitVideo[]): string {
  return latestPublishedVideo(videos)?.coverPath ?? '';
}

export function buildOtherBloggerVisitCards(
  sources: readonly BloggerVisitSource[],
  currentBloggerId: string,
  fallbackCoverPath: string
): StoreVisitBloggerCard[] {
  return sources.flatMap(({ blogger, videos }) => {
    if (blogger.id === currentBloggerId) return [];
    const video = latestPublishedVideo(videos);
    return [{
      id: blogger.id,
      bloggerId: blogger.id,
      name: blogger.name,
      avatarPath: blogger.avatarPath || '/assets/avatars/visitor.png',
      followerLabel: blogger.followerLabel || '暂无粉丝数据',
      regionsLabel: blogger.regions.length ? blogger.regions.map(minRegionLabel).join(' · ') : '暂无地区',
      coverPath: video?.coverPath || fallbackCoverPath,
      titleLabel: video?.title || '探过这家店'
    }];
  });
}
