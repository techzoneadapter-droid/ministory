import app from './worker.js';
import { clean, cleanupSlot } from './core.js';
import assets from './sites-assets.generated.js';

function assetResponse(request) {
  const path = new URL(request.url).pathname;
  const asset = assets[path === '/' ? '/index.html' : path];
  if (!asset) return new Response('Không tìm thấy', { status: 404 });
  return new Response(request.method === 'HEAD' ? null : asset.body, {
    headers: { 'Content-Type': asset.type, 'Cache-Control': 'no-cache' }
  });
}

function limits(db, origin, salt) {
  return {
    async limit({ key }) {
      const minute = Math.floor(Date.now() / 60000);
      const data = new TextEncoder().encode(salt + minute + ':' + origin + ':' + key);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
      const id = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
      const result = await db.prepare(
        'INSERT INTO rate_windows VALUES (?,?,1) ON CONFLICT(id) DO UPDATE SET hits=hits+1 WHERE hits<90 RETURNING hits'
      ).bind(id, minute).first();
      return { success: Boolean(result) };
    }
  };
}

let cleanup;
export default {
  fetch(request, env, ctx) {
    if (!env.DB || !env.RATE_SALT) return new Response('Thiếu cấu hình ứng dụng', {status: 503});
    const now = Date.now();
    const slot = cleanupSlot(now);
    if (cleanup !== slot) {
      cleanup = slot;
      ctx.waitUntil(clean(env.DB, now).then(() => env.DB.prepare(
        'DELETE FROM rate_windows WHERE minute<?'
      ).bind(Math.floor(now / 60000) - 2).run()).catch(() => { cleanup = undefined; }));
    }
    return app.fetch(request, {
      DB: env.DB,
      ASSETS: { fetch: assetResponse },
      MINISTORY_SITE_AUTH: 'private',
      INGEST_LIMIT: limits(env.DB, request.headers.get('Origin'), env.RATE_SALT)
    });
  }
};
