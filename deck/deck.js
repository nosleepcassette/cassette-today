(() => {
const root=document.documentElement, cfg=window.NSC, $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const store=window.nscStore, screen=$('main');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const themes=['mono','amber','green','trans','lesbian'], types=['vga','plex','vt323'], levels=['off','dim','crt','vhs','max'];
const saved=(k,options,def)=>{let s=store.getItem('nsc-'+k);return options.includes(s)?s:def};
let theme=saved('theme',themes,cfg.theme), type=saved('type',types,cfg.type), fx=Number(store.getItem('nsc-fx')??cfg.effects);
function display(){
 root.dataset.type=type;
 if(root.dataset.theme!==theme)root.dataset.theme=theme;
 root.dataset.fx=fx;
 all('[data-switch]').forEach((btn,i)=>{
   const value=[theme,levels[fx],type][i];
   btn.textContent=value;
   btn.title='Change '+btn.dataset.switch+' ('+cfg.keys[btn.dataset.switch]+')';
   btn.setAttribute('aria-label',btn.title+' · '+value);
 });
}
display();
const compact=matchMedia('(max-width:920px),(max-height:540px)');
const fit=window.nscFit;
fit(); addEventListener('resize',()=>requestAnimationFrame(fit)); document.fonts.ready.then(fit);
new ResizeObserver(fit).observe(document.body);
const mark=$('.face pre');
if(mark){
 const rows=mark.textContent.split('\n');
 mark.replaceChildren();
 rows.forEach((line,i)=>{
  const row=document.createElement('span');
  row.textContent=line+(i===rows.length-1?'':'\n');
  const d=i%10;
  row.style.setProperty('--density',String(d<5?1:1-(d-4)*.135));
  if(d>=5)row.className='rain';
  mark.append(row);
 });
 const echo=mark.cloneNode(true);echo.className='echo';mark.after(echo);
}

const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function tick(){ $('#pacific-clock').textContent=clock.format(new Date()); }
tick();setInterval(tick,10000);
const motion=()=>!reduced.matches&&!document.hidden&&fx>0;
let timeout;
function splice(){
 if(!motion()||fx<2)return;
 clearTimeout(timeout);root.classList.remove('splice');
 void screen.offsetTop;
 root.classList.add('splice');
 timeout=setTimeout(()=>root.classList.remove('splice'),480);
}
function change(k,by=1,level){
 if(k==='theme')theme=themes[(themes.indexOf(theme)+by+themes.length)%themes.length];
 if(k==='effects')fx=Math.max(0,Math.min(4,level??((fx+1)%5)));
 if(k==='type')type=types[(types.indexOf(type)+1)%types.length];
 store.setItem('nsc-'+(k==='effects'?'fx':k),String(({theme,type,effects:fx})[k]));
 display();splice();
}
window.deckControls={fx:n=>change('effects',1,n),motion};
new MutationObserver(()=>{
 const next=root.dataset.theme;
 if(next!==theme&&themes.includes(next)){theme=next;display();splice()}
}).observe(root,{attributes:true,attributeFilter:['data-theme']});
all('[data-switch]').forEach(b=>b.onclick=()=>change(b.dataset.switch));
// Tape keys: days on Today and Archive, neighbouring pages everywhere else.
const bays=all('#bays a:not(.nav-book)'), here=bays.findIndex(a=>a.hasAttribute('aria-current'));
function skip(by){
 if(window.nscDay)window.nscDay(by);
 else location.href=bays[(here+by+bays.length)%bays.length].href;
}
[['#back',-1,'Previous '],['#forward',1,'Next ']].forEach(([id,by,word])=>{
 const b=$(id);b.onclick=()=>skip(by);
 b.title=word+(window.nscDay?'day':'page');b.setAttribute('aria-label',b.title);
});
const label=$('.tape-door span'), blank=label.textContent;
function tape(){
 const day=root.dataset.day;
 label.textContent=day?new Date(day+'T12:00').toLocaleDateString('en-US',{month:'short',day:'2-digit'}).toUpperCase()+' \u00a0•\u00a0 A':blank;
}
tape();new MutationObserver(tape).observe(root,{attributes:true,attributeFilter:['data-day']});
$('#stop').onclick=()=>change('effects',1,0);
$('#play').onclick=()=>change('effects',1,fx<2?3:fx===4?2:fx+1);
const archive=()=>{location.href=$('#bays a[href$="archive.html"]').href};
all('[data-tapes]').forEach(b=>b.onclick=archive);
function rack(open){
 document.body.classList.toggle('rack-open',open);
 $('#rack-open').setAttribute('aria-expanded',String(open));
 $('#dimmer').hidden=!open;
 
 if(open&&compact.matches)$('#bays a').focus();
}
$('#rack-open').onclick=()=>rack(!document.body.classList.contains('rack-open'));
$('#dimmer').onclick=()=>rack(false);
$('#bays').onclick=()=>rack(false);
$('#zoom').onclick=()=>{
 const expanded=root.classList.toggle('large');
 $('#zoom').textContent=expanded?'[ − ]':'[ + ]';
 $('#zoom').setAttribute('aria-pressed',expanded);
 fit();screen.focus();
};
document.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input,textarea,select,[contenteditable]'))return;
 if($('#cmd-overlay:not([hidden]),#help-overlay:not([hidden])'))return;
 const key=e.key.toLowerCase();
 const control=Object.keys(cfg.keys).find(k=>cfg.keys[k]===key);
 if(key==='escape'&&document.body.classList.contains('rack-open')){rack(false);$('#rack-open').focus()}
 else if(key==='escape'&&root.classList.contains('large'))$('#zoom').click();
 else if(control==='tapes')archive();
 else if(control==='rack')rack(!document.body.classList.contains('rack-open'));
 else if(control)change(control);
 else if(key==='['||key===']')change('theme',key==='['?-1:1);
 else return;
 e.preventDefault();e.stopImmediatePropagation();
},true);
if(!cfg.mushrooms)$('.growth').hidden=true;
const tapes=document.createElement('button');
tapes.type='button';tapes.textContent='tapes';tapes.className='small-tapes';tapes.title='Archive';tapes.onclick=archive;
$('.screen-keys').append(tapes);
const wheels=all('.tape-door b'),meters=all('.meters span');
let turn=0;
setInterval(()=>{
 if(!motion())return;
 turn=(turn+1)%4;
 if(cfg.reels)wheels.forEach(w=>w.style.transform='rotate('+(turn*22.5)+'deg)');
 meters.forEach((m,i)=>m.textContent='▮'.repeat(2+((turn*3+i)%4)));
},380);
if(cfg.drift)setInterval(()=>{if(fx>=3)splice()},Math.max(5,cfg.intervalSeconds)*1000);
// The tube warms up on the first page of a visit. After that it's already on.
let warm=true;try{warm=sessionStorage.getItem('nsc-on');sessionStorage.setItem('nsc-on','1')}catch{}
if(!warm&&motion()){root.classList.add('power');setTimeout(()=>root.classList.remove('power'),900)}
root.classList.remove('cold');
})();
