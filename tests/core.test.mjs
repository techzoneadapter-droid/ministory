import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { clean, cleanupSlot, metadata, RETENTION, ONLINE } from '../src/core.js';
import { sanitize } from '../src/privacy.js';

test('campaign priorities and URL privacy',()=>{
  const origin='https://example.test';
  assert.deepEqual(metadata(origin+'/mua/0987654321?phone=123&email=test%40example.com&camp=Thu&custom=He&utm_source=fb#private',origin,['custom']),{
    campaign:'Thu',source:'fb',url:origin+'/mua/…'
  });
  assert.equal(metadata(origin+'/?custom=Tết-2026',origin,['custom']).campaign,'Tết-2026');
  assert.throws(()=>metadata('https://other.test/',origin,[]));
});

test('replay removes form values, arbitrary attributes, personal text and remote image URLs',()=>{
  const event=sanitize({type:2,timestamp:100,data:{node:{type:0,id:1,childNodes:[
    {type:2,id:2,tagName:'input',attributes:{value:'0981234567',oninput:'private',type:'text'}},
    {type:2,id:3,tagName:'img',attributes:{src:'https://private.test/',width:'60'}},
    {type:3,id:4,textContent:'Nguyễn Văn A'}
  ]}}});
  assert.deepEqual(event.data.node.childNodes.map(n=>n.attributes||n.textContent),[{type:'text'},{width:'60'},'•••••• ••• •']);
  assert.equal(sanitize({type:3,timestamp:101,data:{source:5,text:'private'}}),null);
  assert.deepEqual(sanitize({type:5,timestamp:102,data:{tag:'success',payload:{password:'private'}}}).data,{tag:'success',payload:{}});
});

test('calendar rollover, 48-hour boundary, inferred end, and cleanup cadence on SQLite',async ()=>{
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001.sql',import.meta.url),'utf8'));
  const wrap={
    prepare(sql){return {bind(...args){return ()=>sqlite.prepare(sql).run(...args);}};},
    async batch(statements){
      sqlite.exec('BEGIN');
      try{ statements.forEach(run=>run()); sqlite.exec('COMMIT'); }
      catch(error){sqlite.exec('ROLLBACK');throw error;}
    }
  };
  const origin='https://a.test';
  sqlite.prepare('INSERT INTO sites (origin,token) VALUES (?,?)').run(origin,'site');
  const now=Date.parse('2026-12-03T17:00:00Z')+60000;
  const add=(id,seen,ended)=>sqlite.prepare(`INSERT INTO sessions
    (id,origin,started,seen,ended,url,campaign,source,device,browser,region,width,height) VALUES
    (?,?,?,?,?,?,'','','PC','Chrome','',100,100)`).run(id,origin,seen-1000,seen,ended,origin);
  add('exact',now-RETENTION,now-RETENTION);
  add('almost',now-RETENTION+1,now-RETENTION+1);
  add('overnight',now-120000,now-120000);
  add('online',now-10000,null);
  add('expired-by-heartbeat',now-RETENTION-ONLINE,null);
  add('not-yet-expired-by-heartbeat',now-RETENTION-ONLINE+1,null);
  sqlite.prepare("INSERT INTO chunks VALUES ('exact',0,0,1,?)").run(new Uint8Array([1]));
  await clean(wrap,now);
  const keys=()=>sqlite.prepare('SELECT id FROM sessions ORDER BY id').all().map(x=>x.id);
  assert.deepEqual(keys(),['almost','not-yet-expired-by-heartbeat','online','overnight']);
  assert.equal(sqlite.prepare('SELECT count(*) total FROM chunks').get().total,0);
  assert.equal(cleanupSlot(now+3600000),cleanupSlot(now));
  await clean(wrap,now+3600000);
  assert.ok(keys().includes('almost'));
  await clean(wrap,cleanupSlot(now)+RETENTION);
  assert.ok(!keys().includes('almost'));
});
