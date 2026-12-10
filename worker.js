import assets from './assets.generated.js';
import {handleApi} from './site-backend/api.js';
export default {
 async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(path.startsWith('/api/'))return handleApi(request,env);
  if(!['HEAD','GET'].includes(request.method))return new Response(null,{status:405});
  const entry=assets[path==='/'?'/index.html':path];
  if(!entry)return new Response('Page not found',{status:404});
  const [type,encoded]=entry;
  const content=request.method==='HEAD'?null:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  return new Response(content,{headers:{'Content-Type':type,'Cache-Control':path.startsWith('/images/')||path.startsWith('/fonts/')?'public, max-age=3600':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
 }
};
