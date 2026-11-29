import type { Blogger } from '../../models/blogger';

Component({
  properties: {
    blogger: { type: Object, value: null },
    updateLabel: { type: String, value: '' },
    bioLabel: { type: String, value: '' },
    followerLabel: { type: String, value: '' },
    regionsLabel: { type: String, value: '' }
  },
  data: {
    avatarBroken: false
  },
  observers: {
    blogger() {
      this.setData({ avatarBroken: false });
    }
  },
  methods: {
    handleAvatarError() {
      this.setData({ avatarBroken: true });
    },
    handleSelect() {
      const blogger = this.data.blogger as Blogger | null;
      if (blogger) {
        this.triggerEvent('select', { bloggerId: blogger.id });
      }
    }
  }
});
