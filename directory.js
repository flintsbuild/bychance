export function createDirectory(accountStore) {
  async function request(path, body) {
    const token=await accountStore.getAccessToken();
    if (!token) throw new Error('Sign in to see people and matches.');
    const headers={Authorization:'Bearer '+token};
    if (body !== undefined) headers['Content-Type']='application/json';
    const response=await fetch('/api/directory/'+path,{
      method:body===undefined?'GET':'POST',headers,cache:'no-store',
      body:body===undefined?undefined:JSON.stringify(body)
    });
    const result=await response.json();
    if (!response.ok) throw new Error(result.error || 'Discovery is temporarily unavailable.');
    return result;
  }
  return {
    publish:profile=>request('profile',{profile}),
    candidates:async ()=> (await request('candidates')).items,
    decide:(peerId,liked)=>request('decision',{peerId,liked}),
    async matches() {
      const all=[];
      let cursor='';
      do {
        const page=await request('matches'+(cursor?'?after='+encodeURIComponent(cursor):''));
        all.push(...page.items);
        cursor=page.next;
      } while(cursor);
      return all;
    }
  };
}
