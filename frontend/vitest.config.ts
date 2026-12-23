import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/test/**/*.test.{ts,tsx}'],
      css: false,
      // `npm run test:coverage` fails below 100%. Open coverage/index.html to see what is missed.
      coverage: {
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/test/**', 'src/routeTree.gen.ts', 'src/**/*.d.ts'],
        reporter: ['text', 'html', 'json'],
        thresholds: { 100: true }
      }
    }
  })
)
