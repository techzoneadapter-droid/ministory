const attributes = /^(?:class|id|style|_csstext|width|height|colspan|rowspan|type|name|for|placeholder|aria-label|autocomplete|checked|disabled|value|open|hidden|dir|role|viewbox|d|fill|stroke|cx|cy|r|x|y|x1|x2|y1|y2|points|rr_width|rr_height|rr_scrollleft|rr_scrolltop)$/i;
const blocked = /^(?:script|iframe|frame|object|embed|link|meta|base|audio|video|canvas|source)$/i;
export function mask(text) {
  return String(text || '').replace(/\S/g, '•');
}
function css(text, origin) {
  return String(text)
    .replace(/@import[^;{}]*(?:;|$)/gi, '')
    .replace(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi, (_match,a,b,c)=>{
      const value=imageSource((a??b??c).trim(),origin);
      return value ? 'url('+JSON.stringify(value)+')' : 'none';
    })
    .replace(/content\s*:[^;}]*/gi, 'content:none');
}
function imageSource(value, origin) {
  if (typeof value !== 'string' || !origin || value.length > 1500) return '';
  try {
    const url = new URL(value, origin);
    const ladi = url.hostname==='w.ladicdn.com' && url.port==='';
    if (url.protocol !== 'https:' || (url.origin !== origin && !ladi) || url.username || url.password) return '';
    if (url.pathname === '/_next/image') {
      const raw = url.searchParams.get('url');
      if (!raw || new URL(raw, origin).pathname === '/_next/image') return '';
      const original=new URL(raw, origin);
      if (original.protocol!=='https:' || original.username || original.password) return '';
      const source = imageSource(original.href, original.origin);
      const width = Number(url.searchParams.get('w'));
      const quality = Number(url.searchParams.get('q'));
      if (!source || source.includes('/_next/image') || !Number.isInteger(width) || width<16 || width>4096 ||
          !Number.isInteger(quality) || quality<1 || quality>100) return '';
      url.search = new URLSearchParams({url:original.origin===origin?new URL(source).pathname:source,w:width,q:quality}).toString();
    } else {
      if (!/\.(?:avif|gif|jpe?g|png|svg|webp|ico)$/i.test(url.pathname) &&
          !/^\/api\/public\/images\/[a-f0-9]{64}$/i.test(url.pathname)) return '';
      url.search = '';
    }
    url.hash = '';
    return url.href;
  } catch { return ''; }
}
function visibleText(value, origin) {
  if (value==='SCRIPT_PLACEHOLDER') return '';
  if (!origin) return mask(value);
  return String(value || '').slice(0,12000);
}
function fieldValue(value, origin) {
  const text=String(value ?? '').slice(0,2000);
  return origin && !/(?:\d[ -]*){12,19}/.test(text) ? text : '';
}
function attr(values, origin, fieldOrigin = '', allowImageSrc = true) {
  const result = Object.fromEntries(Object.entries(values || {}).filter(([name,value]) =>
    attributes.test(name) && ['string','number','boolean'].includes(typeof value) &&
    (name !== 'type' || /^[a-z-]{1,24}$/i.test(String(value)))
  ).map(([name,value]) => [name,(name === 'style' || name === '_cssText') ? css(value,origin) : value]));
  if (Object.hasOwn(result,'value')) {
    if (!fieldOrigin || String(values.type).toLowerCase()==='password') delete result.value;
    else result.value=fieldValue(result.value,fieldOrigin);
  }
  const src=allowImageSrc ? imageSource(values?.src,origin) : '';
  if (src) result.src=src;
  return result;
}
function node(n, style = false, depth = 0, origin = '') {
  if (!n || depth > 130 || !Number.isInteger(n.id) || ![0,1,2,3,4,5].includes(n.type)) return null;
  const result = { type:n.type, id:n.id };
  for (const key of ['isSVG','isShadow','isShadowHost','isCustom']) if (n[key] === true) result[key] = true;
  if (n.type === 1) return { ...result, name:'html', publicId:'', systemId:'' };
  if (n.type === 2) {
    const originalTag=n.tagName==='link' && typeof n.attributes?._cssText==='string' ? 'style' : n.tagName;
    const tag = /^[a-z][a-z0-9-]{0,50}$/i.test(originalTag) && !blocked.test(originalTag) ? originalTag : 'div';
    return { ...result, tagName:tag, attributes:attr(n.attributes,origin,['input','textarea','select','option'].includes(tag)?origin:'',tag==='img'),
      childNodes:tag === n.tagName ? children(n,tag === 'style',depth,origin) : [] };
  }
  if (n.type === 0) return { ...result, childNodes:children(n,false,depth,origin) };
  return { ...result, textContent:style ? css(n.textContent,origin) : visibleText(n.textContent,origin) };
}
function children(n,style,depth,origin) {
  return (Array.isArray(n.childNodes) ? n.childNodes : []).map(child => node(child,style,depth+1,origin)).filter(Boolean);
}
const numeric = (v, keys) => Object.fromEntries(keys.filter(k => Number.isFinite(v[k])).map(k => [k,v[k]]));
const array = (v) => Array.isArray(v) ? v : [];
export function sanitize(event, origin = '') {
  if (!event || !Number.isFinite(event.timestamp)) return null;
  const { type, timestamp } = event;
  const d = event.data || {};
  let data;
  if (type === 4) data = { ...numeric(d,['width','height']), href:'about:blank' };
  if (type === 2) data = { node:node(d.node,false,0,origin), initialOffset:numeric(d.initialOffset || {},['left','top']) };
  if (type === 5 && ['filled','submitted','success','failed'].includes(d.tag)) data = { tag:d.tag, payload:{} };
  if (type === 3) {
    const { source } = d;
    switch (source) {
      case 0: data = {
        adds:array(d.adds).map(a => ({ ...numeric(a,['parentId']), nextId:Number.isInteger(a.nextId) ? a.nextId : null, node:node(a.node,false,0,origin) })).filter(a=>a.node),
        removes:array(d.removes).map(a => numeric(a,['parentId','id'])),
        texts:array(d.texts).map(a => ({id:Number(a.id),value:visibleText(a.value,origin)})),
        attributes:array(d.attributes).map(a => ({id:Number(a.id),attributes:attr(a.attributes,origin)}))
      }; break;
      case 5:
        if (origin && Number.isInteger(d.id)) data = {id:d.id,text:fieldValue(d.text,origin),isChecked:d.isChecked===true};
        break;
      case 1: case 6: case 12: data = {positions:array(d.positions).map(p => numeric(p,['id','x','y','timeOffset']))}; break;
      case 2: case 3: case 4: data = numeric(d,['id','x','y','type','width','height']); break;
    }
    if (data) data.source = source;
  }
  return data ? {type,timestamp,data} : null;
}
