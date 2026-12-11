import {mkdir, mkdtemp, writeFile, readFile, readdir, cp, rm} from 'node:fs/promises';
import {join, extname, posix} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';

const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
  '.webp':'image/webp', '.avif':'image/avif', '.png':'image/png', '.woff2':'font/woff2',
  '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json', '.ico':'image/x-icon'
};
const esbuild = process.env.ESBUILD || 'esbuild';
const files = new Set(['index.html','sw.js']);
const entry = await readFile('index.html','utf8');
for (const match of entry.matchAll(/(?:src|href)=["'](\/?[\w./-]+)["']/g)) {
  const path = match[1].replace(/^\//,'');
  if (types[extname(path)]) files.add(path);
}

async function collectAssets(directory) {
  for (const item of await readdir(directory,{withFileTypes:true})) {
    const path=posix.join(directory,item.name);
    if (item.isDirectory()) await collectAssets(path);
    else if (types[extname(item.name)] && !item.name.includes('original')) files.add(path);
  }
}
for (const directory of ['images','fonts','vendor','pitch']) await collectAssets(directory);

// Resolve browser imports from actual entrypoints, including dynamic imports.
// Browser modules are served at their original URLs to preserve import.meta.url.
const scratch = await mkdtemp(join(tmpdir(),'bychance-assets-'));
try {
  const graph = join(scratch,'graph.json');
  const entries = [...files].filter(file=>file.endsWith('.js') && !file.startsWith('vendor/'));
  execFileSync(esbuild,[...entries,'--bundle','--format=esm','--platform=browser','--log-level=warning',
    '--outdir='+join(scratch,'entries'),'--metafile='+graph]);
  for (const name of Object.keys(JSON.parse(await readFile(graph,'utf8')).inputs)) {
    if (!types[extname(name)]) throw Error('Unsupported browser asset: '+name);
    files.add(name);
  }
} finally {
  await rm(scratch,{recursive:true,force:true});
}
const assets={};
for (const file of [...files].sort()) {
  assets['/'+file]=[types[extname(file)],(await readFile(file)).toString('base64')];
}
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
try { await cp('.openai/hosting.json','dist/.openai/hosting.json'); }
catch(error) { if(error.code!=='ENOENT') throw error; }
await cp('site-backend/drizzle','dist/drizzle',{recursive:true});
await cp('site-backend/drizzle','drizzle',{recursive:true});
await writeFile('assets.generated.js','export default '+JSON.stringify(assets));
execFileSync(esbuild,['worker.js','--bundle','--format=esm','--target=es2022','--outfile=dist/server/index.js'],{stdio:'inherit'});
console.log('Packaged '+files.size+' browser assets.');
