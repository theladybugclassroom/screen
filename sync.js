/* Classroom Screen sync: keeps the same setup on every device that has the same private sync code.
   It uses a Firebase Realtime Database. Paste the database address between the quotes below. */
{const DB_URL='https://classroom-screen-c5832-default-rtdb.firebaseio.com';

const API=DB_URL.trim().replace(/\/+$/,''),LS=localStorage;
const CODE_K='csync-code',BASE_K='csync-base',DEV_K='csync-dev';
/* things that stay on each device: which screen is open, drawings, PDFs, prize counts, sticks already pulled, the lamp */
const LOCAL_ONLY=new Set(['curScreen','sldCur','sldIdx','ink','inkColor','inkSize','dockMin','trMini','stRem','cCount','gCount','wCount','lampOn','lampColor',
  /* where cards sit and how big they are: each screen is a different size, and the page adjusts these by itself */
  'pos','cardScale','agSize','tmSize','vSize','lampSize','capySize','sundaeSize','gumSize','wheelSize','clawSize','stickSize','trW']);
const parts=k=>{const m=/^hcs2-(?:s(\d+)-)?([A-Za-z0-9_]+)$/.exec(k);return m?{scr:m[1]?+m[1]:1,name:m[2]}:null};
const synced=k=>{const p=parts(k);return !!p&&!LOCAL_ONLY.has(p.name)};
const hash=s=>{if(s==null)return '';let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}
  a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return (b>>>0).toString(36)+(a>>>0).toString(36)+s.length.toString(36)};
const parse=(s,d)=>{try{const v=JSON.parse(s);return v==null?d:v}catch(e){return d}};
/* a reminder's "already shown today" mark belongs to each device, so it is never sent */
const read=k=>{const s=LS.getItem(k);if(k!=='hcs2-rems'||s==null)return s;const a=parse(s,null);return Array.isArray(a)?JSON.stringify(a.map(r=>({...r,last:''}))):s};
const write=(k,v)=>{if(v==null){LS.removeItem(k);return}
  if(k==='hcs2-rems'){const old=parse(LS.getItem(k),[]),a=parse(v,null);if(Array.isArray(a)&&Array.isArray(old))v=JSON.stringify(a.map(r=>{const o=old.find(x=>x.id===r.id&&x.time===r.time);return o?{...r,last:o.last}:r}))}
  LS.setItem(k,v)};
const localKeys=()=>{const a=[];for(let i=0;i<LS.length;i++){const k=LS.key(i);if(synced(k))a.push(k)}return a};
const dev=LS.getItem(DEV_K)||(()=>{const d=Math.random().toString(36).slice(2,12);LS.setItem(DEV_K,d);return d})();
const norm=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const pretty=c=>c.replace(/(.{4})(?=.)/g,'$1-');
const url=c=>API+'/boards/'+c+'.json';

let code=norm(LS.getItem(CODE_K)),base=parse(LS.getItem(BASE_K),{}),es=null,ready=false,sending=false,seen={},dirtyAt=0,retryAt=0,needReload=false,needBoard=false,reconnect=0,lastTouch=0;
const saveBase=()=>LS.setItem(BASE_K,JSON.stringify(base));

/* ---- sending ---- */
const dirty=()=>{const out={},keys=new Set([...localKeys(),...Object.keys(base).filter(k=>base[k]!=='')]);
  keys.forEach(k=>{const v=read(k);if(v!=null&&v.length>2e6)return;if(hash(v)!==(base[k]||''))out[k]=v});return out};
const entry=v=>v==null?{x:true,t:{'.sv':'timestamp'},d:dev}:{v,t:{'.sv':'timestamp'},d:dev};
const send=async keep=>{if(!code||!ready||sending)return;const ch=dirty(),ks=Object.keys(ch);if(!ks.length)return;
  sending=true;const body={};ks.forEach(k=>body[k]=entry(ch[k]));const c=code;
  try{const r=await fetch(url(c)+'?print=silent',{method:'PATCH',body:JSON.stringify(body),keepalive:!!keep});if(!r.ok)throw 0;
    if(c===code){ks.forEach(k=>base[k]=hash(ch[k]));saveBase();status('ok')}}
  catch(e){retryAt=Date.now()+8000;dirtyAt=retryAt;status('off')}
  sending=false};
const scan=()=>{let ch=false;const now={};localKeys().forEach(k=>now[k]=LS.getItem(k));
  for(const k of new Set([...Object.keys(now),...Object.keys(seen)]))if(now[k]!==seen[k])ch=true;
  seen=now;if(ch)dirtyAt=Date.now()};

/* ---- receiving ---- */
const curScr=()=>+LS.getItem('hcs2-curScreen')||1;
const applied=k=>{const p=parts(k);
  if(p.name==='screens'||p.name==='rems'){needReload=true;return}
  if(p.scr!==curScr())return;
  if(p.name==='mmd'){if(window.__mmdApply)needBoard=true;return}
  needReload=true};
const take=(k,e,full)=>{if(!synced(k)||!e||typeof e!=='object')return;
  if(e.d===dev&&!full)return;
  const rv=e.x||typeof e.v!=='string'?null:e.v,rh=hash(rv),lh=hash(read(k)),b=base[k]||'';
  if(rh===lh){base[k]=rh;return}
  if(e.d===dev||rh===b)return; /* this device has the newer version; send() picks it up */
  try{write(k,rv)}catch(err){return}
  base[k]=rh;const s=LS.getItem(k);if(s==null)delete seen[k];else seen[k]=s;applied(k)};
const onData=(ev,patch)=>{let m;try{m=JSON.parse(ev.data)}catch(e){return}const p=m.path.split('/').filter(Boolean);
  if(!p.length){const all=m.data||{};Object.keys(all).forEach(k=>take(k,all[k],!patch));if(!patch){ready=true;dirtyAt=dirtyAt||1}}
  else if(p.length===1)take(p[0],m.data,false);
  saveBase();status('ok');settle()};
const close=()=>{if(es){es.close();es=null}ready=false;clearTimeout(reconnect)};
const connect=()=>{close();if(!API||!code)return;status('wait');
  const s=es=new EventSource(url(code));s.addEventListener('put',e=>{if(s===es)onData(e,false)});s.addEventListener('patch',e=>{if(s===es)onData(e,true)});
  const lost=()=>{if(s!==es)return;ready=false;status('off');if(s.readyState===2){clearTimeout(reconnect);reconnect=setTimeout(connect,12000)}};
  s.onerror=lost;s.addEventListener('cancel',()=>{if(s===es){s.close();lost()}})};

/* ---- showing changes: the Must Do board updates in place; anything else refreshes the page once nobody is using it ---- */
const typing=()=>{const a=document.activeElement;return !!a&&(a.isContentEditable||/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))};
const open=s=>[...document.querySelectorAll(s)].some(e=>!e.hidden&&e.getClientRects().length);
const busy=()=>typing()||Date.now()-lastTouch<6000||!!document.fullscreenElement||!!document.querySelector('[aria-label="Pause"]')||open('.sheet,.spanel,.pdflib,.gedit,.note,#drawLayer,.mmenu,#slideCard.sfull');
['pointerdown','pointermove','keydown'].forEach(t=>addEventListener(t,e=>{if(t!=='pointermove'||e.buttons)lastTouch=Date.now()},true));
let settleAt=0;const settle=()=>{settleAt=Date.now()+1500};
const show=()=>{if(Date.now()<settleAt)return;
  if(needBoard&&!typing()){needBoard=false;try{window.__mmdApply()}catch(e){needReload=true}}
  if(!needReload){pill.hidden=true;return}
  if(busy()||sending){pill.hidden=false;return}
  location.reload()};

/* ---- the Sync button and panel ---- */
const $=id=>document.getElementById(id),scr=$('screen');
const css=document.createElement('style');css.textContent=`.cspanel{width:min(520px,94vw)!important}
.cspanel p{margin:8px 0;font:700 15px/1.4 var(--body);color:var(--ink)}
.cspanel .cswarn{font-size:13px;color:var(--soft)}
.cspanel .csrow{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0}
.cspanel input{font:700 18px/1 monospace;letter-spacing:.06em;text-transform:uppercase;padding:9px 12px;border:2.5px solid var(--ink);border-radius:10px;background:#fff;color:var(--ink);flex:1;min-width:0;width:200px}
.cspanel .cscode{font:700 22px/1 monospace;letter-spacing:.06em;padding:10px 14px;border:2.5px dashed var(--ink);border-radius:10px;background:#fff;color:var(--ink)}
.cspanel .shead .round{font-size:22px;line-height:1}
.cspanel .cserr{color:#b3203a}
.cspill{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:100000;background:#fff}
.cspill[hidden],.cspanel [hidden]{display:none!important}`;document.head.append(css);
const pill=document.createElement('button');pill.type='button';pill.className='cspill';pill.hidden=true;pill.textContent='New changes. Tap to show';pill.onclick=()=>location.reload();scr.append(pill);
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;if(t==='button')e.type='button';return e};
const panel=el('section','sheet cspanel');panel.id='csPanel';panel.hidden=true;panel.setAttribute('aria-label','Sync devices');
($('sheet')?$('sheet').parentElement:scr).append(panel);
const btn=el('button');btn.id='csBtn';btn.setAttribute('aria-controls','csPanel');btn.setAttribute('aria-pressed','false');
btn.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 0 1 14-4.5L20 9M20 4v5h-5M20 13a8 8 0 0 1-14 4.5L4 15M4 20v-5h5"/></svg>Sync';
($('mmenu')||$('dock')).append(btn);
let state='',stEl=null,shown=false;
const TEXT={wait:'Connecting…',ok:'✓ Synced. Changes show up on your other devices.',off:'Not connected right now. Your changes are safe on this device and will sync when it reconnects.'};
const status=s=>{state=s;if(stEl)stEl.textContent=TEXT[s]||'';const r=$('remSync');if(code&&r&&s==='ok')r.textContent='✓ Synced with your sync code.'};
const openP=o=>{panel.hidden=!o;btn.setAttribute('aria-pressed',o);if(o){shown=false;draw()}};
const reset=()=>{close();code='';base={};LS.removeItem(CODE_K);LS.removeItem(BASE_K);needReload=needBoard=false};
const start=c=>{code=c;LS.setItem(CODE_K,c);saveBase();seen={};localKeys().forEach(k=>seen[k]=LS.getItem(k));connect()};
const create=async(b,err)=>{b.disabled=true;err.textContent='';const A='ABCDEFGHJKMNPQRSTUVWXYZ23456789',n=[];
  while(n.length<12)for(const x of crypto.getRandomValues(new Uint8Array(24)))if(x<A.length*8&&n.length<12)n.push(A[x%A.length]);
  const c=n.join(''),body={},b2={};localKeys().forEach(k=>{const v=read(k);if(v.length>2e6)return;body[k]=entry(v);b2[k]=hash(v)});
  try{const r=await fetch(url(c)+'?print=silent',{method:'PUT',body:JSON.stringify(body)});if(!r.ok)throw 0;base=b2;start(c);shown=true;draw()}
  catch(e){b.disabled=false;err.textContent='Could not reach the sync service. Check the internet connection, or the school filter may be blocking it.'}};
const join=async(inp,b,err)=>{const c=norm(inp.value);err.textContent='';if(c.length!==12){err.textContent='A sync code has 12 letters and numbers.';return}
  b.disabled=true;let all;try{const r=await fetch(url(c));if(!r.ok)throw 0;all=await r.json()}
  catch(e){b.disabled=false;err.textContent='Could not reach the sync service. Check the internet connection, or the school filter may be blocking it.';return}
  if(!all){b.disabled=false;err.textContent='No setup was found for that code. Check it and try again.';return}
  base={};localKeys().forEach(k=>{if(!all[k])LS.removeItem(k)});
  try{Object.keys(all).forEach(k=>{if(!synced(k))return;const e=all[k],v=e.x||typeof e.v!=='string'?null:e.v;write(k,v);base[k]=hash(v)})}
  catch(e){b.disabled=false;err.textContent='This device is out of storage space for the setup.';base={};return}
  LS.setItem(CODE_K,c);saveBase();location.reload()};
const draw=()=>{panel.textContent='';stEl=null;const h=el('div','shead'),x=el('button','round','×');x.setAttribute('aria-label','Close sync');x.onclick=()=>{openP(false);const m=$('moreBtn');if(m)m.focus()};h.append(el('span','lab','Sync devices'),x);panel.append(h);
  if(!API){panel.append(el('p','','Syncing is not set up yet.'));return}
  const err=el('p','cserr');err.setAttribute('aria-live','polite');
  if(code){stEl=el('p');stEl.setAttribute('aria-live','polite');panel.append(stEl);status(state);
    const r=el('div','csrow'),c=el('span','cscode',shown?pretty(code):'••••-••••-••••'),s=el('button','',shown?'Hide code':'Show code');s.onclick=()=>{shown=!shown;draw()};r.append(c,s);
    if(shown&&navigator.clipboard){const cp=el('button','','Copy');cp.onclick=()=>navigator.clipboard.writeText(pretty(code)).then(()=>cp.textContent='Copied',()=>{});r.append(cp)}
    const off=el('button','','Stop syncing on this device');off.onclick=()=>{if(!off.dataset.sure){off.dataset.sure=1;off.textContent='Tap again to stop';return}reset();draw()};
    const r2=el('div','csrow');r2.append(off);
    panel.append(r,el('p','cswarn','Enter this code on your other devices. Keep it private: anyone who has it can see and change your setup. Save it somewhere safe. PDFs, drawings and card positions stay on each device.'),r2);return}
  const mk=el('button','','Create my sync code');mk.onclick=()=>create(mk,err);const r=el('div','csrow');r.append(mk);
  const inp=el('input');inp.placeholder='XXXX-XXXX-XXXX';inp.maxLength=20;inp.autocomplete='off';inp.spellcheck=false;inp.setAttribute('aria-label','Sync code');
  const go=el('button','','Connect');go.onclick=()=>join(inp,go,err);inp.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter')go.click();if(e.key==='Escape')openP(false)});
  const r2=el('div','csrow');r2.append(inp,go);
  panel.append(el('p','','On the device that already has your setup:'),r,el('p','','On your other devices, enter that code:'),r2,el('p','cswarn','Connecting replaces the setup on this device with your synced one.'),err)};
btn.onclick=()=>{openP(panel.hidden);setTimeout(()=>{const m=$('mmenu'),b=$('moreBtn');if(m){m.hidden=true;if(b)b.setAttribute('aria-expanded','false')}},60)};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)openP(false)});

/* ---- go ---- */
if(API&&code){localKeys().forEach(k=>seen[k]=LS.getItem(k));dirtyAt=1;connect()}
setInterval(()=>{if(!code)return;scan();if(dirtyAt&&Date.now()-dirtyAt>900&&Date.now()>retryAt&&ready&&!sending){dirtyAt=0;send()}show()},500);
document.addEventListener('visibilitychange',()=>{if(document.hidden)send(true);else if(code&&!es)connect()});
addEventListener('pagehide',()=>send(true));
}
