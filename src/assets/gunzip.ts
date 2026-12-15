/**
 * 部署第 ① 步：生产包（tools/deploy/slim_assets.py）把二进制素材（mesh.bin / *.aclip / *.ctex / navgrid.bin / vfx *.pmesh）预先 gzip，文件名不变；
 * 静态托管不会给 application/octet-stream 加压缩，所以在浏览器里按 gzip 魔数（1f 8b 08）识别后用 DecompressionStream 解压。
 * 原始格式的魔数都不是 1f 8b 08（打包脚本逐个核对过），dev 下读原文件时这里原样返回。
 */
export async function maybeGunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(3, buf.byteLength));
  if (b.length < 3 || b[0] !== 0x1f || b[1] !== 0x8b || b[2] !== 0x08) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
