const attributes = /^(?:class|id|style|_csstext|width|height|colspan|rowspan|type|checked|disabled|open|hidden|dir|role|viewbox|d|fill|stroke|cx|cy|r|x|y|x1|x2|y1|y2|points|rr_width|rr_height|rr_scrollleft|rr_scrolltop)$/i;
const blocked = /^(?:script|iframe|frame|object|embed|link|meta|base|audio|video|canvas|source)$/i;
export function mask(text) {
  return String(text || '').replace(/\S/g, '•');
}
function css(text) {
  return String(text).replace(/@import[^;{}]*(?:;|$)/gi, '').replace(/url\s*\([^)]*\)/gi, 'none').replace(/content\s*:[^;}]*/gi, 'content:none');
}
function attr(values) {
  return Object.fromEntries(Object.entries(values || {}).filter(([name,value]) =>
    attributes.test(name) && ['string','number','boolean'].includes(typeof value) &&
    (name !== 'type' || /^[a-z-]{1,24}$/i.test(String(value)))
  ).map(([name,value]) => [name,(name === 'style' || name === '_cssText') ? css(value) : value]));
}
function node(n, style = false, depth = 0) {
  if (!n || depth > 130 || !Number.isInteger(n.id) || ![0,1,2,3,4,5].includes(n.type)) return null;
  const result = { type:n.type, id:n.id };
  for (const key of ['isSVG','isShadow','isShadowHost','isCustom']) if (n[key] === true) result[key] = true;
  if (n.type === 1) return { ...result, name:'html', publicId:'', systemId:'' };
  if (n.type === 2) {
    const originalTag=n.tagName==='link' && typeof n.attributes?._cssText==='string' ? 'style' : n.tagName;
    const tag = /^[a-z][a-z0-9-]{0,50}$/i.test(originalTag) && !blocked.test(originalTag) ? originalTag : 'div';
    return { ...result, tagName:tag, attributes:attr(n.attributes),
      childNodes:tag === n.tagName ? children(n,tag === 'style',depth) : [] };
  }
  if (n.type === 0) return { ...result, childNodes:children(n,false,depth) };
  return { ...result, textContent:style ? css(n.textContent) : mask(n.textContent) };
}
function children(n,style,depth) {
  return (Array.isArray(n.childNodes) ? n.childNodes : []).map(child => node(child,style,depth+1)).filter(Boolean);
}
const numeric = (v, keys) => Object.fromEntries(keys.filter(k => Number.isFinite(v[k])).map(k => [k,v[k]]));
const array = (v) => Array.isArray(v) ? v : [];
export function sanitize(event) {
  if (!event || !Number.isFinite(event.timestamp)) return null;
  const { type, timestamp } = event;
  const d = event.data || {};
  let data;
  if (type === 4) data = { ...numeric(d,['width','height']), href:'about:blank' };
  if (type === 2) data = { node:node(d.node), initialOffset:numeric(d.initialOffset || {},['left','top']) };
  if (type === 5 && ['filled','submitted','success','failed'].includes(d.tag)) data = { tag:d.tag, payload:{} };
  if (type === 3) {
    const { source } = d;
    switch (source) {
      case 0: data = {
        adds:array(d.adds).map(a => ({ ...numeric(a,['parentId']), nextId:Number.isInteger(a.nextId) ? a.nextId : null, node:node(a.node) })).filter(a=>a.node),
        removes:array(d.removes).map(a => numeric(a,['parentId','id'])),
        texts:array(d.texts).map(a => ({id:Number(a.id),value:mask(a.value)})),
        attributes:array(d.attributes).map(a => ({id:Number(a.id),attributes:attr(a.attributes)}))
      }; break;
      case 1: case 6: case 12: data = {positions:array(d.positions).map(p => numeric(p,['id','x','y','timeOffset']))}; break;
      case 2: case 3: case 4: data = numeric(d,['id','x','y','type','width','height']); break;
    }
    if (data) data.source = source;
  }
  return data ? {type,timestamp,data} : null;
}
