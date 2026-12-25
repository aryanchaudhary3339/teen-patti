// Teen Patti chips — virtual money tracker for playing with real cards.
import {initializeApp} from 'firebase/app';
import {getAuth,signInAnonymously,onAuthStateChanged} from 'firebase/auth';
import {getFirestore,doc,getDoc,setDoc,onSnapshot,runTransaction} from 'firebase/firestore';
import {firebaseConfig} from './firebase-config.js';
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const ls={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}}};
let fs=null,me=null,code='',S=null,unsub=null,joining=false,tmr=null;

function toast(t){const e=$('toast');e.textContent=t;e.hidden=false;clearTimeout(e._t);e._t=setTimeout(()=>e.hidden=true,3200)}
function msg(t){$('msg').textContent=t}
function show(id){for(const s of['home','lobby','table'])$(s).hidden=s!==id}

/* ---------- game helpers ---------- */
const pl=(st,id)=>st.players.find(p=>p.id===id);
const nm=(st,id)=>pl(st,id)?.name||'Someone';
const idx=(st,id)=>st.players.findIndex(p=>p.id===id);
const live=(st,id)=>{const s=st.hand?.inn[id];return !!s&&!s.packed};
const activeIds=st=>st.players.map(p=>p.id).filter(id=>live(st,id));
function step(st,from,dir){const n=st.players.length;for(let k=1;k<=n;k++){const i=((from+dir*k)%n+n)%n;if(live(st,st.players[i].id))return i}return -1}
const log=(st,t)=>{st.hand.log.unshift(t);st.hand.log.length=Math.min(st.hand.log.length,40)};
const myTurn=st=>st.hand?.phase==='bet'&&st.players[st.hand.turn]?.id===me;
const isHost=st=>st.host===me;
function pay(st,id,a){const p=pl(st,id);p.bal-=a;st.hand.pot+=a;st.hand.inn[id].put+=a}
const canRaise=st=>!st.set.chaal||st.hand.stake*4<=st.set.chaal;
function ssTarget(st){
  const h=st.hand;if(!st.set.ss||!myTurn(st)||!h.inn[me].seen||activeIds(st).length<3)return null;
  const t=st.players[step(st,h.turn,-1)].id;return h.inn[t].seen?t:null}
function potHit(st){const h=st.hand;if(st.set.pot&&h.pot>=st.set.pot){h.phase='show';h.showIds=activeIds(st);log(st,'Pot limit reached — everyone shows!');return true}return false}
function winHand(st,id){const h=st.hand;pl(st,id).bal+=h.pot;log(st,`${nm(st,id)} won ${fmt(h.pot)}`);h.won=h.pot;h.pot=0;h.phase='done';h.winner=id}
function doPack(st,id){st.hand.inn[id].packed=true;log(st,`${nm(st,id)} packed`);const a=activeIds(st);if(a.length===1)winHand(st,a[0]);else st.hand.turn=step(st,idx(st,id),1)}
function startHand(st){
  const n=st.players.length,boot=st.set.boot,ok=st.players.filter(p=>p.bal>=boot);
  if(ok.length<2){toast('Need at least 2 players with enough money for the boot. Host can give a Rebuy.');return false}
  const dealer=st.hand?(st.hand.dealer+1)%n:0,inn={};let pot=0;
  ok.forEach(p=>{p.bal-=boot;pot+=boot;inn[p.id]={seen:false,packed:false,put:boot}});
  st.hand={no:(st.hand?.no||0)+1,dealer,pot,stake:boot,phase:'bet',inn,log:[],turn:0};
  st.hand.turn=step(st,dealer,1);
  log(st,`Hand ${st.hand.no}: boot ${fmt(boot)} from ${ok.length} players. Deal the cards!`);
}
function bet(st,kind){
  if(!myTurn(st))return false;const h=st.hand,s=h.inn[me],p=pl(st,me);
  let stake=h.stake;if(kind==='raise'){if(!canRaise(st))return false;stake*=2}
  const a=stake*(s.seen?2:1);if(p.bal<a){toast('Not enough money — ask the host for a Rebuy, or Pack');return false}
  pay(st,me,a);h.stake=stake;
  log(st,`${p.name} ${s.seen?'chaal':'blind'} ${kind==='raise'?'raised ':''}${fmt(a)}`);
  if(!potHit(st))h.turn=step(st,h.turn,1);
}
function settle(st){
  const rows=st.players.map(p=>({n:p.name,in:st.set.start*(p.buy||1),now:p.bal})).map(r=>({...r,net:r.now-r.in}));
  const cr=rows.filter(r=>r.net>0).map(r=>({n:r.n,v:r.net})).sort((a,b)=>b.v-a.v);
  const dr=rows.filter(r=>r.net<0).map(r=>({n:r.n,v:-r.net})).sort((a,b)=>b.v-a.v);
  const pays=[];let i=0,j=0;
  while(i<dr.length&&j<cr.length){const v=Math.min(dr[i].v,cr[j].v);if(v>0)pays.push([dr[i].n,cr[j].n,v]);dr[i].v-=v;cr[j].v-=v;if(!dr[i].v)i++;if(!cr[j].v)j++}
  return{rows,pays};
}

/* ---------- saving (Firestore transaction, so two phones can't clash) ---------- */
async function act(fn){
  if(!code)return;
  try{
    await runTransaction(fs,async tx=>{
      const snap=await tx.get(roomRef(code));if(!snap.exists())throw new Error('Table not found');
      const cur=snap.data(),st=JSON.parse(JSON.stringify(cur));
      if(fn(st)===false)return;
      st.prev=JSON.stringify({...cur,prev:null});st.ver=(cur.ver||0)+1;st.at=Date.now();st.ids=st.players.map(p=>p.id);
      tx.set(roomRef(code),st);
    });
  }catch(e){toast('Could not save: '+(e?.message||e))}
}
const A={
  see:()=>act(st=>{const s=st.hand?.inn[me];if(!s||s.seen||s.packed||st.hand.phase==='done')return false;s.seen=true;log(st,`${nm(st,me)} saw cards`)}),
  chaal:()=>act(st=>bet(st,'chaal')),
  raise:()=>act(st=>bet(st,'raise')),
  pack:()=>act(st=>{if(!myTurn(st))return false;doPack(st,me)}),
  show:()=>act(st=>{
    if(!myTurn(st)||activeIds(st).length!==2)return false;const h=st.hand,a=h.stake*(h.inn[me].seen?2:1);
    if(pl(st,me).bal<a){toast('Not enough money for show');return false}
    pay(st,me,a);h.phase='show';h.showIds=activeIds(st);log(st,`${nm(st,me)} asked for a show (${fmt(a)})`)}),
  ss:()=>act(st=>{
    const t=ssTarget(st);if(!t)return false;const h=st.hand,a=h.stake*2;
    if(pl(st,me).bal<a){toast('Not enough money for side show');return false}
    pay(st,me,a);log(st,`${nm(st,me)} asked ${nm(st,t)} for a side show (${fmt(a)})`);
    if(potHit(st))return;h.phase='ss';h.ss={from:me,to:t}}),
  ssno:()=>act(st=>{const h=st.hand;if(h?.phase!=='ss'||h.ss.to!==me)return false;log(st,`${nm(st,me)} refused the side show`);h.phase='bet';h.turn=step(st,idx(st,h.ss.from),1);h.ss=null}),
  ssyes:()=>act(st=>{const h=st.hand;if(h?.phase!=='ss'||h.ss.to!==me)return false;log(st,`${nm(st,me)} accepted — compare cards privately`);h.phase='ssc'}),
  sslose:id=>act(st=>{const h=st.hand;if(h?.phase!=='ssc'||![h.ss.from,h.ss.to].includes(me))return false;
    h.inn[id].packed=true;log(st,`${nm(st,id)} lost the side show and packed`);h.phase='bet';h.turn=step(st,idx(st,h.ss.from),1);h.ss=null}),
  win:id=>act(st=>{const h=st.hand;if(h?.phase!=='show'||!(h.showIds.includes(me)||isHost(st)))return false;winHand(st,id)}),
  next:()=>act(st=>{if(st.hand?.phase!=='done')return false;return startHand(st)}),
  start:()=>act(st=>{if(!isHost(st)||st.status!=='lobby')return false;if(startHand(st)===false)return false;st.status='playing'}),
  rebuy:id=>act(st=>{const p=pl(st,id);if(!p||!isHost(st))return false;p.bal+=st.set.start;p.buy=(p.buy||1)+1;st.hand&&log(st,`${p.name} rebought ${fmt(st.set.start)}`);toast(`Gave ${p.name} ${fmt(st.set.start)}`)}),
  undo:()=>act(st=>{if(!isHost(st)||!st.prev)return false;const p=JSON.parse(st.prev);Object.keys(st).forEach(k=>delete st[k]);Object.assign(st,p);toast('Last action undone')}),
  end:()=>act(st=>{if(!isHost(st))return false;st.status='ended';if(st.hand&&st.hand.phase!=='done'){st.players.forEach(p=>{const s=st.hand.inn[p.id];if(s)p.bal+=s.put});st.hand.pot=0;st.hand.phase='done';log(st,'Game ended — this hand was cancelled and bets returned')}}),
  kick:id=>act(st=>{if(!isHost(st)||st.status!=='lobby'||id===me)return false;st.players=st.players.filter(p=>p.id!==id)}),
};

/* ---------- render ---------- */
function render(){
  const st=S;if(!st)return;const inRoom=!!pl(st,me);
  if(!inRoom&&!joining){show('home');return}
  if(st.status==='lobby'){show('lobby');renderLobby(st)}
  else{show('table');renderTable(st)}
  if(st.status==='ended'&&!render.ended){render.ended=1;openSettle()}
  if(!$('sheet').hidden)fillSettle();
}
function renderLobby(st){
  $('lCode').textContent=st.code;$('lCount').textContent=`(${st.players.length}/6)`;
  $('lPlayers').innerHTML=st.players.map(p=>`<li><span>${esc(p.name)}${p.id===st.host?' · host':''}${p.id===me?' (you)':''}</span>${isHost(st)&&p.id!==me?`<button class="o" data-a="kick" data-id="${esc(p.id)}">Remove</button>`:fmt(p.bal)}</li>`).join('');
  const s=st.set;$('lRules').textContent=`Start ${fmt(s.start)} · Boot ${fmt(s.boot)} · Chaal limit ${s.chaal?fmt(s.chaal):'none'} · Pot limit ${s.pot?fmt(s.pot):'none'} · Side show ${s.ss?'on':'off'}`;
  $('startBtn').hidden=!isHost(st);$('startBtn').disabled=st.players.length<2;$('lWait').hidden=isHost(st);
}
function btn(a,label,sub,cls='',dis=false,id=''){return`<button class="${cls}" data-a="${a}"${id?` data-id="${esc(id)}"`:''}${dis?' disabled':''}>${esc(label)}${sub?`<small>${esc(sub)}</small>`:''}</button>`}
function renderTable(st){
  const h=st.hand;$('tCode').textContent=st.code;$('tHand').textContent=st.status==='ended'?'Game over':h?`Hand ${h.no}`:'';
  $('tPot').textContent=fmt(h?.phase==='done'?h.won:h?.pot||0);
  $('tStake').textContent=h?.phase==='done'?`Won by ${nm(st,h.winner)}`:h?`Stake: blind ${fmt(h.stake)} · seen ${fmt(h.stake*2)}${st.set.pot?` · pot limit ${fmt(st.set.pot)}`:''}`:'';
  $('tSeats').innerHTML=st.players.map((p,i)=>{
    const s=h?.inn[p.id],turn=h?.phase==='bet'&&h.turn===i;
    const tag=!s?'<span class="tag">Sitting out</span>':s.packed?'<span class="tag pk">Packed</span>':s.seen?'<span class="tag seen">Seen</span>':'<span class="tag">Blind</span>';
    return`<div class="seat${turn?' turn':''}${s?.packed?' pk':''}">${h&&h.dealer===i?'<span class="dl" title="Dealer">D</span>':''}<div class="n">${esc(p.name)}${p.id===me?' (you)':''}</div><div class="b">${fmt(p.bal)}</div>${tag}${s?` <span class="mute">in ${fmt(s.put)}</span>`:''}${isHost(st)?`<button class="o" style="min-height:34px;width:100%;margin-top:6px;font-size:14px" data-a="rebuy" data-id="${esc(p.id)}">+ Rebuy ${fmt(st.set.start)}</button>`:''}</div>`}).join('');
  $('tLog').innerHTML=(h?.log||[]).map(l=>`<li>${esc(l)}</li>`).join('');
  $('undoBtn').hidden=!isHost(st)||!st.prev;$('endBtn').hidden=!isHost(st)||st.status==='ended';
  $('rebuyBtn').hidden=true;
  $('tPanel').innerHTML=panel(st);
}
function panel(st){
  const h=st.hand,mine=h?.inn[me],p=pl(st,me);
  if(st.status==='ended')return`<h3>Game over</h3><button class="g" data-a="settle" style="width:100%">See who pays whom</button>`;
  if(!h)return'<h3>Starting…</h3>';
  const seeBtn=mine&&!mine.packed&&!mine.seen?btn('see','See my cards','You can bet 2× after','o'):'';
  if(h.phase==='done'){
    return`<h3>🏆 ${esc(nm(st,h.winner))} won ${fmt(h.won)}</h3><p class="mute" style="margin-top:-4px">Collect the cards and shuffle. Next dealer: ${esc(st.players[(h.dealer+1)%st.players.length]?.name)}</p><button class="g" data-a="next" style="width:100%">Deal next hand</button>`}
  if(h.phase==='show'){
    const can=h.showIds.includes(me)||isHost(st);
    return`<h3>Show! Turn your cards over.</h3><p class="mute" style="margin-top:-4px">${can?'Who has the best hand?':'Waiting for the players in the show to pick the winner…'}</p>${can?`<div class="acts">${h.showIds.map(id=>btn('win',nm(st,id),'wins the pot','g',false,id)).join('')}</div>`:''}`}
  if(h.phase==='ss'){
    if(h.ss.to===me)return`<h3>${esc(nm(st,h.ss.from))} wants a side show with you</h3><div class="acts">${btn('ssyes','Accept','compare privately','g')}${btn('ssno','Refuse','','o')}</div>`;
    return`<h3>Side show: waiting for ${esc(nm(st,h.ss.to))} to answer…</h3>${seeBtn}`}
  if(h.phase==='ssc'){
    if([h.ss.from,h.ss.to].includes(me))return`<h3>Compare your cards privately. Who lost?</h3><p class="mute" style="margin-top:-4px">If they're equal, the one who asked loses.</p><div class="acts">${[h.ss.from,h.ss.to].map(id=>btn('sslose',nm(st,id),'lost & packs','r',false,id)).join('')}</div>`;
    return`<h3>${esc(nm(st,h.ss.from))} and ${esc(nm(st,h.ss.to))} are comparing cards…</h3>${seeBtn}`}
  if(!mine)return`<h3>You're sitting out this hand</h3><p class="mute">Waiting for ${esc(nm(st,st.players[h.turn]?.id))}.</p>`;
  if(mine.packed)return`<h3>You packed this hand</h3><p class="mute">Waiting for ${esc(nm(st,st.players[h.turn]?.id))}.</p>`;
  if(!myTurn(st))return`<h3>Waiting for ${esc(nm(st,st.players[h.turn]?.id))}…</h3>${seeBtn}`;
  const m=mine.seen?2:1,c=h.stake*m,r=h.stake*2*m,two=activeIds(st).length===2,t=ssTarget(st);
  return`<h3>Your turn — you're ${mine.seen?'seen':'blind'}</h3><div class="acts">
    ${btn('chaal',mine.seen?'Chaal':'Blind',fmt(c),'g',p.bal<c)}
    ${btn('raise','Raise',canRaise(st)?fmt(r):'chaal limit','g',!canRaise(st)||p.bal<r)}
    ${two?btn('show','Show',fmt(c),'',p.bal<c):''}
    ${st.set.ss&&!two&&mine.seen?btn('ss','Side show',t?`with ${nm(st,t)} · ${fmt(h.stake*2)}`:'needs seen player before you','',!t||p.bal<h.stake*2):''}
    ${btn('pack','Pack','fold your cards','r')}
    ${seeBtn}</div>`;
}
function openSettle(){$('sheet').hidden=false;fillSettle()}
function fillSettle(){
  const{rows,pays}=settle(S);
  $('sBody').innerHTML=rows.map(r=>`<tr><td>${esc(r.n)}</td><td>${fmt(r.in)}</td><td>${fmt(r.now)}</td><td class="${r.net>0?'pos':r.net<0?'neg':''}">${r.net>0?'+':''}${fmt(r.net).replace('₹-','-₹')}</td></tr>`).join('');
  $('sPay').innerHTML=pays.length?pays.map(([a,b,v])=>`<li>${esc(a)} → ${esc(b)} &nbsp; ${fmt(v)}</li>`).join(''):'<li>All square — nobody owes anything.</li>';
  const live=S.hand&&S.hand.phase!=='done'&&S.hand.pot;
  $('sNote').textContent=(live?`${fmt(S.hand.pot)} is still in the pot, so settle after this hand ends. `:'')+'Virtual money only — just for keeping score.';
}

/* ---------- rooms ---------- */
const roomRef=c=>doc(fs,'rooms',c);
function subscribe(c){
  unsub?.();code=c;ls.set('tp_room',c);render.ended=0;
  clearTimeout(tmr);tmr=setTimeout(()=>{if(!S)msg('Still connecting… check your internet.')},10000);
  unsub=onSnapshot(roomRef(c),{includeMetadataChanges:true},snap=>{
    clearTimeout(tmr);
    if(!snap.exists()){if(!snap.metadata.fromCache){S=null;ls.set('tp_room',null);joining=false;show('home');msg('That table no longer exists.')}return}
    S=snap.data();
    if(joining&&!pl(S,me)&&!snap.metadata.fromCache)addMe();
    else if(pl(S,me))joining=false;
    render();
  },e=>{clearTimeout(tmr);msg('Could not open the table: '+(e?.message||e))});
}
function addMe(){
  const name=$('nm').value.trim()||'Player';
  act(st=>{if(pl(st,me))return false;if(st.players.length>=6){toast('Table is full (6 players)');joining=false;return false}
    st.players.push({id:me,name,bal:st.set.start,buy:1});st.hand&&log(st,`${name} joined — plays from next hand`)});
}
async function join(c){
  if(!me)return msg('Still connecting… try again in a moment.');
  c=c.toUpperCase().replace(/[^A-Z]/g,'');if(c.length!==4)return msg('Enter the 4-letter room code.');
  if(!$('nm').value.trim())return msg('Enter your name first.');
  ls.set('tp_name',$('nm').value.trim());msg('Joining…');
  try{const snap=await getDoc(roomRef(c));if(!snap.exists())return msg('No table with code '+c+'.');if(snap.data().game==='poker')return msg('That code is a Poker table — tap Play Poker below.')}catch(e){return msg('Could not reach the table: '+(e?.message||e))}
  joining=true;S=null;subscribe(c);msg('');
}
async function create(){
  if(!me)return msg('Still connecting… try again in a moment.');
  const name=$('nm').value.trim();if(!name)return msg('Enter your name first.');ls.set('tp_name',name);
  const n=id=>Math.max(0,Math.floor(+$(id).value||0));
  const set={start:n('sStart'),boot:n('sBoot'),chaal:n('sChaal'),pot:n('sPot'),ss:$('sSS').checked};
  if(set.start<1||set.boot<1)return msg('Starting money and boot must be more than 0.');
  if(set.boot>set.start)return msg('Boot cannot be more than starting money.');
  const L='ABCDEFGHJKMNPQRSTUVWXYZ';let c='';msg('Creating…');
  try{for(let t=0;t<5;t++){c=Array.from({length:4},()=>L[Math.floor(Math.random()*L.length)]).join('');if(!(await getDoc(roomRef(c))).exists())break}
    const st={code:c,host:me,status:'lobby',set,players:[{id:me,name,bal:set.start,buy:1}],ids:[me],hand:null,ver:1,at:Date.now(),prev:null};
    await setDoc(roomRef(c),st);subscribe(c);msg('');
  }catch(e){msg('Could not create the table: '+(e?.message||e))}
}
function leave(){unsub?.();unsub=null;S=null;code='';joining=false;ls.set('tp_room',null);show('home')}

/* ---------- events ---------- */
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.a==='settle')return openSettle();
  if(b.dataset.a&&A[b.dataset.a])return A[b.dataset.a](b.dataset.id);
  if(b.classList.contains('leave'))return leave();
});
$('joinBtn').onclick=()=>join($('jc').value);
$('jc').onkeydown=e=>{if(e.key==='Enter')join($('jc').value)};
$('createBtn').onclick=create;
$('startBtn').onclick=()=>A.start();

$('undoBtn').onclick=()=>A.undo();
$('endBtn').onclick=()=>A.end();
$('settleBtn').onclick=openSettle;
$('closeSheet').onclick=()=>$('sheet').hidden=true;
$('copyBtn').onclick=async()=>{try{await navigator.clipboard.writeText(inviteText());toast('Invite copied')}catch(e){toast('Code: '+code)}};

/* ---------- boot ---------- */
function inviteText(){const web=/^https:/.test(location.href)&&!/localhost/.test(location.host);return`Join my Teen Patti table! Code: ${code}`+(web?`\n${location.origin}${location.pathname}#${code}`:'')}
$('nm').value=ls.get('tp_name')||'';
const hc=location.hash.slice(1).toUpperCase();if(/^[A-Z]{4}$/.test(hc))$('jc').value=hc;
if(String(firebaseConfig.apiKey).includes('PASTE')){msg('Setup needed: paste your Firebase settings into src/firebase-config.js (see README).')}
else{
  msg('Connecting…');
  const fapp=initializeApp(firebaseConfig);fs=getFirestore(fapp);const auth=getAuth(fapp);
  onAuthStateChanged(auth,u=>{if(!u)return;me=u.uid;msg('');const r=ls.get('tp_room');if(r&&!code)subscribe(r)});
  signInAnonymously(auth).catch(e=>msg('Could not connect: '+(e?.message||e)+' — is Anonymous sign-in turned on in Firebase?'));
}
if('serviceWorker' in navigator&&!window.Capacitor&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
