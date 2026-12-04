export const DAY = 86_400_000;
export const RETENTION = 2 * DAY;
export const ONLINE = 90_000;
export const EVENTS = ['filled', 'submitted', 'success', 'failed'];
export const END = 'COALESCE(ended,seen+90000)';
export const isOnline = (now) => ['ended IS NULL AND seen>?', now - ONLINE];
export const cleanupSlot = (now) => Math.floor(now / RETENTION) * RETENTION;
export function safeLabel(value) {
  return /^[\p{L}\p{N} _.-]{1,80}$/u.test(value || '') &&
    !/(?:\d[ .-]*){7,}/.test(value) ? value : '';
}
export function metadata(input, origin, keys) {
  const url = new URL(input);
  if (url.origin !== origin) throw new Error('URL không khớp website');
  const safe = safeLabel;
  const campaign = ['utm_campaign','camp',...keys].map(key => {
    if (key !== '@path') return safe(url.searchParams.get(key));
    const segment=url.pathname.split('/').filter(Boolean).at(-1);
    try { return safe(decodeURIComponent(segment || '')); } catch { return ''; }
  }).find(Boolean) || '';
  const path = url.pathname.split('/').map(segment => {
    try { return !segment || safe(decodeURIComponent(segment)) ? segment : '…'; } catch { return '…'; }
  }).join('/');
  return { url: origin + path, campaign, source: safe(url.searchParams.get('utm_source')) };
}

export async function clean(db, now) {
  const slot = cleanupSlot(now);
  await db.batch([
    db.prepare(`DELETE FROM sessions WHERE ${END}<=? AND (SELECT COALESCE(MAX(last),0) FROM jobs WHERE name='cleanup')<?`).bind(now - RETENTION,slot),
    db.prepare("INSERT INTO jobs VALUES ('cleanup',?) ON CONFLICT(name) DO UPDATE SET last=excluded.last WHERE jobs.last<?").bind(now,slot)
  ]);
}
