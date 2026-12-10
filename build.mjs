import {mkdir,writeFile,readFile,cp,readdir} from 'node:fs/promises';
import {extname} from 'node:path';
import {execFileSync} from 'node:child_process';

const names=['index.html','app.js','styles.css','favicon.svg','icons.js','quiz.js','quiz.css','deck.js','deck.css','call.js','call.css','notifications.js','sw.js','app.webmanifest','supabase-adapter.js','demo-adapter.js'];
for (const dir of ['fonts','images','vendor']) for(const item of await readdir(dir)){
 if(!item.endsWith('.txt')&&!item.includes('original')&&!item.endsWith('.LICENSE')) names.push(dir+'/'+item);
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const assets={};
for(const name of names){
 const type=mime[extname(name)]; if(!type)throw Error('Missing media type '+name);
 assets['/'+name]=[type,(await readFile(name)).toString('base64')];
}
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
try { await cp('.openai/hosting.json','dist/.openai/hosting.json'); } catch(error) { if(error.code !== 'ENOENT') throw error; }
await cp('site-backend/drizzle','dist/drizzle',{recursive:true});await cp('site-backend/drizzle','drizzle',{recursive:true});
await writeFile('assets.generated.js','export default '+JSON.stringify(assets));
execFileSync(process.env.ESBUILD||'esbuild',['worker.js','--bundle','--format=esm','--target=es2022','--outfile=dist/server/index.js'],{stdio:'inherit'});
