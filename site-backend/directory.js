// Profiles and bilateral decisions stay inside a private R2 bucket. This small
// event directory uses one versioned index, so two simultaneous likes commit a
// single mutual-match key before either client receives it.
import { compatibility } from '../quiz.js';
import { fitsPreference } from '../preferences.js';

const INDEX = 'directory/v1/index';
const PROFILE_PREFIX = 'directory/v1/profiles/';
const PAGE_SIZE = 8;

function fail(status, message) { throw Object.assign(new Error(message), {status}); }
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

function card(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail(400, "Finish your profile first.");
  const age = Number(input.age);
  if (!text(input.name, 35) || !Number.isInteger(age) || age < 18 || age > 120 ||
      !/^[IE][NS][FT][JP]$/.test(input.type || '')) fail(400, 'Finish your adult profile and personality quiz first.');
  const photos = [...new Set([input.photo, ...(Array.isArray(input.photos) ? input.photos : [])].filter(Boolean))].slice(0,3);
  for (const image of photos) {
    const local = typeof image === 'string' && /^\/images\/(?:[\w-]+\/)*[\w-]+\.(?:jpg|jpeg|webp|png)$/i.test(image);
    const upload = typeof image === 'string' && image.length <= 300_000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(image);
    if (!local && !upload) fail(400, 'Please choose smaller profile photos.');
  }
  return {
    name:text(input.name,35), handle:text(input.handle,24), age, type:input.type,
    gender:['man','woman','nonbinary'].includes(input.gender) ? input.gender : '',
    showMe:['men','women','everyone'].includes(input.showMe) ? input.showMe : '',
    location:text(input.location,60), bio:text(input.bio,320),
    prompt:text(input.prompt,100), answer:text(input.answer,240),
    interests:(Array.isArray(input.interests) ? input.interests : []).slice(0,6).map(v=>text(v,32)).filter(Boolean),
    photo:photos[0] || '', photos
  };
}

async function digest(value) {
  const result = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(result), b=>b.toString(16).padStart(2,'0')).join('');
}

async function member(request, url, key) {
  const bearer = request.headers.get('Authorization') || '';
  if (!/^Bearer [A-Za-z0-9._-]{50,8192}$/.test(bearer)) fail(401,'Sign in to see people and matches.');
  const response = await fetch(url.replace(/\/$/,'')+'/auth/v1/user',{headers:{apikey:key,Authorization:bearer}});
  if (!response.ok) fail(response.status >= 500 ? 503 : 401,'Please sign in again to load your profile.');
  const {id} = await response.json();
  if (!id || typeof id !== 'string') fail(401,'Sign in to continue.');
  // Never expose the managed account ID to candidates.
  return digest('by-chance-public-profile:'+id);
}

async function readIndex(bucket) {
  const object = await bucket.get(INDEX);
  return {etag:object?.etag, state:object ? await object.json() : {people:{}, pairs:{}}};
}

async function change(bucket, mutate) {
  for (let attempt=0; attempt<12; attempt++) {
    const {etag,state} = await readIndex(bucket);
    const result = mutate(state);
    if (!result.changed) return result.value;
    const onlyIf = etag ? {etagMatches:etag} : {etagDoesNotMatch:'*'};
    try {
      if (await bucket.put(INDEX,JSON.stringify(state),{onlyIf})) return result.value;
    } catch (error) {
      // A busy object can return a transient write throttle as well as a
      // failed precondition. Always reread before retrying a decision.
      if (!/429|throttl|too many requests|precondition/i.test(String(error))) throw error;
    }
    await new Promise(resolve=>setTimeout(resolve, Math.min(800,60*2**attempt) + Math.random()*80));
  }
  fail(503,'More people are joining. Please try once more.');
}

async function getCard(bucket, id, ref) {
  const object = await bucket.get(PROFILE_PREFIX+id+'/'+ref);
  if (!object) fail(503,'This profile is updating. Try again in a moment.');
  const profile=await object.json();
  // The service applies discovery preferences; only the profile itself is shared.
  delete profile.showMe;
  delete profile.type;
  return {...profile,id};
}

const pairId = (a,b) => a<b ? a+':'+b : b+':'+a;
function mutuallyEligible(me, other) {
  return fitsPreference(me,other) && fitsPreference(other,me);
}

function choose(state, me, peer, liked) {
  if (me === peer || !state.people[me] || !state.people[peer]) fail(404,'This profile is unavailable.');
  const id = pairId(me,peer);
  if (!state.pairs[id]?.key && !mutuallyEligible(state.people[me],state.people[peer])) {
    fail(409,'This profile no longer fits your discovery preferences.');
  }
  const pair = state.pairs[id] ||= {lowVote:null, highVote:null};
  const field = me < peer ? 'lowVote' : 'highVote';
  const changed = pair[field] === null;
  if (changed) pair[field] = liked;
  if (pair[field] !== liked) fail(409,'Your choice has already been saved.');
  if (pair.lowVote && pair.highVote && !pair.key) {
    pair.key = crypto.randomUUID().replaceAll('-','');
    pair.since = Date.now();
  }
  return {changed, value:{key:pair.key, seat:me<peer?'a':'b', ref:state.people[peer].ref}};
}

async function directoryAction(request, bucket, account, path, origin) {
  const url = new URL(request.url);
  const body = async () => {
    if (request.headers.get('origin') && request.headers.get('origin') !== origin) fail(403,'Open the app to update your profile.');
    if (Number(request.headers.get('content-length')) > 1_600_000) fail(413,'Please choose smaller photos.');
    const blob = await request.blob();
    if (blob.size > 1_600_000) fail(413,'Please choose smaller photos.');
    try { return JSON.parse(await blob.text()); } catch { fail(400,'Invalid request.'); }
  };
  if (request.method === 'POST' && path === 'profile') {
    const profile = card((await body()).profile);
    const encoded = JSON.stringify(profile);
    const ref = await digest(encoded);
    const known = (await readIndex(bucket)).state.people[account];
    if (known?.ref === ref) return {id:account};
    await bucket.put(PROFILE_PREFIX+account+'/'+ref,encoded);
    await change(bucket, state => {
      const current=state.people[account];
      state.people[account]={ref,type:profile.type,gender:profile.gender,showMe:profile.showMe,since:current?.since || Date.now()};
      return {changed:current?.ref!==ref};
    });
    return {id:account};
  }
  if (request.method === 'DELETE' && path === 'profile') {
    // Removing the directory entry immediately removes it from candidate and
    // match lists; no other account's choices or profiles are returned.
    await change(bucket,state=>{
      const existed=Boolean(state.people[account]);
      delete state.people[account];
      for (const id of Object.keys(state.pairs)) if (id.split(':').includes(account)) delete state.pairs[id];
      return {changed:existed};
    });
    let cursor;
    do {
      const objects=await bucket.list({prefix:PROFILE_PREFIX+account+'/',cursor});
      if (objects.objects.length) await bucket.delete(objects.objects.map(row=>row.key));
      cursor=objects.truncated?objects.cursor:undefined;
    } while (cursor);
    return {removed:true};
  }
  if (request.method === 'POST' && path === 'decision') {
    const {peerId,liked}=await body();
    if (!/^[0-9a-f]{64}$/.test(peerId) || typeof liked !== 'boolean') fail(400,'Choose a profile and a decision.');
    const result=await change(bucket,state=>choose(state,account,peerId,liked));
    const match=result.key ? {key:result.key,seat:result.seat,peer:await getCard(bucket,peerId,result.ref)} : null;
    return {matched:Boolean(match),match};
  }
  if (request.method !== 'GET') fail(405,'Method not supported.');
  const {state} = await readIndex(bucket);
  const me=state.people[account];
  if (!me) return path==='matches'?{items:[],next:null}:path==='candidates'?{items:[]}:fail(404,'Unknown endpoint.');
  if (path === 'candidates') {
    const ids=Object.keys(state.people).filter(id=>{
      if(id===account || !mutuallyEligible(me,state.people[id])) return false;
      const decision=state.pairs[pairId(account,id)];
      // A one-sided like or pass is private. Show the same candidate set
      // regardless of their verdict until this person makes their own choice.
      return !decision || decision[account<id?'lowVote':'highVote']===null;
    });
    ids.sort((a,b)=>compatibility(me.type,state.people[b].type)-compatibility(me.type,state.people[a].type) ||
      state.people[a].since-state.people[b].since || a.localeCompare(b));
    return {items:await Promise.all(ids.slice(0,PAGE_SIZE).map(id=>getCard(bucket,id,state.people[id].ref)))};
  }
  if (path === 'matches') {
    const all=Object.entries(state.pairs).filter(([id,p])=>p.key && id.split(':').includes(account))
      .sort((a,b)=>b[1].since-a[1].since || a[0].localeCompare(b[0]));
    const cursor=url.searchParams.get('after');
    const start=cursor?all.findIndex(([,pair])=>pair.key===cursor)+1:0;
    const slice=all.slice(start,start+PAGE_SIZE);
    return {items:await Promise.all(slice.map(async ([id,pair])=>{
      const [a,b]=id.split(':');
      const peer=account===a?b:a;
      return {key:pair.key,seat:account===a?'a':'b',peer:await getCard(bucket,peer,state.people[peer].ref)};
    })),next:start+slice.length<all.length?slice.at(-1)[1].key:null};
  }
  fail(404,'Unknown endpoint.');
}

export async function handleDirectory(request, bucket, projectUrl, publishableKey) {
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  try {
    if (!bucket) fail(503,'Discovery is temporarily unavailable.');
    const account=await member(request,projectUrl,publishableKey);
    const url=new URL(request.url);
    const result=await directoryAction(request,bucket,account,url.pathname.slice('/api/directory/'.length),url.origin);
    return Response.json(result,{headers});
  } catch(error) {
    const status=error.status || 503;
    if (!error.status) console.error('Directory unavailable:',error.name);
    return Response.json({error:error.status?error.message:'Discovery could not be loaded. Try again shortly.'},{status,headers});
  }
}
