import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const hosted = process.env.VITE_TARGET === 'claude';

/** Page header for the version that runs inside Claude: no install icons, plus a description. */
const hostedHtml: Plugin = {
  name: 'hosted-html',
  transformIndexHtml: (html) => html
    .replace(/\s*<link rel="(?:apple-touch-icon|icon)"[^>]*>/g, '')
    .replace(/\s*<meta name="(?:apple-|theme-color)[^>]*>/g, '')
    .replace('</title>', '</title>\n    <meta name="claude:search" content="Study planner app in Arabic and English. Upload lecture slides as PDF or PPTX and get a daily study plan up to the exam, lessons with slide references, flashcards with spaced repetition, quizzes, a mock exam, points and streaks. Navy and white phone layout with dark mode. Also known as an AI study planner or exam planner.">'),
};

const pwa = VitePWA({
  registerType: 'autoUpdate',
  includeAssets: ['apple-touch-icon.png'],
  manifest: {
    name: 'مسار Masar',
    short_name: 'مسار',
    description: 'AI study planner',
    display: 'standalone',
    start_url: '/',
    background_color: '#F5F7FB',
    theme_color: '#F5F7FB',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,woff2,png}'],
    globIgnores: ['pdfjs/**'],
    maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
    navigateFallbackDenylist: [/^\/api\//],
    runtimeCaching: [{ urlPattern: /\/pdfjs\//, handler: 'CacheFirst', options: { cacheName: 'pdfjs' } }],
  },
});

export default defineConfig({
  base: hosted ? './' : '/',
  publicDir: hosted ? false : 'public',
  plugins: [react(), hosted ? hostedHtml : pwa],
  build: {
    target: 'es2022',
    outDir: hosted ? 'dist-claude' : 'dist',
    chunkSizeWarningLimit: 1500,
    // .mjs is not served as JavaScript everywhere, so the pdf.js worker is emitted as .js.
    rollupOptions: { output: { assetFileNames: (a) => `assets/[name]-[hash]${a.names?.[0]?.endsWith('.mjs') ? '.js' : '[extname]'}` } },
  },
});
