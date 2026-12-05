import { createClient } from '@libsql/client';
import { readFile } from 'node:fs/promises';
import { databaseConfig } from '../src/vercel-database.js';

const sqlFiles=['drizzle/0000_ministory.sql','drizzle/0001_rate_limits.sql','scripts/vercel-cleanup.sql'];
const client=createClient(databaseConfig(process.env));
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
