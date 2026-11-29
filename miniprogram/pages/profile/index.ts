import type { VisitorProfile } from '../../models/profile';
import { APP_VERSION } from '../../config/app-version';
import { TAB_REFRESH_TTL_MS } from '../../config/constants';
import {
  consumeBloggersFollowFilterIntent,
  consumeHomeNavigationIntent,
  favoriteEvents,
  followEvents,
  setBloggersFollowFilterIntent,
  setHomeNavigationIntent
} from '../../services/app-events';
import { getAuthService } from '../../services/auth-service';
import { RepositoryError } from '../../services/repositories/errors';
import { getRepositories } from '../../services/repositories/factory';
import {
  readSwrCache,
  writeSwrCache,
  isSwrCacheStale,
  PROFILE_CACHE_KEY,
} from '../../services/swr-cache';
import { getLocalVisitorProfile } from '../../services/repositories/local/local-profile-repository';
import { readFeedbackViewedAt } from '../../services/feedback-read-state';
import { deriveProfileState, shouldShowProfileEditor } from './profile-state';
import {
  buildSharePath,
  buildShareAppMessage,
  buildShareTimeline,
} from '../../utils/share';

interface ProfileCacheData {
  profile: VisitorProfile;
  favoriteIds: string[];
}

Page({
  data: {
    status: 'loading',
    message: '',
    profile: null as VisitorProfile | null,
    favoriteCount: 0,
    followingCount: 0,
    identityLabel: '',
    loginDisabled: true,
    loginAvailable: false,
    showProfileEditor: false,
    /** 是否展开资料编辑表单（用户主动点击"修改资料"才展开）。 */
    editing: false,
    editingNickname: '',
    editingAvatarPath: '',
    /** 当前是否已登录（用于"修改资料"入口判断）。 */
    authenticated: false,
    /** 本月剩余可修改次数与额度说明（来自服务端权威计数）。 */
    remainingEdits: 0,
    canEdit: false,
    editQuotaLabel: '',
    feedbackBadge: 0,
    appVersion: APP_VERSION
  },
  requestVersion: 0,
  badgeVersion: 0,
  badgeLoadedAt: 0,
  badgeViewedAt: -1,
  lastLoadedAt: 0 as number,
  unsubscribeFavorites: undefined as (() => void) | undefined,
  unsubscribeFollows: undefined as (() => void) | undefined,
  _pendingAvatarTempPath: '' as string,

  onLoad() {
    this.unsubscribeFavorites = favoriteEvents.on(() => void this.loadProfile(true));
    this.unsubscribeFollows = followEvents.on(() => void this.refreshFollowingCount());
    // 先立刻用本地默认资料渲染，避免首屏等待云函数冷启动
    this.renderCachedOrLocal();
  },

  /** 用 SWR 缓存或本地默认资料立即渲染（不触发网络），保证首屏秒开 */
  renderCachedOrLocal() {
    const cached = readSwrCache<ProfileCacheData>(PROFILE_CACHE_KEY);
    const profile = cached?.profile ?? getLocalVisitorProfile();
    const favoriteIds = cached?.favoriteIds ?? [];
    const auth = getAuthService();
    const state = deriveProfileState(profile, favoriteIds, auth.isAvailable(), profile.authenticated);
    this.setData({
      status: 'ready',
      ...state,
      loginAvailable: auth.isAvailable(),
      showProfileEditor: shouldShowProfileEditor(profile)
    });
    this.lastLoadedAt = cached ? Date.now() : 0;
  },

  onShow() {
    const loadedAt = this.lastLoadedAt;
    const stale = !loadedAt || Date.now() - loadedAt > TAB_REFRESH_TTL_MS;
    if (stale) {
      // 后台静默刷新：不显示 whole-page loading，秒开的本地渲染已就位
      void this.loadProfile();
    }
    void this.refreshFeedbackBadge();
    void this.refreshFollowingCount();
  },

  onUnload() {
    this.requestVersion += 1;
    this.badgeVersion += 1;
    this.unsubscribeFavorites?.();
    this.unsubscribeFollows?.();
  },

  /**
   * 计算「我的反馈」未读红点。
   * 走轻量 countMine（不拉全量列表）；TTL 内且查看时间未变化时跳过，避免频繁请求。
   */
  async refreshFeedbackBadge() {
    const viewedAt = readFeedbackViewedAt();
    const now = Date.now();
    if (this.badgeViewedAt === viewedAt && now - this.badgeLoadedAt < TAB_REFRESH_TTL_MS) {
      return;
    }
    const version = ++this.badgeVersion;
    try {
      const result = await getRepositories().feedback.countMyFeedback(viewedAt);
      if (version !== this.badgeVersion) return;
      this.badgeLoadedAt = now;
      this.badgeViewedAt = viewedAt;
      this.setData({ feedbackBadge: result.unread });
    } catch {
      // 红点失败不影响页面其余内容
    }
  },

  async loadProfile(force = false) {
    const requestVersion = ++this.requestVersion;
    const auth = getAuthService();
    const loginAvailable = auth.isAvailable();
    const repositories = getRepositories();
    const cacheKey = PROFILE_CACHE_KEY;
    const cached = readSwrCache<ProfileCacheData>(cacheKey);
    const stale = isSwrCacheStale(cacheKey, TAB_REFRESH_TTL_MS);

    // 命中未过期缓存：直接使用，纯本地秒回，不触发网络（收藏变更 force 刷新时跳过）
    if (!force && cached && !stale) {
      if (requestVersion !== this.requestVersion) return;
      const state = deriveProfileState(cached.profile, cached.favoriteIds, loginAvailable, cached.profile.authenticated);
      this.setData({ status: 'ready', ...state, loginAvailable, showProfileEditor: shouldShowProfileEditor(cached.profile) });
      this.lastLoadedAt = Date.now();
      return;
    }

    try {
      // 聚合接口：一次云调用同时取回资料与收藏，省一次冷启动往返
      const { profile, favoriteStoreIds } = await repositories.profile.getProfileFeed();
      if (requestVersion !== this.requestVersion) return;
      const state = deriveProfileState(profile, favoriteStoreIds, loginAvailable, profile.authenticated);
      this.setData({
        status: 'ready',
        ...state,
        loginAvailable,
        showProfileEditor: shouldShowProfileEditor(profile)
      });
      this.lastLoadedAt = Date.now();
      writeSwrCache(cacheKey, { profile, favoriteIds: favoriteStoreIds });
    } catch (error) {
      if (requestVersion !== this.requestVersion) return;
      const message = error instanceof RepositoryError ? error.message : '资料加载失败，请重试';
      // 已在首次渲染展示了本地资料，这里仅在不曾渲染时切到错误态
      if (this.data.status !== 'ready') {
        this.setData({ status: 'error', message, loginAvailable });
      } else {
        wx.showToast({ title: '刷新失败，请重试', icon: 'none' });
      }
      this.lastLoadedAt = Date.now();
    }
  },

  async handleLogin() {
    try {
      wx.showLoading({ title: '登录中', mask: true });
      const profile = await getAuthService().beginLogin();
      wx.hideLoading();
      // 必须经 deriveProfileState：登录返回的是新资料（含 displayId），
      // 只 setData({ profile }) 会让 displayIdLabel 保持空值，编号徽标不显示。
      const existing = readSwrCache<ProfileCacheData>(PROFILE_CACHE_KEY);
      const favoriteIds = existing?.favoriteIds ?? [];
      const state = deriveProfileState(profile, favoriteIds, true, profile.authenticated);
      this.setData({
        ...state,
        identityLabel: '已登录',
        loginDisabled: true,
        loginAvailable: true,
        showProfileEditor: shouldShowProfileEditor(profile)
      });
      writeSwrCache(PROFILE_CACHE_KEY, { profile, favoriteIds });
      this.lastLoadedAt = Date.now();
      wx.showToast({ title: '登录成功', icon: 'success' });
    } catch {
      wx.hideLoading();
      wx.showToast({ title: '登录失败，请重试', icon: 'none' });
    }
  },

  /** 由 profile-editor 弹窗透传：选好头像后记录临时路径，保存时再上传。 */
  handleChooseAvatar(event: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
    this._pendingAvatarTempPath = event.detail.avatarUrl;
    this.setData({ editingAvatarPath: event.detail.avatarUrl });
  },

  /** 由 profile-editor 弹窗透传：昵称输入。 */
  handleNicknameInput(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ editingNickname: event.detail.value });
  },

  async handleSaveProfile() {
    const nickname = this.data.editingNickname.trim();
    if (!nickname) {
      wx.showToast({ title: '请输入昵称', icon: 'none' });
      return;
    }
    if (!this.data.canEdit) {
      wx.showToast({ title: this.data.editQuotaLabel, icon: 'none' });
      return;
    }
    wx.showLoading({ title: '保存中', mask: true });
    try {
      let avatarPath = '';
      if (this._pendingAvatarTempPath) {
        const cloudPath = `eat-what/profiles/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const upload = await wx.cloud.uploadFile({
          cloudPath,
          filePath: this._pendingAvatarTempPath
        });
        avatarPath = upload.fileID;
      }
      const repositories = getRepositories();
      const updated = await repositories.profile.updateProfile({ nickname, avatarPath: avatarPath || undefined });
      wx.hideLoading();
      // 必须经 deriveProfileState：只 setData({ profile }) 会让 displayIdLabel/额度等
      // 派生字段保持旧值，表现为"改完资料编号或剩余次数不对"。
      const existing = readSwrCache<ProfileCacheData>(PROFILE_CACHE_KEY);
      const favoriteIds = existing?.favoriteIds ?? [];
      this.setData({
        ...deriveProfileState(updated, favoriteIds, true, updated.authenticated),
        // 保存成功后收起表单；用户想再改可以重新展开
        showProfileEditor: false,
        editingNickname: '',
        editingAvatarPath: '',
        editing: false
      });
      this._pendingAvatarTempPath = '';
      writeSwrCache(PROFILE_CACHE_KEY, { profile: updated, favoriteIds });
      wx.showToast({ title: '资料已更新', icon: 'success' });
    } catch (error) {
      wx.hideLoading();
      // 配额不足时展示服务端给出的具体说明（含何时可再次修改）
      if (error instanceof RepositoryError && error.code === 'QUOTA_EXCEEDED') {
        wx.showModal({ title: '本月修改次数已用完', content: error.message, showCancel: false });
        return;
      }
      wx.showToast({ title: '保存失败，请重试', icon: 'none' });
    }
  },

  /** 展开资料编辑表单（用户主动点击才展开，不再只在昵称为默认值时出现）。 */
  handleStartEdit() {
    if (!this.data.authenticated) {
      void this.handleLogin();
      return;
    }
    if (!this.data.canEdit) {
      wx.showToast({ title: this.data.editQuotaLabel, icon: 'none' });
      return;
    }
    const current = this.data.profile;
    this.setData({
      editing: true,
      showProfileEditor: true,
      editingNickname: current?.nickname && current.nickname !== '微信用户' ? current.nickname : '',
      editingAvatarPath: current?.avatarPath ?? ''
    });
  },

  handleCancelEdit() {
    this.setData({
      editing: false,
      showProfileEditor: false,
      editingNickname: '',
      editingAvatarPath: ''
    });
    this._pendingAvatarTempPath = '';
  },

  handleOpenFavorites() {
    setHomeNavigationIntent('favorites');
    wx.switchTab({
      url: '/pages/home/index',
      fail: () => {
        consumeHomeNavigationIntent();
        wx.showToast({ title: '暂时无法打开想去清单', icon: 'none' });
      }
    });
  },

  /** 「我的」页的关注数：未登录或云端不可用时保持 0，不阻塞页面。 */
  async refreshFollowingCount() {
    try {
      const ids = await getRepositories().follows.listFollowingBloggerIds();
      this.setData({ followingCount: ids.length });
    } catch {
      this.setData({ followingCount: 0 });
    }
  },

  handleOpenFollowing() {
    setBloggersFollowFilterIntent();
    wx.switchTab({
      url: '/pages/bloggers/index',
      fail: () => {
        consumeBloggersFollowFilterIntent();
        wx.showToast({ title: '暂时无法打开关注列表', icon: 'none' });
      }
    });
  },

  handleOpenMyFeedback() {
    wx.navigateTo({
      url: '/pages/my-feedback/index',
      fail: () => wx.showToast({ title: '暂时无法打开我的反馈', icon: 'none' })
    });
  },

  handleOpenServiceTerms() {
    wx.navigateTo({
      url: '/pages/legal/index',
      fail: () => wx.showToast({ title: '暂时无法打开服务协议', icon: 'none' })
    });
  },

  handleOpenPrivacyPolicy() {
    const wxPrivacy = wx as unknown as {
      openPrivacyContract?: (options: { success?: () => void; fail?: () => void }) => void;
    };
    if (wxPrivacy.openPrivacyContract) {
      wxPrivacy.openPrivacyContract({
        fail: () => wx.showToast({ title: '隐私指引未配置，请联系客服', icon: 'none' })
      });
    } else {
      wx.showToast({ title: '当前微信版本不支持，请更新后重试', icon: 'none' });
    }
  },

  onShareAppMessage() {
    return buildShareAppMessage({
      title: '发现身边好店',
      path: buildSharePath('/pages/home/index'),
    });
  },

  onShareTimeline() {
    return buildShareTimeline({
      title: '发现身边好店',
    });
  }
});
