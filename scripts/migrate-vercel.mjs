import { createClient } from '@libsql/client';
import { readFile } from 'node:fs/promises';

const sqlFiles=['drizzle/0000_ministory.sql','drizzle/0001_rate_limits.sql','scripts/vercel-cleanup.sql'];
const {TURSO_DATABASE_URL,TURSO_AUTH_TOKEN}=process.env;
if (!TURSO_DATABASE_URL || (!TURSO_AUTH_TOKEN && !TURSO_DATABASE_URL.startsWith('file:'))) {
  throw new Error('Thiếu TURSO_DATABASE_URL hoặc TURSO_AUTH_TOKEN');
}
const client=createClient({url:TURSO_DATABASE_URL,authToken:TURSO_AUTH_TOKEN});
try {
  await client.execute('CREATE TABLE IF NOT EXISTS vercel_migrations (name TEXT PRIMARY KEY)');
  const applied=new Set((await client.execute('SELECT name FROM vercel_migrations')).rows.map(row=>row.name));
  for (const name of sqlFiles) {
    if (applied.has(name)) continue;
    const content=await readFile(new URL('../'+name,import.meta.url),'utf8');
    const steps=content.split('--> statement-breakpoint').map(value=>value.trim()).filter(Boolean);
    await client.batch([...steps,{sql:'INSERT INTO vercel_migrations VALUES (?)',args:[name]}],'write');
    console.log('Đã áp dụng '+name);
  }
}finally{client.close();}
