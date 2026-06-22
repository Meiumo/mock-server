import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // forward /api, /admin, /metrics, /health, /ready to the Go server
      // so you don't need VITE_API_URL in dev and avoid CORS entirely
      '/api':     { target: 'http://localhost:8080', changeOrigin: true },
      '/admin':   { target: 'http://localhost:8080', changeOrigin: true },
      '/metrics': { target: 'http://localhost:8080', changeOrigin: true },
      '/health':  { target: 'http://localhost:8080', changeOrigin: true },
      '/ready':   { target: 'http://localhost:8080', changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: (id: string) => {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) return 'vendor-react'
          if (id.includes('node_modules/antd') || id.includes('node_modules/@ant-design')) return 'vendor-antd'
        },
      },
    },
  },
})
