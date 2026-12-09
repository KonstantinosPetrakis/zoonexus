import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const rootDir = path.resolve(__dirname, '../..');
  const env = loadEnv(mode, rootDir, '');
  const port = Number(env.VITE_WEBSITE_PORT || 5190);
  const base = env.VITE_BASE_PATH || './';

  return {
    base,
    envDir: rootDir,
    plugins: [react()],
    build: {
      outDir: path.resolve(__dirname, 'dist'),
      emptyOutDir: true,
    },
    server: {
      port,
      strictPort: false,
      host: true,
    },
  };
});
