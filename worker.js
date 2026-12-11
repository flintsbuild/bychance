import assets from './assets.generated.js';
import { handleDirectory } from './site-backend/directory.js';
import { handleApi } from './site-backend/api.js';

// The public installation uses Supabase Auth, PostgreSQL and Realtime.
// A separate deployment can opt into the D1 room simulator for offline rehearsals.
const pitchPages = new Map([['/pitch','/pitch/index.html'],['/pitch/maya','/pitch/maya.html'],['/pitch/leo','/pitch/leo.html']]);
const hostedProject='https://azjrvtxuttsmyutqjldv.supabase.co';
const hostedPublishableKey='sb_publishable_Vy7ZHI40-jxhWRCXooSAJA_uPt6EdbN';
export default {
 async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(path.startsWith('/api/')){
   if(env.BACKEND==='demo')return handleApi(request,env);
   const projectUrl=env.SUPABASE_URL||hostedProject;
   const publicKey=env.SUPABASE_ANON_KEY||hostedPublishableKey;
   if(path.startsWith('/api/directory/'))return handleDirectory(request,env.BUCKET,projectUrl,publicKey);
   if(path!=='/api/config')return new Response('Page not found',{status:404});
   return Response.json({backend:'supabase',directory:Boolean(env.BUCKET),url:env.SUPABASE_URL||hostedProject,key:env.SUPABASE_ANON_KEY||hostedPublishableKey,vapidPublicKey:env.VAPID_PUBLIC_KEY||''},{headers:{'Cache-Control':'no-store'}});
  }
  if(!['HEAD','GET'].includes(request.method))return new Response(null,{status:405});
  const resource=path==='/'?'/index.html':pitchPages.get(path.replace(/\/$/,'')) || path;
  const entry=assets[resource];
  if(!entry)return new Response('Page not found',{status:404});
  const [type,encoded]=entry;
  const content=request.method==='HEAD'?null:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  return new Response(content,{headers:{'Content-Type':type,'Cache-Control':path.startsWith('/images/')||path.startsWith('/fonts/')?'public, max-age=3600':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
 }
};
