import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

const BASE_PATH = '/yuan-1351/';

export default defineConfig({
  base: BASE_PATH,
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['fonts/*.woff2', 'audio/*.wav', 'icons/*.svg'],
      manifest: {
        name: 'ปลายหยวน (ค.ศ. 1351–1370)',
        short_name: 'ปลายหยวน',
        description: 'เกมวางแผนผลัดเทิร์นปลายราชวงศ์หยวน บริหารหมู่บ้าน เศรษฐกิจ และการเมือง',
        lang: 'th',
        start_url: BASE_PATH,
        scope: BASE_PATH,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F1E6CD',
        theme_color: '#1C1612',
        icons: [
          {
            src: `${BASE_PATH}icons/icon-192.svg`,
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
          {
            src: `${BASE_PATH}icons/icon-512.svg`,
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2,wav,json}'],
        maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
        navigateFallback: `${BASE_PATH}index.html`,
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
