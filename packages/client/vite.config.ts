import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const rootDir = path.resolve(__dirname, '../..');
  const env = loadEnv(mode, rootDir, '');
  const port = Number(env.VITE_PORT || env.DEV_CLIENT_PORT || 5180);

  return {
    envDir: rootDir,
    plugins: [react()],
    build: {
      outDir: path.resolve(rootDir, 'dist/web'),
      emptyOutDir: true,
    },
    server: {
      port,
      strictPort: false, // auto-increments if port is occupied
      host: true,
    },
  };
});
