import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts', registerType: 'autoUpdate', injectRegister: false,
      // Pretendard subsets (~90 files) are cached on first use by sw.ts, not precached.
      injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], globIgnores: ['**/PretendardVariable.subset.*'] },
      manifest: {
        name: '할 일', short_name: '할 일', lang: 'ko', display: 'standalone', start_url: '/today', scope: '/',
        theme_color: '#FFFFFF', background_color: '#FFFFFF',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: '빠른 입력', short_name: '추가', url: '/add', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Today', url: '/today', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:8799', ws: true } } },
  preview: { port: 4173, proxy: { '/api': { target: 'http://localhost:8799', ws: true } } },
});
