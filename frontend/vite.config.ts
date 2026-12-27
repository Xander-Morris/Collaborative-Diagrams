import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { tanstackRouter, tanstackRouterGenerator } from '@tanstack/router-plugin/vite'

export default defineConfig({
  plugins: [
    // Tests need the route tree, but not the splitting and hot reload code that the full plugin adds to every route.
    // It would never run there, and would count against coverage.
    process.env.VITEST
      ? tanstackRouterGenerator({ target: 'react' })
      : tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react()
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url))
    }
  },
  server: {
    // Same-origin API, as in production where the frontend host rewrites /api.
    proxy: {
      // Keeping this address, not the backend's, is what brings people back here after logging in.
      '/api': { target: process.env.API_URL ?? 'http://localhost:8080', changeOrigin: false },
      // For people's AIs.
      '/mcp': { target: process.env.API_URL ?? 'http://localhost:8080', changeOrigin: false },
      '/ws': { target: process.env.API_URL ?? 'http://localhost:8080', ws: true }
    }
  }
})
