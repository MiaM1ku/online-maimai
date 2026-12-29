import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const umamiSrc = (env.VITE_UMAMI_SRC || '').trim();
  const umamiId = (env.VITE_UMAMI_WEBSITE_ID || '').trim();

  return {
    base: './',
    plugins: [
      {
        name: 'inject-umami-analytics',
        transformIndexHtml(html) {
          if (!umamiSrc || !umamiId) return html;
          return {
            html,
            tags: [
              {
                tag: 'script',
                attrs: {
                  defer: true,
                  src: umamiSrc,
                  'data-website-id': umamiId,
                },
                injectTo: 'head',
              },
            ],
          };
        },
      },
    ],
    server: {
      host: '0.0.0.0',
      port: 5173,
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
    },
    preview: {
      host: '0.0.0.0',
      port: 4173,
    },
    build: {
      target: 'es2022',
      assetsInlineLimit: 0,
    },
    optimizeDeps: {
      exclude: ['./src/wasm/maimai_engine.js'],
    },
  };
});
