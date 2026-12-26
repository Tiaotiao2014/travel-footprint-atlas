import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' —— 产物可部署到任意子路径（GitHub Pages / 对象存储 / 本地打开静态服务器）
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  build: { chunkSizeWarningLimit: 3000 },
});
