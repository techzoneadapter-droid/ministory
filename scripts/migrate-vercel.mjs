import { createClient } from '@libsql/client';
import { readFile } from 'node:fs/promises';
import { databaseConfig } from '../src/vercel-database.js';

const sqlFiles=['drizzle/0000_ministory.sql','drizzle/0001_rate_limits.sql','scripts/vercel-cleanup.sql','drizzle/0002_session_viewed_at.sql'];
const verifyExisting=process.argv.includes('--verify-production-data');
const environment=verifyExisting ? {...process.env,VERCEL_ENV:'production'} : process.env;
const client=createClient(databaseConfig(environment));
try {
  if (verifyExisting) {
    // Verify the known live registrations before any schema writes on this cutover.
    const origins=['https://www.annhien.website','https://www.thefragrancelab.io.vn'];
    const expected=await client.execute({
      sql:'SELECT origin FROM sites WHERE origin IN (?,?)',
      args:origins,
    }).catch(()=>null);
    if (expected?.rows.length!==origins.length) {
      throw new Error('Dừng triển khai: database đã chọn chưa có đủ hai website đang hoạt động');
    }
  }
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
