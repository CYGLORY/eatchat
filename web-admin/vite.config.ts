import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: false
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    // 不清空 dist（本机 WorkBuddy 的 safe-delete 会拦截批量删除旧产物，直接覆盖写）
    emptyOutDir: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          antd: ['antd', '@ant-design/icons'],
          xlsx: ['xlsx']
        }
      }
    }
  }
});
