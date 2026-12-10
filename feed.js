import { compatibility } from './quiz.js';
import { icon } from './icons.js';
import { fitsPreference } from './preferences.js';
export { fitsPreference };

// Art and text are paired by permanent index. Stable IDs survive refreshed recommendations.
const stories = [
  ['Elena',28,'woman','INFJ','I edit books for a living and still leave the library with more than I can carry.',['Bookshops','Pottery','Long walks'],'My perfect Sunday','A new paperback, a window seat, and dumplings with someone who lets me have the last one.'],
  ['Jordan',30,'man','ENFP','My supper club has a strict bring-a-friend policy and a very relaxed definition of dinner time.',['Cooking','Live jazz','Film cameras'],'Ask me about','The time I traded a concert ticket for a pasta lesson.'],
  ['Rory',27,'nonbinary','INTJ','Civil engineer during the week, enthusiastic balcony gardener on weekends. The basil is thriving.',['Architecture','Gardening','Bouldering'],'A small hill I’ll die on','Cities would be better if we designed them around a really good walk.'],
  ['Mei',29,'woman','ENTP','Museum educator with a soft spot for terrible puns. There’s always a sketchbook in my bag.',['Drawing','Comedy','Night markets'],'The last thing I tried for the first time','An improv class. I only went for a friend, but I’m still there every Thursday.'],
  ['Finn',26,'man','ISFP','I repair old cameras. My favorite photographs are the blurry ones where everyone is laughing.',['Street photography','Cycling','Espresso'],'Show me your favorite','Corner of the city at sunset. I’ll bring the camera.'],
  ['Naomi',31,'woman','ESTJ','I coach a very unserious neighborhood softball team. We’ve got the postgame picnic figured out.',['Softball','Picnics','Puzzles'],'We’ll get along if','You can celebrate a spectacular miss as loudly as a home run.'],
  ['Dev',34,'man','INFP','I write film subtitles and have strong feelings about how to translate a good joke.',['Cinema','Languages','Chess'],'My ideal first date','A matinee and a walk arguing affectionately about the ending.'],
  ['Tess',28,'woman','ESFP','I play bass in a tiny band and make elaborate birthday cakes for the people I love.',['Live music','Baking','Dancing'],'A song I never skip','Anything with a bass line I immediately want to learn.'],
  ['Miles',32,'man','INTP','My spice cupboard is alphabetical and my desk is a small disaster. I design board games.',['Board games','Cooking','Science fiction'],'Together we could','Invent a game with rules that fit on a napkin.'],
  ['Luna',35,'woman','ISFJ','I teach swimming, collect postcards, and send them the old-fashioned way.',['Swimming','Postcards','Thrift stores'],'My favorite small ritual','Writing one good thing about the day on the back of a postcard.'],
  ['Kit',27,'nonbinary','ENTJ','I build stage sets. Nothing beats watching the audience see a set for the very first time.',['Theater','Woodworking','Noodle shops'],'The best thing I made','A folding dining table that somehow fits eight friends in my tiny apartment.'],
  ['Nico',29,'man','ENFJ','I teach history through the stories you’d tell over dinner, with at least one dramatic reenactment.',['History','Storytelling','Salsa'],'Teach me something','Tell me the story behind one object you’ve kept forever.'],
  ['Zora',33,'woman','ISTP','Bike mechanic who always has a spare patch and a route to somewhere quiet.',['Bike rides','Birding','Design'],'An underrated date','Riding to the waterfront for breakfast before the city wakes up.'],
  ['Eli',26,'man','ESTP','I try a different climbing gym each month. The plan afterward invariably involves tacos.',['Climbing','Tacos','Street art'],'My simple pleasure','A long lunch after a route I thought I’d never finish.'],
  ['Yasmin',30,'woman','ESFJ','I organize a neighborhood book swap. The same mystery novel has come back six times.',['Reading','Community','Bread making'],'The way to my heart','Bring a book with a note about the page that made you call a friend.'],
  ['Ken',29,'man','ISTJ','Sound editor by trade. I could listen to a quiet rainstorm for hours.',['Field recordings','Hiking','Crosswords'],'Something I want to learn','How to identify birds without having to see them.'],
  ['Hana',27,'woman','ENFP','I print tiny zines about ordinary things. The last issue was entirely about laundromat signs.',['Printmaking','Zines','Live shows'],'I’ll buy the first coffee if','You show me a sign or mural I’ve walked past without noticing.'],
  ['Jules',32,'nonbinary','INTJ','I restore furniture and think every old table deserves a second dinner party.',['Woodworking','Vintage finds','Cooking'],'My most useful skill','I can spot a beautiful chair under three coats of terrible paint.'],
  ['Samir',25,'man','INFJ','I’m a night-shift baker. My day starts when most of the neighborhood has turned off the lights.',['Pastry','Poetry','Long walks'],'A first date I’d love','Coffee after my shift and a walk with the whole park to ourselves.'],
  ['Bri',34,'woman','ISFP','I paint theater backdrops and never quite get all the blue off my hands.',['Painting','Theater','Kayaking'],'My favorite weekend escape','A little time on the water with nowhere else to be.'],
  ['Isaiah',31,'man','ENTP','I host trivia where the final round is always a wildly specific community request.',['Trivia','Basketball','Comics'],'A question for you','What subject could you write a suspiciously difficult trivia round about?'],
  ['Emi',28,'woman','ISFJ','I’m the friend who remembers your coffee order and carries a second pair of gloves.',['Hiking','Coffee','Ceramics'],'Currently practicing','Throwing two mugs that actually look as though they belong together.'],
  ['Camila',30,'woman','INFP','I record little sound walks and swap playlists with my neighbors.',['Music','Walking','Radio'],'A perfect evening','Cooking one thing slowly and listening to an album all the way through.'],
  ['Leo',29,'man','ESTP','I play park tennis with whoever shows up. My serve is improving; my snack game is excellent.',['Tennis','Street food','Cycling'],'The best local discovery','A tiny dumpling counter that opens just as our Saturday game ends.'],
  ['Asha',33,'woman','INTP','I’m learning bookbinding. Crooked stitches are starting to feel like a signature.',['Book arts','Puzzles','Jazz'],'Let’s trade recommendations','One record you love for one short book I think you’ll finish in an afternoon.'],
  ['Rafa',27,'man','ENFJ','I run community dance classes where the only wrong move is sitting out when you want to dance.',['Dance','Teaching','Cooking'],'The kindest thing someone did','Kept dancing with me after I forgot every single step.'],
  ['Wren',35,'woman','ISTP','I make lamps from rescued parts and cook with an entirely unreasonable collection of chilies.',['Design','Cooking','Hiking'],'I get excited about','Finding a beautiful solution that costs about two dollars.'],
  ['Theo',29,'man','ESFP','I style flowers for odd little occasions. New apartment? Finished a crossword? Both deserve flowers.',['Flowers','Karaoke','Markets'],'My go-to icebreaker','Pick a karaoke duet. Imaginary stage names encouraged.'],
  ['Frankie',30,'nonbinary','ENTJ','I produce local radio and have a weakness for a good follow-up question.',['Radio','Cycling','Chess'],'I’d love to hear','What’s a topic you wish people asked you more about?'],
  ['Lucía',32,'woman','ESFJ','I collect family recipes, including the ones where the only measurement is “you’ll know.”',['Cooking','Family stories','Knitting'],'Bring to our first picnic','A snack you loved growing up. I’ll bring mine.'],
];
const places = ['Brooklyn, NY','Queens, NY','New York, NY','Jersey City, NJ','Brooklyn, NY','New York, NY'];
const extraNames = ['Linden','Cam','Frankie','Marin','Avery','Taylor','Drew','Jamie','Billie','Sam','Riley','Casey','Sidney','Blake','Quinn','Rowan','Reese','Parker','Finley','Lou','Hayden','Harper','Leslie','Ash','Bailey','River','Charlie','Emery','Lane','Skyler','Kendall','Kai'];
const surnames = ['Banks','Flores','Miller','Kim','Lewis','Reed','Park','Ellis','Diaz','Shah','Tran','Brooks','Bell','Green','Lopez','Reyes','Singh','Stone','Lee','Cruz','Scott','Hart','West','Hale','Lin','Carter','Vega','Adler','Kelly','Santos','Wong','Fox'];
const meetups = ['a night market','a ceramics class','a little jazz venue','the botanical garden','a park chess table','a repertory cinema','the Saturday book fair','a coffee roaster','a neighborhood supper club','the ferry at sunset'];
const extras = ['I make time for the scenic route.','I’m happiest when the conversation takes an unexpected turn.','I always have a new place saved for the weekend.','I appreciate a plan with room for a detour.','An enthusiastic recommendation will get me out of the house.','I like trading stories over a long lunch.'];
// Fictional identities in the extended catalog have an explicit gender
// independent of their names, pictures, and personality types.
const extendedGenders = ['woman','man','nonbinary','man','woman','man','woman'];
function sampleGender(index) {
  return index < stories.length ? stories[index][2] : extendedGenders[(index - stories.length) % extendedGenders.length];
}
const pageSize = 6;
const prefix = 'bychance.feed.v1.';
const memory = new Map();
const memoryOnly = new Set();

function stableHash(value) {
  let hash = 2166136261;
  for (const ch of String(value)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return hash >>> 0;
}
function sample(index) {
  const custom = index < stories.length;
  const hash = stableHash('bychance-' + index);
  const base = stories[custom ? index : hash % stories.length];
  const [name,age,,type,bio,interests,prompt,answer] = base;
  const extra = index - stories.length;
  // The extended deck uses monograms. Each portrait stays with one fictional identity.
  const displayName = custom ? name : extraNames[extra % extraNames.length] + ' ' + surnames[Math.floor(extra / extraNames.length) % surnames.length][0] + '.';
  return {
    id:'story-' + index, simulated:true, gender:sampleGender(index), name:displayName, age:custom ? age : 24 + hash % 17, type,
    location:places[hash % places.length], bio:custom ? bio : 'Usually somewhere between ' + meetups[hash % meetups.length] + ' and ' + meetups[(hash % meetups.length + 3) % meetups.length] + '. ' + extras[hash % extras.length],
    interests, prompt, answer,
    photo:custom ? '/images/feed/' + String(index + 1).padStart(2,'0') + '.jpg' : '',
    hue:hash % 360,
  };
}
function ledger(scope) {
  const key = prefix + scope;
  if (memoryOnly.has(key)) return memory.get(key);
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (value?.choices && typeof value.choices === 'object' && !Array.isArray(value.choices)) {
      memory.set(key,value);
    }
  } catch {}
  return memory.get(key) || {choices:{}, matches:[]};
}
function record(scope,id,liked,matched) {
  const key = prefix + scope;
  const previous = ledger(scope);
  if (Object.hasOwn(previous.choices,id)) return;
  const value = {choices:{...previous.choices,[id]:liked},matches:[...(previous.matches || [])]};
  if (matched) value.matches.unshift({id,at:Date.now()});
  memory.set(key,value);
  try { localStorage.setItem(key,JSON.stringify(value)); } catch { memoryOnly.add(key); }
}
export function getFeedMatches(scope,me) {
  return (ledger(scope).matches || []).filter(row => /^story-\d+$/.test(row.id))
    .map(({id,at}) => ({...sample(Number(id.slice(6))),matchedAt:at})).filter(person=>fitsPreference(me,person));
}
function rankedBatch(me,scope,choices) {
  const rank = (a,b) => compatibility(me.type,b.type)-compatibility(me.type,a.type) ||
    stableHash(scope+b.id)-stableHash(scope+a.id);
  const available = person => !Object.hasOwn(choices,person.id) && fitsPreference(me,person);
  const portraits = stories.map((_,index) => sample(index)).filter(available);
  if (portraits.length) return portraits.sort(rank).slice(0,pageSize);
  if (!extendedGenders.some(gender=>fitsPreference(me,{gender}))) return [];
  const next = [];
  for (let index = stories.length; next.length < pageSize; index++) {
    if (Object.hasOwn(choices,'story-'+index) || !fitsPreference(me,{gender:sampleGender(index)})) continue;
    next.push(sample(index));
  }
  return next.sort(rank);
}
function node(tag,cls,content) {
  const el = document.createElement(tag);
  if (cls) el.className=cls;
  if (content !== undefined) el.textContent=content;
  return el;
}
function glyph(key,size) {
  const mark=node('span','bcf-icon');
  mark.innerHTML=icon(key,size);
  return mark;
}
function safePhoto(value) {
  return typeof value === 'string' && (/^\/images\/(?:[\w-]+\/)*[\w.-]+\.(?:webp|png|jpe?g)$/i.test(value) || /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)) ? value : '';
}
function picture(person,caption=false) {
  const box=node('div','bcf-picture');
  box.style.setProperty('--avatar-hue',String(person.hue ?? stableHash(person.id || person.name)%360));
  const monogram=node('span','bcf-monogram',(person.name||'?').slice(0,1));
  monogram.setAttribute('aria-hidden','true');
  box.append(monogram);
  const src=safePhoto(person.photo) || safePhoto(person.photos?.[0]);
  if (src) {
    const img=node('img','bcf-image');
    img.alt=typeof caption==='string' ? caption : caption ? 'Profile photo of '+person.name : '';
    img.src=src;
    img.draggable=false;
    img.onerror=()=>img.remove();
    box.append(img);
  }
  return box;
}
function photoGallery(person) {
  const gallery=node('div','bcf-gallery');
  const sources=Array.isArray(person.photos) ? person.photos : [];
  const photos=[...new Set([person.photo,...sources].map(safePhoto).filter(Boolean))].slice(0,3);
  if(photos.length<2) {
    gallery.append(picture({...person,photo:photos[0]},true));
    return gallery;
  }
  const image=node('div','bcf-gallery-view');
  const thumbs=node('div','bcf-thumbs');
  thumbs.setAttribute('role','group');
  thumbs.setAttribute('aria-label','Profile photos');
  const controls=photos.map((src,index)=>{
    const control=node('button','bcf-thumb');
    control.type='button';
    control.setAttribute('aria-label','Show photo '+(index+1)+' of '+photos.length);
    const thumb=node('img','');thumb.alt='';thumb.src=src;control.append(thumb);
    control.onclick=()=>select(index);
    thumbs.append(control);
    return control;
  });
  function select(index) {
    image.replaceChildren(picture({...person,photo:photos[index]},person.name+'’s profile photo '+(index+1)+' of '+photos.length));
    controls.forEach((control,i)=>control.setAttribute('aria-pressed',String(i===index)));
  }
  select(0);
  gallery.append(image,thumbs);
  return gallery;
}
function personalityFit(me,person) {
  const mine=String(me.type||'').toUpperCase();
  const theirs=String(person.type||'').toUpperCase();
  if(![mine,theirs].every(type=>/^[IE][NS][FT][PJ]$/.test(type)))return null;
  let reason;
  if(mine[1]===theirs[1]) {
    reason=mine[1]==='N'?'You both tend to notice patterns and possibilities, which gives you a natural place to start a conversation.':'You both tend to notice the details. Swapping stories about a place or experience could be an easy opener.';
  } else if(mine[0]!==theirs[0]) {
    reason='One of you tends to think out loud and the other likes a moment to reflect. Those different rhythms can leave room for both perspectives.';
  } else if(mine[2]!==theirs[2]) {
    reason='One of you starts with the reasoning behind a choice, while the other starts with how people feel about it. Each brings a different question to the conversation.';
  } else if(mine[3]!==theirs[3]) {
    reason='One of you likes a plan, while the other enjoys keeping options open. A loosely planned date could suit both styles.';
  } else {
    reason=mine[0]==='I'?'You both tend to prefer quieter conversations. A one-on-one call could be a comfortable way to meet.':'You both tend to think things through in conversation. Sharing a new idea could be an easy way to break the ice.';
  }
  const section=node('section','bcf-fit');
  section.append(node('h3','','Personality fit'), node('div','bcf-fit-types','You · '+mine+'   /   '+person.name+' · '+theirs), node('p','',reason));
  return section;
}
function button(label,cls,symbol) {
  const el=node('button',cls);
  el.type='button';
  if(symbol)el.append(glyph(symbol,22));
  el.append(node('span','',label));
  return el;
}

export function mountFeed(container, {me={}, peer=null, candidates=[], scope, identity, peerSwipe=null, onPeerSwipe, onSampleMatch, onChange} = {}) {
  scope=String(scope || identity || me.id || 'guest');
  const root=node('section','bcf-feed');
  root.setAttribute('aria-label','Discover profiles');
  const frame=node('div','bcf-frame');
  const actions=node('div','bcf-actions');
  const pass=button('Pass','bcf-pass','close');
  const like=button('Like','bcf-like','heart');
  const status=node('p','bcf-status');
  status.setAttribute('role','status');
  actions.append(pass,like);
  root.append(frame,actions,status);
  container.replaceChildren(root);

  let pool=[], current=null, card=null, dialog=null, disposed=false, busy=false, hasSwiped=false;
  let nearPeer=Object.keys(ledger(scope).choices).length > 0 ? 0 : 1;
  const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function closeDetail() { if (dialog?.open) dialog.close(); }
  function detail(person) {
    closeDetail();
    dialog=node('dialog','bcf-detail');
    dialog.setAttribute('aria-label',person.name+'’s profile');
    const body=node('div','bcf-detail-body');
    const top=node('div','bcf-detail-top');
    const badge=node('span','bcf-detail-type',person.simulated?'Fictional demo profile':'Your introduction');
    const closer=button('Close','bcf-close','close');
    closer.onclick=closeDetail;
    top.append(badge,closer);
    const image=photoGallery(person);
    const title=node('h2','',person.name+', '+person.age);
    const meta=node('p','bcf-details-meta',[person.location,person.type].filter(Boolean).join(' · '));
    body.append(top,image,title,meta);
    if(person.bio)body.append(node('p','bcf-details-bio',person.bio));
    if(person.interests?.length) {
      const tags=node('ul','bcf-tags');tags.setAttribute('aria-label','Interests');
      for(const interest of person.interests)tags.append(node('li','',interest));
      body.append(tags);
    }
    if(person.prompt && person.answer) {
      const quote=node('div','bcf-quote');quote.append(node('h3','',person.prompt),node('p','',person.answer));body.append(quote);
    }
    const fit=personalityFit(me,person);
    if(fit)body.append(fit);
    dialog.append(body);
    const active=dialog;
    dialog.addEventListener('close',()=>{active.remove();if(dialog===active)dialog=null;},{once:true});
    dialog.onclick=event=>{if(event.target===active)closeDetail()};
    root.append(dialog);
    dialog.showModal();
  }
  const liveFits = person => person?.id && person.id !== me.id && fitsPreference(me,person) && fitsPreference(person,me);
  function choosePerson() {
    const choices=ledger(scope).choices;
    const unreviewed = person => liveFits(person) && !Object.hasOwn(choices,'peer-'+person.id);
    const privatePeer = peerSwipe==null && unreviewed(peer) ? peer : null;
    const available = candidates.filter(unreviewed).sort((a,b) => compatibility(me.type,b.type) - compatibility(me.type,a.type));
    const real = privatePeer || available[0];
    if(real && nearPeer<=0)return {...real, simulated:false};
    pool=pool.filter(person=>fitsPreference(me,person) && !Object.hasOwn(choices,person.id));
    if(!pool.length)pool=rankedBatch(me,scope,choices);
    return pool[0];
  }
  function render() {
    if(disposed)return;
    current=choosePerson();
    actions.hidden=!current;
    if(!current) {
      frame.replaceChildren(node('p','bcf-status','Update your discovery preference to see profiles.'));
      return;
    }
    const person=current;
    card=node('article','bcf-card');
    const cover=picture(person);
    const badge=node('span','bcf-badge');
    badge.append(glyph(person.simulated?'cards':'sparkle',14),node('span','',person.simulated?'Demo profile':'Your introduction'));
    const shade=node('div','bcf-shade');
    const front=node('div','bcf-front');
    const title=node('h2','bcf-name',person.name+', '+person.age);
    const meta=node('div','bcf-meta');
    if(person.location)meta.append(glyph('pin',15),node('span','',person.location));
    if(person.type)meta.append(node('span','bcf-type',person.type));
    front.append(title,meta);
    cover.append(shade,badge,front);
    const info=node('div','bcf-info');
    if(person.bio)info.append(node('p','bcf-bio',person.bio));
    const more=button('View profile','bcf-more');
    more.setAttribute('aria-label','View '+person.name+'’s full profile');
    more.onclick=()=>detail(person);
    info.append(more);
    card.append(cover,info);
    const peek=node('div','bcf-gesture');
    peek.setAttribute('aria-hidden','true');
    cover.append(peek);
    let start=null;
    const release=()=>{ start=null;card.classList.remove('bcf-dragging');card.style.removeProperty('transform');peek.textContent=''; };
    cover.onpointerdown=event=>{
      if(busy || !event.isPrimary || event.button!==0)return;
      start={x:event.clientX,y:event.clientY,id:event.pointerId};
      cover.setPointerCapture(event.pointerId);
    };
    cover.onpointermove=event=>{
      if(!start || start.id!==event.pointerId || busy)return;
      const dx=event.clientX-start.x;
      const dy=event.clientY-start.y;
      if(Math.abs(dy)>Math.abs(dx)+15){release();return}
      if(Math.abs(dx)>10){
        card.classList.add('bcf-dragging');
        card.style.transform='translateX('+dx*.62+'px) rotate('+Math.max(-11,Math.min(11,dx/18))+'deg)';
        peek.textContent=Math.abs(dx)>38?(dx>0?'Like':'Pass'):'';
      }
    };
    cover.onpointercancel=release;
    cover.onpointerup=event=>{
      if(!start || event.pointerId!==start.id)return;
      const dx=event.clientX-start.x;
      const dy=event.clientY-start.y;
      release();
      if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.4) void choose(dx>0);
    };
    frame.replaceChildren(card);
    pass.setAttribute('aria-label','Pass on '+person.name);
    like.setAttribute('aria-label','Like '+person.name);
  }
  async function choose(liked) {
    if(disposed || busy || !current)return;
    busy=like.disabled=pass.disabled=true;
    status.textContent='';
    const person=current;
    const id=person.simulated?person.id:'peer-'+person.id;
    try {
      if(!person.simulated)await onPeerSwipe?.(liked,person);
      const log=ledger(scope);
      const firstLike=!Object.entries(log.choices).some(([key,v])=>key.startsWith('story-') && v);
      const matched=person.simulated && liked && (firstLike || stableHash(scope+id)%3===0);
      record(scope,id,liked,matched);
      if(person.simulated){hasSwiped=true;nearPeer=0}
      if(matched)onSampleMatch?.({...person,matchedAt:Date.now()});
      onChange?.({id,liked,matched,person});
      if(disposed)return;
      const direction=liked?1:-1;
      if(!reduced() && card.animate) {
        const fling=card.animate([{transform:'none',opacity:1},{transform:'translateX('+direction*85+'px) rotate('+direction*6+'deg)',opacity:0}],{duration:140,easing:'ease-in',fill:'forwards'});
        await fling.finished.catch(()=>{});
      }
      if(!disposed) {
        render();
        status.textContent=matched?'Demo match with '+person.name+'. See Matches for details.':liked?'Liked '+person.name+'.':'Passed on '+person.name+'.';
      }
    } catch(error) {
      if(!disposed)status.textContent=error.message || 'Couldn’t save your choice. Please try again.';
    } finally {busy=pass.disabled=like.disabled=false}
  }
  pass.onclick=()=>void choose(false);
  like.onclick=()=>void choose(true);
  function storageChanged(event) {
    if(event.key===prefix+scope && !busy && !dialog?.open)render();
  }
  window.addEventListener('storage',storageChanged);
  render();
  function cleanup() {
    disposed=true;
    closeDetail();
    window.removeEventListener('storage',storageChanged);
    root.remove();
  }
  function retireIneligibleCard() {
    if(!current || current.simulated)return;
    const stillListed=(peerSwipe==null && peer?.id===current.id && liveFits(peer)) ||
      candidates.some(person=>person?.id===current.id && liveFits(person));
    if(!stillListed) {
      closeDetail();
      nearPeer=0;
      render();
    }
  }
  cleanup.setPeer=(newPeer,swipe=null)=>{
    if(disposed)return;
    const originalId=peer?.id;
    peer=liveFits(newPeer)?newPeer:null;
    peerSwipe=swipe;
    retireIneligibleCard();
    if(peer && peer.id!==originalId && hasSwiped && !busy && !dialog?.open){nearPeer=0;render()}
  };
  cleanup.setCandidates=(people=[])=>{
    if(disposed)return;
    candidates=Array.isArray(people)?people.filter(liveFits):[];
    retireIneligibleCard();
    if(hasSwiped)nearPeer=0;
  };
  return cleanup;
}
