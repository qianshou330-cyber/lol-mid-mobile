import { defineConfig } from 'vite';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';

const MIME: Record<string, string> = { '.wasm': 'application/wasm', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json' };

// 只在本机跑：127.0.0.1（默认 4230，效果图 worktree 用 --port 4235）。
// Riot 资产（assets_riot/public）只由本地 dev server 提供，不打包、不部署。
// /local/billboard/ 提供广告牌 logo 等非 Riot 本地贴图（路径见 config/billboard.json）。
export default defineConfig({
  publicDir: 'assets_riot/public',
  server: { host: '127.0.0.1', port: 4230, strictPort: true, open: false },
  preview: { host: '127.0.0.1', port: 4230, strictPort: true },
  build: { rollupOptions: { input: { index: 'index.html', map: 'map.html', game: 'game.html' } } },
  define: { __DEBUG_HOOKS__: true },
  plugins: [{
    // .gap_assets/public 后备（与 tools/deploy/asset_manifest.py 同优先级：assets_riot/public 优先，缺失时从 .gap_assets/public 提供，不进 git）
    name: 'local-gap-riot-fallback',
    configureServer(server) {
      const pub = resolve(server.config.root, 'assets_riot/public');
      const gap = resolve(server.config.root, '.gap_assets/public');
      server.middlewares.use((req, res, next) => {
        if (!req.url || (!req.url.startsWith('/riot/') && !req.url.startsWith('/riot_m512/'))) return next();
        const rel = decodeURIComponent(req.url.slice(1).split('?')[0]);
        if (!rel || rel.includes('..')) return next();
        const primary = resolve(pub, rel);
        if (primary.startsWith(pub + '/') && existsSync(primary) && statSync(primary).isFile()) return next();
        const fallback = resolve(gap, rel);
        if (!fallback.startsWith(gap + '/') || !existsSync(fallback) || !statSync(fallback).isFile()) return next();
        res.setHeader('Content-Type', MIME[extname(fallback).toLowerCase()] ?? 'application/octet-stream');
        createReadStream(fallback).pipe(res);
      });
    },
  }, {
    // gap vfx_aim：/vfx/… = 外部 MIT 特效运行时 / 特效包（Effekseer for WebGL 等，.gap_assets/public/vfx，git 忽略、不打包；来源见 gaps/vfx_aim/ASSETS_MANIFEST.md）。只峡谷运行时动态加载，缺文件 = 不出这些特效
    name: 'local-vfx-assets',
    configureServer(server) {
      const dir = resolve(server.config.root, '.gap_assets/public/vfx');
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/vfx/')) return next();
        const rel = decodeURIComponent(req.url.slice('/vfx/'.length).split('?')[0]);
        const file = resolve(dir, rel);
        if (!rel || rel.includes('..') || !file.startsWith(dir + '/') || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }, {
    // T-32 P2：/ref/… = 从参考截图裁的素材（assets_ref/public/ref，gitignore，不进 git；tools/ui/crop_ref_assets.py 生成）。缺图 404，前端自动回退占位图
    name: 'local-ref-assets',
    configureServer(server) {
      const dir = resolve(server.config.root, 'assets_ref/public/ref');
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/ref/')) return next();
        const rel = decodeURIComponent(req.url.slice('/ref/'.length).split('?')[0]);
        const file = resolve(dir, rel);
        if (!rel || rel.includes('..') || !file.startsWith(dir + '/') || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }, {
    name: 'local-billboard-assets',
    configureServer(server) {
      const dir = resolve(server.config.root, 'assets_local/billboard');
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/local/billboard/')) return next();
        const name = decodeURIComponent(req.url.slice('/local/billboard/'.length).split('?')[0]);
        if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) { res.statusCode = 403; res.end(); return; }
        const file = resolve(dir, name);
        if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }],
});
