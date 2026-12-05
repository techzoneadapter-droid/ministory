import { record } from 'rrweb';
import { sanitize } from './privacy.js';
import { metadata, safeLabel, ONLINE } from './core.js';

const script=document.currentScript;
if (script?.dataset.key && !window.ministory && typeof crypto.randomUUID==='function') setup(script);
function setup(config) {
  const endpoint=new URL('/ingest',config.src).href;
  let running=false, stopRecord, timer, id, seq, queue, pending, end, started, current;
  let listeners, signals, flush, acknowledged;
  const storageKey='ministory:session:'+endpoint+':'+config.dataset.key;
  const allowed=()=>navigator.doNotTrack!=='1' && navigator.globalPrivacyControl!==true;
  function savedSession() {
    try {
      const value=JSON.parse(sessionStorage.getItem(storageKey));
      if (value && Number.isInteger(value.seq) && value.seq>0 && value.seq<2490 &&
          Date.now()-value.last<ONLINE && /^[0-9a-f-]{36}$/i.test(value.id)) return value;
    } catch {}
    return null;
  }
  function remember() {
    if (!acknowledged || end) return;
    try { sessionStorage.setItem(storageKey,JSON.stringify({id,seq,last:Date.now()})); } catch {}
  }
  function forget() {
    try { sessionStorage.removeItem(storageKey); } catch {}
  }
  function payload(batch) {
    return JSON.stringify({...batch,id,token:config.dataset.key,url:current.url,
      width:current.width,height:current.height,source:current.source});
  }
  function drain(beacon=false) {
    const events=[];
    let bytes=0;
    const limit=beacon?14000:900000;
    if (beacon && (!queue.length || queue[0].size>limit || seq>=2490)) return null;
    while(queue.length && events.length<200 && (bytes+queue[0].size<limit || !events.length)) {
      const next=queue.shift();
      events.push(next.event);
      bytes+=next.size;
    }
    const batch={seq:seq++,events,end:end && !queue.length};
    remember();
    return batch;
  }
  function onPageHide() {
    if (!running || end) return;
    // Keep the session resumable across page loads and let heartbeat expiry close it.
    const batch=pending ?? drain();
    const body=payload(batch);
    const sendOnExit = value => {
      const data=new Blob([value],{type:'text/plain'});
      if (data.size>=60000) return;
      if (!navigator.sendBeacon?.(endpoint,data)) {
        fetch(endpoint,{method:'POST',body:data,keepalive:true,credentials:'omit',referrerPolicy:'no-referrer'}).catch(()=>{});
      }
    };
    sendOnExit(body);
    if (acknowledged && pending) {
      const extra=drain(true);
      if (extra) sendOnExit(payload(extra));
    }
  }
  function send(closing=false) {
    if (!running) return;
    if (closing) {
      end=true;
      forget();
    }
    if (!pending) pending=drain();
    const body=payload(pending);
    if (started) return;
    started=true;
    const active=id;
    fetch(endpoint,{method:'POST',body,credentials:'omit',referrerPolicy:'no-referrer',
      keepalive:new Blob([body]).size<60000,headers:{'Content-Type':'text/plain'}})
      .then(async response=>{
        if (active!==id) return;
        if (response.status===403 || response.status===413 || response.status===400) { forget(); halt(); return; }
        if (!response.ok) return;
        const result=await response.json();
        if (!result.ok) {
          const retry=acknowledged;
          forget();halt();
          if(retry) start();
          return;
        }
        if (pending.end) { halt(); return; }
        acknowledged=true;
        remember();
        pending=null;
      }).catch(()=>{}).finally(()=>{
        if (active!==id) return;
        started=false;
        if (running && !pending && (queue.length || end)) send();
      });
  }
  function emit(original) {
    const event=sanitize(original, location.origin);
    if (!event || queue.length>2100) return;
    const size=new TextEncoder().encode(JSON.stringify(event)).length;
    if (size<850_000) queue.push({event,size});
    if (queue.length>=100 && !started) send();
    if (event.type===3 && event.data.source===5 && !flush) {
      flush=setTimeout(()=>{flush=null;send();},1500);
    }
  }
  function signal(name) {
    if (!running || end) return;
    const now=Date.now();
    if (signals.has(name) && (name==='filled' || now-signals.get(name)<350)) return;
    signals.set(name,now);
    emit({type:5,timestamp:now,data:{tag:name}});
    clearTimeout(flush);
    flush=setTimeout(()=>{flush=null;send();},500);
  }
  function halt() {
    if (!running) return;
    running=false;
    stopRecord?.();
    listeners.abort();
    clearInterval(timer);
    clearTimeout(flush);
    flush=null;
  }
  function start() {
    if (running || !allowed()) return;
    const previous=savedSession();
    acknowledged=Boolean(previous);
    id=previous?.id ?? crypto.randomUUID(); seq=previous?.seq ?? 0; queue=[]; signals=new Map(); pending=null; end=false; started=false; running=true;
    let source='';
    try { source=new URL(document.referrer).hostname; } catch {}
    const keys=(config.dataset.campaignKeys || '').split(',').filter(Boolean);
    const safeURL=new URL(metadata(location.href,location.origin,keys).url);
    const query=new URLSearchParams(location.search);
    for (const key of ['utm_campaign','camp','utm_source',...keys.filter(key=>key!=='@path')]) {
      const value=safeLabel(query.get(key));
      if (value) safeURL.searchParams.set(key,value);
    }
    current={url:safeURL.href,width:innerWidth,height:innerHeight,source};
    listeners=new AbortController();
    const options={capture:true,signal:listeners.signal};
    const formField=target=>target instanceof Element && target.matches('form input:not([type=hidden]), form select, form textarea, form [contenteditable]');
    document.addEventListener('input',e=>{if (formField(e.target)) signal('filled');},options);
    document.addEventListener('change',e=>{if (formField(e.target)) signal('filled');},options);
    document.addEventListener('submit',()=>signal('submitted'),options);
    document.addEventListener('click',e=>{
      const button=e.target instanceof Element && e.target.closest('button,input');
      if (button?.form && /^(submit|image)$/.test(button.type)) signal('submitted');
    },options);
    addEventListener('pagehide',onPageHide,options);
    document.addEventListener('visibilitychange',()=>{if(document.hidden && queue.length) send();},options);
    stopRecord=record({
      emit, maskAllInputs:false, maskInputOptions:{password:true},
      blockSelector:'[data-ministory-private], input[type=password], [autocomplete^=cc-], [autocomplete=one-time-code], iframe, video, canvas',
      inlineStylesheet:true, recordCanvas:false, collectFonts:false,
      sampling:{mousemove:75,scroll:100,input:'all'}, checkoutEveryNms:120000
    });
    timer=setInterval(()=>{
      if (seq>=2490) { send(true); return; }
      send();
    },7000);
    send();
  }
  window.ministory={
    start,
    stop:()=>{if(running){stopRecord?.();send(true);}},
    formSubmitted:()=>signal('submitted'),
    formSuccess:()=>signal('success'),
    formFailure:()=>signal('failed'),
  };
  addEventListener('pageshow',e=>{if(e.persisted && config.dataset.consent!=='manual'){halt();start();}});
  if (config.dataset.consent!=='manual') requestAnimationFrame(()=>start());
}
