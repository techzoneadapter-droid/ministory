export function databaseConfig(env) {
  const url=env.MINISTORY_DATABASE_URL;
  const authToken=env.MINISTORY_DATABASE_AUTH_TOKEN;
  if (url || authToken || env.VERCEL_ENV==='production') {
    if (!url || !authToken) throw new Error('Thiếu cấu hình Turso cố định cho ministory');
    let parsed;
    try { parsed=new URL(url); } catch {}
    if (!parsed || !['libsql:','https:'].includes(parsed.protocol) || !parsed.hostname ||
        parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error('Địa chỉ Turso cố định không hợp lệ');
    }
    return {url,authToken};
  }
  const previewUrl=env.TURSO_DATABASE_URL;
  const previewToken=env.TURSO_AUTH_TOKEN;
  if (!previewUrl || (!previewToken && !previewUrl.startsWith('file:'))) {
    throw new Error('Thiếu cấu hình cơ sở dữ liệu ministory');
  }
  return {url:previewUrl, authToken:previewToken};
}
