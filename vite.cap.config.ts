import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';
// 录屏用：关掉文件监听（机器上多个 vite 把 inotify 额度用完了，ENOSPC），其余同 vite.config.ts
export default mergeConfig(base as any, defineConfig({ server: { watch: null as any, host: '127.0.0.1', port: 4270, strictPort: true } }));
