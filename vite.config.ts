import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5178,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4318',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/@heroui/') ||
            id.includes('/node_modules/react-aria') ||
            id.includes('/node_modules/@react-aria/') ||
            id.includes('/node_modules/@react-stately/') ||
            id.includes('/node_modules/@internationalized/') ||
            id.includes('/node_modules/tailwind-variants/')
          ) {
            return 'heroui-vendor';
          }
          if (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
