const slides=[...document.querySelectorAll('article.slide')], deck=document.querySelector('#slides');
const button=document.querySelector('#present'), controls=document.querySelector('#controls');
const previous=document.querySelector('#prev'), next=document.querySelector('#next'), exit=document.querySelector('#exit');
let index=0;
function show(i){
  index=Math.max(0,Math.min(i,slides.length-1));
  slides.forEach((el,n)=>{el.hidden=n!==index});
  previous.disabled=index===0;next.disabled=index===slides.length-1;
  document.querySelector('#page').textContent='Slide '+(index+1)+' of '+slides.length;
}
function finish(){
  if(!deck.classList.contains('presentation'))return;
  deck.classList.remove('presentation');slides.forEach(el=>{el.hidden=false});controls.hidden=true;button.focus({preventScroll:true});
}
button.hidden=false;
button.onclick=async()=>{
  deck.classList.add('presentation');controls.hidden=false;show(0);next.focus({preventScroll:true});
  try{await deck.requestFullscreen()}catch{}
};
exit.onclick=async()=>{if(document.fullscreenElement)await document.exitFullscreen();finish()};
previous.onclick=()=>show(index-1);next.onclick=()=>show(index+1);
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)finish()});
document.addEventListener('keydown',event=>{
  if(!deck.classList.contains('presentation') || event.altKey || event.ctrlKey || event.metaKey)return;
  if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();show(index+(event.key==='ArrowRight'?1:-1))}
  if(event.key==='Escape'&&!document.fullscreenElement)finish();
});
