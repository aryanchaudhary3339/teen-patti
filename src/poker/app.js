// Poker chips — No-limit Texas Hold'em money tracker for playing with real cards.
import {initializeApp} from 'firebase/app';
import {getAuth,signInAnonymously,onAuthStateChanged} from 'firebase/auth';
import {getFirestore,doc,getDoc,setDoc,onSnapshot,runTransaction} from 'firebase/firestore';
import {firebaseConfig} from '../firebase-config.js';
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const ls={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}}};
let fs=null,me=null,code='',S=null,unsub=null,joining=false,tmr=null,raiseTo=0,sel=[],panelKey='';
const STREETS=['Pre-flop','Flop','Turn','River'];

function toast(t){const e=$('toast');e.textContent=t;e.hidden=false;clearTimeout(e._t);e._t=setTimeout(()=>e.hidden=true,3200)}
function msg(t){$('msg').textContent=t}
function show(id){for(const s of['home','lobby','table'])$(s).hidden=s!==id}

/* ---------- game helpers ---------- */
const pl=(st,id)=>st.players.find(p=>p.id===id);
const nm=(st,id)=>pl(st,id)?.name||'Someone';
const idx=(st,id)=>st.players.findIndex(p=>p.id===id);
const isHost=st=>st.host===me;
const sIn=(st,id)=>st.hand?.inn[id];
const live=(st,id)=>{const s=sIn(st,id);return !!s&&!s.f};
const canAct=(st,id)=>{const s=sIn(st,id);return !!s&&!s.f&&!s.ai};
const ids=st=>st.players.map(p=>p.id).filter(id=>sIn(st,id));
const potTotal=st=>ids(st).reduce((a,id)=>a+sIn(st,id).t,0);
function step(st,from,pred){const n=st.players.length;for(let k=1;k<=n;k++){const i=((from+k)%n+n)%n;if(pred(st,st.players[i].id))return i}return -1}
const log=(st,t)=>{st.hand.log.unshift(t);st.hand.log.length=Math.min(st.hand.log.length,50)};
const myTurn=st=>st.hand?.phase==='bet'&&st.players[st.hand.turn]?.id===me;
function pay(st,id,a){const p=pl(st,id),s=sIn(st,id);a=Math.min(a,p.bal);p.bal-=a;s.b+=a;s.t+=a;if(p.bal===0)s.ai=true;return a}

function startHand(st){
const n=st.players.length,ok=st.players.filter(p=>p.bal>0);
if(ok.length<2){toast('Need at least 2 players with chips. The host can give a Rebuy.');return false}
const inn={};ok.forEach(p=>inn[p.id]={f:false,ai:false,a:false,b:0,t:0});
const prevD=st.hand?st.hand.dealer:-1;
st.hand={no:(st.hand?.no||0)+1,dealer:0,street:0,cur:0,minR:st.set.bb,inn,log:[],turn:0,phase:'bet',pots:null,sb:0,bb:0};
const h=st.hand,inH=(s,id)=>!!inn[id];
h.dealer=step(st,prevD,inH);
const heads=ok.length===2;
h.sb=heads?h.dealer:step(st,h.dealer,inH);
h.bb=step(st,h.sb,inH);
const sbId=st.players[h.sb].id,bbId=st.players[h.bb].id;
const a1=pay(st,sbId,st.set.sb),a2=pay(st,bbId,st.set.bb);
h.cur=Math.max(a1,a2);
log(st,`Hand ${h.no}: ${nm(st,sbId)} small blind ${fmt(a1)}, ${nm(st,bbId)} big blind ${fmt(a2)}. Deal 2 cards each.`);
h.turn=step(st,h.bb,canAct);
if(!pending(st).length)endStreet(st);
}
const pending=st=>{const h=st.hand;return ids(st).filter(id=>canAct(st,id)&&(!h.inn[id].a||h.inn[id].b<h.cur))};
function afterAction(st,i){
const h=st.hand,L=ids(st).filter(id=>live(st,id));
if(L.length===1){const w=L[0],amt=potTotal(st);pl(st,w).bal+=amt;log(st,`Everyone else folded — ${nm(st,w)} wins ${fmt(amt)}`);h.pots=[{amt,e:[w],won:[w]}];h.phase='done';return}
if(!pending(st).length)return endStreet(st);
h.turn=step(st,i,(s,id)=>canAct(s,id)&&(!h.inn[id].a||h.inn[id].b<h.cur));
}
function endStreet(st){
const h=st.hand;h.street++;h.cur=0;h.minR=st.set.bb;
ids(st).forEach(id=>{h.inn[id].b=0;h.inn[id].a=false});
const actors=ids(st).filter(id=>canAct(st,id));
if(h.street>3||actors.length<=1){
if(h.street<=3)log(st,'All in! Deal the rest of the board, then show cards.');else log(st,'Showdown — turn your cards over.');
h.street=4;h.phase='show';h.pots=calcPots(st);
h.pots.forEach(p=>{if(p.e.length===1){pl(st,p.e[0]).bal+=p.amt;p.won=[p.e[0]];log(st,`${nm(st,p.e[0])} gets back ${fmt(p.amt)} (not called)`)}});
if(h.pots.every(p=>p.won))h.phase='done';
return;
}
log(st,`${STREETS[h.street]} — deal ${h.street===1?'3 cards':'1 card'}.`);
h.turn=step(st,h.dealer,canAct);
}
function calcPots(st){
const h=st.hand,all=ids(st),c=id=>h.inn[id].t,el=all.filter(id=>live(st,id));
const levels=[...new Set(el.map(c))].sort((a,b)=>a-b);let prev=0;const pots=[];
for(const l of levels){let amt=0;for(const id of all)amt+=Math.max(0,Math.min(c(id),l)-Math.min(c(id),prev));
const e=el.filter(id=>c(id)>=l);if(amt>0){const last=pots[pots.length-1];if(last&&last.e.length===e.length)last.amt+=amt;else pots.push({amt,e,won:null})}prev=l}
const extra=all.reduce((a,id)=>a+Math.max(0,c(id)-prev),0);if(extra&&pots.length)pots[pots.length-1].amt+=extra;
return pots;
}
function settle(st){
const rows=st.players.map(p=>({n:p.name,in:st.set.start*(p.buy||1),now:p.bal})).map(r=>({...r,net:r.now-r.in}));
const cr=rows.filter(r=>r.net>0).map(r=>({n:r.n,v:r.net})).sort((a,b)=>b.v-a.v);
const dr=rows.filter(r=>r.net<0).map(r=>({n:r.n,v:-r.net})).sort((a,b)=>b.v-a.v);
const pays=[];let i=0,j=0;
while(i<dr.length&&j<cr.length){const v=Math.min(dr[i].v,cr[j].v);if(v>0)pays.push([dr[i].n,cr[j].n,v]);dr[i].v-=v;cr[j].v-=v;if(!dr[i].v)i++;if(!cr[j].v)j++}
return{rows,pays};
}
function limits(st){
const h=st.hand,s=sIn(st,me),p=pl(st,me),toCall=Math.max(0,h.cur-s.b),max=s.b+p.bal;
const min=Math.min(max,h.cur===0?Math.max(st.set.bb,1):h.cur+h.minR);
const pot=potTotal(st)+toCall;
return{toCall,max,min,half:Math.min(max,Math.max(min,h.cur+Math.round(pot/2))),full:Math.min(max,Math.max(min,h.cur+pot))};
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
fold:()=>act(st=>{if(!myTurn(st))return false;const h=st.hand;h.inn[me].f=true;log(st,`${nm(st,me)} folds`);afterAction(st,h.turn)}),
check:()=>act(st=>{if(!myTurn(st))return false;const h=st.hand,s=h.inn[me];if(s.b<h.cur)return false;s.a=true;log(st,`${nm(st,me)} checks`);afterAction(st,h.turn)}),
call:()=>act(st=>{if(!myTurn(st))return false;const h=st.hand,s=h.inn[me],a=pay(st,me,h.cur-s.b);s.a=true;log(st,`${nm(st,me)} calls ${fmt(a)}${s.ai?' (all in)':''}`);afterAction(st,h.turn)}),
raise:v=>act(st=>{
if(!myTurn(st))return false;const h=st.hand,s=h.inn[me],L=limits(st);let to=Math.round(+v);
if(!(to>h.cur)){toast('Raise must be more than the current bet');return false}
if(to>=L.max)to=L.max;else if(to<L.min){toast(`Minimum is ${fmt(L.min)}`);return false}
const was=h.cur;pay(st,me,to-s.b);
if(to-was>=h.minR)h.minR=to-was;h.cur=to;
ids(st).forEach(id=>{if(id!==me)h.inn[id].a=false});s.a=true;
log(st,`${nm(st,me)} ${was===0?'bets':'raises to'} ${fmt(to)}${s.ai?' (all in)':''}`);afterAction(st,h.turn)}),
allin:()=>act(st=>{
if(!myTurn(st))return false;const h=st.hand,s=h.inn[me],to=s.b+pl(st,me).bal;
if(to<=h.cur){pay(st,me,to-s.b);s.a=true;log(st,`${nm(st,me)} calls all in`);return afterAction(st,h.turn)}
const was=h.cur;pay(st,me,to-s.b);if(to-was>=h.minR)h.minR=to-was;h.cur=to;
ids(st).forEach(id=>{if(id!==me)h.inn[id].a=false});s.a=true;
log(st,`${nm(st,me)} goes ALL IN for ${fmt(to)}`);afterAction(st,h.turn)}),
award:(k,w)=>act(st=>{
const h=st.hand,p=h?.pots?.[k];if(h?.phase!=='show'||!p||p.won)return false;
if(!(isHost(st)||p.e.includes(me)))return false;
w=w.filter(id=>p.e.includes(id));if(!w.length){toast('Pick the winner first');return false}
const share=Math.floor(p.amt/w.length);let rest=p.amt-share*w.length;
w.forEach(id=>{pl(st,id).bal+=share+(rest-->0?1:0)});p.won=w;
log(st,`${w.map(id=>nm(st,id)).join(' & ')} ${w.length>1?'split':'win'} ${k?'side pot '+k:'the main pot'} (${fmt(p.amt)})`);
if(h.pots.every(x=>x.won))h.phase='done'}),
next:()=>act(st=>{if(st.hand?.phase!=='done')return false;return startHand(st)}),
start:()=>act(st=>{if(!isHost(st)||st.status!=='lobby')return false;if(startHand(st)===false)return false;st.status='playing'}),
rebuy:id=>act(st=>{const p=pl(st,id);if(!p||!isHost(st))return false;p.bal+=st.set.start;p.buy=(p.buy||1)+1;st.hand&&log(st,`Host gave ${p.name} a rebuy of ${fmt(st.set.start)}`);toast(`Gave ${p.name} ${fmt(st.set.start)}`)}),
undo:()=>act(st=>{if(!isHost(st)||!st.prev)return false;const p=JSON.parse(st.prev);Object.keys(st).forEach(k=>delete st[k]);Object.assign(st,p);toast('Last action undone')}),
end:()=>act(st=>{if(!isHost(st))return false;st.status='ended';const h=st.hand;
if(h&&h.phase==='bet'){ids(st).forEach(id=>{pl(st,id).bal+=h.inn[id].t;h.inn[id].t=0});h.pots=[];h.phase='done';log(st,'Game ended — this hand was cancelled and bets returned')}
else if(h&&h.phase==='show'){h.pots.filter(x=>!x.won).forEach(x=>{const sh=Math.floor(x.amt/x.e.length);let r=x.amt-sh*x.e.length;x.e.forEach(id=>{pl(st,id).bal+=sh+(r-->0?1:0)});x.won=x.e});h.phase='done';log(st,'Game ended — unclaimed pots were split')}}),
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
const s=st.set;$('lRules').textContent=`No-limit Hold'em · Start ${fmt(s.start)} · Blinds ${fmt(s.sb)} / ${fmt(s.bb)}`;
$('startBtn').hidden=!isHost(st);$('startBtn').disabled=st.players.length<2;$('lWait').hidden=isHost(st);
}
function btn(a,label,sub,cls='',dis=false,id=''){return`<button class="${cls}" data-a="${a}"${id!==''?` data-id="${esc(id)}"`:''}${dis?' disabled':''}>${esc(label)}${sub?`<small>${esc(sub)}</small>`:''}</button>`}
function renderTable(st){
const h=st.hand;$('tCode').textContent=st.code;$('tHand').textContent=st.status==='ended'?'Game over':h?`Hand ${h.no}`:'';
const total=h?(h.phase==='done'||h.phase==='show'?h.pots.reduce((a,p)=>a+p.amt,0):potTotal(st)):0;
$('tPot').textContent=fmt(total);
$('tStake').textContent=!h?'':h.phase==='bet'?(h.cur?`Current bet ${fmt(h.cur)}`:'No bet yet — check or bet'):h.phase==='show'?'Showdown':`Blinds ${fmt(st.set.sb)} / ${fmt(st.set.bb)}`;
$('tStreet').innerHTML=h?STREETS.map((s,i)=>`<span class="${i===Math.min(h.street,3)&&h.phase==='bet'?'on':''}">${s}</span>`).join(''):'';
$('tSeats').innerHTML=st.players.map((p,i)=>{
const s=h?.inn[p.id],turn=h?.phase==='bet'&&h.turn===i;
const tag=!s?'<span class="tag">Sitting out</span>':s.f?'<span class="tag pk">Folded</span>':s.ai?'<span class="tag ai">All in</span>':s.b?`<span class="tag bet">Bet ${fmt(s.b)}</span>`:h.phase==='bet'?'<span class="tag">—</span>':'';
const mk=h?[h.dealer===i?'<span title="Dealer">D</span>':'',h.sb===i?'<span class="sb" title="Small blind">SB</span>':'',h.bb===i?'<span class="bb" title="Big blind">BB</span>':''].join(''):'';
return`<div class="seat${turn?' turn':''}${s?.f?' pk':''}"><div class="mk">${mk}</div><div class="n">${esc(p.name)}${p.id===me?' (you)':''}</div><div class="b">${fmt(p.bal)}</div>${tag}${isHost(st)?`<button class="o" style="min-height:34px;width:100%;margin-top:6px;font-size:14px" data-a="rebuy" data-id="${esc(p.id)}">+ Rebuy ${fmt(st.set.start)}</button>`:''}</div>`}).join('');
$('tLog').innerHTML=(h?.log||[]).map(l=>`<li>${esc(l)}</li>`).join('');
$('undoBtn').hidden=!isHost(st)||!st.prev;$('endBtn').hidden=!isHost(st)||st.status==='ended';
const key=(st.ver||0)+'|'+me;
if(key!==panelKey){panelKey=key;sel=[];const L=myTurn(st)?limits(st):null;raiseTo=L?L.min:0;$('tPanel').innerHTML=panel(st)}
}
function panel(st){
const h=st.hand,mine=h?.inn[me];
if(st.status==='ended')return`<h3>Game over</h3><button class="g" data-a="settle" style="width:100%">See who pays whom</button>`;
if(!h)return'<h3>Starting…</h3>';
const who=id=>esc(nm(st,id));
if(h.phase==='done'){
const res=h.pots.filter(p=>p.won&&!(p.e.length===1&&h.pots.length>1)).map(p=>`${p.won.map(who).join(' & ')} won ${fmt(p.amt)}`).join('<br>');
const nd=st.players[step(st,h.dealer,(s,id)=>pl(s,id).bal>0)]?.name;
return`<h3>🏆 ${res||'Hand over'}</h3><p class="mute" style="margin-top:-4px">Collect the cards and shuffle. Next dealer: ${esc(nd)}</p><button class="g" data-a="next" style="width:100%">Deal next hand</button>`}
if(h.phase==='show'){
const k=h.pots.findIndex(p=>!p.won),p=h.pots[k],can=isHost(st)||p.e.includes(me);
const name=k?`Side pot ${k}`:(h.pots.length>1?'Main pot':'The pot');
return`<h3>${name}: ${fmt(p.amt)} — who has the best hand?</h3><p class="mute" style="margin-top:-4px">${can?'Tap the winner. Tap two or more to split.':'Waiting for the players in this pot to pick the winner…'}</p>${can?`<div class="acts pick">${p.e.map(id=>btn('sel',nm(st,id),'',sel.includes(id)?'sel':'',false,id)).join('')}</div><button class="g" data-a="award" data-id="${k}" style="width:100%;margin-top:10px">Give pot</button>`:''}`}
if(!mine)return`<h3>You're sitting out this hand</h3><p class="mute">Waiting for ${who(st.players[h.turn]?.id)}.</p>`;
if(mine.f)return`<h3>You folded this hand</h3><p class="mute">Waiting for ${who(st.players[h.turn]?.id)}.</p>`;
if(mine.ai)return`<h3>You're all in</h3><p class="mute">Waiting for ${who(st.players[h.turn]?.id)}.</p>`;
if(!myTurn(st))return`<h3>Waiting for ${who(st.players[h.turn]?.id)}…</h3>`;
const L=limits(st),p=pl(st,me),canR=L.max>h.cur;
const callBtn=L.toCall===0?btn('check','Check','','g'):btn('call',L.toCall>=p.bal?'Call all in':'Call',fmt(Math.min(L.toCall,p.bal)),'g');
return`<h3>Your turn — ${STREETS[h.street]}</h3>
<div class="acts">${callBtn}${btn('fold','Fold','','r')}</div>
${canR&&p.bal>L.toCall?`<label for="raiseIn" style="margin-top:12px">${h.cur?'Raise to':'Bet'} (min ${fmt(L.min)})</label>
<div class="pre">${[['Min',L.min],['½ pot',L.half],['Pot',L.full],['All in',L.max]].map(([t,v])=>`<button class="o" data-a="preset" data-id="${v}">${t}</button>`).join('')}</div>
<div class="row"><input id="raiseIn" type="number" inputmode="numeric" value="${raiseTo}" min="${L.min}" max="${L.max}"><button class="g" data-a="raise">${h.cur?'Raise':'Bet'}</button></div>`:''}`;
}
function openSettle(){$('sheet').hidden=false;fillSettle()}
function fillSettle(){
const{rows,pays}=settle(S);
$('sBody').innerHTML=rows.map(r=>`<tr><td>${esc(r.n)}</td><td>${fmt(r.in)}</td><td>${fmt(r.now)}</td><td class="${r.net>0?'pos':r.net<0?'neg':''}">${r.net>0?'+':''}${fmt(r.net).replace('₹-','-₹')}</td></tr>`).join('');
$('sPay').innerHTML=pays.length?pays.map(([a,b,v])=>`<li>${esc(a)} → ${esc(b)} &nbsp; ${fmt(v)}</li>`).join(''):'<li>All square — nobody owes anything.</li>';
const h=S.hand,live=h&&h.phase==='bet'&&potTotal(S);
$('sNote').textContent=(live?`${fmt(potTotal(S))} is still in the pot, so settle after this hand ends. `:'')+'Virtual money only — just for keeping score.';
}

/* ---------- rooms ---------- */
const roomRef=c=>doc(fs,'rooms',c);
function subscribe(c){
unsub?.();code=c;ls.set('pk_room',c);render.ended=0;panelKey='';
clearTimeout(tmr);tmr=setTimeout(()=>{if(!S)msg('Still connecting… check your internet.')},10000);
unsub=onSnapshot(roomRef(c),{includeMetadataChanges:true},snap=>{
clearTimeout(tmr);
if(!snap.exists()){if(!snap.metadata.fromCache){S=null;ls.set('pk_room',null);joining=false;show('home');msg('That table no longer exists.')}return}
S=snap.data();
if(S.game!=='poker'){leave();msg('That code is a Teen Patti table — open it in the Teen Patti app.');return}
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
try{const snap=await getDoc(roomRef(c));if(!snap.exists())return msg('No table with code '+c+'.');if(snap.data().game!=='poker')return msg('That code is a Teen Patti table — open it in the Teen Patti app.')}catch(e){return msg('Could not reach the table: '+(e?.message||e))}
joining=true;S=null;subscribe(c);msg('');
}
async function create(){
if(!me)return msg('Still connecting… try again in a moment.');
const name=$('nm').value.trim();if(!name)return msg('Enter your name first.');ls.set('tp_name',name);
const n=id=>Math.max(0,Math.floor(+$(id).value||0));
const set={start:n('sStart'),sb:n('sSB'),bb:n('sBB')};
if(set.start<1||set.sb<1||set.bb<1)return msg('Chips and blinds must be more than 0.');
if(set.sb>set.bb)return msg('Small blind cannot be bigger than the big blind.');
if(set.bb>set.start)return msg('Big blind cannot be more than starting chips.');
const L='ABCDEFGHJKMNPQRSTUVWXYZ';let c='';msg('Creating…');
try{for(let t=0;t<5;t++){c=Array.from({length:4},()=>L[Math.floor(Math.random()*L.length)]).join('');if(!(await getDoc(roomRef(c))).exists())break}
const st={game:'poker',code:c,host:me,status:'lobby',set,players:[{id:me,name,bal:set.start,buy:1}],ids:[me],hand:null,ver:1,at:Date.now(),prev:null};
await setDoc(roomRef(c),st);subscribe(c);msg('');
}catch(e){msg('Could not create the table: '+(e?.message||e))}
}
function leave(){unsub?.();unsub=null;S=null;code='';joining=false;ls.set('pk_room',null);show('home')}

/* ---------- events ---------- */
document.addEventListener('click',e=>{
const b=e.target.closest('button');if(!b)return;const a=b.dataset.a,id=b.dataset.id;
if(a==='settle')return openSettle();
if(a==='preset'){raiseTo=+id;const i=$('raiseIn');if(i)i.value=id;return}
if(a==='raise')return A.raise($('raiseIn')?.value);
if(a==='sel'){sel=sel.includes(id)?sel.filter(x=>x!==id):[...sel,id];b.classList.toggle('sel');return}
if(a==='award')return A.award(+id,sel);
if(a&&A[a])return A[a](id);
if(b.classList.contains('leave'))return leave();
});
document.addEventListener('input',e=>{if(e.target.id==='raiseIn')raiseTo=+e.target.value});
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
function inviteText(){const web=/^https:/.test(location.href)&&!/localhost/.test(location.host);return`Join my Poker table! Code: ${code}`+(web?`\n${location.origin}${location.pathname}#${code}`:'')}
$('nm').value=ls.get('tp_name')||'';
const hc=location.hash.slice(1).toUpperCase();if(/^[A-Z]{4}$/.test(hc))$('jc').value=hc;
msg('Connecting…');
const fapp=initializeApp(firebaseConfig);fs=getFirestore(fapp);const auth=getAuth(fapp);
onAuthStateChanged(auth,u=>{if(!u)return;me=u.uid;msg('');const r=ls.get('pk_room');if(r&&!code)subscribe(r)});
signInAnonymously(auth).catch(e=>msg('Could not connect: '+(e?.message||e)));
