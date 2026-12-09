import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

export interface VitePromoPluginOptions {
  rootDir: string;
  logoPath: string;
  getShatterBgPath: () => string | null;
}

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

function sendBinaryFile(res: ServerResponse, filePath: string): void {
  void (async () => {
    try {
      const data = await readFile(filePath);
      const ext = extname(filePath).toLowerCase();
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      res.end(data);
    } catch {
      res.statusCode = 404;
      res.end('Promo asset not found');
    }
  })();
}

export function createVitePromoPlugin(options: VitePromoPluginOptions): Plugin {
  const browserDir = resolve(options.rootDir, 'scripts/promo_video/browser');
  const clientSrcDir = resolve(options.rootDir, 'packages/client/src');
  const clientNodeModules = resolve(options.rootDir, 'packages/client/node_modules');
  const sharedNodeModules = resolve(options.rootDir, 'packages/shared/node_modules');
  const htmlPath = resolve(browserDir, 'promo.html');

  return {
    name: 'zoonexus-promo-video',
    config() {
      return {
        resolve: {
          alias: {
            '@client': clientSrcDir,
            '@zoonexus/shared': resolve(options.rootDir, 'packages/shared/src/index.ts'),
            '@zoonexus/content': resolve(options.rootDir, 'packages/content/src/index.ts'),
            '@babylonjs/core': resolve(clientNodeModules, '@babylonjs/core'),
            '@babylonjs/loaders': resolve(clientNodeModules, '@babylonjs/loaders'),
            react: resolve(clientNodeModules, 'react'),
            'react-dom': resolve(clientNodeModules, 'react-dom'),
            miniplex: resolve(sharedNodeModules, 'miniplex'),
          },
        },
        server: {
          fs: {
            allow: [options.rootDir],
          },
        },
      };
    },
    configureServer(server) {
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const rawUrl = req.url ?? '';
        const urlPath = rawUrl.split('?')[0] ?? '';

        if (urlPath === '/promo.html') {
          void (async () => {
            try {
              const promoMainPosix = resolve(browserDir, 'promo_main.tsx').replace(/\\/g, '/');
              const rawHtml = readFileSync(htmlPath, 'utf8').replace('__PROMO_MAIN_PATH__', promoMainPosix);
              const transformed = await server.transformIndexHtml('/promo.html', rawHtml);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.end(transformed);
            } catch (err) {
              res.statusCode = 500;
              res.end(err instanceof Error ? err.message : String(err));
            }
          })();
          return;
        }

        if (urlPath === '/promo-assets/zoonexus.gif') {
          sendBinaryFile(res, options.logoPath);
          return;
        }

        if (urlPath === '/promo-assets/scene5_last.png') {
          const bgPath = options.getShatterBgPath();
          if (!bgPath) {
            res.statusCode = 404;
            res.end('No captured Scene 5 frame available');
            return;
          }
          sendBinaryFile(res, bgPath);
          return;
        }

        next();
      });
    },
  };
}
