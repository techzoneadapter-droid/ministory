import { clean, cleanupSlot, END, EVENTS, isOnline, metadata, ONLINE, RETENTION } from './core.js';
import { sanitize } from './privacy.js';
const encoder = new TextEncoder();
const json = (data,status=200,headers={}) => Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const rows = async (db,sql,args=[]) => (await db.prepare(sql).bind(...args).all()).results;
const same = (a,b) => {
  let result = a.length ^ b.length;
  for (let i=0;i<Math.max(a.length,b.length);i++) result |= (a.charCodeAt(i)||0) ^ (b.charCodeAt(i)||0);
  return result === 0;
};
async function sign(secret,value) {
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(value))), byte=>byte.toString(16).padStart(2,'0')).join('');
}
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const cors = origin => ({'Access-Control-Allow-Origin':origin,'Vary':'Origin'});
const labels = { filled:'filled=1', untouched:'filled=0', abandoned:'filled=1 AND submitted=0', submitted:'submitted=1', success:'success=1', failed:'failed=1' };
function client(ua) {
  return [
    /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? 'Tablet' : /Mobile|iPhone|Android/i.test(ua) ? 'Mobile' : 'PC',
    /FBAN|FBAV/i.test(ua) ? 'Facebook' : /Instagram/i.test(ua) ? 'Instagram' : /Edg/i.test(ua) ? 'Edge' : /Firefox|FxiOS/i.test(ua) ? 'Firefox' : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : 'Khác'
  ];
}
async function readBody(req,limit) {
  const reader=req.body?.getReader();
  if (!reader) throw new Error('Thiếu dữ liệu');
  const decoder = new TextDecoder();
  let size=0, value='';
  while (true) {
    const read=await reader.read();
    if (read.done) return JSON.parse(value+decoder.decode());
    size+=read.value.byteLength;
    if (size>limit) { await reader.cancel(); throw new Error('Dữ liệu vượt giới hạn'); }
    value+=decoder.decode(read.value,{stream:true});
  }
}
async function ingest(req,env,now) {
  const origin=req.headers.get('Origin') || '';
  const site=await env.DB.prepare('SELECT * FROM sites WHERE origin=?').bind(origin).first();
  if (!site) return json({error:'Website chưa được cấp quyền'},403);
  const headers=cors(origin);
  if (req.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'content-type'}});
  if (req.method!=='POST') return json({error:'Phương thức không hợp lệ'},405,headers);
  if (!(await env.INGEST_LIMIT.limit({key:req.headers.get('CF-Connecting-IP') || origin})).success) return json({error:'Thử lại sau'},429,headers);
  let b, meta;
  try {
    b=await readBody(req,1_500_000);
    if (!same(String(b.token || ''),site.token)) return json({error:'Mã website không hợp lệ'},403,headers);
    if (!uuid.test(b.id) || !Number.isInteger(b.seq) || b.seq<0 || b.seq>2500 ||
        !Array.isArray(b.events) || b.events.length>1000) throw new Error();
    meta=metadata(b.url,origin,site.keys.split(',').filter(Boolean));
  } catch { return json({error:'Gói tracking không hợp lệ'},400,headers); }
  const events=b.events.map(event=>sanitize(event,origin)).filter(event=>event && event.timestamp<=now+60000 && event.timestamp>=now-RETENTION);
  const flags=EVENTS.map(tag=>Number(events.some(e=>e.type===5 && e.data.tag===tag)));
  const size=n=>Math.max(0,Math.min(10000,Math.trunc(Number(n)||0)));
  const region=[req.cf?.region,req.cf?.city].find(v=>typeof v==='string')?.slice(0,80) || '';
  const [device,browser]=client(req.headers.get('User-Agent') || '');
  const db=env.DB;
  const statements=[
    db.prepare("UPDATE sites SET detected=? WHERE origin=? AND detected=''").bind(new URL(origin).hostname,origin),
    db.prepare(`INSERT OR IGNORE INTO sessions
      (id,origin,started,seen,url,campaign,source,device,browser,region,width,height)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ?=0`).bind(b.id,origin,now,now,meta.url,meta.campaign,meta.source || (/^[a-z0-9.-]{1,120}$/i.test(b.source || '') ? b.source : ''),device,browser,region,size(b.width),size(b.height),b.seq)
  ];
  if (events.length) {
    const encoded=encoder.encode(JSON.stringify(events));
    const body=await new Response(new Blob([encoded]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    if (body.byteLength>800_000) return json({error:'Bản ghi vượt giới hạn'},413,headers);
    statements.push(db.prepare(`INSERT OR IGNORE INTO chunks SELECT id,?,?,?,? FROM sessions
      WHERE id=? AND origin=? AND seen>? `).bind(b.seq,events[0].timestamp,body.byteLength,body,b.id,origin,now-RETENTION));
  }
  statements.push(db.prepare(`UPDATE sessions SET ended=CASE WHEN ?=1 THEN COALESCE(ended,?) ELSE ended END,
    seen=MAX(seen,?), filled=MAX(filled,?), submitted=MAX(submitted,?), success=MAX(success,?), failed=MAX(failed,?)
    WHERE id=? AND origin=? AND seen>?`).bind(Number(b.end===true),now,now,...flags,b.id,origin,now-RETENTION));
  const result=await db.batch(statements);
  return json({ok:result.at(-1).meta.changes>0},200,headers);
}
function filter(p,now) {
  const clauses=[], args=[];
  const add=(sql,value)=>{clauses.push(sql); args.push(value);};
  for (const key of ['origin','campaign','device','region']) if (p.has(key)) add('s.'+key+'=?', p.get(key));
  for (const [key,op] of [['from','>='],['to','<']]) if (p.has(key) && Number.isFinite(Number(p.get(key)))) add('s.started'+op+'?',Number(p.get(key)));
  if (p.has('min') && Number.isFinite(Number(p.get('min')))) add('COALESCE(s.ended,s.seen)-s.started>=?', Number(p.get('min'))*1000);
  if (p.get('viewed')==='yes') clauses.push('s.viewed_at IS NOT NULL');
  if (p.get('viewed')==='no') clauses.push('s.viewed_at IS NULL');
  if (p.get('online')==='yes') add('s.ended IS NULL AND s.seen>?',now-ONLINE);
  if (p.get('online')==='no') add('(s.ended IS NOT NULL OR s.seen<=?)',now-ONLINE);
  if (Object.hasOwn(labels,p.get('form'))) clauses.push(labels[p.get('form')]);
  if (p.get('q')) {
    const term='%'+p.get('q').slice(0,160)+'%';
    clauses.push('(s.url LIKE ? OR s.campaign LIKE ? OR s.region LIKE ? OR w.name LIKE ? OR w.detected LIKE ?)');
    args.push(term,term,term,term,term);
  }
  return [clauses.length ? 'WHERE '+clauses.join(' AND ') : '',args];
}
async function admin(req,env,url,now) {
  const path=url.pathname, db=env.DB;
  const hosted=env.MINISTORY_SITE_AUTH==='private';
  if (hosted && !req.headers.get('oai-authenticated-user-id')) return json({error:'Vui lòng đăng nhập ChatGPT'},401);
  if (!hosted && (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length<16 || !env.SESSION_SECRET || env.SESSION_SECRET.length<32)) return json({error:'Ứng dụng chưa cấu hình đăng nhập'},503);
  if (req.method!=='GET' && req.headers.get('Origin')!==url.origin) return json({error:'Nguồn yêu cầu không hợp lệ'},403);
  const cookieOptions='; Path=/; HttpOnly; SameSite=Strict'+(url.protocol==='https:' ? '; Secure' : '');
  if (hosted && path==='/api/logout' && req.method==='POST') return json({redirect:'/signout-with-chatgpt?return_to=%2F'});
  if (!hosted && path==='/api/login' && req.method==='POST') {
    if (!(await env.LOGIN_LIMIT.limit({key:req.headers.get('CF-Connecting-IP') || 'local'})).success) return json({error:'Quá nhiều lần đăng nhập. Thử lại sau một phút.'},429);
    const {password}=await readBody(req,4096);
    if (!same(String(password || ''),env.ADMIN_PASSWORD)) return json({error:'Mật khẩu không đúng'},401);
    const value=(now+12*3600000)+'.'+crypto.randomUUID();
    return json({ok:true},200,{'Set-Cookie':'ministory='+value+'.'+await sign(env.SESSION_SECRET,value)+cookieOptions+'; Max-Age=43200'});
  }
  const token=(req.headers.get('Cookie') || '').match(/(?:^|;\s*)ministory=([^;]+)/)?.[1] || '';
  const [expires,nonce,sig]=token.split('.');
  if (!hosted && !(Number(expires)>now && uuid.test(nonce) && sig && same(sig,await sign(env.SESSION_SECRET,expires+'.'+nonce)))) return json({error:'Vui lòng đăng nhập'},401);
  if (path==='/api/logout' && req.method==='POST') return json({ok:true},200,{'Set-Cookie':'ministory='+cookieOptions+'; Max-Age=0'});
  if (path==='/api/sites') {
    if (req.method==='GET') return json(await rows(db,'SELECT * FROM sites ORDER BY origin'));
    if (req.method==='POST') {
      const b=await readBody(req,8192);
      let origin;
      try {
        const parsed=new URL(b.origin);
        if (parsed.origin!==b.origin || (parsed.protocol!=='https:' && !['localhost','127.0.0.1'].includes(parsed.hostname))) throw Error();
        origin=parsed.origin;
      } catch { return json({error:'Nhập địa chỉ gốc, ví dụ https://tenmien.vn'},400); }
      const keys=String(b.keys || '').split(',').map(k=>k.trim()).filter(k=>k==='@path' || /^[a-z0-9_-]{1,40}$/i.test(k)).slice(0,12).join(',');
      await db.prepare(`INSERT INTO sites (origin,name,keys,token) VALUES (?,?,?,?)
        ON CONFLICT(origin) DO UPDATE SET name=excluded.name,keys=excluded.keys`).bind(origin,String(b.name || '').trim().slice(0,100),keys,crypto.randomUUID()).run();
      return json({ok:true});
    }
  }
  if (path==='/api/dashboard' && req.method==='GET') {
    const [,threshold]=isOnline(now);
    const totals=await db.prepare(`SELECT count(*) total, COALESCE(sum(ended IS NULL AND seen>?),0) online,
      COALESCE(sum(filled),0) filled,COALESCE(sum(submitted),0) submitted,COALESCE(sum(success),0) success FROM sessions`).bind(threshold).first();
    const groups=await Promise.all(['device','region','origin','campaign'].map(key=>rows(db,`SELECT s.${key} value, count(*) total,
      ${key==='origin' ? "COALESCE(NULLIF(w.name,''),NULLIF(w.detected,''),s.origin)" : 's.'+key} label
      FROM sessions s JOIN sites w ON w.origin=s.origin GROUP BY s.${key} ORDER BY total DESC LIMIT 30`)));
    return json({totals,groups});
  }
  if (path==='/api/storage' && req.method==='GET') {
    const last=await db.prepare("SELECT last FROM jobs WHERE name='cleanup'").first();
    const usage=await db.prepare('SELECT COALESCE(sum(bytes),0) bytes,count(*) chunks FROM chunks').first();
    return json({...usage,last:last?.last||null,next:last && last.last>=cleanupSlot(now) ? cleanupSlot(now)+RETENTION : Math.ceil(now/3600000)*3600000});
  }
  if (path==='/api/sessions') {
    if (req.method==='GET') {
      const [where,args]=filter(url.searchParams,now);
      const page=Math.max(1,Math.min(100000,parseInt(url.searchParams.get('page'),10)||1));
      const sort=url.searchParams.get('sort');
      const order=sort==='old' ? 's.started ASC' : sort==='long' ? 'COALESCE(s.ended,s.seen)-s.started DESC' : 's.started DESC';
      const from='FROM sessions s JOIN sites w ON s.origin=w.origin '+where;
      const [list,total]=await Promise.all([
        rows(db,`SELECT s.*,COALESCE(NULLIF(w.name,''),NULLIF(w.detected,''),s.origin) site,
          (s.ended IS NULL AND s.seen>?) online ${from} ORDER BY ${order},s.id LIMIT 25 OFFSET ?`,[now-ONLINE,...args,(page-1)*25]),
        db.prepare('SELECT count(*) total '+from).bind(...args).first()
      ]);
      return json({list,total:total.total,page});
    }
    if (req.method==='POST') {
      const {id}=await readBody(req,4096);
      if (typeof id!=='string' || !uuid.test(id)) return json({error:'Mã phiên không hợp lệ'},400);
      const updated=await db.prepare('UPDATE sessions SET viewed_at=COALESCE(viewed_at,?) WHERE id=?').bind(now,id).run();
      return updated.meta.changes ? json({ok:true}) : json({error:'Không tìm thấy phiên'},404);
    }
    if (req.method==='DELETE') {
      const {ids}=await readBody(req,10000);
      if (!Array.isArray(ids) || !ids.length || ids.length>50 || ids.some(id=>!uuid.test(id))) return json({error:'Danh sách phiên không hợp lệ'},400);
      await db.prepare('DELETE FROM sessions WHERE id IN ('+ids.map(()=>'?').join(',')+')').bind(...ids).run();
      return json({ok:true});
    }
  }
  const replay=path.match(/^\/api\/replay\/([^/]+)(?:\/(\d+))?$/);
  if (req.method==='GET' && replay && uuid.test(replay[1])) {
    if (!replay[2]) return json(await rows(db,'SELECT seq,first,bytes FROM chunks WHERE sid=? ORDER BY seq',[replay[1]]));
    const chunk=await db.prepare('SELECT body FROM chunks WHERE sid=? AND seq=?').bind(replay[1],Number(replay[2])).first();
    if (chunk) return new Response(new Uint8Array(chunk.body).buffer,{headers:{'Content-Type':'application/gzip','Cache-Control':'no-store'}});
  }
  return json({error:'Không tìm thấy'},404);
}
export default {
  async fetch(req,env) {
    const url=new URL(req.url);
    try {
      if (url.pathname==='/ingest') return await ingest(req,env,Date.now());
      if (url.pathname.startsWith('/api/')) return await admin(req,env,url,Date.now());
      const res=await env.ASSETS.fetch(req);
      const response=new Response(res.body,res);
      response.headers.set('X-Content-Type-Options','nosniff');
      if (url.pathname!=='/tracker.js') {
        response.headers.set('X-Frame-Options','DENY');
        response.headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-src 'self' about:; img-src 'self' data: https:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'");
      }
      return response;
    } catch (error) {
      console.error('ministory request failed',error.name);
      return json({error:error instanceof SyntaxError ? 'Dữ liệu không hợp lệ' : 'Có lỗi khi xử lý yêu cầu'},error instanceof SyntaxError ? 400 : 500);
    }
  },
  async scheduled(controller,env) { await clean(env.DB,controller.scheduledTime); }
};
