import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    open: false,
    host: true
  },
  build: {
    target: 'es2022',
    cssCodeSplit: true,
    rollupOptions: {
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

