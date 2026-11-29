Component({
  properties: {
    options: { type: Array, value: [] },
    value: { type: String, value: '' }
  },
  methods: {
    handleChange(event: WechatMiniprogram.TouchEvent) {
      const value = event.currentTarget.dataset.value;
      if (typeof value === 'string') {
        this.triggerEvent('change', { value });
      }
    }
  }
});
