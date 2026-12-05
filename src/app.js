import { Activity, ArrowUpRight, CircleCheck, Database, Globe, LayoutDashboard, LogOut, MapPin, Megaphone, MonitorSmartphone, MoonStar, MousePointer2, Play, Plus, Radio, Send, ShieldCheck, TextCursorInput } from 'lucide';
function icon(nodes, size=20) {
  const children=nodes.map(([tag,attrs])=>`<${tag} ${Object.entries(attrs).map(([key,val])=>`${key}="${val}"`).join(' ')}></${tag}>`).join('');
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${children}</svg>`;
}
const app=document.querySelector('#app');
const toast=document.querySelector('#toast');
const number=new Intl.NumberFormat('vi-VN');
const clock=new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'medium',timeZone:'Asia/Ho_Chi_Minh'});
const format=value=>value ? clock.format(value) : 'Chưa có';
const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const screens={overview:[LayoutDashboard,'Tổng quan'],sessions:[Play,'Phiên truy cập'],sites:[Globe,'Website'],storage:[Database,'Lưu trữ']};
const states={untouched:'Chưa điền form',filled:'Có điền form',abandoned:'Đã điền, chưa gửi',submitted:'Có bấm gửi',success:'Gửi thành công',failed:'Gửi thất bại'};
let route='overview', filters=load('ministory.filters',{}), page=1, generation=0, toastTimer;
let replay=null, replayTimer, resizeObserver, abortReplay, sessions=[], pageCount=1, loggedIn=false, reading=false;
const brand='<a class="brand" href="#overview"><img src="/favicon.svg" alt="">ministory</a>';
const themeButton=`<button class="icon-button" data-theme-toggle title="Đổi giao diện" aria-label="Đổi giao diện">${icon(MoonStar,17)}</button>`;
document.documentElement.dataset.theme=load('ministory.theme',matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
function load(key,fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function save(key,value) { localStorage.setItem(key,JSON.stringify(value)); }
function notify(message) {
  toast.textContent=message; toast.className='toast';
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{toast.className='';toast.textContent='';},3300);
}
async function api(path,options={}) {
  const response=await fetch('/api/'+path,{...options,body:options.body ? JSON.stringify(options.body) : undefined,
    headers:options.body ? {'Content-Type':'application/json'} : undefined});
  if (response.ok && response.headers.get('content-type')==='application/gzip') {
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  }
  if (!(response.headers.get('content-type') || '').includes('application/json')) {
    throw new Error(response.status===404 ? 'Không tìm thấy bản ghi hoặc đường dẫn phát lại.' : 'Máy chủ trả về dữ liệu không hợp lệ ('+response.status+').');
  }
  const result=await response.json();
  if (!response.ok) {
    if (response.status===401 && path!=='login') renderLogin();
    throw new Error(result.error || 'Yêu cầu thất bại');
  }
  return result;
}
function stopReplay() {
  clearInterval(replayTimer);
  resizeObserver?.disconnect();
  abortReplay?.abort();
  replay?.destroy();
  replay=null;
}
function renderLogin(message='') {
  ++generation; loggedIn=false; stopReplay();
  app.innerHTML=`<main class="login"><form id="login" class="panel">${brand}<div><h1>Đăng nhập</h1><p>Quản lý phiên truy cập trên landing page.</p></div>
  <label>Mật khẩu quản trị<input name="password" type="password" autocomplete="current-password" required></label>
  <div class="error" role="alert">${esc(message)}</div><button class="primary">Đăng nhập</button></form></main>`;
}
function shell() {
  const nav=Object.entries(screens).map(([key,[glyph,label]])=>`<button data-route="${key}" ${key===route?'aria-current="page"':''}>${icon(glyph,18)}<span>${label}</span></button>`).join('');
  app.innerHTML=`<div class="shell"><aside class="sidebar">${brand}<nav class="nav" aria-label="Điều hướng">${nav}</nav><div class="nav-footer">${icon(ShieldCheck,17)}<span>Khu vực quản trị</span></div></aside>
  <div class="workspace"><header class="top"><div class="breadcrumb"><span>Không gian làm việc</span><span aria-hidden="true">/</span><strong>${screens[route][1]}</strong></div><div class="actions">${themeButton}<button data-logout>${icon(LogOut,16)}<span>Đăng xuất</span></button></div></header>
  <main class="body" id="body" aria-busy="true"><div class="empty">Đang tải…</div></main></div></div>`;
}
function heading(title,sub,extra='') {
  return `<div class="heading"><div><h1>${title}</h1><p>${sub}</p></div>${extra}</div>`;
}
function filterButton(key,value,label,className='') {
  return `<button class="${className}" data-filter="${key}" data-value="${esc(value)}">${label}</button>`;
}
async function overview(refresh=false) {
  const ticket=generation;
  const data=await api('dashboard');
  if (ticket!==generation || route!=='overview') return;
  const target=document.querySelector('#body');
  if (!target || (refresh && target.contains(document.activeElement))) return;
  const metrics=[
    ['total','Tổng số phiên','','',MousePointer2],['online','Đang online','online','yes',Radio],['filled','Có điền form','form','filled',TextCursorInput],
    ['submitted','Có bấm gửi','form','submitted',Send],['success','Gửi thành công','form','success',CircleCheck]
  ];
  const groups=[['device','Thiết bị',MonitorSmartphone],['region','Khu vực',MapPin],['origin','Website',Globe],['campaign','Chiến dịch',Megaphone]];
  target.innerHTML=`<section class="overview-hero"><div><div class="hero-label">${icon(Activity,17)} Tổng quan</div><h1>Lưu lượng truy cập</h1><p>Theo dõi các phiên và tương tác form trên landing page.</p></div><div class="hero-actions"><span class="live">Cập nhật mỗi 5 giây</span><button class="primary" data-route="sites">${icon(Plus,17)} Quản lý website</button></div></section>`+
    '<div class="cards">'+metrics.map(([key,label,field,val,glyph])=>filterButton(field,val,`<span class="metric-head"><span class="metric-icon">${icon(glyph,19)}</span>${icon(ArrowUpRight,15)}</span><strong>${number.format(data.totals[key])}</strong><span class="metric-label">${label}</span>`,'metric')).join('')+'</div>'+
    '<div class="panels">'+groups.map(([key,title,glyph],i)=>{
      const list=data.groups[i];
      return `<section class="panel group-panel"><div class="panel-heading"><span class="section-icon">${icon(glyph,19)}</span><h2>${title}</h2></div>${list.length ? list.map(row=>filterButton(key,row.value,
        `<span>${esc(row.label || (key==='campaign'?'Không có chiến dịch':'Chưa xác định'))}</span><strong>${number.format(row.total)}</strong><span class="rail"><i style="width:${100*row.total/list[0].total}%"></i></span>`,'bar')).join('')
        : '<div class="group-empty"><span class="empty-dash" aria-hidden="true"></span><span>Chưa có phiên truy cập</span></div>'}</section>`;
    }).join('')+'</div>';
  target.ariaBusy='false';
}
const option=(value,label,chosen)=>`<option value="${esc(value)}"${chosen===value?' selected':''}>${esc(label)}</option>`;
const select=(key,label,options)=>`<label>${label}<select name="${key}">${options.map(([value,title])=>option(value,title,filters[key])).join('')}</select></label>`;
const input=(key,label,type='text',extra='')=>`<label>${label}<input name="${key}" type="${type}" value="${esc(filters[key])}" ${extra}></label>`;
function query() {
  const p=new URLSearchParams({page});
  for (const [key,value] of Object.entries(filters)) {
    if (key==='from' || key==='to') {
      const date=Date.parse(value+'T00:00:00+07:00');
      if (Number.isFinite(date)) p.set(key,date+(key==='to'?86400000:0));
    } else if(value!=='') p.set(key,value==='__empty__'?'':value);
  }
  return p;
}
function duration(row) {
  const time=Math.max(0,Math.floor(((row.ended ?? row.seen)-row.started)/1000));
  return time>=60 ? `${Math.floor(time/60)}p ${time%60}s` : `${time}s`;
}
function formLabel(row) {
  const tags=[];
  if (row.filled) tags.push('Đã điền');
  if (row.submitted) tags.push('Đã bấm gửi');
  if (row.success) tags.push('Thành công');
  if (row.failed) tags.push('Thất bại');
  return tags.join(' · ') || 'Chưa điền';
}
let filterTimer, filterRequest;
async function list() {
  const ticket=generation;
  const [result,sites,dashboard]=await Promise.all([api('sessions?'+query()),api('sites'),api('dashboard')]);
  if (ticket!==generation) return;
  const dynamic=(i)=>dashboard.groups[i].map(x=>[x.value||'__empty__',x.label||'Chưa xác định']);
  const suggestions=(name,group)=>`<datalist id="${name}">${dynamic(group).filter(([value])=>value!=='__empty__').map(([value])=>option(value,value)).join('')}</datalist>`;
  document.querySelector('#body').innerHTML=heading('Phiên truy cập','Lọc và phát lại phiên trên từng website.')+`<section class="panel">
  <form id="filters"><div class="filters">
  ${input('q','Tìm kiếm','search','placeholder="URL, website, chiến dịch…"')}
  ${select('origin','Website',[['','Tất cả'],...sites.map(s=>[s.origin,s.name||s.detected||s.origin])])}
  ${input('campaign','Chiến dịch','text','list="campaigns" placeholder="Tên chiến dịch"')}${suggestions('campaigns',3)}
  ${select('device','Thiết bị',[['','Tất cả'],...['Mobile','PC','Tablet'].map(x=>[x,x])])}
  ${input('region','Tỉnh / thành phố','text','list="regions" placeholder="Tên khu vực"')}${suggestions('regions',1)}
  ${input('from','Từ ngày (GMT+7)','date')}${input('to','Đến hết ngày (GMT+7)','date')}
  ${input('min','Thời lượng tối thiểu (giây)','number','min="0"')}
  ${select('online','Trạng thái',[['','Tất cả'],['yes','Đang online'],['no','Đã thoát']])}
  ${select('viewed','Trạng thái xem',[['','Tất cả'],['yes','Đã xem'],['no','Chưa xem']])}
  ${select('form','Tương tác form',[['','Tất cả'],...Object.entries(states)])}
  ${select('sort','Sắp xếp',[['','Mới nhất'],['old','Cũ nhất'],['long','Thời lượng dài nhất']])}
  </div><div class="actions"><button type="button" data-reset>Xóa bộ lọc</button><button type="button" class="danger" data-delete disabled>Xóa phiên đã chọn</button></div></form>
  <div id="session-results"></div></section>`;
  renderSessionResults(result);
}
function renderSessionResults(result) {
  sessions=result.list;
  const max=Math.max(1,Math.ceil(result.total/25));
  pageCount=max;
  document.querySelector('#session-results').innerHTML=`<div class="table-wrap"><table><thead><tr><th><input type="checkbox" id="all" aria-label="Chọn tất cả phiên"></th><th>Truy cập</th><th>Website / chiến dịch</th><th>Thiết bị</th><th>Khu vực</th><th>Thời lượng</th><th>Form</th><th></th></tr></thead>
  <tbody>${sessions.map((row,i)=>`<tr><td><input type="checkbox" data-id="${row.id}" aria-label="Chọn phiên"></td><td>${format(row.started)}<small class="status ${row.online?'online':''}">${row.online?'● Đang online':'Đã thoát'}</small></td>
  <td>${esc(row.site)}<small>${esc(row.campaign || 'Không có chiến dịch')}</small><small>${esc(row.url)}${row.source?' · '+esc(row.source):''}</small></td>
  <td>${esc(row.device)}<small>${esc(row.browser)}</small></td><td>${esc(row.region || 'Chưa xác định')}</td><td>${duration(row)}</td><td>${formLabel(row)}</td><td><button data-replay="${i}">Phát lại</button><small>${row.viewed_at?'Đã xem':'Chưa xem'}</small></td></tr>`).join('') ||
    '<tr><td colspan="8" class="empty">Không tìm thấy phiên phù hợp.</td></tr>'}</tbody></table></div>
  <div class="pager"><span>${number.format(result.total)} phiên · Trang ${page}/${max}</span><div class="actions"><button data-page="${page-1}" ${page<=1?'disabled':''}>Trước</button><button data-page="${page+1}" ${page>=max?'disabled':''}>Sau</button></div></div>`;
}
function scheduleFilters(form, delay=0) {
  clearTimeout(filterTimer);
  filterRequest?.abort();
  if (!form.checkValidity()) {
    const panel=document.querySelector('#session-results');
    if (panel) { panel.inert=false; panel.removeAttribute('aria-busy'); }
    return;
  }
  const next=Object.fromEntries(new FormData(form));
  const panel=document.querySelector('#session-results');
  if (!panel) return;
  panel.inert=true;
  panel.setAttribute('aria-busy','true');
  const remove=form.querySelector('[data-delete]');
  if (remove) remove.disabled=true;
  filterTimer=setTimeout(async()=>{
    if(!form.isConnected) return;
    filters=next;
    page=1;
    save('ministory.filters',filters);
    const request=filterRequest=new AbortController();
    try {
      const result=await api('sessions?'+query(),{signal:request.signal});
      if(form.isConnected && !request.signal.aborted) renderSessionResults(result);
    } catch(error) {
      if(form.isConnected && !request.signal.aborted) notify(error.message);
    } finally {
      if(filterRequest===request) filterRequest=null;
      if(form.isConnected && !request.signal.aborted) {
        panel.inert=false;
        panel.removeAttribute('aria-busy');
        if (remove) remove.disabled=!panel.querySelector('[data-id]:checked');
      }
    }
  },delay);
}
async function websites() {
  const ticket=generation;
  const sites=await api('sites');
  if(ticket!==generation) return;
  document.querySelector('#body').innerHTML=heading('Website','Cấp quyền tracking theo địa chỉ gốc của landing page.')+`<section class="panel"><h2>Thêm hoặc cập nhật website</h2>
  <form class="site-form" id="site-form"><label>Địa chỉ website<input name="origin" type="url" placeholder="https://tenmien.vn" required></label>
  <label>Tên hiển thị<input name="name" maxlength="100" placeholder="Tên tùy chọn"></label><label>Tham số chiến dịch bổ sung<input name="keys" placeholder="adset, campaign_id, @path"></label><button class="primary">Lưu website</button></form></section>
  <section class="panel site-list"><h2>Website đã cấp quyền</h2><div class="table-wrap"><table><thead><tr><th>Website</th><th>Tracking</th><th></th></tr></thead>
  <tbody>${sites.map((s,i)=>`<tr><td>${esc(s.name||s.detected||s.origin)}<small>${esc(s.origin)}</small></td><td>${s.detected?'Đã nhận phiên':'Chờ nhận phiên'}</td><td class="actions">
  <button data-copy="${i}">Mã tracking</button><button data-edit="${i}">Chỉnh tên</button>${filterButton('origin',s.origin,'Xem phiên')}</td></tr>`).join('')||'<tr><td colspan="3" class="empty">Chưa có website.</td></tr>'}</tbody></table></div></section>`;
  document.querySelector('#body').onclick=event=>{
    const button=event.target.closest('button');
    if (!button) return;
    const site=sites[button.dataset.edit ?? button.dataset.copy];
    if (!site) return;
    if (button.hasAttribute('data-edit')) {
      const form=document.querySelector('#site-form');
      for(const key of ['origin','name','keys']) form.elements[key].value=site[key];
      form.elements.name.focus();
    } else {
      const code='<script async src="'+location.origin+'/tracker.js" data-key="'+site.token+'"'+(site.keys?' data-campaign-keys="'+site.keys+'"':'')+'></'+'script>';
      dialog('Mã tracking',`<p>Dán vào landing page, trước thẻ đóng &lt;/head&gt;.</p><pre>${esc(code)}</pre>`,async()=>{
        await navigator.clipboard.writeText(code);notify('Đã sao chép mã tracking');
      },'Sao chép');
    }
  };
}
async function storage() {
  const ticket=generation;
  const data=await api('storage');
  if(ticket!==generation) return;
  document.querySelector('#body').innerHTML=heading('Lưu trữ','Phiên được giữ tối thiểu 48 giờ sau khi kết thúc.')+`<div class="panels">
  <section class="panel"><h2>Dung lượng bản ghi đã nén</h2><strong>${number.format(data.bytes/1024)} KB</strong><p class="empty">${number.format(data.chunks)} phần bản ghi</p></section>
  <section class="panel"><h2>Lịch dọn dữ liệu (GMT+7)</h2><p>Lần gần nhất · <strong>${format(data.last)}</strong></p><p>Lần tiếp theo · <strong>${format(data.next)}</strong></p></section></div>`;
}
function dialog(title,body,action,label) {
  const box=document.createElement('dialog');
  box.innerHTML=`<h2>${title}</h2>${body}<form method="dialog" class="actions"><button>Đóng</button><button type="button" class="primary" data-dialog-action>${label}</button></form>`;
  box.querySelector('[data-dialog-action]').onclick=async()=>{
    try { await action(); box.close(); } catch(error) { notify(error.message); }
  };
  box.addEventListener('close',()=>box.remove(),{once:true});
  document.body.append(box); box.showModal();
}
async function navigate(target) {
  if (!Object.hasOwn(screens,target)) target='overview';
  clearTimeout(filterTimer);
  filterRequest?.abort();
  stopReplay(); ++generation; route=target;
  history.replaceState(null,'','#'+target);
  shell();
  try {
    await ({overview,sessions:list,sites:websites,storage}[target])();
  } catch(error) {
    const body=document.querySelector('#body');
    if(body) body.innerHTML=`<p class="error" role="alert">${esc(error.message)}</p><button data-route="${route}">Thử lại</button>`;
  } finally {
    document.querySelector('#body')?.setAttribute('aria-busy','false');
  }
}

function replayFormFields(doc) {
  const fields=[];
  const elements=doc?.querySelectorAll('form input, form textarea, form select, [role=form] input, [role=form] textarea, [role=form] select, .ladi-form input, .ladi-form textarea, .ladi-form select') ?? [];
  for (const [index,field] of [...elements].entries()) {
    const type=field.type?.toLowerCase();
    if (['hidden','password','file','submit','reset','button','image'].includes(type) ||
        field.closest('[data-ministory-private], [autocomplete^="cc-"], [autocomplete="one-time-code"]')) continue;
    const checkable=type==='checkbox' || type==='radio';
    if (checkable && !field.checked) continue;
    const label=Array.from(field.labels ?? [], item=>item.textContent.trim()).filter(Boolean).join(' / ') ||
      field.getAttribute('aria-label') || field.getAttribute('placeholder') || field.name || 'Trường '+(index+1);
    const value=field.tagName==='SELECT'
      ? Array.from(field.selectedOptions).filter(option=>option.value).map(option=>option.textContent.trim()).join(', ')
      : checkable ? (field.value==='on' ? 'Đã chọn' : field.value) : field.value;
    if (!value?.trim() || /^[•*\s]+$/.test(value) || /(?:\d[ -]*){12,19}/.test(value)) continue;
    fields.push([label.trim().slice(0,160),value.trim().slice(0,2000)]);
    if (fields.length>=40) break;
  }
  return fields;
}
async function openReplay(i) {
  if (i<0 || i>=sessions.length) {
    const next=page+(i<0?-1:1);
    if (next<1 || next>pageCount) return;
    const ticket=generation;
    const params=query();
    params.set('page',next);
    const result=await api('sessions?'+params);
    if (ticket!==generation || !result.list.length) return;
    page=next;
    sessions=result.list;
    pageCount=Math.max(1,Math.ceil(result.total/25));
    i=i<0?sessions.length-1:0;
  }
  const row=sessions[i];
  if(!row) return;
  const ticket=++generation;
  stopReplay();
  abortReplay=new AbortController();
  const {signal}=abortReplay;
  const body=document.querySelector('#body');
  body.innerHTML=heading('Phát lại phiên',esc(row.site)+' · '+format(row.started),'<button data-route="sessions">Về danh sách</button>')+`<section class="panel">
  <p class="session-meta">${esc(row.url)} · ${esc(row.device)} · ${esc(row.region || 'Chưa xác định')} · ${row.width} × ${row.height}</p>
  <div class="replay-layout">
    <div class="stage"><span id="stage-message" style="color:white">Đang tải bản ghi…</span><div class="mount"></div></div>
    <aside class="replay-form" aria-labelledby="replay-form-title"><h2 id="replay-form-title">Thông tin điền form</h2>
      <div id="replay-form-fields"><p class="empty">Chưa có dữ liệu form tại thời điểm này.</p></div>
    </aside>
  </div>
  <div class="actions play-controls"><button data-replay="${i-1}" ${i===0 && page===1?'disabled':''}>Phiên trước</button>
  <button id="play" disabled>Phát</button><label>Tốc độ <select id="speed">${[0.5,1,2,4,8,16].map(n=>option(String(n),n+'×','1')).join('')}</select></label>
  <label><input id="skip" type="checkbox" checked> Bỏ qua khoảng nghỉ</label><button id="full">Toàn màn hình</button>
  <button data-replay="${i+1}" ${i===sessions.length-1 && page>=pageCount?'disabled':''}>Phiên sau</button>
  <button class="danger" data-delete-one="${row.id}">Xóa phiên</button></div>
  <label class="session-meta"><span id="position">0:00</span><input id="seek" type="range" min="0" max="0" value="0" aria-label="Tua phiên" disabled></label>
  <div class="timeline" aria-label="Mốc sự kiện"></div></section>`;
  const stage=body.querySelector('.stage'), mount=body.querySelector('.mount'), message=body.querySelector('#stage-message');
  const play=body.querySelector('#play'), slider=body.querySelector('#seek'), position=body.querySelector('#position');
  const timeline=body.querySelector('.timeline'), controls=body.querySelector('.play-controls');
  const speed=body.querySelector('#speed'), skip=body.querySelector('#skip');
  const formDetails=body.querySelector('#replay-form-fields');
  let lastFormMarkup=formDetails.innerHTML;
  function updateFormDetails() {
    const fields=replayFormFields(mount.querySelector('iframe')?.contentDocument);
    const markup=fields.length
      ? '<dl>'+fields.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'
      : '<p class="empty">Chưa có dữ liệu form tại thời điểm này.</p>';
    if (markup!==lastFormMarkup) {
      formDetails.innerHTML=markup;
      lastFormMarkup=markup;
    }
  }
  const names={filled:'Điền form',submitted:'Bấm gửi',success:'Gửi thành công',failed:'Gửi thất bại'};
  let base, viewport=[row.width||1024,row.height||768], last=0, offset=0, loaded=0, loading=false, wanted=false, seeking=null;
  const time=ms=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;
  const fit=()=>{
    const [width,height]=viewport;
    const scale=Math.min(stage.clientWidth/width,stage.clientHeight/height,1);
    mount.style.transform=`translate(-50%,-50%) scale(${scale})`;
  };
  const seek=(value)=>{
    if(!replay) return;
    if(value>last && loaded<manifest.length) {
      seeking=value;
      if(replay.isPlaying()) replay.pause();
      void more();
      return;
    }
    seeking=null;
    offset=Math.min(value,last);
    if(wanted) replay.play(offset); else replay.pause(offset);
  };
  let manifest=[], Replayer;
  async function more() {
    if(loading || loaded>=manifest.length || signal.aborted) return;
    loading=true;
    try {
      const events=await api('replay/'+row.id+'/'+manifest[loaded].seq,{signal});
      if(signal.aborted || ticket!==generation) return;
      loaded++;
      if(!replay) initial.push(...events);
      if(!replay && initial.some(e=>e.type===2) && initial.length>=2) {
        initial.sort((a,b)=>a.timestamp-b.timestamp);
        base=initial[0].timestamp;
        replay=new Replayer(initial,{root:mount,speed:Number(speed.value),skipInactive:skip.checked,mouseTail:false,UNSAFE_replayCanvas:false});
        replay.on('resize',({width,height})=>{if(width&&height){viewport=[width,height];fit();}});
        replay.on('finish',()=>{
          if (loaded<manifest.length) void more();
          else {wanted=false;play.textContent='Phát lại';}
        });
        resizeObserver=new ResizeObserver(fit);resizeObserver.observe(stage);fit();
        message.hidden=true;play.disabled=false;slider.disabled=false;
        for(const e of initial) mark(e);
        replay.pause(0);
        if (!row.viewed_at) void api('sessions',{method:'POST',body:{id:row.id}})
          .then(()=>{row.viewed_at=Date.now();})
          .catch(()=>{if(!signal.aborted) notify('Chưa lưu được trạng thái đã xem');});
      } else if(replay) {
        for(const e of events){replay.addEvent(e);mark(e);}
        if(wanted && !replay.isPlaying() && seeking===null && last>offset) replay.play(offset);
      }
      if(replay) {
        slider.max=Math.max(last,(manifest.at(-1)?.first||base)-base,((row.ended??row.seen)-row.started));
        if(seeking!==null && (last>=seeking || loaded===manifest.length)) seek(seeking);
      }
    } catch(error) {
      if(!signal.aborted){message.hidden=false;message.textContent=error.message;wanted=false;}
    } finally {
      loading=false;
      if(!signal.aborted && (!replay || seeking!==null) && loaded<manifest.length && loaded>0 && message.textContent==='Đang tải bản ghi…') void more();
      if(!signal.aborted && !replay && loaded===manifest.length && message.textContent==='Đang tải bản ghi…') message.textContent='Phiên chưa có ảnh chụp trang để phát lại.';
    }
  }
  const initial=[];
  function mark(e) {
    last=Math.max(last,e.timestamp-base);
    if(e.type!==5) return;
    const action=document.createElement('button');
    action.textContent=time(e.timestamp-base)+' · '+names[e.data.tag];
    action.onclick=()=>seek(e.timestamp-base);
    timeline.append(action);
  }
  play.onclick=()=>{
    if(!replay) return;
    wanted=!wanted;
    play.textContent=wanted?'Tạm dừng':'Phát';
    if(wanted) seek(offset>=last && loaded>=manifest.length ? 0 : offset);
    else replay.pause();
  };
  speed.onchange=()=>replay?.setConfig({speed:Number(speed.value)});
  skip.onchange=()=>replay?.setConfig({skipInactive:skip.checked});
  controls.querySelector('#full').onclick=()=>stage.requestFullscreen().catch(()=>notify('Trình duyệt không hỗ trợ toàn màn hình tại đây'));
  slider.oninput=()=>{position.textContent=time(Number(slider.value));};
  slider.onchange=()=>seek(Number(slider.value));
  try {
    const [result,player]=await Promise.all([api('replay/'+row.id,{signal}),import('rrweb')]);
    manifest=result; Replayer=player.Replayer;
    if(signal.aborted) return;
    if(!manifest.length){message.textContent='Phiên chưa có dữ liệu phát lại.';return;}
    await more();
    if(signal.aborted) return;
    replayTimer=setInterval(()=>{
      if(!replay) return;
      updateFormDetails();
      if(seeking===null && !slider.matches(':active')){
        offset=Math.min(last,replay.getCurrentTime());
        slider.value=offset;
        position.textContent=time(offset)+' / '+time(Number(slider.max));
      }
      if(last-offset<25000 && loaded<manifest.length && message.textContent==='Đang tải bản ghi…') void more();
    },200);
  } catch(error) { if(!signal.aborted) message.textContent=error.message; }
}

function erase(ids) {
  dialog('Xóa phiên truy cập',`<p>Xóa vĩnh viễn ${ids.length} phiên đã chọn?</p>`,async()=>{
    await api('sessions',{method:'DELETE',body:{ids}}); notify('Đã xóa phiên'); await navigate('sessions');
  },'Xác nhận xóa');
}
app.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  if(!button || button.disabled) return;
  const d=button.dataset;
  try {
    if ('themeToggle' in d) {
      const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
      document.documentElement.dataset.theme=theme; save('ministory.theme',theme);
    }
    if ('logout' in d) { const result=await api('logout',{method:'POST'});if(result.redirect) location.assign(result.redirect);else renderLogin(); }
    if ('route' in d) await navigate(d.route);
    if ('filter' in d) {
      filters=d.filter?{[d.filter]:d.value||'__empty__'}:{};
      page=1;save('ministory.filters',filters);await navigate('sessions');
    }
    if ('reset' in d) { filters={};page=1;save('ministory.filters',filters);await navigate('sessions'); }
    if ('page' in d) { page=Number(d.page);await navigate('sessions'); }
    if ('replay' in d) await openReplay(Number(d.replay));
    if ('delete' in d) erase([...app.querySelectorAll('[data-id]:checked')].map(box=>box.dataset.id));
    if ('deleteOne' in d) erase([d.deleteOne]);
  } catch(error) { notify(error.message); }
});
app.addEventListener('change',event=>{
  const box=event.target;
  if(box.form?.id==='filters' && box.name) {
    scheduleFilters(box.form);
    return;
  }
  if(box.id==='all') for (const item of app.querySelectorAll('[data-id]')) item.checked=box.checked;
  const remove=app.querySelector('[data-delete]');
  if(remove) remove.disabled=!app.querySelector('[data-id]:checked');
});
app.addEventListener('input',event=>{
  const field=event.target;
  if(field.form?.id==='filters' && ['search','text','number'].includes(field.type)) scheduleFilters(field.form,250);
});
app.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.target, values=Object.fromEntries(new FormData(form));
  try{
    if(form.id==='login'){
      await api('login',{method:'POST',body:values});loggedIn=true;await navigate(location.hash.slice(1));
    }
    if(form.id==='filters'){
      scheduleFilters(form);
    }
    if(form.id==='site-form'){
      values.origin=new URL(values.origin).origin;
      await api('sites',{method:'POST',body:values});await websites();notify('Đã lưu website');
    }
  }catch(error){
    if(form.id==='login') form.querySelector('.error').textContent=error.message;
    else notify(error.message);
  }
});
window.addEventListener('hashchange',()=>{if(loggedIn) void navigate(location.hash.slice(1));});
setInterval(async()=>{
  if(!loggedIn || route!=='overview' || document.hidden || reading) return;
  reading=true;
  try{await overview(true);}catch(error){if(loggedIn) notify(error.message);}finally{reading=false;}
},5000);
try {
  await api('dashboard');loggedIn=true;await navigate(location.hash.slice(1));
} catch(error) { renderLogin(error.message==='Vui lòng đăng nhập'?'':error.message); }
