import { createHash, timingSafeEqual } from 'node:crypto';
import { createClient } from '@libsql/client';
import { geolocation, ipAddress } from '@vercel/functions';
import app from './worker.js';
import { clean } from './core.js';
import { database } from './libsql-db.js';

let db;
function rateLimit(db, namespace, limit, salt) {
  return {
    async limit({key}) {
      const minute = Math.floor(Date.now() / 60000);
      const id = createHash('sha256').update(JSON.stringify([salt,namespace,minute,key])).digest('hex');
      const row = await db.prepare(
        'INSERT INTO rate_windows VALUES (?,?,1) ON CONFLICT(id) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits'
      ).bind(id,minute,limit).first();
      return {success:Boolean(row)};
    }
  };
}

export async function handle(request, environment=process.env, overrideDb) {
  const url = new URL(request.url);
  const {TURSO_DATABASE_URL,TURSO_AUTH_TOKEN,ADMIN_PASSWORD,SESSION_SECRET,CRON_SECRET} = environment;
  if (!overrideDb && (!TURSO_DATABASE_URL || !TURSO_AUTH_TOKEN)) {
    return Response.json({error:'Chưa cấu hình cơ sở dữ liệu ministory'},{status:503});
  }
  const data = overrideDb ?? (db ??= database(createClient({url:TURSO_DATABASE_URL,authToken:TURSO_AUTH_TOKEN})));
  if (url.pathname === '/api/cron') {
    const received = Buffer.from(request.headers.get('authorization') || '');
    const required = Buffer.from('Bearer '+CRON_SECRET);
    if (request.method !== 'GET' || !CRON_SECRET || received.length!==required.length || !timingSafeEqual(received,required)) {
      return new Response(null,{status:401});
    }
    const now=Date.now();
    await clean(data, now);
    await data.prepare('DELETE FROM rate_windows WHERE minute<?').bind(Math.floor(now/60000)-2).run();
    return new Response(null,{status:204});
  }
  if (!SESSION_SECRET || SESSION_SECRET.length<32 || !ADMIN_PASSWORD || ADMIN_PASSWORD.length<16) {
    return Response.json({error:'Chưa cấu hình đăng nhập ministory'},{status:503});
  }
  if (url.pathname === '/api/ingest') url.pathname='/ingest';
  if (url.pathname === '/api/replay' && request.method === 'GET') {
    const id = url.searchParams.get('replayId');
    const part = url.searchParams.get('replayPart');
    if (id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) && (part === null || /^\d{1,8}$/.test(part))) {
      url.pathname = '/api/replay/' + id + (part === null ? '' : '/' + part);
    }
  }
  const forwarded = new Request(url, request);
  forwarded.headers.delete('CF-Connecting-IP');
  const ip=ipAddress(request);
  if(ip) forwarded.headers.set('CF-Connecting-IP',ip);
  const geo=geolocation(request);
  forwarded.cf={region:geo.region,city:geo.city};
  return app.fetch(forwarded,{
    DB:data,ADMIN_PASSWORD,SESSION_SECRET,
    LOGIN_LIMIT:rateLimit(data,'login',5,SESSION_SECRET),
    INGEST_LIMIT:rateLimit(data,'ingest',90,SESSION_SECRET),
  });
}
