'use strict';
const $app=document.getElementById('app'),$nav=document.getElementById('nav');
let items=new Map(),unlocked=false,cur=null,saveTimer=null,saving=Promise.resolve(),clock=null,picking=false,hiddenAt=0,flushSketch=null;

/* ---------- helpers ---------- */
function h(tag,props={},...kids){
  const e=document.createElement(tag);
  for(const[k,v]of Object.entries(props||{})){
    if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(k in e&&k!=='list')e[k]=v;else e.setAttribute(k,v);
  }
  e.append(...kids.flat(Infinity).filter(x=>x!=null&&x!==false));return e;
}
const btn=(label,fn,cls='')=>h('button',{type:'button',className:cls,onclick:fn},label);
const pick=a=>a[Math.floor(Math.random()*a.length)];
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const dayKey=t=>{const d=new Date(t);return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const nice=t=>new Date(t).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});
const safeImg=s=>typeof s==='string'&&s.startsWith('data:image/')?s:'';
const go=hash=>{if(location.hash===hash)render();else location.hash=hash};
const entries=()=>[...items.values()].filter(i=>i.type==='entry').sort((a,b)=>b.created-a.created);
const projects=()=>[...items.values()].filter(i=>i.type==='project').sort((a,b)=>a.name.localeCompare(b.name));
const sealed=e=>e.openOn&&e.openOn>dayKey(Date.now());
const textOf=e=>e.blocks.map(b=>b.type==='text'?b.text:b.type==='blackout'?b.words.filter((_,i)=>b.keep.includes(i)).join(' '):'').filter(Boolean).join('\n');
const moodColor=m=>(MOODS.find(x=>x[0]===m)||[])[1];
const pref=(k,d)=>{try{return localStorage.getItem('ink.'+k)??d}catch{return d}};
const setPref=(k,v)=>{try{localStorage.setItem('ink.'+k,v)}catch{}};
const FONTS={serif:"Georgia,'Noto Serif',serif",sans:"system-ui,Roboto,sans-serif",mono:"ui-monospace,monospace"};
function applyLook(){
  const t=pref('theme','auto'),dark=t==='dark'||(t==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches);
  const r=document.documentElement;r.dataset.theme=dark?'dark':'light';
  r.style.setProperty('--font',FONTS[pref('font','serif')]);r.style.setProperty('--size',pref('size','18')+'px');
}

/* ---------- saving ---------- */
const isEmpty=e=>!e.title.trim()&&e.blocks.every(b=>b.type==='text'&&!b.text.trim())&&!e.tags.length;
function save(o){
  o.updated=Date.now();items.set(o.id,o);
  const copy=structuredClone(o);
  saving=saving.then(()=>Store.put(copy)).catch(()=>alert('Could not save. Your phone may be out of storage. Keep the app open and copy your text somewhere safe.'));
  return saving;
}
function queueSave(){clearTimeout(saveTimer);saveTimer=setTimeout(flush,500)}
function flush(){
  clearTimeout(saveTimer);
  if(cur&&unlocked&&(items.has(cur.id)||!isEmpty(cur)))return save(cur);
  return saving;
}
function newEntry(extra={},then){
  const e={type:'entry',id:uid(),created:Date.now(),updated:Date.now(),title:'',blocks:[{type:'text',text:''}],tags:[],mood:'',projectId:'',prompt:'',openOn:'',...extra};
  cur=e;if(extra.blocks)save(e);
  history.pushState(null,'','#edit/'+e.id);render();if(then)then(e);
}
async function destroy(id){await saving;await Store.remove(id);items.delete(id)}

/* ---------- lock screen ---------- */
async function lockScreen(){
  const first=!(await Store.meta());
  $nav.hidden=true;
  const attrs={type:'password',inputMode:'numeric',autocomplete:'off',maxLength:12};
  const a=h('input',{...attrs,placeholder:first?'New PIN (6+ digits best)':'PIN'}),b=h('input',{...attrs,placeholder:'Repeat PIN'}),msg=h('p',{className:'soft'});
  const form=h('form',{className:'lock',onsubmit:async ev=>{
    ev.preventDefault();
    if(first){
      if(!/^\d{4,12}$/.test(a.value))return msg.textContent='Use 4 to 12 digits.';
      if(a.value!==b.value)return msg.textContent='The two PINs do not match.';
    }
    msg.textContent='Opening…';
    if(first)await Store.create(a.value);else if(!await Store.unlock(a.value)){a.value='';return msg.textContent='Wrong PIN. Try again.'}
    items=new Map((await Store.all()).map(i=>[i.id,i]));unlocked=true;
    navigator.storage?.persist?.();
    if(location.hash==='#new'){history.replaceState(null,'','#today');newEntry()}else render();
  }},h('h1',{},'Inkwell'),h('p',{},first?'Choose a PIN. It encrypts your journal. A forgotten PIN cannot be reset.':'Welcome back.'),a,first?b:null,h('button',{className:'primary'},first?'Start':'Unlock'),msg);
  $app.replaceChildren(form);a.focus();
}

/* ---------- router ---------- */
function render(){
  if(!unlocked)return;
  flushSketch?.();
  clearInterval(clock);document.querySelectorAll('.overlay,.tools').forEach(x=>x.remove());flushSketch=null;
  if(location.hash==='#new'){history.replaceState(null,'','#today');return newEntry()}
  const[page='today',arg]=location.hash.slice(1).split('/');
  if(page!=='edit'){if(cur)flush();cur=null}
  const views={today,library,projects:projectList,project,settings,edit:editor,day,blackout};
  $nav.hidden=page==='edit';
  const tab=(p,l)=>btn(l,()=>go('#'+p),page===p?'on':'');
  $nav.replaceChildren(tab('today','Today'),tab('library','Library'),btn('+',()=>newEntry(),'plus'),tab('projects','Projects'),tab('settings','Settings'));
  $app.replaceChildren();window.scrollTo(0,0);
  (views[page]||today)(arg);
}

/* ---------- today ---------- */
function sparkArt(){
  const NS='http://www.w3.org/2000/svg',s=document.createElementNS(NS,'svg'),r=n=>Math.random()*n;
  s.setAttribute('viewBox','0 0 300 180');s.setAttribute('class','spark');
  const hue=r(360),add=(t,a)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);s.append(e)};
  add('rect',{width:300,height:180,fill:`hsl(${hue},35%,82%)`});
  add('circle',{cx:30+r(240),cy:20+r(70),r:12+r(30),fill:`hsl(${hue+180},65%,70%)`});
  for(let i=0;i<3;i++){const y=80+i*28;add('path',{d:`M0 ${y+r(30)} Q ${60+r(60)} ${y-r(60)} ${150+r(40)} ${y+r(20)} T 300 ${y+r(30)} V180 H0Z`,fill:`hsl(${hue+i*25},${30+r(30)}%,${55-i*13}%)`})}
  if(Math.random()<.6){const x=30+r(230);add('rect',{x,y:100,width:8+r(14),height:30,fill:'#2b2a27'});add('rect',{x:x+3,y:108,width:4,height:5,fill:'#ffd36b'})}
  return s;
}
function echoLine(){
  const old=entries().filter(e=>!e.openOn&&dayKey(e.created)<dayKey(Date.now()));
  const lines=old.flatMap(e=>(textOf(e).match(/[^.!?\n]+[.!?]?/g)||[]).map(t=>({t:t.trim(),e})).filter(x=>x.t.split(/\s+/).length>=4));
  return lines.length?pick(lines):null;
}
function today(){
  const prompt=PROMPTS[Math.floor(new Date(dayKey(Date.now())).getTime()/864e5)%PROMPTS.length];
  const write=p=>newEntry({},e=>{e.prompt=p;render()});
  const spark=h('div');
  const show=(...n)=>spark.replaceChildren(h('div',{className:'card'},...n));
  const starter=()=>{const s=pick(STARTERS);show(h('p',{},s),h('div',{className:'row'},btn('Write from this',()=>write(s),'primary'),btn('Another',starter)))};
  const words=()=>{const w=[pick(WORDS),pick(WORDS),pick(WORDS)].join(' · ');show(h('p',{},w),h('div',{className:'row'},btn('Use these',()=>write('Use these words: '+w),'primary'),btn('Another',words)))};
  const image=()=>{const art=sparkArt();show(art,h('div',{className:'row'},btn('Write about it',()=>{
    const img=new Image();img.onload=()=>{const c=h('canvas',{width:900,height:540});c.getContext('2d').drawImage(img,0,0,900,540);
      newEntry({prompt:'What is happening in this picture?',blocks:[{type:'image',src:c.toDataURL('image/jpeg',.85)},{type:'text',text:''}]})};
    art.setAttribute('width',900);art.setAttribute('height',540);
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(art))},'primary'),btn('Another',image)))};
  const echo=echoLine(),list=entries(),last=+pref('backup','0');
  $app.append(h('h1',{},nice(Date.now())),
    h('div',{className:'card'},h('div',{className:'soft'},'Today’s prompt'),h('p',{},prompt),btn('Write',()=>write(prompt),'primary')),
    h('h2',{},'Sparks'),h('div',{className:'row'},btn('Story starter',starter),btn('Random words',words),btn('Image',image),btn('Sketch first',()=>newEntry({},()=>sketch(null,60)))),spark,
    h('h2',{},'Free write'),h('div',{className:'row'},...[5,10,15].map(m=>btn(m+' min',()=>newEntry({},e=>{e.prompt='Free write: keep going and don’t edit.';render();timer(m*60)})))),
    h('h2',{},'Echo'),echo?h('div',{className:'card'},h('p',{},'“'+echo.t+'”'),h('div',{className:'soft'},nice(echo.e.created)),btn('Continue from here',()=>write('Echo: '+echo.t))):h('p',{className:'soft'},'Lines from your earlier entries will return here, starting tomorrow.'),
    list.length>2&&Date.now()-last>7*864e5?h('div',{className:'card tap',onclick:()=>go('#settings')},'Time to back up your journal. Tap here.'):'');
}

/* ---------- editor ---------- */
function timer(sec){
  const end=Date.now()+sec*1000,el=document.getElementById('timer');if(!el)return;
  const tick=()=>{const s=Math.max(0,Math.ceil((end-Date.now())/1000));el.textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
    if(!s){clearInterval(clock);el.textContent='Time’s up';navigator.vibrate?.(200)}};
  tick();clock=setInterval(tick,500);
}
function editor(id){
  if(!cur||cur.id!==id)cur=items.get(id)||null;
  if(!cur)return go('#today');
  const e=cur;
  const back=async()=>{await flush();cur=null;go('#library')};
  const del=async()=>{if(!confirm('Delete this entry for good?'))return;clearTimeout(saveTimer);cur=null;await destroy(e.id);go('#library')};
  if(sealed(e))return $app.append(h('div',{className:'bar'},btn('‹ Back',back)),h('div',{className:'card'},h('h1',{},'Sealed letter'),h('p',{},'Opens on '+nice(e.openOn+'T12:00')),btn('Delete',del,'danger')));
  let at={i:e.blocks.length-1,pos:null};
  const body=h('div');
  const grow=t=>{t.style.height='auto';t.style.height=t.scrollHeight+'px'};
  function draw(){
    body.replaceChildren(...e.blocks.map((b,i)=>{
      if(b.type==='text'){
        const mark=()=>at={i,pos:t.selectionStart};
        const t=h('textarea',{value:b.text,placeholder:i?'':'Begin anywhere…',oninput:()=>{b.text=t.value;mark();grow(t);queueSave()},onfocus:mark,onkeyup:mark,onclick:mark});
        return t;
      }
      if(b.type==='blackout')return h('div',{className:'card words done'},b.words.map((w,j)=>[h('span',{className:b.keep.includes(j)?'keep':''},w),' ']));
      return h('figure',{},h('img',{src:safeImg(b.src),alt:b.type,onclick:()=>b.type==='sketch'&&sketch(i)}),h('div',{},btn('Remove',()=>{
        if(!confirm('Remove this picture?'))return;
        e.blocks.splice(i,1);const p=e.blocks[i-1],n=e.blocks[i];
        if(p?.type==='text'&&n?.type==='text'){p.text=[p.text,n.text].filter(Boolean).join('\n');e.blocks.splice(i,1)}
        if(!e.blocks.length)e.blocks.push({type:'text',text:''});
        at={i:e.blocks.length-1,pos:null};draw();queueSave()})));
    }));
    body.querySelectorAll('textarea').forEach(grow);
  }
  /* put a picture where the cursor is, with text before and after */
  function insert(block){
    const b=e.blocks[at.i];let i;
    if(b?.type==='text'){const p=at.pos??b.text.length;e.blocks.splice(at.i,1,{type:'text',text:b.text.slice(0,p)},block,{type:'text',text:b.text.slice(p)});i=at.i+1}
    else{e.blocks.push(block,{type:'text',text:''});i=e.blocks.length-2}
    at={i:i+1,pos:0};draw();save(e);return i;
  }
  editor.insert=insert;editor.redraw=draw;
  const file=h('input',{type:'file',accept:'image/*',hidden:true,onchange:async()=>{picking=false;if(file.files[0])try{insert({type:'image',src:await shrink(file.files[0])})}catch{alert('That picture could not be opened.')}file.value=''}});
  const tags=h('input',{value:e.tags.join(', '),placeholder:'Tags, separated by commas',oninput:()=>{e.tags=tags.value.split(',').map(s=>s.trim()).filter(Boolean);queueSave()}});
  const proj=h('select',{onchange:()=>{e.projectId=proj.value;queueSave()}},h('option',{value:''},'No project'),projects().map(p=>h('option',{value:p.id},p.name)));proj.value=e.projectId;
  const moods=h('div',{className:'row'},MOODS.map(([m,c])=>{const b=btn([h('span',{className:'dot',style:'background:'+c}),m],()=>{e.mood=e.mood===m?'':m;[...moods.children].forEach(x=>x.classList.remove('on'));if(e.mood)b.classList.add('on');queueSave()},e.mood===m?'on':'');return b}));
  const date=h('input',{type:'date',min:dayKey(Date.now()+864e5)});
  const sealIt=async()=>{if(!date.value||date.value<=dayKey(Date.now()))return alert('Pick a future date.');
    if(isEmpty(e))return alert('Write your letter first.');
    if(!confirm('Seal this? You cannot read or edit it until '+nice(date.value+'T12:00')+'.'))return;e.openOn=date.value;await flush();back()};
  $app.append(h('div',{className:'bar'},btn('‹ Done',back),h('span',{id:'timer'}),h('span',{className:'soft'},'Autosaves')),
    e.prompt?h('p',{className:'prompt'},e.prompt):'',
    h('input',{className:'title',value:e.title,placeholder:'Title (optional)',oninput:ev=>{e.title=ev.target.value;queueSave()}}),body,
    h('details',{className:'card'},h('summary',{},'Mood, tags, project, seal'),moods,tags,h('h2',{},'Project'),proj,h('h2',{},'Seal as a letter'),date,h('div',{className:'row'},btn('Seal until this date',sealIt),btn('Delete entry',del,'danger'))),file);
  draw();
  document.body.append(h('div',{className:'tools'},
    btn('Voice',()=>{const t=body.querySelectorAll('textarea'),x=t[t.length-1];if(x){x.focus();alert('Tap the microphone on your keyboard to dictate.')}}),
    btn('Sketch',()=>sketch(null)),
    btn('Photo',()=>{picking=true;file.click()})));
}
async function shrink(file){
  const bmp=await createImageBitmap(file),k=Math.min(1,1600/Math.max(bmp.width,bmp.height));
  const c=h('canvas',{width:Math.round(bmp.width*k),height:Math.round(bmp.height*k)});
  c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.85);
}

/* ---------- sketch (autosaves after every stroke) ---------- */
function sketch(index,seconds){
  const e=cur,insert=editor.insert,redraw=editor.redraw;
  let block=index==null?null:e.blocks[index],color='#222222',size=6,down=null,last,dirty=false,t=null,iv=null;
  const c=h('canvas',{width:1000,height:1300}),g=c.getContext('2d'),undo=[];
  g.fillStyle='#fff';g.fillRect(0,0,1000,1300);
  if(block){const im=new Image();im.onload=()=>g.drawImage(im,0,0);im.src=safeImg(block.src)}
  const commit=()=>{clearTimeout(t);if(!dirty)return;dirty=false;
    const src=c.toDataURL('image/png');
    if(block){block.src=src;save(e)}else{block={type:'sketch',src};insert(block)}};
  flushSketch=commit;
  const later=()=>{dirty=true;clearTimeout(t);t=setTimeout(commit,700)};
  const pos=ev=>{const r=c.getBoundingClientRect();return[(ev.clientX-r.left)*1000/r.width,(ev.clientY-r.top)*1300/r.height]};
  const line=(a,b)=>{g.strokeStyle=color;g.lineWidth=color==='#ffffff'?size*4:size;g.lineCap=g.lineJoin='round';g.beginPath();g.moveTo(...a);g.lineTo(b[0]+.1,b[1]);g.stroke()};
  c.onpointerdown=ev=>{if(down!==null)return;down=ev.pointerId;clearTimeout(t);c.setPointerCapture(down);undo.push(g.getImageData(0,0,1000,1300));if(undo.length>12)undo.shift();last=pos(ev);line(last,last)};
  c.onpointermove=ev=>{if(ev.pointerId!==down)return;const p=pos(ev);line(last,p);last=p};
  c.onpointerup=c.onpointercancel=ev=>{if(ev.pointerId!==down)return;down=null;later()};
  const colors=h('div',{className:'row'},['#222222','#c4574b','#e39a3b','#5d8f4e','#3f6fa8','#7a5a9e','#8a5a3c','#ffffff'].map((col,i)=>{
    const b=btn(col==='#ffffff'?'⌫':'',()=>{color=col;[...colors.children].forEach(x=>x.classList.remove('on'));b.classList.add('on')},'swatch'+(i?'':' on'));
    if(col!=='#ffffff')b.style.background=col;b.setAttribute('aria-label',col==='#ffffff'?'Eraser':'Color '+col);return b}));
  const label=h('span',{});
  const close=()=>{commit();clearInterval(iv);flushSketch=null;over.remove();seconds?render():redraw()};
  const over=h('div',{className:'overlay'},h('div',{className:'row'},btn('Done',close,'primary'),label,btn('Undo',()=>{const u=undo.pop();if(u){g.putImageData(u,0,0);later()}}),
      btn('Thin',()=>size=3),btn('Medium',()=>size=8),btn('Thick',()=>size=22)),h('div',{className:'stage'},c),colors);
  document.body.append(over);
  if(seconds){const end=Date.now()+seconds*1000;e.prompt='Write about what you drew. What is just outside the frame?';
    iv=setInterval(()=>{if(!c.isConnected)return clearInterval(iv);const s=Math.ceil((end-Date.now())/1000);
      if(s>0)label.textContent=s+'s';else{close();render()}},250)}
}

/* ---------- library, quilt, blackout ---------- */
function card(x){
  const locked=sealed(x);
  return h('div',{className:'card tap',onclick:()=>go('#edit/'+x.id)},
    h('div',{className:'soft'},x.mood?h('span',{className:'dot',style:'background:'+moodColor(x.mood)}):null,nice(x.created),x.mood?' · '+x.mood:''),
    h('p',{},locked?'✉ Sealed until '+nice(x.openOn+'T12:00'):h('strong',{},x.title||textOf(x).slice(0,90)||'Sketch or photo')),
    !locked&&x.title?h('p',{},textOf(x).slice(0,90)):null,
    !locked&&x.tags.length?h('div',{className:'soft'},x.tags.map(t=>'#'+t).join(' ')):null);
}
let view='list',month=new Date(),query='',moodFilter='';
function library(){
  const out=h('div');
  const list=()=>{const q=query.toLowerCase();
    const found=entries().filter(e=>(!moodFilter||e.mood===moodFilter)&&(!q||(!sealed(e)&&[e.title,textOf(e),e.prompt,e.tags.map(t=>'#'+t).join(' ')].join(' ').toLowerCase().includes(q))));
    out.replaceChildren(...(found.length?found.map(card):[h('p',{className:'soft'},'No entries found. Tap + to write one.')]))};
  const quilt=()=>{
    const y=month.getFullYear(),m=month.getMonth(),days=new Date(y,m+1,0).getDate(),by={};
    entries().forEach(e=>(by[dayKey(e.created)]??=[]).push(e));
    const cells=['S','M','T','W','T','F','S'].map(d=>h('span',{className:'soft'},d));
    for(let i=0;i<new Date(y,m,1).getDay();i++)cells.push(h('span'));
    for(let d=1;d<=days;d++){
      const k=dayKey(new Date(y,m,d)),es=by[k]||[],cols=es.map(e=>moodColor(e.mood)||'#cfc6b4');
      const b=btn(String(d),()=>es.length&&go('#day/'+k),es.length?'filled':'');
      if(es.length)b.style.background=cols.length===1?cols[0]:`linear-gradient(135deg,${cols.map((c,i)=>`${c} ${i/cols.length*100}% ${(i+1)/cols.length*100}%`).join(',')})`;
      cells.push(b);
    }
    const move=n=>{month=new Date(y,m+n,1);quilt()};
    out.replaceChildren(h('div',{className:'row'},btn('‹',()=>move(-1)),h('strong',{},month.toLocaleDateString(undefined,{month:'long',year:'numeric'})),btn('›',()=>move(1))),h('div',{className:'quilt'},cells),
      h('p',{className:'soft'},MOODS.map(([n,c])=>[h('span',{className:'dot',style:'background:'+c}),n+'  '])));
  };
  const search=h('input',{type:'search',placeholder:'Search words or #tags',value:query,oninput:()=>{query=search.value;list()}});
  const mf=h('select',{onchange:()=>{moodFilter=mf.value;list()}},h('option',{value:''},'All moods'),MOODS.map(([m])=>h('option',{value:m},m)));mf.value=moodFilter;
  $app.append(h('h1',{},'Library'),h('div',{className:'row'},btn('List',()=>{view='list';render()},view==='list'?'on':''),btn('Mood quilt',()=>{view='quilt';render()},view==='quilt'?'on':''),btn('Blackout poetry',()=>go('#blackout'))),
    view==='list'?h('div',{},search,h('div',{className:'row'},mf)):'',out);
  view==='list'?list():quilt();
}
function day(k){$app.append(h('div',{className:'bar'},btn('‹ Back',()=>go('#library'))),h('h1',{},nice(k+'T12:00')),...entries().filter(e=>dayKey(e.created)===k).map(card))}
function blackout(){
  const pool=entries().filter(e=>!e.openOn&&textOf(e).split(/\s+/).length>=12);
  $app.append(h('div',{className:'bar'},btn('‹ Back',()=>go('#library'))),h('h1',{},'Blackout poetry'));
  if(!pool.length)return $app.append(h('p',{},'Write an entry of at least 12 words first. Then come back and carve a poem out of it.'));
  const area=h('div');
  const start=src=>{
    const all=textOf(src).split(/\s+/).filter(Boolean),from=Math.max(0,Math.floor(Math.random()*(all.length-120))),words=all.slice(from,from+120),keep=new Set();
    const box=h('div',{className:'card words'},words.map((w,i)=>{const s=h('span',{onclick:()=>{keep.has(i)?keep.delete(i):keep.add(i);s.classList.toggle('keep')}},w);return[s,' ']}));
    area.replaceChildren(h('p',{className:'soft'},'Tap the words to keep.'),box,h('div',{className:'row'},btn('Black out & save',()=>{
      if(!keep.size)return alert('Keep at least one word.');
      newEntry({title:'Blackout poem',tags:['poetry'],blocks:[{type:'blackout',words,keep:[...keep].sort((a,b)=>a-b)},{type:'text',text:''}]})},'primary')));
  };
  const sel=h('select',{onchange:()=>start(pool[sel.value])},pool.map((e,i)=>h('option',{value:i},nice(e.created)+' – '+(e.title||textOf(e).slice(0,30)))));
  $app.append(sel,area);start(pool[0]);
}

/* ---------- projects ---------- */
function projectList(){
  const name=h('input',{placeholder:'New project name'});
  $app.append(h('h1',{},'Projects'),name,h('div',{className:'row'},btn('Create project',async()=>{const n=name.value.trim();if(!n)return;await save({type:'project',id:uid(),name:n});render()},'primary')),
    ...projects().map(p=>h('div',{className:'card tap',onclick:()=>go('#project/'+p.id)},h('strong',{},p.name),h('div',{className:'soft'},entries().filter(e=>e.projectId===p.id).length+' entries'))));
}
function project(id){
  const p=items.get(id);if(!p)return go('#projects');
  const mine=entries().filter(e=>e.projectId===id).reverse();
  $app.append(h('div',{className:'bar'},btn('‹ Back',()=>go('#projects'))),h('h1',{},p.name),
    h('div',{className:'row'},btn('Write in this project',()=>newEntry({projectId:id}),'primary'),btn('Export text',()=>download(p.name+'.txt',asText(mine),'text/plain')),
      btn('Delete project',async()=>{if(!confirm('Delete the project? Its entries stay in your Library.'))return;for(const e of mine){e.projectId='';await save(e)}await destroy(id);go('#projects')},'danger')),
    ...(mine.length?mine.map(card):[h('p',{className:'soft'},'Add entries here, or choose this project under an entry’s details.')]));
}

/* ---------- settings, backup ---------- */
function download(name,text,type){
  const a=h('a',{href:URL.createObjectURL(new Blob([text],{type})),download:name.replace(/[^\p{L}\p{N} ._-]/gu,'')});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
const asText=list=>list.filter(e=>!sealed(e)).map(e=>`${nice(e.created)}${e.title?' – '+e.title:''}\n${e.prompt?'('+e.prompt+')\n':''}${textOf(e)}\n`).join('\n---\n\n');
function settings(){
  const choose=(label,key,def,opts)=>{const s=h('select',{onchange:()=>{setPref(key,s.value);applyLook()}},opts.map(([v,l])=>h('option',{value:v},l)));s.value=pref(key,def);return[h('h2',{},label),s]};
  const file=h('input',{type:'file',hidden:true,onchange:async()=>{
    picking=false;const f=file.files[0];file.value='';if(!f)return;
    const pin=prompt('PIN used when this backup was made:');if(!pin)return;
    try{let n=0;for(const o of await Store.readBackup(await f.text(),pin)){const old=items.get(o.id);if(!old||(o.updated||0)>(old.updated||0)){items.set(o.id,o);await Store.put(o);n++}}alert(`Restored ${n} items.`)}
    catch(err){alert(err.message||'Could not read that file.')}}});
  const last=+pref('backup','0');
  $app.append(h('h1',{},'Settings'),
    ...choose('Theme','theme','auto',[['auto','Match phone'],['light','Light'],['dark','Dark']]),
    ...choose('Font','font','serif',[['serif','Book serif'],['sans','Clean sans'],['mono','Typewriter']]),
    ...choose('Text size','size','18',[['16','Small'],['18','Medium'],['21','Large']]),
    ...choose('Lock after leaving the app','lock','60',[['0','Immediately'],['60','1 minute'],['300','5 minutes']]),
    h('h2',{},'Backup'),h('p',{className:'soft'},last?'Last backup: '+nice(last):'No backup yet.'),
    h('div',{className:'row'},btn('Save backup',async()=>{await saving;download(`inkwell-backup-${dayKey(Date.now())}.json`,await Store.backup(),'application/json');setPref('backup',Date.now());render()},'primary'),
      btn('Restore backup',()=>{picking=true;file.click()}),btn('Export as plain text',()=>{if(confirm('A text file is NOT protected by your PIN. Continue?'))download('inkwell-journal.txt',asText(entries()),'text/plain')})),
    h('p',{className:'soft'},'Backups are encrypted with your PIN and include sketches and photos. Keep a copy somewhere off this phone.'),
    h('h2',{},'PIN'),h('div',{className:'row'},btn('Change PIN',async()=>{const a=prompt('New PIN (4 to 12 digits):');if(a==null)return;if(!/^\d{4,12}$/.test(a))return alert('Use 4 to 12 digits.');if(prompt('Repeat the new PIN:')!==a)return alert('PINs did not match.');await saving;await Store.changePin(a);alert('PIN changed. Make a new backup.')}),btn('Lock now',()=>location.reload())),file);
}

/* ---------- start ---------- */
addEventListener('hashchange',render);
document.addEventListener('visibilitychange',()=>{
  if(!unlocked)return;
  if(document.hidden){hiddenAt=Date.now();flushSketch?.();flush()}
  else{const wait=picking?300:+pref('lock','60');if(Date.now()-hiddenAt>=wait*1000)saving.then(()=>location.reload())}
});
addEventListener('focus',()=>setTimeout(()=>picking=false,1000));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyLook);
applyLook();
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
Store.open().then(lockScreen).catch(()=>$app.textContent='Storage is unavailable. Open this in Chrome, not in a private tab.');
