import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': 'http://127.0.0.1:18084', '/docs': 'http://127.0.0.1:18084', '/openapi.yaml': 'http://127.0.0.1:18084' },
  },
});
