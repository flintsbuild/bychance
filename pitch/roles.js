import {newRoomCode, parseCode, displayCode, seatURL} from './room-code.js';
const el=id=>document.getElementById(id);
const here=new URL(location.href);
const maya=location.pathname.replace(/\/$/,'').endsWith('/maya');
const initial=parseCode(here.searchParams.get('room'),location.origin);

if(maya){
  const setRoom=code=>{
    here.searchParams.set('room',displayCode(code));history.replaceState(null,'',here);
    el('code').textContent=displayCode(code);
    el('enter').href=seatURL(location.origin,code,'a');
    const invite=new URL('/pitch/leo',location.origin);invite.searchParams.set('room',displayCode(code));
    el('invite').value=invite.href;
    el('copy-fallback').hidden=true;
  };
  setRoom(initial || newRoomCode());
  el('copy-guest').onclick=async()=>{
    try{await navigator.clipboard.writeText(el('invite').value);el('room-status').textContent='Leo’s invite copied.'}
    catch{el('copy-fallback').hidden=false;el('invite').focus();el('invite').select();el('room-status').textContent='Copy this link to invite Leo.'}
  };
  el('new-room').onclick=()=>{setRoom(newRoomCode());el('room-status').textContent='New room ready.'};
}else{
  if(initial)el('entry').value=displayCode(initial);
  el('join').onsubmit=event=>{
    event.preventDefault();
    const field=el('entry'),code=parseCode(field.value,location.origin);
    if(!code){field.setAttribute('aria-invalid','true');el('room-status').textContent='Enter the eight characters from Maya’s room code.';field.focus();return}
    field.removeAttribute('aria-invalid');
    location.assign(seatURL(location.origin,code,'b'));
  };
  el('entry').oninput=()=>{el('entry').removeAttribute('aria-invalid');el('room-status').textContent=''};
}
