import type { StoreFeedbackType } from '../../models/feedback';
import { STORE_FEEDBACK_TYPE_LABELS } from '../../models/feedback';

interface FeedbackTypeOption {
  value: StoreFeedbackType;
  label: string;
}

const TYPE_OPTIONS: FeedbackTypeOption[] = (Object.keys(STORE_FEEDBACK_TYPE_LABELS) as StoreFeedbackType[])
  .map((value) => ({ value, label: STORE_FEEDBACK_TYPE_LABELS[value] }));

const MAX_IMAGES = 3;
const MAX_DESCRIPTION = 200;

Component({
  properties: {
    visible: { type: Boolean, value: false },
    storeName: { type: String, value: '' },
    submitting: { type: Boolean, value: false }
  },
  data: {
    typeOptions: TYPE_OPTIONS,
    activeType: 'address' as StoreFeedbackType,
    description: '',
    images: [] as string[],
    maxDescription: MAX_DESCRIPTION,
    canAddImage: true
  },
  observers: {
    visible(visible: boolean) {
      if (!visible) return;
      this.setData({
        activeType: 'address',
        description: '',
        images: [],
        canAddImage: true
      });
    }
  },
  methods: {
    handleClose() {
      if (this.data.submitting) return;
      this.triggerEvent('close');
    },
    handleSheetTap() {
      // 阻止点击面板时冒泡到遮罩关闭
    },
    handleSelectType(event: WechatMiniprogram.TouchEvent) {
      const value = event.currentTarget.dataset.type as StoreFeedbackType | undefined;
      if (!value) return;
      this.setData({ activeType: value });
    },
    handleDescriptionInput(event: WechatMiniprogram.Input) {
      this.setData({ description: event.detail.value.slice(0, MAX_DESCRIPTION) });
    },
    handleChooseImage() {
      const remaining = MAX_IMAGES - this.data.images.length;
      if (remaining <= 0) return;
      wx.chooseMedia({
        count: remaining,
        mediaType: ['image'],
        sizeType: ['compressed'],
        sourceType: ['album', 'camera'],
        success: (result) => {
          const paths = result.tempFiles.map((file) => file.tempFilePath);
          const images = [...this.data.images, ...paths].slice(0, MAX_IMAGES);
          this.setData({ images, canAddImage: images.length < MAX_IMAGES });
        },
        fail: (error) => {
          if (error.errMsg && error.errMsg.includes('cancel')) return;
          wx.showToast({ title: '无法选择图片，请检查相册权限', icon: 'none' });
        }
      });
    },
    handleRemoveImage(event: WechatMiniprogram.TouchEvent) {
      const index = Number(event.currentTarget.dataset.index);
      if (!Number.isInteger(index) || index < 0 || index >= this.data.images.length) return;
      const images = this.data.images.filter((_, i) => i !== index);
      this.setData({ images, canAddImage: images.length < MAX_IMAGES });
    },
    handleSubmit() {
      if (this.data.submitting) return;
      const description = this.data.description.trim();
      if (!description) {
        wx.showToast({ title: '请填写补充说明', icon: 'none' });
        return;
      }
      this.triggerEvent('submit', {
        type: this.data.activeType,
        description,
        imagePaths: [...this.data.images]
      });
    }
  }
});
