export function databaseConfig(env) {
  const url=env.MINISTORY_DATABASE_URL;
  const authToken=env.MINISTORY_DATABASE_AUTH_TOKEN;
  if (url || authToken) {
    if (!url || !authToken) throw new Error('Thiếu cấu hình Turso cố định cho ministory');
    let parsed;
    try { parsed=new URL(url); } catch {}
    if (!parsed || !['libsql:','https:'].includes(parsed.protocol) || !parsed.hostname ||
        parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error('Địa chỉ Turso cố định không hợp lệ');
    }
    return {url,authToken};
  }
  const integrationUrl=env.TURSO_DATABASE_URL;
  const integrationToken=env.TURSO_AUTH_TOKEN;
  if (!integrationUrl || (!integrationToken && !integrationUrl.startsWith('file:'))) {
    throw new Error('Thiếu cấu hình cơ sở dữ liệu ministory');
  }
  return {url:integrationUrl, authToken:integrationToken};
}
