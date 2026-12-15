import { defineConfig, type Plugin } from 'vite';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';

/**
 * 部署第 ① 步：生产打包配置（独立文件，不影响 vite.config.ts 的本地行为）。
 * - 只打包大乱斗页面：site.html（入口 gameApp.ts）→ 输出改名为 index.html；不打包角色查看器 / 地图查看器。
 * - __DEBUG_HOOKS__ = false（不挂 window.__game 等调试入口）；__SITE__ = true；__SITE_RIFT__ 由 ARAM3D_RIFT=1 打开，未设为 false（现有生产包仍固定 map12、隐藏峡谷入口，见 src/app/site.ts）。
 * - publicDir = false：Riot 素材不经 vite，由 tools/deploy/build_site.sh 只拷瘦身后的那部分。
 * - 输出 /workspace/aram3d_site/（不进 git；不要用 dist/build/out 这类会被机器重置清掉的名字）。
 * 用法：bash tools/deploy/build_site.sh（一键重建，含素材瘦身和检查）。
 */
const OUT = process.env.ARAM3D_SITE_OUT ?? '/workspace/aram3d_site';
const renameEntry: Plugin = {
  name: 'site-html-as-index',
  enforce: 'post',
  generateBundle(_o, bundle) { const a = bundle['site.html']; if (a) { a.fileName = 'index.html'; delete bundle['site.html']; bundle['index.html'] = a; } },
};
/**
 * round3 P1：仅 vite preview 用（不进打包产物）。Effekseer 运行时 / 特效包（/vfx/efk/…）正式由 tools/deploy/build_site.sh → copy_efk.sh 拷进输出目录；
 * 手工 vite build 出来的目录（如只开 __DEBUG_HOOKS__ 的预览包）没有它时，preview 从 .gap_assets/public/vfx 兜底，输出目录里有就用输出目录的。
 * 只服务 /vfx/ 下真实存在的文件，缺了就 404（不回退成 index.html，避免把 404 伪装成 200）。
 */
const MIME: Record<string, string> = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.txt': 'text/plain' };
const vfxPreviewFallback: Plugin = {
  name: 'vfx-efk-preview-fallback',
  configurePreviewServer(server) {
    const root = server.config.root; const out = resolve(root, server.config.build.outDir); const gap = resolve(root, '.gap_assets/public');
    server.middlewares.use((req, res, next) => {
      if (!req.url || !req.url.startsWith('/vfx/')) return next();
      const rel = decodeURIComponent(req.url.slice(1).split('?')[0]); if (!rel || rel.includes('..')) return next();
      const inOut = resolve(out, rel); if (inOut.startsWith(out + '/') && existsSync(inOut) && statSync(inOut).isFile()) return next(); // 输出目录里有：交给 preview 自己的静态服务
      const f = resolve(gap, rel); if (!f.startsWith(gap + '/vfx/') || !existsSync(f) || !statSync(f).isFile()) { res.statusCode = 404; res.end('not found'); return; }
      res.setHeader('Content-Type', MIME[extname(f).toLowerCase()] ?? 'application/octet-stream'); createReadStream(f).pipe(res);
    });
  },
};
export default defineConfig({
  publicDir: false,
  cacheDir: '.vite_site_cache',
  define: { __DEBUG_HOOKS__: false, __SITE__: true, __SITE_RIFT__: process.env.ARAM3D_RIFT === '1' },
  build: { outDir: OUT, emptyOutDir: true, assetsDir: 'assets', chunkSizeWarningLimit: 4096, rollupOptions: { input: { index: 'site.html' } } },
  preview: { host: '127.0.0.1', port: 4242, strictPort: true },
  plugins: [renameEntry, vfxPreviewFallback],
});
