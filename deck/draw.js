// Draws the machine before the page's words load. deck.js runs the controls.
(() => {
const root=document.documentElement, cfg=window.NSC, pre=document.getElementById('engrave');
const themes=['mono','amber','green','trans','lesbian'], saved=window.nscStore.getItem('nsc-theme');
root.dataset.theme=themes.includes(saved)?saved:cfg.theme;
root.classList.add('cold');
const compact=matchMedia('(max-width:920px),(max-height:540px)');
// One [shade, character] per cell, so rows and columns can be repeated to fill the window.
const cells=art=>art.map(row=>row.flatMap(([v,s])=>[...s].map(c=>[v,c])));
const html=row=>{
 let out='',shade=null,run='';
 const flush=()=>{if(run)out+='<span style="color:rgb('+shade+','+shade+','+shade+')">'+run+'</span>';run=''};
 for(const [v,c] of row){if(v!==shade&&c!==' '){flush();shade=v}run+=c}
 flush();return out;
};
const repeat=(list,at,size,count)=>[...list.slice(0,at),...Array.from({length:count},(_,i)=>list[at+i%size]),...list.slice(at)];
let wide,phone,drawn='';
window.nscFit=()=>{
 if(root.classList.contains('large')&&drawn)return;
 const small=compact.matches;
 const unit=small?Math.min(innerWidth/234,4.1):Math.min(innerWidth/350,innerHeight/216);
 let key,draw;
 root.style.setProperty('--u',unit+'px');
 if(small){
  const extra=Math.max(0,Math.floor(((innerHeight-94-(window.nscReserve||0))/unit-172)/2));
  root.style.setProperty('--grow',2*unit*extra+'px');
  key='p'+extra;draw=()=>{phone??=window.NSCMachine.map(r=>html(cells([r])[0]));return repeat(phone,55,1,extra)};
 }else{
  // 3 columns of vents, 2 rows of rack grille
  const gx=3*Math.max(0,Math.floor((innerWidth/unit-350)/3+.01)), gy=2*Math.max(0,Math.floor((innerHeight/unit-216)/4+.01));
  root.style.setProperty('--gx',gx);root.style.setProperty('--gy',2*gy);
  key='w'+gx+'/'+gy;draw=()=>{wide??=cells(window.NSCWide);return repeat(wide,64,2,gy).map(r=>html(repeat(r,77,3,gx)))};
 }
 if(key!==drawn){pre.innerHTML=draw().join('\n');drawn=key}
 pre.style.transform='scale('+unit/8+')';
 pre.classList.add('ready');
};
window.nscFit();
})();
