import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const WALLET_ROUTES = new Set([
  '/wallet', '/wallet/',
  '/dashboard',
  '/swap',
  '/send-transfer',
  '/send',
  '/bridge',
  '/history',
  '/activity',
  '/validator-switch',
  '/switch-validator',
  '/security',
  '/settings',
  '/welcome',
  '/app',
  '/connect-wallet',
  '/connect',
  '/create-account',
]);

function walletMpaRewrite() {
  const rewrite = (req, _res, next) => {
    const raw = req.url || '/';
    const [pathname, query] = raw.split('?');
    if (WALLET_ROUTES.has(pathname.toLowerCase())) {
      req.url = '/wallet.html' + (query ? '?' + query : '');
    }
    next();
  };
  return {
    name: 'wallet-mpa-rewrite',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  // Validation can avoid local dotenv files without changing Vercel environment settings.
  envDir: process.env.QS_SKIP_DOTENV === '1' ? false : undefined,
  plugins: [react(), walletMpaRewrite(), {
    name: 'wallet-development-csp',
    transformIndexHtml: {order:'post',handler(html,ctx){
      // Vite's development-only React refresh preamble is inline. Production retains the strict policy.
      return ctx.server?html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/gi,''):html;
    }},
  }],
  server: {
    port: 3000,
    open: false,
    host: true
  },
  build: {
    target: 'es2022',
    cssCodeSplit: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        wallet: resolve(__dirname, 'wallet.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('@walletconnect') || id.includes('walletconnect')) return 'walletconnect';
          if (id.includes('node_modules/framer-motion')) return 'motion';
          if (id.includes('node_modules/viem') || id.includes('node_modules/wagmi') || id.includes('@tanstack')) return 'web3';
        }
      }
    }
  }
})
