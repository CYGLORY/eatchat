import { getCurrentEnvironment } from './config/environment';
import { privacyService } from './services/privacy-service';

App({
  onLaunch() {
    privacyService.register();
    const { cloudEnvId } = getCurrentEnvironment();
    if (cloudEnvId && wx.cloud) {
      wx.cloud.init({
        env: cloudEnvId,
        traceUser: true
      });
    }
    // 预热云函数：冷启动场景下提前唤醒 catalog 实例，减少首次业务请求延迟
    if (cloudEnvId && wx.cloud) {
      wx.cloud.callFunction({
        name: 'catalog',
        data: { action: 'getHomeFeed', query: {} },
        config: { env: cloudEnvId }
      }).catch(() => { /* 静默失败，不阻塞启动 */ });
    }
  }
});
