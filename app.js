import { icon } from './icons.js';
import { mountQuiz } from './quiz.js';
import { mountCall } from './call.js';
import { createDemoAdapter } from './demo-adapter.js';
import { createSupabaseAdapter } from './supabase-adapter.js';
import { mountDeck } from './deck.js';
import { alertMode, enableAlerts, announceChance } from './notifications.js';

const app = document.querySelector('#app');
const query = new URLSearchParams(location.search);
let pair = query.get('pair');
let seat = query.get('seat');
if (!/^[a-zA-Z0-9_-]{12,96}$/.test(pair || '') || !['a','b'].includes(seat)) {
  pair = null; seat = null;
}
const samples = {
  a: { name:'Maya', age:27, location:'Brooklyn, NY', bio:'Weekend ceramicist, morning coffee loyalist. I love the kind of conversation that makes you miss your train.', type:'INFJ', photo:'/images/portrait-1.jpg', interests:['Ceramics','Indie cinema','Coffee'], prompt:'My perfect Sunday', answer:'A bookstore with a resident cat, followed by a long walk with no destination.' },
  b: { name:'Leo', age:28, location:'Brooklyn, NY', bio:'I design things, burn pancakes, and always have a new neighborhood spot to try. Tell me about your latest obsession.', type:'ENTP', photo:'/images/portrait-2.jpg', interests:['Live music','Design','Cooking'], prompt:'A small hill I’ll die on', answer:'The opening act can be the best part of the gig.' }
};
let adapter, config, room, state, subscription, call, deckCleanup, screenKey = '', busy=false;
const buffered=[];
const escape = value => String(value??'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(action,label,style='primary',symbol='')=>'<button class="'+style+'" data-do="'+action+'">'+(symbol?icon(symbol,19):'')+label+'</button>';
const stage=(contents)=>'<section class="stage">'+contents+'</section>';
const card=(title,description,actions='',label='Your connection',extra='')=>stage('<div class="stage-card"><img class="stage-art" alt="" src="/images/dice.webp"><div class="stage-body"><span class="eyebrow">'+icon('sparkle',16)+escape(label)+'</span><h1>'+escape(title)+'</h1><p>'+escape(description)+'</p>'+extra+actions+'</div></div>');
function remember(key,value){try{localStorage.setItem(key,value)}catch{}}
function read(key){try{return localStorage.getItem(key)}catch{return null}}
const sessionKey=()=> 'bc.current.'+(pair?pair+'.'+seat:'discovery');
let toastTimer;
function toast(message){const el=document.querySelector('#toast');el.textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.textContent='',4500)}
function clearCurrent(){subscription?.(); subscription=null;call?.stop();call=null;deckCleanup?.();deckCleanup=null;screenKey='';buffered.length=0;document.body.classList.remove('call-mode')}
function home(){
 app.innerHTML='<div class="shell"><section class="hero"><div class="hero-copy"><span class="eyebrow">'+icon('sparkle',15)+' Serendipitous dating</span><h1>Leave it to<br> <em>chance.</em></h1><p class="hero-lead">Meet through personality, skip the small talk, and take a chance on a three-minute video call.</p><div class="hero-actions">'+btn('quiz','Find my type','primary','sparkle')+btn('demo','Try the demo','secondary','video')+'</div><div class="meta">'+icon('clock',15)+' 10 questions <span aria-hidden="true">·</span> About 2 minutes</div></div><figure class="poster"><img src="/images/dice.webp" alt="Two hand-drawn heart dice tumbling through a lavender sky"><figcaption><span>✦ &nbsp; One match at a time</span><i>Three-minute calls</i></figcaption></figure></section><section id="how" class="how-section"><h2>How it works</h2><div class="steps">'+[
 ['sparkle','Find your type','Ten quick questions uncover the personality behind your profile.'],['cards','Meet your match','Discover one person at a time. A mutual like opens a connection.'],['video','Catch your chance','When the invite lands, you have three minutes to meet face to face.']
 ].map(([i,t,p])=>'<article class="step"><div class="step-heading"><span class="icon-tile">'+icon(i,24)+'</span><h3>'+t+'</h3></div><p>'+p+'</p></article>').join('')+'</div></section></div>';
}
function linkFor(role){const u=new URL('/',location.origin);u.searchParams.set('pair',pair);u.searchParams.set('seat',role);return u.href}
function freshDemo(){const id=crypto.randomUUID().replaceAll('-','');location.assign('/?pair='+id+'&seat=a')}
function lobby(){
 const p=samples[seat];
 app.innerHTML=stage('<div class="stage-top"><span class="eyebrow">'+icon('users',17)+' Two-person demo</span>'+btn('new','New room','text-btn')+'</div><article class="stage-card"><img class="stage-art" src="/images/dice.webp" alt=""><div class="stage-body"><h1>Your seat is ready.</h1><p>Play as '+p.name+' or build your own profile. Give your partner the other seat to match and meet.</p><div class="demo-select"><img src="'+p.photo+'" alt=""><div><strong>'+p.name+', '+p.age+'</strong><small>'+p.type+' · '+p.location+' · Demo profile</small></div></div>'+btn('sample','Continue as '+p.name,'primary','cards')+btn('quiz','Take the personality quiz','secondary','sparkle')+btn('invite','Copy partner link','text-btn small-link','link')+'</div></article>');
}
function quiz(){
 clearCurrent();app.innerHTML=stage('<div id="quiz"></div>');window.scrollTo(0,0);
 mountQuiz(document.querySelector('#quiz'),{initialProfile:pair?samples[seat]:{},onCancel:()=>pair?lobby():home(),onComplete:begin});
}
async function getAdapter(){
 if(adapter) return adapter;
 const resp=await fetch('/api/config'+(pair?'?pair='+encodeURIComponent(pair):''),{cache:'no-store'});
 if(!resp.ok) throw Error('Could not connect. Please try again.');
 config=await resp.json();
 adapter=config.backend==='supabase'||(!config.backend&&config.url&&config.key)
  ? await createSupabaseAdapter({url:config.url,key:config.key,sessionKey:pair?pair+'-'+seat:'discovery',rememberSession:true})
  : await createDemoAdapter();
 return adapter;
}
async function begin(profile){
 const db=await getAdapter();
 const code=pair?await db.enterPair(pair,seat,profile):await db.findMatch(profile);
 await watch(code);
}
async function watch(code){
 clearCurrent();room=code;
 const snapshot=await adapter.state(code);remember(sessionKey(),code);render(snapshot);
 subscription=adapter.subscribe(code,render,payload=>{if(call) void call.signal(payload);else if(buffered.length<150) buffered.push(payload)});
}
function showMyProfile(){
 const p=state?.me;
 if(!p)return;
 const modal=document.createElement('dialog');modal.className='my-profile';
 const details=[p.bio,p.interests?.join(' · '),p.prompt,p.answer].filter(Boolean);
 modal.innerHTML='<form method="dialog"><button class="secondary" aria-label="Close profile">Close</button></form><div class="profile-heading"><span class="profile-type">'+escape(p.type)+'</span><h2>'+escape(p.name)+', '+escape(p.age)+'</h2><span>'+escape(p.location)+'</span></div>'+details.map(line=>'<p>'+escape(line)+'</p>').join('');
 if(p.photo && (/^\/images\/[a-z0-9._-]+$/i.test(p.photo)||/^data:image\/jpeg;base64,/.test(p.photo))){const photo=new Image();photo.className='self-photo';photo.src=p.photo;photo.alt='Your profile photo';modal.prepend(photo)}
 document.body.append(modal);modal.addEventListener('close',()=>modal.remove(),{once:true});modal.showModal();
}
function invite(){
 const url=linkFor(seat==='a'?'b':'a');
 const show=()=>{const el=document.querySelector('.stage-body')||document.querySelector('.stage');if(!el)return;let field=el.querySelector('.invite-box');if(!field){field=document.createElement('div');field.className='invite-box';el.append(field)}field.textContent=url;};
 if(navigator.clipboard)navigator.clipboard.writeText(url).then(()=>toast('Partner link copied.'),show);else show();
}
function waiting(){
 const desc=pair?'Once your partner enters the other seat, their profile will appear here.':'We’ll show you one person from the waiting pool, chosen by personality fit. Keep this page open.';
 app.innerHTML=card('A little anticipation.',desc,pair?btn('invite','Copy partner link','primary','link'):'','Waiting for an introduction');
}
function deck(s){
 app.innerHTML=stage('<div class="stage-top"><span class="eyebrow">'+icon('cards',16)+' Discover</span>'+btn('self','My profile','text-btn')+'</div><div id="deck"></div>');
 deckCleanup=mountDeck(document.querySelector('#deck'),{me:s.me,peer:s.peer,seat:seat||'single',pair:pair||s.room,onPeerSwipe:liked=>perform(()=>adapter.swipe(room,liked)),onWaiting:waiting});
}
function restoreDemoDetails(profile){
 if(!pair||!profile)return profile;
 const original=Object.values(samples).find(p=>p.name===profile.name && p.type===profile.type && p.photo===profile.photo && p.bio===profile.bio);
 if(!original)return profile;
 return {...profile,interests:profile.interests?.length?profile.interests:original.interests,prompt:profile.prompt||original.prompt,answer:profile.answer||original.answer};
}
function render(s){
 s={...s,me:restoreDemoDetails(s.me),peer:restoreDemoDetails(s.peer)};
 state=s;
 const k=[s.phase,s.me.id,s.peer?.id||'',s.mySwipe,s.attempt,s.callEndsAt].join('|');
 if(k===screenKey)return;
 screenKey=k;deckCleanup?.();deckCleanup=null;
 if(s.phase!=='calling'&&call){call.stop();call=null}
 document.body.classList.toggle('call-mode',s.phase==='calling');
 const peer=s.peer?.name||'your match';
 if(s.phase==='waiting' || (s.phase==='discover'&&s.mySwipe===null)){if(pair||s.peer)deck(s);else waiting();return}
 if(s.phase==='discover'){app.innerHTML=card('Like sent.','You’ll find out here if '+peer+' likes you back.','', 'Your introduction');return}
 if(s.phase==='matched'){
  const remaining=3-s.attempt;
  const help=config?.vapidPublicKey?'Enable alerts to receive the next invitation.':'Keep this room open to receive the next invitation.';
  const mode=alertMode();
  const alerts=mode==='off'?btn('alerts','Enable chance alerts','secondary','clock'):mode==='on'?'<div class="meta">'+icon('clock',15)+' Chance alerts enabled</div>':'';
  app.innerHTML=card('It’s a match!',peer+' likes you too. A surprise invitation will give you both a chance to meet.',(pair?btn('trigger','Open a demo chance','primary','video'):'')+alerts,'Mutual connection','<div class="call-chance">'+Array.from({length:3},(_,i)=>'<i class="'+(i<remaining?'active':'')+'"></i>').join('')+'</div><p class="muted">'+remaining+' chance'+(remaining===1?'':'s')+' left. '+help+'</p>');return;
 }
 if(s.phase==='ringing'){
  app.innerHTML=card('Now’s your chance.',peer+' has the same invitation. Join before the window closes to meet for three minutes.',btn('join','Join video call','primary','video'),'Chance '+s.attempt+' of 3','<div class="meta">'+icon('clock',16)+' <span data-deadline></span></div>');updateClock();void announceChance(s);return;
 }
 if(s.phase==='connecting'){app.innerHTML=card('You’re here.', 'Waiting for '+peer+' to join. Your three minutes start when you’re both here.',btn('leave','Leave waiting room','secondary'),'Joining the call','<div class="meta">'+icon('clock',16)+' <span data-deadline></span></div>');updateClock();return}
 if(s.phase==='calling'){
  app.innerHTML=stage('<div id="call"></div>');
  call=mountCall(document.querySelector('#call'),{adapter,code:room,callId:room+'-'+s.attempt,selfId:s.me.id,peerId:s.peer.id,peerName:peer,endsAt:s.callEndsAt,iceServers:config?.iceServers||undefined,onEnd:()=>perform(()=>adapter.leaveCall(room))});
  for(const msg of buffered.splice(0))void call.signal(msg);
  return;
 }
 const endings={passed:['Paths diverged.','This introduction is complete.'],ended:['Time flew.','Your three-minute encounter with '+peer+' has ended.'],closed:['The moment passed.','All three invitations have expired. This connection is now closed.']};
 const end=endings[s.phase]||['Connection closed.','This encounter is complete.'];
 app.innerHTML=card(end[0],end[1],pair?btn('new','Start a fresh demo','primary','cards'):btn('next','Meet someone new','primary','cards'),'Connection complete');
}
function updateClock(){const el=document.querySelector('[data-deadline]');if(el&&state?.expiresAt)el.textContent=Math.max(0,Math.ceil((state.expiresAt-Date.now())/1000))+'s to join'}
setInterval(updateClock,500);
async function perform(action){
 if(busy)return;
 busy=true;const buttons=[...app.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
 try {const next=await action();if(next?.phase)render(next)}
 catch(e){toast(e.message||'Could not update the room. Try again.');if(room&&adapter)try{render(await adapter.state(room))}catch{}}
 finally{busy=false;buttons.forEach(b=>b.disabled=false)}
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-do]');if(!b)return;
 const a=b.dataset.do;
 if(a==='self')showMyProfile();
 else if(a==='quiz')quiz();
 else if(a==='new'||a==='demo')freshDemo();
 else if(a==='sample')void perform(()=>begin(samples[seat]));
 else if(a==='invite')invite();
 else if(a==='trigger')void perform(()=>adapter.triggerChance(room));
 else if(a==='join')void perform(()=>adapter.joinCall(room));
 else if(a==='leave')void perform(()=>adapter.leaveCall(room));
 else if(a==='next')void perform(()=>begin(state.me));
 else if(a==='alerts')void perform(async()=>{const enabled=await enableAlerts(config?.vapidPublicKey?{vapidPublicKey:config.vapidPublicKey,adapter,room}:undefined);screenKey='';render(state);toast(enabled==='on'?'Chance alerts enabled.':'Check your browser’s notification settings.')});
});
document.querySelector('.howlink').addEventListener('click',e=>{if(!document.querySelector('#how')){e.preventDefault();location.assign('/#how')}});
async function start(){
 if(pair)lobby();else home();
 const saved=read(sessionKey());
 if(saved&&!location.hash)try{await getAdapter();await watch(saved)}catch{if(pair)lobby();else home()}
}
void start();
