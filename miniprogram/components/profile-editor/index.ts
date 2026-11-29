Component({
  properties: {
    visible: { type: Boolean, value: false },
    /** 待编辑的昵称（由页面维护，组件不自行保存）。 */
    nickname: { type: String, value: '' },
    /** 待编辑的头像（本地临时路径优先，其次为已保存的云文件）。 */
    avatarPath: { type: String, value: '' },
    /** 本月剩余修改次数；仅在本弹窗内展示，主页面不显示。 */
    remainingEdits: { type: Number, value: 0 },
    /** 每月修改次数上限。 */
    monthlyLimit: { type: Number, value: 3 },
    /** 是否还有额度；false 时禁用保存并说明原因。 */
    canEdit: { type: Boolean, value: true }
  },
  methods: {
    /** 点击遮罩关闭；面板内的点击由 catchtap 拦住，不会穿透到这里。 */
    handleClose() {
      this.triggerEvent('cancel');
    },
    handleSheetTap() {
      // 阻止面板内点击冒泡到遮罩
    },
    /** 面板内容为空时不触发，避免误触遮罩关闭正在编辑的内容 */
    handleChooseAvatar(event: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
      this.triggerEvent('choose-avatar', { avatarUrl: event.detail.avatarUrl });
    },
    handleNicknameInput(event: WechatMiniprogram.Input) {
      this.triggerEvent('nickname-input', { value: event.detail.value });
    },
    handleSave() {
      this.triggerEvent('save');
    }
  }
});
