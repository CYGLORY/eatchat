Component({
  properties: {
    status: { type: String, value: 'loading' },
    message: { type: String, value: '' },
    actionLabel: { type: String, value: '' }
  },
  methods: {
    handleAction() {
      this.triggerEvent('action');
    }
  }
});
