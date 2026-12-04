import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, devices } from 'playwright';

const app='http://127.0.0.1:8787';
const landing='http://127.0.0.1:8917';
const password=(await readFile('.dev.vars','utf8')).match(/^ADMIN_PASSWORD=(.+)$/m)[1];
const call=async (path,options={})=>fetch(app+'/api/'+path,options);
const login=await call('login',{method:'POST',headers:{Origin:app,'Content-Type':'application/json'},body:JSON.stringify({password})});
assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie').split(';')[0];
const headers={Origin:app,Cookie:cookie,'Content-Type':'application/json'};
assert.equal((await call('sessions')).status,401);
assert.equal((await call('sites',{method:'POST',headers,body:JSON.stringify({origin:landing,name:'Landing kiểm thử',keys:'adset'})})).status,200);
const sites=await (await call('sites',{headers})).json();
const {token}=sites.find(site=>site.origin===landing);
const invalid=await fetch(app+'/ingest',{method:'POST',headers:{Origin:'https://unapproved.test'},body:'{}'});
assert.equal(invalid.status,403);
const server=createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:18px system-ui}h1{color:purple}</style><h1>Trang thử nghiệm</h1>
    <form><input aria-label="Số liên hệ" type="tel" required><button>Gửi</button></form>
    <button id="popup">Mở popup</button><div id="spacer" style="height:1800px"></div>
    <script>document.querySelector('form').onsubmit=e=>{
      e.preventDefault();
      if(location.pathname==='/ok') window.ministory.formSuccess();
      else window.ministory.formFailure();
    };document.querySelector('#popup').onclick=()=>document.body.insertAdjacentHTML('beforeend','<p id="result">Thông tin riêng: 0912345678</p>');</script>
    <script async src="${app}/tracker.js" data-key="${token}" data-campaign-keys="adset"></script>`);
});
await new Promise(resolve=>server.listen(8917,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox']});
const errors=[];
const monitor=page=>page.on('pageerror',error=>errors.push(error.message));
try{
  for(const [path,opts] of [['ok',{viewport:{width:1280,height:800}}],['fail',devices['iPhone 13']]]){
    const context=await browser.newContext(opts);
    const p=await context.newPage();monitor(p);
    await p.goto(landing+'/'+path+'?adset=QC-'+path+'&phone=0912345678');
    await p.waitForFunction(()=>!!window.ministory);
    await p.getByRole('textbox',{name:'Số liên hệ'}).fill('0912345678');
    await p.getByRole('button',{name:'Gửi',exact:true}).click();
    await p.getByRole('button',{name:'Mở popup'}).click();
    await p.evaluate(()=>window.scrollTo(0,500));
    const finished=p.waitForResponse(async response=>{
      if(!response.url().endsWith('/ingest') || !response.ok()) return false;
      return response.request().postDataJSON()?.end===true;
    });
    await p.evaluate(()=>window.ministory.stop());
    await finished;
    await context.close();
  }
  const data=await (await call('sessions?origin='+encodeURIComponent(landing),{headers})).json();
  const success=data.list.find(s=>s.campaign==='QC-ok');
  const failed=data.list.find(s=>s.campaign==='QC-fail');
  assert.ok(success && failed);
  assert.deepEqual([success.filled,success.submitted,success.success,success.failed,success.device,success.online],[1,1,1,0,'PC',0]);
  assert.deepEqual([failed.filled,failed.submitted,failed.success,failed.failed,failed.device],[1,1,0,1,'Mobile']);
  assert.equal(success.url,landing+'/ok');
  const manifest=await (await call('replay/'+success.id,{headers})).json();
  for(const chunk of manifest){
    const response=await call('replay/'+success.id+'/'+chunk.seq,{headers});
    const text=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();
    assert.ok(!text.includes('0912345678'));
  }
  const p=await browser.newPage({viewport:{width:1340,height:820}});monitor(p);
  await p.goto(app);
  await p.getByLabel('Mật khẩu quản trị').fill(password);
  await p.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await p.getByRole('button',{name:/Gửi thành công/}).click();
  await p.getByRole('button',{name:'Phát lại',exact:true}).first().click();
  await p.getByRole('button',{name:'Phát',exact:true}).waitFor();
  await p.getByRole('button',{name:/· Gửi thành công/}).click();
  await p.frameLocator('.stage iframe').locator('h1').waitFor();
  await p.locator('#speed').selectOption('4');
  await p.locator('#play').click();
  await p.getByRole('button',{name:'Đổi giao diện'}).click();
  assert.equal(await p.locator('html').getAttribute('data-theme'),'dark');
  await p.setViewportSize({width:390,height:780});
  await p.getByRole('button',{name:'Về danh sách'}).click();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.getByRole('button',{name:'Xóa bộ lọc'}).click();
  await p.getByLabel('Chọn tất cả phiên').check();
  await p.getByRole('button',{name:'Xóa phiên đã chọn'}).click();
  await p.getByRole('button',{name:'Xác nhận xóa'}).click();
  await p.getByText('Không tìm thấy phiên phù hợp.').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Đạt: Chromium PC và mobile, form thành công/thất bại, bản ghi đã che dữ liệu, lọc, replay/tua, tối và xóa phiên.');
}finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
