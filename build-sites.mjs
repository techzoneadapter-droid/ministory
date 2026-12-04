import './build.mjs';
import { readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { build } from 'esbuild';
const types={js:'text/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml',txt:'text/plain'};
const assets={};
for(const entry of await readdir('dist',{withFileTypes:true})){
  if(!entry.isFile()) continue;
  const type=types[entry.name.split('.').at(-1)];
  if(type) assets['/'+entry.name]={type:type+'; charset=utf-8',body:await readFile('dist/'+entry.name,'utf-8')};
}
const generated='src/sites-assets.generated.js';
try{
  await writeFile(generated,'export default '+JSON.stringify(assets)+';');
  await build({entryPoints:['src/sites-worker.js'],bundle:true,minify:true,format:'esm',outfile:'dist/server/index.js'});
}finally{await rm(generated,{force:true});}
