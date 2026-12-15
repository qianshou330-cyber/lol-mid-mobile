import base from '../vite.config';
export default { ...base, server: { ...(base as any).server, watch: { ignored: ['**/assets_riot/**', '**/node_modules/**', '**/.gap_assets/**', '**/assets_ref/**', '**/research/**'] } } };
