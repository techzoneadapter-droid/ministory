import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });
await cp('node_modules/rrweb/dist/style.css','dist/replay.css');
const shared = { bundle:true,minify:true,outdir:'dist',legalComments:'linked' };
await Promise.all([
  build({...shared,entryPoints:{tracker:'src/tracker.js'},format:'iife'}),
  build({...shared,entryPoints:{app:'src/app.js'},format:'esm',splitting:true}),
]);

const types = [
  ['vietnamese','U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'],
  ['latin','U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD']
];
const faces=await Promise.all(types.map(async ([subset,range])=>{
  const font=await readFile('node_modules/@fontsource-variable/inter/files/inter-'+subset+'-wght-normal.woff2');
  return '@font-face{font-family:Inter;font-weight:100 900;font-style:normal;font-display:swap;src:url(data:font/woff2;base64,'+font.toString('base64')+') format("woff2");unicode-range:'+range+'}';
}));
await writeFile('dist/app.css',faces.join('\n')+'\n'+await readFile('public/app.css','utf8'));
