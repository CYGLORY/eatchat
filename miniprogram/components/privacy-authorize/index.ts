import { privacyService } from '../../services/privacy-service';

interface PrivacyAuthorizeInstance {
  setData(data: Partial<{ visible: boolean; contractName: string }>): void;
  unsubscribe?: () => void;
}

Component({
  data: {
    visible: false,
    contractName: '《隐私保护指引》'
  },
  lifetimes: {
    attached() {
      const self = this as unknown as PrivacyAuthorizeInstance;
      self.unsubscribe = privacyService.onChange(() => {
        self.setData({
          visible: privacyService.isVisible(),
          contractName: privacyService.getContractName()
        });
      });
      self.setData({
        visible: privacyService.isVisible(),
        contractName: privacyService.getContractName()
      });
    },
    detached() {
      const self = this as unknown as PrivacyAuthorizeInstance;
      self.unsubscribe?.();
    }
  },
  methods: {
    onAgree() {
      privacyService.agree();
      this.setData({ visible: false });
    },
    onRefuse() {
      privacyService.refuse();
      this.setData({ visible: false });
      wx.showToast({ title: '未授权定位，可继续浏览默认城市', icon: 'none' });
    },
    openContract() {
      privacyService.openContract();
    }
  }
});
