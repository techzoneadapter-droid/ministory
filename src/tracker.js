import { record } from 'rrweb';
import { sanitize } from './privacy.js';
import { metadata, safeLabel } from './core.js';

const script=document.currentScript;
if (script?.dataset.key && !window.ministory && typeof crypto.randomUUID==='function') setup(script);
function setup(config) {
  const endpoint=new URL('/ingest',config.src).href;
  let running=false, stopRecord, timer, id, seq, queue, pending, end, started, current;
  let listeners, signals, flush;
  const allowed=()=>navigator.doNotTrack!=='1' && navigator.globalPrivacyControl!==true;
  function send(closing=false) {
    if (!running) return;
    if (closing) end=true;
    if (!pending) {
      const events=[];
      let bytes=0;
      while(queue.length && events.length<200 && (bytes+queue[0].size<900_000 || !events.length)) {
        const next=queue.shift();
        events.push(next.event);
        bytes+=next.size;
      }
      pending={seq,events,end:end && !queue.length};
    }
    const payload=JSON.stringify({...pending,id,token:config.dataset.key,url:current.url,
      width:current.width,height:current.height,source:current.source});
    if (closing && seq>0 && payload.length<15000) {
      navigator.sendBeacon(endpoint,new Blob([payload],{type:'text/plain'}));
    }
    if (started) return;
    started=true;
    const active=id;
    fetch(endpoint,{method:'POST',body:payload,credentials:'omit',referrerPolicy:'no-referrer',
      keepalive:payload.length<15000,headers:{'Content-Type':'text/plain'}})
      .then(async response=>{
        if (active!==id) return;
        if (response.status===403 || response.status===413 || response.status===400) { halt(); return; }
        if (!response.ok) return;
        const result=await response.json();
        if (!result.ok) { halt(); return; }
        if (pending.end) { halt(); return; }
        seq++;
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
  }
  function signal(name) {
    if (!running || end) return;
    const now=Date.now();
    if (signals.has(name) && (name==='filled' || now-signals.get(name)<350)) return;
    signals.set(name,now);
    emit({type:5,timestamp:now,data:{tag:name}});
    clearTimeout(flush);
    flush=setTimeout(()=>send(),500);
  }
  function halt() {
    if (!running) return;
    running=false;
    stopRecord?.();
    listeners.abort();
    clearInterval(timer);
    clearTimeout(flush);
  }
  function start() {
    if (running || !allowed()) return;
    id=crypto.randomUUID(); seq=0; queue=[]; signals=new Map(); pending=null; end=false; started=false; running=true;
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
    addEventListener('pagehide',()=>send(true),options);
    document.addEventListener('visibilitychange',()=>{if(document.hidden && queue.length) send();},options);
    stopRecord=record({
      emit, maskAllInputs:false, maskInputOptions:{password:true},
      blockSelector:'[data-ministory-private], input[type=password], [autocomplete^=cc-], [autocomplete=one-time-code], iframe, video, canvas',
      inlineStylesheet:true, recordCanvas:false, collectFonts:false,
      sampling:{mousemove:75,scroll:100,input:'last'}, checkoutEveryNms:120000
    });
    timer=setInterval(()=>{
      if (seq>=2490) { send(true); return; }
      send();
    },25000);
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
