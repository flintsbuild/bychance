const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const prefix = 'judge-room-';

export function newRoomCode() {
  let code='';
  // Skip excess byte values so every allowed character is equally likely.
  const limit=256-(256%alphabet.length);
  while(code.length<8){
    for(const n of crypto.getRandomValues(new Uint8Array(8))){
      if(n<limit && code.length<8) code+=alphabet[n%alphabet.length];
    }
  }
  return code;
}
export function parseCode(value, origin) {
  let raw=String(value || '').trim();
  if(/^https?:\/\//i.test(raw)) {
    try {
      const url=new URL(raw);
      if(url.origin!==origin)return null;
      const pair=url.searchParams.get('pair');
      raw=url.searchParams.get('room') || (pair?.startsWith(prefix)?pair.slice(prefix.length):'');
    } catch {return null}
  }
  raw=raw.replace(/[\s\u2010-\u2015-]/g,'').toUpperCase();
  return raw.length===8 && [...raw].every(c=>alphabet.includes(c))?raw:null;
}
export const displayCode = code => code.slice(0,4)+'-'+code.slice(4);
export function seatURL(origin, code, seat) {
  const url=new URL('/',origin);
  url.searchParams.set('pair',prefix+code);
  url.searchParams.set('seat',seat);
  return url.href;
}
