import {icon} from './icons.js';
import {mountOnboarding, mountProfileEditor, mountDemoProfileSetup} from './onboarding.js';
import {mountFeed, getFeedMatches} from './feed.js';
import {createAccountStore, saveDemoSeat} from './accounts.js';
import {getDemoPersona} from './demo-personas.js';
import {createSupabaseAdapter} from './supabase-adapter.js';
import {createDemoAdapter} from './demo-adapter.js';
import {createDirectory} from './directory.js';
import {mountCall} from './call.js';
import {alertMode, enableAlerts, announceChance} from './notifications.js';

const app = document.querySelector('#app');
const phone = document.querySelector('#phone');
const nav = document.querySelector('#tabs');
const notice = document.querySelector('#notice');
const header = document.querySelector('#header-action');
const params = new URLSearchParams(location.search);
const seat = params.get('seat');
const pair = ['a','b'].includes(seat) && /^[a-zA-Z0-9_-]{12,96}$/.test(params.get('pair') || '') ? params.get('pair') : null;
// Demo roles use their own accounts and rooms even on a browser with a personal profile.
const sessionKey = pair ? 'seeded:'+pair+'-'+seat : 'discovery';
const privateRoomKey = pair ? 'cast2_'+pair : null;
const rooms = new Map();
const directoryRooms = new Map();
const activePhases = new Set(['matched','ringing','connecting','calling']);
const terminalPhases = new Set(['closed','ended','passed']);
const tabs = { swipe:['Swipe','cards'], matches:['Matches','heart'], profile:['Your Profile','users'] };
let config, store, account, backend, directory, feed, cleanupPage, call, modal;
let tab='swipe', candidates=[], pendingMatches=[], eligibleRoom=null, directoryBusy=false;
let directoryTimer, toastTimer, callRoom=null, roomProblem='';

function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function photoUrl(photo) {
  if (typeof photo !== 'string') return '';
  return /^\/images\/[a-zA-Z\d/_.-]+$/.test(photo) || /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(photo) ? photo : '';
}
function portrait(person, cls='avatar-round') {
  const src=photoUrl(person?.photo || person?.photos?.[0]);
  return src ? '<img class="'+cls+'" src="'+html(src)+'" alt="">' : '<span aria-hidden="true" class="'+cls+' no-profile-pic">'+html((person?.name||'♡').slice(0,1))+'</span>';
}
function button(action,label,cls='primary',symbol='') {
  return '<button type="button" class="'+cls+'" data-action="'+action+'">'+(symbol ? icon(symbol,17) : '')+html(label)+'</button>';
}
function toast(message) {
  const out=document.querySelector('#toast');out.textContent=message;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>out.textContent='',4500);
}
function modalClose(){if(modal){modal.close();modal.remove();modal=null}}
function openModal(content,key=''){
  modalClose();modal=document.createElement('dialog');modal.className='match-modal';modal.dataset.key=key;
  modal.innerHTML='<div class="ui-panel"><button type="button" class="modal-close" data-action="close" aria-label="Close">'+icon('close',18)+'</button>'+content+'</div>';
  modal.addEventListener('click',event=>{if(event.target===modal)modalClose()});
  modal.addEventListener('close',event=>{const target=event.currentTarget;if(modal===target)modal=null;target.remove()},{once:true});
  document.body.append(modal);modal.showModal();
}
function scope(){return account.id+':'+(pair ? pair+':'+seat : 'public')}
function heading(title,right=''){return '<div class="tab-heading"><h1>'+html(title)+'</h1>'+right+'</div>'}
function activeRoomRows(){
  return [...rooms.values()].filter(r=>r.state?.peer && (activePhases.has(r.state.phase)||['ended','closed'].includes(r.state.phase)));
}
function syncNav(){
  const count=activeRoomRows().filter(r=>activePhases.has(r.state.phase)).length+getFeedMatches(scope(),account.profile).length;
  nav.innerHTML=Object.entries(tabs).map(([id,[label,symbol]])=>'<button type="button" data-tab="'+id+'"'+(tab===id?' aria-current="page"':'')+'><span class="tab-icon">'+icon(symbol,22)+(id==='matches'&&count?'<b class="count">'+Math.min(99,count)+'</b>':'')+'</span>'+label+'</button>').join('');
}
function updateHeader(){
  const firstName=account.profile.name.split(' ')[0];
  const identity=pair?'<span class="seeded-name">'+html(firstName)+'</span>':'';
  const inviteButton=pair?'<button type="button" class="invite-icon" data-action="invite" aria-label="Copy partner link" title="Copy partner link">'+icon('link',17)+'</button>':'';
  header.innerHTML=inviteButton+'<button class="avatar-button" data-tab="profile" aria-label="Your Profile">'+identity+portrait(account.profile,'nav-photo')+'</button>';
}
function drawNotice(){
  const live=[...rooms.values()].find(r=>r.state?.phase==='ringing');
  if(live){
    notice.innerHTML='<div class="chance-notice"><p><strong>Your chance is here.</strong><br>'+html(live.state.peer.name)+' has the same call invitation.</p><button data-room="'+html(live.code)+'">View invite</button></div>';
  }else if(roomProblem){
    notice.innerHTML='<div class="chance-notice"><p>'+html(roomProblem)+'</p>'+button('retry-live','Retry','pale-pill')+'</div>';
  }else notice.replaceChildren();
}
function clearPage(){
  feed?.();feed=null;cleanupPage?.();cleanupPage=null;
}
function openTab(next){
  if(!account?.profile || !tabs[next] || call)return;
  clearPage();modalClose();tab=next;syncNav();window.scrollTo(0,0);
  if(next==='swipe')showSwipe();else if(next==='matches')showMatches();else showProfile();
}
function currentPeer(){
  const s=rooms.get(eligibleRoom)?.state;
  return s?.phase==='discover' && s.mySwipe===null ? s.peer : null;
}
function updateFeed(){
  if(!feed)return;
  feed.setPeer?.(currentPeer(),null);
  feed.setCandidates?.(candidates);
}
function showSwipe(){
  app.innerHTML=heading('Swipe')+'<div id="feed"></div>';
  feed=mountFeed(app.querySelector('#feed'),{
    me:account.profile,peer:currentPeer(),candidates,scope:scope(),
    onPeerSwipe:swipeReal,
    onSampleMatch:person=>{toast('Demo match with '+person.name+'. See Matches.');syncNav()},
  });
  updateFeed();
}
async function swipeReal(liked,person){
  if(directory){
    const result=await directory.decide(person.id,liked);
    candidates=candidates.filter(p=>p.id!==person.id);
    if(result.matched&&result.match)await attachMutual(result.match);
    void refreshDirectory();
    return;
  }
  const active=rooms.get(eligibleRoom);
  if(!active || active.state?.peer?.id!==person.id)throw Error('This introduction has changed. Try the next profile.');
  acceptSnapshot(active,await backend.swipe(active.code,liked));
}
function matchStatus(phase){
  return {matched:'Waiting for a chance',ringing:'Invitation open',connecting:'Waiting for your match',calling:'On the call',closed:'Three chances missed',ended:'Call finished',waiting:'Matched',discover:'Matched'}[phase]||'Matched';
}
function row(person,attribute,status,badge,live=false){
  return '<button class="match-item" '+attribute+'><span class="match-head">'+portrait(person)+'<span><span class="match-name">'+html(person.name)+', '+html(person.age)+'</span><span class="match-sub">'+html(status)+'</span></span><span class="match-badge'+(live?' live':'')+'">'+html(badge)+'</span></span></button>';
}
function showMatches(){
  const samples=getFeedMatches(scope(),account.profile);
  const actual=activeRoomRows().sort((a,b)=>Number(b.state.phase==='ringing')-Number(a.state.phase==='ringing'));
  const warming=pendingMatches.filter(m=>!actual.some(r=>r.key===m.key));
  let body='';
  if(actual.length||warming.length){
    body+='<div class="matches-list">'+actual.map(r=>row(r.state.peer,'data-room="'+html(r.code)+'"',matchStatus(r.state.phase),r.state.phase==='ringing'?'Join':'View',r.state.phase==='ringing')).join('')+
      warming.map(m=>row(m.peer,'data-mutual="'+html(m.key)+'"','Waiting for a chance','View')).join('')+'</div>';
  }
  if(samples.length){
    body+='<h2 class="group-title">Demo matches</h2><div class="matches-list">'+samples.map(p=>row(p,'data-sample="'+html(p.id)+'"',p.location,'Demo')).join('')+'</div>';
  }
  if(!body){
    body='<section class="ui-panel empty-panel"><span class="empty-art">'+icon('heart',30)+'</span><h2>Your matches go here.</h2><p>When you both like each other, you’ll get a chance to meet on a three-minute video call.</p>'+button('swipe','Start swiping','primary','cards')+'</section>';
  }
  app.innerHTML=heading('Matches')+body;
}
function showProfile(){
  const p=account.profile;
  const photos=(p.photos?.length?p.photos:[p.photo]).map(photoUrl).filter(Boolean);
  const identity='<article class="profile-identity">'+portrait(p,'profile-cover')+'<div class="details"><h2>'+html(p.name)+', '+html(p.age)+'</h2><div class="meta">'+(p.handle?'@'+html(p.handle)+' &nbsp;·&nbsp; ':'')+icon('pin',15)+html(p.location)+'</div>'+
    button('edit','Edit profile','primary')+'</div></article>';
  const about='<section class="profile-section"><h2>About me</h2><p>'+html(p.bio)+'</p><div class="interest-list">'+(p.interests||[]).map(i=>'<span>'+html(i)+'</span>').join('')+'</div></section>';
  const prompt=p.prompt&&p.answer?'<section class="profile-section"><p class="question">'+html(p.prompt)+'</p><p>'+html(p.answer)+'</p></section>':'';
  const gallery=photos.length?'<section class="profile-section"><h2>My photos</h2><div class="photos-list">'+photos.map((src,i)=>'<img src="'+html(src)+'" alt="Profile photo '+(i+1)+'">').join('')+'</div></section>':'';
  const accountInfo=pair?'Fictional profile for this two-phone demo':account.isGuest?'Guest account on this browser':account.email||'Signed in';
  const preference={men:'Men',women:'Women',everyone:'Everyone'}[p.showMe];
  const discovery=preference?'<section class="profile-section"><h2>Discovery</h2><p>Show me: '+html(preference)+'</p></section>':'';
  const accountActions=(pair?button('invite','Copy partner link','secondary','link'):'')+button('new','New two-phone demo','secondary','video')+(!account.isGuest?button('signout','Sign out','secondary'):'');
  app.innerHTML=heading('Your Profile')+identity+about+prompt+gallery+discovery+
    '<section class="profile-section"><h2>Account</h2><p>'+html(accountInfo)+'</p><div class="btn-row">'+accountActions+'</div></section>';
}
function editProfile(){
  clearPage();
  cleanupPage=mountProfileEditor(app,{profile:account.profile,lockPreferences:Boolean(pair),onCancel:()=>openTab('profile'),onSave:async profile=>{
    account=await store.saveProfile(profile);updateHeader();openTab('profile');toast('Profile saved.');
    if(directory)await directory.publish(profile);
    for(const entry of rooms.values())if(entry.key&&entry.seat&&!terminalPhases.has(entry.state?.phase))await backend.enterPair(entry.key,entry.seat,profile);
  }});
}
function showRoom(code){
  const r=rooms.get(code),s=r?.state;if(!s?.peer)return;
  const name=s.peer.name;
  let contents='';
  if(s.phase==='ringing')contents='<h2>Meet '+html(name)+' now?</h2><p>Join before this invitation expires. Your three minutes start when both of you arrive.</p><p class="room-counter" data-until="'+s.expiresAt+'"></p>'+button('join','Join video call','primary','video');
  else if(s.phase==='connecting')contents='<h2>You’re ready.</h2><p>Waiting for '+html(name)+' to join.</p><p class="room-counter" data-until="'+s.expiresAt+'"></p>'+button('leave','Leave waiting room','secondary');
  else if(['closed','ended'].includes(s.phase))contents='<h2>'+html(name)+'</h2><p>'+html(matchStatus(s.phase))+'. This connection is complete.</p>';
  else {
    contents='<h2>You and '+html(name)+'</h2><p>You both liked each other. Keep swiping. You’ll both see an invitation when a chance opens.</p><div class="pale-pill">'+Math.max(0,3-s.attempt)+' chances left</div>';
    if(pair&&s.phase==='matched')contents+=button('trigger','Open a demo chance','primary','video');
    if(alertMode()==='off')contents+=button('alerts','Enable chance alerts','secondary','clock');
    if(!config.vapidPublicKey)contents+='<p class="muted">Keep By Chance open for live invitations.</p>';
  }
  openModal(portrait(s.peer,'avatar-round modal-avatar')+contents,code);tick();
}
function showSample(id){
  const p=getFeedMatches(scope(),account.profile).find(m=>m.id===id);if(!p)return;
  openModal(portrait(p,'avatar-round modal-avatar')+'<span class="pale-pill">Demo match</span><h2>'+html(p.name)+', '+html(p.age)+'</h2><p>'+html(p.bio)+'</p><p class="muted">This fictional profile lets you try matching. Video invitations are for two live members.</p>'+button('swipe','Back to swiping','secondary'));
}
function tick(){
  document.querySelectorAll('[data-until]').forEach(el=>{el.textContent=Math.max(0,Math.ceil((Number(el.dataset.until)-Date.now())/1000))+' seconds left to join'});
}
setInterval(tick,500);
function startCall(entry){
  if(call || !entry.state?.peer)return;
  const s=entry.state;modalClose();clearPage();phone.classList.add('in-call');callRoom=entry.code;
  call=mountCall(app,{adapter:backend,code:entry.code,callId:entry.code+'-'+s.attempt,selfId:s.me.id,peerId:s.peer.id,peerName:s.peer.name,endsAt:s.callEndsAt,iceServers:config.iceServers||undefined,
    onEnd:()=>{backend.leaveCall(entry.code).then(next=>acceptSnapshot(entry,next)).catch(e=>{finishCall();toast(e.message)})}});
  for(const signal of entry.signals.splice(0))void call.signal(signal);
}
function finishCall(){
  call?.stop();call=null;callRoom=null;phone.classList.remove('in-call');openTab('matches');
}
function acceptSnapshot(entry,s){
  if(!account || !rooms.has(entry.code))return;
  const old=entry.state;entry.state=s;
  if(entry.autoLike&&s.phase==='discover'&&s.mySwipe===null&&!entry.voting){
    entry.voting=true;backend.swipe(entry.code,true).then(v=>acceptSnapshot(entry,v)).catch(e=>toast(e.message)).finally(()=>entry.voting=false);
  }
  if(s.phase==='calling'){startCall(entry);return}
  if(callRoom===entry.code)finishCall();
  if(old && old.phase===s.phase && old.mySwipe===s.mySwipe && old.peer?.id===s.peer?.id && old.attempt===s.attempt && old.peer?.photo===s.peer?.photo)return;
  if(s.phase==='matched'&&old?.phase==='discover')toast('It’s a match with '+s.peer.name+'!');
  if(s.phase==='ringing')void announceChance(s);
  if(!call){
    syncNav();drawNotice();
    if(tab==='matches')showMatches();
    if(tab==='swipe')updateFeed();
    if(modal?.dataset.key===entry.code)showRoom(entry.code);
  }
  if(!pair&&!directory&&terminalPhases.has(s.phase)&&eligibleRoom===entry.code){
    eligibleRoom=null;void connectLive();
  }
  if(terminalPhases.has(s.phase))entry.unsubscribe?.();
}
async function trackRoom(code,options={}){
  if(rooms.has(code))return rooms.get(code);
  const entry={code,...options,unsubscribe:null,state:null,signals:[]};
  rooms.set(code,entry);
  try {
    const snapshot=await backend.state(code);
    acceptSnapshot(entry,snapshot);
    if(!terminalPhases.has(snapshot.phase))entry.unsubscribe=backend.subscribe(code,s=>acceptSnapshot(entry,s),payload=>{
      if(call && callRoom===code)void call.signal(payload);
      else if(entry.state?.phase==='calling'&&entry.signals.length<100)entry.signals.push(payload);
    });
    return entry;
  }catch(err){rooms.delete(code);throw err}
}
async function attachMutual(match){
  if(directoryRooms.has(match.key))return directoryRooms.get(match.key);
  const task=(async()=>{
    const code=await backend.enterPair(match.key,match.seat,account.profile);
    await trackRoom(code,{autoLike:true,key:match.key,seat:match.seat});
    return code;
  })().catch(e=>{directoryRooms.delete(match.key);throw e});
  directoryRooms.set(match.key,task);return task;
}
async function refreshDirectory(){
  if(!directory||directoryBusy||document.visibilityState==='hidden')return;
  directoryBusy=true;
  const owner=account.id;
  try{
    const [next,mutuals]=await Promise.all([directory.candidates(account.profile.type),directory.matches()]);
    if(account?.id!==owner)return;
    candidates=next;pendingMatches=mutuals;updateFeed();
    await Promise.all(mutuals.map(attachMutual));
    roomProblem='';drawNotice();
    if(tab==='matches'&&!call)showMatches();
  }catch(e){if(account?.id===owner){roomProblem='Live introductions are reconnecting.';drawNotice()}}
  finally{directoryBusy=false}
}
let startingLive=false;
async function connectLive(){
  if(startingLive||!account?.profile)return;startingLive=true;
  try{
    if(directory){
      await directory.publish(account.profile);
      await refreshDirectory();
      if(!directoryTimer)directoryTimer=setInterval(refreshDirectory,7500);
    }else{
      const fresh=pair?await backend.enterPair(privateRoomKey,seat,account.profile):await backend.findMatch(account.profile);
      eligibleRoom=fresh;await trackRoom(fresh,{key:privateRoomKey,seat:pair?seat:null});
      // History contains only real connection IDs; photo and live state stay on the server.
      if(!account.history?.some(h=>h.code===fresh && h.scope===sessionKey))await store.rememberRoom(fresh,{scope:sessionKey}).catch(()=>{});
    }
    if(!directory)roomProblem='';
  }catch(e){
    roomProblem=/seat already|seat is|seat has|occupied/i.test(e.message)?'This demo seat is already in use. Start a new two-phone demo in Your Profile.':'Your live introductions could not load. You can keep swiping.';
  }finally{startingLive=false;drawNotice()}
}
async function enter(next){
  if(!next?.profile?.type)throw Error('Finish your profile and personality quiz first.');
  account=next;
  backend=config.backend==='supabase'?await createSupabaseAdapter({...config,sessionKey,rememberSession:true,accountStore:store}):await createDemoAdapter();
  directory=!pair&&config.directory?createDirectory(store):null;
  phone.classList.add('signed');nav.hidden=false;updateHeader();openTab('swipe');
  if(!pair&&!directory)for(const h of (account.history||[]).filter(h=>h.scope===sessionKey))void trackRoom(h.code).catch(()=>{});
  void connectLive();
}
function signUp(initial=null){
  clearPage();
  cleanupPage=mountOnboarding(app,{accountStore:store,initialAccount:initial,onResume:enter,
    onComplete:async profile=>enter(await store.saveProfile(profile))});
}
async function openDemoSetup() {
  const existing=await store.current();
  if(existing?.isGuest && existing.profile?.type && location.hash==='#app' &&
    history.state?.byChanceSeat===sessionKey && history.state.demoQuizCompleted===true){
    await enter(existing);
    return;
  }
  if(existing && !existing.isGuest)throw Error('Start a fresh two-phone demo to use a demo profile.');
  const defaults=getDemoPersona(seat);
  const profile=existing?.profile || defaults;
  clearPage();
  cleanupPage=mountDemoProfileSetup(app,{
    profile:{...profile,gender:defaults.gender,showMe:defaults.showMe},
    lockPreferences:true,
    onCreate:async draft=>{
      const saved=await saveDemoSeat(store,{...draft,gender:defaults.gender,showMe:defaults.showMe});
      await enter(saved);
      // A reload within this visit can resume an active match or call.
      // Opening the shared invitation again always starts at the prefilled form.
      history.replaceState({byChanceSeat:sessionKey,demoQuizCompleted:true},'',location.pathname+location.search+'#app');
    }
  });
}
async function signOut(){
  await store.signOut();
  location.reload();
}
function newPair(){
  const invite=crypto.randomUUID().replaceAll('-','');
  location.assign('/?pair='+invite+'&seat=a');
}
async function copyInvite(){
  const url=new URL('/',location.origin);url.searchParams.set('pair',pair);url.searchParams.set('seat',seat==='a'?'b':'a');
  try {await navigator.clipboard.writeText(url.href);toast('Partner link copied.')}
  catch{openModal('<h2>Partner link</h2><p>Open this link on the other phone.</p><input class="invite-box" readonly aria-label="Partner link" value="'+html(url.href)+'">');modal.querySelector('input').select()}
}
document.addEventListener('click',async event=>{
  const switcher=event.target.closest('[data-tab]');if(switcher){openTab(switcher.dataset.tab);return}
  const selected=event.target.closest('[data-room]');if(selected){showRoom(selected.dataset.room);return}
  const sample=event.target.closest('[data-sample]');if(sample){showSample(sample.dataset.sample);return}
  const mutual=event.target.closest('[data-mutual]');if(mutual){const m=pendingMatches.find(m=>m.key===mutual.dataset.mutual);if(m)openModal('<h2>You and '+html(m.peer.name)+'</h2><p>Your connection is ready. A surprise invitation will appear when a chance opens.</p>');return}
  const el=event.target.closest('[data-action]');if(!el)return;
  const action=el.dataset.action,code=modal?.dataset.key,entry=rooms.get(code);
  if(action==='close'){modalClose();return}
  if(action==='swipe'){openTab('swipe');return}
  if(action==='edit'){editProfile();return}
  if(action==='new'){newPair();return}
  if(action==='invite'){void copyInvite();return}
  if(action==='retry-live'){void connectLive();return}
  if(action==='signout'){openModal('<h2>Sign out?</h2><p>Your profile and matches will be here when you sign in again.</p>'+button('confirm-signout','Sign out','primary')+button('close','Stay signed in','secondary'));return}
  if(action==='confirm-signout'){await signOut().catch(e=>toast(e.message));return}
  if(!entry)return;
  el.disabled=true;
  try{
    if(action==='alerts'){
      const mode=await enableAlerts(config.vapidPublicKey?{vapidPublicKey:config.vapidPublicKey,adapter:backend,room:code}:undefined);
      toast(mode==='on'?'Chance alerts enabled.':'Check your browser’s notification settings.');showRoom(code);return;
    }
    if(action==='trigger')acceptSnapshot(entry,await backend.triggerChance(code));
    if(action==='join')acceptSnapshot(entry,await backend.joinCall(code));
    if(action==='leave')acceptSnapshot(entry,await backend.leaveCall(code));
  }catch(e){toast(e.message)}finally{el.disabled=false}
});
document.querySelector('.wordmark').addEventListener('click',e=>{if(pair||account?.profile){e.preventDefault();if(account?.profile)openTab('swipe')}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshDirectory()});
async function boot(){
  try{
    const response=await fetch('/api/config',{cache:'no-store'});if(!response.ok)throw Error('The service could not be reached.');
    config=await response.json();store=await createAccountStore({...config,sessionKey});
    if(pair){
      await openDemoSetup();
      return;
    }
    const initial=await store.current();
    if(initial?.profile?.type)await enter(initial);else signUp(initial);
  }catch(e){
    app.innerHTML='<section class="ui-panel"><h2>Let’s reconnect.</h2><p>'+html(e.message)+'</p><button type="button" id="reload" class="primary">Try again</button></section>';
    document.querySelector('#reload').onclick=()=>location.reload();
  }
}
void boot();
