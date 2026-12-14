import { defineConfig } from 'vite'

// Only the runtime library is public. A normal build ships just the workbench.
export default defineConfig(({ mode }) => ({
  publicDir: 'assets/generated/public',
  build: { copyPublicDir: mode === 'library' },
}))
