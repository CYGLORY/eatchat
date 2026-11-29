export interface FollowsDataSource {
  /** 当前用户关注的博主 ID（按关注时间倒序）。 */
  listByOwnerId(ownerId: string): Promise<string[]>;
  /** 只允许关注已发布博主。 */
  getPublishedBlogger(bloggerId: string): Promise<boolean>;
  /** 幂等写入：following=true 时创建（已存在则保持），false 时删除。 */
  set(ownerId: string, bloggerId: string, following: boolean): Promise<void>;
}
