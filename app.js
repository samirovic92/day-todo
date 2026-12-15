{
const $ = s => document.querySelector(s);
const use = n => typeof claude!=='undefined' ? Promise.resolve(claude.use(n)).catch(()=>null) : Promise.resolve(null);
const pad = n => String(n).padStart(2,'0');
const ymd = d => d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y,m-1,d); };
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ls = {
  get(k,d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v);}catch{ return d; } },
  set(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch{} }
};

/* ---------- light / dark ---------- */
const root = document.documentElement, sysDark = matchMedia('(prefers-color-scheme: dark)');
const baseMode = () => root.dataset.theme || (sysDark.matches?'dark':'light');
let mode = ls.get('dt.mode','');
function paintMode(){
  if(mode) root.dataset.mode = mode; else delete root.dataset.mode;
  const dark = (mode||baseMode())==='dark', label = dark?'Switch to light mode':'Switch to dark mode';
  $('#sun').style.display = dark?'':'none'; $('#moon').style.display = dark?'none':'';
  $('#mode-btn').title = label; $('#mode-btn').setAttribute('aria-label',label);
}
$('#mode-btn').onclick = () => {
  const want = (mode||baseMode())==='dark'?'light':'dark';
  mode = want===baseMode()?'':want; // back on the system's own mode: follow it again
  ls.set('dt.mode',mode); paintMode();
};
sysDark.addEventListener('change',paintMode);
const themeWatch = new MutationObserver(paintMode); themeWatch.observe(root,{attributes:true,attributeFilter:['data-theme']});
paintMode();

/* ---------- sidebar toggle ---------- */
const narrow = matchMedia('(max-width:640px)');
let sideOpen = ls.get('dt.side',true), drawer = false;
function paintSide(){
  const win = $('.win'), shown = narrow.matches ? drawer : sideOpen;
  win.classList.toggle('noside', !sideOpen);
  win.classList.toggle('drawer', narrow.matches && drawer);
  const label = shown ? 'Hide sidebar' : 'Show sidebar';
  $('#side-btn').setAttribute('aria-expanded', shown);
  $('#side-btn').setAttribute('aria-label', label); $('#side-btn').title = label;
}
function toggleSide(){
  if(narrow.matches) drawer = !drawer;
  else { sideOpen = !sideOpen; ls.set('dt.side', sideOpen); }
  paintSide();
}
const closeDrawer = () => { if(drawer){ drawer = false; paintSide(); } };
$('#side-btn').onclick = toggleSide;
$('#scrim').onclick = closeDrawer;
document.addEventListener('keydown', e => { if(e.key==='Escape' && drawer) closeDrawer(); });
narrow.addEventListener('change', () => { drawer = false; paintSide(); });
paintSide();

/* ---------- tasks ---------- */
let items = new Map((ls.get('dt.items',[])).map(i=>[i.id,i]));
let pending = new Set(ls.get('dt.pending',[]));
let db = null, col = '';
let view = ymd(new Date());
let editing = null;

const mirror = () => { ls.set('dt.items',[...items.values()]); ls.set('dt.pending',[...pending]); };
function save(it){
  items.set(it.id,it); mirror(); render();
  if(db) db.doc(col+'/'+it.id).set(it).catch(()=>{ pending.add(it.id); mirror(); });
  else { pending.add(it.id); mirror(); }
}
function drop(id){
  items.delete(id); pending.delete(id); mirror(); render();
  if(db) db.doc(col+'/'+id).delete().catch(console.error);
}
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,8);
// Unfinished tasks from earlier days move to today on their own; carriedFrom keeps the day they were first planned for
function carryOver(){
  const today = ymd(new Date()), moved = [];
  for(const it of items.values()) if(!it.done && it.day<today){
    const n = {...it, day:today, carriedFrom:it.carriedFrom||it.day};
    items.set(n.id,n); moved.push(n);
  }
  if(!moved.length) return false;
  moved.forEach(n=>pending.add(n.id)); mirror();
  if(db) moved.forEach(n=>db.doc(col+'/'+n.id).set(n).then(()=>{ pending.delete(n.id); mirror(); }).catch(()=>{}));
  return true;
}
const short = d => parse(d).toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'});

function dayItems(d){ return [...items.values()].filter(i=>i.day===d).sort((a,b)=>(a.done-b.done)||((a.at||'99')<(b.at||'99')?-1:(a.at||'99')>(b.at||'99')?1:0)||a.created-b.created); }
function openToday(){ return dayItems(ymd(new Date())).filter(i=>!i.done); }

function rowHTML(i, old){
  const now = new Date(), hm = pad(now.getHours())+':'+pad(now.getMinutes());
  const late = !i.done && i.at && i.day===ymd(now) && i.at<hm;
  return `<li class="t${i.done?' done':''}${late?' late':''}" data-id="${esc(i.id)}">
    <input type="checkbox" ${i.done?'checked':''} aria-label="Done: ${esc(i.text)}"><div class="body">
    ${editing===i.id?`<input class="edit" value="${esc(i.text)}" aria-label="Edit task">`:`<button class="txt" title="Click to edit">${esc(i.text)}</button>`}
    ${i.carriedFrom&&!i.done?`<span class="from" title="Carried over from ${esc(short(i.carriedFrom))}">from ${esc(short(i.carriedFrom))}</span>`:''}
    ${i.at?`<span class="at">${esc(i.at)}</span>`:''}
    ${old?`<button class="btn mv">Move to today</button>`:''}
    <button class="x" aria-label="Delete ${esc(i.text)}" title="Delete"><svg viewBox="0 0 16 16"><path d="M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.6 8.500h5.800l.6-8.500"/></svg></button></div></li>`;
}

const plus = (day,n) => { const d=parse(day); d.setDate(d.getDate()+n); return ymd(d); };
const go = day => { view=day; month=day.slice(0,7); closeDrawer(); render(); };
let month = view.slice(0,7);
const first = (()=>{ try{ const l=new Intl.Locale(navigator.language); return (l.getWeekInfo?.()||l.weekInfo).firstDay%7; }catch{ return 1; } })();

function renderCal(today){
  const f = parse(month+'-01'), start = ymd(new Date(f.getFullYear(),f.getMonth(),1-(f.getDay()-first+7)%7));
  const open = new Set([...items.values()].filter(i=>!i.done).map(i=>i.day));
  $('#month').textContent = f.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  let h=''; for(let k=0;k<7;k++) h+=`<i>${esc(parse(plus(start,k)).toLocaleDateString(undefined,{weekday:'narrow'}))}</i>`;
  for(let k=0;k<42;k++){ const d=plus(start,k);
    h+=`<button data-d="${d}" class="${d.slice(0,7)!==month?'out ':''}${d===today?'now ':''}${open.has(d)?'has':''}" aria-pressed="${d===view}" aria-label="${esc(parse(d).toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long'}))}${open.has(d)?', has open tasks':''}">${+d.slice(8)}</button>`; }
  $('#grid').innerHTML = h;
}

function render(){
  const act = document.activeElement, fd = act?.dataset?.d, fi = act?.type==='checkbox' && act.closest('li.t')?.dataset.id;
  const today = ymd(new Date()), tom = plus(today,1), d = parse(view);
  const rel = view===today?'Today':view===plus(today,-1)?'Yesterday':view===tom?'Tomorrow':d.toLocaleDateString(undefined,{weekday:'long'});
  $('#title').textContent = rel;
  $('#date').textContent = d.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const list = dayItems(view), done = list.filter(i=>i.done).length;
  $('#count').textContent = list.length?done+' of '+list.length+' done':'No tasks';
  $('#nToday').textContent = openToday().length||''; $('#nTom').textContent = dayItems(tom).filter(i=>!i.done).length||'';
  $('#goToday').setAttribute('aria-current',view===today); $('#goTom').setAttribute('aria-current',view===tom);
  const old = view===today?[...items.values()].filter(i=>!i.done&&i.day<today).sort((a,b)=>a.day<b.day?-1:1):[];
  $('#list').innerHTML = list.length?list.map(i=>rowHTML(i,false)).join(''):'<li class="empty"><strong>No tasks for this day</strong>Type one above and press Return.</li>';
  $('#leftover').innerHTML = old.length?`<h2>Unfinished from earlier</h2><ul>${old.map(i=>rowHTML(i,true)).join('')}</ul>`:'';
  renderCal(today);
  const ed = document.querySelector('.edit');
  if(ed){ ed.focus(); ed.setSelectionRange(ed.value.length,ed.value.length); }
  else if(fd) document.querySelector(`#grid [data-d="${fd}"]`)?.focus();
  else if(fi) [...document.querySelectorAll('li.t')].find(l=>l.dataset.id===fi)?.querySelector('input').focus();
  updateBadges(); renderMini();
}

$('#add').addEventListener('submit',e=>{
  e.preventDefault();
  const t = $('#newt').value.trim(); if(!t) return;
  save({id:uid(),text:t,at:$('#newat').value||'',day:view,done:false,created:Date.now()});
  $('#newt').value=''; $('#newat').value=''; $('#newt').focus();
});
document.addEventListener('click',e=>{
  const li = e.target.closest('li.t'); if(!li) return;
  const it = items.get(li.dataset.id); if(!it) return;
  if(e.target.type==='checkbox') save({...it,done:e.target.checked,doneAt:e.target.checked?Date.now():null});
  else if(e.target.closest('.x')) drop(it.id);
  else if(e.target.classList.contains('mv')) save({...it,day:ymd(new Date())});
  else if(e.target.classList.contains('txt')){ editing=it.id; render(); }
});
function commitEdit(el){
  const li = el.closest('li.t'), it = li&&items.get(li.dataset.id); editing=null;
  if(it && el.value.trim() && el.value.trim()!==it.text) save({...it,text:el.value.trim()}); else render();
}
document.addEventListener('keydown',e=>{
  if(!e.target.classList.contains('edit')) return;
  if(e.key==='Enter') commitEdit(e.target);
  if(e.key==='Escape'){ editing=null; render(); }
});
document.addEventListener('focusout',e=>{ if(e.target.classList.contains('edit') && editing) commitEdit(e.target); });
$('#prev').onclick=()=>go(plus(view,-1)); $('#next').onclick=()=>go(plus(view,1));
$('#today').onclick=$('#goToday').onclick=()=>go(ymd(new Date()));
$('#goTom').onclick=()=>go(plus(ymd(new Date()),1));
const turn = n => { const f=parse(month+'-01'); f.setMonth(f.getMonth()+n); month=ymd(f).slice(0,7); renderCal(ymd(new Date())); };
$('#mprev').onclick=()=>turn(-1); $('#mnext').onclick=()=>turn(1);
$('#grid').onclick=e=>{ const d=e.target.dataset.d; if(d) go(d); };

/* ---------- reminders ---------- */
const S = Object.assign({on:true,mins:120,from:'08:00',to:'21:00',nextAt:0}, ls.get('dt.rem',{}));
const saveS = () => { ls.set('dt.rem',S); renderMini(); };
const PRE = [[30,'30 minutes'],[60,'1 hour'],[90,'1.5 hours'],[120,'2 hours'],[180,'3 hours'],[240,'4 hours']];
const toMin = s => { const [h,m]=s.split(':').map(Number); return h*60+m; };
function inWindow(t){ const m=t.getHours()*60+t.getMinutes(), a=toMin(S.from), b=toMin(S.to); return a<=b? (m>=a&&m<b) : (m>=a||m<b); }
function nextValid(ts){
  // push ts forward to the start of the active window if outside it
  const t = new Date(ts);
  if(inWindow(t)) return ts;
  const [h,m] = S.from.split(':').map(Number);
  const s = new Date(t); s.setHours(h,m,0,0);
  if(s<=t) s.setDate(s.getDate()+1);
  return s.getTime();
}
function schedule(){
  S.nextAt = nextValid(Date.now() + S.mins*60000);
  saveS(); tick();
}
function paintSettings(){
  $('#on').checked = S.on; $('#mins').value = S.mins; $('#from').value = S.from; $('#to').value = S.to;
  const known = PRE.some(([m])=>m===S.mins) && !custom;
  $('#every').innerHTML = PRE.map(([m,l])=>`<option value="${m}">${l}</option>`).join('')+'<option value="c">Custom</option>';
  $('#every').value = known?S.mins:'c'; $('#custom').hidden = known;
}
let custom = false;
$('#every').addEventListener('change',e=>{
  custom = e.target.value==='c'; if(!custom) S.mins=+e.target.value;
  paintSettings(); if(custom) $('#mins').select(); else schedule(); });
$('#mins').addEventListener('change',e=>{ const m=Math.min(720,Math.max(5,Math.round(+e.target.value||120))); S.mins=m; paintSettings(); schedule(); });
$('#from').addEventListener('change',e=>{ if(e.target.value){ S.from=e.target.value; schedule();} });
$('#to').addEventListener('change',e=>{ if(e.target.value){ S.to=e.target.value; schedule();} });
$('#on').addEventListener('change',e=>{ S.on=e.target.checked; if(S.on) schedule(); else { saveS(); tick(); } });
$('#reset').onclick=()=>schedule();
$('#test').onclick=()=>remind(true);

function fmtLeft(ms){ const m=Math.ceil(ms/60000); const h=Math.floor(m/60); return h?h+'h '+pad(m%60)+'m':m+' min'; }
function tick(){
  if(!S.on){ $('#nextin').textContent='Off'; $('#nextat').textContent='Reminders are off'; return; }
  if(!S.nextAt) { S.nextAt = nextValid(Date.now()+S.mins*60000); saveS(); }
  const left = S.nextAt-Date.now();
  if(left<=0){ remind(false); S.nextAt = nextValid(Date.now()+S.mins*60000); saveS(); return tick(); }
  $('#nextin').textContent = fmtLeft(left);
  $('#nextat').textContent = 'Next one at '+new Date(S.nextAt).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
}

let desktop = null, canNotify = false, canTray = false;
function chime(){
  try{ const a=new (window.AudioContext||window.webkitAudioContext)(), o=a.createOscillator(), g=a.createGain();
    o.connect(g); g.connect(a.destination); o.frequency.value=880; g.gain.setValueAtTime(.15,a.currentTime);
    g.gain.exponentialRampToValueAtTime(.001,a.currentTime+.6); o.start(); o.stop(a.currentTime+.6);
    setTimeout(()=>a.close(),900);
  }catch{}
}
function remind(manual){
  const open = openToday();
  const title = open.length? open.length+(open.length>1?' tasks':' task')+' left today' : 'All clear for today';
  const body = open.length? open.slice(0,4).map(i=>(i.at?i.at+' ':'')+i.text).join(' · ')+(open.length>4?' · +'+(open.length-4)+' more':'') : 'You have no open tasks.';
  if(mini){ bubOpen=true; paintBub(); const p=$('#pal'); p.classList.remove('hop'); void p.offsetWidth; p.classList.add('hop'); }
  else showToast(title,body);
  chime();
  if(desktop?.notification && canNotify) desktop.notification.show({body:(title+': '+body).slice(0,300)}).catch(console.error);
}
$('#tok').onclick=()=>$('#toast').classList.remove('on');

function showToast(t,b){ $('#tt').textContent=t; $('#tb').textContent=b; $('#toast').classList.add('on'); }

/* ---------- companion mode: a small floating window with a pet ---------- */
const FULL = {width:900,height:620,minWidth:680,minHeight:440};
const FULL_MAC = {titleBarStyle:'hiddenInset',trafficLightPosition:{x:18,y:19},dragHeight:12,vibrancy:'sidebar',width:900,height:620,minWidth:680,minHeight:440};
const MINI = {frame:false,transparent:true,alwaysOnTop:true,hasShadow:false,resizable:false,maximizable:false,fullscreenable:false,dragHeight:0,width:300,height:460};
let mini = false, plat = '', bubOpen = ls.get('dt.bub',true);
const optsFor = v => v==='mini'?MINI:plat==='darwin'?FULL_MAC:FULL;
function paintBub(){ $('#bub').classList.toggle('off',!bubOpen); }
function renderMini(){
  if(!mini) return;
  const now=new Date(), today=ymd(now), hm=pad(now.getHours())+':'+pad(now.getMinutes());
  const list=dayItems(today), open=list.filter(i=>!i.done), done=list.length-open.length;
  const isLate = i => i.at && i.at<hm, late = open.some(isLate);
  $('#mleft').textContent = open.length?open.length+' left':'';
  $('#mlist').innerHTML = open.length
    ? open.map(i=>`<li class="${isLate(i)?'late':''}" data-id="${esc(i.id)}"><input type="checkbox" aria-label="Done: ${esc(i.text)}" title="Mark as done"><span class="at">${esc(i.at||'')}</span><span class="tx" title="${esc(i.text)}">${esc(i.text)}</span></li>`).join('')
    : `<li class="mempty">${list.length?'All done for today. Nice work!':'Nothing planned for today yet.'}</li>`;
  const rem = !S.on?'reminders off':'next reminder '+new Date(S.nextAt).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
  $('#mfoot').textContent = (list.length?done+' of '+list.length+' done':'No tasks')+' · '+rem;
  $('#pet').setAttribute('class', list.length&&!open.length?'done':late?'late':(!S.on||!inWindow(now))?'sleep':'');
}
$('#mlist').onclick = e => {
  if(e.target.type!=='checkbox') return;
  const it = items.get(e.target.closest('li').dataset.id);
  if(it) save({...it,done:true,doneAt:Date.now()});
};
$('#madd').onsubmit = e => {
  e.preventDefault();
  const v = $('#mnew').value.trim(); if(!v) return;
  const m = v.match(/^(\d{1,2})[:.h](\d{2})\s+(.+)$/);
  const at = m && +m[1]<24 && +m[2]<60 ? pad(+m[1])+':'+m[2] : '';
  save({id:uid(),text:at?m[3]:v,at,day:ymd(new Date()),done:false,created:Date.now()});
  $('#mnew').value='';
};
$('#pal').onclick = () => { bubOpen=!bubOpen; ls.set('dt.bub',bubOpen); paintBub(); };
$('#mclose').onclick = () => { bubOpen=false; ls.set('dt.bub',false); paintBub(); };
$('#mfull').onclick = () => setView('full');
$('#mini-btn').onclick = () => toggleMini();

function setView(v){
  ls.set('dt.view',v);
  desktop.window.setOptions(optsFor(v)).then(r=>{
    if(r.applied!=='now') showToast('Almost there','Quit the app and open it again to switch.');
    else if(!r.reloading) location.reload();
  }).catch(e=>{ ls.set('dt.view',mini?'mini':'full'); console.error(e); showToast('Could not switch',String(e.message||e)); });
}
async function toggleMini(){
  if(!desktop?.window) return;
  if(mini) return setView('full');
  const st = await desktop.permissions.request(['overlay']).catch(()=>null);
  if(st?.overlay==='granted') setView('mini');
  else showToast('Companion mode needs permission','Allow the floating window in this app\'s Permissions (app menu), then try again.');
}
function enterMini(){
  mini = true; root.classList.add('mini'); $('#mini').hidden = false; paintBub(); renderMini();
  const p = ls.get('dt.miniPos',null);
  (p ? desktop.window.setBounds({x:p.x,y:p.y}) : desktop.window.place({anchor:'bottom_right',margin:12})).catch(console.error);
  setInterval(async()=>{ const b=await desktop.window.getBounds().catch(()=>null); if(b) ls.set('dt.miniPos',{x:b.x,y:b.y}); }, 5000);
  // Clicks on the see-through parts go to whatever is behind the window
  if(plat==='darwin'||plat==='win32'){
    let through = null;
    const pass = v => { if(v===through) return; through=v; desktop.window.setIgnoreMouseEvents(v,{forward:true}).catch(()=>{}); };
    document.addEventListener('mousemove', e => pass(!e.target.closest('.hit')));
    pass(true);
  }
}

/* ---------- desktop app ---------- */
function drawIcon(){
  const c=document.createElement('canvas'); c.width=c.height=256; const x=c.getContext('2d');
  const g=x.createLinearGradient(0,24,0,232); g.addColorStop(0,'#ffffff'); g.addColorStop(1,'#e6e8ec');
  x.save(); x.shadowColor='rgba(0,0,0,.3)'; x.shadowBlur=10; x.shadowOffsetY=4;
  x.fillStyle=g; x.beginPath(); x.roundRect(24,24,208,208,47); x.fill(); x.restore();
  x.fillStyle='#0a78f0'; x.beginPath(); x.arc(128,128,66,0,7); x.fill();
  x.strokeStyle='#fff'; x.lineWidth=17; x.lineCap='round'; x.lineJoin='round';
  x.beginPath(); x.moveTo(98,130); x.lineTo(120,152); x.lineTo(160,106); x.stroke();
  return c.toDataURL('image/png');
}
function trayIcon(){
  const c=document.createElement('canvas'); c.width=c.height=36; const x=c.getContext('2d');
  x.strokeStyle='#000'; x.lineWidth=3.5; x.lineCap='round'; x.lineJoin='round';
  x.strokeRect(5,5,26,26); x.beginPath(); x.moveTo(11,18); x.lineTo(16,23); x.lineTo(25,12); x.stroke();
  return c.toDataURL('image/png');
}
function updateBadges(){
  if(!desktop?.app) return;
  const n = openToday().length;
  desktop.app.dock.setBadge(n?String(n):'').catch(()=>{});
  if(canTray) desktop.tray.set({icon:trayIcon(), title:n?n+' left':'', toolTip:n?n+' tasks left today':'All done today',
    menu:[{label:'Open todo list',click:()=>desktop.window.show()},
          {label:'Remind me now',click:()=>remind(true)},
          {label:S.on?'Pause reminders':'Resume reminders',click:()=>{ S.on=!S.on; paintSettings(); if(S.on) schedule(); else { saveS(); tick(); } updateBadges(); }}]
  }).catch(()=>{ canTray=false; });
}
async function checkPerms(){
  const st = await desktop.permissions.state().catch(()=>({}));
  canNotify = st.notifications==='granted'; canTray = st['menu-bar']==='granted';
  const need = ['notifications','menu-bar'].filter(k=>st[k]==='prompt'||st[k]==='denied');
  $('#perm').hidden = !need.length;
  $('#permnote').textContent = need.some(k=>st[k]==='denied')?'Notifications or the menu bar count are turned off.':'Get reminders as Mac notifications, with a count in the menu bar.';
  $('#mode').textContent = canNotify?'Reminders arrive as notifications. '+(canTray?'They keep coming after you close the window, until you quit the app.':'Keep this window open to receive them.'):'Reminders show here while this window is open.';
  updateBadges();
  return st;
}
$('#permbtn').onclick=async()=>{
  const st = await desktop.permissions.state().catch(()=>({}));
  if(['notifications','menu-bar'].some(k=>st[k]==='denied')) await desktop.permissions.manage().catch(console.error);
  else await desktop.permissions.request(['notifications','menu-bar']).catch(console.error);
  checkPerms();
};
$('#instbtn').onclick=async()=>{
  const r = await desktop.install[ $('#instbtn').dataset.open?'open':'request' ]().catch(()=>'failed');
  if(r==='installed') $('#instbtn').textContent='Installed';
};

(async()=>{
  desktop = await use('desktop');
  if(desktop?.app){
    desktop.app.dock.setIcon(drawIcon()).catch(console.error);
    checkPerms();
    plat = await desktop.os.platform().catch(()=>'');
    let want = ls.get('dt.view','full');
    if(want==='mini' && await desktop.permissions.state('overlay').catch(()=>'')!=='granted') want='full';
    $('#mini-btn').hidden = false;
    desktop.window.setOptions(optsFor(want)).then(r=>{
      if(r.applied!=='now') return;
      if(want==='mini') enterMini(); else if(plat==='darwin') root.classList.add('app');
    }).catch(console.error);
    if(plat==='darwin'){
      desktop.Menu.setApplicationMenu([
        {label:'File',submenu:[{label:'New Task',accelerator:'CmdOrCtrl+N',click:()=>$('#newt').focus()}]},
        {role:'editMenu'},
        {label:'View',submenu:[{label:'Today',accelerator:'CmdOrCtrl+T',click:()=>go(ymd(new Date()))},
          {label:'Previous Day',accelerator:'CmdOrCtrl+[',click:()=>go(plus(view,-1))},
          {label:'Next Day',accelerator:'CmdOrCtrl+]',click:()=>go(plus(view,1))},
          {type:'separator'},
          {label:'Toggle Sidebar',accelerator:'Ctrl+Cmd+S',click:()=>toggleSide()},
          {label:want==='mini'?'Full Window':'Companion Mode',accelerator:'CmdOrCtrl+Shift+M',click:()=>toggleMini()}]},
        {role:'windowMenu'}]).catch(console.error);
    }
  } else if(desktop?.install){
    const s = await desktop.install.state().catch(()=>'unavailable');
    if(s==='available' || (s==='installed' && desktop.install.open)){
      $('#inst').hidden=false;
      if(s==='installed'){ $('#instbtn').textContent='Open app'; $('#instbtn').dataset.open='1'; }
    }
  }
})();

/* ---------- sync across devices (db) ---------- */
(async()=>{
  try{
    const [d,u] = await Promise.all([use('db'),use('user')]);
    if(!d||!u) return;
    const id = await u.id(); if(!id) return;
    db = d; col = 'data/users/'+id;
    for(const pid of [...pending]){ const it=items.get(pid); if(it) db.doc(col+'/'+pid).set(it).then(()=>{pending.delete(pid);mirror();}).catch(()=>{}); else pending.delete(pid); }
    db.collection(col).onSnapshot(snap=>{
      if(snap.metadata?.fromCache && !snap.docs.length) return;
      const next = new Map();
      snap.docs.forEach(s=>{ const v=s.data(); if(v&&v.id) next.set(v.id,{...v}); });
      for(const pid of pending){ const it=items.get(pid); if(it) next.set(pid,it); }
      items = next; mirror(); carryOver();
      $('#store').textContent='Saved to your Claude account';
      if(!document.querySelector('.edit')) render();
    }, err=>console.error(err));
  }catch(e){ console.error(e); }
})();

carryOver(); paintSettings(); render(); tick();
setInterval(()=>{ tick(); renderMini(); }, 15000);
let lastDay = ymd(new Date());
setInterval(()=>{ const t=ymd(new Date()); if(t!==lastDay){ const on=view===lastDay; lastDay=t; carryOver(); on?go(t):render(); } }, 60000);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) tick(); });
}
