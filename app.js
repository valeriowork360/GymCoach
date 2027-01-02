/* Gym Coach — registro allenamenti con video, chat e consigli sul carico.
   Tutti i dati restano nel browser (localStorage) del telefono. */

const LS = "gymcoach_v1";
const APP_VERSION = "239";
const $ = s => document.querySelector(s);

/* ---------------- stato ---------------- */
function defState(){
  return {
    cyclePos:-1,          // indice nel CYCLE dell'ultimo passaggio completato
    cur:null,             // sessione in corso
    history:[],           // sessioni archiviate
    sugg:{},              // carico consigliato per la prossima volta, per esercizio
    ui:{videoHidden:false},
    settings:{provider:"gemini",groqKey:"",groqModel:"openai/gpt-oss-120b",orKey:"",orModel:"z-ai/glm-5.3:free",apiKey:"",model:"gemini-3.8-flash",inc:{db:2,bb:1.25,plate:1.25,cable:2.5,machine:2.5,bw:2.5},incLb:{db:5,bb:2.5,plate:2.5,cable:5,machine:10,bw:5},defUnit:"kg",think:"low",ghToken:"",ghRepo:"valeriowork360/GymCoach-dati"},
    sync:{pending:false,last:0,err:""}
  };
}
function loadState(){
  try{
    const s = leggiStato();
    if(s){ const d=defState(); return {...d,...s,sync:{...d.sync,...s.sync},settings:{...d.settings,...s.settings,inc:{...d.settings.inc,...(s.settings||{}).inc},incLb:{...d.settings.incLb,...(s.settings||{}).incLb}},ui:{...d.ui,...s.ui}}; }
  }catch(e){}
  return defState();
}
/* se pagina e script sono di versioni diverse (aggiornamento a metà), ricarico una volta */
(function(){ try{ const hv=(document.querySelector('meta[name="app-version"]')||{}).content;
  if(hv && hv!==APP_VERSION && !sessionStorage.getItem("gc_reload_"+APP_VERSION)){ sessionStorage.setItem("gc_reload_"+APP_VERSION,"1"); location.replace(location.pathname+"?r="+Date.now()); }
}catch(e){} })();
let st = loadState();
if(!st.settings.perSideMigrated){ if(st.settings.inc.bb===2.5) st.settings.inc.bb=1.25; if(st.settings.incLb.bb===5) st.settings.incLb.bb=2.5; st.settings.perSideMigrated=true; }
if(st.settings.model==="gemini-flash-latest") st.settings.model="gemini-3.8-flash";   // modello Flash più capace del livello gratuito
function save(){ const ok=scriviStato(st); if(!ok&&!save.avv){ save.avv=true; if(st.cur) sys("⚠ Memoria del telefono piena: salvo nella seconda copia e su GitHub."); syncNow(true); } else if(ok) save.avv=false;
  if(st.cur){ const n=Object.values(st.cur.log||{}).reduce((a,x)=>a+(x||[]).length,0); if(n!==SP.serieCur){ SP.serieCur=n; clearTimeout(save.t); save.t=setTimeout(()=>syncNow(true,true),15000); } } }   // in seduta: backup 15 s dopo ogni serie, senza scriverlo in chat

/* ---------------- utilità ---------------- */
const esc = t => String(t??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
/* markdown essenziale per le risposte del coach: titoli, elenchi, tabelle, grassetto */
const mdInl = x => esc(x).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/(^|[\s(])\*(\S[^*]*?)\*/g,"$1<i>$2</i>");
function md(t){
  const L=String(t||"").replace(/\r/g,"").split("\n"), out=[]; let i=0;
  const isRow=x=>/^\s*\|.*\|\s*$/.test(x), isSep=x=>/^\s*\|[\s:|-]+\|\s*$/.test(x);
  const cells=r=>r.trim().replace(/^\|/,"").replace(/\|$/,"").split("|").map(c=>c.trim());
  while(i<L.length){
    const l=L[i]; let m;
    if(isRow(l)){ const rows=[]; while(i<L.length&&isRow(L[i])) rows.push(L[i++]);
      const head=rows.length>1&&isSep(rows[1]);
      out.push(`<table class="mt">${rows.filter(r=>!isSep(r)).map((r,k)=>`<tr>${cells(r).map(c=>head&&k===0?`<th>${mdInl(c)}</th>`:`<td>${mdInl(c)}</td>`).join("")}</tr>`).join("")}</table>`); continue; }
    if((m=l.match(/^\s*(#{1,4})\s+(.*)$/))){ out.push(`<div class="mh${Math.min(3,m[1].length)}">${mdInl(m[2])}</div>`); i++; continue; }
    if(/^\s*[-*•]\s+/.test(l)){ let h=""; while(i<L.length&&/^\s*[-*•]\s+/.test(L[i])) h+=`<li>${mdInl(L[i++].replace(/^\s*[-*•]\s+/,""))}</li>`; out.push(`<ul>${h}</ul>`); continue; }
    if(/^\s*\d+[.)]\s+/.test(l)){ let h=""; while(i<L.length&&/^\s*\d+[.)]\s+/.test(L[i])) h+=`<li>${mdInl(L[i++].replace(/^\s*\d+[.)]\s+/,""))}</li>`; out.push(`<ol>${h}</ol>`); continue; }
    if(!l.trim()){ out.push(`<div class="sp"></div>`); i++; continue; }
    out.push(mdInl(l)+(i+1<L.length&&L[i+1].trim()&&!isRow(L[i+1])&&!/^\s*(#|[-*•]\s|\d+[.)]\s)/.test(L[i+1])?"<br>":"")); i++;
  }
  return out.join("");
}
const fmtT = s => { s=Math.max(0,Math.round(s)); return Math.floor(s/60)+":"+String(s%60).padStart(2,"0"); };
const restTxt = s => s%60===0 ? (s/60)+" min" : fmtT(s);
const kgTxt = k => k==null ? "?" : (Math.round(k*100)/100).toString().replace(".",",");
const dateTxt = ts => new Date(ts).toLocaleDateString("it-IT",{day:"2-digit",month:"2-digit"});
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));

/* esercizi personalizzati (creati con "Cambia esercizio") */
st.custom ||= {};
Object.entries(st.custom).forEach(([id,e])=>{ if(!EX[id]) EX[id]=e; if(e.mg && !MUSCLE[id]) MUSCLE[id]=e.mg; });
/* nomi rinominati dall'utente: stesso esercizio (stesso storico e carichi), solo il nome cambia */
st.exNames ||= {};
function applyExName(id){ const e=EX[id]; if(!e) return; if(e.n0==null) e.n0=e.n; e.n=st.exNames[id]||e.n0; }
Object.keys(st.exNames).forEach(applyExName);
function renameEx(id,name){ name=(name||"").trim(); if(!EX[id]) return; if(!name || name===(EX[id].n0??EX[id].n)) delete st.exNames[id]; else st.exNames[id]=name.charAt(0).toUpperCase()+name.slice(1); applyExName(id); save(); }
/* unisce un esercizio "doppione" (creato col vecchio Cambia esercizio per rinominare) nell'originale: storico, carichi, note e video */
function mergeExInto(from,to,name){
  if(!EX[to]) return false; let n=0;
  st.history.forEach(h=>h.ex.forEach(e=>{ if(e.ex===from){ e.ex=to; if(e.al_posto_di===to) delete e.al_posto_di; n++; } }));
  if(n) st.history.forEach(h=>{ const L=h.ex.filter(e=>e.ex===to); if(L.length>1){ L.slice(1).forEach(e=>L[0].sets.push(...e.sets)); h.ex=h.ex.filter(e=>e.ex!==to||e===L[0]); } });
  if(st.cur){ const subs=st.cur.subs||{}; Object.keys(subs).forEach(k=>{ if(subs[k]===from){ if(SESSIONS[st.cur.session] && SESSIONS[st.cur.session][k] && SESSIONS[st.cur.session][k][0]===to) delete subs[k]; else subs[k]=to; } }); }
  if(st.program) Object.values(st.program.sessions||{}).forEach(v=>v.forEach(x=>{ if(x[0]===from) x[0]=to; }));
  Object.values(SESSIONS).forEach(v=>v.forEach(x=>{ if(x[0]===from) x[0]=to; }));
  if(st.exNotes&&st.exNotes[from]){ st.exNotes[to] ||= st.exNotes[from]; delete st.exNotes[from]; }
  if(st.myVid[from]){ st.myVid[to]=[...(st.myVid[to]||[]),...st.myVid[from].filter(([v])=>!(st.myVid[to]||[]).some(([m])=>m===v))]; delete st.myVid[from]; applyMyVid(to); }
  delete st.sugg[from]; delete st.custom[from]; delete EX[from];
  if(name) { st.exNames[to]=name; applyExName(to); }
  return n;
}
/* programma di allenamento personalizzabile: si parte da quello di base e ognuno lo modifica (salvato nel browser) */
const isOptSess = s => typeof OPT_SESSIONS!=="undefined" && OPT_SESSIONS.includes(s);
const BASE_PROGRAM = { sessions:Object.fromEntries(Object.entries(SESSIONS).filter(([k])=>!EXTRA_SESSIONS.includes(k)&&!isOptSess(k)).map(([k,v])=>[k,v.map(x=>[...x])])), cycle:[...CYCLE] };
function applyProgram(p){
  const prog=p||BASE_PROGRAM; Object.values(prog.sessions).forEach(L=>L.forEach(x=>{ if(x[0]==="seat_calf") x[0]="calf"; }));   // programmi salvati prima del 2/1/2027: il calf è uno solo
  Object.keys(SESSIONS).forEach(k=>{ if(!EXTRA_SESSIONS.includes(k)&&!isOptSess(k)) delete SESSIONS[k]; });
  Object.entries(prog.sessions).forEach(([k,v])=>{ SESSIONS[k]=v.filter(x=>EX[x[0]]).map(x=>[...x]); });
  CYCLE.length=0; prog.cycle.filter(c=>c==="REST"||SESSIONS[c]).forEach(c=>CYCLE.push(c));
  if(!CYCLE.length) BASE_PROGRAM.cycle.forEach(c=>CYCLE.push(c));
}
if(st.program) applyProgram(st.program);
/* video aggiunti dall'utente (link YouTube incollati): vanno in testa ai video dell'esercizio */
st.myVid ||= {};
function applyMyVid(id){ const e=EX[id]; if(!e) return; const mine=st.myVid[id]||[]; e.v=[...mine,...(e.v||[]).filter(([v])=>!mine.some(([m])=>m===v))]; }
Object.keys(st.myVid).forEach(applyMyVid);
function addMyVid(id,raw){ const r=parseYT(raw); if(!r||!r.id) return false; (st.myVid[id] ||= []); if(!st.myVid[id].some(([v])=>v===r.id)) st.myVid[id].unshift([r.id,"Il tuo video"]); applyMyVid(id); save(); return true; }
function delMyVid(id,vid){ st.myVid[id]=(st.myVid[id]||[]).filter(([v])=>v!==vid); EX[id].v=(EX[id].v||[]).filter(([v])=>v!==vid); if(!st.myVid[id].length) delete st.myVid[id]; applyMyVid(id); save(); }
function openVideoAdd(id){
  const e=EX[id], q=encodeURIComponent(e.n+" tecnica esecuzione"), mine=st.myVid[id]||[];
  openSheet("Video per "+e.n,`
    <p class="muted" style="margin:0 0 8px">Cerca un video su YouTube, tocca <b>Condividi → Copia link</b> e incollalo qui. Lo vedrai insieme agli altri video dell'esercizio, solo tu.</p>
    <a class="btn wide" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener" style="text-decoration:none;text-align:center;display:block">🔎 Cerca “${esc(e.n)}” su YouTube ↗</a>
    <form class="m-form" id="vaF" style="margin-top:10px"><input class="inp" id="vaIn" placeholder="Incolla il link YouTube" inputmode="url" autocomplete="off"><button class="btn acc" type="submit">Aggiungi</button></form>
    <p class="muted" id="vaMsg" style="min-height:1.2em"></p>
    ${mine.length?`<div class="card"><h3>I tuoi video</h3>${mine.map(([v])=>`<div class="row" style="align-items:center;margin:4px 0"><img src="https://i.ytimg.com/vi/${v}/mqdefault.jpg" alt="" style="width:96px;height:54px;object-fit:cover;border-radius:6px"><a href="https://www.youtube.com/watch?v=${v}" target="_blank" rel="noopener" style="flex:1">youtu.be/${v}</a><button type="button" class="mini" data-vdel="${v}">✕ Togli</button></div>`).join("")}</div>`:""}`);
  $("#vaF").onsubmit=ev=>{ ev.preventDefault(); if(addMyVid(id,$("#vaIn").value)){ if(st.cur&&item()[0]===id){ st.cur.vid=0; save(); drawVideo(); } openVideoAdd(id); $("#vaMsg").textContent="Video aggiunto ✓"; } else $("#vaMsg").textContent="Link non valido: copialo da YouTube (Condividi → Copia link)."; };
  $("#sheetBody").querySelectorAll("[data-vdel]").forEach(b=>b.onclick=()=>{ delMyVid(id,b.dataset.vdel); if(st.cur&&item()[0]===id){ st.cur.vid=0; save(); drawVideo(); } openVideoAdd(id); });
}
/* scheda della sessione corrente, con eventuali esercizi sostituiti */
function mergeSugg(g){ Object.entries(g||{}).forEach(([id,x])=>{ const o=st.sugg[id]; if(!o || (x.date||0)>(o.date||0)) st.sugg[id]=x; }); }
function mergeNotes(n){ if(!n) return; st.exNotes={...(st.exNotes||{}),...n}; }
function mergeCustom(c){ Object.entries(c||{}).forEach(([id,e])=>{ if(!st.custom[id]) st.custom[id]=e; if(!EX[id]) EX[id]=e; if(e.mg && !MUSCLE[id]) MUSCLE[id]=e.mg; });  setTimeout(()=>{ try{ mergeSame(); }catch(e){} },0); }
function curList(){
  const subs=(st.cur&&st.cur.subs)||{};
  return [...SESSIONS[st.cur.session],...((st.cur.added||[]).filter(x=>EX[x[0]]))].map((x,k)=>subs[k]&&EX[subs[k]]?[subs[k],...x.slice(1,5)]:x);
}
function origId(k){ const b=SESSIONS[st.cur.session]; return k<b.length ? b[k][0] : (((st.cur.added||[]).filter(x=>EX[x[0]])[k-b.length])||[null])[0]; }
const isAddedIdx = k => st.cur && k>=SESSIONS[st.cur.session].length;
function item(){ return st.cur ? curList()[st.cur.exIdx] : null; }
if(!st.settings.bar18){ if(st.settings.barKg===20) delete st.settings.barKg; st.settings.bar18=1; }
(function fixCur(){ if(!st.cur) return; if(!SESSIONS[st.cur.session]){ st.cur=null; return; }
  const n=SESSIONS[st.cur.session].length+((st.cur.added||[]).length); if(!(st.cur.exIdx<n)) st.cur.exIdx=Math.max(0,n-1); })();
function exOf(it){ return EX[it[0]]; }
function setsOf(i){ return (st.cur.log[i] ||= []); }
function workSets(i){ return setsOf(i).filter(s=>!s.extra); }

/* ultima prestazione registrata di un esercizio nell'archivio */
function lastPerf(exId){
  for(let i=st.history.length-1;i>=0;i--){
    const h=st.history[i]; const e=h.ex.find(x=>x.ex===exId && x.sets.length);
    if(e&&VARI[exId]){ const s=e.sets.filter(x=>attS(x)===varRif(exId)); if(s.length) return {date:h.start,session:h.session,sets:s}; continue; }   // la scorsa volta nella stessa posizione
    if(e) return {date:h.start, session:h.session, sets:e.sets};
  }
  return null;
}
/* ---------- unità: kg e libbre ----------
   Ogni serie conserva kg (per i calcoli e lo storico comune) e, se registrata in libbre, u:"lb" e v (valore in lb). */
const LB=0.45359237;
const unitOf = s => s && s.u==="lb" ? "lb" : "kg";
const valOf  = s => s.u==="lb" ? s.v : s.kg;
const toKg   = (v,u) => u==="lb" ? Math.round(v*LB*100)/100 : v;
const fromKg = (k,u) => u==="lb" ? k/LB : k;
const wTxt   = (v,u) => `${kgTxt(v)} ${u}`;
/* Bilanciere al posto dei manubri, stesso esercizio: pv = kg per lato, cw negativo = metà barra, kg = equivalente per manubrio ((barra + 2 lati) / 2) */
const BAR_OF={bb_rdl:"db_rdl",bb_incl:"db_incl",bb_ohp:"db_ohp",bb_curl:"db_curl"}, BAR_OK=new Set(Object.values(BAR_OF));
const isLato=s=>!!(s&&s.pv!=null&&s.gf===2&&!(s.rp>1)&&!s.cw), isBar=s=>!!(s&&s.cw<0), barCw=()=>-(st.settings.barKg??18)/2, inProg=id=>Object.values(SESSIONS).some(L=>L.some(x=>x[0]===id));
const barMode=k=>!!(st.cur&&((st.cur.cw||{})[k]<0));
function setBar(k,on){ const was=barMode(k); st.cur.cw ||= {}; if(on) st.cur.cw[k]=barCw(); else if(was) delete st.cur.cw[k]; if(was===!!on) return; save();
  sys(on?`🏋 ${EX[curList()[k][0]].n}: con bilanciere. Scrivi i kg per lato, la barra (${kgTxt(st.settings.barKg??18)} kg) la aggiungo io.`:`🏋 ${EX[curList()[k][0]].n}: con manubri, kg per manubrio.`); drawExbar(); drawTop(); drawChips(); }
/* stessa serie espressa con l'altro attrezzo, per proporre il carico di oggi */
const toEq=(x,cw)=>{ if((x.cw<0?x.cw:0)===cw) return x; const {pv,cw:_c,u,v,...y}=x, r=a=>Math.max(0,Math.round(a/2.5)*2.5); if(!cw) return {...y,kg:r(x.kg)}; const q=r(x.kg+cw); return {...y,cw,pv:q,kg:q-cw}; };
const setW   = s => s.raw ? s.raw : isBar(s) ? `${kgTxt(s.pv)} ${unitOf(s)}/lato + barra (≈${kgTxt(Math.round(s.kg*10)/10)} a manubrio)` : isLato(s) ? `${kgTxt(s.pv)} ${unitOf(s)}/lato (${kgTxt(Math.round(valOf(s)*10)/10)} in tutto)` : s.pv!=null ? `${kgTxt(Math.round(valOf(s)*100)/100)} ${unitOf(s)} [${kgTxt(s.pv)} sul pacco${s.rp>1?`, ${s.rp}:1`:""}${s.cw?`, attacco −${kgTxt(s.cw)} kg`:""}${s.gf&&s.gf!==1?`, palestra ×${kgTxt(s.gf)}`:""}]` : s.u==="lb" ? `${kgTxt(s.v)} lb` : `${kgTxt(s.kg)} kg`;
// peso con l'altra unità tra parentesi (l'originale resta per primo)
const r1 = x => kgTxt(Math.round(x*10)/10);
const setWB  = s => (s&&s.drop&&s.drop.length) ? (s.tipo==="serie continua"?"🔁 ":"⬇ ")+s.drop.map(d=>kgTxt(s.u==="lb"?d.v:d.kg)).join("→")+(s.u==="lb"?" lb":" kg") : setWB0(s);
const repsTxt = s => (s&&s.drop&&s.drop.length) ? s.drop.map(d=>d.reps).join("+")+" = "+s.reps : (s.reps??"?");
const setWB0  = s => { const w=setW(s); if(s.kg==null||isBar(s)||isLato(s)) return w; const lb=/\blb\b/.test(w), kg=/\bkg\b/.test(w);
  if(lb&&kg) return w; if(s.u==="lb"||lb) return `${w} (≈${r1(s.kg)} kg)`; return `${w} (≈${r1(s.kg/LB)} lb)`; };
const modeOf = id => (EX[id]&&EX[id].kind!=="time") ? (EX[id].lm || LOAD_MODE[EX[id].eq||"machine"] || "totale") : "";
function incFor(id,u){ const eq=EX[id].eq||"machine"; return (u==="lb"?st.settings.incLb[eq]:st.settings.inc[eq])||(u==="lb"?5:2.5); }
function dropTxt(s){ const u=s.u==="lb"?"lb":"kg", val=d=>u==="lb"?(d.v??d.kg/0.4536):d.kg, vis=d=>d.pv!=null?d.pv:val(d), vol=s.drop.reduce((a,d)=>a+val(d)*(d.reps||0),0), n=s.drop.reduce((a,d)=>a+(d.reps||0),0), ad=s.drop[0].pv!=null;
  return s.drop.map(d=>kgTxt(vis(d))).join("→")+` ${u}${ad?(isBar(s)||isLato(s)?"/lato":" sul pacco"):""} × `+s.drop.map(d=>d.reps).join("+")+` = ${s.reps} rep · tot ${kgTxt(Math.round(vol*10)/10)} ${u}${ad?" reali":""} · media ${kgTxt(n?Math.round(vol/n*10)/10:0)} ${u}/rep`; }
/* ultimo drop set dello stesso esercizio nello storico, per il confronto */
function prevDrop(id){ for(let i=st.history.length-1;i>=0;i--){ const e=st.history[i].ex.find(x=>x.ex===id); const d=e&&[...e.sets].reverse().find(x=>x.drop&&x.drop.length); if(d) return {s:d,date:st.history[i].start}; } return null; }
/* 1RM stimato dopo ogni serie: la serie appena registrata, la scorsa volta e la migliore di sempre sull'esercizio
   (drop set: prima parte; extra vere comprese; almeno 5 ripetizioni se ce ne sono) */
function rmLine(s,id){ const v=e1(s); if(!v||s.dub) return "";
  const num=x=>{ const k=Math.round(x*10)/10; return `<b>${kgTxt(k)} kg</b>${s.u==="lb"?` <span class="muted">(≈${kgTxt(Math.round(x/LB))} lb)</span>`:""}`; };
  const top=sets=>pickBest(sets.filter(x=>countsInStats(x)&&attS(x)===attS(s)&&x.kg&&x.reps),x=>e1(x));
  /* stessa "migliore" mostrata nella scheda dell'esercizio; vale "oggi" se una serie di adesso la supera */
  const bp=bestPerf(id,attS(s)); let last=null, best=bp;
  for(let i=st.history.length-1;i>=0&&!last;i--){ const h=st.history[i], e=h.ex.find(x=>x.ex===id), b=e&&top(e.sets); if(b) last={v:b.v,date:h.start}; }
  if(st.cur) curList().forEach((y,k)=>{ if(y[0]===id){ setsOf(k).filter(x=>countsInStats(x)&&attS(x)===attS(s)&&x.kg&&x.reps).forEach(x=>{ best=aggiungi(x,best); }); } });
  return `<div style="margin-top:4px">1RM questa serie: ${num(v)}${isBar(s)?` <span class="muted">(equivalente a manubrio)</span>`:isLato(s)?` <span class="muted">(carico totale, due lati)</span>`:""}${setRep1(s)<BEST_MIN_REPS&&best&&best.q?` <span class="muted">(meno di ${BEST_MIN_REPS} rep: non conta per la migliore)</span>`:""}<br>Scorsa volta${attS(s)?` con ${esc(attS(s))}`:""}${last?` (${dateTxt(last.date)}): ${num(last.v)}`:": —"}${best?`<br>Migliore (${best.date?dateTxt(best.date):"oggi"}): ${num(best.v)}${v>best.v+0.05&&!(setRep1(s)<BEST_MIN_REPS&&best.q)?` <span class="muted">(alla pari: differenza entro il 3%, con meno rep fatte davvero)</span>`:""}`:""}</div>`; }
function setTxt(s){ return setTxt0(s)+(s.pr&&s.pr.length?(s.pr.includes("e1rm")?" 🏆":" 🏅"):""); }
/* maniglia/attacco usato in una serie quando non è quello solito dell'esercizio ("barra dritta" sul pushdown alla corda).
   È un'impostazione della serie, non un altro esercizio; con un attacco diverso i kg non si confrontano, quindi consigli e record restano separati */
const attOf=k=>((st.cur&&st.cur.att)||{})[k]||"", attS=x=>!x?"":x.dub?"da chiarire":x.att&&!x.as?x.att:"", ATT_SOLITO={rope_pd:/cord|rope|fune/,calf:/piedi|standing/,cx_seated_row:/^(?:presa )?(?:a |con )?(?:la )?s?barra(?: dritta| larga| lunga)?$|larg|wide/};
/* prese da scegliere col tasto ✋: la prima è quella solita ("solita" = non so quale sia). Sulla serie: att = nome, as = è la solita */
const PRESE={cx_seated_row:["sbarra","triangolo","maniglie singole"],rope_pd:["corda","barra dritta","barra a V"],lat_pd:["solita","presa stretta","triangolo","presa inversa"],sa_pd:["solita","sbarra","corda"],calf:["in piedi","seduto"]};
/* varianti dello stesso esercizio con storico nello stesso posto ma consigli propri: il consiglio segue quella scelta (calf in piedi / seduto) */
const VARI={calf:"Posizione"};
const attBase=id=>PRESE[id]&&PRESE[id][0]!=="solita"?PRESE[id][0]:"", attCampi=(id,v)=>v?{att:v}:attBase(id)?{att:attBase(id),as:true}:{};
const attSet=(x,id,v,unico)=>{ delete x.att; delete x.as; delete x.dub; Object.assign(x,attCampi(id,v)); if(id==="calf"&&(v===""||v==="seduto")) latoSet(x,v==="seduto"&&!unico); };
/* calf seduto: lui scrive i kg per lato, il carico vero è il doppio (25 = 50). "unico" = un solo carico centrale, già totale */
const latoSet=(x,on)=>{ if(x.kg==null||x.sec!=null||isLato(x)===!!on) return; adjustSet(x,x.rp||1,x.cw||0,on?2:1); };
/* ultima variante usata nello storico: {v, unico} */
function ultimaVar(id){ for(let i=st.history.length-1;i>=0;i--){ const e=st.history[i].ex.find(x=>x.ex===id), s=e&&e.sets.filter(x=>x.kg!=null).pop(); if(s) return {v:attS(s),unico:attS(s)==="seduto"&&!isLato(s)}; } return {v:"",unico:false}; }
function varDi(id){ if(!VARI[id]) return {v:"",unico:false}; const k=st.cur?curList().findIndex(x=>x[0]===id):-1; return k>=0?{v:attOf(k),unico:!!(st.cur.unico||{})[k]}:ultimaVar(id); }
const varRif=id=>varDi(id).v, latoK=k=>!!(st.cur&&curList()[k])&&curList()[k][0]==="calf"&&attOf(k)==="seduto"&&!(st.cur.unico||{})[k];
function iniziaVar(k,v){ const it=curList()[k]; if(!it||!VARI[it[0]]||setsOf(k).length) return; const u=ultimaVar(it[0]), w=v??u.v; (st.cur.att ||= {})[k]=w; if(!w) delete st.cur.att[k]; (st.cur.unico ||= {})[k]=w===u.v&&u.unico; }
const attNorm=(id,v)=>{ const t=String(v||"").trim().toLowerCase().replace(/^(?:con|col|la|il|lo|una?)\s+/,"").slice(0,40); if(id==="calf"&&/sedut|seated/.test(t)) return "seduto"; return !t||t===attBase(id)||/^(?:normale|solit[oa]|standard|quell[oa] solit[oa])$/.test(t)||(ATT_SOLITO[id]&&ATT_SOLITO[id].test(t))?"":t; };
function setTxt0(s){ const a=(s.att?" · "+s.att:"")+(s.dub?" · ❓ da chiarire":""); if(s.drop&&s.drop.length) return `${s.tipo==="serie continua"?"🔁 Continua":"⬇ Drop"} ${dropTxt(s)} (RIR ${s.rt||(s.rir??"?")})${a}`; return s.sec!=null ? `${s.sec} s ✓` : `${setWB(s)} × ${s.rr||(s.reps??"?")} (RIR ${s.rt||(s.rir??"?")})${a}`; }
/* riga di dettaglio con tipo di serie, macchina e note (per archivio e storico) */
function setLine(s){ return s.sec!=null ? `${s.sec} s ✓` : `${setTxt(s)}${s.tipo&&!s.drop?` · ${s.tipo}`:s.extra?" · extra":""}${s.m?` · ${s.m}`:""}${s.note?` · ${s.note}`:""}`; }
function perfTxt(sets){ const ws=sets.filter(s=>!s.extra); if(ws.length && ws[0].sec!=null) return `${ws.length} giri da ${ws[0].sec} s`; return ws.map(setTxt).join(" · "); }
function cleanSet({kg,reps,rir,extra,sec,u,v,rp,pv,cw,gf,drop,tipo,note,rt,rr,m,pr,att,as,dub}){ return sec!=null ? {sec,...(extra?{extra:true}:{})} : {kg,reps,rir,...(u==="lb"?{u,v}:{}),...(pv!=null?{pv,...(rp>1?{rp}:{}),...(cw?{cw}:{}),...(gf&&gf!==1?{gf}:{})}:{}),...(drop&&drop.length?{drop}:{}),...(tipo?{tipo}:{}),...(note?{note}:{}),...(rt?{rt}:{}),...(rr?{rr}:{}),...(m?{m}:{}),...(att?{att,...(as?{as:true}:{})}:{}),...(dub?{dub:true}:{}),...(pr&&pr.length?{pr}:{}),...(extra?{extra:true}:{})}; }
const isTimeIt = it => !!(it && EX[it[0]].kind==="time");
const rirTxt = r => r==null ? "?" : r%1 ? `${Math.floor(r)}–${Math.ceil(r)}` : String(r);
/* serie che contano nei grafici: allenanti + extra vere (non riscaldamento, avvicinamento o prove) */
const BEST_MIN_REPS=5;
const setVol = s => s&&s.drop&&s.drop.length ? s.drop.reduce((a,d)=>a+(d.kg||0)*(d.reps||0),0) : (s&&s.kg||0)*(s&&s.reps||0);
const setRep1 = s => s&&s.drop&&s.drop.length ? (s.drop[0].reps||0) : (s&&s.reps||0);
function pickBest(sets,val){ const all=sets.map(x=>({x,v:val(x)})).filter(o=>o.v!=null&&o.v>0); if(!all.length) return null;
  const ok=all.filter(o=>setRep1(o.x)>=BEST_MIN_REPS), pool=ok.length?ok:all;
  let b=null; for(const o of pool){ if(!b||o.v>b.v*1.02||(o.v>=b.v*0.98&&setVol(o.x)>setVol(b.x))) b=o; } return b; }
const isProva = s => !!s.extra&&/^(?:test|riscaldamento|avvicinamento)$/.test(s.tipo||"");   // tutto il resto conta, drop set extra compresi
const countsInStats = s => s.sec==null && !isProva(s);
const isClockSess = s => typeof CLOCK_SESSIONS!=="undefined" && CLOCK_SESSIONS.includes(s);
const clockTxt = ms => { const t=Math.max(0,Math.floor(ms/1000)), h=Math.floor(t/3600), m=Math.floor(t/60)%60, x=t%60; return (h?h+":"+String(m).padStart(2,"0"):m)+":"+String(x).padStart(2,"0"); };
const isExtraSess = s => typeof EXTRA_SESSIONS!=="undefined" && EXTRA_SESSIONS.includes(s);
const holdTxt = it => `${it[2]} s${EX[it[0]].sides?" per lato":""}`;

/* ---------------- logica del coach ---------------- */
const REP_MAX=20, e1rm = (w,r,q) => w*(1+Math.min(REP_MAX,r+q)/30);   // oltre 20 rep la stima non è affidabile: contano come 20, ovunque
                                                          // stima con formula di Epley (vale in kg e in lb)

/* Consiglio di carico (fonti in studi.js: carico, cedimento, progressione).
   - RIR 0 non è un errore: per la massa vale quanto 1–2 RIR.
   - Sotto il minimo del range si scende solo se il peso inferiore è entro il 15% (30% con meno di 5 ripetizioni); altrimenti si resta e si aggiungono ripetizioni.
   - Si sale di un gradino in cima al range, solo se col nuovo peso si resta almeno al minimo.
   Lavora sul numero scritto sul pacco (p): kg() lo riporta al carico reale con carrucola, attacco e palestra. */
function loadStep(id,u,p){ const inc=incFor(id,u); return u==="kg"&&inc<2.5&&Math.abs(p/2.5-Math.round(p/2.5))<1e-6?2.5:inc; }
function advise(it,set){
  const [id,,lo,hi]=it, u=unitOf(set), p0=set.pv!=null?set.pv:valOf(set), reps=set.reps||0, rir=set.rir||0, F=reps+rir;
  const kg=p=>Math.max(0,(toKg(p,u)-(set.cw||0))/(set.rp||1)*(set.gf||1)), R=x=>Math.round(x*100)/100;
  const out=(v,p)=>({v,p:R(p),u,kg:R(kg(p)),pack:set.pv!=null,bar:isBar(set),lato:isLato(set)});
  if(!p0||!set.kg||!reps) return out("ok",p0||0);
  const step=loadStep(id,u,p0), e=e1rm(set.kg,reps,rir), left=p=>30*(e/kg(p)-1);   // ripetizioni previste al cedimento
  if(F<lo){
    let pick=null; for(let p=p0-step;p>0&&kg(p)>=set.kg*0.85-0.01;p-=step){ pick=p; if(left(p)>=lo+1) break; }
    if(pick==null&&F<5&&p0-step>0&&kg(p0-step)>=set.kg*0.7) pick=p0-step;   // davvero troppo pesante
    return pick!=null?out("down",pick):out("few",p0);
  }
  if(F>=hi+3&&!perfsOf(id).length){ let p=p0; while(kg(p+step)<=set.kg*1.3&&left(p+step)>=hi) p+=step; if(p>p0) return out("up",p); }   // esercizio nuovo: trovo subito il peso
  if(reps>=hi||F-2>hi){
    let p=p0+step; if(left(p)<lo) return out("more",p0);
    while(kg(p+step)<=set.kg*1.1&&left(p+step)>=hi) p+=step;
    return out("up",p);
  }
  return out("ok",p0);
}
const advTxt = a => wTxt(a.p,a.u)+(a.bar?" per lato (bilanciere)":a.lato?" per lato":a.pack?" sul pacco":"");
/* serie successiva nella stessa seduta: sale solo se restava margine */
function coachSet(it,set){ const a=advise(it,set); if(a.v==="up"&&(set.rir||0)<1&&set.reps<it[3]+2) return {...a,v:"ok",p:set.pv!=null?set.pv:valOf(set),kg:set.kg}; return a; }
/* consiglio per la prossima seduta (double progression), nell'unità dell'ultima serie */
/* sedute passate di un esercizio (più recente prima), solo serie allenanti con carico */
/* un drop set vale per il suo primo scalino: una serie vera, a cedimento (nelle serie continue solo se ha almeno 5 rep) */
const primoScalino=x=>{ const d=x.drop&&x.drop[0]; if(!d||x.extra||!d.kg||!d.reps||x.tipo==="serie continua"&&d.reps<5) return null; return {kg:d.kg,...(x.u==="lb"?{u:"lb",v:d.v}:{}),reps:d.reps,rir:0,t:x.t,daDrop:true,...(x.att?{att:x.att,...(x.as?{as:true}:{})}:{}),...(d.pv!=null?{pv:d.pv,...(x.rp?{rp:x.rp}:{}),...(x.cw?{cw:x.cw}:{}),...(x.gf?{gf:x.gf}:{})}:{})}; };
function perfsOf(id){ const V=varDi(id), rif=V.v, come=x=>V.v!=="seduto"||x.kg==null?x:V.unico?(isLato(x)?{...x,pv:undefined,gf:undefined}:x):isLato(x)?x:{...x,pv:x.kg/2,gf:2};   // stesso modo di scrivere i kg, il carico totale non cambia
  const out=[]; for(let i=st.history.length-1;i>=0;i--){ const h=st.history[i], e=h.ex.find(x=>x.ex===id); if(!e) continue;
    const sets=e.sets.map(x=>x.extra||attS(x)!==rif||x.kg==null||x.sec!=null?null:x.drop?primoScalino(x):x).filter(Boolean).map(come); if(sets.length) out.push({date:h.start,sets}); }
  return out;
}
/* ---------------- PIANO: legge lo storico e sceglie la leva (peso, ripetizioni, serie, recupero) ----------------
   Le soglie (5%, 21 giorni, 60 giorni…) sono regole pratiche dell'app, non numeri presi dagli studi. */
const okSets = (l,rif="") => (l||[]).map(x=>x.drop?primoScalino(x):x).filter(x=>x&&!x.extra&&attS(x)===rif&&!x.drop&&x.sec==null&&x.kg!=null&&x.reps);
const mean = a => a.reduce((x,y)=>x+y,0)/a.length;
/* forza stimata di una seduta: oltre le 20 ripetizioni la stima non è affidabile */
function sessE(l){ const g=l.filter(x=>x.reps+(x.rir||0)<=20), v=(g.length?g:l).map(x=>e1(x)||0); return Math.max(...v); }
/* andamento: ultime sedute confrontate con le precedenti, solo se paragonabili (stessa macchina/convenzione) */
function trendOf(L){
  const now=L.length?L[0].date:0, R=[]; for(const x of L){ const e=sessE(x.sets); if(now-x.date>60*864e5) break; if(R.length&&(e/R[R.length-1].e>1.35||e/R[R.length-1].e<0.74)) break; R.push({date:x.date,e,sets:x.sets}); if(R.length===6) break; }
  if(R.length<4) return {k:"pochi",R};
  const h=R.length>=6?3:2, a=R.slice(0,h).map(x=>x.e), b=R.slice(h).map(x=>x.e), d=mean(a)/mean(b)-1;
  const k = d<=-0.05&&a[0]<Math.max(...b)*0.98 ? "calo" : R.length>=6&&d<0.02&&Math.max(...a)<=Math.max(...b)*1.01 ? "stallo" : d>=0.02 ? "crescita" : "stabile";
  return {k,d,R}; }
/* serie a settimana per muscolo: dirette + mezza per ogni indiretta (Pelland 2026), media degli ultimi 14 giorni, seduta in corso compresa.
   14 giorni e non 7: col ciclo di 4 giorni in una settimana cade a volte una seduta, a volte due */
function weekSets(id){ const g=exGroup(id), lim=Date.now()-14*864e5; let dir=0, ind=0; const add=(ex,ss)=>{ const q=ss.filter(countsInStats).length; if(exGroup(ex)===g) dir+=q; else if((MUSCLE_IND[ex]||[]).includes(g)) ind+=q; };
  st.history.forEach(h=>{ if(h.start>=lim) h.ex.forEach(e=>add(e.ex,e.sets)); }); if(st.cur) curList().forEach((x,k)=>add(x[0],setsOf(k)));
  const m=x=>Math.round(x*10)/10; return {g,n:m((dir+ind/2)/2),dir:m(dir/2),ind:m(ind/2)}; }
/* possibili cause, solo se si vedono nei dati */
function causesOf(id,it,T){ const out=[], R=T.R;
  const hv=R.slice(0,3).filter(x=>x.sets[0].reps+(x.sets[0].rir||0)<it[2]).length; if(hv>=2) out.push(`prima serie sotto le ${it[2]} rep in ${hv===3?"tutte le":"2 delle"} ultime 3 sedute: parti troppo pesante`);
  const gp=R.slice(0,3).map((x,i)=>R[i+1]?(x.date-R[i+1].date)/864e5:9).filter(x=>x<2.5).length; if(gp) out.push("meno di 3 giorni tra due sedute dello stesso esercizio");
  try{ const lim=ymdLocal(Date.now()-8*864e5), fd=food||JSON.parse(localStorage.getItem("gc_food")||"null"), g=((fd&&fd.giorni)||[]).filter(r=>(r.data||"")>=lim&&r.giorno_completo!=="no"&&fdNum(r.kcal)>0&&fdNum(r.kcal_min)>0); if(g.length>=3){ const q=mean(g.map(r=>fdPct(fdNum(r.kcal),fdTargetOf(fdNum(r.kcal_min),fdNum(r.kcal_max))))); if(q<PCT_LO) out.push(`calorie al ${Math.round(q*100)}% del target negli ultimi ${g.length} giorni registrati`); } }catch(e){}
  return out; }
function plan(id,it,curSets){
  const [,n,lo,hi]=it, rifV=varRif(id), cur=okSets(curSets,rifV), L=[...(cur.length?[{date:Date.now(),sets:cur}]:[]),...perfsOf(id).map(x=>({date:x.date,sets:okSets(x.sets,rifV)})).filter(x=>x.sets.length)];
  if(!L.length) return null;
  const tk=!cur.length&&BAR_OK.has(id)&&st.cur&&item()&&item()[0]===id?(barMode(st.cur.exIdx)?st.cur.cw[st.cur.exIdx]:0):null;
  /* forza di riferimento = metà tra la media e la migliore delle ultime 3 sedute (1RM stimato); il peso parte dalla migliore, a pari merito la più recente */
  const bE=x=>Math.max(...x.sets.map(y=>e1rm(y.kg,y.reps,y.rir||0))),   // oltre 20 rip la stima gonfia: conto al massimo 20
    w3=L.slice(0,3).filter(x=>L[0].date-x.date<=60*864e5).map(x=>({date:x.date,sets:tk==null?x.sets:x.sets.map(y=>toEq(y,tk))})), win=w3.filter(x=>{ const q=bE(x)/bE(w3[0]); return q<1.35&&q>0.74; }), base=win.reduce((a,b)=>bE(b)>bE(a)*1.005?b:a);   // salti così grandi = altra macchina: non si mescolano
  const ws=base.sets, F=x=>x.reps+(x.rir||0), okR=ws.filter(x=>F(x)>=lo);
  /* serie di partenza: la più pesante nel range della seduta migliore; se lì non ce n'è, delle ultime 3; se non ce n'è nessuna, quella arrivata più vicino al range */
  const tutte=win.flatMap(x=>x.sets), okT=tutte.filter(x=>F(x)>=lo), pes=l=>l.reduce((a,b)=>b.kg>a.kg+0.01?b:a);
  let ref=okR.length?pes(okR):okT.length?pes(okT):tutte.reduce((a,b)=>F(b)>F(a)||F(b)===F(a)&&b.kg>a.kg?b:a);
  let at=(okR.length?ws:(win.find(x=>x.sets.includes(ref))||base).sets).filter(x=>Math.abs(x.kg-ref.kg)<0.01); const low=at.reduce((a,b)=>b.reps<a.reps?b:a);
  let a=advise(it,ref); if(a.v==="up"&&advise(it,low).v!=="up") a={...advise(it,low),v:"all"};
  let u=a.u, pack=a.pack; const kg=p=>Math.max(0,(toKg(p,u)-(ref.cw||0))/(ref.rp||1)*(ref.gf||1)), R2=x=>Math.round(x*100)/100;
  const E3=win.map(bE), e=(mean(E3)+Math.max(...E3))/2, left=p=>kg(p)?Math.floor(30*(e/kg(p)-1)+1e-6):hi, T=trendOf(L);
  const gap=cur.length?0:Math.floor((Date.now()-L[0].date)/864e5); let p=a.p, mode=a.v;
  if(gap>21&&p){ const st0=loadStep(id,u,p), q=Math.floor(p*0.9/st0+1e-6)*st0; if(q>0&&kg(q)>=kg(p)*0.8) p=q; mode="rientro"; }
  /* limiti presi dai dati: al massimo un gradino sopra l'ultima seduta (con i pesi usati lì), e un peso su cui nelle ultime 3 sedute non sei mai arrivato al minimo si abbassa */
  const same=q=>win.flatMap(x=>x.sets).filter(x=>Math.abs(x.kg/kg(q)-1)<0.01).map(F), /* rep possibili con quel peso secondo le ultime 3 sedute, contando anche le serie fatte con pesi maggiori */
    puo=q=>Math.max(0,...win.flatMap(x=>x.sets).filter(x=>x.kg>=kg(q)*0.99).map(x=>30*((e1(x)||0)/kg(q)-1))), capR=q=>{ const z=same(q); return z.length?Math.max(Math.max(...z)+2,Math.floor((Math.max(...z)+2+puo(q))/2+0.01)):99; }, from=ref, top=win[0].sets.reduce((a,b)=>b.kg>a.kg?b:a);
  if(p&&mode!=="rientro"&&mode!=="few"&&base!==win[0]){
    const crollo=win[0].sets.length>1&&win[0].sets[win[0].sets.length-1].reps<lo&&Math.abs(win[0].sets[win[0].sets.length-1].kg/top.kg-1)<0.01;
    if((T.k==="calo"||crollo)&&kg(p)>top.kg*1.005){ ref=top; u=unitOf(top); pack=top.pv!=null; p=top.pv!=null?top.pv:valOf(top); mode="resta"; }   // in calo, o con l'ultima serie sotto il range, non si propone più peso dell'ultima volta
    else if(kg(p)>top.kg*1.005&&Math.max(...base.sets.map(x=>x.kg))<=top.kg*1.005&&top.reps<hi){ ref=top; u=unitOf(top); pack=top.pv!=null; p=top.pv!=null?top.pv:valOf(top); mode="ok"; }   // stesso peso della migliore ma range non chiuso: si resta
    else if(kg(p)>top.kg*1.005){ const m=kg(p); ref=top; u=unitOf(top); pack=top.pv!=null; p=top.pv!=null?top.pv:valOf(top); const q=R2(p+loadStep(id,u,p)); if(kg(q)<=m*1.005) p=q; mode="torna"; }
    for(let z=0;z<2&&same(p).length&&puo(p)<lo-0.01;z++){ const q=R2(p-loadStep(id,u,p)); if(!(q>0)||kg(q)<from.kg*0.7) break; p=q; mode="torna"; } }
  /* a parità di peso conta la seduta in cui hai fatto più ripetizioni */
  if(p){ const eq=win.map(x=>x.sets.filter(y=>Math.abs(y.kg/kg(p)-1)<0.01)).filter(x=>x.length); if(eq.length&&(mode==="ok"||mode==="more"||mode==="few"||mode==="resta")) at=eq.reduce((a,b)=>b[0].reps>a[0].reps?b:a); }
  const cima=win[0].sets.filter(x=>x.kg>=kg(p)*0.995).length>=n&&win[0].sets.every(x=>x.reps>=hi);
  if(mode==="up"&&base!==win[0]&&p&&30*(e/kg(p)-1)<lo-0.5){ p=ref.pv!=null?ref.pv:valOf(ref); mode="more"; }   // la migliore dice di salire, l'insieme no
  /* ultima seduta: tutte le serie in cima al range allo stesso peso, e la forza di riferimento basta per restare nel range col gradino dopo → si sale, anche con andamento in calo */
  if(p&&["ok","more","all","resta"].includes(mode)&&!cur.length){ const q=win[0].sets.filter(x=>Math.abs(x.kg/top.kg-1)<0.01), P0=top.pv!=null?top.pv:valOf(top), su=R2(P0+loadStep(id,unitOf(top),P0)), ku=(toKg(su,unitOf(top))-(top.cw||0))/(top.rp||1)*(top.gf||1);
    const tutteSu=q.length>1&&q.length===win[0].sets.length&&q.every(x=>x.reps>=hi), resto=30*(e/ku-1);
    if(tutteSu&&resto>=lo){ ref=q.reduce((a,b)=>b.reps>a.reps?b:a); u=unitOf(top); pack=top.pv!=null; p=su; mode="up"; } }
  const step=p?loadStep(id,u,p):0, up=R2(p+step), pct=p&&kg(p)?kg(up)/kg(p)-1:0;
  const need=p&&kg(p)?Math.ceil(30*((1+lo/30)*kg(up)/kg(p)-1)-1e-6):hi, upAt=Math.max(hi,need);   // ripetizioni che servono per restare nel range col peso nuovo
  /* obiettivo per ogni serie: la seconda segue il tuo calo abituale a parità di peso */
  const rt=L.slice(0,8).map(x=>x.sets).filter(x=>x.length>1&&Math.abs(x[0].kg-x[1].kg)<0.01).map(x=>x[1].reps/x[0].reps).sort((x,y)=>x-y), ratio=clamp(rt.length?rt[Math.floor(rt.length/2)]:0.9,0.7,1);
  const lr=q=>kg(q)?Math.round(30*(e/kg(q)-1)):hi, bs=base.sets.reduce((a,b)=>(e1(b)||0)>(e1(a)||0)?b:a), ult=p?win[0].sets.filter(x=>Math.abs(x.kg/kg(p)-1)<0.01):[], piu=base===win[0]?1:0;   // mai meno di quanto fatto l'ultima volta con quel peso; se è stata la migliore, una in più
  const g1 = Math.min(p&&mode!=="few"?capR(p):99, mode==="up"||mode==="down"||mode==="rientro"||mode==="torna" ? clamp(lr(p),Math.min(lo,Math.max(1,lr(p))),hi) : mode==="all" ? hi
    : Math.max(ult.length?Math.min(cima?upAt:hi,ult[0].reps+piu):1, Math.min(cima?upAt:hi, at[0]?at[0].reps+2:99, lr(p)+((bs.rir||0)>=1?0:1))));
  const goals=[Math.max(1,Math.floor(g1+0.01))]; for(let k=1;k<n;k++) goals.push(Math.floor(0.01+Math.min(g1,Math.max(Math.round(g1*Math.pow(ratio,k)),ult[k]?ult[k].reps+piu:0,Math.min(lo,g1)))));
  if(p&&mode!=="resta"&&mode!=="few"){ const mx=ult.length?Math.max(...ult.map(x=>x.reps+Math.max(2,x.rir||0))):Math.round(30*(bE(win[0])/kg(p)-1))+2; goals.forEach((g,k)=>{ goals[k]=Math.min(g,Math.max(Math.min(lo,g),Math.floor(mx)),k?goals[k-1]:99); }); }   // al massimo 2 rep oltre l'ultima volta: con lo stesso peso le rep fatte, con un altro peso quelle che valeva la forza di quel giorno
  if(mode==="resta") goals.forEach((g,k)=>{ if(ult[k]) goals[k]=Math.min(g,Math.max(lo,ult[k].reps+2)); if(k) goals[k]=Math.min(goals[k],goals[k-1]); });   // al massimo 2 rep in più di quelle fatte davvero
  /* una serie finita sotto il minimo del range con questo peso: lo dico, e non chiedo più di 2 rep in più (minimo del range) */
  const sotto=p&&["ok","more","few","all"].includes(mode)?ult.findIndex((x,k)=>k>0&&x.reps<lo&&ult[0].reps>=lo):-1;
  if(sotto>0) for(let k=sotto;k<n;k++) goals[k]=Math.min(goals[k],goals[k-1],ult[k]?Math.max(lo,ult[k].reps+2):99);
  const W=weekSets(id), causes=T.k==="calo"||T.k==="stallo"?causesOf(id,it,T):[];
  const lt=x=>wTxt(x,u)+(isBar(ref)?" per lato (bilanciere)":isLato(ref)?" per lato":pack?" sul pacco":""), pc=`${Math.round(pct*100)}%`;
  let leva, perche;
  if(mode==="rientro"){ leva="riparti"; perche=`Sono passati ${gap} giorni: riparti un po' più leggero, poi torni su in fretta.`; }
  else if(mode==="torna"){ leva="peso"; perche=`Il ${dateTxt(base.date)} hai fatto ${wTxt(from.pv!=null?from.pv:valOf(from),unitOf(from))}${isLato(from)||isBar(from)?" per lato":""} × ${from.reps}, la migliore delle ultime 3 sedute. ${kg(p)>top.kg*1.005?(Math.max(...base.sets.map(x=>x.kg))>top.kg*1.005?"L'ultima volta eri più leggero: risali un gradino alla volta.":`L'ultima volta ${lt(top.pv!=null?top.pv:valOf(top))} × ${top.reps}: sali di un gradino.`):"Con il peso di oggi punta a più ripetizioni, poi risali."}`; }
  else if(mode==="resta"){ leva="ripetizioni"; perche=T.k==="calo"?`Nelle ultime sedute sei in calo: resta sul peso dell'ultima volta, riprendi le ripetizioni e poi sali (regola pratica).`:`L'ultima volta l'ultima serie è scesa sotto le ${lo} rep: resta su questo peso finché tutte le serie sono nel range (regola pratica).`; }
  else if(mode==="up"){ leva="peso"; perche=`Hai chiuso il range (${hi} rep) con ${lt(ref.pv!=null?ref.pv:valOf(ref))}: aumenta il peso, le ripetizioni caleranno ed è normale.`; }
  else if(mode==="down"){ leva="peso"; perche=`Con ${lt(ref.pv!=null?ref.pv:valOf(ref))} non arrivi a ${lo} rep: un gradino in meno e ricostruisci.`; }
  else if(!p){ leva="ripetizioni"; perche="A corpo libero: aggiungi ripetizioni."; }
  else if(upAt>30){ leva="ripetizioni"; perche=`Il gradino dopo vale +${pc}: troppo. Aggiungi ripetizioni fino a 30, oppure usa micro-pesi o una variante più dura.`; }
  else if(pct>0.1){ leva="ripetizioni"; perche=`Il gradino dopo vale +${pc}: prima arriva a ${upAt} rep, così a ${lt(up)} resti nel range.`; }
  else if(mode==="all"){ leva="ripetizioni"; perche=`Una serie è già in cima: porta anche le altre a ${hi}, poi sali.`; }
  else if(ult.some(x=>x.reps<lo)){ const k=ult.findIndex(x=>x.reps<lo); leva="ripetizioni"; perche=`L'ultima volta la ${k+1}ª serie era a ${ult[k].reps} rep, sotto il minimo di ${lo}: stesso peso, prima porta tutte le serie tra ${lo} e ${hi}.`; }
  else { leva="ripetizioni"; perche=`Sei dentro il range ${lo}–${hi}: aggiungi ripetizioni, il peso sale dopo.`; }
  if(sotto>0) perche=`L'ultima volta la prima serie era nel range, la ${sotto+1}ª è scesa a ${ult[sotto].reps} rep, sotto il minimo di ${lo}: stesso peso finché tutte restano tra ${lo} e ${hi} (regola pratica).`;
  { const gia=p?win.flatMap(x=>x.sets).filter(x=>Math.abs(x.kg/kg(p)-1)<0.01).map(x=>x.reps):[]; if(mode==="up"&&gia.length&&Math.max(...gia)<lo) perche=`Con ${lt(p)} finora sei arrivato a ${Math.max(...gia)} rep, sotto il minimo di ${lo}. Con ${wTxt(ref.pv!=null?ref.pv:valOf(ref),u)} ne hai fatte ${ref.reps}: riprova, e se resti sotto ${lo} torna lì.`; }
  let avviso=sotto>0?`La ${sotto+1}ª serie è scesa a ${ult[sotto].reps} rep, sotto il minimo di ${lo}: recupera ${it[4]<120?"2 minuti":"1 minuto in più"}; se non basta, falla un gradino più leggera.`:"";
  if(T.k==="calo"&&mode!=="up") avviso=`📉 In calo del ${Math.round(-T.d*100)}% nelle ultime sedute: niente aumenti forzati${causes.length?` · possibile causa: ${causes[0]}`:""}.`;
  else if(T.k==="stallo"&&mode!=="up") avviso=`➖ Fermo da ${T.R.length} sedute: ${kg(p)>Math.max(...win[0].sets.map(x=>x.kg))*1.005?"cambio leva, un gradino di peso in più":W.n<10&&n<3?`aggiungi 1 serie (${W.g}: ${kgTxt(W.n)} a settimana)`:"se anche oggi le rep non salgono, la volta dopo prova una serie più pesante e una più leggera"}.`;
  if(p&&g1<lo&&mode!=="rientro") avviso=`Sotto il range ${lo}–${hi}, ma il gradino più leggero sarebbe troppo piccolo: recupera ${it[4]<=90?"2 minuti":"1 minuto in più"} e risali fino a ${lo}.${avviso?" "+avviso:""}`;
  const tgt=p?`${lt(p)} × ${goals.join(" · ")}`:`${goals.join(" · ")} rep`, quando=mode==="up"||!p||upAt>hi+5?"":`${lt(up)} quando fai ${upAt} rep in tutte le serie`;
  const k=R2(kg(p));
  return {v:u==="lb"?R2(fromKg(k,"lb")):k,u,kg:k,up:mode==="up",mode,leva,goals,tgt,perche,avviso,quando,T,W,causes,pct,upAt,upTxt:lt(up),gap,ratio,base,win,E3,e,
    txt:`**${tgt}**${quando?` · ${quando}`:""}${avviso?`\n${avviso}`:""}`};
}
const nextTime = (it,sets) => okSets(sets,varRif(it[0])).length?plan(it[0],it,sets):null;
const itOf = id => st.cur&&item()[0]===id?item():slotOf(id);
function ruleSugg(id){ return plan(id,itOf(id)); }
const whyBtn = id => ` <button type="button" class="vchip" data-plan="${id}">🧠 perché</button>`;
/* "prossima volta": conta anche la seduta in corso */
function nextSugg(id){ if(st.cur){ const k=curList().findIndex((x,i)=>x[0]===id&&setsOf(i).length); if(k>=0){ const nt=nextTime(curList()[k],setsOf(k)); if(nt) return {v:nt.v,u:nt.u,kg:nt.kg,rule:nt}; } } const g=suggested(id); return g?{...g,kg:toKg(g.v,g.u)}:null; }
/* carico consigliato per oggi: {v,u} nell'unità usata l'ultima volta */
function suggested(exId){
  if(!EX[exId] || EX[exId].kind==="time") return null;
  const r=ruleSugg(exId); if(r) return {v:r.v,u:r.u,rule:r};
  const s=st.sugg[exId]; return s&&s.kg!=null ? (s.u==="lb"?{v:s.v,u:"lb"}:{v:s.kg,u:"kg"}) : null;
}
function suggestedKg(exId){ const g=suggested(exId); return g?toKg(g.v,g.u):null; }
function suggTxt(exId){ const g=suggested(exId); if(!g) return null; return g.u==="lb"?`${wTxt(g.v,"lb")} (≈${r1(toKg(g.v,"lb"))} kg)`:`${wTxt(g.v,"kg")} (≈${r1(g.v/LB)} lb)`; }
/* unità da usare per l'esercizio corrente se l'utente non la dice */
function prefUnit(){
  const i=st.cur.exIdx, id=item()[0], ov=(st.cur.unitPref||{})[i]; if(ov) return ov;
  const ss=setsOf(i).filter(x=>x.kg!=null); if(ss.length) return unitOf(ss[ss.length-1]);
  const g=suggested(id); if(g) return g.u;
  return st.settings.defUnit||"kg";
}
/* riferimento in kg per capire se un numero è più plausibile in kg o in libbre */
function refKg(id){
  const ss=setsOf(st.cur.exIdx).filter(x=>x.kg!=null); if(ss.length) return ss[ss.length-1].kg;
  return suggestedKg(id);
}

/* ---------------- parser delle serie ---------------- */
const WORDS={zero:0,uno:1,una:1,un:1,due:2,tre:3,quattro:4,cinque:5,sei:6,sette:7,otto:8,nove:9,dieci:10,undici:11,dodici:12,tredici:13,quattordici:14,quindici:15,sedici:16,diciassette:17,diciotto:18,diciannove:19,venti:20,ventuno:21,ventidue:22,ventitre:23,"ventitré":23,ventiquattro:24,venticinque:25,ventisei:26,ventisette:27,ventotto:28,ventinove:29,trenta:30,quaranta:40,cinquanta:50,sessanta:60,settanta:70,ottanta:80,novanta:90,cento:100};
function norm(t){
  t=t.toLowerCase().replace(/’/g,"'");
  t=t.replace(/[a-zàèéìòù]+/g,w=>WORDS[w]!=null?String(WORDS[w]):w);
  t=t.replace(/(\d+)\s*e\s*mezzo/g,(m,a)=>a+".5").replace(/(\d),(\d)/g,"$1.$2");
  return t;
}
function parseSet(raw){
  let t=" "+norm(raw)+" ", kg=null, unit=null, reps=null, rir=null, m;
  const take=(re,f)=>{ m=t.match(re); if(m){ f(m); t=t.replace(m[0]," "); return true;} return false; };
  const rr=(a,b)=>b!=null&&b!==""&&+b>+a ? (+a + +b)/2 : +a;   // "1-2" o "1/2" = 1,5; "1.5" = 1,5
  take(/\brir\s*(?:di|=|:)?\s*(\d(?:\.5)?)(?:\s*[-–\/]\s*(\d))?(?!\d)/,m=>rir=rr(m[1],m[2])) || take(/\b(\d(?:\.5)?)(?:\s*[-–\/]\s*(\d))?\s*rir\b/,m=>rir=rr(m[1],m[2])) || take(/@\s*(\d(?:\.5)?)(?:\s*[-–\/]\s*(\d))?(?!\d)/,m=>rir=rr(m[1],m[2])) || take(/\b(\d)\s*(?:in canna|di riserva|buffer)/,m=>rir=+m[1]);
  take(/(\d+(?:\.\d+)?)\s*(lbs?|libbr[ae]|pounds?|kg|kili|kilo|chili|chilo|k)\b/,m=>{ kg=+m[1]; unit=/^(lb|libbr|pound)/.test(m[2])?"lb":"kg"; });
  take(/(\d+)\s*(?:rip\w*|reps?|volte|ripetizioni)\b/,m=>reps=+m[1]);
  if(kg==null && reps==null) take(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+)\b/,m=>{kg=+m[1];reps=+m[2];});
  if(reps==null) take(/(?:\bx|×|\bper)\s*(\d+)\b/,m=>reps=+m[1]);
  if(kg==null) take(/(?:\bcon|\bcarico|\bpeso|\ba)\s*(\d+(?:\.\d+)?)\b/,m=>kg=+m[1]);
  const left=(t.match(/\d+(?:\.\d+)?/g)||[]).map(Number);
  for(const n of left){
    if(reps==null && kg!=null){ reps=n; continue; }
    if(kg==null && reps!=null){ kg=n; continue; }
    if(kg==null && reps==null){ kg=n; continue; }
    if(rir==null && n<=6){ rir=n; continue; }
  }
  let wOnly=false;
  if(kg!=null && reps==null && rir==null && left.length===1){
    // un numero da solo: piccolo = ripetizioni ("9"), grande o con decimali = carico ("165", "22.5")
    const hi=st.cur&&item()?item()[3]:15;
    if(Number.isInteger(kg) && kg<=hi+8){ reps=kg; kg=null; } else wOnly=true;
  }
  if(kg!=null && unit!=null && reps==null && rir==null) wOnly=true;   // "165 lb" da solo = carico
  if(reps!=null && (reps<1||reps>60)) reps=null;
  if(rir!=null && rir>10) rir=null;
  if(unit==null){ if(/\b(lbs?|libbr[ae]|pounds?)\b/.test(t)) unit="lb"; else if(/\b(kg|chili|kili)\b/.test(t)) unit="kg"; }
  return {kg,unit,reps,rir,found:reps!=null||rir!=null&&kg!=null||wOnly&&kg!=null};
}
const isQuestion = t => /\?/.test(t) || /^\s*(come|perch|cosa|qual|quant[oie]? |quando|posso|devo|dovrei|meglio|ho (dolore|male)|mi fa|che |dove|spiega|consigli|è normale|e se|va bene)/i.test(t);

/* ---------------- chat ---------------- */
function addMsg(who,text,cls=""){
  if(!st.cur) return;
  st.cur.chat.push({who,text,cls,t:Date.now()});
  if(st.cur.chat.length>300) st.cur.chat=st.cur.chat.slice(-300);
  save(); drawMsg({who,text,cls});
}
const bot=(t,cls)=>addMsg("bot",t,cls), sys=t=>addMsg("sys",t), user=t=>addMsg("user",t);
function drawMsg(m){
  const d=document.createElement("div");
  d.className=`msg ${m.who} ${m.cls||""}`;
  d.innerHTML = m.who==="bot" ? m.text : esc(m.text);   // i testi del bot sono generati dall'app già sicuri
  $("#chat").appendChild(d); d.querySelectorAll(".qw").forEach(centerQW); $("#chat").scrollTop=1e9;
  return d;
}

/* tasti rapidi con i carichi vicini a quelli dell'ultima volta (e al consigliato) */
function quickWeights(id,focusV,focusU){
  const e=EX[id]; if(!e||e.kind==="time") return "";
  const p=lastPerf(id), g=suggested(id), cur=setsOf(st.cur.exIdx).filter(x=>x.kg!=null&&!x.extra);
  const ov=(st.cur.unitPref||{})[st.cur.exIdx];
  const u=focusU || ov || (cur.length?unitOf(cur[cur.length-1]):g?g.u:p&&p.sets.some(x=>x.kg!=null)?unitOf(p.sets.filter(x=>x.kg!=null).pop()):prefUnit());
  const inc=(u==="lb"?st.settings.incLb:st.settings.inc)[e.eq||"machine"] || (u==="lb"?5:2.5);
  const R=v=>Math.round(v*100)/100, snap=v=>R(Math.max(inc,Math.round(v/inc)*inc));
  const inU=(v,vu)=>vu===u?v:snap(fromKg(toKg(v,vu),u));
  let c = focusV!=null&&focusV!=="__vals" ? inU(focusV,focusU||u) : g ? inU(g.v,g.u) : cur.length ? inU(valOf(cur[cur.length-1]),unitOf(cur[cur.length-1])) : null;
  { const a=adjOf(st.cur.exIdx); if(adjOn(a)&&c!=null&&(focusV==null||focusV==="__vals")) c=snap(c*a.r/a.gf+fromKg(a.cw,u)); }
  if(c==null && p){ const ls=p.sets.filter(x=>x.kg!=null&&!x.extra); if(ls.length) c=inU(valOf(ls[ls.length-1]),unitOf(ls[ls.length-1])); }
  if(c==null) c=e.eq==="bw"?0:u==="lb"?45:20;
  c=R(c);
  const step=u==="kg"&&inc<2.5&&Math.abs(c/2.5-Math.round(c/2.5))<1e-6?2.5:inc;   // es. manubri 7,5 → 5 / 10
  // gamma ampia: dal minimo fino a ~3 volte il consigliato (almeno 40 passi sopra), così si trova qualsiasi carico
  const arr=[]; const top=Math.max(c*3, c+40*step), kmin=-Math.ceil(c/step), kmax=Math.min(Math.ceil((top-c)/step),150);
  for(let k=kmin;k<=kmax;k++){ const v=R(c+k*step); if(v>0||(e.eq==="bw"&&v===0)) arr.push(v); }
  if(focusV==="__vals") return {u,c,arr};
  return `<div class="qw" data-qex="${st.cur.exIdx}|${id}"><button type="button" class="qu" data-qunit="${u==="lb"?"kg":"lb"}" title="Passa a ${u==="lb"?"chili":"libbre"}">${u} ⇄</button>${arr.map(v=>`<button type="button" class="${v===c?"acc":""}" data-qw="${v}|${u}|${st.cur.exIdx}|${id}">${kgTxt(v)}</button>`).join("")}</div>`;
}
/* scorre la riga dei pesi in modo che il consigliato sia al centro */
function centerQW(row){ const a=row.querySelector(".acc"); if(!a) return; const ra=a.getBoundingClientRect(), rr=row.getBoundingClientRect(); row.scrollLeft+=ra.left-rr.left-rr.width/2+ra.width/2; }
$("#chat").addEventListener("click",ev=>{
  const qu=ev.target.closest("[data-qunit]");
  if(qu && st.cur){ const row=qu.closest(".qw"), [k,id]=row.dataset.qex.split("|");
    const okEx = (+k===st.cur.exIdx && item()[0]===id) || (extraIdx()===+k && curList()[+k] && curList()[+k][0]===id);
    if(!okEx) return sys("Quei tasti erano per un altro esercizio: usa quelli dell'ultimo messaggio.");
    (st.cur.unitPref ||= {})[+k]=qu.dataset.qunit; save(); drawChips(); drawExbar();
    row.outerHTML=withEx(+k,()=>quickWeights(id)); document.querySelectorAll('#chat .qw').forEach(r=>{ if(r.dataset.qex===`${k}|${id}`) centerQW(r); }); return; }
  const b=ev.target.closest("[data-qw]"); if(!b||!st.cur) return;
  const [v,u,k,id]=b.dataset.qw.split("|");
  const okEx = (+k===st.cur.exIdx && item()[0]===id) || (extraIdx()===+k && curList()[+k] && curList()[+k][0]===id);
  if(!okEx){ sys("Quei tasti erano per un altro esercizio: usa quelli dell'ultimo messaggio."); return; }
  unlockAudio(); user(`${kgTxt(+v)} ${u}`); nuovoPeso(+v); st.cur.pending=null;
  logSet({kg:+v,unit:u,unitOk:true,reps:null,rir:null});
});
/* tabella di una seduta passata (tutte le serie, extra/riscaldamento in grigio) */
function perfTableHtml(p,title,foot,top){ const ws=p.sets.filter(x=>x.sec==null); let nn=0;
  let t=`<div class="is warn">${title}</div>`;
  t+=`<table class="mt it"><tr><th>Serie</th><th>Carico</th><th>Reps</th><th>RIR</th></tr>${ws.map(x=>{ const ex=!!x.extra, c="wv";
    return `<tr><td>${ex?esc(x.tipo&&x.tipo!=="extra"?x.tipo.slice(0,6)+".":"extra"):++nn}</td><td class="${c}">${esc(setWB(x))}${x.att?`<br><span class="muted">${esc(x.att)}</span>`:""}</td><td class="${c}">${x.rr?esc(x.rr):repsTxt(x)}</td><td class="${c}">${x.rt?esc(x.rt):rirTxt(x.rir)}${top&&x===top?" 🏆":""}</td></tr>`; }).join("")}</table>`;
  const ms=[...new Set(ws.map(x=>x.m).filter(Boolean))]; if(ms.length) t+=`<div class="muted">${esc(ms.join(" · "))}</div>`;
  if(foot) t+=`<div class="muted">${foot}</div>`;
  return t;
}
/* seduta migliore di un esercizio: quella con il massimale stimato (e1RM) più alto tra le serie allenanti */
/* su cavi e macchine un 1RM oltre il 35% sopra l'ultima sessione = altra macchina (altra palestra): non è un record confrontabile */
const altraMacchina=(id,e,ultimo)=>!["db","bb","bw","smith","plate"].includes((EX[id]||{}).eq||"machine")&&ultimo>0&&e>ultimo*1.35;
/* SERIE MIGLIORE, definizione unica (scheda, 1RM dopo la serie, record, grafici, backup).
   v = 1RM stimato col RIR, z = lo stesso con le sole rep fatte. Una differenza entro il 3% è dentro l'errore della stima:
   lì vince chi ha fatto di più davvero (z), non il RIR dichiarato né la seduta più recente. */
const MARG=1.03, reale=x=>{ const d=x.drop&&x.drop.length, r=d?x.drop[0].reps:x.reps, i=x.rir||0; return (1+Math.min(REP_MAX,r)/30)/(1+Math.min(REP_MAX,r+i)/30); };
function miglioreDi(L){ if(!L.length) return null; const m=Math.max(...L.map(o=>o.v)); return {...L.filter(o=>o.v>=m/MARG).reduce((a,b)=>b.z>=a.z*0.995?(b.z>a.z*1.005||b.v>=a.v*0.995?b:a):a),m}; }
/* una serie nuova supera la migliore solo se è oltre il margine o se ha più rep fatte davvero */
const batte=(x,B)=>{ const v=e1(x)||0, q=setRep1(x)>=BEST_MIN_REPS?1:0; return !B||q>(B.q||0)||q===(B.q||0)&&v>B.v+0.05&&(v>B.m*MARG||v*reale(x)>B.z+0.05); };
const aggiungi=(x,B)=>{ const v=e1(x)||0, q=setRep1(x)>=BEST_MIN_REPS?1:0; return batte(x,B)?{v,z:v*reale(x),m:B&&q===(B.q||0)?Math.max(B.m,v):v,q,date:null,top:x}:{...B,m:q===(B.q||0)?Math.max(B.m,v):B.m}; };
function bestPerf(exId,att=varRif(exId)){
  const L=[]; st.history.forEach(h=>{ const e=h.ex.find(x=>x.ex===exId && x.sets.length); if(!e) return;
    const S=e.sets.filter(s=>countsInStats(s)&&attS(s)===att&&s.kg!=null&&s.reps).map(x=>({v:e1(x)||0,x})).filter(o=>o.v>0).map(o=>({...o,top:o.x,z:o.v*reale(o.x),q:setRep1(o.x)>=BEST_MIN_REPS?1:0,date:h.start,session:h.session,sets:e.sets})); if(S.length) L.push({S,e:Math.max(...(S.some(o=>o.q)?S.filter(o=>o.q):S).map(o=>o.v))}); });
  if(!L.length) return null; const ul=L[L.length-1].e, P=L.filter(x=>!altraMacchina(exId,x.e,ul)).flatMap(x=>x.S), q=Math.max(...P.map(o=>o.q));
  return miglioreDi(P.filter(o=>o.q===q));
}
/* le due sessioni prima dell'ultima, una riga ciascuna */
function altrePerf(id,n=2){ const out=[]; let salta=true; for(let i=st.history.length-1;i>=0&&out.length<n;i--){ const h=st.history[i], e=h.ex.find(x=>x.ex===id&&x.sets.length); if(!e||VARI[id]&&!e.sets.some(x=>attS(x)===varRif(id))) continue; if(salta){ salta=false; continue; } const w=e.sets.filter(x=>!x.extra&&x.sec==null&&x.kg!=null&&(!VARI[id]||attS(x)===varRif(id))); if(w.length) out.push({date:h.start,sets:w}); } return out; }
const breveTxt=x=>x.drop&&x.drop.length?`⬇ ${x.drop.map(d=>kgTxt(d.pv!=null?d.pv:d.v!=null?d.v:d.kg)).join("→")} ${unitOf(x)}${isBar(x)||isLato(x)?"/lato":""} × ${x.drop.map(d=>d.reps).join("+")}${attS(x)?` (${attS(x)})`:""}`:`${wTxt(x.pv!=null?x.pv:valOf(x),unitOf(x))}${isBar(x)||isLato(x)?"/lato":""} × ${x.reps}${attS(x)?` (${attS(x)})`:""}`;
function introExercise(){
  if(isTimeIt(item())) return introTimed();
  const it=item(), e=exOf(it), [id,n,lo,hi,rest]=it, list=curList();
  const p=lastPerf(id), g=suggested(id), mode=modeOf(id), xn=(st.exNotes||{})[id];
  const conv=(v,u)=>u==="lb"?`${kgTxt(v)} lb <span class="muted">(${r1(v*LB)} kg)</span>`:`${kgTxt(v)} kg <span class="muted">(${r1(v/LB)} lb)</span>`;
  let t=`<div class="ih">${st.cur.exIdx+1}/${list.length} — ${esc(e.n)} <span class="muted">· ${n}×${lo}–${hi}</span></div>${it[5]&&!(PRESE[id]&&/^presa\b/i.test(it[5]))?`<div class="muted">📌 ${esc(it[5])}</div>`:""}${presaBtn(st.cur.exIdx)}`;
  const aj=adjOf(st.cur.exIdx);
  if(g && latoK(st.cur.exIdx)) t+=`<div class="ok"><b class="okb">Carico: ${kgTxt(Math.round(toKg(g.v,g.u)/5)*2.5)} kg per lato</b> <span class="muted">· ${kgTxt(Math.round(toKg(g.v,g.u)/5)*5)} kg in tutto</span></div>`;
  else if(g && (aj.r>1||aj.cw)){ const pk=Math.round((g.v*aj.r+fromKg(aj.cw,g.u))*10)/10;
    t+=`<div class="ok"><b class="okb">Carico: ${wTxt(pk,g.u)} ${aj.cw<0?"per lato":"sul pacco"}</b> <span class="muted">· ${aj.cw<0?`bilanciere, barra ${kgTxt(-2*aj.cw)} kg = ${wTxt(g.v,g.u)} per manubrio`:`${aj.r>1?`carrucola ${aj.r}:1`:""}${aj.cw?` attacco ${kgTxt(aj.cw)} kg`:""} = ${wTxt(g.v,g.u)} reali`}</span></div>`; }
  else t+=`<div class="ok"><b class="okb">Carico: ${g?conv(g.v,g.u):"—"}</b></div>`;
  const done=workSets(st.cur.exIdx), pl=ruleSugg(id);
  if(pl) t+=`<div style="margin-top:4px"><b>Obiettivo: ${pl.goals.join(" · ")} rep</b>${pl.quando?` <span class="muted">· ${esc(pl.quando)}</span>`:""}</div>${pl.avviso?`<div class="warn">${esc(pl.avviso)}</div>`:""}<div>${whyBtn(id)}</div>`;
  else t+=`<div class="muted" style="margin-top:4px">Prima volta: scegli un peso che pensi di fare ${hi+3} volte e fermati a ${hi}. Dopo la prima serie ti dico di quanto spostarlo.</div>`;
  if(p){ const b=bestPerf(id), same=b&&b.date===p.date;
    t+=perfTableHtml(p,`Scorsa sessione — ${dateTxt(p.date)}`,null,b&&b.top);
    const al=altrePerf(id); if(al.length) t+=`<div class="prec"><span class="muted">${al.length>1?"Le due prima":"Quella prima"}</span>${al.map(z=>`<div><b>${dateTxt(z.date)}</b> ${z.sets.map(y=>esc(breveTxt(y))+(b&&b.top===y?" 🏆":"")).join(" · ")}</div>`).join("")}</div>`;
    if(b && !same) t+=perfTableHtml(b,`🏆 Serie migliore — ${dateTxt(b.date)}`,null,b.top);
  }
  const qw=quickWeights(id);
  if(setsOf(st.cur.exIdx).length) t+=`<div style="margin-top:6px"><b>${done.length>=n?"✓ Fatto":`Serie ${done.length+1}/${n}`}</b></div>`;
  if(qw) t+=qw;
  bot(t,"intro");
}

function introTimed(){
  const it=item(), e=exOf(it), [id,n,sec,,rest]=it, list=curList(), done=workSets(st.cur.exIdx).length;
  let t=`<b>${st.cur.exIdx+1}/${list.length} · ${esc(e.n)}</b>${e.s?` <span class="muted">(${esc(e.s)})</span>`:""}<br>${n} giri × ${holdTxt(it)} · pausa ${rest} s<br><span class="muted">${esc(e.cue)}</span>`;
  t+= done ? `<br><span class="muted">Già fatti ${done}/${n} giri.</span>` : `<br><span class="muted">Tocca <b>▶ Avvia</b>: il timer conta ${e.sides?"un lato, suona per cambiare lato, poi l'altro":"la durata"} e registra il giro da solo. Oppure scrivi <i>fatto</i>.</span>`;
  bot(t,"intro");
}

/* ---------------- gestione input ---------------- */
/* più serie nello stesso messaggio ("36x5 30x5") e note libere ("ha ceduto la presa") */
const FAIL_RE=/ced(ut|iment)|presa|non ce l|fallit|esaust|crampo|non riuscivo|non sono riuscito|mollat/i;
function setPairs(text){ const out=[]; const re=/(\d+(?:[.,]\d+)?)\s*(kg|lbs?|libbre)?\s*[x×*]\s*(?:rep[a-z]*|rip[a-z]*)?\s*(\d+)(?![\d.,])/gi; let m;
  while((m=re.exec(text))) out.push({kg:+m[1].replace(",","."),unit:m[2]?(/^l/i.test(m[2])?"lb":"kg"):null,reps:+m[3]}); return out; }
function freeWords(text){ const ex=findExStrict(text); let t=" "+text.toLowerCase()+" ";
  if(ex){ [EX[ex].n,EX[ex].n0].filter(Boolean).forEach(n=>t=t.split(n.toLowerCase()).join(" ")); }
  t=t.replace(/\d+(?:[.,]\d+)?/g," ").replace(/\b(kg|kili|chili|lbs?|libbre|rip\w*|reps?|rir|x|per|e|con|serie|set|poi|la|il|lo|le|a|di|al|su)\b/g," ").replace(/[×*@,.;:+\-–\/()]/g," ");
  return t.split(/\s+/).filter(w=>/[a-zà-ù]{3,}/.test(w)); }
function noteOf(text){ const w=freeWords(text); return w.length>=2?text.replace(/^[\s\d.,x×*kglbsrip]+/i,"").replace(/\s+/g," ").trim().slice(0,120):""; }
/* record personali: 🏆 nuovo massimale stimato (e1RM), 🏅 carico più alto mai usato o più ripetizioni con quel carico */
/* i drop set contano come in "Migliore": massimale dal primo scalino, peso e ripetizioni da ogni scalino */
function recAdd(R,x){ if(x.sec!=null||x.kg==null||!x.reps) return; const d=x.drop&&x.drop.length?primoScalino({...x,extra:false}):x; if(d) R.e=Math.max(R.e,e1(d)||0);
  (x.drop&&x.drop.length?x.drop:[x]).forEach(y=>{ if(!y.kg||!y.reps) return; R.all.push([y.kg,y.reps]); R.kg=Math.max(R.kg,y.kg); const k=Math.round(y.kg*10)/10; R.repsAt[k]=Math.max(R.repsAt[k]||0,y.reps); }); }
function prBest(id,exclude){
  const repsAt={},all=[], add=x=>{ if(x&&attS(x)===attS(exclude)) recAdd(R,x); }, R={e:0,kg:0,repsAt,all};
  st.history.forEach(h=>h.ex.forEach(z=>{ if(z.ex===id) z.sets.forEach(add); }));
  if(st.cur) curList().forEach((y,k)=>{ if(y[0]===id) setsOf(k).forEach(x=>{ if(x!==exclude) add(x); }); });
  /* il massimale da battere è lo stesso mostrato come "Migliore" (almeno 5 rep, stessa macchina), più le serie già fatte oggi */
  let B=bestPerf(id,attS(exclude));
  if(st.cur) curList().forEach((y,k)=>{ if(y[0]===id) setsOf(k).forEach(x=>{ if(x===exclude||!countsInStats(x)||attS(x)!==attS(exclude)||!x.kg||!x.reps) return; B=aggiungi(x,B); }); });
  return {...R,B,any:R.e>0};
}
function prCheck(id,set,i){
  if(set.drop||set.sec!=null||set.kg==null||!set.reps) return "";
  const b=prBest(id,set); if(!b.any) return "";            // prima volta: niente record da battere
  const v=e1(set)||0, k=Math.round(set.kg*10)/10, out=[];
  if(b.B&&batte(set,b.B)) out.push(`🏆 <b>Nuovo record!</b> Massimale stimato ${kgTxt(Math.round(v*10)/10)} kg (prima ${kgTxt(Math.round(b.B.v*10)/10)} kg).`);
  if(set.kg>b.kg+0.05) out.push(`🏅 <b>Carico più alto di sempre</b> su questo esercizio: ${setW(set)}.`);
  else if(b.repsAt[k]!=null && set.reps>b.repsAt[k] && !b.all.some(([w,r])=>w>=set.kg-0.05 && r>=set.reps)) out.push(`🏅 <b>Più ripetizioni di sempre</b> con ${setW(set)}: ${set.reps} (prima ${b.repsAt[k]}).`);
  if(!out.length) return "";
  set.pr=out.map(x=>x.startsWith("🏆")?"e1rm":x.includes("Carico")?"kg":"reps"); save();
  try{ navigator.vibrate&&navigator.vibrate([80,60,160]); }catch(e){}
  return `<div class="prbox">${out.join("<br>")}</div>`;
}
function logDrop(pairs,text){
  const lbTxt=/\b(lbs?|libbr\w*|pounds?)\b/i.test(text), kgTxt0=/\bkg\b/i.test(text);
  const lp=lastPerf(item()[0]), lu=lp&&lp.sets.length&&lp.sets[lp.sets.length-1].u==="lb"?"lb":null;
  const sg=st.sugg[item()[0]], v0=pairs[0].kg;
  const guess=sg&&sg.kg ? (Math.abs(v0*0.4536-sg.kg)<Math.abs(v0-sg.kg)?"lb":"kg") : null;   // unità più vicina al carico consigliato
  const u=pairs.find(x=>x.unit)?.unit || (lbTxt?"lb":kgTxt0?"kg":(guess||lu||prefUnit()));
  const rm=text.match(/\brir\s*(\d(?:[.,]5)?)|(\d(?:[.,]5)?)\s*rir\b|@\s*(\d)/i); const rir=rm?+(rm[1]||rm[2]||rm[3]).replace(",","."):(FAIL_RE.test(text)?0:0);
  { const ei=extraIdx(); if(ei!=null && ei!==st.cur.exIdx && !logDrop.__in){ logDrop.__in=true; try{ withEx(ei,()=>logDrop(pairs,text)); }finally{ logDrop.__in=false; } st.cur.nextExtra=false; save(); drawExbar(); drawTop(); drawChips(); return; } }
  const drop=pairs.map(x=>({kg:toKg(x.kg,u),...(u==="lb"?{v:x.kg}:{}),reps:x.reps}));
  const tot=drop.reduce((a,d)=>a+d.reps,0);
  const i=st.cur.exIdx, sets=setsOf(i), n=item()[1], ws=workSets(i), extra=ws.length>=n;
  const isDrop=pairs.every((x,i)=>!i||x.kg<pairs[i-1].kg), tipo=isDrop?"drop set":"serie continua", top=drop.reduce((a,d)=>d.kg>a.kg?d:a,drop[0]);
  const set={kg:drop[0].kg,...(u==="lb"?{u:"lb",v:pairs[0].kg}:{}),reps:tot,rir,drop,tipo,t:Date.now(),...(barMode(i)?{m:"Bilanciere"}:{}),...attCampi(curList()[i][0],attOf(i)),...(extra?{extra:true}:{})};
  { const a=adjOf(i); if(adjOn(a)) adjustSet(set,a.r,a.cw,a.gf); }
  sets.push(set); const dq=dubbio(i,set); save();
  const pd=prevDrop(item()[0]), cmp=pd?(()=>{ const a=setVol(set), b=setVol(pd.s), dv=Math.round((a-b)*10)/10; return `<br><span class="muted">Ultimo drop set (${dateTxt(pd.date)}): ${esc(dropTxt(pd.s))} → lavoro ${dv>=0?"+":""}${kgTxt(dv)} kg.</span>`; })():"";
  bot(`${extra?(isDrop?"Drop set":"Serie continua")+" extra":"Serie "+(ws.length+1)+"/"+n+" · "+tipo} su <b>${esc(EX[item()[0]].n)}</b>: <b>${esc(dropTxt(set))}</b>, RIR ${rirTxt(rir)}${rm?"":" (fino a cedimento)"}.${dq}${rmLine(set,item()[0])}${cmp}`);
  const id=item()[0], it=item(), rest=it[4];
  if(!extra && ws.length+1>=n){ const nt=nextTime(it,setsOf(i),(perfsOf(id)[0]||{}).sets);
    if(nt){ (st.cur.prevSugg ||= {})[id]=st.sugg[id]??null; st.sugg[id]={kg:nt.kg,...(nt.u==="lb"?{u:"lb",v:nt.v}:{}),txt:nt.txt,date:Date.now()}; bot(`✓ <b>${esc(EX[id].n)}</b> · prossima volta ${md(nt.txt).replace(/^<p>|<\/p>$/g,"")}${whyBtn(id)}`); }
    if((st.cur.lineQ||[]).length) st.cur.deferAfter={i,rest}; else afterExercise(i,rest); }
  else startTimer(rest);
  drawExbar(); drawTop(); drawChips();
}
/* refusi della tastiera: "5lg", "5kh", "5 jg" = kg; "25 ln", "25lv" = lb */
const fixUnits=t=>t.replace(/(\d)\s*(lg|kh|jg|gk|hg|kgs|kq|kf|kv|og|ig|mg)(?=\s|[x×*,.;]|$)/gi,"$1kg").replace(/(\d)\s*(ln|lv|ib|lbd|lba|kb)(?=\s|[x×*,.;]|$)/gi,"$1lb");
/* attrezzo scritto nella serie ("20 kg per lato su bilanciere"): passo alla variante giusta, così manubri e bilanciere non si mescolano */
const EQ_PAIR={db_flat:"bb_bench",db_skull:"skull"};
function eqText(text){
  const id=item()[0]; if(isTimeIt(item())||isQuestion(text.toLowerCase())) return text;
  const BB=/\(?\s*\b(?:(?:su|sul|col|con|al|il|con il)\s+)?(?:bilanciere|barbell)\b\s*\)?/ig, DB=/\(?\s*\b(?:(?:su|sui|coi|con|con i|per|a|al)\s+)?(?:manubri|manubrio|dumbbells?)\b\s*\)?/ig;
  const SIDE=/(\d\s*(?:kg|kili|chili|lbs?|libbre)?)\s*\(?\s*(?:(?:per|a|ogni|each|per ogni)\s+)?(?:lato|side)\b\s*\)?/ig;
  const bb=BB.test(text), db=DB.test(text), side=SIDE.test(text); if(!bb&&!db&&!side) return text;
  [BB,DB,SIDE].forEach(r=>r.lastIndex=0);
  const clean=text.replace(SIDE,"$1 ").replace(BB," ").replace(DB," ").replace(/[ \t]+/g," ").trim(), p=parseSet(clean);
  if(p.kg==null&&p.reps==null||findExStrict(text)) return text;
  if(BAR_OK.has(id)){ if(bb||db||side) setBar(st.cur.exIdx,!db&&(bb||side)); return clean; }
  const eq=EX[id].eq, inv=Object.keys(EQ_PAIR).find(k=>EQ_PAIR[k]===id), to=eq==="db"&&!db&&(bb||side)?EQ_PAIR[id]:eq==="bb"&&db&&!bb?inv:null;
  if(!to&&(bb&&eq!=="bb"||db&&eq!=="db")) return text;   // nessuna variante nota: decide l'AI
  if(to&&EX[to]){ const k=curList().findIndex((x,i)=>x[0]===to&&i!==st.cur.exIdx); st.cur.pending=null;
    if(k>=0) goEx(k); else if(setsOf(st.cur.exIdx).length) addExToSession(to); else swapTo(to); }
  return clean; }
/* sposta l'ultima serie registrata (la più recente di tutta la seduta) sull'esercizio precedente o successivo;
   "come seconda serie" / "serie 2" sceglie la posizione; le serie oltre quelle previste diventano extra */
function fixExtras(){ if(!st.cur) return; const b=JSON.stringify(st.cur.log); curList().forEach((x,i)=>{ if(!isTimeIt(x)) renumExtra(i); }); if(JSON.stringify(st.cur.log)!==b) save(); }
function renumExtra(i){ const it=curList()[i]; if(!it) return; const n=it[1]; let k=0; setsOf(i).forEach(x=>{ if(isProva(x)) return; if(k<n){ delete x.extra; } else x.extra=true; k++; }); }
function moveLastSet(t){
  let src=-1, si=-1, tt=-1; curList().forEach((_,i)=>setsOf(i).forEach((x,j)=>{ const ts=x.t||0; if(ts>=tt){ tt=ts; src=i; si=j; } }));
  if(src<0) return bot("Non trovo nessuna serie da spostare.");
  const dst=/(successiv|dopo)/.test(t)?src+1:src-1; if(!curList()[dst]) return bot("Non c'è un esercizio "+(dst<src?"precedente":"successivo")+" a cui spostarla.");
  const ord={prima:1,primo:1,seconda:2,secondo:2,terza:3,terzo:3,quarta:4,quarto:4,quinta:5,quinto:5};
  const m=t.match(/(?:come|in|posizione|serie)\s*(?:la\s*)?(\d+|prima|primo|seconda|secondo|terza|terzo|quarta|quarto|quinta|quinto)\b/)||t.match(/\b(\d+)\s*[aª°]?\s*serie/);
  const pos=m?(+m[1]||ord[m[1]]):null;
  const set=setsOf(src).splice(si,1)[0], to=setsOf(dst); to.splice(pos?Math.min(Math.max(pos-1,0),to.length):to.length,0,set);
  renumExtra(src); renumExtra(dst); st.cur.nextExtra=false; st.cur.pending=null; save(); drawExbar(); drawTop(); drawChips();
  const nm=i=>EX[curList()[i][0]].n;
  bot(`↪ Spostata da <b>${esc(nm(src))}</b> a <b>${esc(nm(dst))}</b>${pos?` come serie ${pos}`:""}.<br>${esc(nm(dst))} ora: ${to.map((x,k)=>`${k+1}) ${esc(setTxt(x))}${x.extra?" · extra":""}`).join("<br>")}`);
  syncNow(true); }
/* ---------------- correzioni a voce o scritte: cambiano la serie già registrata, non ne creano una nuova ---------------- */
let fixSyncT=null; const fixSync=()=>{ clearTimeout(fixSyncT); fixSyncT=setTimeout(()=>{ try{ syncNow(true); }catch(e){} },2500); };
/* inglese → italiano, solo per capire le correzioni */
const enIt=t=>String(t).toLowerCase().replace(/[’`]/g,"'").replace(/\bdrop[\s-]?sets?\b/g,"dropset").replace(/\b(?:instead of|rather than)\b/g,"invece di").replace(/\b(?:it's|its|it is|it was|that was|they were|was|were|should be|should have been)\b/g,"erano").replace(/\b(?:wasn't|weren't|was not|were not|isn't|not)\b/g,"non")
  .replace(/\b(?:i was wrong|i made a mistake|my mistake|mistake|wrong|incorrect|fix|change|edit|update|correct(?:ion)?|actually|i meant|i mean|sorry|oops)\b/g," correggi ").replace(/\b(?:missing|missed|forgot(?:ten)?|left out|you skipped|didn't (?:log|add|record|count|save))\b/g,"manca").replace(/\b(?:add|also|plus)\b/g,"aggiungi")
  .replace(/\bprevious set\b|\blast (?:set|one)\b|\blast\b/g,"ultima serie").replace(/\bfirst (?:set|one)\b|\bset one\b/g,"prima serie").replace(/\bsecond (?:set|one)\b|\bset two\b/g,"seconda serie").replace(/\bthird (?:set|one)\b/g,"terza serie").replace(/\bset (\d)\b/g,"serie $1").replace(/\b(?:the|it|to|at|of|in|my|for|you|i|did|is|by|from)\b/g," ")
  /* sinonimi */
  .replace(/\b(?:aggiust\w*|sistem(?:a|are|ala|alo)|rimedia\w*|riscriv\w*|rivedi|sostituisci|cambia(?=[^a-z].*\d)|ritocca\w*|aggiorna\w*|errat[oaie]|sbaglio|svista|refuso|replace|amend|adjust|revise|typo)\b/g," correggi ")
  .replace(/\b(?:tralasciat\w*|omess\w*|(?:hai|avevi) saltat\w*|scordat\w*|dimenticat\w*|(?:hai|ti sei) pers[oaie]|skipped|omitted|lacks?|lacking)\b/g,"manca").replace(/\b(?:inserisci\w*|includi\w*|metti(?:ci)? anche|completa(?:re)? con|append|include|insert)\b/g,"aggiungi")
  .replace(/\b(?:piuttosto che|e mica|mica|anzich[eé]|al posto di)\b/g,"invece di").replace(/\b(?:colpi|volte|times|ripetute|ripetizion[ei]|alzate)\b/g,"rip").replace(/\b(?:chilogramm[oi]|chiletti|kilos?|kilograms?)\b/g,"kg").replace(/\b(?:pounds?|libbr[ae])\b/g,"lb")
  .replace(/\b(?:risultavano|dovevano essere|doveva essere|sarebbero|sarebbe|valeva|pesav\w+|facevano)\b/g,"erano").replace(/\b(?:quella finale|la pi[uù] recente|most recent)\b/g,"ultima serie").replace(/\b(?:iniziale|quella iniziale)\b/g,"prima serie")
  /* italiano detto in altri modi */
  .replace(/\b(?:la\s+)?serie\s+(?:di prima|precedente|appena fatta|scorsa)\b|\bquella di prima\b/g,"ultima serie").replace(/\b(?:ho scritto male|ho detto male|hai capito male|hai scritto male|ho messo male|non [eè] giust[oa]|giust[oaie] (?:sono|[eè]|era|erano)|quell[oaie] giust[oaie]|corrett[oaie] (?:sono|[eè])|[eè] sbagliat[oa]|mi sa che|mi correggo|cambia(?:la|lo)? in|metti(?:la|lo)? a)\b/g," correggi ")
  .replace(/\b(?:non hai (?:messo|scritto|registrato|contato|segnato|aggiunto|salvato)|non c'[eè](?:rano)?|ti sei (?:dimenticato|scordato|perso)|hai scordato|c'erano (?:anche|pure)|c'era (?:anche|pure)|finiva con|finisce con|l'ultimo scalino era)\b/g,"manca").replace(/\s+/g," ").trim();
const FIX_START=/^(?:no+[\s,.:]+|scusa[\s,.:]+|ops[\s,.:]+|aspetta[\s,.:]+)*(?:correg\w*|corrett\w*|correzion\w*|rettific\w*|modific\w*|(?:ho|mi sono|avevo)\s+sbagliat\w*|sbagliat\w*|errore|in realt[aà]|anzi|intendevo|volevo dire)(?=[\s,.:]|$)/i;
function isFix(t0){ const t=enIt(t0); if(/\bcome\b|\bperch|\bdovrei\b|\bquanto\b/.test(t)) return false; const any=curList().some((_,i)=>setsOf(i).length)||st.cur.pending;
  if(any&&/\d/.test(t)&&!/\?\s*$/.test(t)&&(/\b(?:correg\w*|corrett\w*|sbagliat\w*|sbagliavo|rettific\w*|intendevo)\b/.test(t)||/\d[^\d]{0,14}\b(?:non|invece di|invece che)\s+(?:er[ao]n?o?\s+)?\d/.test(t)||/\b(?:non|invece di|invece che)\s+(?:er[ao]n?o?\s+)?\d+[^\d]{0,14}\d/.test(t)&&!/\d.*\d.*\d/.test(t)||/\b(?:era|erano)\b[^\d]{0,24}\d/.test(t)||/\d\s*(?:kg|lbs?|rip\w*|reps?)?\s+(?:era|erano)\b/.test(t))) return true;
  if(isQuestion(t)&&!FIX_START.test(t)) return false; if(/\?\s*$/.test(t)) return false;
  return FIX_START.test(t)||/^(?:no[\s,]+)?(?:la |l')?(?:prima|seconda|terza|quarta|ultima|penultima|serie\s*\d+)?\s*(?:serie\s*)?(?:er[ao]n?o?|erano)\s+\S/i.test(t)||(/\d/.test(t)&&/\bnon\s+(?:er[ao]n?o?\s+)?\d/i.test(t)&&/\b(?:era|erano|ma|bens[iì])\b/i.test(t)); }
function fixSugg(k){ riesamina(k); const it=curList()[k], id=it&&it[0]; if(id&&st.cur.prevSugg&&id in st.cur.prevSugg){ const nt=nextTime(it,setsOf(k),(perfsOf(id)[0]||{}).sets); if(nt) st.sugg[id]={kg:nt.kg,...(nt.u==="lb"?{u:"lb",v:nt.v}:{}),txt:nt.txt,date:Date.now()}; } }
function fixSet(raw){
  const F=x=>+String(x).replace(",","."), ORD={prim:1,second:2,terz:3,quart:4,quint:5};
  let t=norm(enIt(raw)).toLowerCase().replace(FIX_START," ").replace(/\b(?:correg\w*|corrett\w*|sbagliat\w*|intendevo|rettific\w*)\b/g," ").replace(/[,;:]/g," "), n=null, m, last=null, li=-1;
  const noun=()=>bot(`Cosa correggo? Per esempio: <i>«correggi, erano 12 kg non 10»</i>, <i>«la prima serie era 8 rep»</i>, <i>«era curl manubri»</i>.`);
  if((m=t.match(/\bserie\s*(\d)\b(?!\s*(?:kg|lb|rip|rep|rir|[x×]))/))||(m=t.match(/\b(\d)\s*[aª°]\s*serie/))){ n=+m[1]; t=t.replace(m[0]," "); }
  else if((m=t.match(/\b(prim|second|terz|quart|quint)[ao]\b(?:\s*serie)?/))){ n=ORD[m[1]]; t=t.replace(m[0]," "); }
  const pen=/\bpenultima\b/.test(t); t=t.replace(/\b(pen)?ultima\b/g," ");
  /* valore sbagliato: "non 10", "invece di 10", "al posto di 10" */
  const wrong=[]; t=t.replace(/\b(?:e\s+)?(?:non|invece di|invece che|al posto di|anzich[eé])\s+(?:er[ao]n?o?\s+|di\s+)?(\d+(?:[.,]\d+)?)\s*(kg|chili|kili|lbs?|libbre|rip\w*|reps?|rir)?(?:\s*[x×*]\s*\d+)?/g,(q,a,u)=>{ wrong.push([F(a),u||""]); return " "; });
  /* una serie ancora a metà (manca rip o RIR): correggo quella */
  if(st.cur.pending&&!["dropOr2","conferma","ai"].includes(st.cur.pending.need)&&n==null){ const pd=st.cur.pending, q=parseSet(t); if(q.found){ const bare=(t.match(/\d+(?:[.,]\d+)?/g)||[]).length===1&&!/kg|chil|kil|lb|libb|rip|rep|rir/.test(t), W=wrong[0]&&wrong[0][0]; const v={...pd};
      if(bare){ const z=F(t.match(/\d+(?:[.,]\d+)?/)[0]); if(W!=null&&W===pd.reps) v.reps=z; else v.kg=z; } else { if(q.kg!=null){ v.kg=q.kg; if(q.unit) v.unit=q.unit; } if(q.reps!=null) v.reps=q.reps; if(q.rir!=null) v.rir=q.rir; }
      return logSet(v); } }
  curList().forEach((_,i)=>setsOf(i).forEach(x=>{ if(x.sec==null&&(!last||(x.t||0)>=(last.t||0))){ last=x; li=i; } })); if(!last) return bot("Oggi non c'è ancora nessuna serie da correggere.");
  /* esercizio nominato */
  const noNum=t.replace(/\d+(?:[.,]\d+)?/g," ").replace(/\b(kg|kili|chili|lbs?|libbre|rip\w*|reps?|rir|drop|set|serie|era|erano|ero|stato|stata|sono|fatto|fatta|messo|scritto|detto|esercizio|quell\w*|quest\w*|ma|bensi|per|x|e|la|il|lo|le|l|a|di|da|del|dell\w*|su|sul|con|non|un|una|in|volta|peso|carico|ripetizion\w*|totale|cedimento|ultimo|ultima|tutto|solo)\b/g," ").replace(/[^a-zà-ù\s-]/g," ").trim();
  let ex=null; if(/[a-z]{4,}/.test(noNum)){ const cl=curList().map(x=>x[0]), all=Object.keys(EX).filter(i=>EX[i].kind!=="time"&&!EX_ALIAS[i]); const full=findExStrict(noNum); ex=full||exSameId(noNum)||exSearch(noNum,[...new Set(cl)].filter(i=>EX[i].kind!=="time"))[0]||exSearch(noNum,all)[0]||null; if(ex&&EX[ex].kind==="time") ex=null;
    if(!ex&&!/\d/.test(t)) return noun(); }
  let k=li, dst=null; if(ex&&curList()[li][0]!==ex){ const c=curList().map((x,i)=>i).filter(i=>curList()[i][0]===ex), w=c.filter(i=>setsOf(i).length); if(/\d/.test(t)&&w.length) k=w[w.length-1]; else dst=ex; }
  const L=setsOf(k); let j=n!=null?n-1:k===li?L.indexOf(last):L.length-1; if(pen) j=L.length-2; const x=L[j]; if(!x) return bot(`Su <b>${esc(EX[curList()[k][0]].n)}</b> non c'è la serie ${n||""}. Ci sono: ${L.map((y,i)=>`${i+1}) ${esc(setTxt(y))}`).join(", ")||"nessuna"}.`);
  if(!wrong.length&&!setPairs(t).length){ const ty=u=>/^(kg|chi|kil|lb|lib)/.test(u)?"kg":/^re?i?p/.test(u)?"reps":u==="rir"?"rir":"", V=[...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|chili|kili|lbs?|libbre|rip\w*|reps?|rir)?/g)].map(z=>({n:F(z[1]),u:z[2]||"",z:z[0]}));
    if(V.length===2){ const a=ty(V[0].u), b=ty(V[1].u), T=a||b; if(!a||!b||a===b){ const cv=T==="reps"?[x.reps]:T==="rir"?[x.rir]:T==="kg"?(x.drop?x.drop.map(d=>x.u==="lb"?d.v:d.kg):[x.pv!=null?x.pv:valOf(x)]):[x.pv!=null?x.pv:valOf(x),x.reps];
        const o=cv.includes(V[0].n)?0:cv.includes(V[1].n)?1:-1; if(o>=0&&V[0].n!==V[1].n){ const w=V[o], k2=V[1-o]; wrong.push([w.n,w.u||k2.u]); t=t.replace(w.z," ").replace(k2.z,` ${k2.n} ${k2.u||w.u} `); } else if(a&&a===b) return bot(`Ultima serie: <b>${esc(setTxt0(x))}</b>. Quale valore è giusto? Scrivi per esempio <i>«correggi ${kgTxt(V[1].n)} ${T==="kg"?"kg":T==="reps"?"rep":"RIR"}»</i>.`); } } }
  const before=setTxt0(x), nm0=EX[curList()[k][0]].n, snap={k,j,x:JSON.stringify(x)}, pairs=setPairs(t), W=wrong[0]&&wrong[0][0], nums=(t.match(/\d+(?:[.,]\d+)?/g)||[]).map(F); let ch=false;
  const setKg=(v,u)=>{ const rp=x.rp>1?x.rp:0, cw=x.cw||0, had=rp||cw||(x.gf&&x.gf!==1); delete x.rp; delete x.pv; delete x.cw; delete x.raw; x.kg=toKg(v,u); if(u==="lb"){ x.u="lb"; x.v=v; } else { delete x.u; delete x.v; } if(had) adjustSet(x,rp||1,cw); };
  const reDrop=(D,u)=>{ x.drop=D; x.kg=D[0].kg; if(u==="lb"){ x.u="lb"; x.v=D[0].v; } else { delete x.u; delete x.v; } x.reps=D.reduce((a,d)=>a+d.reps,0); x.tipo=D.every((d,i)=>!i||d.kg<D[i-1].kg)?"drop set":"serie continua"; };
  const rm=t.match(/\brir\s*(\d(?:[.,]5)?)|(\d(?:[.,]5)?)\s*rir\b/), setRir=v=>{ x.rir=v; if(v%1) x.rt=`${Math.floor(v)}–${Math.ceil(v)}`; else delete x.rt; };
  if(pairs.length>=2){ const u=(pairs.find(z=>z.unit)||{}).unit||unitOf(x); const ag=[x.rp||1,x.cw||0,x.gf||1]; ["rp","pv","cw","raw"].forEach(z=>delete x[z]); reDrop(pairs.map(z=>({kg:toKg(z.kg,u),...(u==="lb"?{v:z.kg}:{}),reps:z.reps})),u); adjustSet(x,...ag); if(rm) setRir(F(rm[1]||rm[2])); ch=true; }
  else if(x.drop&&nums.length){ const D=x.drop.map(d=>({...d})), u=unitOf(x), val=d=>u==="lb"?d.v:d.kg, near=v=>D.find(d=>Math.abs(val(d)-v)<0.01), q=parseSet(t), kgS=(d,v)=>{ d.kg=toKg(v,u); if(u==="lb") d.v=v; };
    if(pairs.length===1){ const d=W!=null&&near(W)||near(pairs[0].kg); if(d){ kgS(d,pairs[0].kg); d.reps=pairs[0].reps; ch=true; } }
    else if(W!=null&&nums.length===1&&!rm){ const a=near(W), b=D.filter(d=>d.reps===W); if(a&&!/rip|rep/.test(t)&&!/rip|rep/.test(wrong[0][1])){ kgS(a,nums[0]); ch=true; } else if(b.length===1){ b[0].reps=nums[0]; ch=true; } }
    else if(rm&&nums.length===1){ setRir(F(rm[1]||rm[2])); ch=true; }
    else if(q.kg!=null&&q.reps!=null&&near(q.kg)){ near(q.kg).reps=q.reps; ch=true; }
    if(ch&&!(rm&&nums.length===1)) reDrop(D,u);
    if(!ch) return bot(`È un drop set: <b>${esc(before)}</b>. Dimmelo tutto intero, per esempio <i>«correggi 12x6 10x3 7x6 5x10»</i>.`); }
  else if(nums.length){ const q=parseSet(t), cur=x.pv!=null?x.pv:valOf(x), bare=nums.length===1&&!/kg|chil|kil|\blbs?\b|libb|rip|rep|rir|volte/.test(t);
    if(bare){ const v=nums[0], wu=W!=null?wrong[0][1]:""; const f=/^(kg|chi|kil|lb|lib)/.test(wu)?"kg":/^re?i?p/.test(wu)?"reps":wu==="rir"?"rir":W!=null?[["kg",cur],["reps",x.reps],["rir",x.rir]].filter(z=>z[1]===W).map(z=>z[0]):[]; const g=Array.isArray(f)?(f.length===1?f[0]:null):f;
      if(!g) return bot(`Ultima serie: <b>${esc(before)}</b>. ${kgTxt(v)} cosa? Scrivi per esempio <i>«correggi ${kgTxt(v)} kg»</i>, <i>«correggi ${kgTxt(v)} rep»</i> o <i>«correggi RIR ${kgTxt(v)}»</i>.`);
      if(g==="kg") setKg(v,unitOf(x)); else if(g==="reps") x.reps=v; else setRir(v); ch=true; }
    else { if(q.kg!=null&&(q.unit||pairs.length||nums.length>1)){ setKg(q.kg,q.unit||unitOf(x)); ch=true; } if(q.reps!=null){ x.reps=q.reps; ch=true; } if(q.rir!=null){ setRir(q.rir); ch=true; } } }
  if(!ch&&!dst) return noun();
  delete x.pr; const nn=[k];
  if(dst){ let d=curList().findIndex(y=>y[0]===dst); if(d<0){ const sl=slotOf(dst); (st.cur.added ||= []).push([dst,...sl.slice(1)]); d=curList().length-1; }
    L.splice(j,1); const T=setsOf(d); T.push(x); T.sort((a,b)=>(a.t||0)-(b.t||0)); renumExtra(k); renumExtra(d); nn.push(d); snap.d=d; }
  const kk=dst?snap.d:k; try{ prCheck(curList()[kk][0],x,kk); }catch(e){} nn.forEach(fixSugg);
  st.cur.lastFix=snap; st.cur.lineQ=[]; save(); drawExbar(); drawTop(); drawChips(); fixSync();
  bot(`✏️ <b>Corretta</b> · ${esc(EX[curList()[kk][0]].n)}<br><span class="muted">prima: ${esc(dst?nm0+" · ":"")}${esc(before)}</span><br><b>ora: ${esc(setTxt(x))}</b>${rmLine(x,curList()[kk][0])}<span class="muted xs">Se non va bene scrivi «annulla correzione».</span>`); }
/* "mancano 6 rep da 5 kg (nel drop set)", "aggiungi 5kg x 6 al drop" → scalino aggiunto all'ultima serie */
function addPart(raw){ const t=norm(enIt(raw)).toLowerCase(); if(isQuestion(t)&&!/^manca/.test(t)) return false; const mk=/\b(manca\w*|hai (?:saltato|dimenticato|perso)|ho dimenticato|dimenticat\w*)\b/.test(t), ad=/\b(aggiung\w*|anche|pi[uù])\b/.test(t)&&/\b(drop\w*|scalin\w*|serie continua)\b/.test(t); if(!mk&&!ad) return false;
  let P=setPairs(t); if(!P.length){ const q=parseSet(t); if(q.kg==null||q.reps==null) return false; P=[{kg:q.kg,unit:q.unit,reps:q.reps}]; }
  let x=null,k=-1; curList().forEach((_,i)=>setsOf(i).forEach(y=>{ if(y.sec==null&&(!x||(y.t||0)>=(x.t||0))){ x=y; k=i; } })); if(!x) return false; if(!x.drop&&!/drop|scal|continu/.test(t)) return false;
  const u=unitOf(x), before=setTxt0(x), L=setsOf(k), D=x.drop?x.drop.map(d=>({...d})):[{kg:x.kg,...(u==="lb"?{v:x.v}:{}),reps:x.reps}]; st.cur.lastFix={k,j:L.indexOf(x),x:JSON.stringify(x)};
  P.forEach(z=>{ const zu=z.unit||u; D.push({kg:toKg(z.kg,zu),...(u==="lb"?{v:zu==="lb"?z.kg:Math.round(z.kg/LB*10)/10}:{}),reps:z.reps}); });
  x.drop=D; x.reps=D.reduce((a,d)=>a+d.reps,0); x.tipo=D.every((d,i)=>!i||d.kg<D[i-1].kg)?"drop set":"serie continua"; delete x.pr; fixSugg(k); st.cur.pending=null; save(); drawExbar(); drawTop(); drawChips(); fixSync();
  bot(`✏️ <b>Corretta</b> · ${esc(EX[curList()[k][0]].n)}<br><span class="muted">prima: ${esc(before)}</span><br><b>ora: ${esc(setTxt(x))}</b>${rmLine(x,curList()[k][0])}<span class="muted xs">Se non va bene scrivi «annulla correzione».</span>`); return true; }
function unFix(){ const f=st.cur.lastFix; if(!f) return bot("Non c'è nessuna correzione da annullare."); const o=JSON.parse(f.x);
  if(f.d!=null){ const T=setsOf(f.d), i=T.findIndex(y=>y.t===o.t); if(i>=0) T.splice(i,1); setsOf(f.k).splice(f.j,0,o); renumExtra(f.d); renumExtra(f.k); fixSugg(f.d); } else setsOf(f.k)[f.j]=o;
  fixSugg(f.k); delete st.cur.lastFix; save(); drawExbar(); drawTop(); drawChips(); fixSync(); bot(`↶ Tornata com'era: <b>${esc(setTxt(o))}</b>.`); }
function runLineQ(){ if(!st.cur) return; let n=0;
  while((st.cur.lineQ||[]).length && !st.cur.pending){ const l=st.cur.lineQ.shift(); n++; if(typeof l==="string") continue;
    if(l.drop) logDrop(l.drop,`rir ${l.rir??0}`); else logSet(l); }
  save(); if((st.cur.lineQ||[]).length&&st.cur.pending) sys(`Dopo questa risposta registro ${st.cur.lineQ.length===1?"l'altra serie":`le altre ${st.cur.lineQ.length} serie`}.`);
  else if(st.cur.deferAfter){ const d=st.cur.deferAfter; st.cur.deferAfter=null; save(); afterExercise(d.i,d.rest); } }
/* esegue fn come se l'esercizio corrente fosse quello in posizione i (serve per le serie extra sull'esercizio precedente) */
function withEx(i,fn){ if(i==null||i===st.cur.exIdx) return fn(); const keep=st.cur.exIdx; st.cur.exIdx=i; try{ return fn(); } finally{ st.cur.exIdx=keep; } }
const extraIdx = () => st.cur && st.cur.nextExtra && typeof st.cur.nextExtra==="object" ? st.cur.nextExtra.i : null;
function logSet(p){
  { const ei=extraIdx(); if(ei!=null && ei!==st.cur.exIdx && !p.__in){ withEx(ei,()=>logSet({...p,__in:true})); save(); drawExbar(); drawTop(); drawChips();
      if(!st.cur.nextExtra && !st.cur.pending) bot(`Cosa fai adesso?${choiceHtml(ei)}`);   // altra extra o prossimo esercizio
      return; } }
  const it=item(), [id,n,lo,hi,rest]=it, i=st.cur.exIdx, sets=setsOf(i), ws=workSets(i);
  let val=p.kg, u=p.unit||null;
  if(val==null){
    const prev=sets.filter(x=>x.kg!=null).pop();
    if(prev){ val=prev.pv!=null?prev.pv:valOf(prev); u=u||unitOf(prev); }
    else { const g=suggested(id); if(g){ if(adjOf(i).gf!==1){ val=toKg(g.v,g.u)/adjOf(i).gf; val=latoK(i)?Math.round(val/2.5)*2.5:Math.round(val); u=u||"kg"; } else { val=barMode(i)?Math.max(0,Math.round((toKg(g.v,g.u)+st.cur.cw[i])/2.5)*2.5):g.v; u=barMode(i)?"kg":u||g.u; } } }
  }
  if(val==null){ st.cur.pending={need:"kg",reps:p.reps,rir:p.rir}; save(); bot(`Con che carico? (es. <i>24 kg</i> o <i>50 lb</i>)`); return drawChips(); }
  if(u==null) u=adjOf(i).gf!==1?"kg":prefUnit();   // palestra nuova: il pacco è in kg
  { const lp=lastPerf(id), ls=lp&&(lp.sets||[]).find(s=>s.rp>1&&s.kg), lr=ls&&ls.rp, a=adjOf(i), ref=ls&&ls.kg;
    if(lr && a.r===1 && !sets.length && ref && Math.abs(toKg(val,u)/lr-ref)/ref<0.25){ setAdj(i,lr,a.cw); sys(`⚙ Carrucola ${lr}:1 come l'ultima volta: ${wTxt(val,u)} sul pacco = ${kgTxt(Math.round(toKg(val,u)/lr*10)/10)} kg.`); } }
  // controllo kg/libbre: se il numero somiglia molto di più allo storico nell'altra unità, chiedo conferma
  if(!p.unitOk && p.kg!=null){
    const ref=refKg(id)&&refKg(id)/adjOf(i).gf, alt=u==="kg"?"lb":"kg";   // con la palestra nuova confronto col pacco di qui
    const rr=adjOf(i).r||1;
    if(ref){ const eSame=Math.abs(toKg(val,u)/rr-ref)/ref, eAlt=Math.abs(toKg(val,alt)/rr-ref)/ref;
      if(eAlt<0.2 && eSame>0.35){
        st.cur.pending={need:"unit",kg:val,unit:u,alt,reps:p.reps,rir:p.rir}; save();
        bot(`Hai scritto <b>${wTxt(val,u)}</b>, ma il tuo ultimo carico su questo esercizio è circa <b>${kgTxt(Math.round(fromKg(ref,u)*10)/10)} ${u}</b> (≈ ${kgTxt(Math.round(fromKg(ref,alt)))} ${alt}). Intendevi <b>${wTxt(val,alt)}</b>?`);
        return drawChips();
      }
    }
  }
  if(p.reps==null){ st.cur.pending={need:"reps",kg:val,unit:u,unitOk:true,rir:p.rir}; save(); bot(`Quante ripetizioni con ${wTxt(val,u)}?`); return drawChips(); }
  if(p.rir==null){ st.cur.pending={need:"rir",kg:val,unit:u,unitOk:true,reps:p.reps,t:Date.now()}; save(); bot(`${wTxt(val,u)} × ${p.reps}: quante <b>RIR</b> ti sentivi (ripetizioni rimaste in canna)?`); return drawChips(); }
  st.cur.pending=null;
  const extra = ws.length>=n; st.cur.nextExtra=false;
  const set={kg:toKg(val,u),...(u==="lb"?{u:"lb",v:val}:{}),reps:p.reps,rir:p.rir,...(p.rir%1?{rt:`${Math.floor(p.rir)}–${Math.ceil(p.rir)}`}:{}),t:Date.now(),...(extra?{extra:true}:{}),...(p.note?{note:p.note}:{}),...(EX[id]&&EX[id].dm?{m:EX[id].dm}:{}),...attCampi(id,attOf(i))};
  { const a=adjOf(i); if(adjOn(a)) adjustSet(set,a.r,a.cw,a.gf); }   // carrucola / attacco: il numero sul pacco diventa carico reale
  sets.push(set); st.cur.undone=[]; save(); if((st.cur.lineQ||[]).length) setTimeout(()=>{ if(st.cur&&!st.cur.pending) runLineQ(); },0);
  const c=coachSet(it,set), num=ws.length+1, conv=u==="lb"?` <span class="muted">(≈${kgTxt(Math.round(set.kg*10)/10)} kg)</span>`:"";
  let txt = extra ? `Extra: <b>${setW(set)} × ${set.reps}</b>, RIR ${rirTxt(set.rir)}.`
                  : `Serie ${num}/${n}: <b>${setW(set)} × ${set.reps}</b>, RIR ${rirTxt(set.rir)}.${set.note?` 📝 ${esc(set.note)}`:""}`;
  const lastOfEx = !extra && num>=n;
  if(!extra && !lastOfEx){
    txt+=` Serie ${num+1}: <b>${c.v==="up"?"sali a":c.v==="down"?"scendi a":"resta a"} ${advTxt(c)}</b>${c.v==="few"?` (il peso inferiore è troppo distante: ${set.reps} rep vicino al cedimento vanno bene)`:c.v==="more"?`: aggiungi ripetizioni, il gradino dopo è troppo grande`:""}.${whyBtn(id)}`;
    txt+=quickWeights(id, c.p, u);
  }
  const dq=dubbio(i,set); if(dq) save();
  const pr=p.noPr?null:prCheck(id,set,i); if(pr) txt=pr+txt;
  bot(txt+dq+rmLine(set,id)+exSummary(i,id)+(extra && !p.__in && workSets(i).length>=n ? `<div style="margin-top:6px">Cosa fai adesso?</div>${choiceHtml(i)}` : ""));
  if(lastOfEx){
    { const w=okSets(setsOf(i),varRif(id)).filter(x=>!x.daDrop), y=w[w.length-1], x=w[w.length-2]; if(x&&y&&Math.abs(x.kg-y.kg)<0.01&&x.t&&y.t){ const m=(y.t-x.t)/6e4, d=1-y.reps/x.reps, lo=it[2], sotto=y.reps<lo&&x.reps>=lo, breve=list0Rest(i)<=90, poco=m<(breve?1.9:list0Rest(i)/60+0.5);
      if(sotto||d>=0.25&&m<3){ const rec=`recupera ${breve?"2 minuti":"1 minuto in più"}`;
        bot(`⏱ Da ${x.reps} a ${y.reps} rep${sotto?`, sotto le ${lo} del range`:""}. La prossima volta ${!poco?"stesso peso; se cala di nuovo, scala di un gradino solo nell'ultima serie":sotto?`${rec} o, se non basta, scala di un gradino`:rec}.`); } } }
    const nt=nextTime(it,setsOf(i),(perfsOf(id)[0]||{}).sets);
    if(nt){ (st.cur.prevSugg ||= {})[id] = st.sugg[id] ?? null; st.sugg[id]={kg:nt.kg,...(nt.u==="lb"?{u:"lb",v:nt.v}:{}),txt:nt.txt,date:Date.now()}; bot(`✓ <b>${esc(EX[id].n)}</b> · prossima volta ${md(nt.txt).replace(/^<p>|<\/p>$/g,"")}${whyBtn(id)}`); }
    if((st.cur.lineQ||[]).length) st.cur.deferAfter={i,rest}; else afterExercise(i,rest);
  } else startTimer(rest);   // recupero anche dopo una serie extra
  drawExbar(); drawChips();
}
function toggleUnit(){
  const nu=prefUnit()==="lb"?"kg":"lb"; (st.cur.unitPref ||= {})[st.cur.exIdx]=nu; save();
  const r=refKg(item()[0]);
  bot(`Da ora su questo esercizio uso le <b>${nu==="lb"?"libbre":"chili"}</b>${r?` (l'ultimo carico equivale a circa <b>${kgTxt(Math.round(fromKg(r,nu)*2)/2)} ${nu}</b>)`:""}. Puoi sempre scrivere l'unità nel messaggio.${quickWeights(item()[0])}`);
  drawChips();
}
function afterExercise(i,rest){
  save(); syncNow(true);
  const list=curList();
  const nextIdx=list.findIndex((x,k)=>k>i && workSets(k).length<x[1]);
  if(nextIdx>=0){ startTimer(rest); goEx(nextIdx,true); }
  else { const pending=list.findIndex((x,k)=>workSets(k).length<x[1]);
    if(pending>=0){ bot(`Manca ancora <b>${esc(EX[list[pending][0]].n)}</b>.`); startTimer(rest); goEx(pending,true); }
    else { stopTimer(); bot(`🏁 <b>Hai completato tutta la sessione ${st.cur.session}!</b> Tocca <b>Fine sessione</b> per archiviarla.`); }
  }
}
/* esercizi a tempo (mobilità, stretching) */
function startHold(){
  const it=item(), e=exOf(it), sec=it[2];
  unlockAudio();
  startTimer(sec*(e.sides?2:1),{label:e.sides?"Lato 1":"Tenuta",sideAt:e.sides?sec:null,hold:true});
  drawChips();
}
/* riepilogo di tutto l'esercizio dopo ogni serie: serie allenanti ed eventuali extra */
function exSummary(i,id){
  const ss=setsOf(i).filter(x=>x.sec==null); if(!ss.length) return "";
  let n=0;
  return `<div class="is" style="margin-top:8px">Riepilogo — ${esc(EX[id].n)}</div><table class="mt it"><tr><th>Serie</th><th>Carico</th><th>Reps</th><th>RIR</th></tr>${ss.map(x=>`<tr class="done"><td>${x.extra?"extra":++n}</td><td>${esc(setWB(x))}</td><td>${repsTxt(x)}</td><td>${x.rt?esc(x.rt):rirTxt(x.rir)}</td></tr>`).join("")}</table>`;
}
function logTimed(inner){
  { const ei=extraIdx(); if(ei!=null && ei!==st.cur.exIdx && inner!==true){ withEx(ei,()=>logTimed(true)); save(); drawExbar(); drawTop(); drawChips(); bot(`Cosa fai adesso?${choiceHtml(ei)}`); return; } }
  const it=item(), e=exOf(it), [id,n,sec,,rest]=it, i=st.cur.exIdx, ws=workSets(i);
  stopTimer();
  const extra=ws.length>=n || !!st.cur.nextExtra, num=ws.length+1; st.cur.nextExtra=false;
  setsOf(i).push({sec,t:Date.now(),...(extra?{extra:true}:{})}); save();
  if(extra) bot("Giro extra registrato ✓");
  else if(num<n){ bot(`Giro ${num}/${n} fatto ✓ Pausa ${rest} s, poi giro ${num+1}.`); startTimer(rest,{label:"Pausa"}); }
  else { bot(`<b>${esc(e.n)}</b> completato ✓`); afterExercise(i,rest); }
  drawExbar(); drawChips();
}

function undoSet(confirmPrev){
  const i=st.cur.exIdx, sets=setsOf(i);
  if(!sets.length){
    // se l'esercizio corrente è vuoto, annulla l'ultima serie dell'esercizio precedente
    const prev=Object.keys(st.cur.log).map(Number).filter(k=>st.cur.log[k].length).sort((a,b)=>b-a)[0];
    if(prev==null) return bot("Nessuna serie da annullare su questo esercizio.");
    if(!confirmPrev){ const ls=st.cur.log[prev][st.cur.log[prev].length-1];
      st.cur.pending={need:"undoPrev",prev}; save();
      sessionLog(); bot(`Su <b>${esc(EX[item()[0]].n)}</b> non c'è nessuna serie da annullare. Vuoi togliere l'ultima serie di <b>${esc(EX[curList()[prev][0]].n)}</b> (${esc(setTxt(ls))})?`);
      return drawChips(); }
    st.cur.pending=null;
    const s=st.cur.log[prev].pop(); restoreSugg(curList()[prev][0]); (st.cur.undone ||= []).push({i:prev,s,from:i}); save();
    bot(`↶ <b>Tolta</b> da ${esc(EX[curList()[prev][0]].n)}: ${esc(setTxt(s))}${s.extra?" (extra)":""}. Resti su ${esc(EX[item()[0]].n)}.`);
    drawExbar(); drawTop(); drawChips(); return sessionLog({i:prev,s});
  }
  const s=sets.pop(); restoreSugg(item()[0]); (st.cur.undone ||= []).push({i,s,from:i}); st.cur.pending=null; st.cur.nextExtra=false; save(); stopTimer();
  bot(undoStatus(s)); sessionLog({i,s});
  drawExbar(); drawChips();
}
/* tutto quello che è registrato oggi, esercizio per esercizio */
function sessionLog(removed){
  const L=curList(); let t=`<div class="ih">Registrato oggi — ${esc(st.cur.session)}</div>${removed?`<div class="muted xs"><span style="color:#3ddc97">■ registrate</span> · <span style="color:#ff5b5b;text-decoration:line-through">■ cancellata</span></div>`:""}`, any=false;
  L.forEach((x,k)=>{ const ss=setsOf(k), rm=removed&&removed.i===k?removed.s:null; if(!ss.length&&!rm) return; any=true;
    t+=`<div class="is ${k===st.cur.exIdx?"warn":""}">${k+1}. ${esc(EX[x[0]].n)}</div><table class="mt it"><tr><th>Serie</th><th>Carico</th><th>Reps</th><th>RIR</th></tr>`;
    const G=removed?` style="color:#3ddc97"`:"", R=` style="color:#ff5b5b;text-decoration:line-through"`;
    let n=0; ss.forEach(z=>{ const lab=z.extra?"extra":String(++n); t+=`<tr class="done"${G}><td>${lab}</td><td>${esc(z.sec!=null?z.sec+" s":setWB(z))}</td><td>${repsTxt(z)}</td><td>${rirTxt(z.rir)}</td></tr>`; });
    if(rm) t+=`<tr${R}><td>✕</td><td>${esc(rm.sec!=null?rm.sec+" s":setWB(rm))}</td><td>${repsTxt(rm)}</td><td>${rirTxt(rm.rir)}</td></tr>`;
    t+=`</table>`; });
  bot(any?t:"Oggi non hai ancora registrato nessuna serie.");
}
function redoSet(){
  const u=(st.cur.undone||[]).pop(); if(!u) return bot("Non c'è nessuna serie da ripristinare.");
  setsOf(u.i).push(u.s); save();
  bot(`↷ <b>Ripristinata</b> su ${esc(EX[curList()[u.i][0]].n)}: ${esc(setTxt(u.s))}.`);
  if(u.from!==st.cur.exIdx) return goEx(u.from);
  drawExbar(); drawTop(); drawChips();
}
/* scelta dopo un esercizio completato / una serie extra: altra extra oppure prossimo esercizio */
function nextIdxAfter(i){ const l=curList(); if(i!==st.cur.exIdx) return st.cur.exIdx; let k=l.findIndex((x,j)=>j>i&&workSets(j).length<x[1]); if(k<0) k=l.findIndex((x,j)=>workSets(j).length<x[1]); return k; }
function choiceHtml(i){
  const l=curList(), k=nextIdxAfter(i);
  return `<div class="qact"><button type="button" class="qa" data-act="extra|${i}">＋ Un'altra serie extra</button>${k>=0?`<button type="button" class="qa acc" data-act="go|${k}">➡ ${esc(EX[l[k][0]].n)}</button>`:`<button type="button" class="qa acc" data-act="end|0">🏁 Fine sessione</button>`}</div>`;
}
$("#chat").addEventListener("click",ev=>{
  const b=ev.target.closest("[data-act]"); if(!b||!st.cur) return;
  const [a,v]=b.dataset.act.split("|"), k=+v; unlockAudio();
  b.closest(".qact").querySelectorAll("button").forEach(x=>x.disabled=true);
  if(a==="annai"){ if(!annullaAI()) sys("Dopo quella modifica hai registrato altro: usa ↶ Annulla per l'ultima serie, o scrivimi cosa correggere."); }
  else if(a==="riprova"){ const x=st.cur.riprova; if(x){ st.cur.riprova=null; interpreta(x,fotoRiprova); } }
  else if(a==="go"){ st.cur.nextExtra=false; save(); if(k===st.cur.exIdx){ introExercise(); drawChips(); } else goEx(k); }
  else if(a==="end") finishSession();
  else if(a==="extra"){ const it=curList()[k]; if(!it) return; salvaMeta(); st.cur.nextExtra={i:k}; st.cur.pending=null; save();
    bot(`<b>Un'altra serie extra su ${esc(EX[it[0]].n)}.</b> ${isTimeIt(it)?"Scrivi «fatto» quando hai finito.":"Tocca il carico usato, poi ripetizioni e RIR:"}${isTimeIt(it)?"":withEx(k,()=>quickWeights(it[0]))}`); drawChips(); }
});
/* dopo "Annulla": cosa è stato tolto, cosa resta registrato e cosa fare adesso */
function undoStatus(s){
  const it=item(), [id,n]=it, i=st.cur.exIdx, ws=workSets(i), tm=isTimeIt(it);
  let t=`↶ <b>Tolta</b> l'ultima ${tm?"registrazione":"serie"}: ${esc(setTxt(s))}${s.extra?" (extra)":""}.`;
  t+=`<div class="is">Stato attuale — ${esc(EX[id].n)}</div>`;
  t+= setsOf(i).length ? exSummary(i,id).replace(/^<div class="is"[^>]*>[^<]*<\/div>/,"") : `<div class="muted">Nessuna serie registrata per questo esercizio.</div>`;
  t+= ws.length<n ? `<div style="margin-top:6px"><b>Ora: ${tm?"giro":"serie"} ${ws.length+1} di ${n}.</b> ${tm?"Tocca ▶ Avvia o scrivi «fatto».":"Tocca il carico usato, poi ripetizioni e RIR:"}</div>${tm?"":quickWeights(id)}`
                  : `<div style="margin-top:6px"><b>Tutte le ${n} serie sono registrate.</b> Cosa fai adesso?</div>${choiceHtml(i)}`;
  return t;
}

function restoreSugg(id){
  const ps=st.cur.prevSugg;
  if(ps && id in ps){ if(ps[id]==null) delete st.sugg[id]; else st.sugg[id]=ps[id]; delete ps[id]; }
}
/* carrucola/attacco dell'ultima volta: riattivati quando si entra nell'esercizio, così il carico proposto è il numero sul pacco */
function autoAdj(k){ if(!st.cur||setsOf(k).length||((st.cur.rat||{})[k])||((st.cur.cw||{})[k])||((st.cur.adjSeen||{})[k])) return;
  (st.cur.adjSeen ||= {})[k]=1; const it=curList()[k]; if(!it) return; const lp=lastPerf(it[0]); if(!lp) return;
  const s=(lp.sets||[]).find(x=>x.rp>1||x.cw>0); if(s) setAdj(k,s.rp||1,s.cw||0); }
function goEx(k,auto){
  const list=curList();
  if(k<0) return bot("Sei già al primo esercizio.");
  if(k>=list.length) return bot("Era l'ultimo esercizio. Tocca <b>Fine sessione</b> per archiviare.");
  salvaMeta(); st.cur.exIdx=k; st.cur.vid=0; st.cur.pending=null; autoAdj(k); save(); if(pickW) setPickW(false);
  drawVideo(); drawExbar(); drawTop(); introExercise(); drawChips();
  showVideosTop();
}

function findExInText(t){
  const low=t.toLowerCase(); let best=null,score=0;
  for(const [id,e] of Object.entries(EX)){
    const words=e.n.toLowerCase().replace(/[^a-zàèéìòù0-9 ]/g," ").split(/\s+/).filter(w=>w.length>=4&&!["manubri","macchina","sopra","testa","piedi","con"].includes(w));
    const sc=words.filter(w=>low.includes(w)).length; if(sc>score){ score=sc; best=id; }
  }
  return score?best:null;
}
/* nome di esercizio scritto per intero nel messaggio (es. "60 kg 10 rip rir 1 seated row") */
function findExStrict(t){
  const nz=x=>" "+String(x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim()+" ";
  const low=nz(t); let best=null,len=0;
  for(const [id,e] of Object.entries(EX)){ if(e.kind==="time") continue;
    const vs=[e.n,e.n.replace(/\s*\(.*?\)\s*/g," "),...((e.n.match(/\(([^)]+)\)/)||[])[1]?[e.n.match(/\(([^)]+)\)/)[1]]:[]),...(e.n0&&e.n0!==e.n?[e.n0]:[])];
    for(const v of vs){ const w=nz(v); if(w.trim().length>=5 && low.includes(w) && w.length>len){ len=w.length; best=id; } } }
  return best;
}
const isHistoryQ = t => /(ultim[ao] (volta|carico|seduta|sessione|allenamento)|che (carico|peso) (avevo|ho usato|ho fatto)|quant[oie] (kg|chili|rip\w*|ripetizioni) (avevo|ho fatto)|quanto (avevo|ho) (fatto|sollevato|spinto|tirato)|storico (di|del|della|dello)|la volta scorsa|l'altra volta)/i.test(t);
function showHistoryEx(forId){
  const id=forId||item()[0], e=EX[id], ses=[];
  for(let i=st.history.length-1;i>=0 && ses.length<5;i--){ const h=st.history[i], x=h.ex.find(y=>y.ex===id&&y.sets.length); if(x) ses.push({h,sets:x.sets}); }
  if(!ses.length) return bot(`Nessuno storico per <b>${esc(e.n)}</b>: non l'hai ancora registrato nell'app.`);
  const hi=((st.cur&&item()[0]===id)?item():slotOf(id))[3];
  let t=`<div class="ih">Storico — ${esc(e.n)}</div><div class="muted">Ultime ${ses.length} sedute, la più recente in alto · carico ${modeOf(id)}</div>`;
  ses.forEach(({h,sets},k)=>{
    const ms=[...new Set(sets.map(x=>x.m).filter(Boolean))];
    t+=`<div class="is ${k===0?"warn":""}">${dateTxt(h.start)} · ${esc(h.session)}</div>`;
    if(ms.length) t+=`<div class="muted">${esc(ms.join(" · "))}</div>`;
    let n=0;
    t+=`<table class="mt it"><tr><th>Serie</th><th>Carico</th><th>Reps</th><th>RIR</th></tr>${sets.map(x=>{
      const lab = x.extra ? (x.tipo?x.tipo.slice(0,5)+".":"extra") : String(++n);
      const top = !x.extra && (x.reps??0)>=hi;
      return `<tr class="${x.extra?"xr":""}"><td>${lab}</td><td class="${x.extra?"":"wv"}">${esc(x.sec!=null?x.sec+" s":setWB(x))}</td><td>${x.rr?esc(x.rr):repsTxt(x)}${top?" ✓":""}</td><td>${x.rt?esc(x.rt):x.rir??"?"}</td></tr>`; }).join("")}</table>`;
    const notes=sets.map(x=>x.note).filter(Boolean); if(notes.length) t+=`<div class="muted">${esc([...new Set(notes)].join(" · "))}</div>`;
  });
  const g=nextSugg(id);
  if(g) t+=`<div class="is ok">Prossima volta</div><div><b class="okb">${wTxt(g.v,g.u)}</b> <span class="muted">${modeOf(id)}</span></div>${g.rule?`<div class="muted">${md(g.rule.txt)}</div>`:st.sugg[id]&&st.sugg[id].txt?`<div class="muted">${md(st.sugg[id].txt)}</div>`:""}`;
  t+=`<div class="muted" style="margin-top:6px">✓ = cima del range (${hi} rep). Grafico completo in 📈.</div>`;
  bot(t,"intro");
}

/* ---------------- AI (Gemini, opzionale) ---------------- */
/* conoscenze del coach: solo le voci verificate di studi.js */
const coachKnowledge = q => { const w=q?[...new Set(sN(q).split(/[^a-z0-9]+/).filter(x=>x.length>3))]:null, V=w?STUDI.map(x=>({x,p:w.filter(z=>sN([x.t,x.k||"",x.fare].join(" ")).includes(z.slice(0,6))).length})).filter(o=>o.p).sort((a,b)=>b.p-a.p).slice(0,3).map(o=>o.x):STUDI; return `ENCICLOPEDIA VERIFICATA (unica fonte per affermazioni scientifiche):
${V.map(x=>`- ${x.t}: ${x.fare} Dati: ${x.dati.join(" ")} Limiti: ${x.limiti}${x.regola?` Regola pratica dell'app (non è uno studio): ${x.regola}`:""} [${x.l.map(y=>y[0]).join("; ")}]`).join("\n")||"(nessuna voce su questo argomento)"}
REGOLE: cita solo gli studi elencati qui, con i loro numeri. Non inventare studi, percentuali o kg. Se l'argomento non è qui, dillo ("non ho una fonte verificata") e presenta il resto come opinione pratica. Per i carichi parti dal "Piano dell'app" e dallo storico, considera andamento, gradino, calo tra le serie, recupero e volume, non solo il RIR: non proporre cali di peso oltre il 15% salvo dolore.
- Dolore articolare o acuto: ridurre o fermarsi, cambiare variante; se persiste, un professionista. Mai diagnosi.
- Sostituzioni: stesso movimento e stesso muscolo.`; };

function exHistoryTxt(id,max=4){
  const rows=[];
  for(let i=st.history.length-1;i>=0 && rows.length<max;i--){ const h=st.history[i], e=h.ex.find(x=>x.ex===id&&x.sets.length); if(e) rows.push(`${dateTxt(h.start)} ${h.session}: ${perfTxt(e.sets)}`); }
  return rows.length?rows.join(" | "):"nessuno";
}
function recentSessionsTxt(max=3){
  return st.history.slice(-max).map(h=>`${dateTxt(h.start)} ${h.session} (${Math.round((h.end-h.start)/60000)} min): `+h.ex.map(e=>`${EX[e.ex]?EX[e.ex].n:e.ex} ${perfTxt(e.sets)}`).join("; ")).join("\n")||"nessuna";
}
function allExLastTxt(q){
  const rows=[];
  const T=q?new Set([...curList().map(x=>x[0]),findExInText(q)]):null;
  for(const id of Object.keys(EX)){ if(T&&!T.has(id)) continue; const p=lastPerf(id); if(p) rows.push(`- ${EX[id].n}: ${dateTxt(p.date)} (${p.session}) ${perfTxt(p.sets)}${suggested(id)?` → prossimo carico consigliato ${suggTxt(id)}`:""}`); }
  return rows.join("\n")||"nessun dato registrato";
}
function aiContext(q){
  const it=item(), [id,n,lo,hi,rest]=it, e=EX[id];
  const today=curList().map((x,k)=>{const s=workSets(k);return `- ${k===st.cur.exIdx?"▶ ":""}${EX[x[0]].n}: ${isTimeIt(x)?`${x[1]} giri × ${holdTxt(x)}`:`${x[1]}×${x[2]}–${x[3]}`}, recupero ${x[4]}s${s.length?` | fatto oggi: ${perfTxt(s)}`:""}`}).join("\n");
  const days=st.history.length?Math.round((Date.now()-st.history[st.history.length-1].end)/86400000):null;
  return `Sei il coach personale dell'utente (personal trainer esperto, aggiornato sulla ricerca scientifica su ipertrofia e forza), dentro la sua app di registro allenamenti. Rispondi SEMPRE in italiano.
STILE: diretto e concreto, come un coach in palestra. Rispondi alla domanda nella prima frase, poi dai indicazioni operative con numeri precisi (kg, ripetizioni, RIR, secondi, gradi) basate sui SUOI dati qui sotto. Niente frasi generiche o da manuale, niente elenchi di avvertenze. Se un dato manca, fai una sola domanda mirata. Lunghezza: 40–140 parole, salvo richiesta di approfondire.
PROGRAMMA: obiettivo ipertrofia e progressione tecnica/forza. ciclo ${CYCLE.map(c=>c+(quandoTxt(c)?` (${quandoTxt(c)})`:"")).join("→")}, senza giorni della settimana fissi; serie e range sono quelli della scheda qui sotto; RIR 0–2, double progression (prima ripetizioni nel range, poi carico quando tutte le serie al peso più alto arrivano al limite alto). Le serie extra non contano. Non convertire unità, fori o kg/lato tra macchine diverse. CONVENZIONE CARICHI: manubri = peso di un manubrio; bilanciere, Smith e macchine a dischi = peso PER LATO (dischi su un lato, bilanciere escluso); macchine a pacco pesi e cavi = peso TOTALE indicato sul pacco; esercizi con due cavi (croci ai cavi, croci inverse ai cavi incrociati) = peso di UN pacco, cioè per lato. Rispetta sempre questa convenzione nei numeri che dai.
L'utente si allena in palestre diverse: a volte i pesi sono in kg, a volte in libbre (1 lb = 0,4536 kg). Rispondi nella stessa unità che sta usando per quell'esercizio e, se utile, indica l'equivalente. Incrementi minimi in kg: manubri ${kgTxt(st.settings.inc.db)}, bilanciere ${kgTxt(st.settings.inc.bb)}, cavi ${kgTxt(st.settings.inc.cable)}, macchine ${kgTxt(st.settings.inc.machine)}; in libbre: manubri ${kgTxt(st.settings.incLb.db)}, bilanciere ${kgTxt(st.settings.incLb.bb)}, cavi ${kgTxt(st.settings.incLb.cable)}, macchine ${kgTxt(st.settings.incLb.machine)}.
${coachKnowledge(q)}

FORMATO DELLA RISPOSTA:
- Per le ripetizioni scrivi «rep», non «rip».
- Non puoi modificare il registro: serie, correzioni e cambi li esegue l'app prima che il messaggio arrivi a te. Non dire MAI di aver registrato, corretto, aggiunto o tolto qualcosa. Se l'utente si lamenta di un dato sbagliato, digli come scriverlo (es. «la serie 2 era 12 kg»).
- Se dalla foto risulta che conviene sostituire l'esercizio corrente, rispondi SOLO con: #CAMBIA <nome dell'esercizio>
- In tutti gli altri casi rispondi direttamente, senza JSON e senza preamboli. Puoi usare markdown leggero quando aiuta la lettura in palestra: **grassetto** per i numeri chiave, titoletti brevi con "### " (es. "### Oggi — proposta", "### Storico — 30/10"), elenchi puntati con "- " e piccole tabelle markdown (es. | Serie | Carico | Reps | RIR |) per piani o confronti di serie. Per risposte brevi basta il testo.

DATI DELL'UTENTE
Sessione in corso: ${st.cur.session}, iniziata alle ${new Date(st.cur.start).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"})}${days!=null?`; giorni dall'ultima sessione: ${days}`:""}.
Scheda di oggi (▶ = esercizio corrente):
${today}
Esercizio corrente: ${e.n}${e.s?` (${e.s})`:""}${id!==origId(st.cur.exIdx)?` (sostituisce ${EX[origId(st.cur.exIdx)].n} della scheda)`:""}, ${isTimeIt(it)?`esercizio a tempo di mobilità/stretching: ${n} giri × ${holdTxt(it)}, niente carichi`:`attrezzo: ${EQ_LABEL[e.eq]}, ${n} serie × ${lo}–${hi} rep, RIR 0–2`}, recupero ${rest}s. Tecnica: ${e.cue}${(st.exNotes||{})[id]?` Note personali dallo storico: ${(st.exNotes[id].ref||"")} Cue personali: ${(st.exNotes[id].cue||"")}`:""}${e.note?` Nota: ${e.note}`:""}
Carico di questo esercizio: ${modeOf(id)}. Alternative mirate (stesso muscolo e stesso stimolo) se chiede di cambiarlo: ${(typeof ALT!=="undefined"&&ALT[origId(st.cur.exIdx)]||[]).map(([a,w])=>`${EX[a]?EX[a].n:a} (${w})`).join("; ")||"scegli tu con lo stesso pattern e muscolo bersaglio"}.
Serie fatte oggi su questo esercizio: ${perfTxt(setsOf(st.cur.exIdx))||"nessuna"}.
Storico di questo esercizio (più recente prima): ${exHistoryTxt(id)}.
Piano dell'app (parti da qui, non contraddirlo senza un motivo nei dati): ${(x=>x?`${x.tgt}. ${x.perche} ${x.quando?"Aumento: "+x.quando+".":""} Andamento: ${x.T.k}${x.T.d!=null?` ${Math.round(x.T.d*100)}%`:""}. ${x.avviso} Cause possibili: ${x.causes.join("; ")||"nessuna evidente"}. ${x.W.g}: ${x.W.n} serie in 7 giorni.`:"esercizio nuovo, nessuno storico")(isTimeIt(it)?null:ruleSugg(id))} Unità che sta usando ora: ${prefUnit()}.
Ultime sessioni:
${recentSessionsTxt(q?1:3)}
Ultima prestazione registrata per ogni esercizio (usala per rispondere a domande su carichi e ripetizioni passate; se un dato non c'è, dillo chiaramente invece di inventarlo):
${allExLastTxt(q)}`;
}
async function callGemini(sys,prompt,onDelta,img,opt={}){
  const key=st.settings.apiKey; if(!key) return {err:"manca la chiave Gemini"};
  const models=[...new Set([...(opt.models||[]),"gemini-4-hydrogen",st.settings.model||"gemini-3.8-flash",...(st.settings.gemFound||[]),"gemini-3.8-flash","gemini-flash-latest","gemini-3.6-flash","gemini-2.5-flash","gemini-flash-lite-latest","gemini-2.5-flash-lite"])];
  let err="", retried=false, listed=false; const why=[]; const note=(m,t)=>{ why.push(m+": "+t); };
  /* se nessun nome è valido chiedo a Google l'elenco dei modelli disponibili per questa chiave e uso i "flash" */
  const discover=async()=>{ if(listed) return; listed=true; try{ const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`); if(!r.ok) return;
      const j=await r.json(); const ok=(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes("generateContent")).map(m=>m.name.replace(/^models\//,"")).filter(n=>/flash|hydrogen/.test(n)&&!/image|tts|audio|live|embed/.test(n));
      ok.sort((a,b)=>(/latest/.test(b)?1:0)-(/latest/.test(a)?1:0)||b.localeCompare(a,undefined,{numeric:true}));
      if(ok.length){ st.settings.gemFound=ok.slice(0,4); save(); ok.slice(0,4).forEach(n=>{ if(!models.includes(n)) models.push(n); }); } }catch(e){} };
  // livelli di ragionamento da provare se il modello rifiuta quello scelto
  const lv0=opt.think||(["minimal","low","medium"].includes(st.settings.think)?st.settings.think:"low");
  let levels=lv0==="minimal"?["minimal","low",null]:[lv0,null];
  for(const model of models){
    if(opt.until&&Date.now()>opt.until){ note(model,"non provato, tempo scaduto"); break; }
    const lvl=levels[0], think=lvl!=null && /^gemini-(3|4|flash-latest|2\.5)/.test(model);
    let got="";
    try{
      const ctl=new AbortController(); let to=setTimeout(()=>ctl.abort(),opt.until?25000:45000);
      const gc = !think ? {} : /^gemini-2\.5/.test(model) ? {thinkingConfig:{thinkingBudget:{minimal:0,low:512,medium:2048}[lvl]}} : {thinkingConfig:{thinkingLevel:lvl}};
      const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,{
        method:"POST",signal:ctl.signal,headers:{"Content-Type":"application/json","x-goog-api-key":key},
        body:JSON.stringify({systemInstruction:{parts:[{text:sys}]},contents:[{role:"user",parts:[...(img?[{inlineData:{mimeType:img.mime,data:img.data}}]:[]),{text:prompt}]}],generationConfig:gc})});
      if(r.status===404){ clearTimeout(to); note(model,"non esiste"); err=err||"modello Gemini non trovato"; if(model===models[models.length-1]) await discover(); continue; }
      if(r.status===429){ clearTimeout(to); note(model,"quota esaurita (429)"); err=`quota gratuita di Gemini esaurita (${model}${models.indexOf(model)<models.length-1?", provo il modello successivo":""})`; continue; }
      if(r.status===400||r.status===401||r.status===403){ clearTimeout(to); const j=await r.json().catch(()=>({})); const m=(j.error&&j.error.message)||"";
        if(think && r.status===400 && /think/i.test(m)){ levels=levels.slice(1); models.splice(models.indexOf(model)+1,0,model); continue; }
        if(/API key/i.test(m)) return {err:"chiave Gemini non valida"}; note(model,`errore ${r.status} ${m.slice(0,80)}`); err="Gemini: "+(m||r.status); continue; }
      if(r.status>=500){ clearTimeout(to); note(model,"server sovraccarico ("+r.status+")"); err="i server di Gemini sono sovraccarichi"; if(!retried){ retried=true; await new Promise(z=>setTimeout(z,1500)); models.splice(models.indexOf(model)+1,0,model); } continue; }
      if(!r.ok){ clearTimeout(to); note(model,"errore "+r.status); err="Gemini: errore "+r.status; continue; }
      // lettura dello stream (Server-Sent Events): il testo compare man mano
      const rd=r.body.getReader(), dec=new TextDecoder(); let buf="", block="", raw="";
      for(;;){
        const {done,value}=await rd.read(); if(done) break;
        clearTimeout(to); to=setTimeout(()=>ctl.abort(),30000);
        const piece=dec.decode(value,{stream:true}); buf+=piece; if(raw.length<200000) raw+=piece;
        let k; while((k=buf.indexOf("\n"))>=0){
          const line=buf.slice(0,k).replace(/\r$/,""); buf=buf.slice(k+1);
          if(line.startsWith("data:")) block+=line.slice(5).trim();
          else if(line==="" && block){ try{ const j=JSON.parse(block); const parts=(j.candidates||[])[0]?.content?.parts||[];
              for(const p of parts) if(p.text && !p.thought) got+=p.text;
              if(j.promptFeedback&&j.promptFeedback.blockReason) err="Gemini: domanda bloccata ("+j.promptFeedback.blockReason+")";
            }catch(e){} block=""; if(onDelta && got) onDelta(got); }
        }
      }
      if(block){ try{ const j=JSON.parse(block); for(const p of ((j.candidates||[])[0]?.content?.parts||[])) if(p.text&&!p.thought) got+=p.text; }catch(e){} }
      if(!got && /^\s*[\[{]/.test(raw)){ try{ [].concat(JSON.parse(raw)).forEach(j=>{ for(const p of ((j.candidates||[])[0]?.content?.parts||[])) if(p.text&&!p.thought) got+=p.text; }); }catch(e){} }
      clearTimeout(to);
      if(got) return {out:got,by:model};
      note(model,"risposta vuota"); err=err||"Gemini: risposta vuota";
    }catch(e){
      if(got) return {out:got,by:model,partial:true};
      if(navigator.onLine===false) return {err:"nessuna connessione",offline:true};
      err = e.name==="AbortError" ? "Gemini non ha risposto in tempo" : `errore di rete con Gemini (${e.message||e.name})`; note(model,err);
      if(!retried&&!opt.until){ retried=true; await new Promise(z=>setTimeout(z,1200)); models.splice(models.indexOf(model)+1,0,model); }
    }
  }
  return {err:why.length?"Gemini → "+[...new Set(why)].join(" · "):err};
}
async function callOpenRouter(sys,prompt,onDelta,img,opt={}){
  const key=st.settings.orKey; if(!key) return {err:"manca la chiave OpenRouter"};
  let models=opt.models&&opt.models.length?opt.models.slice(0,3):[...new Set([...(/:free$/.test(st.settings.orModel||"")&&!/kimi/.test(st.settings.orModel)?[st.settings.orModel]:[]),...((st.settings.orFree||[]).length?st.settings.orFree:OR_FREE_DEF)])].slice(0,3);
  if(img&&!opt.models) models=["openrouter/free"];
  if(!opt.paid) models=models.filter(m=>/:free$/.test(m)||m==="openrouter/free"); if(!models.length) return {err:"nessun modello gratuito indicato"};
  try{
    const r=await fetch("https://openrouter.ai/api/v1/chat/completions",{method:"POST",...(AbortSignal.timeout?{signal:AbortSignal.timeout(50000)}:{}),
      headers:{"Content-Type":"application/json","Authorization":"Bearer "+key,"HTTP-Referer":location.origin,"X-Title":"Gym Coach"},
      body:JSON.stringify({model:models[0],models,...(opt.temperature!=null?{temperature:opt.temperature}:{}),messages:[{role:"system",content:sys},{role:"user",content:img?[{type:"text",text:prompt},{type:"image_url",image_url:{url:`data:${img.mime};base64,${img.data}`}}]:prompt}]})});
    if(r.status===401) return {err:"chiave OpenRouter non valida"};
    if(r.status===402) return {err:"credito OpenRouter esaurito"};
    if(r.status===429){ const j=await r.json().catch(()=>({})), e=j.error||{}, md=e.metadata||{}, up=md.limit_source==="upstream"||md.provider_name||/upstream|provider/i.test(e.message||"");
      return {err:up?`OpenRouter: il modello gratuito è sovraccarico presso ${md.provider_name||"il fornitore"} (429), non è il tuo limite`:`OpenRouter: limite raggiunto (429${e.message?": "+String(e.message).slice(0,80):""})`}; }
    if(!r.ok){ const j=await r.json().catch(()=>({})); return {err:`OpenRouter ${r.status}: `+((j.error&&j.error.message)||"")+((j.error&&j.error.metadata&&j.error.metadata.raw)?" · "+String(j.error.metadata.raw).slice(0,80):"")}; }
    const j=await r.json(); const out=(j.choices||[])[0]?.message?.content||"";
    return out?{out,by:j.model||models[0]}:{err:"OpenRouter: risposta vuota"};
  }catch(e){ return navigator.onLine===false?{err:"nessuna connessione",offline:true}:{err:e.name==="TimeoutError"||e.name==="AbortError"?"OpenRouter non ha risposto in 50 s":`errore di rete con OpenRouter (${e.message||e.name})`}; }
}
/* Groq: gratuito e molto veloce, chiamabile dal browser; le foto le leggono solo i modelli Qwen 3.x con immagini */
async function callGroq(sys,prompt,onDelta,img,opt={}){
  const key=st.settings.groqKey; if(!key) return {err:"manca la chiave Groq"};
  /* modelli attivi sulla chiave (elenco di Groq, aggiornato una volta al giorno): GPT-OSS, Qwen, Llama, Kimi, compound; esclusi audio e filtri */
  if(!st.settings.groqFoundT||Date.now()-st.settings.groqFoundT>864e5){ try{ const r=await fetch("https://api.groq.com/openai/v1/models",{headers:{"Authorization":"Bearer "+key}});
      if(r.ok){ const ids=((await r.json()).data||[]).map(m=>m.id).filter(id=>/gpt-oss|qwen|llama|kimi|compound|deepseek/i.test(id)&&!/whisper|tts|guard|safeguard|prompt|orpheus|playai/i.test(id));
        const rk=id=>/gpt-oss-120b/.test(id)?0:/qwen/i.test(id)?1:/kimi|deepseek/i.test(id)?2:/llama-4|70b/i.test(id)?3:/gpt-oss-20b/.test(id)?4:/compound/.test(id)?6:5;
        st.settings.groqFound=ids.sort((a,b)=>rk(a)-rk(b)); st.settings.groqFoundT=Date.now(); save(); } }catch(e){} }
  const models=[...new Set([st.settings.groqModel||"openai/gpt-oss-120b","openai/gpt-oss-120b",...(st.settings.groqFound||[]),"openai/gpt-oss-20b"])].slice(0,6);
  if(img){ const v=(st.settings.groqFound||[]).filter(m=>/qwen3\.[6-9]|qwen-?[4-9]|llama-4|-vl/i.test(m)); models.splice(0,models.length,...new Set([...v,"qwen/qwen3.8-27b","qwen/qwen3.6-27b"])); }
  const utente=img?[{type:"text",text:prompt},{type:"image_url",image_url:{url:`data:${img.mime};base64,${img.data}`}}]:prompt;
  let err="", nudo=false;
  for(let n=0;n<models.length;n++){ const m=models[n];
    try{
      const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",...(AbortSignal.timeout?{signal:AbortSignal.timeout(25000)}:{}),
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+key},
        body:JSON.stringify({model:m,messages:[{role:"system",content:sys},{role:"user",content:utente}],...(/gpt-oss/.test(m)?{reasoning_effort:"low"}:img&&!nudo&&/qwen/i.test(m)?{reasoning_effort:"none"}:{}),...(opt.json?{temperature:0,response_format:{type:"json_object"}}:{})})});
      if(r.status===401) return {err:"chiave Groq non valida"};
      if(r.status===429){ const j=await r.json().catch(()=>({})); err=`Groq ${m}: limite (429) ${((j.error&&j.error.message)||"").slice(0,80)}`; continue; }
      if(!r.ok){ const j=await r.json().catch(()=>({})); err="Groq: "+((j.error&&j.error.message)||r.status); if(img&&!nudo&&r.status===400&&/reasoning/i.test(err)){ nudo=true; n--; } continue; }
      const j=await r.json(); const out=((j.choices||[])[0]?.message?.content||"").replace(/^\s*<think>[\s\S]*?<\/think>\s*/,"");
      if(out) return {out,by:"Groq · "+(j.model||m)}; err="Groq: risposta vuota";
    }catch(e){ if(e.name==="TimeoutError"||e.name==="AbortError") return {err:"Groq non ha risposto in 25 s"}; return navigator.onLine===false?{err:"nessuna connessione",offline:true}:{err:`errore di rete con Groq (${e.message||e.name})`}; }
  }
  return {err};
}
const AI_KEY={gemini:"apiKey",openrouter:"orKey",groq:"groqKey"};
function aiOrder(img){ const F={gemini:callGemini,openrouter:callOpenRouter,groq:callGroq}, pref=st.settings.provider||"gemini";
  return [pref,...["gemini","openrouter","groq"].filter(k=>k!==pref)].filter(k=>F[k]&&st.settings[AI_KEY[k]]).map(k=>F[k]); }
/* dalla v170: niente Kimi/Moonshot né modelli a pagamento salvati nelle impostazioni */
try{ if(st&&st.settings&&(!/:free$/.test(st.settings.orModel||"")||/kimi|moonshot/i.test(st.settings.orModel))){ st.settings.orModel="z-ai/glm-5.3:free"; save(); } }catch(e){}
function aiReady(){ return !!(st.settings.apiKey||st.settings.orKey||st.settings.groqKey); }
let wentHidden=false, retryImg=null;
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="hidden") wentHidden=true;
  else if(st.cur && st.cur.aiRetry){ const t=st.cur.aiRetry; st.cur.aiRetry=null; save(); sys("Riprovo la domanda rimasta in sospeso…"); askAI(t,retryImg); retryImg=null; }
});
async function askAI(text,img){
  if(!aiReady()){
    bot(`Per rispondere alle domande libere aggiungi una chiave gratuita (Gemini, OpenRouter o Groq) in ⚙ Impostazioni.`);
    return;
  }
  const recent=st.cur.chat.slice(-9,-1).filter(m=>m.who!=="sys").map(m=>(m.who==="user"?"Utente: ":"Coach: ")+m.text.replace(/<[^>]+>/g," ").replace(/\s+/g," ").slice(0,300)).join("\n");
  const photoNote = img ? `\nL'utente ha allegato una FOTO (di solito un macchinario o un attrezzo di una palestra nuova). Identifica l'attrezzo; dì chiaramente se va bene per l'esercizio corrente oppure a quale alternativa mirata corrisponde (se è meglio cambiare esercizio, rispondi con #CAMBIA <nome>); spiega in breve come regolarlo (sedile, appoggi, perno, impugnatura) e come si legge il carico secondo la convenzione dell'app (per lato o totale, kg o lb in base a ciò che si vede su pacco o dischi). Se la foto non è chiara chiedi un'altra inquadratura.` : "";
  const prompt=(recent?`Conversazione recente:\n${recent}\n\n`:"")+`Nuovo messaggio dell'utente: ${text}${photoNote}`;
  const typing=drawMsg({who:"bot",text:"…",cls:"typing"});
  wentHidden=document.visibilityState==="hidden";
  const cur=st.cur, breve=aiContext(text), full=aiContext(); let primo=null;
  const show=who=>txt=>{ if(primo&&primo!==who||/^\s*#/.test(txt)) return; primo=who; typing.classList.remove("typing"); typing.innerHTML=md(txt); $("#chat").scrollTop=1e9; };
  const res=await gara(aiOrder(img).map(f=>()=>f(f===callGroq?breve:full,prompt,show(f),img)),x=>x.trim(),img?6000:9000,img?40000:60000), errs=res.errs||[]; if(res.val) res.out=res.val; else if(res.err&&!errs.includes(res.err)) errs.push(res.err);
  typing.remove(); if(st.cur!==cur) return;
  if((!res||!res.out) && wentHidden && !errs.every(e=>e==="nessuna connessione")){
    st.cur.aiRetry=text; retryImg=img||null; save();
    if(document.visibilityState==="visible"){ st.cur.aiRetry=null; save(); sys("La richiesta si era interrotta mentre eri in un'altra app: riprovo…"); return askAI(text,img); }
    sys("Richiesta interrotta perché sei uscito dall'app: la ripeto appena torni qui.");
    return;
  }
  if(!res||!res.out){ bot(esc(errs.length && errs.every(e=>e==="nessuna connessione") ? "Il telefono risulta offline: per le domande serve internet. Le serie le registro anche offline." : "Non sono riuscito a rispondere ("+errs.join("; ")+"). Riprova tra poco; se succede spesso tieni l'app aperta in primo piano mentre aspetti la risposta.")); return; }
  const out=res.out.trim();
  const mc=out.match(/^#CAMBIA\s+(.+)$/m);
  if(mc){ bot(md(`Ok, apro il cambio esercizio con **${mc[1].trim()}**: conferma o scegline un altro.`)); return openSwap(mc[1].trim()); }
  bot(md(out.replace(/^```\w*|```$/g,"")));
}

/* ---------------- timer di recupero ---------------- */
let tEnd=0,tTot=0,tInt=null,beeped=false,ac=null,tOpts={},sideBeeped=false;
function unlockAudio(){ try{ ac=ac||new (window.AudioContext||window.webkitAudioContext)(); if(ac.state==="suspended") ac.resume(); }catch(e){} }
function beep(mute){
  try{ if(ac&&!mute){ [0,.3,.6].forEach(o=>{const os=ac.createOscillator(),g=ac.createGain();os.frequency.value=880;os.connect(g);g.connect(ac.destination);g.gain.setValueAtTime(.3,ac.currentTime+o);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+o+.22);os.start(ac.currentTime+o);os.stop(ac.currentTime+o+.25);}); } }catch(e){}
  try{ navigator.vibrate && navigator.vibrate([400,150,400]); }catch(e){}
}
function shortBeep(mute){ try{ if(ac&&!mute){ const os=ac.createOscillator(),g=ac.createGain();os.frequency.value=660;os.connect(g);g.connect(ac.destination);g.gain.setValueAtTime(.3,ac.currentTime);g.gain.exponentialRampToValueAtTime(.001,ac.currentTime+.25);os.start();os.stop(ac.currentTime+.3);} }catch(e){} try{ navigator.vibrate&&navigator.vibrate(250); }catch(e){} }
/* Suono anche fuori dall'app: Android ferma il codice della pagina, non l'audio in riproduzione.
   Il recupero è un file audio lungo quanto il tempo rimasto, con il segnale in fondo. Sotto c'è un tono
   impercettibile: con il silenzio assoluto Chrome considera la pagina muta e la rallenta. */
let bgA=null;
function restWav(sec,sideIn){
  const sr=8000, n=Math.round((sec+1.3)*sr), b=new ArrayBuffer(44+n*2), v=new DataView(b), d=new Int16Array(b,44), w=(o,t)=>[...t].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
  w(0,"RIFF"); v.setUint32(4,36+n*2,true); w(8,"WAVEfmt "); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,sr,true); v.setUint32(28,sr*2,true); v.setUint16(32,2,true); v.setUint16(34,16,true); w(36,"data"); v.setUint32(40,n*2,true);
  const base=new Int16Array(sr); for(let i=0;i<sr;i++) base[i]=Math.round(45*Math.sin(2*Math.PI*30*i/sr)); for(let i=0;i<n;i+=sr) d.set(n-i<sr?base.subarray(0,n-i):base,i);
  const tone=(t,f,len)=>{ const o=Math.round(t*sr), m=Math.round(len*sr); for(let i=0;i<m&&o+i<n;i++) d[o+i]=Math.round(26000*Math.sin(2*Math.PI*f*i/sr)*Math.min(1,i/80,(m-i)/400)); };
  if(sideIn>0) tone(sideIn,660,.3); [0,.35,.7].forEach(o=>tone(sec+o,880,.25));
  return new Blob([b],{type:"audio/wav"}); }
function bgStop(){ const x=bgA; bgA=null; if(!x) return; const kill=()=>{ try{ x.a.pause(); x.a.removeAttribute("src"); x.a.load(); URL.revokeObjectURL(x.url); }catch(e){} }; const past=Date.now()-x.end; past>=0&&past<1300 ? setTimeout(kill,1300-past) : kill(); }
function bgStart(){ bgStop(); const left=(tEnd-Date.now())/1000; if(st.ui.bgSound!==true||left<1||left>1800) return;
  try{ const x={end:tEnd,ok:false,url:URL.createObjectURL(restWav(left,tOpts.sideAt?left-tOpts.sideAt:0))}; x.a=new Audio(x.url); bgA=x;
    x.a.onplaying=()=>{ x.ok=true; const late=left-(x.end-Date.now())/1000-x.a.currentTime; if(late>0.3) x.a.currentTime+=late; }; x.a.onended=()=>{ if(bgA===x) bgStop(); };
    x.a.play().catch(()=>{ x.ok=false; });
    if("mediaSession" in navigator&&window.MediaMetadata) navigator.mediaSession.metadata=new MediaMetadata({title:`${tOpts.label||"Recupero"} ${fmtT(left)}`,artist:st.cur&&item()?EX[item()[0]].n:"GymCoach",artwork:[{src:"icon-192.png",sizes:"192x192",type:"image/png"}]});
  }catch(e){ bgA=null; } }
/* true se il segnale lo sta già dando il file audio */
const bgLive = () => !!(bgA&&bgA.ok&&!bgA.a.paused&&Math.abs(bgA.end-tEnd)<500);
async function restNotify(){ try{ if(!document.hidden||!("Notification" in window)||Notification.permission!=="granted") return; const r=await navigator.serviceWorker.ready; await r.showNotification(tOpts.hold?"Tempo finito":"Recupero finito",{body:st.cur&&item()?EX[item()[0]].n:"Prossima serie",tag:"rest",renotify:true,vibrate:[400,150,400,150,400],icon:"icon-192.png"}); }catch(e){} }
function clearRestNotif(){ try{ navigator.serviceWorker&&navigator.serviceWorker.getRegistration().then(r=>r&&r.getNotifications({tag:"rest"}).then(l=>l.forEach(n=>n.close()))).catch(()=>{}); }catch(e){} }
async function askNotif(btn){ let t; try{ const r=await Notification.requestPermission(); t=r==="granted"?"🔔 Notifiche attive ✓":"🔕 Bloccate: attivale dalle impostazioni di Chrome"; }catch(e){ t="Notifiche non disponibili qui"; } if(btn) btn.textContent=t; }
document.addEventListener("click",ev=>{ const b=ev.target.closest("[data-notif]"); if(b) askNotif(b); });
document.addEventListener("visibilitychange",()=>{ if(!document.hidden) clearRestNotif(); });
function startTimer(sec,opts={}){ tOpts=opts; tTot=sec; tEnd=Date.now()+sec*1000; beeped=false; sideBeeped=false;
  $(".t-lab").textContent=opts.label||"Recupero"; $("#timer").classList.toggle("hold",!!opts.hold);
  if(st.cur){st.cur.timer={end:tEnd,tot:tTot,label:opts.label||"Recupero",sideAt:opts.sideAt||null,hold:!!opts.hold};save();}
  $("#timer").hidden=!opts.hold; clearInterval(tInt); bgStart(); tick(); tInt=setInterval(tick,250);
  if(!st.ui.notifAsk2&&st.cur&&"Notification" in window&&Notification.permission==="default"){ st.ui.notifAsk2=true; save(); bot('Per avvisarti a fine recupero quando sei fuori dall\'app mi serve il permesso per le notifiche. <button type="button" class="vchip" data-notif="1">🔔 Attiva</button>'); } }
function stopTimer(){ clearInterval(tInt); bgStop(); tOpts={}; $("#timer").hidden=true; if(st.cur){st.cur.timer=null;save();} paintRest(); }
/* −15: serie scritta in ritardo, il recupero era già cominciato prima */
function menoRest(){ tEnd-=15000; if(st.cur){ st.cur.timer={...(st.cur.timer||{}),end:tEnd,tot:tTot}; save(); } bgStart(); tick(); }
/* recupero al centro della barra, tra ripetizioni e carico; la striscia sopra resta solo per le tenute a tempo */
function paintRest(){ const el=$("#xrest"), bar=$("#xbar"); if(!el||!st.cur) return; const tm=st.cur.timer, on=tm&&!tm.hold, left=on?(tm.end-Date.now())/1000:0, k=on?"on":"off";
  if(el.dataset.k!==k){ el.dataset.k=k; el.innerHTML=on?`<button type="button" data-rest="minus" aria-label="Togli 15 secondi">−15</button><b></b><button type="button" data-rest="plus" aria-label="Aggiungi 15 secondi">+15</button>`:`<b data-rest="go" role="button" aria-label="Avvia il recupero"></b>`; }
  const b=el.querySelector("b"), rs=(item()||[])[4]||0; b.textContent=on?(left>=0?fmtT(left):"+"+fmtT(-left)):rs?fmtT(rs):""; b.className=on?(left<0?"over":""):"idle"; bar.style.width=on?clamp(100*(1-left/tm.tot),0,100)+"%":"0"; }
$("#exbar").addEventListener("click",ev=>{ const b=ev.target.closest("[data-rest]"); if(!b) return; const a=b.dataset.rest; if(a==="plus") $("#tPlus").onclick(); else if(a==="minus") menoRest(); else startTimer(item()[4]||90); });
function tick(){
  const left=(tEnd-Date.now())/1000;
  $("#tVal").textContent = left>=0 ? fmtT(left) : "+"+fmtT(-left);
  $("#tVal").classList.toggle("over",left<0);
  $("#tBar").style.width=clamp(100*(1-left/tTot),0,100)+"%";
  paintRest();
  if(tOpts.sideAt && !sideBeeped && left<=tOpts.sideAt && left>0){ sideBeeped=true; shortBeep(bgLive()); $(".t-lab").textContent="Cambia lato · Lato 2"; }
  if(left<=0 && !beeped){ beeped=true; beep(bgLive()); restNotify(); if(tOpts.hold && st.cur && isTimeIt(item())){ logTimed(); return; } }
  if(left<-3*3600) stopTimer();   // continua a contare il tempo dall'ultima serie (fino a 3 ore)
}
$("#tPlus").onclick=()=>{ tEnd+=15000; tTot+=15; beeped=false; if(st.cur){st.cur.timer={...(st.cur.timer||{}),end:tEnd,tot:tTot};save();} bgStart(); tick(); };
$("#tStop").onclick=stopTimer;

/* ---------------- schermo sempre acceso ---------------- */
let wake=null;
async function keepAwake(){ try{ if((st.cur||ymPlaying) && "wakeLock" in navigator && !wake){ wake=await navigator.wakeLock.request("screen"); wake.addEventListener("release",()=>wake=null); } }catch(e){} }
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible"){ keepAwake(); if(st.cur&&st.cur.timer) tick(); } });

/* ---------------- disegno ---------------- */
function drawTop(){
  if(!st.cur){ $("#topSess").textContent="Gym Coach"; $("#topSub").textContent="Registro allenamenti"; return; }
  const list=curList(), done=list.reduce((a,x,k)=>a+Math.min(x[1],workSets(k).length),0), tot=list.reduce((a,x)=>a+x[1],0);
  $("#topSess").textContent=st.cur.session;
  if(isClockSess(st.cur.session)){ $("#topSub").textContent=`⏱ ${clockTxt(Date.now()-st.cur.start)} · video ${st.cur.exIdx+1}/${list.length} · iniziata ${new Date(st.cur.start).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"})}`; return; }
  $("#topSub").textContent=`Esercizio ${st.cur.exIdx+1}/${list.length} · ${done}/${tot} ${isExtraSess(st.cur.session)?"giri":"serie"} · iniziata ${new Date(st.cur.start).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"})}`;
}
setInterval(()=>{ if(!document.hidden && st.cur && isClockSess(st.cur.session)) drawTop(); },1000);
function drawVideo(){
  const e=exOf(item());
  if(!e.v.length){
    destroyGrid(); destroyExerciseVideo(); yvWant=null;
    const q=encodeURIComponent(e.n+" tecnica esecuzione");
    $("#frame").classList.remove("multi"); $("#player").classList.remove("multi");
    $("#frame").innerHTML=`<div style="display:grid;place-items:center;text-align:center;color:var(--mut);padding:16px;gap:8px">Nessun video per questo esercizio.<button type="button" class="btn acc" id="vAdd0">＋ Aggiungi un video</button></div>`;
    $("#player").classList.remove("collapsed");
    $("#vchips").innerHTML=mixBtn()+`<a class="vchip ghost" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener" style="text-decoration:none;color:var(--mut)">🔎 Cerca su YouTube ↗</a>`;
    $("#vAdd0").onclick=()=>openVideoAdd(item()[0]); return;
  }
  const vi=clamp(st.cur.vid||0,0,e.v.length-1), [id]=e.v[vi];
  const multi = st.ui.vidLayout!=="single" && e.v.length>1;
  $("#player").classList.toggle("collapsed",!!st.ui.videoHidden);
  $("#player").classList.toggle("small",!st.ui.videoHidden && st.ui.vsize!=="l");
  applyVH(); applyMW();
  $("#frame").classList.toggle("multi",multi);
  $("#player").classList.toggle("multi",multi);
  if(st.ui.videoHidden){ destroyGrid(); destroyExerciseVideo(); }
  else if(multi){ destroyExerciseVideo(); buildGrid(e,vi); }
  else { destroyGrid(); showExerciseVideo(id); }
  const sizeLbl = st.ui.videoHidden ? "▣ Mostra video" : st.ui.vsize==="l" ? "▭ Video piccolo" : "☐ Solo chat";
  $("#vchips").innerHTML = mixBtn()+`<button class="vchip ghost size" id="vSize">${sizeLbl}</button>` + e.v.map(([vid,ch],k)=>`<button class="vchip ${k===vi&&!st.ui.videoHidden?"on":""}" data-k="${k}">${multi?"":"▶ "}${esc(ch)}</button>`).join("")
    + (e.v.length>1?`<button class="vchip ghost" id="vLayout">${multi?"▢ Uno alla volta":"▦ Affiancati"}</button>`:"")
    + (st.ui.videoHidden||st.ui.vsize==="l"?"":`<button class="vchip ghost" id="vBig">▢ Video grande</button>`)
    + `<button class="vchip ghost" id="vAdd">＋ Video</button>`
    + `<a class="vchip ghost" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener" style="text-decoration:none;color:var(--mut)">Apri in YouTube ↗</a>`;
  $("#vAdd").onclick=()=>openVideoAdd(item()[0]);
  $("#vchips").querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{ st.cur.vid=+b.dataset.k; st.ui.videoHidden=false; save(); if(multi&&grid){ setGridActive(+b.dataset.k,true); drawVideoChips(); } else drawVideo(); });
  const lay=$("#vLayout"); if(lay) lay.onclick=()=>{ st.ui.vidLayout = multi?"single":"multi"; save(); drawVideo(); };
  // dimensione: piccolo (predefinito) → solo chat → piccolo; "grande" a parte
  $("#vSize").onclick=()=>{ st.ui.vh=null; if(st.ui.videoHidden){ st.ui.videoHidden=false; st.ui.vsize="s"; } else if(st.ui.vsize==="l") st.ui.vsize="s"; else st.ui.videoHidden=true; save(); drawVideo(); };
  const vb=$("#vBig"); if(vb) vb.onclick=()=>{ st.ui.vh=null; st.ui.vsize="l"; save(); drawVideo(); };
}
/* volumi e avanzamento dei video: nascosti, si aprono con 🔊 e si richiudono da soli dopo 8 s senza tocchi (non mentre scegli la musica) */
let mixTm=null; const mixOn=()=>document.body.classList.contains("mixon"), mixBtn=()=>`<button type="button" class="vchip ghost mixb ${mixOn()?"on":""}" data-mix="1" aria-label="Volumi dei video" aria-expanded="${mixOn()}">🔊</button>`;
function setMix(on){ document.body.classList.toggle("mixon",on); clearTimeout(mixTm); if(on) mixTm=setTimeout(()=>setMix(false),8000); else if(!$("#mPanel").hidden){ $("#mPanel").hidden=true; drawMusic(); } const b=$("[data-mix]"); if(b){ b.classList.toggle("on",on); b.setAttribute("aria-expanded",on); } }
document.addEventListener("click",ev=>{ if(ev.target.closest("[data-mix]")) setMix(!mixOn()); });
["pointerdown","pointermove","input","keydown"].forEach(t=>$("#music").addEventListener(t,()=>{ if(mixOn()||!$("#mPanel").hidden){ if(!mixOn()) return setMix(true); clearTimeout(mixTm); mixTm=setTimeout(function chiudi(){ if(!$("#mPanel").hidden) mixTm=setTimeout(chiudi,8000); else setMix(false); },8000); } },{passive:true}));
function drawVideoChips(){ const vi=st.cur.vid||0; $("#vchips").querySelectorAll("[data-k]").forEach(b=>b.classList.toggle("on",+b.dataset.k===vi)); }

/* ---------------- più video affiancati (scorri di lato) ---------------- */
let grid=null;
function buildGrid(e,active){
  const key=e.v.map(x=>x[0]).join(",");
  if(grid && grid.key===key){ setGridActive(active,false); return; }
  destroyGrid();
  $("#frame").innerHTML=`<div class="vgrid" id="vgrid">${e.v.map(([vid,ch],k)=>`<div class="vcard" data-k="${k}"><div id="ytG${k}"></div><button class="vlab" data-k="${k}" type="button">${k===active?"🔊":"🔇"} ${esc(ch)}</button></div>`).join("")}</div>`;
  grid={key,ids:e.v.map(x=>x[0]),players:[],ready:[],active};
  $("#vgrid").querySelectorAll(".vlab").forEach(b=>b.onclick=()=>{ const k=+b.dataset.k; unlockAudio();
    if(grid && grid.active===k){ setVolV(st.ui.volV>0?0:(st.ui.lastVolV||60)); }
    else { st.cur.vid=k; save(); if(st.ui.volV<=0) st.ui.volV=st.ui.lastVolV||60; setGridActive(k,false); drawVideoChips(); drawMusic(); }
    setGridActive(grid.active,false); });
  if(apiOk()) startGridPlayers();
  setGridActive(active,false);
}
function startGridPlayers(){
  if(!grid || grid.io) return;
  const g=grid;
  g.io=new IntersectionObserver(ents=>ents.forEach(en=>{ const k=+en.target.dataset.k; if(en.isIntersecting && !g.players[k] && grid===g) makeGridPlayer(g,k); }),{root:$("#vgrid"),threshold:0.15});
  document.querySelectorAll("#vgrid .vcard").forEach(c=>g.io.observe(c));
}
function makeGridPlayer(g,k){
  const card=document.querySelector(`#vgrid .vcard[data-k="${k}"]`); seekZones(card,()=>g.ready[k]?g.players[k]:null);
  g.players[k]=new YT.Player("ytG"+k,{width:"100%",height:"100%",videoId:g.ids[k],
    playerVars:{autoplay:1,mute:1,playsinline:1,rel:0,modestbranding:1,controls:0,disablekb:1,iv_load_policy:3,fs:0,cc_load_policy:st.ui.cc?1:0},
    events:{ onReady:e=>{ g.ready[k]=true; applyVolV(); try{ e.target.playVideo(); }catch(_){} },
             onStateChange:e=>{ if(e.data===YT.PlayerState.PLAYING) ccApply(e.target); if(e.data===YT.PlayerState.ENDED){ e.target.seekTo(0); e.target.playVideo(); } } }});
}
function setGridActive(k,scroll){
  if(!grid) return; grid.active=k;
  document.querySelectorAll("#vgrid .vcard").forEach(c=>{ const on=+c.dataset.k===k; c.classList.toggle("on",on); const l=c.querySelector(".vlab"); if(l) l.textContent=(on&&st.ui.volV>0?"🔊 ":"🔇 ")+l.textContent.replace(/^\S+\s/,""); });
  if(scroll){ const c=document.querySelector(`#vgrid .vcard[data-k="${k}"]`); if(c) c.scrollIntoView({behavior:"smooth",inline:"center",block:"nearest"}); }
  applyVolV();
}
function destroyGrid(){
  if(!grid) return;
  try{ grid.io&&grid.io.disconnect(); }catch(e){}
  grid.players.forEach(p=>{ try{ p&&p.destroy(); }catch(e){} });
  grid=null; $("#frame").innerHTML="";
}

/* ---------------- Duetto: video dell'esercizio + musica, ognuno col suo volume ---------------- */
st.ui.volV ??= 0;
st.ui.music = {src:null,raw:"",title:"",vol:35,loop:true,recent:[],...(st.ui.music||{})};
const apiOk=()=>!!(window.YT&&YT.Player);
let yv=null,yvReady=false,yvId=null,yvWant=null, ym=null,ymReady=false,ymPlaying=false,ymWant=false;
st.ui.music2={src:null,raw:"",title:"",vol:35,loop:true,...(st.ui.music2||{})};
let ym2=null,ym2Ready=false,ym2Playing=false,ym2Want=false;

function parseYT(s){
  s=(s||"").trim(); if(!s) return null;
  if(/^[\w-]{11}$/.test(s)) return {id:s,list:null};
  try{
    const u=new URL(/^https?:/i.test(s)?s:"https://"+s);
    const list=u.searchParams.get("list"); let id=u.searchParams.get("v");
    if(u.hostname.includes("youtu.be")) id=u.pathname.slice(1).split("/")[0];
    const m=u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{11})/); if(m) id=m[2];
    if(id&&!/^[\w-]{11}$/.test(id)) id=null;
    return (id||list)?{id,list}:null;
  }catch(e){ return null; }
}
function applyVolV(){
  const v=st.ui.volV;
  if(grid){ grid.players.forEach((p,k)=>{ if(!p||!grid.ready[k]) return; try{ if(k===grid.active && v>0){ p.unMute(); p.setVolume(v); } else p.mute(); }catch(e){} }); return; }
  if(!yvReady) return; try{ if(v<=0) yv.mute(); else { yv.unMute(); yv.setVolume(v); } }catch(e){}
}
function showExerciseVideo(id){
  yvWant=id;
  if(!apiOk()) return;                          // il lettore si crea quando l'API di YouTube è pronta
  if(yv){ if(yvReady && yvId!==id){ yv.loadVideoById(id); yvId=id; applyVolV(); } return; }
  $("#frame").innerHTML='<div id="ytV"></div>';
  seekZones($("#frame"),()=>yvReady?yv:null);
  yv=new YT.Player("ytV",{width:"100%",height:"100%",videoId:id,
    playerVars:{autoplay:1,mute:1,playsinline:1,rel:0,modestbranding:1,controls:0,disablekb:1,iv_load_policy:3,fs:0,cc_load_policy:st.ui.cc?1:0},
    events:{
      onReady:e=>{ yvReady=true; yvId=id; if(yvWant&&yvWant!==id){ yv.loadVideoById(yvWant); yvId=yvWant; } applyVolV(); try{ e.target.playVideo(); }catch(err){} },
      onStateChange:e=>{ if(e.data===YT.PlayerState.PLAYING) ccApply(yv); if(e.data===YT.PlayerState.ENDED){ yv.seekTo(0); yv.playVideo(); } }
    }});
}
/* doppio tocco a sinistra/destra = indietro/avanti di 10 s (come nell'app YouTube); un tocco = play/pausa */
function seekZones(parent,getP,onSingle){
  if(!parent || parent.querySelector(":scope > .seekz")) return;
  const z=document.createElement("div"); z.className="seekz";
  z.innerHTML='<div data-d="-10"><span>« 10 s</span></div><div data-d="0" class="mid"><span></span></div><div data-d="10"><span>10 s »</span></div><b class="pz" hidden>⏸</b><i class="vprog"><i></i></i>';
  const pz=z.querySelector(".pz"), bar=z.querySelector(".vprog>i");
  const toggle=()=>{ if(onSingle){ onSingle(); return; } const p=getP(); if(!p) return; let playing=false; try{ playing=p.getPlayerState()===1; playing?p.pauseVideo():p.playVideo(); }catch(e){}
    const sp=z.querySelector(".mid span"); sp.textContent=playing?"⏸":"▶"; const el=z.querySelector(".mid"); el.classList.remove("fl"); void el.offsetWidth; el.classList.add("fl"); clearTimeout(el._r); el._r=setTimeout(()=>el.classList.remove("fl"),600); };
  z.querySelectorAll("[data-d]").forEach(el=>{ let t=0, tm=null, sum=0;
    el.addEventListener("click",ev=>{ ev.stopPropagation(); ev.preventDefault(); const now=Date.now(), d=+el.dataset.d;
      if(!d){ toggle(); return; }
      if(now-t<380){ clearTimeout(tm); t=now; const p=getP(); if(!p) return;
        try{ p.seekTo(Math.max(0,(p.getCurrentTime()||0)+d),true); }catch(e){}
        sum=(sum||0)+d; const sp=el.querySelector("span"); sp.textContent=d<0?`« ${-sum} s`:`${sum} s »`; el.classList.remove("fl"); void el.offsetWidth; el.classList.add("fl");
        clearTimeout(el._r); el._r=setTimeout(()=>{ sum=0; el.classList.remove("fl"); },700); }
      else { t=now; sum=0; tm=setTimeout(()=>{ t=0; toggle(); },380); }
    }); });
  // stato di pausa e avanzamento (i comandi di YouTube sono nascosti)
  if(!onSingle){ const iv=setInterval(()=>{ if(!z.isConnected){ clearInterval(iv); return; } const p=getP(); if(!p) return;
    try{ const s0=p.getPlayerState(), d=p.getDuration()||0, c=p.getCurrentTime()||0; pz.hidden=s0!==2; bar.style.width=d?Math.min(100,c/d*100)+"%":"0"; }catch(e){} },400); }
  parent.appendChild(z);
}
function destroyExerciseVideo(){ if(!yv) return; try{ yv.destroy(); }catch(e){} yv=null; yvReady=false; yvId=null; $("#frame").innerHTML=""; }

/* sottotitoli: i comandi di YouTube nei riquadri non sono toccabili, quindi li accendo/spengo da qui (spenti di base) */
function ccApply(p){ if(!p) return; try{ if(st.ui.cc){ p.loadModule("captions"); } else { p.unloadModule("captions"); p.unloadModule("cc"); } }catch(e){} }
function ccAll(){ [yv,ym,ym2,...((grid&&grid.players)||[])].forEach(p=>{ if(p&&p.getPlayerState) ccApply(p); }); }
function ensureMusic(){
  const m=st.ui.music; if(!apiOk()||ym||!m.src) return;
  const pv={playsinline:1,rel:0,modestbranding:1,cc_load_policy:st.ui.cc?1:0}; if(m.src.list){ pv.listType="playlist"; pv.list=m.src.list; if(m.plIdx>0) pv.index=m.plIdx; }
  const resume = m.pos>3 && (m.src.list ? true : m.posId===m.src.id) ? Math.floor(m.pos) : 0;   // riparte da dove era
  if(resume) pv.start=resume;
  $("#mPh").hidden=true;
  ym=new YT.Player("ytM",{width:"100%",height:"100%",videoId:m.src.list?undefined:m.src.id,playerVars:pv,
    events:{
      onReady:()=>{ ymReady=true; ym.setVolume(m.vol); if(resume){ try{ ym.seekTo(resume,true); if(!ymWant) ym.pauseVideo(); }catch(e){} } if(ymWant) ym.playVideo(); drawMusic(); },
      onStateChange:e=>{ const S=YT.PlayerState;
        if(e.data===S.ENDED && m.loop){ if(m.src&&m.src.list) ym.playVideoAt(0); else { ym.seekTo(0); ym.playVideo(); } return; }
        ymPlaying=(e.data===S.PLAYING||e.data===S.BUFFERING);
        if(e.data===S.PLAYING){ ymWant=false; noteTitle(); keepAwake(); ccApply(ym); }
        if(e.data===S.PAUSED) saveMusicPos(true);
        drawMusic(); },
      onError:e=>{ ymPlaying=false; ymWant=false; drawMusic(e.data===101||e.data===150?"Questo brano non si può riprodurre fuori da YouTube":"Link non disponibile"); }
    }});
}
function noteTitle(){
  const m=st.ui.music; let t=""; try{ t=(ym.getVideoData()||{}).title||""; }catch(e){}
  if(t){ m.title=t; m.recent=[{raw:m.raw,title:t,list:!!(m.src&&m.src.list)},...m.recent.filter(r=>r.raw!==m.raw)].slice(0,8); save(); }
}
function loadMusic(raw,autoplay=true){
  const src=parseYT(raw); if(!src){ drawMusic("Link non valido: copialo da YouTube (Condividi → Copia link)"); return false; }
  const m=st.ui.music; m.src=src; m.raw=raw.trim(); m.title=""; m.pos=0; m.posId=null; m.plIdx=0; save();
  ymWant=autoplay; unlockAudio();
  if(!ym) ensureMusic();
  else if(ymReady){ if(src.list) ym.loadPlaylist({list:src.list,listType:"playlist",index:0}); else ym.loadVideoById(src.id); ym.setVolume(m.vol); if(!autoplay) ym.pauseVideo(); }
  drawMusic(); return true;
}
function toggleMusic(){
  const m=st.ui.music; unlockAudio();
  if(!m.src){ $("#mPanel").hidden=false; drawMusic(); $("#mIn").focus(); return; }
  if(!ym){ ymWant=true; ensureMusic(); drawMusic(); return; }
  if(!ymReady){ ymWant=!ymWant; drawMusic(); return; }
  if(ymPlaying) ym.pauseVideo(); else ym.playVideo();
}
function drawMusic(msg){
  const m=st.ui.music;
  $("#mTitle").textContent = m.title || (m.src ? (m.src.list?"Playlist caricata":"Brano caricato") : "Musica");
  $("#mSub").textContent = msg || (m.src ? (ymPlaying?"In riproduzione":ymWant?"Avvio…":"In pausa")+(m.src.list?" · playlist":"")+(m.loop?" · ripeti":"") : "Tocca per incollare un link YouTube");
  $("#mPlay").textContent = !m.src ? "＋" : (ymPlaying||ymWant) ? "❚❚" : "▶"; $("#mPlay").classList.toggle("on",ymPlaying);
  if(msg && st.cur) sys("🎵 "+msg);
  $("#mPh").hidden = !!ym;
  $("#volV").value=st.ui.volV; $("#oV").textContent=st.ui.volV;
  $("#muteV").textContent=st.ui.volV>0?"🔊":"🔇"; $("#muteV").classList.toggle("on",st.ui.volV>0);
  $("#muteM").textContent=m.vol>0?"🎵":"🔕"; $("#muteM").classList.toggle("on",m.vol>0 && ymPlaying);
  $("#volM").value=m.vol; $("#oM").textContent=m.vol;
  $("#mLoop").checked=!!m.loop; $("#mCC").checked=!!st.ui.cc;
  $("#mMore").textContent = $("#mPanel").hidden ? "⌄" : "⌃";
  if(typeof drawMusic2==="function") drawMusic2();
  if(typeof drawFavBtns==="function") drawFavBtns();
  $("#mRecent").innerHTML = m.recent.map((r,k)=>`<button class="vchip ${r.raw===m.raw?"on":""}" data-r="${k}">${r.list?"☰ ":"♪ "}${esc(r.title.length>28?r.title.slice(0,27)+"…":r.title)}</button>`).join("");
  $("#mRecent").querySelectorAll("[data-r]").forEach(b=>b.onclick=()=>{ loadInto(m.recent[+b.dataset.r].raw); $("#mPanel").hidden=true; drawMusic(); });
}
$("#mPlay").onclick=toggleMusic;
/* avanti/indietro nella musica (il riquadro non accetta tocchi, quindi comandi nostri) */
let seekDrag=false;
const hms=t=>{ t=Math.max(0,Math.floor(t||0)); const h=Math.floor(t/3600), m=Math.floor(t%3600/60), x=String(t%60).padStart(2,"0"); return h?`${h}:${String(m).padStart(2,"0")}:${x}`:`${m}:${x}`; };
function drawSeek(){
  const ok=!!(ym&&ymReady&&st.ui.music.src); $("#mSeek").hidden=!ok; if(!ok) return;
  let d=0,c=0; try{ d=ym.getDuration()||0; c=ym.getCurrentTime()||0; }catch(e){}
  if(!seekDrag){ $("#mPos").max=Math.max(1,Math.round(d)); $("#mPos").value=Math.round(c); }
  $("#mTime").textContent=`${hms(seekDrag?+$("#mPos").value:c)} / ${hms(d)}`;
}
let posSaved=0;
function saveMusicPos(force){
  if(!ym||!ymReady||!st.ui.music.src) return;
  try{ const m=st.ui.music, t=ym.getCurrentTime()||0; if(t<1) return;
    m.pos=t; m.posId=(ym.getVideoData()||{}).video_id||m.src.id; if(m.src.list&&ym.getPlaylistIndex) m.plIdx=Math.max(0,ym.getPlaylistIndex()||0);
    if(force||Date.now()-posSaved>5000){ posSaved=Date.now(); save(); } }catch(e){}
}
setInterval(()=>{ if(!document.hidden) drawSeek(); if(ymPlaying) saveMusicPos(false); },1000);
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="hidden") saveMusicPos(true); });
window.addEventListener("pagehide",()=>saveMusicPos(true));
document.querySelectorAll("[data-sk]").forEach(b=>b.onclick=()=>{ if(!ym||!ymReady) return; try{ const t=Math.max(0,(ym.getCurrentTime()||0)+(+b.dataset.sk)); ym.seekTo(t,true); }catch(e){} setTimeout(drawSeek,200); });
$("#mPos").addEventListener("input",()=>{ seekDrag=true; drawSeek(); });
$("#mPos").addEventListener("change",()=>{ seekDrag=false; try{ ym.seekTo(+$("#mPos").value,true); }catch(e){} setTimeout(drawSeek,200); });
seekZones($("#mTile"),()=>ymReady&&ym?ym:null,()=>toggleMusic());
$("#mMore").onclick=()=>{ $("#mPanel").hidden=!$("#mPanel").hidden; drawMusic(); if(!$("#mPanel").hidden) loadDuetto(); };
/* libreria di Duetto: gli stessi autori YouTube, con i video più recenti (aggiornati da Duetto ogni 8 ore) */
const DUETTO_URL="https://valeriowork360.github.io/duetto/videos.json";
let duetto=null, dlTab="fav";
function dlCache(){ try{ return JSON.parse(localStorage.getItem("gc_duetto")||"null"); }catch(e){ return null; } }
async function loadDuetto(){
  if(!duetto) duetto=dlCache(); drawDuetto();
  if(duetto && duetto._t && Date.now()-duetto._t<30*60e3) return;
  // libreria propria di Gym Coach (music.json, aggiornata ogni 4 ore); Duetto solo come riserva
  try{ let r=await fetch("music.json?t="+Date.now(),{cache:"no-store"}).catch(()=>null); if(!r||!r.ok) r=await fetch(DUETTO_URL+"?t="+Date.now(),{cache:"no-store"}); if(!r.ok) throw 0; const j=await r.json(); j._t=Date.now(); duetto=j;
    try{ localStorage.setItem("gc_duetto",JSON.stringify(j)); }catch(e){} drawDuetto(); }
  catch(e){ if(!duetto) $("#dlList").innerHTML=`<p class="muted">Libreria non raggiungibile ora (serve internet).</p>`; }
}
const durTxt=s=>!s?"":s>=3600?`${Math.floor(s/3600)} h ${Math.round(s%3600/60)} min`:`${Math.round(s/60)} min`;
function drawDuetto(){
  if(!duetto) return;
  const ch=duetto.channels||[], favPl=(duetto.playlists||[]).find(p=>/preferiti/i.test(p.title)), pl=(duetto.playlists||[]).filter(p=>p.videos&&p.videos.length&&p!==favPl);
  $("#dlUpd").textContent=duetto.updated?`· agg. ${new Date(duetto.updated).toLocaleString("it-IT",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}`:"";
  const tabs=[["fav","⭐ Preferiti"],["new","🆕 Più recenti"],["ex","🏋 Esercizi"],...pl.map((p,k)=>["p"+k,"☰ "+p.title]),...ch.map((c,k)=>["c"+k,c.name])];
  $("#dlTabs").innerHTML=tabs.map(([k,l])=>`<button class="vchip ${k===dlTab?"on":""}" data-dl="${k}">${esc(l.length>26?l.slice(0,25)+"…":l)}</button>`).join("");
  $("#dlTabs").querySelectorAll("[data-dl]").forEach(b=>b.onclick=()=>{ dlTab=b.dataset.dl; drawDuetto(); });
  let vids=[];
  if(dlTab==="new") vids=ch.flatMap(c=>c.videos.map(v=>({...v,ch:c.name}))).sort((a,b)=>(b.date||"").localeCompare(a.date||"")).slice(0,30);
  else if(dlTab==="ex") vids=exVideoList();
  else if(dlTab==="fav"){ const seen=new Set(); vids=[...(st.ui.musicFav||[]),...((favPl&&favPl.videos)||[])].filter(v=>!seen.has(v.id)&&seen.add(v.id)).map(v=>({...v,ch:"⭐ preferito"})); }
  else if(dlTab[0]==="p") vids=(pl[+dlTab.slice(1)]||{videos:[]}).videos.map(v=>({...v,ch:pl[+dlTab.slice(1)].title}));
  else { const c=ch[+dlTab.slice(1)]; vids=c?c.videos.map(v=>({...v,ch:c.name})):[]; }
  const sm=mSlotObj();
  $("#dlList").innerHTML=vids.map(v=>`<button class="dl-it ${sm.src&&sm.src.id===v.id?"on":""}" data-v="${v.id}" data-t="${esc(v.title)}"><img loading="lazy" src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg" alt=""><span><b>${esc(v.title)}</b><i>${esc(v.ch)}${v.dur?" · "+durTxt(v.dur):""}${v.date?" · "+dateTxt(Date.parse(v.date)):""}</i></span></button>`).join("")||`<p class="muted">${dlTab==="fav"?"Nessun preferito: tocca ☆ accanto al titolo del video in riproduzione.":"Nessun video."}</p>`;
  $("#dlList").querySelectorAll("[data-v]").forEach(b=>b.onclick=()=>{ if(loadInto("https://www.youtube.com/watch?v="+b.dataset.v)){ mSlotObj().title=b.dataset.t; save(); $("#mPanel").hidden=true; drawMusic(); drawMusic2(); } });
}
/* ---------------- secondo riquadro: due video insieme (come Duetto), ognuno col suo volume ---------------- */
const mSlotObj=()=>st.ui.mSlot===2?st.ui.music2:st.ui.music;
function loadInto(raw){ return st.ui.mSlot===2?loadMusic2(raw,true):loadMusic(raw,true); }
/* video dei tutorial: esercizio corrente prima, poi tutti gli altri per gruppo */
function exVideoList(){
  const cur=st.cur?curList().map(x=>x[0]):[], ids=Object.keys(EX).filter(id=>(EX[id].v||[]).length||(st.myVid&&st.myVid[id]&&st.myVid[id].length));
  ids.sort((a,b)=>(cur.includes(b)-cur.includes(a))||MUSCLE_ORDER.indexOf(MUSCLE[a]||"Z")-MUSCLE_ORDER.indexOf(MUSCLE[b]||"Z")||EX[a].n.localeCompare(EX[b].n));
  const out=[], seen=new Set();
  ids.forEach(id=>{ [...((st.myVid&&st.myVid[id])||[]).map(v=>[v.id||v[0],v.t||v[1]||"mio video"]),...(EX[id].v||[])].forEach(v=>{ const vid=Array.isArray(v)?v[0]:v; if(!vid||seen.has(vid)) return; seen.add(vid);
    out.push({id:vid,title:`${EX[id].n}${v[1]?" · "+v[1]:""}`,ch:(cur.includes(id)?"▶ sessione di oggi · ":"")+(MUSCLE[id]||EX[id].s||"")}); }); });
  return out;
}
function ensureMusic2(){
  const m=st.ui.music2; if(!apiOk()||ym2||!m.src) return;
  const pv={playsinline:1,rel:0,modestbranding:1,cc_load_policy:st.ui.cc?1:0}; if(m.src.list){ pv.listType="playlist"; pv.list=m.src.list; if(m.plIdx>0) pv.index=m.plIdx; }
  const resume = m.pos>3 && (m.src.list ? true : m.posId===m.src.id) ? Math.floor(m.pos) : 0; if(resume) pv.start=resume;
  ym2=new YT.Player("ytM2",{width:"100%",height:"100%",videoId:m.src.list?undefined:m.src.id,playerVars:pv,
    events:{
      onReady:()=>{ ym2Ready=true; ym2.setVolume(m.vol); if(resume){ try{ ym2.seekTo(resume,true); if(!ym2Want) ym2.pauseVideo(); }catch(e){} } if(ym2Want) ym2.playVideo(); drawMusic2(); },
      onStateChange:e=>{ const S=YT.PlayerState;
        if(e.data===S.ENDED && m.loop){ if(m.src&&m.src.list) ym2.playVideoAt(0); else { ym2.seekTo(0); ym2.playVideo(); } return; }
        ym2Playing=(e.data===S.PLAYING||e.data===S.BUFFERING);
        if(e.data===S.PLAYING){ ym2Want=false; ccApply(ym2); let t=""; try{ t=(ym2.getVideoData()||{}).title||""; }catch(_){} if(t){ m.title=t; const r=st.ui.music.recent; st.ui.music.recent=[{raw:m.raw,title:t,list:!!m.src.list},...r.filter(x=>x.raw!==m.raw)].slice(0,8); save(); } keepAwake(); }
        if(e.data===S.PAUSED) saveMusicPos2(true);
        drawMusic2(); },
      onError:e=>{ ym2Playing=false; ym2Want=false; drawMusic2(e.data===101||e.data===150?"Questo video non si può riprodurre fuori da YouTube":"Link non disponibile"); }
    }});
}
function loadMusic2(raw,autoplay=true){
  const src=parseYT(raw); if(!src){ drawMusic("Link non valido: copialo da YouTube (Condividi → Copia link)"); return false; }
  const m=st.ui.music2; m.src=src; m.raw=raw.trim(); m.title=""; m.pos=0; m.posId=null; m.plIdx=0; save();
  ym2Want=autoplay; unlockAudio(); drawMusic2();
  if(!ym2) ensureMusic2();
  else if(ym2Ready){ if(src.list) ym2.loadPlaylist({list:src.list,listType:"playlist",index:0}); else ym2.loadVideoById(src.id); ym2.setVolume(m.vol); if(!autoplay) ym2.pauseVideo(); }
  drawMusic2(); return true;
}
function toggleMusic2(){ const m=st.ui.music2; unlockAudio(); if(!m.src) return;
  if(!ym2){ ym2Want=true; ensureMusic2(); drawMusic2(); return; } if(!ym2Ready){ ym2Want=!ym2Want; drawMusic2(); return; }
  if(ym2Playing) ym2.pauseVideo(); else ym2.playVideo(); }
function closeMusic2(){ saveMusicPos2(true); if(ym2){ try{ ym2.destroy(); }catch(e){} } ym2=null; ym2Ready=false; ym2Playing=false; ym2Want=false;
  $("#mScr2").innerHTML='<div id="ytM2"></div>'; st.ui.music2.src=null; st.ui.music2.title=""; st.ui.mSlot=1; save(); drawMusic2(); drawMusic(); }
function saveMusicPos2(force){ if(!ym2||!ym2Ready||!st.ui.music2.src) return;
  try{ const m=st.ui.music2, t=ym2.getCurrentTime()||0; if(t<1) return; m.pos=t; m.posId=(ym2.getVideoData()||{}).video_id||m.src.id; if(m.src.list&&ym2.getPlaylistIndex) m.plIdx=Math.max(0,ym2.getPlaylistIndex()||0); if(force) save(); }catch(e){} }
function drawMusic2(msg){
  if(!st.ui.music2||!$("#mTile2")) return;
  const m=st.ui.music2, on=!!m.src, slot=st.ui.mSlot===2?2:1;
  $("#mTile2").hidden=!on; $("#msplit").hidden=!on; $("#mCol").classList.toggle("duo",on); applyMSplit(); $("#vol2").hidden=!on; $("#m2Off").hidden=!on; $("#m2Info").hidden=!on;
  $("#mPlay2").textContent=(ym2Playing||ym2Want)?"❚❚":"▶"; $("#mPlay2").classList.toggle("on",ym2Playing);
  $("#volM2").value=m.vol; $("#oM2").textContent=m.vol; $("#muteM2").textContent=m.vol>0?"🎶":"🔕"; $("#muteM2").classList.toggle("on",m.vol>0&&ym2Playing);
  $("#m2Title").textContent=m.title||"2° video"; drawSeek2(); $("#m2Sub").textContent=msg||(on?(ym2Playing?"In riproduzione":ym2Want?"Avvio…":"In pausa"):"");
  document.querySelectorAll("#mSlot [data-slot]").forEach(b=>b.classList.toggle("on",+b.dataset.slot===slot));
  if(msg && st.cur) sys("🎶 "+msg);
  applyMW();
}
document.querySelectorAll("#mSlot [data-slot]").forEach(b=>b.onclick=()=>{ st.ui.mSlot=+b.dataset.slot; save(); drawMusic2(); drawDuetto(); $("#mIn").placeholder=st.ui.mSlot===2?"Link YouTube per il 2° riquadro":"Incolla un link YouTube (brano o playlist)"; });
/* barra di avanzamento del 2° riquadro: −30/−10/+10/+30 e cursore */
let seekDrag2=false;
function drawSeek2(){
  const ok=!!(ym2&&ym2Ready&&st.ui.music2.src); $("#mSeek2").hidden=!ok; $("#skLab1").hidden=!ok; if(!ok) return;
  let d=0,c=0; try{ d=ym2.getDuration()||0; c=ym2.getCurrentTime()||0; }catch(e){}
  if(!seekDrag2){ $("#mPos2").max=Math.max(1,Math.round(d)); $("#mPos2").value=Math.round(c); }
  $("#mTime2").textContent=`${hms(seekDrag2?+$("#mPos2").value:c)} / ${hms(d)}`;
}
document.querySelectorAll("[data-sk2]").forEach(b=>b.onclick=()=>{ if(!ym2||!ym2Ready) return; try{ ym2.seekTo(Math.max(0,(ym2.getCurrentTime()||0)+(+b.dataset.sk2)),true); }catch(e){} setTimeout(drawSeek2,200); });
$("#mPos2").addEventListener("input",()=>{ seekDrag2=true; drawSeek2(); });
$("#mPos2").addEventListener("change",()=>{ seekDrag2=false; try{ ym2.seekTo(+$("#mPos2").value,true); }catch(e){} setTimeout(drawSeek2,200); });
setInterval(()=>{ if(!document.hidden) drawSeek2(); },1000);
/* barra tra i due riquadri: sposta l'altezza dall'uno all'altro */
function applyMSplit(){ const f=st.ui.msplit??0.5; $("#mCol").style.setProperty("--ms",f); }
(function(){
  const hd=$("#msplit"); let y0=0,f0=0.5,h=0,drag=false;
  hd.addEventListener("pointerdown",e=>{ drag=true; y0=e.clientY; f0=st.ui.msplit??0.5; h=$("#mCol").getBoundingClientRect().height-16; hd.setPointerCapture(e.pointerId); hd.classList.add("on"); document.body.classList.add("resizing"); e.preventDefault(); });
  hd.addEventListener("pointermove",e=>{ if(!drag||h<=0) return; st.ui.msplit=Math.max(0.1,Math.min(0.9,f0+(e.clientY-y0)/h)); applyMSplit(); });
  const end=()=>{ if(!drag) return; drag=false; hd.classList.remove("on"); document.body.classList.remove("resizing"); save(); };
  hd.addEventListener("pointerup",end); hd.addEventListener("pointercancel",end);
  hd.addEventListener("dblclick",()=>{ st.ui.msplit=0.5; save(); applyMSplit(); });
  applyMSplit();
})();
/* ☆ preferiti: aggiunge o toglie il video in riproduzione nel riquadro 1 o 2 */
function favToggle(slot){ const m=slot===2?st.ui.music2:st.ui.music; if(!m.src||!m.src.id) return; const L=(st.ui.musicFav ||= []);
  const i=L.findIndex(v=>v.id===m.src.id); if(i>=0) L.splice(i,1); else L.unshift({id:m.src.id,title:m.title||"Video "+m.src.id}); save(); drawFavBtns(); if(dlTab==="fav") drawDuetto(); }
function isFav(id){ return (st.ui.musicFav||[]).some(v=>v.id===id) || !!(duetto&&(duetto.playlists||[]).some(p=>/preferiti/i.test(p.title)&&p.videos.some(v=>v.id===id))); }
function drawFavBtns(){ [[1,"#fav1",st.ui.music],[2,"#fav2",st.ui.music2]].forEach(([k,q,m])=>{ const b=$(q); if(!b) return; b.hidden=!(m&&m.src&&m.src.id); if(!b.hidden){ const on=isFav(m.src.id); b.textContent=on?"⭐":"☆"; b.title=on?"Togli dai preferiti":"Aggiungi ai preferiti"; } }); }
$("#fav1").onclick=()=>favToggle(1); $("#fav2").onclick=()=>favToggle(2);
$("#m2Off").onclick=closeMusic2;
$("#mPlay2").onclick=toggleMusic2;
seekZones($("#mTile2"),()=>ym2Ready&&ym2?ym2:null,()=>toggleMusic2());
$("#volM2").oninput=e=>{ const v=+e.target.value; st.ui.music2.vol=v; if(v>0) st.ui.lastVolM2=v; if(ym2Ready) ym2.setVolume(v); save(); drawMusic2(); };
$("#muteM2").onclick=()=>{ const m=st.ui.music2, v=m.vol>0?0:(st.ui.lastVolM2||35); m.vol=v; if(ym2Ready) ym2.setVolume(v); save(); drawMusic2(); };
setInterval(()=>{ if(ym2Playing) saveMusicPos2(false); },1000);
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="hidden") saveMusicPos2(true); });
window.addEventListener("pagehide",()=>saveMusicPos2(true));
$("#mForm").onsubmit=e=>{ e.preventDefault(); if(loadInto($("#mIn").value)){ $("#mIn").value=""; $("#mIn").blur(); $("#mPanel").hidden=true; drawMusic(); } };
$("#mLoop").onchange=e=>{ st.ui.music.loop=e.target.checked; save(); drawMusic(); };
$("#mCC").onchange=e=>{ st.ui.cc=e.target.checked; save(); ccAll(); };
function setVolV(v){ st.ui.volV=v; if(v>0) st.ui.lastVolV=v; save(); applyVolV(); if(grid) setGridActive(grid.active,false); drawMusic(); }
function setVolM(v){ st.ui.music.vol=v; if(v>0) st.ui.lastVolM=v; if(ymReady) ym.setVolume(v); save(); drawMusic(); }
$("#volV").oninput=e=>setVolV(+e.target.value);
$("#volM").oninput=e=>setVolM(+e.target.value);
$("#muteV").onclick=()=>{ unlockAudio(); setVolV(st.ui.volV>0?0:(st.ui.lastVolV||60)); };
$("#muteM").onclick=()=>{ setVolM(st.ui.music.vol>0?0:(st.ui.lastVolM||35)); };
window.onYouTubeIframeAPIReady=()=>{ if(grid) startGridPlayers(); else if(st.cur&&!st.ui.videoHidden&&yvWant) showExerciseVideo(yvWant); ensureMusic(); ensureMusic2(); drawMusic(); };
function loadYTApi(){ const sc=document.createElement("script"); sc.src="https://www.youtube.com/iframe_api"; sc.async=true; document.head.appendChild(sc); }
loadYTApi();
setTimeout(()=>{ if(!apiOk()) loadYTApi(); },8000);

/* nome dell'esercizio intero: se è lungo riduco il carattere */
function fitName(){ const x=$("#exbar .xn"); if(!x) return; const r=x.parentNode, posto=()=>r.clientWidth-r.querySelector(".dots").getBoundingClientRect().width-16; x.style.flexShrink=0; for(let f=18;f>=12;f-=0.5){ x.style.fontSize=f+"px"; if(x.getBoundingClientRect().width<=posto()) return; } x.style.flexShrink=1; }
if(document.fonts&&document.fonts.ready) document.fonts.ready.then(fitName);
window.addEventListener("resize",()=>fitName());
function drawExbar(){ fixExtras();
  const it=item(), e=exOf(it), [,n,lo,hi,rest]=it, ws=workSets(st.cur.exIdx);
  const fatte=setsOf(st.cur.exIdx).filter(x=>!isProva(x)); let dots=""; for(let s=0;s<Math.max(n,fatte.length);s++){ const x=fatte[s]; dots+=`<span class="dot ${x?"done":s===fatte.length?"next":""}" title="Serie ${s+1}">${x?(x.sec!=null?"✓":x.reps):s+1}</span>`; }
  const g=isTimeIt(it)?null:suggested(it[0]), sk=g?wTxt(g.v,g.u):null;
  const list=curList(), tm=isTimeIt(it), adj=adjOf(st.cur.exIdx), onAdj=adjOn(adj);
  const kg=g?(onAdj?(adj.gf!==1?wTxt(latoK(st.cur.exIdx)?Math.round(toKg(g.v,g.u)/5)*2.5:Math.round(toKg(g.v,g.u)*adj.r/adj.gf+adj.cw),"kg"):wTxt(Math.round((g.v*adj.r+fromKg(adj.cw,g.u))*10)/10,g.u)):sk):"—", pros=(()=>{ const l=ws[ws.length-1]; if(tm||!l||ws.length>=n||l.drop||l.sec!=null||(!l.dub&&attS(l)!==attOf(st.cur.exIdx))) return null; const c=coachSet(it,l); return c.p?wTxt(c.p,c.u):null; })(), [kv,ku]=(pros||kg).split(" ");   // a esercizio iniziato vale il consiglio per la serie dopo
  /* solo ripetizioni, recupero e carico: niente altre scritte. "/lato" resta col bilanciere, per non confonderlo coi manubri */
  $("#exbar").innerHTML=`<div class="x1" style="--dw:${Math.max(n,fatte.length)*25-4}px"><span class="xn">${st.cur.exIdx+1}/${list.length} — ${esc(e.n)}</span><span class="dots">${dots}</span></div>
    <div class="x2"><span class="xreps ${tm?"":hi<=12?"r-lo":hi<=15?"r-mid":"r-hi"}">${tm?`${n}×${holdTxt(it)}`:`${lo}–${hi}<small>rep</small>`}</span><span class="xrest" id="xrest"></span><span class="xkg">${tm?"":`${esc(kv)}<small>${esc(ku||"")}${adj.cw<0||latoK(st.cur.exIdx)?"/lato":""}</small>`}</span></div><i class="xbar" id="xbar"></i>`;
  fitName();
  paintRest();
  drawTop();
}
let pickW=false, landOff=null;
const isLand=()=>matchMedia("(orientation: landscape)").matches;
const landKey=()=>st.cur?`${st.cur.exIdx}|${setsOf(st.cur.exIdx).length}`:"";
function drawChips(){
  const pend0=st.cur&&st.cur.pending;
  if(isLand() && st.cur && !pickW && !isTimeIt(item()) && !(pend0&&pend0.need) && landOff!==landKey()) setPickW(true);
  if(pickW && st.cur && !isTimeIt(item()) && !(pend0&&pend0.need)){
    const ei=extraIdx()??st.cur.exIdx, id=curList()[ei][0], {u,c,arr}=withEx(ei,()=>quickWeights(id,"__vals")), ch=$("#chips");
    ch.innerHTML=`<button class="chip unitsw" data-wu="${u==="lb"?"kg":"lb"}" title="Passa a ${u==="lb"?"chili":"libbre"}">${u} ⇄</button>`+arr.map(v=>`<button class="chip ${v===c?"acc":""}" data-w="${v}">${kgTxt(v)}</button>`).join("");
    ch.querySelectorAll("[data-w]").forEach(b=>b.onclick=()=>{ setPickW(false); unlockAudio(); user(`${kgTxt(+b.dataset.w)} ${u}`); nuovoPeso(+b.dataset.w); st.cur.pending=null; logSet({kg:+b.dataset.w,unit:u,unitOk:true,reps:null,rir:null}); });
    ch.querySelector("[data-wu]").onclick=()=>{ (st.cur.unitPref ||= {})[ei]=ch.querySelector("[data-wu]").dataset.wu; save(); drawExbar(); drawChips(); };
    const a=ch.querySelector(".acc"); if(a) ch.scrollLeft=a.offsetLeft-ch.offsetLeft-ch.clientWidth/2+a.offsetWidth/2;
    return;
  }
  drawChips0();
  const pend=st.cur&&st.cur.pending, ch=$("#chips");
  if(pend&&pend.need==="reps") ch.insertAdjacentHTML("afterbegin",`<span class="chip lab">Ripetizioni</span>`);
  if(pend&&pend.need==="rir") ch.insertAdjacentHTML("afterbegin",`<span class="chip lab">RIR</span>`);
}
function drawChips0(){
  const c=$("#chips"), pend=st.cur&&st.cur.pending;
  let html="";
  if(pend && pend.need==="conferma") html=`<button class="chip acc" data-say="sì">✓ Sì</button><button class="chip" data-say="no">No</button>`;
  else if(pend && pend.need==="dropOr2") html=`<button class="chip acc" data-cmd="asDrop">⬇ Drop set</button><button class="chip" data-cmd="as2">Due serie</button>`;
  else if(pend && pend.need==="undoPrev") html= `<button class="chip danger" data-cmd="undoYes">↶ Sì, togli da ${esc(EX[curList()[pend.prev][0]].n)}</button><button class="chip acc" data-cmd="undoNo">No, lascia</button>`;
  else if(pend && pend.need==="unit") html= `<button class="chip acc" data-say="${pend.alt}">Sì, ${wTxt(pend.kg,pend.alt)}</button><button class="chip" data-say="${pend.unit}">No, ${wTxt(pend.kg,pend.unit)}</button><button class="chip" data-say="carrucola">⚙ Carrucola 2:1 (= ${wTxt(Math.round(pend.kg/2*100)/100,pend.unit)})</button><button class="chip" data-say="pacco diverso">🏋 Pacco pesi diverso</button>`;
  else if(pend && pend.need==="rir") html=[0,1,1.5,2,2.5,3,4,5,6].map(v=>`<button class="chip ${v>=RIR_MIN&&v<=RIR_MAX?"acc":""}" data-say="RIR ${v}">RIR ${v%1?`${Math.floor(v)}/${Math.ceil(v)}`:v}</button>`).join("");
  else if(pend && pend.need==="reps"){ const [, ,lo,hi]=item(); for(let v=1;v<=Math.max(30,hi+10);v++) html+=`<button class="chip ${v>=lo&&v<=hi?"acc":""}" data-say="${v} rep">${v}</button>`; }
  else {
    const list=curList(), allDone=list.every((x,k)=>workSets(k).length>=x[1]), it=item();
    html=(isTimeIt(it)?`<button class="chip acc" data-cmd="hold">▶ Avvia ${holdTxt(it)}</button><button class="chip acc" data-cmd="done">✓ Fatto</button>`:"")
      +(()=>{ const ls=setsOf(st.cur.exIdx).slice(-1)[0]; return ls?`<button class="chip" data-cmd="undo">↶ Annulla ${esc(ls.drop?"drop "+ls.drop.map(d=>kgTxt(ls.u==="lb"?d.v:d.kg)).join("→"):(ls.sec!=null?ls.sec+" s":wTxt(valOf(ls),unitOf(ls))+" × "+(ls.reps??"?")))}</button>`:`<button class="chip" data-cmd="undo">↶ Annulla…</button>`; })()
      +(PRESE[it[0]]?`<button class="chip" data-presa="${st.cur.exIdx}">${VARI[it[0]]?"🦵":"✋"} ${esc(presaTxt(st.cur.exIdx))}</button>`:"")
      +((st.cur.undone||[]).length?`<button class="chip" data-cmd="redo">↷ Ripristina</button>`:"")
      +`<button class="chip ${st.cur.nextExtra?"acc":""}" data-cmd="extra">${st.cur.nextExtra?`⭐ Extra su ${esc((EX[curList()[extraIdx()??st.cur.exIdx][0]]||{n:""}).n.split(" ").slice(0,2).join(" "))} ✕`:"＋ Serie extra"}</button>`
      +(isTimeIt(it)?"":`<button class="chip ${st.cur.dropMode?"acc":""}" data-cmd="drop">⬇ Drop set${st.cur.dropMode?" ✓":""}</button>`)
      +(isTimeIt(it)?"":`<button class="chip" data-cmd="unit">⚖ ${prefUnit()==="lb"?"Libbre (lb)":"Chili (kg)"} ⇄</button>`)
      +`<button class="chip" data-cmd="find">🔍 Cerca</button><button class="chip" data-cmd="swap">🔁 Cambia esercizio</button>`
      +`<button class="chip" data-cmd="next">Esercizio successivo →</button>`
      +`<button class="chip" data-cmd="hist">📈 Storico</button><button class="chip" data-studio="">📚 Enciclopedia</button>`
      +`<button class="chip" data-cmd="list">☰ Elenco</button>`
      +`<button class="chip ${allDone?"acc":""}" data-cmd="end">🏁 Fine sessione</button>`;
  }
  c.innerHTML=html;
  if(pend && pend.need==="reps"){ const [, ,lo]=item(), b=c.querySelector(`[data-say="${Math.max(1,lo-3)} rep"]`); c.scrollLeft=b?b.offsetLeft-c.offsetLeft-6:0; } else c.scrollLeft=0;
  $("#msg").placeholder = st.cur && isTimeIt(item()) ? "Scrivi «fatto» o fai una domanda" : "Es. 24 kg 9 rep RIR 2 — o fai una domanda";
  c.querySelectorAll("[data-say]").forEach(b=>b.onclick=()=>onSend(b.dataset.say));
  c.querySelectorAll("[data-cmd]").forEach(b=>b.onclick=()=>{ unlockAudio(); ({unit:toggleUnit,asDrop:()=>{ const P=st.cur.pending; st.cur.pending=null; if(P&&P.pairs) logDrop(P.pairs,""); drawChips(); },
    as2:()=>{ const P=st.cur.pending; st.cur.pending=null; if(P&&P.pairs){ st.cur.lineQ=P.pairs.map(x=>({...x,rir:null})); runLineQ(); } drawChips(); },redo:redoSet,undoYes:()=>undoSet(true),undoNo:()=>{ st.cur.pending=null; save(); sys("Ok, nessuna serie tolta."); drawChips(); },drop:()=>{ st.cur.dropMode=!st.cur.dropMode; save(); if(st.cur.dropMode) bot(`<b>Drop set</b>: scrivi i carichi in ordine con le ripetizioni, per esempio <i>165x3 154x4 143x4 132x4 lb</i>. Lo registro come una sola serie.`); drawChips(); },swap:()=>openSwap(),hold:startHold,done:logTimed,undo:undoSet,extra:()=>{
        if(st.cur.nextExtra){ st.cur.nextExtra=false; save(); return drawChips(); }
        const i=st.cur.exIdx, t=(!setsOf(i).length && i>0) ? i-1 : i;   // esercizio appena iniziato: l'extra va su quello precedente
        st.cur.nextExtra={i:t}; st.cur.pending=null; save();
        const it=curList()[t], nm=EX[it[0]].n, tm=isTimeIt(it);
        if(t!==i) bot(`<b>Serie extra su ${esc(nm)}</b> (esercizio precedente). ${tm?"Scrivi «fatto» quando hai finito.":"Tocca il carico usato, poi ripetizioni e RIR:"}${tm?"":withEx(t,()=>quickWeights(it[0]))}`);
        else sys(`La prossima ${tm?"giro":"serie"} di ${nm} la registro come extra (non conta nelle serie allenanti).`);
        drawChips(); },find:()=>openSwap("",true),next:()=>goEx(st.cur.exIdx+1),hist:showHistoryEx,list:openList,end:finishSession})[b.dataset.cmd](); });
}
function drawChat(){ $("#chat").innerHTML=""; (st.cur.chat||[]).forEach(drawMsg); }

/* altezza reale dello schermo visibile (barre del browser, tastiera, rotazione): la barra dei comandi resta sempre in vista */
function fitApp(){
  const vv=window.visualViewport;
  if(vv && vv.scale>1.02){ checkCbar(); return; }   // zoom: tengo l'altezza della pagina, così la barra non copre il video
  const h=Math.round(vv?vv.height:innerHeight);
  document.documentElement.style.setProperty("--appH",h+"px");
  if(window.scrollY||document.documentElement.scrollTop) window.scrollTo(0,0);
  checkCbar();
}
function checkCbar(){
  const bar=document.querySelector(".cbar"), btn=$("#cbtn"); if(!bar||!btn) return;
  const on=!!st.cur && !$("#workout").hidden; if(!on){ btn.classList.remove("show"); return; }
  const r=bar.getBoundingClientRect(), vh=window.visualViewport?visualViewport.height:innerHeight;
  btn.classList.toggle("show", r.height<4 || r.top>vh-8 || r.bottom<0);
}
["resize","orientationchange","scroll"].forEach(ev=>window.addEventListener(ev,()=>setTimeout(fitApp,60),{passive:true}));
if(window.visualViewport){ visualViewport.addEventListener("resize",()=>setTimeout(fitApp,60)); visualViewport.addEventListener("scroll",()=>setTimeout(checkCbar,60)); }
document.addEventListener("visibilitychange",()=>{ if(!document.hidden) setTimeout(fitApp,150); });
$("#msg").addEventListener("blur",()=>setTimeout(fitApp,300));
setInterval(checkCbar,1500);
$("#cbtn").onclick=()=>{ window.scrollTo(0,0); if(document.activeElement&&document.activeElement.blur) document.activeElement.blur(); fitApp(); const bar=document.querySelector(".cbar"); if(bar) bar.scrollIntoView({block:"end"}); window.scrollTo(0,0); setTimeout(checkCbar,200); };
fitApp();
/* aggiornamento dell'app: svuota la cache e ricarica (dati e chiavi restano) */
async function doUpdate(){
  document.querySelectorAll("#updBtn,#btnUpd").forEach(b=>{ b.classList.add("spin"); b.disabled=true; });
  try{ saveMusicPos(true); }catch(e){}
  try{ const rs=await navigator.serviceWorker?.getRegistrations?.()||[]; await Promise.all(rs.map(r=>r.unregister())); }catch(e){}
  try{ const ks=await caches.keys(); await Promise.all(ks.map(k=>caches.delete(k))); }catch(e){}
  location.replace(location.pathname+"?u="+Date.now());
}
$("#updBtn").onclick=doUpdate; $("#btnUpd").onclick=doUpdate;
/* barra in alto a scomparsa durante l'allenamento: una linguetta sottile la fa riapparire */
let topTimer=null;
function setTop(show,auto){
  document.body.classList.toggle("tophid",!!st.cur && !show);
  clearTimeout(topTimer); if(show && st.cur && auto) topTimer=setTimeout(()=>setTop(false),6000);
}
$("#topGrip").onclick=()=>{ st.ui.topShown=false; save(); setTop(true,true); };
$("#btnTopHide").onclick=()=>{ st.ui.topShown=false; save(); setTop(false); };
document.querySelector("header.top").addEventListener("click",ev=>{ if(document.body.classList.contains("tophid")) return; if(ev.target.closest("button")&&ev.target.id!=="btnTopHide") clearTimeout(topTimer); });
function render(){
  setTop(!st.cur || !!st.ui.topShown);
  if(st.cur){
    $("#home").hidden=true; $("#workout").hidden=false;
    drawTop(); drawVideo(); drawExbar(); drawChat(); drawChips(); drawMusic();
    const tm=st.cur.timer;
    if(tm && tm.end>Date.now()-3*3600e3 && !(tm.hold && tm.end<Date.now())){ tEnd=tm.end; tTot=tm.tot; tOpts={label:tm.label,sideAt:tm.sideAt,hold:tm.hold}; beeped=tEnd<Date.now(); sideBeeped=!!tm.sideAt && (tEnd-Date.now())/1000<=tm.sideAt; $(".t-lab").textContent=tm.label||"Recupero"; $("#timer").hidden=!tm.hold; clearInterval(tInt); if(tEnd>Date.now()) bgStart(); tick(); tInt=setInterval(tick,250); }
    keepAwake();
  } else { $("#workout").hidden=true; $("#home").hidden=false; stopTimer(); drawTop(); drawHome(); }
}

/* ---------------- split preimpostate (con gli esercizi delle tue schede) ---------------- */
const PRESETS = [
 {k:"due", n:"Due sedute al giorno (4 giorni)", d:"G1 Push + Pull, G2 riposo, G3 Gambe + Spalle e braccia, G4 riposo", p:()=>({sessions:{
   "PUSH":[["db_flat",2,6,10,180],["db_incl",2,8,12,150],["cable_fly",2,12,15,90],["lat_raise",3,12,20,90],["rope_pd",3,10,15,90]],
   "PULL":[["lat_pd",2,8,12,150],["cx_seated_row",2,8,12,150,"Presa a barra"],["sa_pd",2,10,15,90],["hammer",3,10,15,90]],
   "LEGS":[["leg_press",2,9,12,180,"Piedi larghi e bassi, bacino incollato"],["db_rdl",2,8,12,180,"RIR 2, straps. Resta tra 8 e 12, non vicino a 20","bil"],["leg_curl",2,10,15,150,"Controlla la discesa"],["leg_ext",2,10,15,90,"Discesa lenta. Punta a 10–15, fino a 20 va bene"],["calf",3,10,20,90,"Pausa di 1–2 s in basso. In alternativa calf alla leg press"]],
   "SPALLE E BRACCIA":[["cable_lat",3,12,20,90],["rev_pec",3,12,20,90],["oh_ext",3,10,15,90],["db_curl",3,10,15,90,"Poi addome, se vuoi: + Esercizio"]]},
   cycle:["PUSH","PULL","REST","LEGS","SPALLE E BRACCIA","REST"],
   quando:{"PUSH":"G1 mattina","PULL":"G1 pomeriggio","LEGS":"G3 mattina","SPALLE E BRACCIA":"G3 pomeriggio"}})},
 {k:"mine", n:"PPL + Upper/Lower (il tuo programma)", d:"5 sedute su 7 giorni", p:()=>clone(BASE_PROGRAM)},
 {k:"fbab", n:"Full Body A/B (la tua scheda precedente)", d:"2–3 sedute a settimana, alternando A e B", p:()=>({sessions:{
   "FULL BODY A":[["leg_press",2,9,12,180],["bb_bench",2,6,10,180],["lat_pd",2,8,12,150],["db_rdl",2,8,12,180],["lat_raise",2,12,20,90],["cable_crunch",2,10,15,90]],
   "FULL BODY B":[["smith_sq",2,8,12,180],["db_incl",2,8,12,150],["cs_row",2,8,12,150],["leg_curl",2,10,15,120],["db_ohp",2,8,12,150],["db_curl",2,10,15,90],["rope_pd",2,10,15,90]]},
   cycle:["FULL BODY A","REST","FULL BODY B","REST"]})},
 {k:"fbabc", n:"Full Body A / B / C", d:"3 sedute a settimana", p:()=>({sessions:{
   "FULL BODY A":[["leg_press",2,9,12,180],["bb_bench",2,6,10,180],["lat_pd",2,8,12,150],["db_rdl",2,8,12,180],["lat_raise",2,12,20,90],["cable_crunch",2,10,15,90]],
   "FULL BODY B":[["smith_sq",2,8,12,180],["db_incl",2,8,12,150],["cs_row",2,8,12,150],["leg_curl",2,10,15,120],["db_ohp",2,8,12,150],["db_curl",2,10,15,90],["rope_pd",2,10,15,90]],
   "FULL BODY C":[["hack_sq",2,9,12,180],["db_flat",2,6,10,180],["cable_row",2,8,12,150],["back_ext",2,10,15,120],["rev_pec",2,12,20,90],["hammer",2,10,15,90],["oh_ext",2,10,15,90]]},
   cycle:["FULL BODY A","REST","FULL BODY B","REST","FULL BODY C","REST","REST"]})},
 {k:"ulfb", n:"Upper / Lower / Full Body", d:"3 sedute a settimana", p:()=>({sessions:{
   "UPPER":clone(BASE_PROGRAM.sessions.UPPER||[]),
   "LOWER":clone(BASE_PROGRAM.sessions.LOWER||[]),
   "FULL BODY":[["hack_sq",2,9,12,180],["db_flat",2,6,10,180],["cable_row",2,8,12,150],["db_ohp",2,8,12,150],["leg_curl",2,10,15,120],["hammer",2,10,15,90]]},
   cycle:["UPPER","REST","LOWER","REST","FULL BODY","REST","REST"]})},
 {k:"pplfb", n:"Push / Pull / Legs / Full Body", d:"4 sedute a settimana", p:()=>({sessions:{
   "PUSH":clone(BASE_PROGRAM.sessions.PUSH||[]),"PULL":clone(BASE_PROGRAM.sessions.PULL||[]),"LEGS":clone(BASE_PROGRAM.sessions.LEGS||[]),
   "FULL BODY":[["hack_sq",2,9,12,180],["bb_bench",2,6,10,180],["cable_row",2,8,12,150],["back_ext",2,10,15,120],["rev_pec",2,12,20,90],["cable_crunch",2,10,15,90]]},
   cycle:["PUSH","PULL","REST","LEGS","FULL BODY","REST","REST"]})},
 {k:"ul4", n:"Upper / Lower (4 giorni)", d:"4 sedute a settimana, due versioni A e B", p:()=>({sessions:{
   "UPPER A":clone(BASE_PROGRAM.sessions.UPPER||[]),
   "LOWER A":clone(BASE_PROGRAM.sessions.LOWER||[]),
   "UPPER B":[["db_flat",2,6,10,180],["cable_row",2,8,12,150],["db_ohp",2,8,12,150],["sa_pd",2,10,15,90],["lat_raise",2,12,20,90],["hammer",2,10,15,90],["oh_ext",2,10,15,90]],
   "LOWER B":[["smith_sq",2,8,12,180],["back_ext",2,10,15,120],["lunge_db",2,8,12,150],["seat_curl",2,10,15,120],["calf",2,10,20,90],["cable_crunch",2,10,15,90]]},
   cycle:["UPPER A","LOWER A","REST","UPPER B","LOWER B","REST","REST"]})},
 {k:"ppl6", n:"Push / Pull / Legs × 2 (6 giorni)", d:"6 sedute a settimana", p:()=>({sessions:{
   "PUSH":clone(BASE_PROGRAM.sessions.PUSH||[]),"PULL":clone(BASE_PROGRAM.sessions.PULL||[]),"LEGS":clone(BASE_PROGRAM.sessions.LEGS||[])},
   cycle:["PUSH","PULL","LEGS","PUSH","PULL","LEGS","REST"]})},
];
function presetHtml(){
  return `<div class="card"><h3>Split pronte</h3><p class="muted" style="margin:0 0 8px">Scegline una come punto di partenza: la carico qui sotto e poi puoi modificarla prima di salvare. Usano gli esercizi delle tue schede.</p>
    ${PRESETS.map(x=>{ const pp=x.p(); return `<div class="pset"><div><b>${esc(x.n)}</b><span class="muted">${esc(x.d)} · ${Object.keys(pp.sessions).map(esc).join(" · ")}</span></div><button type="button" class="mini" data-preset="${x.k}">Usa</button></div>`; }).join("")}</div>`;
}

/* ---------------- editor del programma ---------------- */
let pw=null, pwPick=null;
const clone=o=>JSON.parse(JSON.stringify(o));
function openProgram(){
  if(st.cur) return openSheet("Programma",`<p>Chiudi prima la sessione in corso (🏁 Fine sessione): poi puoi modificare il programma.</p>`);
  pw=clone(st.program||BASE_PROGRAM); pwPick=null; drawProgram();
}
function exGroup(id){ return MUSCLE[id]||(EX[id]&&EX[id].mg)||(EX[id]&&EX[id].like&&MUSCLE[EX[id].like])||"Altri"; }
function drawProgram(keepScroll){
  const sc=$("#sheetBody").scrollTop;
  if(pwPick) return drawPicker();
  const names=Object.keys(pw.sessions);
  const row=(n,x,k)=>{ const e=EX[x[0]]; return `<div class="pr"><div class="pn">${esc(e?e.n:x[0])}<span class="muted"> · ${esc(exGroup(x[0]))}</span></div>
    <div class="pf">${e&&e.kind==="time"?`<label>Giri<input class="inp" inputmode="numeric" data-f="${esc(n)}|${k}|1" value="${x[1]}"></label><label>Secondi<input class="inp" inputmode="numeric" data-f="${esc(n)}|${k}|2" value="${x[2]}"></label>`:`<label>Serie<input class="inp" inputmode="numeric" data-f="${esc(n)}|${k}|1" value="${x[1]}"></label><label>Rep min<input class="inp" inputmode="numeric" data-f="${esc(n)}|${k}|2" value="${x[2]}"></label><label>Rep max<input class="inp" inputmode="numeric" data-f="${esc(n)}|${k}|3" value="${x[3]}"></label>`}<label>Rec. s<input class="inp" inputmode="numeric" data-f="${esc(n)}|${k}|4" value="${x[4]}"></label>
    <span class="pb"><button type="button" class="mini" data-mv="${esc(n)}|${k}|-1" aria-label="Sposta su">↑</button><button type="button" class="mini" data-mv="${esc(n)}|${k}|1" aria-label="Sposta giù">↓</button><button type="button" class="mini" data-rm="${esc(n)}|${k}" aria-label="Togli">✕</button></span></div></div>`; };
  openSheet("Il tuo programma",`
    <p class="muted" style="margin:0 0 10px">Il programma resta salvato su questo telefono (e nel backup, se attivo). ${st.program?"Stai modificando il tuo programma personalizzato.":"Parti dal programma di base: le modifiche valgono solo per te."}</p>
    ${presetHtml()}
    <div class="card"><h3>Divisione della settimana</h3><p class="muted" style="margin:0 0 8px">L'ordine con cui si ripetono le sedute. REST = giorno di riposo.</p>
      <div class="pcyc">${pw.cycle.map((c,k)=>`<span class="pc ${c==="REST"?"rest":""}"><b>${k+1}.</b> ${esc(c)}<button type="button" data-cm="${k}|-1" aria-label="Prima">‹</button><button type="button" data-cm="${k}|1" aria-label="Dopo">›</button><button type="button" data-cx="${k}" aria-label="Togli">✕</button></span>`).join("")}</div>
      <div class="row" style="margin-top:8px"><select class="inp" id="pcAdd">${[...names,"REST"].map(n=>`<option>${esc(n)}</option>`).join("")}</select><button type="button" class="btn" id="pcAddB">+ Aggiungi</button></div></div>
    ${names.map(n=>`<div class="card ps"><div class="ps-h"><input class="inp ps-n" data-rn="${esc(n)}" value="${esc(n)}" aria-label="Nome della seduta"><button type="button" class="mini" data-sdel="${esc(n)}">🗑 Elimina</button></div>
      ${pw.sessions[n].map((x,k)=>row(n,x,k)).join("")||`<p class="muted">Nessun esercizio.</p>`}
      <button type="button" class="btn wide" data-addex="${esc(n)}">+ Aggiungi esercizio</button></div>`).join("")}
    <button type="button" class="btn wide" id="pNewS">+ Nuova seduta</button>
    <p class="muted" id="pMsg" style="min-height:1.2em"></p>
    <div class="row"><button type="button" class="btn acc" id="pSave">Salva programma</button><button type="button" class="btn" id="pCancel">Annulla</button></div>
    <button type="button" class="btn wide ghost" id="pReset" style="margin-top:10px">↺ Torna al programma di base</button>`);
  const B=$("#sheetBody"); if(keepScroll) B.scrollTop=sc;
  const num=(v,d)=>{ const n=parseInt(v,10); return isNaN(n)?d:n; };
  B.querySelectorAll("[data-f]").forEach(i=>i.onchange=()=>{ const [n,k,f]=i.dataset.f.split("|"), x=pw.sessions[n][+k];
    x[+f]=Math.max(f==="4"?0:1,num(i.value,x[+f])); if(x[3]!=null){ if(f==="2"&&x[2]>x[3]) x[3]=x[2]; if(f==="3"&&x[3]<x[2]) x[2]=x[3]; } drawProgram(true); });
  B.querySelectorAll("[data-mv]").forEach(b=>b.onclick=()=>{ const [n,k,d]=b.dataset.mv.split("|"), a=pw.sessions[n], i=+k, j=i+(+d); if(j<0||j>=a.length) return; [a[i],a[j]]=[a[j],a[i]]; drawProgram(true); });
  B.querySelectorAll("[data-rm]").forEach(b=>b.onclick=()=>{ const [n,k]=b.dataset.rm.split("|"); pw.sessions[n].splice(+k,1); drawProgram(true); });
  B.querySelectorAll("[data-cm]").forEach(b=>b.onclick=()=>{ const [k,d]=b.dataset.cm.split("|"), a=pw.cycle, i=+k, j=i+(+d); if(j<0||j>=a.length) return; [a[i],a[j]]=[a[j],a[i]]; drawProgram(true); });
  B.querySelectorAll("[data-cx]").forEach(b=>b.onclick=()=>{ pw.cycle.splice(+b.dataset.cx,1); drawProgram(true); });
  $("#pcAddB").onclick=()=>{ pw.cycle.push($("#pcAdd").value); drawProgram(true); };
  B.querySelectorAll("[data-rn]").forEach(i=>i.onchange=()=>{ const old=i.dataset.rn, nu=i.value.trim().toUpperCase().slice(0,24);
    if(!nu||nu===old) return drawProgram(true);
    if(nu==="REST"||pw.sessions[nu]||EXTRA_SESSIONS.includes(nu)||isOptSess(nu)){ $("#pMsg").textContent=`Il nome «${nu}» è già usato.`; i.value=old; return; }
    pw.sessions=Object.fromEntries(Object.entries(pw.sessions).map(([k,v])=>[k===old?nu:k,v])); pw.cycle=pw.cycle.map(c=>c===old?nu:c); drawProgram(true); });
  B.querySelectorAll("[data-sdel]").forEach(b=>b.onclick=()=>{ const n=b.dataset.sdel;
    if(!b.dataset.armed){ b.dataset.armed=1; b.textContent="Tocca ancora per eliminare"; return; }
    delete pw.sessions[n]; pw.cycle=pw.cycle.filter(c=>c!==n); drawProgram(true); });
  B.querySelectorAll("[data-addex]").forEach(b=>b.onclick=()=>{ pwPick={sess:b.dataset.addex,g:null,q:""}; drawProgram(); });
  B.querySelectorAll("[data-preset]").forEach(b=>b.onclick=()=>{ const x=PRESETS.find(y=>y.k===b.dataset.preset); pw=x.p(); drawProgram(); $("#pMsg").textContent=`Caricata «${x.n}». Controlla e tocca Salva programma.`; setTimeout(()=>{ const m=$("#pMsg"); if(m) m.scrollIntoView({block:"center"}); },50); });
  $("#pNewS").onclick=()=>{ let k=1; while(pw.sessions["SEDUTA "+k]) k++; const n="SEDUTA "+k; pw.sessions[n]=[]; pw.cycle.push(n); drawProgram(true); setTimeout(()=>{ const i=B.querySelector(`[data-rn="${n}"]`); if(i){ i.scrollIntoView({block:"center"}); i.select(); } },50); };
  $("#pCancel").onclick=()=>{ pw=null; closeSheet(); };
  $("#pReset").onclick=e=>{ const b=e.target; if(!b.dataset.armed){ b.dataset.armed=1; b.textContent="Tocca ancora: torni al programma di base"; return; }
    st.program=null; st.progDal=Date.now(); applyProgram(null); recomputeCycle(); save(); syncNow(); pw=null; closeSheet(); render(); };
  $("#pSave").onclick=()=>{
    const empty=Object.keys(pw.sessions).filter(n=>!pw.sessions[n].length);
    if(!Object.keys(pw.sessions).length) return $("#pMsg").textContent="Serve almeno una seduta.";
    if(empty.length) return $("#pMsg").textContent=`Aggiungi almeno un esercizio a: ${empty.join(", ")} (oppure eliminala).`;
    if(!pw.cycle.some(c=>c!=="REST")) return $("#pMsg").textContent="Metti almeno una seduta nella divisione della settimana.";
    const same=JSON.stringify(pw)===JSON.stringify(BASE_PROGRAM);
    st.progDal=Date.now(); st.program=same?null:clone(pw); applyProgram(st.program); recomputeCycle(); save(); syncNow(); pw=null; closeSheet(); render();
  };
}
function drawPicker(){
  const pk=pwPick, ids=Object.keys(EX).filter(id=>EX[id].kind!=="time"||MUSCLE[id]);
  const groups=[...MUSCLE_ORDER, ...new Set(ids.map(exGroup).filter(g=>!MUSCLE_ORDER.includes(g)))];
  const list=pk.q.trim()?exSearch(pk.q,ids.filter(id=>!pk.g||exGroup(id)===pk.g)):ids.filter(id=>!pk.g||exGroup(id)===pk.g).sort((a,b)=>groups.indexOf(exGroup(a))-groups.indexOf(exGroup(b))||EX[a].n.localeCompare(EX[b].n));
  openSheet(`Aggiungi a ${pk.sess}`,`
    <input class="inp" id="pkQ" placeholder="Cerca esercizio…" value="${esc(pk.q)}" autocomplete="off">
    <div class="m-recent" style="margin:8px 0">${["Tutti",...groups].map(g=>`<button type="button" class="vchip ${(pk.g||"Tutti")===g?"on":""}" data-g="${esc(g)}">${esc(g)}</button>`).join("")}</div>
    <div class="pk">${list.map(id=>`<button type="button" class="pk-it" data-id="${id}"><b>${esc(EX[id].n)}</b><span class="muted">${esc(exGroup(id))} · ${EQ_LABEL[EX[id].eq]||"macchina"}${EX[id].v&&EX[id].v.length?" · 🎬 "+EX[id].v.length+" video":""}</span></button>`).join("")||`<p class="muted">Nessun esercizio trovato.</p>`}</div>
    <div class="card"><h3>Non c'è? Crealo</h3>
      <input class="inp" id="pkNew" placeholder="Nome (es. Pullover ai cavi)" value="${esc(pk.q)}" autocomplete="off">
      <div class="row" style="margin-top:6px"><select class="inp" id="pkG">${MUSCLE_ORDER.map(g=>`<option ${g===pk.g?"selected":""}>${g}</option>`).join("")}</select>
      <select class="inp" id="pkE">${Object.entries(EQ_LABEL).map(([k,l])=>`<option value="${k}">${l}</option>`).join("")}</select></div>
      <input class="inp" id="pkVid" placeholder="Link video YouTube (facoltativo)" inputmode="url" autocomplete="off" style="margin-top:6px">
      <a href="https://www.youtube.com/results?search_query=${encodeURIComponent((pk.q||"esercizio")+" tecnica esecuzione")}" target="_blank" rel="noopener" class="muted" style="font-size:12.5px">🔎 Cerca il video su YouTube ↗</a>
      <button type="button" class="btn acc wide" id="pkMake" style="margin-top:6px">Crea e aggiungi</button></div>
    <button type="button" class="btn wide" id="pkBack">← Torna al programma</button>`);
  const B=$("#sheetBody");
  const add=id=>{ const sl=slotOf(id), tm=EX[id].kind==="time"; pw.sessions[pk.sess].push(tm?[id,2,EX[id].sec||45,null,60]:[id,2,sl[2]||8,sl[3]||12,sl[4]||120]); pwPick=null; drawProgram(); setTimeout(()=>{ const c=[...B.querySelectorAll(".ps")].find(x=>x.querySelector(`[data-rn="${pk.sess}"]`)); if(c) c.scrollIntoView({block:"end"}); },50); };
  const qi=$("#pkQ"); qi.oninput=()=>{ pk.q=qi.value; const pos=qi.selectionStart; drawPicker(); const n=$("#pkQ"); n.focus(); n.setSelectionRange(pos,pos); };
  B.querySelectorAll("[data-g]").forEach(b=>b.onclick=()=>{ pk.g=b.dataset.g==="Tutti"?null:b.dataset.g; drawPicker(); });
  B.querySelectorAll("[data-id]").forEach(b=>b.onclick=()=>add(b.dataset.id));
  $("#pkMake").onclick=()=>{ const n=$("#pkNew").value.trim(); if(!n) return $("#pkNew").focus();
    const id=findOrCreateEx(n); const e=EX[id]; if(st.custom[id]){ st.custom[id].mg=$("#pkG").value; st.custom[id].eq=$("#pkE").value; e.mg=st.custom[id].mg; e.eq=st.custom[id].eq; e.s=e.mg; MUSCLE[id]=e.mg; save(); }
    const lv=$("#pkVid").value.trim(); if(lv) addMyVid(id,lv);
    add(id); };
  $("#pkBack").onclick=()=>{ pwPick=null; drawProgram(); };
}

/* ---------------- home e ciclo ---------------- */
/* 29/12/2026: split in prova chiesta dall'utente; si attiva una volta sola, a seduta chiusa. Per tornare indietro: ✏️ Il tuo programma */
function provaSplit(){ if(st.ui.split2912||st.cur) return; st.ui.split2912=true; st.program=PRESETS.find(x=>x.k==="due").p(); st.progDal=Date.now(); applyProgram(st.program); recomputeCycle(); save(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3000); }
const list0Rest=i=>(curList()[i]||[])[4]||120;
const quandoTxt=s=>st.program&&st.program.quando&&st.program.quando[s]||"";
function nextStep(){ return (st.cyclePos+1)%CYCLE.length; }
function drawHome(){
  provaSplit();
  const ni=nextStep(), nx=CYCLE[ni];
  const nextSess = nx==="REST" ? CYCLE[(ni+1)%CYCLE.length] : nx;
  const last=st.history[st.history.length-1];
  const cyc=CYCLE.map((c,k)=>`<span class="${k===ni?"next":k<=st.cyclePos?"done":""}">${c}</span>`).join("");
  const cnt=s=>isClockSess(s)?`${SESSIONS[s].length} video · ⏱ cronometro`:isExtraSess(s)?`${SESSIONS[s].length} esercizi · ~${Math.round(SESSIONS[s].reduce((a,x)=>a+x[1]*(x[2]*(EX[x[0]].sides?2:1)+x[4]),0)/60)} min`:`${SESSIONS[s].length} esercizi · ${SESSIONS[s].reduce((a,x)=>a+x[1],0)} serie`;
  $("#home").innerHTML=`
    <h1>Gym Coach</h1>
    <p class="lead">${last?`Ultima sessione: <b>${last.session}</b> il ${new Date(last.start).toLocaleDateString("it-IT",{weekday:"long",day:"numeric",month:"long"})}.`:"Nessuna sessione registrata finora."}</p>
    <div class="cyc">${cyc}</div>
    ${nx==="REST"?`<div class="card" style="margin:0 0 12px"><h3>Prossimo passaggio: riposo</h3><p class="muted" style="margin:0 0 10px">Se hai già riposato, segnalo e passa a ${nextSess}.</p><button class="btn" id="restDone">Riposo fatto ✓</button></div>`:""}
    <button class="big" data-s="${nextSess}">▶ Inizia ${nextSess}<small>${quandoTxt(nextSess)?quandoTxt(nextSess)+" · ":""}${cnt(nextSess)}${nx==="REST"?" · dopo il riposo":""}</small></button>
    <div class="grid">${Object.keys(SESSIONS).filter(s=>s!==nextSess&&!isExtraSess(s)&&!isOptSess(s)).map(s=>`<button class="sbtn" data-s="${s}"><b>${s}</b><span>${quandoTxt(s)?quandoTxt(s)+" · ":""}${cnt(s)}</span></button>`).join("")}</div>
    <button class="btn wide" id="homeMeals" style="margin-top:8px">🍽 Pasti di oggi · G${Math.round((Date.UTC(new Date().getFullYear(),new Date().getMonth(),new Date().getDate())-Date.UTC(2026,7,22))/864e5)+1}</button>
    <button class="btn wide ghost" id="homeProg" style="margin-top:8px">✏️ ${st.program?"Il tuo programma":"Personalizza il programma"}</button>
    <h3 class="sec">Hai saltato un giorno? <span class="muted">· Full Body del piano precedente, fuori dal ciclo</span></h3>
    <div class="grid">${(typeof OPT_SESSIONS!=="undefined"?OPT_SESSIONS:[]).filter(s=>SESSIONS[s]).map(s=>`<button class="sbtn alt" data-s="${s}"><b>${s}</b><span>${cnt(s)}</span></button>`).join("")}</div>
    <h3 class="sec">Recupero attivo <span class="muted">· fuori dal ciclo</span></h3>
    <div class="grid">${(typeof EXTRA_SESSIONS!=="undefined"?EXTRA_SESSIONS:[]).map(s=>`<button class="sbtn alt" data-s="${s}"><b>${s}</b><span>${cnt(s)}</span></button>`).join("")}</div>
    <button type="button" class="btn wide" data-studio="" style="margin:10px 0">📚 Enciclopedia: gli studi dietro i consigli</button>
    <div class="card"><h3>Come funziona</h3><p class="muted" style="margin:0">Durante ogni esercizio vedi i suoi video. A fine serie scrivi o detta, per esempio <i>24 kg 9 rep RIR 2</i>: registro la serie, ti dico se il carico è giusto, alto o basso, e parte il recupero. Puoi anche fare domande sull'esercizio${st.settings.apiKey?"":" (serve la chiave Gemini gratuita in ⚙)"}.</p></div>`;
  $("#home").querySelectorAll("[data-s]").forEach(b=>b.onclick=()=>startSession(b.dataset.s));
  const ep=$("#homeProg"); if(ep) ep.onclick=()=>openProgram();
  const hm=$("#homeMeals"); if(hm) hm.onclick=()=>openNotes();
  const rd=$("#restDone"); if(rd) rd.onclick=()=>{ st.cyclePos=ni; save(); drawHome(); };
}
function startSession(s){
  unlockAudio();
  st.cur={id:uid(),session:s,start:Date.now(),exIdx:0,vid:0,log:{},chat:[],pending:null,timer:null};
  SESSIONS[s].forEach((x,k)=>{ if(x[6]==="bil"&&BAR_OK.has(x[0])) (st.cur.cw ||= {})[k]=barCw(); iniziaVar(k); });
  save(); render();
  sys(`Sessione ${s} iniziata alle ${new Date().toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"})}`);
  introExercise(); drawChips();
}
/* conferma a scorrimento: il pulsante diventa una barra da trascinare fino in fondo */
function slideConfirm(btn,label,onDone,danger){
  const w=document.createElement("div"); w.className="slide"+(danger?" danger":"");
  w.innerHTML=`<span class="sl-lab">${label}</span><div class="sl-knob" role="slider" aria-label="${label}">➜</div>`;
  btn.replaceWith(w);
  const k=w.querySelector(".sl-knob"); let x0=0,drag=false,max=0,done=false;
  const set=x=>{ k.style.transform=`translateX(${x}px)`; w.style.setProperty("--p",max?x/max:0); };
  k.addEventListener("pointerdown",e=>{ if(done) return; drag=true; x0=e.clientX; max=w.clientWidth-k.offsetWidth-8; k.setPointerCapture(e.pointerId); w.classList.add("on"); });
  k.addEventListener("pointermove",e=>{ if(!drag) return; set(clamp(e.clientX-x0,0,max)); });
  const end=e=>{ if(!drag) return; drag=false; w.classList.remove("on"); const x=clamp(e.clientX-x0,0,max);
    if(x>=max*0.9){ done=true; set(max); w.classList.add("ok"); w.querySelector(".sl-lab").textContent="✓"; setTimeout(onDone,180); }
    else { k.style.transition="transform .2s"; set(0); setTimeout(()=>k.style.transition="",220); } };
  k.addEventListener("pointerup",end); k.addEventListener("pointercancel",end);
}
/* lo stesso esercizio comparso due volte nella seduta diventa uno solo, altrimenti storico e consigli vedrebbero soltanto il primo */
const unisciEx=(L,e)=>{ const o=L.find(x=>x.ex===e.ex); if(o) o.sets.push(...e.sets); else L.push(e); return L; };
function finishSession(){ if(st.cur&&!finishSession.salta) salvaMeta();
  if(!st.cur) return;
  const list=curList();
  const ex=list.map((x,k)=>({ex:x[0],...(x[0]!==origId(k)?{al_posto_di:origId(k)}:{}),sets:(st.cur.log[k]||[]).map(cleanSet)})).filter(e=>e.sets.length).reduce(unisciEx,[]);
  const total=ex.reduce((a,e)=>a+e.sets.filter(s=>!s.extra).length,0), planned=list.reduce((a,x)=>a+x[1],0);
  const clock=isClockSess(st.cur.session);
  if(!ex.length && !clock){
    openSheet("Fine sessione",`<p>Non hai registrato nessuna serie, quindi non c'è niente da salvare.</p><p class="muted">Scarta la sessione: non finisce nell'archivio e cancello anche la sua chat dal backup su GitHub.</p><div class="row"><button class="btn danger" id="discard">🗑 Scarta sessione</button><button class="btn" id="keep">Continua</button></div>`);
    $("#discard").onclick=e=>slideConfirm(e.target,"Scorri per scartare →",()=>{ discardSession(); closeSheet(); render(); },true);
    $("#keep").onclick=closeSheet; return;
  }
  /* un dubbio aperto si chiarisce adesso, non fra due settimane */
  { const D=list.map((x,k)=>k).filter(k=>setsOf(k).some(x=>x.dub)); if(D.length&&!finishSession.salta){
      openSheet("Prima di chiudere",`<p>Un dubbio da chiarire adesso, finché te lo ricordi.</p>${D.map(k=>`<div class="card"><h3>${esc(EX[list[k][0]].n)}</h3>${dubHtml(k)}</div>`).join("")}<button type="button" class="btn wide" id="dubSkip">Non lo so: chiudi lo stesso</button><p class="muted">Se non lo sai, quelle serie restano nello storico ma non contano per consigli e record.</p>`);
      $("#dubSkip").onclick=()=>{ finishSession.salta=true; try{ finishSession(); }finally{ finishSession.salta=false; } }; return; } }
  openSheet("Fine sessione",`${clock?`<p>Tempo dall'apertura: <b>⏱ ${clockTxt(Date.now()-st.cur.start)}</b>${ex.length?` · ${total} video segnati come fatti`:""}.</p>`:`<p>Hai registrato <b>${total}/${planned}</b> ${isExtraSess(st.cur.session)?"giri":"serie allenanti"} in ${ex.length} esercizi.</p>`}<p class="muted">La sessione verrà salvata nell'archivio${isExtraSess(st.cur.session)||isOptSess(st.cur.session)?" (il ciclo PPL non cambia)":" e il ciclo passerà al passaggio successivo"}.</p><div class="row"><button class="btn acc" id="confirmEnd">Salva e chiudi</button><button class="btn" id="keep">Continua ad allenarmi</button></div>
    <div class="card"><h3>Era solo una prova?</h3><p class="muted" style="margin:0 0 10px">Scarta la sessione: non finisce nell'archivio, i carichi consigliati tornano com'erano e cancello anche la sua chat e i suoi dati dal backup su GitHub.</p><button class="btn danger" id="discardAll">🗑 Scarta sessione</button></div>`);
  $("#keep").onclick=closeSheet;
  $("#discardAll").onclick=e=>slideConfirm(e.target,"Scorri per scartare →",()=>{ discardSession(); closeSheet(); render(); },true);
  $("#confirmEnd").onclick=()=>saveEnd();   // conferma diretta: un tocco salva e chiude
  const saveEnd=()=>{
    st.history.push({id:st.cur.id,session:st.cur.session,start:st.cur.start,end:Date.now(),ex,chat:chatPlain(st.cur.chat)});
    st.history.slice(0,-15).forEach(h=>{ if(h.chat && h.chatSynced) delete h.chat; });   // sul telefono restano le chat delle ultime 15 sessioni
    const pos=CYCLE.indexOf(st.cur.session); if(pos>=0) st.cyclePos=pos;
    st.cur=null; save(); syncNow(); closeSheet(); stopTimer();
    try{ wake && wake.release(); }catch(e){}
    render();
  };
}

/* ---------------- fogli: elenco, archivio, impostazioni ---------------- */
function openSheet(title,html){ $("#sheetTitle").textContent=title; $("#sheetBody").innerHTML=html; $("#sheet").hidden=false; }
function closeSheet(){ $("#sheet").hidden=true; }
$("#sheetClose").onclick=closeSheet;
/* 🧠 analisi dell'esercizio: cosa ho guardato e perché scelgo peso, ripetizioni o serie */
function openPlan(id){
  let pl=null; if(st.cur){ const k=curList().findIndex((x,i)=>x[0]===id&&okSets(setsOf(i),varRif(id)).length>=x[1]); if(k>=0) pl=plan(id,curList()[k],setsOf(k)); } pl=pl||plan(id,itOf(id)); if(!pl) return openStudi("scelta");
  const T=pl.T, N={calo:"📉 in calo",stallo:"➖ fermo",crescita:"📈 in crescita",stabile:"stabile",pochi:"poche sedute per giudicare"}, lk=(x,t)=>`<button type="button" class="vchip" data-studio="${x}">📚 ${t}</button>`;
  openSheet(EX[id].n,`<h3 class="sec">Cosa fare</h3><p><b>${esc(pl.tgt)}</b></p><p>${esc(pl.perche)}</p><p class="muted">Forza di riferimento: 1RM stimato <b>${kgTxt(Math.round(pl.e*10)/10)} kg</b>, a metà tra la media (${kgTxt(Math.round(mean(pl.E3)*10)/10)}) e la migliore (${kgTxt(Math.round(Math.max(...pl.E3)*10)/10)}) delle ultime ${pl.win.length===1?"sedute: ce n'è una sola":pl.win.length+" sedute"} (${pl.win.map((x,i)=>`${dateTxt(x.date)}: ${kgTxt(Math.round(pl.E3[i]*10)/10)}`).join(" · ")}).</p>${pl.quando?`<p>Aumenta il peso: <b>${esc(pl.quando)}</b> (+${Math.round(pl.pct*100)}%).</p>`:""}
  <h3 class="sec">Andamento: ${N[T.k]}${T.d!=null?` (${T.d>0?"+":""}${Math.round(T.d*100)}%)`:""}</h3>
  <table class="stt"><thead><tr><th>Data</th><th>Serie</th><th>1RM</th></tr></thead><tbody>${T.R.map(x=>`<tr><td>${dateTxt(x.date)}</td><td>${x.sets.map(y=>`${wTxt(y.pv!=null?y.pv:valOf(y),unitOf(y))}${isBar(y)?"/lato 🏋":isLato(y)?"/lato":""} × ${y.reps}`).join("<br>")}</td><td>${kgTxt(Math.round(x.e*10)/10)}</td></tr>`).join("")}</tbody></table>
  ${pl.avviso?`<p>${esc(pl.avviso)}</p>`:""}${pl.causes.length?`<p><b>Possibili cause, dai tuoi dati:</b></p><ul>${pl.causes.map(c=>`<li>${esc(c)}</li>`).join("")}</ul>`:""}
  <p><b>${esc(pl.W.g)}:</b> ${kgTxt(pl.W.n)} serie a settimana, media degli ultimi 14 giorni${pl.W.ind?` (${kgTxt(pl.W.dir)} dirette e ${kgTxt(pl.W.ind)} indirette, che contano mezza)`:""}. ${lk("volume","Quante serie")}</p>
  <p class="muted xs">Confronto le ultime sedute con le precedenti, senza extra; dei drop set conta il primo scalino. Le soglie sono regole pratiche dell'app.</p>
  <p>${lk("scelta","Scegliere il peso")} ${lk("progressione","Peso o ripetizioni")} ${T.k==="calo"||T.k==="stallo"?lk("stallo","Stallo e calo"):""} ${pl.mode==="rientro"?lk("rientro","Rientro"):""}</p>`);
}
document.addEventListener("click",ev=>{ const b=ev.target.closest("[data-plan]"); if(b){ ev.preventDefault(); openPlan(b.dataset.plan); } });
/* 📚 enciclopedia: voci verificate con fonti */
function openStudi(id){
  const card=x=>`<details class="stu" data-st="${x.id}" ${x.id===id?"open":""}><summary>${esc(x.t)}</summary><p><b>${esc(x.fare)}</b></p><ul>${x.dati.map(d=>`<li>${esc(d)}</li>`).join("")}</ul><p class="muted"><b>Limiti:</b> ${esc(x.limiti)}</p>${x.regola?`<p class="muted"><b>Regola pratica dell'app, non uno studio:</b> ${esc(x.regola)}</p>`:""}<p>${x.l.map(([n,h])=>`<a href="${h}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join(" · ")}</p></details>`;
  openSheet("Enciclopedia",`<input class="inp" id="stQ" placeholder="Cerca: recupero, drop set, proteine…" style="width:100%;margin-bottom:8px">${STUDI.map(card).join("")}<p class="muted xs">Fonti controllate tra il 27 e il 31/12/2026.</p>`);
  const n=t=>t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  $("#stQ").oninput=e=>{ const q=n(e.target.value).split(/\s+/).filter(Boolean); document.querySelectorAll("#sheetBody .stu").forEach(d=>{ const x=STUDI.find(y=>y.id===d.dataset.st), t=n([x.t,x.k,x.fare,...x.dati].join(" ")); d.hidden=!q.every(w=>t.includes(w)); }); };
  if(id){ const d=document.querySelector(`#sheetBody [data-st="${id}"]`); if(d) d.scrollIntoView({block:"start"}); }
}
document.addEventListener("click",ev=>{ const b=ev.target.closest("[data-studio]"); if(b){ ev.preventDefault(); openStudi(b.dataset.studio||null); } });
$("#sheet").onclick=e=>{ if(e.target.id==="sheet") closeSheet(); };

/* carrucola: il carico reale è il numero sul pacco diviso il rapporto (2:1 = metà) */
/* carrucola e attacco: carico reale = (numero sul pacco − peso dell'attacco) ÷ rapporto. La barra appesa nei cavi tirati verso il basso aiuta: va sottratta. */
/* palestra diversa: carico equivalente = carico reale sul pacco × rapporto dell'esercizio (vale finché non lo azzeri) */
const gymF = id => ((st.gymRatio||{})[id])||1;
function adjOf(k){ const id=st.cur&&curList()[k]?curList()[k][0]:null; return {r:((st.cur&&st.cur.rat)||{})[k]||1, cw:((st.cur&&st.cur.cw)||{})[k]||0, gf:latoK(k)?2:id?gymF(id):1}; }
const adjOn = a => a.r>1||!!a.cw||a.gf!==1;
function adjustSet(x,r,cw,gf){ if(x.kg==null||x.sec!=null) return;
  /* drop set: carrucola, bilanciere e palestra valgono per ogni scalino */
  if(x.drop&&x.drop.length){ const lb=x.u==="lb", g=gf==null?(x.gf||1):gf, on=r>1||!!cw||g!==1; if(on){ if(r>1) x.rp=r; else delete x.rp; if(cw) x.cw=cw; else delete x.cw; if(g!==1) x.gf=g; else delete x.gf; } else ["rp","cw","gf"].forEach(k=>delete x[k]);
    x.drop.forEach(d=>{ const o={kg:d.kg,sec:null,...(lb?{u:"lb",v:d.v}:{}),...(d.pv!=null?{pv:d.pv}:{})}; adjustSet(o,r,cw,g); d.kg=o.kg; if(lb) d.v=o.v; if(o.pv!=null) d.pv=o.pv; else delete d.pv; });
    x.kg=x.drop[0].kg; if(lb) x.v=x.drop[0].v; if(x.drop[0].pv!=null) x.pv=x.drop[0].pv; else delete x.pv; return; }
  const u=unitOf(x), pv=x.pv!=null?x.pv:valOf(x); if(gf==null) gf=x.gf||1;
  if(!(r>1)&&!cw&&gf===1){ x.kg=toKg(pv,u); if(u==="lb") x.v=pv; delete x.pv; delete x.rp; delete x.cw; delete x.gf; return; }
  x.pv=pv; if(r>1) x.rp=r; else delete x.rp; if(cw) x.cw=cw; else delete x.cw; if(gf!==1) x.gf=gf; else delete x.gf;
  const k=Math.max(0,(toKg(pv,u)-(cw||0))/(r||1)*gf); x.kg=Math.round(k*100)/100; if(u==="lb") x.v=Math.round(fromKg(k,"lb")*100)/100; delete x.raw; }
function applyRatio(x,r){ adjustSet(x,r,x.cw||0); }
function clearRatio(x){ adjustSet(x,1,x.cw||0); }
function setAdj(k,r,cw){ (st.cur.rat ||= {}); (st.cur.cw ||= {}); if(r>1) st.cur.rat[k]=r; else delete st.cur.rat[k]; if(cw) st.cur.cw[k]=cw; else delete st.cur.cw[k];
  setsOf(k).forEach(x=>adjustSet(x,r,cw,adjOf(k).gf));
  const it=curList()[k], id=it[0];
  if(st.cur.prevSugg && id in st.cur.prevSugg){ const nt=nextTime(it,setsOf(k),(perfsOf(id)[0]||{}).sets); if(nt) st.sugg[id]={kg:nt.kg,...(nt.u==="lb"?{u:"lb",v:nt.v}:{}),txt:nt.txt,date:Date.now()}; }
  riesamina(k); save(); }
function setRatio(k,r){ setAdj(k,r,adjOf(k).cw); }
function openList(edit,flash){
  fixExtras();
  if(!st.cur){ openSheet("Esercizi","<p class='muted'>Inizia una sessione per vedere l'elenco.</p>"); return; }
  const list=curList();
  const setRow=(k,x,j,lab)=>{ const ed=edit&&edit.k===k&&edit.j===j;
    if(ed&&x.sec==null){ const u=unitOf(x), val=x.pv!=null?x.pv:valOf(x);
      return `<div class="lset ed"><span class="sl">${lab}</span><label>${isLato(x)?"Per lato":x.pv!=null?"Pacco":"Carico"}<input class="inp" inputmode="decimal" id="eV" value="${kgTxt(val)}"></label><select class="inp" id="eU"><option ${u==="kg"?"selected":""}>kg</option><option ${u==="lb"?"selected":""}>lb</option></select><label>Rep.<input class="inp" inputmode="numeric" id="eR" value="${x.reps??""}"></label><label>RIR<input class="inp" inputmode="decimal" id="eI" value="${x.rir??""}"></label><button type="button" class="btn acc sm" data-esave="${k}|${j}">Salva</button><button type="button" class="btn sm" data-ecancel>✕</button></div>`; }
    return `<div class="lset"><span class="sl">${lab}</span><span class="sv">${esc(setTxt(x))}</span>${x.sec==null?`<button type="button" class="ib" data-edit="${k}|${j}" aria-label="Modifica">✏️</button>`:""}<button type="button" class="ib" data-mv="${k}|${j}" aria-label="Sposta su un altro esercizio">↕</button><button type="button" class="ib" data-del="${k}|${j}" aria-label="Cancella">🗑</button></div><div class="delq" id="dq${k}_${j}" hidden><span style="flex:1">Cancellare <b>${esc(setTxt(x))}</b> da ${esc(EX[curList()[k][0]].n)}?</span><button type="button" class="btn danger sm" data-dely="${k}|${j}">🗑 Sì</button><button type="button" class="btn sm" data-deln="${k}|${j}">No</button></div>`; };
  const fl=flash?`<div class="flash" id="flash"><span style="flex:1">${flash.txt}</span>${flash.undo?` <button type="button" class="btn sm" id="flUndo">↶ Annulla</button>`:""}</div>`:"";
  openSheet(st.cur.session+" · esercizi", fl+list.map((x,k)=>{ const d=workSets(k).length, full=d>=x[1], ss=setsOf(k), rr=(st.cur.rat||{})[k]||1, tm=isTimeIt(x);
    let n=0;
    return `<div class="liw"><button class="li ${k===st.cur.exIdx?"cur":""} ${full?"done":""}" data-k="${k}"><span class="i">${full?"✓":k+1}</span><span class="nm">${esc(EX[x[0]].n)}</span><span class="rx">${d}/${x[1]} · ${tm?holdTxt(x):`${x[2]}–${x[3]}`}${x[0]!==origId(k)?" · 🔁":""}</span></button>
      <div class="lsets">${ss.map((y,j)=>setRow(k,y,j,y.extra?"extra":String(++n))).join("")}<div class="lacts"><button type="button" class="vchip" data-swk="${k}">🔁 Cambia esercizio${ss.length?" (tiene le serie)":""}</button>${isAddedIdx(k)&&!ss.length?`<button type="button" class="vchip" data-rmk="${k}">✕ Togli</button>`:""}${presaBtn(k)}${!tm&&BAR_OK.has(x[0])?`<button type="button" class="vchip rat ${barMode(k)?"on":""}" data-bar="${k}">🏋 ${barMode(k)?"Bilanciere (kg per lato)":"Manubri"}</button>`:""}${!tm&&(rr>1||!["db","bb","bw","smith","plate"].includes(EX[x[0]].eq||"machine"))?`<button type="button" class="vchip rat ${rr>1?"on":""}" data-rat="${k}">⚙ Carrucola ${rr>1?rr+":1 · carico ÷"+rr:"1:1"}</button><button type="button" class="vchip rat ${adjOf(k).cw?"on":""}" data-cw="${k}">⬇ Attacco ${adjOf(k).cw?"−"+kgTxt(adjOf(k).cw)+" kg":"0"}</button>`:""}${!tm&&!["db","bb","bw"].includes(EX[x[0]].eq||"machine")?`<button type="button" class="vchip rat ${gymF(x[0])!==1?"on":""}" data-gym="${k}">🏋 Palestra ${gymF(x[0])!==1?"×"+kgTxt(gymF(x[0])):"solita"}</button>`:""}</div><div class="cwbox" id="cwBox${k}"></div></div></div>`; }).join("")
    +`<button class="btn wide" id="addFromList" style="margin:10px 0">➕ Aggiungi esercizio</button><button class="btn danger wide" id="endFromList">🏁 Fine sessione</button>`);
  const B=$("#sheetBody"), refresh=()=>{ save(); drawExbar(); drawTop(); drawChips(); fixSync(); };
  B.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{ closeSheet(); goEx(+b.dataset.k); });
  $("#addFromList").onclick=()=>openAddEx();
  B.querySelectorAll("[data-rmk]").forEach(b=>b.onclick=()=>{ if(!b.dataset.armed){ b.dataset.armed=1; b.textContent="Tocca ancora per togliere "+EX[curList()[+b.dataset.rmk][0]].n; b.classList.add("arm"); return; }
    const nm=EX[curList()[+b.dataset.rmk][0]].n; removeAddedEx(+b.dataset.rmk); refresh(); sys(`✕ Tolto dalla sessione: ${nm}.`); openList(null,{txt:`✕ Tolto dalla sessione: <b>${esc(nm)}</b>`}); });
  B.querySelectorAll("[data-swk]").forEach(b=>b.onclick=()=>{ const k=+b.dataset.swk; closeSheet(); if(st.cur.exIdx!==k) goEx(k); openSwap(); });
  B.querySelectorAll("[data-bar]").forEach(b=>b.onclick=()=>{ const k=+b.dataset.bar; setBar(k,!barMode(k)); openList(); });
  B.querySelectorAll("[data-cw]").forEach(b=>b.onclick=()=>{ const k=+b.dataset.cw, box=$("#cwBox"+k);
    box.innerHTML=`<div class="lset ed"><label>kg di pacco per tenere ferma la barra<input class="inp" inputmode="decimal" id="cwV" value="${adjOf(k).cw||""}" placeholder="es. 10"></label><button type="button" class="btn acc sm" id="cwOk">Salva</button><button type="button" class="btn sm" id="cwNo">✕</button></div>`;
    $("#cwV").focus(); $("#cwNo").onclick=()=>{ box.innerHTML=""; };
    $("#cwOk").onclick=()=>{ const v=Math.max(0,fdNum($("#cwV").value)||0), a=adjOf(k); setAdj(k,a.r,v); refresh();
      sys(`⬇ ${EX[curList()[k][0]].n}: attacco ${v?kgTxt(v)+" kg di pacco (sottratti)":"azzerato"}.`); openList(); }; });
  B.querySelectorAll("[data-gym]").forEach(b=>b.onclick=()=>{ const k=+b.dataset.gym, id=curList()[k][0], box=$("#cwBox"+k), f0=gymF(id);
    box.innerHTML=`<div class="lset ed" style="flex-wrap:wrap"><label>Qui sul pacco (kg)<input class="inp" inputmode="decimal" id="gA" value="${f0!==1?"100":""}" placeholder="es. 65"></label><label>≈ nella palestra solita<input class="inp" inputmode="decimal" id="gB" value="${f0!==1?kgTxt(Math.round(f0*1000)/10):""}" placeholder="es. 195"></label><select class="inp" id="gU"><option>kg</option><option ${(lastPerf(id)?.sets||[]).some(s=>s.u==="lb")?"selected":""}>lb</option></select><button type="button" class="btn acc sm" id="gOk">Salva</button><button type="button" class="btn sm" id="gOff">Palestra solita</button></div><p class="muted xs">Scrivi un carico di qui e quanto pesa come sensazione nella palestra solita. Le serie registrate restano col numero del pacco; grafici, record e carico consigliato usano l'equivalente.</p>`;
    const apply=f=>{ (st.gymRatio ||= {}); if(f===1) delete st.gymRatio[id]; else st.gymRatio[id]=f; setAdj(k,adjOf(k).r,adjOf(k).cw); refresh();
      sys(f===1?`🏋 ${EX[id].n}: palestra solita, nessuna conversione.`:`🏋 ${EX[id].n}: 1 kg qui ≈ ${kgTxt(f)} kg della palestra solita. Il carico proposto è già convertito sul pacco di qui.`); openList(); };
    $("#gOk").onclick=()=>{ const A=fdNum($("#gA").value), Bv=fdNum($("#gB").value); if(!(A>0&&Bv>0)) return; apply(Math.round(toKg(Bv,$("#gU").value)/A*1000)/1000); };
    $("#gOff").onclick=()=>apply(1); });
  B.querySelectorAll("[data-rat]").forEach(b=>b.onclick=()=>{ const k=+b.dataset.rat, r=((st.cur.rat||{})[k]||1)>1?1:2; setRatio(k,r); refresh();
    sys(`⚙ ${EX[curList()[k][0]].n}: carrucola ${r}:1${r>1?" — il carico reale è metà del numero sul pacco":""}.`); openList(); });
  B.querySelectorAll("[data-mv]").forEach(b=>b.onclick=()=>{ const [k,j]=b.dataset.mv.split("|").map(Number), x=setsOf(k)[j]; if(!x) return;
    openSheet("Sposta la serie",`<p class="muted" style="margin-top:0">${esc(setTxt(x))} — ora su <b>${esc(EX[curList()[k][0]].n)}</b>. Su quale esercizio va?</p>`+curList().map((y,t)=>t===k?"":`<button class="li" data-mvto="${t}"><span class="i">${t+1}</span><span class="nm">${esc(EX[y[0]].n)}</span><span class="rx">${workSets(t).length}/${y[1]}</span></button>`).join("")+`<button class="btn wide" id="mvBack" style="margin-top:10px">Annulla</button>`);
    $("#mvBack").onclick=()=>openList();
    $("#sheetBody").querySelectorAll("[data-mvto]").forEach(c=>c.onclick=()=>{ const t=+c.dataset.mvto, y=setsOf(k).splice(j,1)[0];
      const dst=setsOf(t); dst.push(y); dst.sort((a,b)=>(a.t||0)-(b.t||0));
      const n=curList()[t][1], ws=dst.filter(z=>!z.extra); if(y.extra && ws.length<n) delete y.extra;
      save(); sys(`↕ Serie spostata: ${setTxt(y)} da ${EX[curList()[k][0]].n} a ${EX[curList()[t][0]].n}.`); drawExbar(); drawTop(); drawChips(); openList(); }); });
  B.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>{ const [k,j]=b.dataset.edit.split("|").map(Number); openList({k,j}); });
  B.querySelectorAll("[data-ecancel]").forEach(b=>b.onclick=()=>openList());
  B.querySelectorAll("[data-esave]").forEach(b=>b.onclick=()=>{ const [k,j]=b.dataset.esave.split("|").map(Number), x=setsOf(k)[j]; if(!x) return;
    const v=fdNum($("#eV").value), u=$("#eU").value, r=parseInt($("#eR").value), ri=fdNum($("#eI").value);
    if(v==null||isNaN(r)){ $("#eV").focus(); return; }
    const rp=x.rp>1?x.rp:0, cw0=x.cw||0; delete x.rp; delete x.pv; delete x.cw; delete x.raw;
    x.kg=toKg(v,u); if(u==="lb"){ x.u="lb"; x.v=v; } else { delete x.u; delete x.v; }
    if(rp||cw0||(x.gf&&x.gf!==1)) adjustSet(x,rp||1,cw0);
    x.reps=r; x.rir=ri; if(ri!=null&&ri%1) x.rt=`${Math.floor(ri)}–${Math.ceil(ri)}`; else delete x.rt;
    refresh(); sys(`✏️ Serie modificata — ${EX[curList()[k][0]].n}: ${setTxt(x)}.`); openList(); });
  const q=(k,j)=>$("#dq"+k+"_"+j);
  B.querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>{ B.querySelectorAll(".delq").forEach(z=>z.hidden=true); const [k,j]=b.dataset.del.split("|"); const z=q(k,j); z.hidden=false; z.scrollIntoView({block:"nearest"}); });
  B.querySelectorAll("[data-deln]").forEach(b=>b.onclick=()=>{ const [k,j]=b.dataset.deln.split("|"); q(k,j).hidden=true; });
  B.querySelectorAll("[data-dely]").forEach(b=>b.onclick=()=>{
    const [k,j]=b.dataset.dely.split("|").map(Number), x=setsOf(k)[j]; if(!x) return; setsOf(k).splice(j,1); renumExtra(k);
    const nm=EX[curList()[k][0]].n; refresh(); sys(`🗑 Serie cancellata — ${nm}: ${setTxt(x)}.`);
    openList(null,{txt:`🗑 Cancellata da <b>${esc(nm)}</b>: ${esc(setTxt(x))}`,undo:()=>{ setsOf(k).splice(j,0,x); renumExtra(k); refresh(); sys(`↶ Ripristinata — ${nm}: ${setTxt(x)}.`); openList(null,{txt:`↶ Ripristinata su <b>${esc(nm)}</b>: ${esc(setTxt(x))}`}); }}); });
  if(flash&&flash.undo) $("#flUndo").onclick=flash.undo;
  $("#endFromList").onclick=()=>{ closeSheet(); finishSession(); };
}
$("#btnList").onclick=openList;

function exportJSON(){ return JSON.stringify({app:"gym-coach",version:1,exported:new Date().toISOString(),...(st.program?{program:st.program}:{}),...(Object.keys(st.myVid).length?{myVid:st.myVid}:{}),cyclePos:st.cyclePos,sugg:st.sugg,custom:st.custom,history:st.history},null,1); }
function exportText(){
  return st.history.map(h=>`${h.session} — ${new Date(h.start).toLocaleDateString("it-IT")}\n`+h.ex.map(e=>`  ${EX[e.ex]?EX[e.ex].n:e.ex}: ${e.sets.map(setLine).join(", ")}`).join("\n")).join("\n\n");
}
function openArchive(openId){
  const hs=[...st.history].reverse();
  const items=hs.length?hs.map(h=>{
    const n=h.ex.reduce((a,e)=>a+e.sets.filter(s=>!s.extra).length,0), dur=Math.round((h.end-h.start)/60000);
    return `<details class="hs" ${h.id===openId?"open":""}><summary><span><b>${h.session}</b> <span class="muted">${new Date(h.start).toLocaleDateString("it-IT",{weekday:"short",day:"2-digit",month:"2-digit",year:"2-digit"})}</span></span><span class="muted">${isClockSess(h.session)?`⏱ ${clockTxt(h.end-h.start)}`:`${n} ${isExtraSess(h.session)?"giri":"serie"} · ${h.imported?"importata":dur+" min"}`}</span></summary>
      <div class="det">${h.ex.map((e,ei)=>{ const cab=EX[e.ex]&&EX[e.ex].kind!=="time"&&e.sets.some(s=>s.kg!=null)&&(e.sets.some(s=>s.pv!=null&&!isBar(s)&&!isLato(s))||!["db","bb","bw","smith","plate"].includes(EX[e.ex].eq||"machine")), on=e.sets.some(s=>s.rp>1), cw=(e.sets.find(s=>s.cw)||{}).cw||0;
        return `<div><b>${esc(EX[e.ex]?EX[e.ex].n:e.ex)}</b>${e.al_posto_di?` <span>(al posto di ${esc(EX[e.al_posto_di]?EX[e.al_posto_di].n:e.al_posto_di)})</span>`:""}${e.sets.map(s=>`<br><span class="${s.extra?"xs":""}">${esc(setLine(s))}</span>`).join("")}${PRESE[e.ex]?`<br><button type="button" class="vchip" data-presa="${h.id}|${ei}">${VARI[e.ex]?"🦵 "+VARI[e.ex]:"✋ Presa"}</button>`:""}${cab?`<br><button type="button" class="vchip rat ${on?"on":""}" data-arat="${h.id}|${ei}">⚙ Carrucola ${on?"2:1 · carico ÷2":"1:1"}</button> <button type="button" class="vchip rat ${cw?"on":""}" data-acw="${h.id}|${ei}">⬇ Attacco ${cw?"−"+kgTxt(cw)+" kg":"0"}</button><span id="acwBox${h.id}_${ei}"></span>`:""}</div>`; }).join("")}
      <div class="row">${h.chat&&h.chat.length?`<button class="btn" data-chat="${h.id}">💬 Vedi chat</button>`:""}<button class="btn danger" data-del="${h.id}">Elimina sessione</button></div></div></details>`;
  }).join(""):`<p class="muted">Ancora nessuna sessione archiviata.</p>`;
  openSheet("Archivio",`${items}
    <div class="card"><h3>Backup</h3><p class="muted" style="margin:0 0 10px">${st.settings.ghToken?`Backup automatico su GitHub attivo (${esc(st.settings.ghRepo)}): serie, master per esercizio e chat di ogni sessione. ${esc(syncStatus())}`:"I dati sono salvati solo su questo telefono: attiva il backup automatico in ⚙ oppure esporta ogni tanto un file."}</p>
    <div class="row"><button class="btn" id="exFile">⬇ Esporta file</button><button class="btn" id="exCopy">📋 Copia testo</button><label class="btn" style="display:inline-block">⬆ Importa file<input type="file" id="imFile" accept="application/json,.json" hidden></label></div><p class="muted" id="exMsg"></p></div>`);
  $("#sheetBody").querySelectorAll("[data-chat]").forEach(b=>b.onclick=()=>openChat(b.dataset.chat));
  // carrucola anche sulle sessioni già salvate: il carico reale diventa metà del numero sul pacco
  $("#sheetBody").querySelectorAll("[data-arat]").forEach(b=>b.onclick=()=>{ const [hid,ei]=b.dataset.arat.split("|"), h=st.history.find(x=>String(x.id)===hid); if(!h) return; const e=h.ex[+ei]; if(!e) return;
    const on=e.sets.some(s=>s.rp>1); e.sets.forEach(s=>{ if(s.kg==null||s.sec!=null) return; on?clearRatio(s):applyRatio(s,2); });
    recomputeSugg(e.ex); save(); syncNow(true); openArchive(h.id); });
  $("#sheetBody").querySelectorAll("[data-acw]").forEach(b=>b.onclick=()=>{ const [hid,ei]=b.dataset.acw.split("|"), h=st.history.find(x=>String(x.id)===hid); if(!h) return; const e=h.ex[+ei]; if(!e) return;
    const box=$(`#acwBox${hid}_${ei}`); box.innerHTML=`<span class="lset ed"><label>kg di pacco per tenere ferma la barra<input class="inp" inputmode="decimal" id="acwV" value="${(e.sets.find(s=>s.cw)||{}).cw||""}" placeholder="es. 10"></label><button type="button" class="btn acc sm" id="acwOk">Salva</button></span>`;
    $("#acwOk").onclick=()=>{ const v=Math.max(0,fdNum($("#acwV").value)||0); e.sets.forEach(s=>{ if(s.kg==null||s.sec!=null) return; adjustSet(s,s.rp||1,v); }); recomputeSugg(e.ex); save(); syncNow(true); openArchive(h.id); }; });
  $("#sheetBody").querySelectorAll("[data-del]").forEach(b=>b.onclick=e=>slideConfirm(e.currentTarget,"Scorri per eliminare →",()=>{ deleteSession(b.dataset.del); openArchive(); },true));
  $("#exFile").onclick=()=>{ const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([exportJSON()],{type:"application/json"})); a.download=`gym-coach-${new Date().toISOString().slice(0,10)}.json`; a.click(); };
  $("#exCopy").onclick=async()=>{ try{ await navigator.clipboard.writeText(exportText()||"Nessuna sessione."); $("#exMsg").textContent="Copiato negli appunti."; }catch(e){ $("#exMsg").textContent="Copia non riuscita su questo browser."; } };
  $("#imFile").onchange=async e=>{
    const f=e.target.files[0]; if(!f) return;
    try{ const j=JSON.parse(await f.text()); if(!Array.isArray(j.history)) throw 0;
      const ids=new Set(st.history.map(h=>h.id)); let added=0;
      j.history.forEach(h=>{ if(!ids.has(h.id)){ st.history.push(h); added++; } });
      st.history.sort((a,b)=>a.start-b.start);
      mergeSugg(j.sugg);
      mergeCustom(j.custom); mergeNotes(j.exNotes);
      if(j.program && !st.program && !st.cur){ st.program=j.program; applyProgram(st.program); }
      if(j.myVid) Object.entries(j.myVid).forEach(([k,v])=>{ if(!st.myVid[k]){ st.myVid[k]=v; applyMyVid(k); } });
      const last=st.history[st.history.length-1];
      if(added && last && last.imported && j.history.some(h=>h.id===last.id)) recomputeCycle();
      else if(typeof j.cyclePos==="number" && st.cyclePos<0) st.cyclePos=j.cyclePos;
      save(); syncNow(); if(!st.cur) drawHome(); openArchive(); $("#exMsg").textContent=`Importate ${added} sessioni.`;
    }catch(err){ $("#exMsg").textContent="File non valido."; }
  };
}
$("#btnArchive").onclick=openArchive;

function openSettings(){
  const s=st.settings;
  openSheet("Impostazioni",`
    <label class="f" for="sProv">Coach AI per le domande libere</label>
    <select class="inp" id="sProv"><option value="gemini" ${s.provider!=="openrouter"?"selected":""}>Gemini (Google) — consigliato</option><option value="openrouter" ${s.provider==="openrouter"?"selected":""}>OpenRouter — solo modelli gratuiti</option><option value="groq" ${s.provider==="groq"?"selected":""}>Groq — gratuito e velocissimo</option></select>
    <p class="muted">Se il primo non risponde, l'app prova da sola gli altri (quelli di cui hai inserito la chiave).</p>
    <label class="f" for="sThink">Risposte del coach Gemini</label>
    <select class="inp" id="sThink"><option value="minimal" ${s.think==="minimal"?"selected":""}>Lampo (ragionamento minimo, le più rapide)</option><option value="low" ${!["minimal","medium"].includes(s.think)?"selected":""}>Veloci (consigliato in palestra)</option><option value="medium" ${s.think==="medium"?"selected":""}>Più ragionate (più lente)</option></select>
    <label class="f" for="sKey">Chiave API Gemini (gratuita)</label>
    <input class="inp" id="sKey" type="password" value="${esc(s.apiKey)}" placeholder="Incolla qui la chiave" autocomplete="off">
    <p class="muted">Creala gratis su <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. Resta salvata solo su questo telefono. Senza chiave registro solo le serie scritte in modo chiaro.</p>
    <label class="f" for="sModel">Modello Gemini</label>
    <input class="inp" id="sModel" value="${esc(s.model)}">
    <div class="row" style="margin-top:8px"><button class="btn" id="sTest">Prova la chiave</button><span class="muted" id="sTestMsg"></span></div>
    <label class="f" for="sOrKey">Chiave OpenRouter (usata solo con i modelli gratuiti)</label>
    <input class="inp" id="sOrKey" type="password" value="${esc(s.orKey)}" placeholder="sk-or-…" autocomplete="off">
    <p class="muted">Creala su <a href="https://openrouter.ai/keys" target="_blank" rel="noopener">openrouter.ai/keys</a>. I modelli che finiscono con <b>:free</b> sono gratuiti: 50 domande al giorno, oppure 1.000 al giorno dopo una ricarica una tantum di 10 $.</p>
    <label class="f" for="sUsda">Chiave USDA (facoltativa)</label>
    <input class="inp" id="sUsda" type="password" value="${esc(s.usdaKey||"")}" placeholder="vuota = DEMO_KEY (30 ricerche/ora)" autocomplete="off">
    <p class="muted">Per cercare online gli alimenti senza scheda. Gratis su <a href="https://fdc.nal.usda.gov/api-key-signup" target="_blank" rel="noopener">fdc.nal.usda.gov/api-key-signup</a> (1.000 ricerche/ora).</p>
    <label class="f" for="sOrModel">Modello OpenRouter (solo gratuiti, finiscono con :free)</label>
    <input class="inp" id="sOrModel" value="${esc(s.orModel)}">
    <div class="row" style="margin-top:8px"><button class="btn" id="sOrTest">Prova OpenRouter</button><span class="muted" id="sOrMsg"></span></div>
    <label class="f" for="sGroqKey">Chiave Groq (gratuita, consigliata per la chat)</label>
    <input class="inp" id="sGroqKey" type="password" value="${esc(s.groqKey||"")}" placeholder="gsk_…" autocomplete="off">
    <p class="muted">Creala su <a href="https://console.groq.com/keys" target="_blank" rel="noopener">console.groq.com/keys</a>. È la più veloce: con questa chiave la chat capisce quello che scrivi in 1–2 s. Resta salvata solo su questo telefono.</p>
    <label class="f" for="sGroqModel">Modello Groq</label>
    <input class="inp" id="sGroqModel" value="${esc(s.groqModel||"openai/gpt-oss-120b")}">
    <div class="row" style="margin-top:8px"><button class="btn" id="sGroqTest">Prova Groq</button><span class="muted" id="sGroqMsg"></span></div>
    <label class="f" for="sUnit">Unità predefinita (se non la scrivi e non c'è storico)</label>
    <select class="inp" id="sUnit"><option value="kg" ${s.defUnit!=="lb"?"selected":""}>Chili (kg)</option><option value="lb" ${s.defUnit==="lb"?"selected":""}>Libbre (lb)</option></select>
    <label class="f">Incremento minimo di carico — il salto più piccolo disponibile in palestra</label>
    <div class="inc inc3"><span></span><b class="muted">kg</b><b class="muted">lb</b>${Object.entries(EQ_LABEL).map(([k,l])=>`<span>${l[0].toUpperCase()+l.slice(1)} <span class="muted">(${LOAD_MODE[k]})</span></span><input class="inp" inputmode="decimal" data-inc="${k}" value="${kgTxt(s.inc[k])}"><input class="inp" inputmode="decimal" data-inclb="${k}" value="${kgTxt(s.incLb[k])}">`).join("")}</div>
    <label class="f">Peso medio della barra — per confrontare bilanciere e manubri nei Progressi</label>
    <div class="inc"><span>Bilanciere (kg)</span><input class="inp" id="sBar" inputmode="decimal" value="${kgTxt(s.barKg??18)}"><span>Barra Smith (kg)</span><input class="inp" id="sSmith" inputmode="decimal" value="${kgTxt(s.smithKg??15)}"></div>
    <button class="btn acc wide" id="sSave">Salva</button>
    <div class="card"><h3>Programma di allenamento</h3><p class="muted" style="margin:0 0 8px">${st.program?"Stai usando un programma <b>personalizzato</b>.":"Stai usando il programma di base."} Puoi cambiare esercizi, serie, ripetizioni, recuperi e la divisione della settimana.</p><button class="btn wide" id="sProg">✏️ Modifica programma</button></div>
    <div class="card"><h3>Timer di recupero</h3><label><input type="checkbox" id="sBg" ${st.ui.bgSound===true?"checked":""}> Anche il suono, fuori dall'app (interrompe la musica)</label><p class="muted" style="margin:6px 0 8px">A fine recupero, se sei fuori dall'app, arriva una notifica con vibrazione. La musica non si ferma.</p><button class="btn" id="sBgTest">Prova (15 secondi)</button> <button class="btn" data-notif="1">🔔 Notifica</button></div>
    <div class="card"><h3>Ciclo</h3><p class="muted" style="margin:0 0 8px">Ultimo passaggio completato: <b>${st.cyclePos>=0?CYCLE[st.cyclePos]:"nessuno"}</b>. Correggilo se serve:</p>
      <select class="inp" id="sCycle"><option value="-1">Nessuno (si riparte da ${CYCLE[0]})</option>${CYCLE.map((c,k)=>`<option value="${k}" ${k===st.cyclePos?"selected":""}>${k+1}. ${c}</option>`).join("")}</select></div>
    <div class="card"><h3>Backup automatico su GitHub</h3>
      <p class="muted" style="margin:0 0 6px">15 secondi dopo ogni serie e a fine esercizio aggiorno <b>master.json</b> e <b>master.md</b> (dati organizzati per esercizio) nel tuo repository privato.</p>
      <label class="f" for="sGhRepo">Repository (utente/nome)</label>
      <input class="inp" id="sGhRepo" value="${esc(s.ghRepo)}" autocomplete="off">
      <label class="f" for="sGhTok">Token GitHub (Contents: read and write)</label>
      <input class="inp" id="sGhTok" type="password" value="${esc(s.ghToken)}" placeholder="github_pat_…" autocomplete="off">
      <div class="row" style="margin-top:10px"><button class="btn" id="sGhNow">☁ Backup ora</button><button class="btn" id="sCtrl">🔎 Controlla i dati</button></div>
      <p class="muted" id="sGhMsg">${syncStatus()}</p></div>
    <div class="card"><h3>Aggiornamenti</h3><p class="muted" style="margin:0 0 10px">Versione dell'app: <b>${APP_VERSION}</b>. Se non vedi le ultime novità, tocca qui: i tuoi dati e le chiavi restano salvati.</p><button class="btn" id="sUpdate">⟳ Aggiorna l'app</button></div>
    <details class="adv"><summary>Opzioni avanzate</summary>
      <div class="card"><h3>Azzera l'app su questo telefono</h3><p class="muted" style="margin:0 0 10px">Cancella archivio, impostazioni, chiavi e token da questo telefono. Il backup su GitHub non viene toccato. Per confermare scrivi <b>CANCELLA</b>.</p>
      <div class="m-form"><input class="inp" id="sWipeTxt" placeholder="CANCELLA" autocomplete="off" autocapitalize="characters"><button class="btn danger" id="sWipe" disabled>Azzera</button></div></div>
    </details>`);
  const collect=()=>{ if($("#sUsda")) s.usdaKey=$("#sUsda").value.replace(/[\s"'`]/g,""); s.ghToken=$("#sGhTok").value.trim(); s.ghRepo=$("#sGhRepo").value.trim().replace(/^https?:\/\/github.com\//,"").replace(/\/$/,""); s.apiKey=$("#sKey").value.replace(/[\s"'`]/g,""); s.model=$("#sModel").value.trim()||"gemini-3.8-flash"; s.provider=$("#sProv").value; s.think=$("#sThink").value; s.orKey=$("#sOrKey").value.replace(/[\s"'`]/g,""); s.orModel=$("#sOrModel").value.trim(); if(!/:free$/.test(s.orModel)||/kimi|moonshot/i.test(s.orModel)) s.orModel="z-ai/glm-5.3:free"; s.groqKey=$("#sGroqKey").value.replace(/[\s"'`]/g,""); s.groqModel=$("#sGroqModel").value.trim()||"openai/gpt-oss-120b";
    document.querySelectorAll("[data-inc]").forEach(i=>{ const v=parseFloat(i.value.replace(",",".")); if(v>0) s.inc[i.dataset.inc]=v; });
    document.querySelectorAll("[data-inclb]").forEach(i=>{ const v=parseFloat(i.value.replace(",",".")); if(v>0) s.incLb[i.dataset.inclb]=v; });
    s.defUnit=$("#sUnit").value;
    { const b=parseFloat($("#sBar").value.replace(",",".")), m=parseFloat($("#sSmith").value.replace(",",".")); if(b>=0) s.barKg=b; if(m>=0) s.smithKg=m; }
    st.cyclePos=+$("#sCycle").value; save(); };
  $("#sSave").onclick=()=>{ collect(); closeSheet(); render(); if(st.settings.ghToken) syncNow(); };
  $("#sProg").onclick=()=>{ collect(); openProgram(); };
  $("#sGhNow").onclick=async()=>{ collect(); $("#sGhMsg").textContent="Backup in corso…"; await syncNow(); $("#sGhMsg").textContent=syncStatus(); };
  $("#sCtrl").onclick=()=>{ collect(); openControllo(); };
  $("#sTest").onclick=async()=>{ collect(); $("#sTestMsg").textContent="Provo…";
    const k=s.apiKey;
    if(k.length<20){ $("#sTestMsg").textContent=`La chiave sembra incompleta (${k.length} caratteri): copiala di nuovo da AI Studio con il pulsante di copia.`; return; }
    let msg="", only404=true;
    for(const model of [...new Set([s.model,"gemini-3.8-flash","gemini-flash-latest","gemini-2.5-flash"])]){
      try{ const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":k},body:JSON.stringify({contents:[{role:"user",parts:[{text:"Rispondi solo: ok"}]}]})});
        if(r.ok){ if(model!==s.model && only404){ s.model=model; $("#sModel").value=model; save(); } $("#sTestMsg").textContent=`✓ La chiave funziona (${model}${only404?"":`; ${s.model} era sovraccarico, l'app lo riproverà`})`; return; }
        const j=await r.json().catch(()=>({})); msg=`Errore ${r.status}: ${(j.error&&j.error.message)||"risposta non valida"}`;
        if(r.status>=500) msg=`La chiave è valida ✓ ma i server di Google sono sovraccarichi in questo momento (errore ${r.status}). Riprova tra qualche minuto: durante l'allenamento l'app ritenta da sola.`;
        if(r.status>=500) only404=false;
        if(r.status!==404 && r.status<500) break;
      }catch(e){ msg="Nessuna connessione"; break; }
    }
    $("#sTestMsg").textContent=msg;
  };
  $("#sUpdate").onclick=()=>{ collect(); $("#sUpdate").textContent="Aggiorno…"; doUpdate(); };
  $("#sBg").onchange=e=>{ st.ui.bgSound=e.target.checked; save(); if(!e.target.checked) bgStop(); };
  $("#sBgTest").onclick=()=>{ unlockAudio(); startTimer(15,{label:"Prova"}); $("#sBgTest").textContent="Esci ora: avviso tra 15 secondi"; };
  $("#sGroqTest").onclick=async()=>{ collect(); $("#sGroqMsg").textContent="Provo…"; const r=await callGroq("Rispondi solo con: ok","test"); $("#sGroqMsg").textContent=r.out?`✓ Funziona (${r.by})`:r.err; };
  $("#sOrTest").onclick=async()=>{ collect(); $("#sOrMsg").textContent="Provo…"; const r=await callOpenRouter("Rispondi in JSON {\"ok\":true}","test"); $("#sOrMsg").textContent=r.out?`✓ Funziona (${r.by})`:r.err; };
  $("#sWipeTxt").oninput=e=>{ $("#sWipe").disabled = e.target.value.trim().toUpperCase()!=="CANCELLA"; };
  $("#sWipe").onclick=()=>{ if($("#sWipeTxt").value.trim().toUpperCase()!=="CANCELLA") return; localStorage.removeItem(LS); localStorage.removeItem(GC_ROTTO); COPIE.svuota().catch(()=>{}); SP.ids=new Set(); SP.testo=null; SP.remotoOk=false; st=defState(); closeSheet(); render(); };
}
$("#btnSettings").onclick=openSettings;

/* ---------------- foto di un macchinario ---------------- */
async function shrinkImage(file,max=1024){
  const url=URL.createObjectURL(file);
  try{
    const im=await new Promise((ok,ko)=>{ const i=new Image(); i.onload=()=>ok(i); i.onerror=ko; i.src=url; });
    const k=Math.min(1,max/Math.max(im.naturalWidth,im.naturalHeight)), c=document.createElement("canvas");
    c.width=Math.round(im.naturalWidth*k); c.height=Math.round(im.naturalHeight*k);
    c.getContext("2d").drawImage(im,0,0,c.width,c.height);
    const dataUrl=c.toDataURL("image/jpeg",0.8);
    return {mime:"image/jpeg",data:dataUrl.split(",")[1],dataUrl};
  } finally { URL.revokeObjectURL(url); }
}
$("#btnPhoto").onclick=()=>{
  if(!st.cur) return;
  if(!aiReady()){ bot("Per leggere le foto serve una chiave gratuita (Gemini, Groq o OpenRouter) in ⚙ Impostazioni."); return; }
  unlockAudio(); $("#photoIn").value=""; $("#photoIn").click();
};
$("#photoIn").onchange=async e=>{
  const f=e.target.files[0]; if(!f) return;
  let img; try{ img=await shrinkImage(f); }catch(err){ bot("Non riesco a leggere questa foto: prova a scattarne un'altra."); return; }
  const scritto=$("#msg").value.trim(), q=scritto || `Questo macchinario va bene per ${EX[item()[0]].n}? Come lo regolo e come leggo il carico?`;
  $("#msg").value="";
  addMsg("user","📷 "+q);
  const d=document.createElement("div"); d.className="msg user photo"; d.innerHTML=`<img src="${img.dataUrl}" alt="Foto inviata">`; $("#chat").appendChild(d); $("#chat").scrollTop=1e9;
  const foto={mime:img.mime,data:img.data};
  /* domanda sulla foto → risponde il coach; tutto il resto passa dall'interprete, che può modificare le serie */
  if(!scritto||isQuestion(scritto)) askAI(q,foto); else interpreta(q,foto);
};

/* ---------------- composer e dettatura ---------------- */
$("#msg").addEventListener("focus",()=>document.body.classList.add("kbd"));
$("#msg").addEventListener("blur",()=>setTimeout(()=>document.body.classList.remove("kbd"),150));
/* barra di scrittura a scomparsa: si apre col tasto ⌨ accanto ai comandi */
function setComposer(open){ st.ui.composer=!!open; save(); $("#composer").hidden=!open; $("#btnKbd").classList.toggle("on",!!open); $("#btnKbd").textContent=open?"✕":"⌨"; }
$("#btnKbd").onclick=()=>setComposer(!st.ui.composer);
function setPickW(on){ pickW=!!on; const b=$("#btnW"); b.classList.toggle("on",pickW); b.textContent=pickW?"✕":"🏋"; b.setAttribute("aria-label",pickW?"Chiudi i pesi e torna ai comandi":"Registra una serie: carico, ripetizioni, RIR"); }
$("#btnW").onclick=()=>{ if(!st.cur) return; if(st.cur.pending&&st.cur.pending.need){ nuovoPeso(null); st.cur.pending=null; save(); } if(pickW) landOff=landKey(); else landOff=null; setPickW(!pickW); drawChips(); };
matchMedia("(orientation: landscape)").addEventListener("change",()=>{ landOff=null; if(!isLand()&&pickW) setPickW(false); if(st.cur) drawChips(); });
setComposer(!!st.ui.composer);
/* banda verticale tra musica e video: sceglie la larghezza del riquadro musica */
function applyMW(){ const col=$("#mCol"); if(col) col.style.maxWidth=st.ui.mw&&!st.ui.videoHidden?"none":"";   // la colonna non deve limitare la larghezza scelta
  ["#mTile","#mTile2"].forEach(q=>{ const t=$(q); if(!t) return; if(st.ui.mw && !st.ui.videoHidden){ t.style.width=st.ui.mw+"px"; t.style.maxWidth="none"; } else { t.style.width=""; t.style.maxWidth=""; } }); }
(function(){
  const hd=$("#mresize"); let x0=0,w0=0,drag=false,raf=0,want=0;
  hd.addEventListener("pointerdown",e=>{ if(st.ui.videoHidden) return; drag=true; x0=e.clientX; w0=$("#mTile").getBoundingClientRect().width; hd.setPointerCapture(e.pointerId); hd.classList.add("on"); document.body.classList.add("resizing"); e.preventDefault(); });
  hd.addEventListener("pointermove",e=>{ if(!drag) return; const maxW=Math.round(document.querySelector(".stage").getBoundingClientRect().width*0.8);
    want=Math.max(56,Math.min(maxW,Math.round(w0+e.clientX-x0))); if(!raf) raf=requestAnimationFrame(()=>{ raf=0; st.ui.mw=want; applyMW(); }); });
  const end=()=>{ if(!drag) return; drag=false; hd.classList.remove("on"); document.body.classList.remove("resizing"); if(want){ st.ui.mw=want; save(); } };
  hd.addEventListener("pointerup",end); hd.addEventListener("pointercancel",end);
  hd.addEventListener("dblclick",()=>{ st.ui.mw=null; save(); applyMW(); });
  applyMW();
})();
/* banda trascinabile sotto i video: sceglie l'altezza dello spazio video */
function applyVH(){ const sg=document.querySelector(".stage"); if(!sg) return; if(st.ui.vh && !st.ui.videoHidden) sg.style.setProperty("--fh",st.ui.vh+"px"); else sg.style.removeProperty("--fh"); }
(function(){
  const hd=$("#vresize"); let y0=0,h0=0,drag=false,raf=0,want=0;
  const maxH=()=>Math.round(innerHeight*0.72), minH=80;
  hd.addEventListener("pointerdown",e=>{ if(st.ui.videoHidden) return; drag=true; y0=e.clientY; h0=document.querySelector(".stage .frame").getBoundingClientRect().height; hd.setPointerCapture(e.pointerId); hd.classList.add("on"); document.body.classList.add("resizing"); e.preventDefault(); });
  hd.addEventListener("pointermove",e=>{ if(!drag) return; want=Math.max(minH,Math.min(maxH(),Math.round(h0+e.clientY-y0)));
    if(!raf) raf=requestAnimationFrame(()=>{ raf=0; st.ui.vh=want; applyVH(); }); });
  const end=()=>{ if(!drag) return; drag=false; hd.classList.remove("on"); document.body.classList.remove("resizing"); if(want){ st.ui.vh=want; save(); } };
  hd.addEventListener("pointerup",end); hd.addEventListener("pointercancel",end);
  hd.addEventListener("dblclick",()=>{ st.ui.vh=null; save(); applyVH(); });
})();
let micStop=null;   // ferma la dettatura in corso (senza inviare) se si preme Invia a mano
const msgFit=()=>{ const m=$("#msg"); m.style.height="auto"; m.style.height=Math.min(m.scrollHeight,140)+"px"; };
$("#composer").onsubmit=e=>{ e.preventDefault(); if(micStop) micStop(); const v=$("#msg").value; $("#msg").value=""; msgFit(); onSend(v); };
/* Invio = a capo (più serie, una per riga); ➤ invia; da tastiera fisica Ctrl/⌘+Invio invia */
$("#msg").addEventListener("input",msgFit);
$("#msg").addEventListener("keydown",e=>{ if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){ e.preventDefault(); $("#composer").requestSubmit(); } });
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
if(SR){
  /* Dettatura: resta in ascolto anche nelle pause finché non tocchi di nuovo 🎤 (allora invia).
     Se il browser chiude da solo il riconoscimento dopo un silenzio, lo riapro e continuo il testo. */
  const mic=$("#btnMic"), box=$("#msg"); mic.hidden=false;
  let rec=null, active=false, kept="", finals=[], interim="", started=0, ph="";
  const join=()=>[kept,...finals,interim].map(x=>x.trim()).filter(Boolean).join(" ");
  const show=()=>{ box.value=join(); };
  const finish=send=>{ active=false; micStop=null; mic.classList.remove("on"); box.placeholder=ph;
    const v=send?join():""; kept=""; finals=[]; interim="";
    if(rec){ try{ rec.onend=null; rec.stop(); }catch(e){} rec=null; }
    if(send){ box.value=""; if(v) onSend(v); } };
  const listen=()=>{
    rec=new SR(); rec.lang="it-IT"; rec.interimResults=true; rec.continuous=true; rec.maxAlternatives=1;
    rec.onresult=ev=>{ interim="";
      for(let k=ev.resultIndex;k<ev.results.length;k++){ const r=ev.results[k], t=r[0].transcript.trim(); if(!t) continue;
        if(r.isFinal){ const last=finals[finals.length-1];
          // su Android ogni risultato può ripetere il precedente: sostituisco invece di accodare
          if(last && t.toLowerCase().startsWith(last.toLowerCase())) finals[finals.length-1]=t; else if(t!==last) finals.push(t); }
        else interim=t; }
      show(); };
    rec.onerror=ev=>{ if(ev.error==="not-allowed"||ev.error==="service-not-allowed"){ finish(false); sys("Il microfono non è autorizzato per questa pagina."); } };
    rec.onend=()=>{ if(!active) return;
      kept=join(); finals=[]; interim="";
      if(Date.now()-started>180000) return finish(true);   // tetto di sicurezza: 3 minuti
      try{ listen(); }catch(e){ finish(true); } };
    rec.start();
  };
  mic.onclick=()=>{
    unlockAudio();
    if(active) return finish(true);
    active=true; started=Date.now(); kept=box.value.trim(); finals=[]; interim="";
    ph=box.placeholder; box.placeholder="Ti ascolto… tocca 🎤 quando hai finito";
    mic.classList.add("on"); micStop=()=>finish(false);
    try{ listen(); }catch(e){ finish(false); }
  };
}

if("serviceWorker" in navigator && location.protocol==="https:") navigator.serviceWorker.register("sw.js").catch(()=>{});
/* ---------------- chat salvata con la sessione ---------------- */
function chatPlain(chat){
  const dec=t=>t.replace(/<div class="qw"[\s\S]*?<\/div>/g,"").replace(/<br\s*\/?>/g,"\n").replace(/<\/t[dh]>\s*<t[dh][^>]*>/g," | ").replace(/<tr[^>]*>/g,"\n| ").replace(/<\/tr>/g," |").replace(/<li[^>]*>/g,"\n- ").replace(/<\/(div|table|ul|ol)>/g,"\n").replace(/<div class="(ih|is[^"]*|iw)"[^>]*>/g,"\n### ").replace(/<[^>]+>/g,"").replace(/\n{3,}/g,"\n\n").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,"&");
  return (chat||[]).filter(m=>m.cls!=="typing").map(m=>({who:m.who,t:m.t||null,text:m.who==="user"?m.text:dec(m.text)}));
}
function asciiSess(s){ return s.normalize("NFD").replace(/[\u0300-\u036f]/g,""); }
function chatPath(h){ return `chat/${new Date(h.start).toISOString().slice(0,10)}_${asciiSess(h.session)}_${h.id}.md`; }
function chatMd(h){
  const hm=t=>t?new Date(t).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"}):"";
  let t=`# ${h.session} — ${new Date(h.start).toLocaleDateString("it-IT",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}\n\nInizio ${hm(h.start)}${h.end?` · fine ${hm(h.end)}`:" · in corso"}\n\n`;
  for(const m of h.chat||[]){
    if(m.who==="sys"){ t+=`*${hm(m.t)} · ${m.text}*\n\n`; continue; }
    t+=`**${hm(m.t)} · ${m.who==="user"?"Tu":"Coach"}:** ${m.text.replace(/\n/g,"  \n")}\n\n`;
  }
  return t;
}
function openChat(id){
  const h=st.history.find(x=>x.id===id); if(!h) return;
  const body=h.chat&&h.chat.length ? h.chat.map(m=>`<div class="msg ${m.who}" style="max-width:100%;margin-bottom:6px">${esc(m.text).replace(/\n/g,"<br>")}</div>`).join("")
    : `<p class="muted">La chat di questa sessione non è più sul telefono${st.settings.ghToken?": la trovi su GitHub nella cartella chat del repository dei dati.":"."}</p>`;
  openSheet(`Chat ${h.session} · ${dateTxt(h.start)}`,`<div style="display:flex;flex-direction:column">${body}</div>`);
}

/* ---------------- ricerca esercizi (nome italiano / inglese / uso comune, muscolo, attrezzo; tollera refusi) ---------------- */
const sN=t=>String(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
const sSt=w=>w.length>=5?w.replace(/(es|s|[aeio])$/,""):w;
const sPh=t=>String(t||"").split(";").map(sN).filter(Boolean);
const EQ_SYN={db:"manubri manubrio dumbbell dumbbells db",bb:"bilanciere barbell bb",cable:"cavo cavi cable cables",machine:"macchina machine",plate:"dischi macchina plate",bw:"corpo libero bodyweight"};
/* alternative consigliate che non sono (ancora) nell'elenco: cercabili anche loro; si creano quando le scegli */
let VX=null; function exVirt(){ if(VX) return VX; VX={}; const have=new Set(Object.values(EX).map(e=>exKey(e.n))); Object.entries(typeof ALT!=="undefined"?ALT:{}).forEach(([o,L])=>L.forEach(([a,why])=>{ const k=exKey(a); if(EX[a]||have.has(k)||exSameId(a)||!EX[o]||EX[o].kind==="time") return; have.add(k); VX[a]={n:a,s:"",like:o,virt:1,g:exGroup(o)}; })); return VX; }
const exE=id=>EX[id]||exVirt()[id]||{n:id,s:""}, exG=id=>EX[id]?exGroup(id):(exVirt()[id]||{}).g||"Altri";
const exPick=id=>EX[id]?id:findOrCreateEx(id,false,exE(id).like);
function exSearch(q,ids,mg){ const nq=sN(q), S=[]; const mw=id=>sPh(MUSCLE_SYN[exG(id)]||exG(id)), m2=id=>sPh(EX_MUS2[id]||"");
  if(mg) ids=ids.filter(id=>exG(id)===mg); if(!nq) return ids.slice();
  const pm=x=>x===nq||(x.length>=4&&sSt(x)===sSt(nq))||(nq.length>=4&&x.startsWith(nq));
  const all=[...Object.values(MUSCLE_SYN),...Object.values(EX_MUS2)].flatMap(sPh);
  if(all.some(pm)){ /* ha scritto un muscolo: prima chi lo allena come principale */
    ids.forEach(id=>{ const r=mw(id).some(pm)?0:m2(id).some(pm)?1:sN(exE(id).n).startsWith(nq)?2:9; if(r<9) S.push([r,id]); }); }
  if(!S.length){ const tk=nq.split(" ").filter(w=>!/^(di|del|dei|della|al|ai|alla|allo|alle|con|per|il|la|lo|le|i|a|da|in|su|sul|sulla|the|with|on|un|una|e)$/.test(w)), jq=nq.replace(/ /g,""); if(!tk.length) tk.push(nq);
    for(const fuzzy of [false,true]){ if(S.length) break;
      ids.forEach(id=>{ const e=exE(id), nm=sN(e.n), ph=[nm,...sPh(EX_SYN[id]||"")], W=ph.join(" ").split(" "), X=[...W,...(EQ_SYN[e.eq]||"").split(" "),...mw(id).join(" ").split(" "),...m2(id).join(" ").split(" "),...sN(e.s).split(" ")];
        const hit=(w,L)=>L.some(x=>x&&(x.startsWith(w)||(w.length>=5&&x.startsWith(sSt(w)))||(fuzzy&&w.length>=4&&x[0]===w[0]&&mdLev(x.slice(0,Math.max(w.length,x.length<=w.length+1?x.length:w.length)),w)<=(w.length>=7?2:1))));
        const r=ph.includes(nq)?0:nm.startsWith(nq)?1:ph.some(x=>x.startsWith(nq))?2:tk.every(w=>hit(w,W))?3:jq.length>=4&&ph.some(x=>x.replace(/ /g,"").includes(jq))?4:tk.every(w=>hit(w,X))?5:9; if(r<9) S.push([r,id]); }); } }
  return S.sort((a,b)=>a[0]-b[0]).map(x=>x[1]); }
/* barra di ricerca + muscoli; con campo vuoto mostra il contenuto normale della schermata */
const srHtml=(q="")=>`<div class="srbar"><input class="inp" id="srQ" type="search" enterkeyhint="search" placeholder="🔍 Cerca: nome o muscolo" value="${esc(q)}" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="srm">${MUSCLE_ORDER.map(g=>`<button type="button" class="vchip" data-srm="${g}">${g}</button>`).join("")}</div></div><div id="srRes"></div>`;
function srBind(ids,pick,create,first){ let mg=null; const Q=$("#srQ"), R=$("#srRes"), D=$("#srDef"), B=$("#sheetBody");
  const draw=()=>{ const q=Q.value.trim(), on=!!(q||mg); D.hidden=on; if(!on){ R.innerHTML=""; return; }
    let L=exSearch(q,ids,mg); if(first&&!q) L=[...L.filter(first),...L.filter(x=>!first(x))];
    R.innerHTML=(L.map(id=>`<button type="button" class="li" data-sr="${esc(id)}"><span class="nm">${esc(exE(id).n)}</span><span class="rx">${esc(exG(id))}${exE(id).eq?` · ${esc(EQ_LABEL[exE(id).eq]||"")}`:""}</span></button>`).join("")||`<p class="muted">Nessun esercizio trovato.</p>`)+(q.length>=3&&!exSameId(q)?`<button type="button" class="btn wide" id="srNew" style="margin-top:8px">➕ Crea “${esc(q)}”</button>`:"");
    R.querySelectorAll("[data-sr]").forEach(b=>b.onclick=()=>{ closeSheet(); pick(exPick(b.dataset.sr)); }); if($("#srNew")) $("#srNew").onclick=()=>{ closeSheet(); create(q); }; };
  Q.oninput=draw; Q.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); Q.blur(); } };
  B.querySelectorAll("[data-srm]").forEach(b=>b.onclick=()=>{ mg=mg===b.dataset.srm?null:b.dataset.srm; B.querySelectorAll("[data-srm]").forEach(x=>x.classList.toggle("on",x.dataset.srm===mg)); draw(); });
  draw(); }

/* ---------------- cambio esercizio ---------------- */
/* esercizio in più nella sessione: si aggiunge in fondo, non sostituisce nessuno */
function addExToSession(id){ id=EX_ALIAS[id]&&EX[EX_ALIAS[id]]?EX_ALIAS[id]:id; if(!EX[id]) return;
  if(BAR_OF[id]&&!inProg(id)){ addExToSession(BAR_OF[id]); setBar(st.cur.exIdx,true); return; }
  let tpl=null; Object.values(SESSIONS).some(L=>L.some(x=>{ if(x[0]===id){ tpl=x; return true; } }));
  const row=tpl?[id,...tpl.slice(1)]:(EX[id].kind==="time"?[id,2,30,30,60]:[id,2,8,12,120]);
  (st.cur.added ||= []).push(row); const k=curList().length-1; iniziaVar(k); save();
  sys(`➕ Aggiunto: ${EX[id].n} (${row[1]} serie · ${row[2]}–${row[3]}). Gli altri esercizi restano.`); goEx(k); drawExbar(); drawTop(); drawChips(); }
function removeAddedEx(k){ const b=SESSIONS[st.cur.session].length, j=k-b; if(j<0||(st.cur.log[k]||[]).length) return;
  st.cur.added.splice(j,1); const L=st.cur.log; for(let t=k;t<L.length;t++) L[t]=L[t+1]; L.length=Math.max(0,L.length-1);
  if(st.cur.subs){ const s={}; Object.entries(st.cur.subs).forEach(([x,v])=>{ x=+x; if(x<k) s[x]=v; else if(x>k) s[x-1]=v; }); st.cur.subs=s; }
  if(st.cur.exIdx>=k) st.cur.exIdx=Math.max(0,st.cur.exIdx-1); save(); }
function openAddEx(){
  if(!st.cur) return; const have=new Set(curList().map(x=>x[0]));
  const groups={}; Object.entries(EX).forEach(([id,e])=>{ if(EX_ALIAS[id]||have.has(id)) return;
    const where=Object.keys(SESSIONS).filter(s=>SESSIONS[s].some(x=>x[0]===id)); const g=st.custom[id]?"I tuoi esercizi":(where[0]||"Altri"); (groups[g] ||= []).push([id,e,where]); });
  openSheet("Aggiungi esercizio",`${srHtml()}<div id="srDef">${Object.entries(groups).map(([g,arr])=>`<h3 class="sec" style="margin:14px 2px 6px">${esc(g)}</h3>`+arr.map(([id,e,where])=>`<button class="li" data-ad="${id}"><span class="nm">${esc(e.n)}</span><span class="rx">${esc(where.join(" · "))}</span></button>`).join("")).join("")}</div>`);
  srBind([...Object.values(groups).flat().map(x=>x[0]),...Object.keys(exVirt()).filter(a=>!EX[a]&&!exSameId(a))],addExToSession,n=>addExToSession(findOrCreateEx(n,false)));
  $("#sheetBody").querySelectorAll("[data-ad]").forEach(b=>b.onclick=()=>{ closeSheet(); addExToSession(b.dataset.ad); });
}
function openSwap(prefill="",focus=false){
  if(!st.cur) return;
  const k=st.cur.exIdx, orig=origId(k), cur=item()[0], timed=isTimeIt(item());
  const groups={}; Object.entries(EX).forEach(([id,e])=>{ if(id===cur || (e.kind==="time")!==timed) return;
    if(EX_ALIAS[id]) return;
    const where=Object.keys(SESSIONS).filter(s=>SESSIONS[s].some(x=>x[0]===id)); const g=st.custom[id]?"I tuoi esercizi":(where[0]||"Altri"); (groups[g] ||= []).push([id,e,where]); });
  openSheet("Cambia esercizio",`
    <p class="muted" style="margin:0 0 8px">Al posto di <b>${esc(EX[cur].n)}</b></p>
    ${srHtml(prefill)}<div id="srDef">
    ${cur!==orig?`<button class="btn wide" id="swBack" style="margin:0 0 12px">↩ Torna a ${esc(EX[orig].n)}</button>`:""}
    ${altHtml(orig,cur)}
    ${Object.entries(groups).map(([g,arr])=>`<h3 class="sec" style="margin:14px 2px 6px">${esc(g)}</h3>`+arr.map(([id,e,where])=>`<button class="li" data-sw="${id}"><span class="nm">${esc(e.n)}</span><span class="rx">${esc(where.join(" · "))}</span></button>`).join("")).join("")}
    <button class="btn wide" id="swAdd" style="margin:14px 0 8px">➕ Aggiungi invece un esercizio in più</button>
    <form id="rnForm" class="m-form" style="margin-bottom:6px"><input class="inp" id="rnName" placeholder="Rinomina ${esc(EX[cur].n)}" value=""><button class="btn">✏️ Rinomina</button></form>
</div>`);
  srBind([...Object.values(groups).flat().map(x=>x[0]),...(timed?[]:Object.keys(exVirt()).filter(a=>!exSameId(a)))],swapTo,n=>swapTo(findOrCreateEx(n,timed)),id=>exG(id)===exGroup(cur));
  if(focus) $("#srQ").focus();
  $("#swAdd").onclick=()=>openAddEx();
  $("#sheetBody").querySelectorAll("[data-sw]").forEach(b=>b.onclick=()=>{ closeSheet(); swapTo(b.dataset.sw); });
  $("#sheetBody").querySelectorAll("[data-alt]").forEach(b=>b.onclick=()=>{ closeSheet(); const a=b.dataset.alt; swapTo(EX[a]?a:findOrCreateEx(a,false,orig)); });
  const back=$("#swBack"); if(back) back.onclick=()=>{ closeSheet(); swapTo(orig); };
  $("#rnForm").onsubmit=e=>{ e.preventDefault(); const n=$("#rnName").value.trim(); if(!n) return; const o=exSameId(n);
    if(o&&o!==cur){ if(!st.custom[cur]||st.custom[o]&&EX[o].kind==="time"){ closeSheet(); return bot(`<b>${esc(EX[o].n)}</b> esiste già con il suo storico. Per passare a quello usa 🔍 Cerca.`); }
      const w=EX[cur].n; mergeExInto(cur,o); recomputeSugg(o); save(); closeSheet(); sys(`Uniti: ${w} → ${EX[o].n} (un solo storico)`); drawVideo(); drawExbar(); drawTop(); return; }
    const was=EX[cur].n; renameEx(cur,n); closeSheet(); sys(`Rinominato: ${was} → ${EX[cur].n} (stesso storico)`); drawVideo(); drawExbar(); drawTop(); };
}
function altHtml(orig,cur){
  const list=(typeof ALT!=="undefined"&&ALT[orig])||[]; if(!list.length) return "";
  return `<h3 class="sec" style="margin:4px 2px 6px">Alternative consigliate · stesso muscolo e stesso stimolo</h3>`+
    list.map(([a,why])=>[EX[a]?a:exSameId(a)||a,why]).filter(([a],i,L)=>a!==cur&&a!==orig&&L.findIndex(x=>x[0]===a)===i).map(([a,why])=>`<button class="li alt" data-alt="${esc(a)}"><span class="nm"><b>${esc(EX[a]?EX[a].n:a)}</b><br><span class="rx">${esc(why)}</span></span><span class="rx">${EX[a]&&EX[a].v.length?"▶ video":""}</span></button>`).join("");
}
/* nome normalizzato: minuscole, senza accenti, plurali inglesi semplici ("extensions" = "extension") */
const exKey = n => String(n).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\(.*?\)/g," ").replace(/[^a-z0-9]+/g," ").trim().split(" ").map(w=>w.length>3?w.replace(/(es|s)$/,""):w).join(" ");
/* stesso esercizio scritto in un altro modo (lingua, ordine delle parole, preposizioni, plurali) → id già esistente */
const sameKey=n=>String(n).toLowerCase().replace(/high[\s-]*to[\s-]*low/g,"hightolow").replace(/low[\s-]*to[\s-]*high/g,"lowtohigh").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim().split(" ").filter(w=>w&&!/^(di|del|dei|al|ai|alla|alle|allo|con|su|da|in|il|la|lo|le|i|a|l|the|with|on)$/.test(w)).map(w=>w.length>3?w.replace(/(es|s)$/,""):w).sort().join(" ");
let SAME=null;
function exSameId(name){ if(!SAME){ SAME={}; Object.entries(EX_SAME).forEach(([id,t])=>t.split(";").forEach(n=>{ SAME[sameKey(n)]=id; })); }
  const k=sameKey(name); if(!k) return null; const al=id=>EX_ALIAS[id]&&EX[EX_ALIAS[id]]?EX_ALIAS[id]:id;
  const own=Object.keys(EX).find(id=>!st.custom[id]&&(sameKey(EX[id].n)===k||(EX[id].n0&&sameKey(EX[id].n0)===k))); if(own) return al(own);
  if(SAME[k]&&EX[SAME[k]]) return SAME[k];
  const cu=Object.keys(st.custom).find(id=>EX[id]&&(sameKey(EX[id].n)===k||(EX[id].n0&&sameKey(EX[id].n0)===k))); return cu||null; }
function findOrCreateEx(name,timed,like){ const sm=exSameId(name); if(sm&&(EX[sm].kind==="time")===!!timed) return sm;
  const low=name.toLowerCase().trim(), key=exKey(name);
  const hit=Object.entries(EX).find(([,e])=>e.n.toLowerCase()===low) || Object.entries(EX).find(([id,e])=>!st.custom[id]&&exKey(e.n)===key) || Object.entries(EX).find(([,e])=>e.n.toLowerCase().includes(low)&&low.length>=5);
  if(hit) return hit[0];
  const id="cx_"+low.normalize("NFD").replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"").slice(0,30);
  const eqGuess=/manubr/i.test(name)?"db":/bilancier|smith|multipower|\bez\b/i.test(name)?"bb":/cav|carrucol|corda|pulley|face pull/i.test(name)?"cable":/dischi|hack|pendulum|t-bar|leg press|pressa/i.test(name)?"plate":/piegament|nordic|sissy|trazioni|iperestensioni|dip\b/i.test(name)?"machine":"machine";
  const twoStacks=/croci.*cav|cavi incrociat|crossover|cross-cable|cavi.*(croci|incroc)/i.test(name);
  const e={n:name.charAt(0).toUpperCase()+name.slice(1),s:like&&EX[like]?`Alternativa a ${EX[like].n}`:"Esercizio personalizzato",eq:eqGuess,...(like?{like}:{}),...(twoStacks?{lm:"per lato (un pacco per lato)"}:{}),cue:"Esecuzione controllata, range di movimento completo.",v:[],...(timed?{kind:"time",sec:item()[2]}:{})};
  st.custom[id]=e; EX[id]=e; save(); return id;
}
/* esercizi doppioni: il pulley basso è lo stesso Seated row dell'utente (stesso storico) */
const EX_ALIAS={cable_row:"cx_seated_row",seat_calf:"calf"};
function swapTo(id){ id=EX_ALIAS[id]&&EX[EX_ALIAS[id]]?EX_ALIAS[id]:id;
  const k=st.cur.exIdx, orig=origId(k), prev=item()[0];
  if(BAR_OF[id]&&!inProg(id)){ swapTo(BAR_OF[id]); setBar(k,true); return; }   // variante col bilanciere: stesso esercizio, cambia solo l'attrezzo
  if(prev===id) return; if(barMode(k)) delete st.cur.cw[k]; if(st.cur.att) delete st.cur.att[k];
  st.cur.subs ||= {};
  if(id===orig) delete st.cur.subs[k]; else st.cur.subs[k]=id; iniziaVar(k);
  const moved=(st.cur.log[k]||[]).length;
  st.cur.vid=0; st.cur.pending=null; save();
  sys(`Cambio esercizio: ${EX[prev].n} → ${EX[id].n}`);
  if(moved) bot(`Le ${moved} serie già registrate restano in questo slot e verranno salvate come <b>${esc(EX[id].n)}</b>. Se non va bene, usa <b>Annulla</b>.`);
  drawVideo(); drawExbar(); introExercise(); drawChips();
}

/* ---------------- serie rimasta senza RIR ----------------
   Regola sua (2/1/2027): RIR non detto = RIR 0. Se passa alla serie dopo, cambia esercizio o chiude, la serie si registra da sola con RIR 0 (ra:1) e i tasti servono solo per cambiarlo.
   Solo se cambia peso subito dopo (1 minuto, 2 e mezzo con lo stesso peso) è una correzione: la lascio fuori, lo dico, e un tasto la rimette */
function salvaMeta(Q){ const P=Q||(st.cur&&st.cur.pending); if(!P||P.need!=="rir"||P.kg==null||P.reps==null) return false; if(!Q) st.cur.pending=null; const k=P.k??extraIdx()??st.cur.exIdx, it=curList()[k]; if(!it||isTimeIt(it)) return false;
  const sets=setsOf(k), x={kg:toKg(P.kg,P.unit),...(P.unit==="lb"?{u:"lb",v:P.kg}:{}),reps:P.reps,rir:0,ra:1,t:P.t||Date.now(),...(workSets(k).length>=it[1]?{extra:true}:{}),...attCampi(it[0],attOf(k))}, a=adjOf(k); if(adjOn(a)) adjustSet(x,a.r,a.cw,a.gf);
  sets.push(x); st.cur.undone=[]; save(); bot(`✓ <b>${esc(EX[it[0]].n)}</b>: registrata ${esc(setWB(x))} × ${x.reps}, <b>RIR 0</b> in automatico.${rirBtn(x)}`); try{ prCheck(it[0],x,k); }catch(e){} save(); drawExbar(); drawTop(); return true; }
const rirBtn=x=>`<div class="qact"><span class="muted">Era diverso?</span>${[1,1.5,2,2.5,3,4].map(v=>`<button type="button" class="qa" data-rirs="${x.t}|${v}">${rirTxt(v)}</button>`).join("")}</div>`;
function nuovoPeso(kg){ const P=st.cur&&st.cur.pending; if(!P||P.need!=="rir"||P.kg==null||P.reps==null) return; const dt=Date.now()-(P.t||0);
  if(dt>(kg===P.kg?15e4:6e4)) return salvaMeta(); st.cur.meta={...P,k:extraIdx()??st.cur.exIdx}; st.cur.pending=null; save();
  bot(`<span class="muted">${wTxt(P.kg,P.unit)} × ${P.reps} non è registrata: l'hai cambiata prima di dirmi il RIR.</span><div class="qact"><button type="button" class="qa" data-metasi="1">Era una serie vera: registrala</button></div>`); }
const senzaRir=()=>curList().flatMap((y,k)=>isTimeIt(y)?[]:setsOf(k).filter(x=>x.reps&&x.ra).map(x=>({k,x})));
function mettiRir(t,v){ const z=senzaRir().find(o=>String(o.x.t)===String(t)); if(!z) return bot("Il RIR di quella serie è già stato scelto."); const {k,x}=z, id=curList()[k][0]; x.rir=v; delete x.ra; delete x.pr; if(v%1) x.rt=`${Math.floor(v)}–${Math.ceil(v)}`; let pr=""; try{ pr=prCheck(id,x,k)||""; }catch(e){} fixSugg(k); save(); drawExbar(); drawTop(); drawChips(); fixSync(); bot(`${pr}✓ ${esc(EX[id].n)}: ${esc(setTxt0(x))}`); }
document.addEventListener("click",ev=>{ const a=ev.target.closest("[data-rirs]"), m=ev.target.closest("[data-metasi]"); if(!st.cur||!a&&!m) return; ev.preventDefault(); if(a){ const [t,v]=a.dataset.rirs.split("|"); return mettiRir(t,+v); } const Q=st.cur.meta; if(!Q) return bot("Quella serie è già a posto."); st.cur.meta=null; salvaMeta(Q); });

/* ---------------- ❓ dubbi: un numero che non torna con la volta prima si chiarisce subito, con un tocco ----------------
   Soglie provate sulle sue 62 sedute: 1RM stimato oltre +35% o sotto −40%  (sotto: solo alla prima serie) → 14 domande su 346 esercizi. La serie è già registrata; finché non risponde resta fuori da consigli e record */
const DUB_SU=1.35, DUB_GIU=0.6;
function dubRif(k,x){ const id=curList()[k][0], a=x.att&&!x.as?x.att:"", ok=y=>countsInStats(y)&&!y.dub&&(y.att&&!y.as?y.att:"")===a&&y.kg&&y.reps;
  for(let i=st.history.length-1;i>=0;i--){ const h=st.history[i]; if(Date.now()-h.start>120*864e5) break; const e=h.ex.find(y=>y.ex===id), b=e&&pickBest(e.sets.filter(ok),y=>e1(y)); if(b) return {v:b.v,x:b.x,date:h.start}; } return null; }
function dubStrano(k,x){ const v=e1(x); if(!v||!countsInStats(x)) return null; const R=dubRif(k,x), r=R?v/R.v:null, p=setsOf(k).find(y=>y!==x&&countsInStats(y)&&!y.dub&&attS(y)===(x.att&&!x.as?x.att:"")&&y.kg&&y.reps), q=p?v/e1(p):null;
  const giu=r&&r<DUB_GIU&&!p&&!x.note&&!x.cont&&!x.drop;   // sotto: solo la prima serie e senza un motivo già scritto (scarichi e cedimenti sono normali)
  if(r>DUB_SU||giu) return {...R,r}; if(q>DUB_SU&&(!r||r>1.15)) return {v:e1(p),x:p,date:null,r:q}; return null; }
function dubbio(k,x){ const id=curList()[k][0], D=(st.cur.dub ||= {}); if(D[id]==="ok") return ""; if(!dubStrano(k,x)) return "";
  const primo=!setsOf(k).some(y=>y!==x&&y.dub); x.dub=true; delete x.pr; return primo?dubHtml(k):`<div class="muted" style="margin-top:4px">❓ Anche questa è in attesa della tua risposta qui sopra.</div>`; }
function dubOpz(k){ const id=curList()[k][0], x=setsOf(k).find(y=>y.dub); if(!x) return []; const c=x.att; delete x.dub; const D=dubStrano(k,x); x.dub=true; const v=e1(x), rif=D?D.v:v, a=adjOf(k), cavo=["cable","machine"].includes((EX[id]||{}).eq||"machine"), n=x.pv!=null?x.pv:valOf(x), L=[];
  if(cavo&&a.r===1) L.push(["rp2",`Numero sul pacco, carrucola 2:1 (= ${kgTxt(Math.round(x.kg/2*10)/10)} kg)`,v/2]); if(a.r>1) L.push(["rp1","Senza carrucola: kg reali",v*a.r]);
  if(unitOf(x)==="kg") L.push(["lb",`Erano ${kgTxt(n)} libbre`,v*LB]); else L.push(["kg",`Erano ${kgTxt(n)} kg`,v/LB]);
  const B=L.filter(o=>o[2]/rif<1.3&&o[2]/rif>0.7).sort((p,q)=>Math.abs(Math.log(p[2]/rif))-Math.abs(Math.log(q[2]/rif)));   // solo le spiegazioni che fanno tornare i conti
  return [...B.map(o=>[o[0],o[1]]),["altra","Altra macchina o palestra"],...(PRESE[id]?[["presa","Altra presa ✋"]]:[]),["ok","È giusto, stessa macchina"]].map(o=>[...o,D]); }
function dubHtml(k){ const O=dubOpz(k); if(!O.length) return ""; const x=setsOf(k).find(y=>y.dub), D=O[0][2]; const s=y=>`${setWB(y)} × ${setRep1(y)}`;
  return `<div class="dubq"><b>❓ Questo numero non torna.</b> ${esc(s(x))}${D?`: circa ${Math.round(Math.abs(D.r-1)*100)}% ${D.r>1?"più":"meno"} forte ${D.date?"dell'ultima volta":"della serie di prima"} (${D.date?dateTxt(D.date)+": ":""}${esc(s(D.x))})`:""}. Cos'era?<div class="qact">${O.map((o,j)=>`<button type="button" class="qa${j?"":" acc"}" data-dub="${k}|${o[0]}">${esc(o[1])}</button>`).join("")}</div></div>`; }
function riesamina(k){ if(!st.cur||!curList()[k]) return; setsOf(k).filter(x=>x.dub).forEach(x=>{ delete x.dub; if(dubStrano(k,x)) x.dub=true; }); }
function dubRisposta(k,o){ if(!st.cur||!curList()[k]) return; const id=curList()[k][0], S=setsOf(k), T=S.filter(x=>x.dub); if(!T.length) return bot("Già chiarito."); if(o==="presa") return openPresa(String(k));
  const lib=()=>T.forEach(x=>delete x.dub); (st.cur.dub ||= {})[id]="ok";
  if(o==="rp2"||o==="rp1"){ lib(); setAdj(k,o==="rp2"?2:1,adjOf(k).cw); } else if(o==="lb"||o==="kg"){ T.forEach(x=>{ delete x.dub; modificaSerie(k,S.indexOf(x),x.drop?{scalini:x.drop.map(d=>({kg:d.pv!=null?d.pv:x.u==="lb"?d.v:d.kg,rip:d.reps})),unita:o}:{unita:o}); }); }
  else if(o==="altra"){ T.forEach(x=>{ attSet(x,id,"altra macchina"); }); (st.cur.att ||= {})[k]="altra macchina"; } else lib();
  T.forEach(x=>{ delete x.pr; try{ prCheck(id,x,k); }catch(e){} }); st.sugg[id]&&fixSugg(k); save(); drawExbar(); drawTop(); drawChips(); fixSync();
  bot(`✓ Chiarito · <b>${esc(EX[id].n)}</b><br>${T.map(x=>esc(setLine(x))).join("<br>")}${o==="altra"?`<br><span class="muted">Confrontate solo con altre serie su quella macchina.</span>`:rmLine(T[T.length-1],id)}`);
  if(!$("#sheet").hidden) finishSession(); }
document.addEventListener("click",ev=>{ const b=ev.target.closest("[data-dub]"); if(!b) return; ev.preventDefault(); const [k,o]=b.dataset.dub.split("|"); dubRisposta(+k,o); });

/* ---------------- ✋ presa: quale maniglia, serie per serie (seduta aperta o archiviata) ---------------- */
const presaTxt=k=>{ const id=curList()[k][0], v=attOf(k)||attBase(id); return (VARI[id]||"Presa")+(v?": "+v:""); };
const presaBtn=k=>PRESE[curList()[k][0]]?`<button type="button" class="vchip" data-presa="${k}">${VARI[curList()[k][0]]?"🦵":"✋"} ${esc(presaTxt(k))} ▾</button>`:"";
function openPresa(ref){
  const arch=ref.includes("|"), [a,b]=ref.split("|"), h=arch&&st.history.find(x=>String(x.id)===a), k=+a, e=h?h.ex[+b]:null;
  if(arch?!e:!st.cur||!curList()[k]) return;
  const id=e?e.ex:curList()[k][0], S=(e?e.sets:setsOf(k)).filter(x=>x.sec==null), base=PRESE[id][0], di=x=>x.att||(base==="solita"?"solita":""), next=attOf(k)||base;
  const opz=[...new Set([...PRESE[id],...S.map(x=>x.att).filter(Boolean),...(e?[]:[next])])];
  const riga=(lab,key,on)=>`<div class="prs"><div>${lab}</div><div class="prc">${opz.map((o,j)=>`<button type="button" class="vchip ${on===o?"on":""}" data-pk="${key}" data-po="${j}">${esc(o)}</button>`).join("")}</div></div>`;
  const tutte=[...S.map(di),...(e?[]:[next])], n=new Set(tutte); let c=0;
  const uni=e?S.some(x=>attS(x)==="seduto"&&!isLato(x)):!!(st.cur.unico||{})[k], sed=id==="calf"&&(S.some(x=>attS(x)==="seduto")||!e&&next==="seduto");
  openSheet((VARI[id]||"Presa")+" · "+EX[id].n,riga("<b>Tutte le serie</b>","all",n.size===1?tutte[0]:null)+S.map((x,j)=>riga(`${x.extra?"Extra":"Serie "+(++c)} · ${esc(x.drop?dropTxt(x):setWB(x)+" × "+x.reps)}`,String(j),di(x))).join("")+(e?"":riga("Prossime serie","next",next))
    +(sed?`<div class="prs"><div><b>Da seduto, i kg che scrivi sono</b></div><div class="prc"><button type="button" class="vchip ${uni?"":"on"}" data-uni="0">per lato (25 = 50)</button><button type="button" class="vchip ${uni?"on":""}" data-uni="1">carico unico</button></div></div>`:"")
    +(VARI[id]?`<p class="muted">Lo storico è uno solo. Consigli, migliore e record si confrontano tra serie nella stessa posizione.</p><button type="button" class="btn acc wide" id="prOk">Fatto</button>`:`<p class="muted">Consigli e record contano solo le serie con la presa ${base==="solita"?"solita":`solita (${esc(base)}) e quelle vecchie senza presa segnata`}. Le altre restano nello storico.</p><button type="button" class="btn acc wide" id="prOk">Fatto</button>`));
  $("#prOk").onclick=()=>{ if(e) openArchive(h.id); else closeSheet(); };
  $("#sheetBody").querySelectorAll("[data-pk]").forEach(z=>z.onclick=()=>{ const v=attNorm(id,opz[+z.dataset.po]), q=z.dataset.pk;
    (q==="all"?S:q==="next"?[]:[S[+q]]).forEach(x=>{ attSet(x,id,v,uni); delete x.pr; if(!e) try{ prCheck(id,x,k); }catch(er){} });
    if(!e&&(q==="all"||q==="next")){ (st.cur.att ||= {})[k]=v; if(!v) delete st.cur.att[k]; }
    if(e){ recomputeSugg(id); save(); syncNow(true); } else { fixSugg(k); save(); drawExbar(); drawTop(); drawChips(); fixSync(); }
    const y=$("#sheetBody").scrollTop; openPresa(ref); $("#sheetBody").scrollTop=y; });
  $("#sheetBody").querySelectorAll("[data-uni]").forEach(z=>z.onclick=()=>{ const on=z.dataset.uni==="1"; S.forEach(x=>{ if(attS(x)==="seduto"){ latoSet(x,!on); delete x.pr; } }); if(!e) (st.cur.unico ||= {})[k]=on;
    if(e){ recomputeSugg(id); save(); syncNow(true); } else { fixSugg(k); save(); drawExbar(); drawTop(); drawChips(); fixSync(); } openPresa(ref); });
}
document.addEventListener("click",ev=>{ const b=ev.target.closest("[data-presa]"); if(b){ ev.preventDefault(); openPresa(b.dataset.presa); } });

/* ---------------- scartare / eliminare sessioni ---------------- */
/* serie e range di un esercizio: prima la seduta aperta, poi il programma attuale, infine le Full Body del vecchio piano */
function slotOf(id){ const c=st.cur&&curList().find(y=>y[0]===id); if(c) return c;
  for(const k of [...new Set([...CYCLE.filter(x=>x!=="REST"),...Object.keys(SESSIONS)])]){ const x=SESSIONS[k].find(y=>y[0]===id); if(x) return x; } return [id,2,8,12,120]; }
function recomputeSugg(id){
  const p=lastPerf(id); if(!p){ delete st.sugg[id]; return; }
  const nt=EX[id] && EX[id].kind!=="time" ? nextTime(slotOf(id),p.sets,(perfsOf(id)[1]||{}).sets) : null;
  if(nt && nt.kg!=null) st.sugg[id]={kg:nt.kg,...(nt.u==="lb"?{u:"lb",v:nt.v}:{}),txt:nt.txt,date:p.date}; else delete st.sugg[id];
}
function recomputeCycle(){
  for(let i=st.history.length-1;i>=0;i--){ const k=CYCLE.indexOf(st.history[i].session); if(k>=0){ st.cyclePos=k; return; } }
  st.cyclePos=-1;
}
async function ghDelete(path){
  if(!st.settings.ghToken) return;
  try{ const g=await gh(path); if(!g.ok) return; const sha=(await g.json()).sha;
    await gh(path,{method:"DELETE",body:JSON.stringify({message:"Elimina "+path,sha})}); }catch(e){}
}
function discardSession(){
  if(!st.cur) return;
  const h={id:st.cur.id,session:st.cur.session,start:st.cur.start}; eliminata(h.id);
  const ps=st.cur.prevSugg||{}; Object.keys(ps).forEach(id=>{ if(ps[id]==null) delete st.sugg[id]; else st.sugg[id]=ps[id]; });
  st.cur=null; stopTimer(); save();
  try{ wake && wake.release(); }catch(e){}
  ghDelete(chatPath(h)).then(()=>syncNow(true));
}
function deleteSession(id){
  const h=st.history.find(x=>x.id===id); if(!h) return;
  eliminata(id); st.history=st.history.filter(x=>x.id!==id);
  h.ex.forEach(e=>recomputeSugg(e.ex));
  recomputeCycle(); save();
  ghDelete(chatPath(h)).then(()=>syncNow(true));
}

/* ---------------- dashboard dei progressi ---------------- */
const SERIES_COL=["#3987e5","#d95926","#199e70"], OTHER_COL="#6b727c";
/* Confronto tra attrezzi nei Progressi.
   "mano": peso per manubrio / per lato; il bilanciere diventa (barra media + dischi di entrambi i lati) / 2.
   "tot": carico totale; manubri ×2, dischi per lato ×2, bilanciere = barra + dischi; pacco pesi invariato. */
function eqOfSet(id,s){
  if(isBar(s)) return "db";   // già convertita in equivalente per manubrio
  const m=`${s.m||""} ${s.raw||""}`;
  if(/smith|multipower/i.test(m) || id==="smith_sq") return "smith";
  if(/bilanc/i.test(m)) return "bb";
  if(/manubr|\/mano/i.test(m)) return "db";
  const e=EX[id]; return e ? e.eq||"machine" : "machine";
}
function normKg(id,s,mode){
  if(!s.kg) return null;
  const q=eqOfSet(id,s), k=s.kg;
  if(q==="bb"||q==="smith"){ const bar=q==="bb"?(st.settings.barKg??18):(st.settings.smithKg??15); return mode==="tot" ? bar+2*k : (bar+2*k)/2; }
  if(mode!=="tot") return k;
  if(q==="db"||q==="plate") return 2*k;
  if(/per lato/.test((EX[id]&&EX[id].lm)||"")) return 2*k;   // es. croci ai cavi: un pacco per lato
  return k;
}
const e1n = (id,s,mode) => { if(s.drop&&s.drop.length) s={...s,kg:s.drop[0].kg,reps:s.drop[0].reps,v:s.drop[0].v}; const w=normKg(id,s,mode); return (w && s.reps) ? e1rm(w,s.reps,s.rir||0) : null; };
const e1 = s0 => { const s=s0&&s0.drop&&s0.drop.length?{...s0,kg:s0.drop[0].kg,reps:s0.drop[0].reps}:s0; return (s.kg && s.reps) ? e1rm(s.kg,s.reps,s.rir||0) : null; };   // stessa formula del tuo Excel (RIR mancante = 0)
const mondayOf = ts => { const d=new Date(ts); d.setHours(0,0,0,0); const k=(d.getDay()+6)%7; d.setDate(d.getDate()-k); return d.getTime(); };
/* esercizi uniti nei Progressi: il bilanciere confrontato coi manubri ((barra + dischi dei due lati) / 2) */
const STAT_MERGE={bb_bench:"db_flat"}, STAT_NAME={db_flat:"Panca piana (manubri + bilanciere)",db_rdl:"Romanian deadlift (manubri + bilanciere)"};
const stN=id=>STAT_NAME[id]||EX[id].n;
function mergeStats(h){
  if(!h.ex.some(e=>STAT_MERGE[e.ex])) return h;
  const ex=[]; h.ex.forEach(e=>{ const id=STAT_MERGE[e.ex]||e.ex, sets=STAT_MERGE[e.ex]?e.sets.map(x=>({...x,m:/bilanc/i.test(x.m||"")?x.m:"Bilanciere"+(x.m?" · "+x.m:"")})):e.sets;
    const o=ex.find(y=>y.ex===id); if(o) o.sets=[...o.sets,...sets]; else ex.push({...e,ex:id,sets}); });
  return {...h,ex};
}
function statsData(){
  const hs=allSessions().filter(h=>!isExtraSess(h.session)).map(mergeStats);
  const work=[]; // una riga per serie allenante
  hs.forEach(h=>h.ex.forEach(e=>e.sets.forEach(s=>{ if(countsInStats(s)) work.push({h,ex:e.ex,s:s.drop&&s.drop.length?{...s,kg:s.drop[0].kg,reps:s.drop[0].reps,v:s.drop[0].v}:s}); })));
  return {hs,work};
}
/* presenze: sedute del programma (righe) per settimana da lunedì (colonne).
   Con una Full Body, Upper e Lower mancanti restano saltate ma "in parte rimpiazzate" (FB): non contano come fatte. Prima del passaggio a PPL e nella settimana in corso niente conta come saltato. */
function attendance(){
  const mon=t=>{ const d=new Date(t); d.setHours(0,0,0,0); d.setDate(d.getDate()-(d.getDay()+6)%7); return d.getTime(); }, next=t=>{ const d=new Date(t); d.setDate(d.getDate()+7); return d.getTime(); };
  const isFB=x=>/^FULL\s*BODY/i.test(x), cic=[...new Set(CYCLE.filter(c=>c!=="REST"))];
  const L=st.history.filter(h=>h.ex.some(e=>e.sets.length)&&!isExtraSess(h.session)).map(h=>({t:h.start,s:h.session}));
  if(st.cur&&!isExtraSess(st.cur.session)&&curList().some((x,k)=>setsOf(k).length)) L.push({t:st.cur.start,s:st.cur.session});
  if(!L.length) return null;
  /* sedute del programma precedente: restano in tabella, ma da quando è cambiato non contano più come saltate (e le nuove non contano prima) */
  const dal=st.progDal||0, prima=new Set(L.filter(x=>x.t<dal).map(x=>x.s)), rows=[...cic,...(dal?[...prima].filter(x=>!cic.includes(x)&&!isFB(x)&&BASE_PROGRAM.cycle.includes(x)):[])];
  const prev=(r,w)=>!dal||(cic.includes(r)?prima.has(r)||next(w.m)>dal:next(w.m)<=dal);
  const ppl=L.filter(x=>rows.includes(x.s)).map(x=>x.t).sort((a,b)=>a-b)[0], from=ppl?(new Date(ppl).getDay()===1?mon(ppl):next(mon(ppl))):Infinity, now=mon(Date.now());
  const W=[]; for(let m=mon(Math.min(...L.map(x=>x.t)));m<=now;m=next(m)) W.push({m,cur:m===now,on:m>=from,l:L.filter(x=>mon(x.t)===m)});
  W.forEach(w=>{ w.fb=w.l.filter(x=>isFB(x.s)).length; w.c={}; rows.forEach(r=>{ const n=w.l.filter(x=>x.s===r).length; w.c[r]=n?{k:"si",n}:!w.on||!prev(r,w)?{k:"no"}:w.fb&&/^(UPPER|LOWER)$/.test(r)?{k:"fb"}:w.cur?{k:"att"}:{k:"skip"}; }); });
  return {rows,W}; }
function drawAttendance(){
  const el=$("#attBody"), A=attendance(); if(!el) return; if(!A){ el.innerHTML="<p class='muted'>Ancora nessuna seduta.</p>"; return; }
  const T={si:c=>c.n>1?`✓${c.n}`:"✓",fb:()=>"✗ FB",skip:()=>"✗",att:()=>"·",no:()=>"–"}, dm=t=>{ const d=new Date(t); return `${d.getDate()}/${d.getMonth()+1}`; };
  const tot=r=>{ const v=A.W.filter(w=>w.on&&!w.cur).map(w=>w.c[r].k).filter(k=>k!=="no"); const fb=v.filter(k=>k==="fb").length; return v.length?`${v.filter(k=>k==="si").length}/${v.length}${fb?`<small>+${fb} FB</small>`:""}`:"—"; };
  el.innerHTML=`<div class="attw"><table class="att"><thead><tr><th>Settimana</th>${A.W.map((w,i)=>`<th class="${w.cur?"now":""}">${i+1}<small>${dm(w.m)}</small></th>`).join("")}<th>Fatte</th></tr></thead><tbody>
    ${A.rows.map(r=>`<tr><th>${esc(r)}</th>${A.W.map(w=>`<td class="a-${w.c[r].k}">${T[w.c[r].k](w.c[r])}</td>`).join("")}<td class="tot">${tot(r)}</td></tr>`).join("")}
    <tr><th>FULL BODY</th>${A.W.map(w=>`<td class="a-${w.fb?"si":"no"}">${w.fb?(w.fb>1?`✓${w.fb}`:"✓"):""}</td>`).join("")}<td class="tot">${A.W.reduce((a,w)=>a+w.fb,0)}</td></tr>
    <tr class="sum"><th>Sedute</th>${A.W.map(w=>`<td>${w.l.length}</td>`).join("")}<td class="tot">${A.W.reduce((a,w)=>a+w.l.length,0)}</td></tr></tbody></table></div>
    <p class="muted xs"><b class="a-si">✓</b> fatta (✓2 = due volte) · <b class="a-skip">✗</b> saltata · <b class="a-fb">✗ FB</b> saltata, in parte rimpiazzata da Full Body (non conta come fatta) · <b>·</b> ancora da fare · <b>–</b> non prevista dal programma di quella settimana</p>`;
  const w=el.querySelector(".attw"); w.scrollLeft=w.scrollWidth; }
function openStats(sel){
  const {hs,work}=statsData();
  if(!hs.length){ openSheet("Progressi","<p class='muted'>Ancora nessun dato: registra una sessione o importa lo storico da 🗂 Archivio.</p>"); return; }
  const first=hs[0].start, last=hs[hs.length-1].start;
  const now=Date.now(), w4=hs.filter(h=>h.start>now-28*864e5).length;
  // esercizi con dati
  const exIds=[...new Set(work.map(w=>w.ex))].sort((a,b)=>MUSCLE_ORDER.indexOf(MUSCLE[a]||"Z")-MUSCLE_ORDER.indexOf(MUSCLE[b]||"Z")||EX[a].n.localeCompare(EX[b].n));
  const cur = sel && exIds.includes(sel) ? sel : (st.cur && exIds.includes(item()[0]) ? item()[0] : exIds[0]);
  // indicatori della panoramica
  const fam=h=>/^FULL\s*BODY/i.test(h.session)?"A/B":"PPL/UL";
  const fams=[...new Set(hs.map(fam))];
  const withR=work.filter(w=>w.s.rir!=null), pct=(a,b)=>b?Math.round(100*a/b)+"%":"—";
  const low=a=>{ const r=a.filter(w=>w.s.rir!=null); return pct(r.filter(w=>w.s.rir<=1).length,r.length); };
  const exN=new Set(work.map(w=>w.ex)).size;
  const kpi=(l,v,sub,id)=>`<div class="kpi"${id?` id="${id}"`:""}><span class="l">${l}</span><b>${v}</b><span class="s">${sub}</span></div>`;
  const famTxt=fams.length>1?fams.map(f=>`${f} ${hs.filter(h=>fam(h)===f).length}`).join(" · "):`ultime 4 sett.: ${w4}`;
  const lowTxt=fams.length>1?fams.map(f=>`${f} ${low(work.filter(w=>fam(w.h)===f))}`).join(" → "):"tra le serie con RIR comunicato";
  openSheet("Progressi",`
    <p class="muted" style="margin:0 2px 8px">Dal ${new Date(first).toLocaleDateString("it-IT")} al ${new Date(last).toLocaleDateString("it-IT")}: <b>${hs.length}</b> sedute e <b>${work.length}</b> serie allenanti (extra incluse).</p>
    <div class="card"><h3>Sedute per settimana</h3><div id="attBody"></div></div>
    <div class="kpis">
      ${kpi("Sedute con dati",hs.length,famTxt)}
      ${kpi("Serie allenanti",work.length,`su ${exN} esercizi eseguiti`)}
      ${kpi("Serie nel target (0–2 RIR)",pct(withR.filter(w=>w.s.rir<=2).length,withR.length),"tra le serie con RIR comunicato")}
      ${kpi("Serie a 0–1 RIR",low(work),lowTxt)}
      ${kpi("Calorie medie al giorno","…","dati alimentazione","kpiK")}
      ${kpi("Proteine medie al giorno","…","grammi","kpiP")}
    </div>
    <div class="card"><h3>Quadro esercizi</h3><div id="ovBody"></div></div>
    <div class="card"><h3>Serie allenanti per settimana, per fascia di RIR</h3><p class="muted cap">Quante serie e quanto vicine al cedimento. Riferimento 0–2 RIR.</p><div id="rirBody"></div></div>
    <div class="card"><h3>Tonnellaggio per settimana e distretto</h3><p class="muted cap">Carico totale × ripetizioni (lb convertite in kg, bilanciere con la barra).</p><div id="tonBody"></div></div>
    <div class="card"><h3>Serie per gruppo muscolare e settimana</h3><div class="heatwrap" id="heatBody"></div>
      <p class="muted" style="margin:8px 0 0">Serie allenanti ed extra di ogni settimana (da lunedì). Più scuro = più serie.</p></div>
    <div class="card" id="exCard"><h3>Andamento per esercizio</h3>
      <select class="inp" id="stEx">${exIds.map(id=>`<option value="${id}" ${id===cur?"selected":""}>${esc((MUSCLE[id]?MUSCLE[id]+" · ":"")+stN(id))}</option>`).join("")}</select>
      <div id="stChart"></div>
    </div>
    <div class="card" id="foodCard"><h3>Alimentazione <button type="button" class="btn sm" id="fdOpen" style="float:right">🍽 Aggiungi</button></h3><div id="foodBody"><p class="muted">Carico i dati…</p></div></div>`);
  drawAttendance();
  drawWeekly(work);
  $("#fdOpen").onclick=()=>openNotes();
  $("#stEx").onchange=e=>drawExStats(e.target.value);
  drawExStats(cur);
  drawOverview();
  drawFood();
  drawKcal();
}
/* riepilogo per esercizio: tendenza, ultima serie migliore, variazione di forza, quota a 0–1 RIR */
const OV_GROUPS=[["Petto",["Petto"]],["Schiena",["Schiena"]],["Spalle",["Spalle"]],["Braccia",["Tricipiti","Bicipiti"]],["Gambe",["Quadricipiti","Femorali","Glutei","Polpacci"]],["Addome",["Addome"]]];
/* nel quadro esercizi le gambe sono divise in due gruppi (troppi esercizi per una colonna sola) */
const OV_VIEW=[...OV_GROUPS.filter(([g])=>g!=="Gambe").slice(0,4),["Quadricipiti",["Quadricipiti"]],["Femorali, glutei e polpacci",["Femorali","Glutei","Polpacci"]],...OV_GROUPS.filter(([g])=>g!=="Gambe").slice(4)];
function ovData(){
  const {hs}=statsData(), out={};
  hs.forEach(h=>h.ex.forEach(e=>{ const id=e.ex; if(!EX[id]||EX[id].kind==="time") return;
    const ss=e.sets.filter(countsInStats); if(!ss.length) return;
    const o=(out[id] ||= {id,segs:{},order:[],work:0,low:0,lastT:0});
    const ms=new Set(ss.map(x=>x.m||"—")); ms.forEach(m=>{ if(!o.order.includes(m)) o.order.push(m); });
    const b=pickBest(ss,x=>e1n(id,x,"mano"));
    if(b){ (o.segs.all ||= []).push({t:h.start,v:b.v,x:b.x}); o.lastM="all"; o.lastT=h.start; o.last=b.x; }
    e.sets.filter(x=>!x.extra&&x.sec==null&&x.rir!=null).forEach(x=>{ o.work++; if(x.rir<=1) o.low++; });
  }));
  Object.keys(out).forEach(k=>{ if(!out[k].segs.all) delete out[k]; });
  Object.values(out).forEach(o=>{ const seg=o.segs[o.lastM]; o.seg=seg; o.var=seg.length>1?(seg[seg.length-1].v-seg[0].v)/seg[0].v:null; { const mx=Math.max(...seg.map(p=>p.v)), lv=seg[seg.length-1].v; o.dmax=seg.length>1?(lv>=mx*0.995?0:(lv-mx)/mx):null; } o.lowP=o.work?o.low/o.work:null; o.nM=o.order.length; });
  return out;
}
function sparkSvg(seg,w,h){
  if(!seg||!seg.length) return "";
  const ts=seg.map(p=>p.t), ys=seg.map(p=>p.v), t0=Math.min(...ts), t1=Math.max(...ts), y0=Math.min(...ys), y1=Math.max(...ys);
  const X=t=>t1===t0?w/2:3+(t-t0)/(t1-t0)*(w-6), Y=y=>y1===y0?h/2:h-3-(y-y0)/(y1-y0)*(h-6);
  const pts=seg.map(p=>[X(p.t).toFixed(1),Y(p.v).toFixed(1)]), lp=pts[pts.length-1];
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="spark" aria-hidden="true">${pts.length>1?`<polyline points="${pts.map(p=>p.join(",")).join(" ")}" fill="none" stroke="#3987e5" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`:""}<circle cx="${lp[0]}" cy="${lp[1]}" r="2.8" fill="#3987e5"/></svg>`;
}
const ovSgn=v=>v==null?"—":(v>0?"+":"")+Math.round(v*100)+"%", ovCls=v=>v==null?"mut":v>0.005?"good":v<-0.005?"bad":"warn", ovLow=v=>v==null?"mut":v>=0.4?"bad":v>=0.2?"warn":"good", ovPct=v=>v==null?"—":Math.round(v*100)+"%";
function drawOverview(){
  const B=$("#ovBody"); if(!B) return;
  const D0=ovData(), view=st.ui.ovView||"c", all=!!st.ui.ovAll;
  // esercizi con meno di 3 sedute nascosti (si possono mostrare)
  const few=Object.values(D0).filter(o=>(o.seg||[]).length<3), D=all?D0:Object.fromEntries(Object.entries(D0).filter(([,o])=>(o.seg||[]).length>=3));
  const grp=OV_VIEW.map(([g,ms])=>[g,Object.values(D).filter(o=>ms.includes(MUSCLE[o.id]||(EX[o.id]&&EX[o.id].mg))).sort((a,b)=>b.lastT-a.lastT)]).filter(([,l])=>l.length);
  const altri=Object.values(D).filter(o=>!grp.some(([,l])=>l.includes(o))); if(altri.length) grp.push(["Altri",altri]);
  let h=`<div class="seg"><button type="button" data-ov="c" class="${view==="c"?"on":""}">Tabella compatta</button><button type="button" data-ov="a" class="${view==="a"?"on":""}">Colonne</button></div>
    <p class="muted" style="margin:6px 2px 8px">Tendenza = forza stimata (e1RM) della serie migliore di ogni seduta, tutte le macchine su un'unica linea (lb convertite in kg). Var. = dalla prima all'ultima seduta. Da max = quanto l'ultima è sotto la migliore di sempre (max = l'ultima è la migliore). Tocca un esercizio per il grafico.</p>`;
  if(view==="c"){
    const sh=x=>x?`${x.raw?x.raw.replace(/\s*\/\s*/g,"/"):(x.kg+" kg")} × ${x.reps}${x.rir!=null?" @"+rirTxt(x.rir):""}`:"";
    h+=`<div class="ovt"><table class="ovtab"><thead><tr><th>Esercizio · ultima serie migliore</th><th>Tendenza</th><th>Var.</th><th>Da max</th><th>0–1 RIR</th></tr></thead><tbody>${grp.map(([g,l])=>`<tr><td class="grp" colspan="5">${esc(g)}</td></tr>${l.map(o=>`<tr data-ovid="${o.id}"><td class="nm">${esc(stN(o.id))}<span class="ls">${esc(sh(o.last))} · ${dateTxt(o.lastT)}${o.nM>1?` · ${o.nM} macchine`:""}</span></td><td>${sparkSvg(o.seg,58,20)}</td><td class="num ${ovCls(o.var)}">${ovSgn(o.var)}</td><td class="num ${o.dmax==null?"mut":o.dmax===0?"good":o.dmax>-0.05?"warn":"bad"}">${o.dmax==null?"—":o.dmax===0?"max":ovSgn(o.dmax)}</td><td><span class="ovchip ${ovLow(o.lowP)}">${ovPct(o.lowP)}</span></td></tr>`).join("")}`).join("")}</tbody></table></div>`;
  } else {
    h+=`<div class="ovcols">${grp.map(([g,l])=>`<div class="ovcol"><h4>${esc(g)} <span>${l.length} esercizi</span></h4>${l.map(o=>`<div class="ovcard" data-ovid="${o.id}"><div class="t">${esc(stN(o.id))}</div>${sparkSvg(o.seg,190,34)}<div class="s">Ultima (${dateTxt(o.lastT)}): ${esc(setTxt(o.last))}</div><div class="row"><span class="ovchip ${ovCls(o.var)}">${ovSgn(o.var)} forza</span>${o.dmax!=null?`<span class="ovchip ${o.dmax===0?"good":"mut"}">${o.dmax===0?"max":ovSgn(o.dmax)+" da max"}</span>`:""}<span class="ovchip ${ovLow(o.lowP)}">${ovPct(o.lowP)} a 0–1 RIR</span></div></div>`).join("")}</div>`).join("")}</div>`;
  }
  if(few.length) h+=`<p class="muted xs" style="margin:8px 2px 0">${all?`Mostro anche ${few.length} esercizi con meno di 3 sedute.`:`${few.length} esercizi con meno di 3 sedute nascosti.`} <a href="#" id="ovAll">${all?"Nascondili":"Mostrali"}</a></p>`;
  if(!grp.length) h=`<p class="muted">Ancora nessun esercizio con dati.</p>`;
  B.innerHTML=h;
  B.querySelectorAll("[data-ov]").forEach(b=>b.onclick=()=>{ st.ui.ovView=b.dataset.ov; save(); drawOverview(); });
  const oa=$("#ovAll"); if(oa) oa.onclick=e=>{ e.preventDefault(); st.ui.ovAll=!all; save(); drawOverview(); };
  B.querySelectorAll("[data-ovid]").forEach(r=>r.onclick=()=>{ const sel=$("#stEx"); if(sel){ sel.value=r.dataset.ovid; drawExStats(r.dataset.ovid); } const c=$("#exCard"); if(c) c.scrollIntoView({behavior:"smooth",block:"start"}); });
}
/* ---------------- panoramica: grafici settimanali (fasce di RIR, tonnellaggio, mappa per muscolo) ---------------- */
const WK=t=>new Date(t).toLocaleDateString("it-IT",{day:"numeric",month:"short"}).replace(".","");
const grpOf=id=>{ const m=MUSCLE[id]||(EX[id]&&(EX[id].mg||(EX[id].like&&MUSCLE[EX[id].like]))); const g=OV_GROUPS.find(([,ms])=>ms.includes(m)); return g?g[0]:"Altro"; };
function stackSvg(xs,series,fmt,lab){
  const W=340,H=190,L=34,R=6,T=10,B=22;
  const tot=xs.map((_,i)=>series.reduce((a,s)=>a+(s.v[i]||0),0)), mx=Math.max(1,...tot);
  const step=mx>40000?10000:mx>20000?5000:mx>8000?2000:mx>60?20:mx>30?10:mx>12?5:2, top=Math.ceil(mx/step)*step;
  const slot=(W-L-R)/xs.length, bw=Math.max(3,Math.min(22,slot*0.72)), Y=v=>T+(H-T-B)*(1-v/top);
  let svg=`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img">`;
  for(let v=0;v<=top;v+=step) svg+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L-5}" y="${Y(v)+3}" class="ax" text-anchor="end">${fmt(v)}</text>`;
  const every=Math.ceil(xs.length/5);
  xs.forEach((x,i)=>{ const cx=L+slot*(i+.5); let y0=Y(0); const segs=series.map(s=>({s,v:s.v[i]||0})).filter(o=>o.v>0);
    segs.forEach((o,k)=>{ const y1=Y(0)-(Y(0)-Y(o.v))-(Y(0)-y0); const hgt=y0-y1-(k<segs.length-1||true?0:0); const isTop=k===segs.length-1, r=isTop?Math.min(3,bw/2,hgt):0, x0=cx-bw/2, gap=k>0?1.5:0;
      const yb=y0-gap, yt=Math.min(yb-0.5,y1);
      svg+=r?`<path d="M${x0.toFixed(1)},${yb.toFixed(1)} V${(yt+r).toFixed(1)} Q${x0.toFixed(1)},${yt.toFixed(1)} ${(x0+r).toFixed(1)},${yt.toFixed(1)} H${(x0+bw-r).toFixed(1)} Q${(x0+bw).toFixed(1)},${yt.toFixed(1)} ${(x0+bw).toFixed(1)},${(yt+r).toFixed(1)} V${yb.toFixed(1)} Z" fill="${o.s.c}"/>`:`<rect x="${x0.toFixed(1)}" y="${yt.toFixed(1)}" width="${bw.toFixed(1)}" height="${(yb-yt).toFixed(1)}" fill="${o.s.c}"/>`;
      y0=y1; });
    if(i%every===0) svg+=`<text x="${cx}" y="${H-6}" class="ax" text-anchor="middle">${WK(x)}</text>`;
    const tip=`<b>Settimana del ${WK(x)}</b>${series.filter(s=>s.v[i]).map(s=>`<br><i style="background:${s.c}"></i>${s.n}: ${fmt(s.v[i],1)}`).join("")}<br><span class="muted">Totale ${fmt(tot[i],1)}${lab}</span>`;
    svg+=`<rect x="${(L+slot*i).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${H-T-B}" fill="transparent" class="hit" data-tip="${esc(tip)}"/>`; });
  svg+=`</svg>`;
  const leg=`<div class="legend">${series.map(s=>`<span><i style="background:${s.c}"></i>${s.n}</span>`).join("")}</div>`;
  return `${leg}<div class="chartwrap">${svg}<div class="tip" hidden></div></div>`;
}
function bindTips(B){
  B.querySelectorAll(".chartwrap").forEach(w=>{ const tip=w.querySelector(".tip");
    w.addEventListener("click",ev=>{ const c=ev.target.closest("[data-tip]"); if(!c){ tip.hidden=true; return; }
      tip.innerHTML=c.dataset.tip; tip.hidden=false; const r=w.getBoundingClientRect(), cr=c.getBoundingClientRect();
      tip.style.left=Math.min(r.width-175,Math.max(0,cr.left-r.left+cr.width/2-87))+"px"; tip.style.top=Math.max(0,cr.top-r.top+4)+"px"; }); });
}
function drawWeekly(work){
  if(!work.length) return;
  const w0=mondayOf(work[0].h.start), w1=mondayOf(work[work.length-1].h.start), xs=[];
  for(let t=w0;t<=w1+3600e3;t=mondayOf(t+8*864e5)) xs.push(t);
  const ix=t=>xs.indexOf(mondayOf(t));
  // fasce di RIR
  const F=[{n:"≥2 RIR",c:"#199e70",f:r=>r!=null&&r>=2},{n:"~1–2 RIR",c:"#e0a526",f:r=>r!=null&&r>1&&r<2},{n:"0–1 RIR",c:"#d0453b",f:r=>r!=null&&r<=1},{n:"RIR non comunicato",c:"#6b727c",f:r=>r==null}];
  F.forEach(s=>{ s.v=xs.map(()=>0); work.forEach(w=>{ if(s.f(w.s.rir)) s.v[ix(w.h.start)]++; }); });
  const rb=$("#rirBody"); if(rb){ rb.innerHTML=stackSvg(xs,F,v=>String(Math.round(v))," serie"); bindTips(rb); }
  // tonnellaggio per distretto
  const GC={Petto:"#3987e5",Schiena:"#d95926",Spalle:"#199e70",Braccia:"#c9a227",Gambe:"#d6539a",Addome:"#8a63d2",Altro:"#6b727c"};
  const G=Object.keys(GC).map(n=>({n,c:GC[n],v:xs.map(()=>0)}));
  work.forEach(w=>{ const t=(w.s.drop&&w.s.drop.length?w.s.drop:[w.s]).reduce((a,d)=>a+(normKg(w.ex,{...w.s,kg:d.kg},"tot")||0)*(d.reps||0),0); if(!t) return; G.find(g=>g.n===grpOf(w.ex)).v[ix(w.h.start)]+=t; });
  const tb=$("#tonBody"); if(tb){ tb.innerHTML=stackSvg(xs,G.filter(g=>g.v.some(Boolean)),(v,full)=>full?Math.round(v).toLocaleString("it-IT")+" kg":(v>=1000?Math.round(v/1000)+" t":Math.round(v)+""),""); bindTips(tb); }
  // mappa serie per muscolo e settimana
  const vol={}; work.forEach(w=>{ const g=MUSCLE[w.ex]||(EX[w.ex]&&EX[w.ex].like&&MUSCLE[EX[w.ex].like])||"Altro"; const k=ix(w.h.start); (vol[g] ||= xs.map(()=>0))[k]++; });
  const maxV=Math.max(1,...Object.values(vol).flat());
  const groups=[...MUSCLE_ORDER.filter(g=>vol[g]), ...Object.keys(vol).filter(g=>!MUSCLE_ORDER.includes(g))];
  const hb=$("#heatBody"); if(hb) hb.innerHTML=`<table class="heat"><thead><tr><th></th>${xs.map((x,i)=>`<th>${i%2?"":WK(x)}</th>`).join("")}</tr></thead><tbody>${groups.map(g=>`<tr><th>${g}</th>${xs.map((x,i)=>{const v=vol[g][i]; return `<td title="${g}, settimana del ${WK(x)}: ${v} serie" style="background:${v?`rgba(57,135,229,${(0.18+0.72*v/maxV).toFixed(2)})`:"transparent"}">${v||"·"}</td>`;}).join("")}</tr>`).join("")}</tbody></table>`;
  if(hb) hb.scrollLeft=hb.scrollWidth;
}
/* calorie al giorno con colore rispetto al target + indicatori della panoramica */
async function drawKcal(){
  const B=$("#kcalBody")||document.createElement("div"); if(!$("#kpiK")) return;
  const setK=(id,v,sub)=>{ const e=$("#"+id); if(e){ e.querySelector("b").textContent=v; e.querySelector(".s").textContent=sub; } };
  if(!st.settings.ghToken){ B.innerHTML=`<p class="muted">Collega il backup GitHub in ⚙ Impostazioni per vedere l'alimentazione.</p>`; setK("kpiK","—","collega GitHub"); setK("kpiP","—","collega GitHub"); return; }
  const f=await loadFood(); if(!$("#kpiK")) return;
  if(!f||!f.giorni||!f.giorni.length){ B.innerHTML=`<p class="muted">Nessun dato di alimentazione.</p>`; setK("kpiK","—","nessun dato"); setK("kpiP","—","nessun dato"); return; }
  const N=v=>v===""||v==null?null:+String(v).replace(",",".");
  const days=f.giorni.map(r=>({d:r.data,t:Date.parse(r.data+"T12:00:00+07:00"),k:N(r.kcal),p:N(r.proteine_g),ok:r.giorno_completo!=="no",tg:r.target,kmin:N(r.kcal_min),kmax:N(r.kcal_max),pmin:N(r.proteine_min_g),pmax:N(r.proteine_max_g),cmin:N(r.carboidrati_min_g),cmax:N(r.carboidrati_max_g),fmin:N(r.grassi_min_g),fmax:N(r.grassi_max_g),sk:r.stato_kcal||"",sp:r.stato_proteine||"",sc:r.stato_carboidrati||"",sf:r.stato_grassi||"",nota:r.nota||""})).filter(x=>!isNaN(x.t)).sort((a,b)=>a.t-b.t);
  const comp=days.filter(x=>x.ok), avg=a=>a.length?Math.round(a.reduce((s,v)=>s+v,0)/a.length):"—";
  // target nel tempo, letto dal testo del target di ogni giorno ("2.460 kcal · 175 g")
  const tgK=x=>{ const m=String(x.tg||"").match(/([\d.]+)\s*kcal/); return m?+m[1].replace(/\./g,""):null; }, tgP=x=>{ const m=String(x.tg||"").split("·")[1]; return m?m.replace(/[^\d–\-,.]/g,"").replace("-","–"):null; };
  const chg=[]; days.forEach(x=>{ const m=tgK(x); if(m!=null&&(!chg.length||chg[chg.length-1].m!==m)) chg.push({t:x.t,m}); });
  setK("kpiK",avg(comp.map(x=>x.k).filter(v=>v!=null)),chg.length?`target: ${chg.map((c,i)=>i?`dal ${dateTxt(c.t)} ${c.m}`:c.m).join(", ")} kcal`:"kcal");
  const pch=[]; days.forEach(x=>{ const tx=tgP(x); if(tx&&(!pch.length||pch[pch.length-1].tx!==tx)) pch.push({t:x.t,tx}); });
  setK("kpiP",avg(comp.map(x=>x.p).filter(v=>v!=null)),pch.length?`grammi; target ${pch.map((c,i)=>i?`dal ${dateTxt(c.t)} ${c.tx}`:c.tx).join(", ")} g`:"grammi");
  const ymd=t=>{ const d=new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }, trainDays=new Set(allSessions().map(h=>ymd(h.start)));
  const W=340,H=180,L=38,R=6,T=10,Bt=26, pts=days.filter(x=>x.k!=null), mx=Math.max(...pts.map(x=>x.k),...days.map(x=>x.kmax||0)), top=Math.ceil(mx/1000)*1000;
  const slot=(W-L-R)/days.length, bw=Math.max(2,Math.min(14,slot-1.5)), Y=v=>T+(H-T-Bt)*(1-v/top);
  const cl=x=>!x.ok?"#6b727c":x.kmin==null?"#3987e5":x.k<x.kmin?"#e0a526":x.k>x.kmax?"#3987e5":"#199e70";
  let svg=`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Calorie al giorno">`;
  for(let v=0;v<=top;v+=1000) svg+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L-5}" y="${Y(v)+3}" class="ax" text-anchor="end">${v}</text>`;
  const every=Math.ceil(days.length/5);
  days.forEach((x,i)=>{ const cx=L+slot*(i+.5);
    if(x.k!=null){ const y=Y(x.k), r=Math.min(3,bw/2); svg+=`<path d="M${(cx-bw/2).toFixed(1)},${Y(0).toFixed(1)} V${(y+r).toFixed(1)} Q${(cx-bw/2).toFixed(1)},${y.toFixed(1)} ${(cx-bw/2+r).toFixed(1)},${y.toFixed(1)} H${(cx+bw/2-r).toFixed(1)} Q${(cx+bw/2).toFixed(1)},${y.toFixed(1)} ${(cx+bw/2).toFixed(1)},${(y+r).toFixed(1)} V${Y(0).toFixed(1)} Z" fill="${cl(x)}"/>`; }
    if(trainDays.has(x.d)) svg+=`<circle cx="${cx.toFixed(1)}" cy="${(Y(0)+5).toFixed(1)}" r="1.6" fill="var(--txt,#e8edf2)"/>`;
    if(i%every===0) svg+=`<text x="${cx}" y="${H-5}" class="ax" text-anchor="middle">${dateTxt(x.t)}</text>`;
    const st2=!x.ok?"parziale":x.kmin==null?"":x.k<x.kmin?"sotto il target":x.k>x.kmax?"sopra il target":"nel target";
    svg+=`<rect x="${(L+slot*i).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${H-T-Bt+8}" fill="transparent" class="hit" data-tip="${esc(`<b>${new Date(x.t).toLocaleDateString("it-IT",{weekday:"short",day:"2-digit",month:"2-digit"})}</b> · ${st2}<br>${x.k??"?"} kcal · P ${x.p??"?"} g<br><span class="muted">Target ${x.kmin!=null?x.kmin+"–"+x.kmax:"—"} kcal${trainDays.has(x.d)?" · allenamento":""}</span>`)}"/>`; });
  svg+=`</svg>`;
  B.innerHTML=`<div class="legend"><span><i style="background:#199e70"></i>nel target</span><span><i style="background:#e0a526"></i>sotto</span><span><i style="background:#3987e5"></i>sopra</span><span><i style="background:#6b727c"></i>parziale</span></div><div class="chartwrap">${svg}<div class="tip" hidden></div></div><p class="muted" style="margin:6px 0 0">${days.length} giorni, dal ${dateTxt(days[0].t)} al ${dateTxt(days[days.length-1].t)}. Dettagli e pasti nella scheda Alimentazione qui sotto.</p>`;
  bindTips(B);
}
/* ---------------- alimentazione: letta dal repository privato dei dati (cartella alimentazione/) ---------------- */
let food=null;
function parseCSV(t){
  const rows=[]; let row=[], f="", q=false;
  for(let i=0;i<t.length;i++){ const c=t[i];
    if(q){ if(c==='"'){ if(t[i+1]==='"'){ f+='"'; i++; } else q=false; } else f+=c; }
    else if(c==='"') q=true; else if(c===","){ row.push(f); f=""; } else if(c==="\n"){ row.push(f); rows.push(row); row=[]; f=""; } else if(c!=="\r") f+=c; }
  if(f||row.length){ row.push(f); rows.push(row); }
  const h=rows.shift()||[]; return rows.filter(r=>r.length>1).map(r=>Object.fromEntries(h.map((k,i)=>[k.trim(),(r[i]??"").trim()])));
}
async function loadFood(force){
  if(!food){ try{ food=JSON.parse(localStorage.getItem("gc_food")||"null"); }catch(e){} }
  if(!st.settings.ghToken||!st.settings.ghRepo) return food;
  if(!force && food && !food.err && food.alimenti && food.schede && Date.now()-(food._t||0)<10*60e3) return food;
  const get=async f=>{ const r=await fetch(`https://api.github.com/repos/${st.settings.ghRepo}/contents/alimentazione/${f}`,{headers:{"Authorization":"Bearer "+st.settings.ghToken,"Accept":"application/vnd.github.raw","X-GitHub-Api-Version":"2022-11-28"},cache:"no-store"}); if(r.status===404) return null; if(!r.ok) throw new Error("GitHub "+r.status); return r.text(); };
  try{ const [g,pp,al,sc,ge]=await Promise.all([get("giorni.csv"),get("pasti.csv"),get("alimenti.csv"),get("schede.csv"),get("gestite.json").catch(()=>null)]);
    let gest=[]; try{ gest=ge?JSON.parse(ge):[]; }catch(e){}
    food={_t:Date.now(),giorni:g?parseCSV(g):[],pasti:pp?parseCSV(pp):[],alimenti:al?parseCSV(al):[],schede:sc?parseCSV(sc):[],gestite:gest,none:!g};
    try{ localStorage.setItem("gc_food",JSON.stringify(food)); }catch(e){} }
  catch(e){ food=food?{...food,err:String(e.message||e)}:{giorni:[],pasti:[],err:String(e.message||e)}; }
  return food;
}
const pastiDi=(f,g)=>{ const out=[]; (f.pasti||[]).filter(m=>+m.giorno===g).forEach(m=>{ const o=out.find(x=>x.pasto===m.pasto); if(!o) return out.push({...m});
  ["kcal","proteine_g","carboidrati_g","grassi_g"].forEach(k=>{ const v=(fdNum(o[k])||0)+(fdNum(m[k])||0); o[k]=v?String(Math.round(v*10)/10):""; }); o.descrizione=[o.descrizione,m.descrizione].filter(Boolean).join(" · "); }); return out; };
async function drawFood(force){
  const B=$("#foodBody"); if(!B) return;
  if(!st.settings.ghToken){ B.innerHTML=`<p class="muted">Per vedere i dati dell'alimentazione collega il backup GitHub in ⚙ Impostazioni (gli stessi dati della cartella <b>alimentazione/</b> del tuo repository privato).</p>`; return; }
  const f=await loadFood(force); if(!$("#foodBody")) return;
  if(!f||!f.giorni||!f.giorni.length){ B.innerHTML=`<p class="muted">${f&&f.err?"Non riesco a leggere i dati ("+esc(f.err)+").":"Nessun dato nella cartella alimentazione/ del repository."}</p>`; return; }
  const N=v=>v===""||v==null?null:+String(v).replace(",",".");
  const all=f.giorni.map(r=>({g:+r.giorno,d:r.data,t:Date.parse(r.data+"T12:00:00+07:00"),k:N(r.kcal),p:N(r.proteine_g),c:N(r.carboidrati_g),f:N(r.grassi_g),ok:r.giorno_completo!=="no",tg:r.target,kmin:N(r.kcal_min),kmax:N(r.kcal_max),pmin:N(r.proteine_min_g),pmax:N(r.proteine_max_g),cmin:N(r.carboidrati_min_g),cmax:N(r.carboidrati_max_g),fmin:N(r.grassi_min_g),fmax:N(r.grassi_max_g),sk:r.stato_kcal||"",sp:r.stato_proteine||"",sc:r.stato_carboidrati||"",sf:r.stato_grassi||"",nota:r.nota||""})).filter(x=>!isNaN(x.t)).sort((a,b)=>a.t-b.t);
  const rng=st.ui.foodRange??30, met=st.ui.foodMetric||"k";
  const days=fdFinestra(all,rng,"food"), comp=days.filter(x=>x.ok);
  const avg=a=>a.length?Math.round(a.reduce((s,v)=>s+v,0)/a.length):null;
  const MM={k:{n:"Calorie",v:"k",lo:"kmin",hi:"kmax"},p:{n:"Proteine",v:"p",lo:"pmin",hi:"pmax"},c:{n:"Carboidrati",v:"c",lo:"cmin",hi:"cmax"},f:{n:"Grassi",v:"f",lo:"fmin",hi:"fmax"}}, MT=MM[met]||MM.k;
  const pctDi=(x,m)=>fdPct(x[m.v],fdTargetOf(x[m.lo],x[m.hi])), stOf=x=>pctStato(pctDi(x,MT));
  const inT=comp.filter(x=>stOf(x)==="centrato").length;
  const pc=n=>comp.length?Math.round(100*n/comp.length)+"%":"—";
  const last=all[all.length-1];
  let h=`<div class="seg"><button type="button" data-fr="7" class="${rng===7?"on":""}">7 giorni</button><button type="button" data-fr="14" class="${rng===14?"on":""}">14 giorni</button><button type="button" data-fr="30" class="${rng===30?"on":""}">30 giorni</button><button type="button" data-fr="0" class="${!rng?"on":""}">Tutto</button></div>${fdNavHtml(all,days,rng,"food")}
    <div class="seg"><button type="button" data-fm="k" class="${met==="k"?"on":""}">Calorie</button><button type="button" data-fm="p" class="${met==="p"?"on":""}">Proteine</button><button type="button" data-fm="c" class="${met==="c"?"on":""}">Carbo</button><button type="button" data-fm="f" class="${met==="f"?"on":""}">Grassi</button></div>
    <div class="tiles" style="margin-top:8px"><div class="tile"><b>${avg(comp.map(x=>x.k).filter(v=>v!=null))??"—"}</b><span>kcal medie</span></div><div class="tile"><b>${avg(comp.map(x=>x.p).filter(v=>v!=null))??"—"} g</b><span>proteine medie</span></div><div class="tile"><b>${pc(inT)}</b><span>giorni centrati (${MT.n.toLowerCase()})</span></div></div>
    <p class="muted" style="margin:6px 2px 0">${rng?"":`Dal ${dateTxt(days[0].t)} al ${dateTxt(last.t)} · `}${days.length} giorni${days.length-comp.length?` (${days.length-comp.length} registrati solo in parte: in grigio, esclusi dalle medie)`:""} · fascia verde = 89–116% del target</p>`;
  // grafico: una serie + fascia del target
  const bn=x=>fdBand(fdTargetOf(x[MT.lo],x[MT.hi])), val=x=>x[MT.v], lo=x=>(bn(x)||{}).lo, hi=x=>(bn(x)||{}).hi;
  const pts=days.filter(x=>val(x)!=null);
  const W=340,H=180,L=38,R=10,T=10,B2=24, t0=days[0].t;
  const vs=[...pts.map(val),...days.map(lo).filter(v=>v!=null),...days.map(hi).filter(v=>v!=null)];
  const stp=met==="k"?1000:met==="f"?25:50; let vmin=0, vmax=Math.ceil(Math.max(...vs)*1.04/stp)*stp; if(vmax/stp<3&&met==="k") vmax=Math.max(vmax,3000);
  const nD=Math.round((days[days.length-1].t-t0)/864e5)+1, slotD=(W-L-R)/nD, X=t=>L+slotD*((t-t0)/864e5+.5), Y=v=>T+(H-T-B2)*(1-(v-vmin)/(vmax-vmin));
  let svg=`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${MT.n} giornaliere con la fascia del target">`;
  Array.from({length:Math.round(vmax/stp)+1},(_,i)=>i*stp).forEach(v=>svg+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L-6}" y="${Y(v)+3}" class="ax" text-anchor="end">${Math.round(v)}</text>`);
  const band=days.filter(x=>lo(x)!=null&&hi(x)!=null);
  if(band.length){ const step=864e5/2; const top=band.map(x=>`${X(x.t-step).toFixed(1)},${Y(hi(x)).toFixed(1)} ${X(x.t+step).toFixed(1)},${Y(hi(x)).toFixed(1)}`).join(" "), bot=band.slice().reverse().map(x=>`${X(x.t+step).toFixed(1)},${Y(lo(x)).toFixed(1)} ${X(x.t-step).toFixed(1)},${Y(lo(x)).toFixed(1)}`).join(" ");
    svg+=`<polygon points="${top} ${bot}" fill="#199e70" fill-opacity=".10" stroke="none"/>`; }
  [t0,t0+Math.round((nD-1)/2)*864e5,days[days.length-1].t].forEach(t=>svg+=`<text x="${Math.min(X(t),W-15)}" y="${H-7}" class="ax" text-anchor="middle">${dateTxt(t)}</text>`);
  // colonne: una barra per giorno dalla base del grafico; giorni parziali solo contorno
  const slot=slotD, bw=Math.max(2,Math.min(22,slot*0.7)), base=Y(vmin);
  const tcol=x=>{ if(!x.ok) return "#6b727c"; return pctCol(pctDi(x,MT)); };
  const ymd2=t=>{ const d=new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }, trainD=new Set(allSessions().map(h=>ymd2(h.start)));
  pts.forEach((x,k)=>{ const cx=X(x.t), y=Y(val(x)), r=Math.min(4,bw/2);
    svg+=`<path d="M${(cx-bw/2).toFixed(1)},${base.toFixed(1)} V${(y+r).toFixed(1)} Q${(cx-bw/2).toFixed(1)},${y.toFixed(1)} ${(cx-bw/2+r).toFixed(1)},${y.toFixed(1)} H${(cx+bw/2-r).toFixed(1)} Q${(cx+bw/2).toFixed(1)},${y.toFixed(1)} ${(cx+bw/2).toFixed(1)},${(y+r).toFixed(1)} V${base.toFixed(1)} Z" fill="${tcol(x)}"/>`;
    if(trainD.has(x.d)) svg+=`<circle cx="${cx.toFixed(1)}" cy="${(base+4).toFixed(1)}" r="1.6" fill="#e8edf2"/>`;
    svg+=`<rect x="${(cx-Math.max(slot,10)/2).toFixed(1)}" y="${T}" width="${Math.max(slot,10)}" height="${(base-T+6).toFixed(1)}" fill="transparent" class="hit" data-fd="${k}"/>`; });
  svg+=`</svg>`;
  h+=`${pctLegend()}<div class="chartwrap">${svg}<div class="tip" id="fdTip" hidden></div></div>`;
  // elenco dei giorni con i pasti
  const meals=g=>pastiDi(f,g);
  const foods=(g,pasto)=>(f.alimenti||[]).filter(a=>+a.giorno===g&&a.pasto===pasto);
  const stTxt=x=>[["kcal","k"],["P","p"],["C","c"],["G","f"]].map(([l,m])=>[l,pctDi(x,MM[m])]).filter(z=>z[1]!=null).map(([l,q])=>`<span class="fst"><i style="background:${pctCol(q)}"></i>${l} ${Math.round(q*100)}%</span>`).join(" ");
  h+=`<details class="tbl"><summary>Giorni e pasti (${days.length})</summary>${days.slice().reverse().map(x=>`<details class="fday"><summary><b>${dateTxt(x.t)}</b> · ${x.k!=null?Math.round(x.k):"?"} kcal · P ${x.p??"?"} g${x.c!=null?` · C ${Math.round(x.c)} g · G ${Math.round(x.f)} g`:""}${x.ok?"":` <span class="xs">· parziale</span>`}</summary>${stTxt(x)?`<div class="fsts">${stTxt(x)}</div>`:""}${meals(x.g).map(m=>{ const al=foods(x.g,m.pasto); return `<div class="fmeal"><b>${esc(m.pasto)}</b> <span class="muted">${m.kcal?Math.round(N(m.kcal))+" kcal":""}${m.proteine_g?" · P "+Math.round(N(m.proteine_g)):""}${m.carboidrati_g?" · C "+Math.round(N(m.carboidrati_g)):""}${m.grassi_g?" · G "+Math.round(N(m.grassi_g)):""}</span>${al.length?`<div class="fal">${al.map(a=>`<div>${a.fonte==="stimato"?"<i title='stimato'>~</i> ":a.fonte==="parziale"?"<i title='in parte stimato'>≈</i> ":""}${esc(a.alimento)}${a.quantita?` <span class="muted">${esc(a.quantita)}</span>`:""}<span class="muted"> · ${Math.round(N(a.kcal))} kcal · P ${N(a.proteine_g)??"?"}</span></div>`).join("")}</div>`:`<br>${esc(m.descrizione)}`}</div>`; }).join("")||`<p class="muted">Nessun pasto dettagliato.</p>`}${x.nota?`<div class="xs fnote">📝 ${esc(x.nota)}</div>`:""}<div class="xs">Target: ${esc(x.tg||"—")}${(f.alimenti||[]).some(a=>+a.giorno===x.g)?" · ~ = valore stimato":""}</div></details>`).join("")}</details>`;
  h+=`<p class="muted" style="margin:8px 0 0">Dati fino al ${new Date(last.t).toLocaleDateString("it-IT")} · <a href="#" id="fdReload">aggiorna</a></p>`;
  B.innerHTML=h;
  B.querySelectorAll("[data-fr]").forEach(b=>b.onclick=()=>{ st.ui.foodRange=+b.dataset.fr; fdOff.food=0; save(); drawFood(); });
  fdNavBind(B,"food",()=>drawFood());
  B.querySelectorAll("[data-fm]").forEach(b=>b.onclick=()=>{ st.ui.foodMetric=b.dataset.fm; save(); drawFood(); });
  $("#fdReload").onclick=e=>{ e.preventDefault(); B.innerHTML=`<p class="muted">Aggiorno…</p>`; drawFood(true); };
  B.querySelectorAll("[data-fd]").forEach(c=>c.onclick=()=>{ const x=pts[+c.dataset.fd], tip=$("#fdTip");
    tip.innerHTML=`<b>${new Date(x.t).toLocaleDateString("it-IT",{weekday:"short",day:"2-digit",month:"2-digit"})}</b>${x.ok?"":" · parziale"}<br>${x.k??"?"} kcal · P ${x.p??"?"} g${x.c!=null?`<br>C ${Math.round(x.c)} g · G ${Math.round(x.f)} g`:""}<br><span class="muted">${MT.n}: ${pctDi(x,MT)!=null?Math.round(pctDi(x,MT)*100)+"% · ":""}${esc(stOf(x)||"—")} · target ${esc(x.tg||"")}</span>`;
    tip.hidden=false; const r=B.querySelector(".chartwrap").getBoundingClientRect(), cr=c.getBoundingClientRect();
    tip.style.left=Math.min(r.width-170,Math.max(0,cr.left-r.left-80))+"px"; tip.style.top=Math.max(0,cr.top-r.top-86)+"px"; });
  B.querySelector(".chartwrap").addEventListener("click",ev=>{ if(!ev.target.classList.contains("hit")) $("#fdTip").hidden=true; });
}
function drawExStats(id){
  const {hs}=statsData();
  // miglior serie per seduta, separata per macchina/variante
  const split=!!st.ui.statsSplit, mode=st.ui.statsTot?"tot":"mano";
  const pts=[]; hs.forEach(h=>{ const e=h.ex.find(x=>x.ex===id); if(!e) return;
    const grp={}; e.sets.filter(countsInStats).forEach(s=>{ (grp[split?(s.m||"—"):"all"] ||= []).push(s); });
    Object.entries(grp).forEach(([m,list])=>{ const b=pickBest(list,s=>e1n(id,s,mode)); if(b) pts.push({t:h.start,m,v:b.v,s:b.x,h,w:normKg(id,b.x,mode)}); }); });
  const hasBar=hs.some(h=>{ const e=h.ex.find(x=>x.ex===id); return e&&e.sets.some(s=>["bb","smith"].includes(eqOfSet(id,s))); });
  const modeTxt = mode==="tot" ? "carico totale" : "per manubrio / per lato";
  const ctrls=`<div class="seg"><button type="button" data-split="0" class="${split?"":"on"}">Linea unica</button><button type="button" data-split="1" class="${split?"on":""}">Per macchina</button></div>
    <div class="seg"><button type="button" data-tot="0" class="${mode==="tot"?"":"on"}">Per mano/lato</button><button type="button" data-tot="1" class="${mode==="tot"?"on":""}">Totale</button></div>`;
  const box=$("#stChart");
  const rows=[]; hs.slice().reverse().forEach(h=>{ const e=h.ex.find(x=>x.ex===id); if(e) rows.push(`<tr><td>${dateTxt(h.start)}</td><td>${esc(h.session)}</td><td>${e.sets.map(s=>(s.extra?`<span class="xs">${esc(s.tipo&&s.tipo!=="extra"?s.tipo:"extra")}: </span>`:"")+esc(setTxt(s))+(s.m?` <span class="xs">· ${esc(s.m)}</span>`:"")).join("<br>")||"<span class='xs'>solo riscaldamento/prove</span>"}</td></tr>`); });
  const tableHtml=`<details class="tbl"><summary>Tabella delle sedute (${rows.length})</summary><table class="stt"><thead><tr><th>Data</th><th>Seduta</th><th>Serie (extra in grigio)</th></tr></thead><tbody>${rows.join("")}</tbody></table></details>`;
  const note=(st.exNotes||{})[id];
  const wire=()=>{ box.querySelectorAll("[data-split]").forEach(b=>b.onclick=()=>{ st.ui.statsSplit=b.dataset.split==="1"; save(); drawExStats(id); });
    box.querySelectorAll("[data-tot]").forEach(b=>b.onclick=()=>{ st.ui.statsTot=b.dataset.tot==="1"; save(); drawExStats(id); }); };
  if(!pts.length){ box.innerHTML=`<p class="muted">Nessuna serie con carico in kg e ripetizioni da mettere nel grafico (per esempio carichi in fori o unità sconosciuta).</p>${note&&note.ref?`<p class="note">📌 ${esc(note.ref)}</p>`:""}${tableHtml}`; wire(); return; }
  const labOf=m=>m==="all"?"Tutte le serie (lb convertite in kg)":m==="—"?"Attrezzo unico":m;
  // macchine: le 3 usate più di recente hanno un colore, le altre grigie
  const lastUse={}; pts.forEach(p=>lastUse[p.m]=Math.max(lastUse[p.m]||0,p.t));
  const machines=Object.keys(lastUse).sort((a,b)=>lastUse[b]-lastUse[a]);
  const colOf=m=>{ const i=machines.indexOf(m); return i<3?SERIES_COL[i]:OTHER_COL; };
  const W=340,H=190,L=34,R=10,T=12,B=26;
  const t0=Math.min(...pts.map(p=>p.t)), t1=Math.max(...pts.map(p=>p.t)), span=Math.max(t1-t0,864e5);
  let vmin=Math.min(...pts.map(p=>p.v)), vmax=Math.max(...pts.map(p=>p.v)); const pad=Math.max(2,(vmax-vmin)*0.12); vmin=Math.max(0,vmin-pad); vmax+=pad;
  const x=t=>L+(W-L-R)*((t-t0)/span), y=v=>T+(H-T-B)*(1-(v-vmin)/(vmax-vmin));
  const ticks=[0,1,2,3].map(i=>vmin+(vmax-vmin)*i/3);
  let svg=`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Forza stimata (e1RM) nel tempo per ${esc(EX[id].n)}">`;
  ticks.forEach(v=>{ svg+=`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L-6}" y="${y(v)+3}" class="ax" text-anchor="end">${Math.round(v)}</text>`; });
  const xt=[t0,t0+span/2,t1]; xt.forEach((t,i)=>svg+=`<text x="${x(t)}" y="${H-8}" class="ax" text-anchor="${i===0?"start":i===2?"end":"middle"}">${dateTxt(t)}</text>`);
  machines.slice().reverse().forEach(m=>{ const ps=pts.filter(p=>p.m===m).sort((a,b)=>a.t-b.t), c=colOf(m);
    if(ps.length>1) svg+=`<polyline fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${ps.map(p=>`${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}"/>`;
    ps.forEach(p=>{ const k=pts.indexOf(p); svg+=`<circle cx="${x(p.t)}" cy="${y(p.v)}" r="4.5" fill="${c}" stroke="#17191c" stroke-width="2"/><circle cx="${x(p.t)}" cy="${y(p.v)}" r="13" fill="transparent" class="hit" data-p="${k}"/>`; }); });
  // confronto con la seduta precedente (stessa linea): carico, ripetizioni, e1RM
  const prog=[]; machines.forEach(m=>{ const ps=pts.filter(p=>p.m===m).sort((a,b)=>a.t-b.t); ps.forEach((p,k)=>{ const q=ps[k-1]; prog.push({p,q,m}); }); });
  const sgn=(a,b,eps)=>a>b+eps?1:a<b-eps?-1:0;
  prog.forEach(r=>{ if(!r.q) return; r.dw=sgn(r.p.w,r.q.w,0.05); r.dr=sgn(r.p.s.reps,r.q.s.reps,0); r.dv=sgn(r.p.v,r.q.v,0.25); });
  if(pts.length<=24) prog.forEach(r=>{ if(!r.q) return; const c=r.dv>0?"#3ddc97":r.dv<0?"#ff5b5b":"#8a8f98"; svg+=`<text x="${x(r.p.t)}" y="${y(r.p.v)-9}" text-anchor="middle" style="font-size:10px;font-weight:700;fill:${c}">${r.dv>0?"▲":r.dv<0?"▼":"="}</text>`; });
  svg+=`</svg>`;
  const arr=(d,a,b,f)=>d==null?`<span class="muted">—</span>`:`<span style="color:${d>0?"#3ddc97":d<0?"#ff5b5b":"#8a8f98"}">${d>0?"▲":d<0?"▼":"="} ${f(a)}${d!==0?` <span class="xs">(${d>0?"+":""}${f(a-b)})</span>`:""}</span>`;
  const f1=v=>kgTxt(Math.round(v*10)/10), fr=v=>String(v);
  const progRows=prog.slice().sort((a,b)=>b.p.t-a.p.t).map(r=>`<tr><td>${dateTxt(r.p.t)}${split&&r.m!=="all"?`<br><span class="xs muted">${esc(r.m)}</span>`:""}</td><td>${esc(setTxt(r.p.s))}</td><td>${r.q?arr(r.dw,r.p.w,r.q.w,f1):f1(r.p.w)}</td><td>${r.q?arr(r.dr,r.p.s.reps,r.q.s.reps,fr):r.p.s.reps}</td><td>${r.q?arr(r.dv,r.p.v,r.q.v,v=>Math.round(v*10)/10):Math.round(r.p.v)}</td></tr>`);
  // catena compatta: primo carico × rip, poi solo cosa è cambiato rispetto alla seduta prima
  const chainOf=m=>{ const ps=pts.filter(p=>p.m===m).sort((a,b)=>a.t-b.t); if(!ps.length) return "";
    const one=(p,q)=>{ const s0=p.s, u=unitOf(s0);
      if(!q) return {t:`${wTxt(valOf(s0),u)} × ${s0.reps}`,c:"#e8eaed"};
      const sq=q.s, sameU=unitOf(sq)===u, dW=sameU?valOf(s0)-valOf(sq):(u==="lb"?(s0.kg-sq.kg)/0.45359237:s0.kg-sq.kg), dR=(s0.reps||0)-(sq.reps||0);
      const parts=[]; if(Math.abs(dW)>=0.05) parts.push(`${dW>0?"+":"−"}${kgTxt(Math.round(Math.abs(dW)*10)/10)} ${u}`); if(dR) parts.push(`${dR>0?"+":"−"}${Math.abs(dR)} rep`);
      const r=prog.find(z=>z.p===p), c=r&&r.dv>0?"#3ddc97":r&&r.dv<0?"#ff5b5b":"#8a8f98";
      return {t:parts.length?parts.join(" "):"=",c}; };
    return `<div class="chain">${ps.map((p,k)=>{ const o=one(p,ps[k-1]); return `${k?`<span class="ca">→</span>`:""}<span class="cc" style="border-color:${o.c};color:${o.c}" title="${esc(dateTxt(p.t)+" · "+setTxt(p.s))}"><b>${esc(o.t)}</b><i>${dateTxt(p.t)}</i></span>`; }).join("")}</div>`; };
  const chainHtml=`<div class="card2"><div class="muted xs" style="margin:6px 0 4px">Progressione seduta dopo seduta (serie migliore): il primo è il punto di partenza, poi solo cosa cambia. <span style="color:#3ddc97">verde</span> = più forte, <span style="color:#ff5b5b">rosso</span> = meno, grigio = pari.</div>${machines.slice(0,3).map(m=>(machines.length>1?`<div class="xs" style="margin-top:6px">${esc(labOf(m))}</div>`:"")+chainOf(m)).join("")}</div>`;
  const upN=prog.filter(r=>r.dv>0).length, dnN=prog.filter(r=>r.dv<0).length, eqN=prog.filter(r=>r.q&&r.dv===0).length;
  const progHtml=`<details class="tbl" open><summary>Seduta per seduta: è migliorato? <span class="xs">(<span style="color:#3ddc97">▲ ${upN}</span> · <span style="color:#8a8f98">= ${eqN}</span> · <span style="color:#ff5b5b">▼ ${dnN}</span>)</span></summary>
    <p class="muted xs" style="margin:4px 0">Serie migliore di ogni seduta confrontata con la seduta precedente: carico (kg, ${modeTxt}), ripetizioni e forza stimata (e1RM). Più carico con meno ripetizioni può comunque essere un progresso: guarda l'e1RM.</p>
    <table class="stt"><thead><tr><th>Data</th><th>Serie migliore</th><th>Carico</th><th>Rep</th><th>e1RM</th></tr></thead><tbody>${progRows.join("")}</tbody></table></details>`;
  const legend=`<div class="legend">${machines.slice(0,3).map(m=>`<span><i style="background:${colOf(m)}"></i>${esc(labOf(m))}</span>`).join("")}${machines.length>3?`<span><i style="background:${OTHER_COL}"></i>Altre ${machines.length-3} macchine</span>`:""}</div>`;
  const best={}; [...new Set(pts.map(p=>p.m))].forEach(k=>{ best[k]=miglioreDi(pts.filter(p=>p.m===k).sort((a,b)=>a.t-b.t).map(p=>({...p,z:p.v*reale(p.s)}))); });
  const lastP=pts.slice().sort((a,b)=>b.t-a.t)[0];
  const expl = `Forza stimata (e1RM, kg, ${modeTxt}) della serie migliore di ogni seduta (extra comprese).`
    + (hasBar ? ` Bilanciere: (barra ${kgTxt(st.settings.barKg??18)} kg + dischi dei due lati)${mode==="tot"?"":" ÷ 2, per confrontarlo coi manubri"}${id==="smith_sq"||hs.some(h=>{const e=h.ex.find(x=>x.ex===id);return e&&e.sets.some(s=>eqOfSet(id,s)==="smith");})?`; Smith con barra ${kgTxt(st.settings.smithKg??15)} kg`:""} (modificabile in ⚙).` : "")
    + (split ? " Confronta solo punti dello stesso colore." : " Le libbre sono convertite in kg; macchine diverse possono dare valori diversi.");
  box.innerHTML=`${ctrls}<p class="muted" style="margin:8px 0 2px">${expl}</p>${legend}<div class="chartwrap">${svg}<div class="tip" id="stTip" hidden></div></div>
    <div class="kv"><span>Ultima seduta</span><b>${dateTxt(lastP.t)} · ${esc(setTxt(lastP.s))}</b></div>
    ${machines.slice(0,3).map(m=>`<div class="kv"><span>Record ${esc(m==="all"||m==="—"?"":m)}</span><b>${Math.round(best[m].v)} kg e1RM · ${esc(setTxt(best[m].s))} · ${dateTxt(best[m].t)}</b></div>`).join("")}
    ${note&&note.ref?`<p class="note">📌 ${esc(note.ref)}</p>`:""}${chainHtml}${progHtml}${tableHtml}`;
  box.querySelectorAll(".hit").forEach(c=>c.onclick=ev=>{ const p=pts[+c.dataset.p], tip=$("#stTip");
    tip.innerHTML=`<b>${dateTxt(p.t)} · ${esc(p.h.session)}</b><br>${esc(setTxt(p.s))}<br>${esc(p.s.m||"")}<br>≈ ${kgTxt(Math.round(p.w*10)/10)} kg ${modeTxt} · e1RM ${p.v.toFixed(1)} kg${(()=>{ const r=prog.find(z=>z.p===p); return r&&r.q?`<br>vs ${dateTxt(r.q.t)}: carico ${r.dw>0?"▲":r.dw<0?"▼":"="} · rep ${r.dr>0?"▲":r.dr<0?"▼":"="} · e1RM ${r.dv>0?"▲":r.dv<0?"▼":"="}`:""; })()}`;
    tip.hidden=false; const r=box.querySelector(".chartwrap").getBoundingClientRect(), cr=c.getBoundingClientRect();
    tip.style.left=Math.min(r.width-170,Math.max(0,cr.left-r.left-80))+"px"; tip.style.top=Math.max(0,cr.top-r.top-78)+"px"; });
  box.querySelector(".chartwrap").addEventListener("click",ev=>{ if(!ev.target.classList.contains("hit")) $("#stTip").hidden=true; });
  wire();
}
$("#btnStats").onclick=()=>openStats();

/* ---------------- master file e backup su GitHub ---------------- */
function allSessions(){
  const out=[...st.history];
  if(st.cur){
    const list=curList();
    const ex=list.map((x,k)=>({ex:x[0],...(x[0]!==origId(k)?{al_posto_di:origId(k)}:{}),sets:(st.cur.log[k]||[]).map(cleanSet)})).filter(e=>e.sets.length).reduce(unisciEx,[]);
    if(ex.length) out.push({id:st.cur.id,session:st.cur.session,start:st.cur.start,end:null,inCorso:true,ex});
  }
  return out.sort((a,b)=>a.start-b.start);
}
function buildMaster(){
  const sessions=allSessions(), esercizi={};
  for(const id of Object.keys(EX)){
    const storico=[];
    for(const h of sessions){ const e=h.ex.find(x=>x.ex===id&&x.sets.length);
      if(e) storico.push({data:ymdLocal(h.start),sessione:h.session,...(h.inCorso?{in_corso:true}:{}),...(e.al_posto_di?{al_posto_di:EX[e.al_posto_di]?EX[e.al_posto_di].n:e.al_posto_di}:{}),serie:e.sets.map(s=>s.sec!=null?{sec:s.sec,...(s.extra?{extra:true}:{})}:{kg:s.kg,...(s.u==="lb"?{lb:s.v}:{}),rip:s.reps,rir:s.rir,...(s.raw?{carico:s.raw}:{}),...(s.rt?{rir_testo:s.rt}:{}),...(s.rr?{rip_testo:s.rr}:{}),...(isBar(s)?{attrezzo:"bilanciere",kg_per_lato:s.pv,barra_kg:-2*s.cw}:s.pv!=null?{pacco:s.pv,...(s.rp>1?{carrucola:`${s.rp}:1`}:{}),...(s.cw?{attacco_kg:s.cw}:{}),...(s.gf&&s.gf!==1?{coeff_palestra:s.gf}:{})}:{}),...(s.m?{macchina:s.m}:{}),...(s.att?{attacco:s.att,...(s.as?{attacco_solito:true}:{})}:{}),...(s.dub?{da_chiarire:true}:{}),...(s.note?{nota:s.note}:{}),...(s.tipo?{tipo:s.tipo}:{}),...(s.drop?{passaggi:s.drop.map(d=>({kg:d.kg,...(d.v!=null?{lb:d.v}:{}),rip:d.reps}))}:{}),...(s.extra?{extra:true}:{})})}); }
    const sch=Object.keys(SESSIONS).filter(k=>SESSIONS[k].some(x=>x[0]===id)).map(k=>{const x=SESSIONS[k].find(y=>y[0]===id);return isTimeIt(x)?{sessione:k,giri:x[1],durata:holdTxt(x),pausa_s:x[4]}:{sessione:k,serie:x[1],range:`${x[2]}-${x[3]}`,recupero_s:x[4]};});
    let best=null; const cand=[]; storico.forEach(r=>r.serie.forEach(s=>{ if(s.kg && s.rip && !isProva(s) && !s.da_chiarire && (!s.attacco||s.attacco_solito)){ const d1=s.passaggi&&s.passaggi[0], e=e1rm(d1?d1.kg:s.kg,d1?d1.rip:s.rip,s.rir||0); if((d1?d1.rip:s.rip)<BEST_MIN_REPS) return; const f=(1+Math.min(REP_MAX,d1?d1.rip:s.rip)/30)/(1+Math.min(REP_MAX,(d1?d1.rip:s.rip)+(s.rir||0))/30); cand.push({g:r,v:e,z:e*f,o:{e1rm:Math.round(e*10)/10,kg:s.kg,rip:d1?d1.rip:s.rip,...(d1?{da_drop_set:true}:{}),rir:s.rir,data:r.data,...(s.carico?{carico:s.carico}:{}),...(s.macchina?{macchina:s.macchina}:{})}}); } })); if(cand.length){ const mx=g=>Math.max(...cand.filter(c=>c.g===g).map(c=>c.v)), ul=mx(cand[cand.length-1].g); best=miglioreDi(cand.filter(c=>!altraMacchina(id,mx(c.g),ul))).o; }
    esercizi[id]={nome:EX[id].n,attrezzo:EX[id].kind==="time"?"a tempo (mobilità/stretching)":`${EQ_LABEL[EX[id].eq]||"macchina"} · carico ${modeOf(id)}`,nelle_schede:sch,...(g=>({prossimo_carico:g?g.kg:null,prossimo_carico_testo:g?wTxt(g.v,g.u):null}))(EX[id].kind==="time"?null:nextSugg(id)),miglior_serie_stimata:best,...((st.exNotes||{})[id]?{note_storico:st.exNotes[id]}:{}),storico};
  }
  const sessioni=sessions.map(({chat,chatSynced,...h})=>({...h,chat_file:chatPath(h)}));
  return {app:"gym-coach",version:1,aggiornato:new Date().toISOString(),ciclo_ultimo_passaggio:st.cyclePos>=0?CYCLE[st.cyclePos]:null,cyclePos:st.cyclePos,...(st.program?{programma:st.program}:{}),...(Object.keys(st.myVid).length?{video_personali:st.myVid}:{}),sugg:st.sugg,esercizi_personalizzati:st.custom,note_esercizi:st.exNotes||{},telefono:datiTelefono(),controllo:{versione:APP_VERSION,rev:st.rev,avvii:gcAvvii().slice(-15),recuperi:(st.recuperi||[]).slice(-15),note_pasti_da_inviare:(st.inbox||[]).filter(x=>!x.saved).length,giorni_pasti_da_inviare:(st.foodQ||[]).length},esercizi,sessioni};
}
function masterMd(m){
  let t=`# Gym Coach — master per esercizio\n\nAggiornato: ${new Date(m.aggiornato).toLocaleString("it-IT")}  \nUltimo passaggio del ciclo: ${m.ciclo_ultimo_passaggio||"—"}  \nLe conversazioni di ogni sessione sono nella cartella [chat](chat/).\n`;
  for(const [id,e] of Object.entries(m.esercizi)){
    if(!e.storico.length) continue;
    const sch=e.nelle_schede;
    t+=`\n## ${e.nome}\n\n${e.attrezzo?`Attrezzo: ${e.attrezzo}  \n`:""}${e.note_storico&&e.note_storico.ref?`Nota dallo storico: ${e.note_storico.ref}  \n`:""}Schede: ${!sch.length?"esercizio personalizzato":sch.map(x=>x.giri?`${x.sessione} (${x.giri} giri × ${x.durata})`:`${x.sessione} (${x.serie}×${x.range})`).join(", ")}${sch[0]&&sch[0].giri?"":` · Prossimo carico: ${e.prossimo_carico_testo||"—"}`}\n\n| Data | Sessione | Serie |\n|---|---|---|\n`;
    for(const r of e.storico) t+=`| ${r.data.split("-").reverse().join("/")} | ${r.sessione}${r.in_corso?" (in corso)":""}${r.al_posto_di?` · al posto di ${r.al_posto_di}`:""} | ${r.serie.map(s=>(s.passaggi&&s.passaggi.length?`${s.tipo==="serie continua"?"🔁":"⬇"} ${s.passaggi.map(d=>kgTxt(d.lb!=null?d.lb:d.kg)).join("→")} ${s.passaggi[0].lb!=null?"lb":"kg"} × ${s.passaggi.map(d=>d.rip).join("+")} = ${s.rip} rep · tot ${kgTxt(Math.round(s.passaggi.reduce((a,d)=>a+(d.lb!=null?d.lb:d.kg)*d.rip,0)*10)/10)} · RIR ${s.rir_testo||(s.rir??"?")}`:s.sec!=null?`${s.sec} s ✓`:`${s.carico||(s.lb!=null?`${kgTxt(s.lb)} lb (${kgTxt(Math.round(s.kg*10)/10)} kg)`:`${kgTxt(s.kg)} kg`)} × ${s.rip_testo||s.rip} · RIR ${s.rir_testo||(s.rir??"?")}${s.macchina?` · ${s.macchina}`:""}`)+(s.extra?" (extra)":"")).join(" — ")} |\n`;
  }
  return t;
}
const b64=str=>{ const bytes=new TextEncoder().encode(str); let bin=""; for(let i=0;i<bytes.length;i+=0x8000) bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000)); return btoa(bin); };
const unb64=b=>new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g,"")),c=>c.charCodeAt(0)));
async function gh(path,opt={}){
  const r=await fetch(`https://api.github.com/repos/${st.settings.ghRepo}/contents/${path}`,{...opt,headers:{"Authorization":"Bearer "+st.settings.ghToken,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(opt.body?{"Content-Type":"application/json"}:{})},cache:"no-store"});
  return r;
}
async function ghPut(path,content,msg){
  let sha; const g=await gh(path); if(g.ok) sha=(await g.json()).sha; else if(g.status!==404) throw g.status;
  const r=await gh(path,{method:"PUT",body:JSON.stringify({message:msg,content:b64(content),...(sha?{sha}:{})})});
  if(!r.ok) throw r.status;
}
function syncStatus(){
  if(!st.settings.ghToken) return "Backup automatico non attivo: inserisci repository e token.";
  if(st.sync.pending) return `⚠ Ultimo backup non riuscito${st.sync.err?` (${st.sync.err})`:""}: riprovo da solo.`+(st.sync.last?` Ultimo riuscito: ${new Date(st.sync.last).toLocaleString("it-IT")}.`:"");
  return st.sync.last?`✓ Ultimo backup: ${new Date(st.sync.last).toLocaleString("it-IT")}.`:"Nessun backup ancora eseguito.";
}
let syncing=null, syncAgain=false;
async function syncNow(quiet,solo){
  if(!st.settings.ghToken||!st.settings.ghRepo) return;
  if(syncing){ syncAgain=true; return syncing; }
  if(!solo&&!st.sync.daFare){ st.sync.daFare=true; save(); }   // resta segnato finché il backup completo non è finito: se l'app viene chiusa a metà, riparte alla riapertura
  syncing=(async()=>{
    try{
      if(!SP.remotoOk) await controllaGitHub();   // mai sopra un backup che contiene sedute che qui mancano
      const m=buildMaster(), when=new Date().toLocaleString("it-IT");
      await ghPut("master.json",JSON.stringify(m,null,1),`Backup ${when}`);
      if(solo){ if(st.cur&&st.cur.chat.length) await ghPut(chatPath(st.cur),chatMd({...st.cur,chat:chatPlain(st.cur.chat)}),`Chat ${when}`); st.sync={pending:false,last:Date.now(),err:"",...(st.sync.daFare?{daFare:true}:{})}; save(); return; }
      await ghPut("master.md",masterMd(m),`Backup ${when}`);
      if(st.cur && st.cur.chat.length) await ghPut(chatPath(st.cur),chatMd({...st.cur,chat:chatPlain(st.cur.chat)}),`Chat ${when}`);
      if(st.interpNew){ st.interpNew=false; try{ await ghPut("chat/_interpretazioni.md",interpMd(),`Interpretazioni ${when}`); }catch(e){ st.interpNew=true; throw e; } }
      for(const h of st.history){ if(h.chat && !h.chatSynced){ await ghPut(chatPath(h),chatMd(h),`Chat ${when}`); h.chatSynced=true; save(); } }
      st.sync={pending:false,last:Date.now(),err:""}; save();
      if(st.cur && !quiet) sys("☁ Backup salvato su GitHub");
      else if(st.cur) sys("☁ Backup salvato");
    }catch(e){
      const code=typeof e==="number"?e:0, gia=st.sync.pending;
      st.sync.pending=true; st.sync.err= code===401?"token non valido o scaduto": code===403?"il token non ha il permesso Contents: read and write": code===404?"repository non trovato o non accessibile al token": "nessuna connessione"; save();
      if(st.cur&&!(solo&&gia)) sys("⚠ Backup non riuscito: "+st.sync.err+". Riprovo più tardi.");
    }
  })();
  await syncing; syncing=null;
  if(syncAgain){ syncAgain=false; return syncNow(true); }
}
/* impostazioni e dati che prima stavano solo sul telefono. Mai chiavi o token */
function datiTelefono(){ const set=Object.fromEntries(Object.entries(st.settings).filter(([k])=>!/key|token/i.test(k))), ui=Object.fromEntries(Object.entries(st.ui).filter(([k])=>!/^music2?$/.test(k)));
  return {settings:set,ui,...Object.fromEntries(["gymDone","gymRatio","progDal","exNames","foodCards","preps","eliminate"].filter(k=>st[k]!=null).map(k=>[k,st[k]]))}; }
const eliminata=id=>{ (st.eliminate ||= {})[id]=Date.now(); const K=Object.keys(st.eliminate); if(K.length>80) delete st.eliminate[K[0]]; };
const sedutaTxt=h=>`${h.session} del ${dateTxt(h.start)} (${nSerieEx(h.ex)} serie)`;
/* scrive cosa mancava e da dove è tornato: resta nel backup e si vede in ⚙ → Controlla i dati */
function segnaRecupero(fonte,cosa){ (st.recuperi ||= []).push({t:Date.now(),fonte,cosa}); st.recuperi=st.recuperi.slice(-20); save(); setTimeout(()=>{ const T=`🛟 <b>Mancavano dei dati: recuperati da ${esc(fonte)}.</b><br>${cosa.map(esc).join("<br>")}`; try{ if(st.cur) bot(T); else { render(); openSheet("Dati recuperati",`<p>${T}</p>`); } }catch(e){} },400); }
/* unisce un backup al telefono: aggiunge solo ciò che manca, non toglie e non sovrascrive */
function unisciMaster(m){ const vuoto=!st.history.length&&!st.cur, via=st.eliminate||{}, ids=new Set(st.history.map(h=>h.id)), out=[];
  if(vuoto&&m.telefono){ const t=m.telefono, pr=/key|token/i; st.settings={...st.settings,...Object.fromEntries(Object.entries(t.settings||{}).filter(([k])=>!pr.test(k)))}; st.ui={...t.ui,...st.ui}; ["gymDone","gymRatio","progDal","exNames","foodCards","preps","eliminate"].forEach(k=>{ if(t[k]!=null&&(st[k]==null||!Object.keys(st[k]).length)) st[k]=t[k]; }); }
  mergeCustom(m.esercizi_personalizzati); mergeNotes(m.note_esercizi);
  (m.sessioni||[]).forEach(h=>{ if(h&&h.ex) unisciCalf(h); if(!h||!h.id||ids.has(h.id)||via[h.id]||(st.cur&&st.cur.id===h.id)) return; const {inCorso,chat_file,...x}=h; if(inCorso) x.end=Date.parse(m.aggiornato)||h.start; st.history.push({...x,chatSynced:true}); out.push(h); });
  if(out.length) st.history.sort((a,b)=>a.start-b.start);
  mergeSugg(m.sugg);
  if(m.programma&&!st.cur&&(vuoto||!st.program)){ st.program=m.programma; applyProgram(st.program); }
  if(m.video_personali) Object.entries(m.video_personali).forEach(([k,v])=>{ if(!st.myVid[k]){ st.myVid[k]=v; applyMyVid(k); } });
  if(vuoto&&typeof m.cyclePos==="number") st.cyclePos=m.cyclePos; else if(out.length) recomputeCycle();
  return out; }
async function leggiMaster(){ const r=await fetch(`https://api.github.com/repos/${st.settings.ghRepo}/contents/master.json`,{headers:{"Authorization":"Bearer "+st.settings.ghToken,"Accept":"application/vnd.github.raw","X-GitHub-Api-Version":"2022-11-28"},cache:"no-store"}); if(r.status===404) return null; if(!r.ok) throw r.status; return JSON.parse(await r.text()); }
/* una volta a ogni avvio, e sempre prima del primo backup */
async function controllaGitHub(){ if(!st.settings.ghToken||!st.settings.ghRepo) return null; let m; try{ m=await leggiMaster(); }catch(e){ if(e instanceof SyntaxError){ gcLog({tipo:"backup illeggibile",msg:"master.json"}); SP.remotoOk=true; return null; } throw e; }
  if(m){ const out=unisciMaster(m); if(out.length){ save(); segnaRecupero("GitHub",out.length>6?[`${out.length} sedute, dal ${dateTxt(out[0].start)} al ${dateTxt(out[out.length-1].start)}`]:out.map(sedutaTxt)); } }
  SP.remotoOk=true; return m; }
/* il telefono ha perso i dati, li ha rovinati o è tornato indietro: rimetto lo specchio intero */
async function recuperaDaCopia(){ const u=await COPIE.get("ultimo").catch(()=>null); if(!u) return false; if(sessionStorage.getItem("gc_recupero")===String(u.rev)) return false; sessionStorage.setItem("gc_recupero",String(u.rev));
  const s=JSON.parse(u.stato), qui=new Set(st.history.map(h=>h.id)), via=st.eliminate||{}, M=s.history.filter(h=>!qui.has(h.id)&&!via[h.id]);
  (s.recuperi ||= []).push({t:Date.now(),fonte:"copia sul telefono",cosa:[SP.rotto?"memoria rovinata":!st.history.length?"memoria vuota":"ultime modifiche mancanti",...(M.length>6?[M.length+" sedute"]:M.map(sedutaTxt)),...(s.cur?["seduta in corso: "+s.cur.session]:[])],mostra:true});
  s.rev=Math.max(s.rev||0,st.rev||0)+1; if(!s.settings.ghToken&&st.settings.ghToken) s.settings=st.settings; 
  try{ localStorage.setItem(LS,JSON.stringify(s)); }catch(e){ ["gc_food","gc_duetto",GC_ROTTO].forEach(k=>localStorage.removeItem(k)); s.history.slice(0,-3).forEach(h=>{ if(h.chatSynced) delete h.chat; }); try{ localStorage.setItem(LS,JSON.stringify(s)); }catch(_){ return false; } }
  location.reload(); return true; }
async function controlloAvvio(){ try{ navigator.storage&&navigator.storage.persist&&navigator.storage.persist().catch(()=>{}); }catch(e){}
  let u=null; try{ u=await COPIE.get("ultimo"); }catch(e){}
  if(u&&(SP.rotto||(u.rev||0)>SP.revAvvio)&&await recuperaDaCopia()) return;
  if(SP.chiavi) Object.entries(SP.chiavi).forEach(([k,v])=>{ if(!st.settings[k]) st.settings[k]=v; });   // nessuna seconda copia: con il token rimetto tutto da GitHub
  if(u) try{ SP.ids=new Set(JSON.parse(u.stato).history.map(h=>h.id)); }catch(e){} SP.pronto=true; save();
  const z=(st.recuperi||[]).filter(x=>x.mostra); if(z.length){ z.forEach(x=>delete x.mostra); save(); const T=`🛟 <b>Mancavano dei dati: recuperati dalla ${esc(z[0].fonte)}.</b><br>${z[0].cosa.map(esc).join("<br>")}`; if(st.cur) bot(T); else openSheet("Dati recuperati",`<p>${T}</p>`); }
  setTimeout(async()=>{ try{ const m=await controllaGitHub(), ids=new Set(((m&&m.sessioni)||[]).filter(h=>!h.inCorso).map(h=>h.id));
      if(m&&st.history.some(h=>!ids.has(h.id)||h.chat&&!h.chatSynced)) syncNow(true);   // su GitHub manca la chiusura o la chat di una seduta
      await controllaPasti(); const A=gcAvvii(); if(A.some(x=>x.nuovo)){ localStorage.setItem("gc_avvii",JSON.stringify(A.map(({nuovo,...x})=>x))); syncNow(true); } }catch(e){} },2500); }
/* pasti: un giorno che è sul telefono ma non su GitHub viene rimandato da solo */
async function controllaPasti(){ if(!st.settings.ghToken) return []; await loadFood(true); if(!food||food.err||food.none) return null; const G=new Set(food.alimenti.map(r=>r.data)), lim=ymdLocal(Date.now()-40*864e5), out=[];
  Object.entries(st.mealDays||{}).forEach(([d,x])=>{ if(d<lim||!x.meals||!x.meals.length||G.has(d)||(st.foodQ||[]).some(j=>j.date===d)) return; mdQueueSave(d); out.push(d); });
  if(out.length) segnaRecupero("telefono",out.map(d=>"pasti del "+d.split("-").reverse().join("/")+" rimandati a GitHub")); return out; }
/* ⚙ → Controlla i dati: confronto tra le tre copie */
async function openControllo(){ openSheet("Controllo dei dati","<p class='muted'>Confronto telefono, seconda copia e GitHub…</p>"); let u=null,m=null,ge="",pa=null; const riga=(n,H,q)=>`<tr><td>${n}</td><td>${H?H.length:"—"}</td><td>${H?H.reduce((a,h)=>a+nSerieEx(h.ex),0):"—"}</td><td>${q||"—"}</td></tr>`;
  try{ u=await COPIE.get("ultimo"); }catch(e){} const prima=st.history.length; try{ m=await controllaGitHub(); pa=await controllaPasti(); }catch(e){ ge=typeof e==="number"?"GitHub "+e:"nessuna connessione"; }
  const L=st.history, fin=h=>!h.inCorso, mU=u?JSON.parse(u.stato).history:null, mG=m?(m.sessioni||[]).filter(fin):null, gg=t=>new Date(t).toLocaleString("it-IT",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  const giu=mG?L.filter(h=>{ const g=mG.find(x=>x.id===h.id); return g&&nSerieEx(g.ex)!==nSerieEx(h.ex); }):[], noG=mG?L.filter(h=>!mG.some(x=>x.id===h.id)):[], inv=(st.inbox||[]).filter(x=>!x.saved).length+(st.foodQ||[]).length, A=gcAvvii().slice(-5).reverse(), R=(st.recuperi||[]).slice(-5).reverse();
  const ok=mG&&!giu.length&&!noG.length&&!inv&&L.length===prima;
  openSheet("Controllo dei dati",`<p><b>${ok?"✓ Non manca niente: le copie coincidono.":ge?"⚠ GitHub non raggiungibile ("+esc(ge)+"): confronto solo le copie sul telefono.":"⚠ Le copie non coincidono ancora."}</b></p>
    <table class="stt"><thead><tr><th>Copia</th><th>Sedute</th><th>Serie</th><th>Aggiornata</th></tr></thead><tbody>${riga("Telefono",L,"adesso")}${riga("Seconda copia",mU,u&&gg(u.at))}${riga("GitHub",mG,m&&gg(Date.parse(m.aggiornato)))}</tbody></table>
    ${L.length>prima?`<p>🛟 Recuperate ora ${L.length-prima} sedute.</p>`:""}${noG.length?`<p>Non ancora su GitHub: ${noG.map(h=>esc(sedutaTxt(h))).join(", ")}. Le mando adesso.</p>`:""}
    ${giu.length?`<p>Numero di serie diverso:<br>${giu.map(h=>`${esc(sedutaTxt(h))}, su GitHub ${nSerieEx(mG.find(x=>x.id===h.id).ex)}`).join("<br>")}</p>`:""}
    <p>Pasti: ${inv?`${inv} da inviare, riprovo da solo`:ge?"non controllati":"tutti su GitHub"}${pa&&pa.length?` · rimandati ${pa.length} giorni`:""}.</p>
    ${R.length?`<h3>Recuperi</h3><p class="muted">${R.map(x=>`${gg(x.t)} · da ${esc(x.fonte)}: ${x.cosa.map(esc).join(", ")}`).join("<br>")}</p>`:""}${A.length?`<h3>Problemi all'avvio</h3><p class="muted">${A.map(x=>`${gg(x.t)} · ${esc(x.tipo)}${x.msg?": "+esc(x.msg):""}`).join("<br>")}</p>`:""}`);
  if(noG.length) syncNow(true); }
const riprovaSync=()=>{ if((st.sync.pending||st.sync.daFare)&&!syncing&&navigator.onLine!==false) syncNow(true); };
window.addEventListener("online",riprovaSync); document.addEventListener("visibilitychange",()=>{ if(!document.hidden) setTimeout(riprovaSync,1200); });
if(st.sync.pending||st.sync.daFare) setTimeout(riprovaSync,1500);

/* coefficienti nuova palestra (dal 16/12) calcolati dalle serie (massimale stimato là ÷ qui) e arrotondati per difetto: meglio sottostimare che gonfiare i carichi. Si applicano una volta, anche alle serie di oggi. */
const GYM_FROM=Date.parse("2026-12-16T00:00:00+07:00"), GYM_SET={lat_pd:1.25,cx_seated_row:1.28,sa_pd:0.58};
(st.gymDone ||= {});
{ const fixGf=s=>{ if(s&&s.pv!=null&&!s.gf&&!(s.rp>1)&&!s.cw&&s.kg!=null){ const r=s.kg/toKg(s.pv,unitOf(s)); if(r>1.05||r<0.95) s.gf=Math.round(r*1000)/1000; } };
  st.history.forEach(h=>{ if(h.start>=GYM_FROM) h.ex.forEach(e=>e.sets.forEach(fixGf)); }); if(st.cur) curList().forEach((y,k)=>setsOf(k).forEach(fixGf)); }
Object.entries(GYM_SET).forEach(([id,f])=>{ if(st.gymDone[id]===f) return; (st.gymRatio ||= {})[id]=f;
  const fx=s=>{ if(s&&s.kg!=null&&s.sec==null&&!s.drop) adjustSet(s,s.rp||1,s.cw||0,f); };
  st.history.forEach(h=>{ if(h.start>=GYM_FROM) h.ex.forEach(e=>{ if(e.ex===id) e.sets.forEach(fx); }); });
  if(st.cur && st.cur.start>=GYM_FROM) curList().forEach((y,k)=>{ if(y[0]===id) setsOf(k).forEach(fx); });
  st.gymDone[id]=f; save(); setTimeout(()=>{ try{ syncNow(); }catch(e){} },3000); });
/* a ogni avvio e a ogni sincronizzazione: esercizi creati a mano che sono lo STESSO di uno esistente → un solo storico */
function mergeSame(){ let n=0; Object.keys(st.custom).forEach(cid=>{ const c=st.custom[cid]; if(!c||!c.n||c.kind==="time"||!EX[cid]||Object.values(EX_ALIAS).includes(cid)) return;
    const to=exSameId(EX[cid].n0||c.n); if(!to||to===cid||!EX[to]||EX[to].kind==="time") return; const nm=EX[cid].n; mergeExInto(cid,to); recomputeSugg(to); n++; console.info("uniti:",nm,"→",EX[to].n); });
  if(n){ VX=null; save(); setTimeout(()=>{ try{ syncNow(); }catch(e){} },3000); } return n; }
mergeSame();

render();
/* ---------------- pagina scorrevole: video in alto, chat che si allarga scorrendo ----------------
   #workout scorre; la parte bassa (chat + barra) ha altezza = schermo − parte di video ancora visibile,
   e uno spaziatore invisibile mantiene costante la lunghezza della pagina. */
(function(){
  const W=$("#wscroll"), top=$("#wtop"), dock=$("#dock"), sp=$("#wspacer"), chat=$("#chat");
  let raf=0;
  function fit(){
    raf=0; if($("#workout").hidden||!W.clientHeight) return;
    const H=top.offsetHeight, ch=W.clientHeight, vis=Math.max(0,Math.min(H,H-W.scrollTop));
    const atBottom = chat.scrollHeight-chat.scrollTop-chat.clientHeight < 40;
    dock.style.height=(ch-vis)+"px"; sp.style.height=vis+"px";
    if(document.body.classList.contains("chatfull")!==(vis<46)){ document.body.classList.toggle("chatfull", vis<46); fitName(); }   // video fuori schermo: la parte alta della chat va sotto i tasti ☰ e ⟳
    if(atBottom) chat.scrollTop=1e9;
  }
  const req=()=>{ if(!raf) raf=requestAnimationFrame(fit); };
  W.addEventListener("scroll",req,{passive:true});
  window.addEventListener("resize",req);
  if(window.ResizeObserver){ const ro=new ResizeObserver(req); ro.observe(W); ro.observe(top); }
  window.fitDock=fit;
  window.showVideosTop=()=>{ W.scrollTo({top:0,behavior:"smooth"}); };
  window.showChatFull=()=>{ W.scrollTo({top:top.offsetHeight,behavior:"smooth"}); };
  $("#msg").addEventListener("focus",()=>setTimeout(()=>showChatFull(),60));
})();
window.__appOk=true; window.gcPartita&&gcPartita();

/* grafici: trascina il dito per leggere i valori (punto o colonna più vicini), con una linea guida verticale */
(function chartScrub(){
  let wrap=null, last=null;
  const pick=(w,x,y)=>{ let best=null, bd=1e9;
    w.querySelectorAll(".hit").forEach(c=>{ const r=c.getBoundingClientRect(); const cx=r.left+r.width/2, cy=r.top+r.height/2; const d=Math.abs(cx-x)*4+Math.abs(cy-y)*(r.height>60?0:1); if(d<bd){ bd=d; best=c; } });
    return best; };
  const show=(w,x,y)=>{ const c=pick(w,x,y); if(!c) return;
    let xh=w.querySelector(".xhair"); if(!xh){ xh=document.createElement("div"); xh.className="xhair"; w.appendChild(xh); }
    const r=w.getBoundingClientRect(), cr=c.getBoundingClientRect(); xh.style.left=(cr.left-r.left+cr.width/2)+"px"; xh.hidden=false;
    if(c!==last){ last=c; c.dispatchEvent(new MouseEvent("click",{bubbles:true})); }
    // l'etichetta va sopra il grafico (non copre i punti); se sopra non c'è spazio sullo schermo, sotto
    const tip=w.querySelector(".tip"); if(tip&&!tip.hidden){ const th=tip.offsetHeight, tw=tip.offsetWidth, sb=(w.closest("#sheetBody")||document.body).getBoundingClientRect();
      const above=r.top-th-6>=Math.max(0,sb.top); tip.style.top=(above?-th-6:r.height+4)+"px";
      tip.style.left=Math.min(r.width-tw,Math.max(0,cr.left-r.left+cr.width/2-tw/2))+"px"; } };
  document.addEventListener("pointerdown",ev=>{ const w=ev.target.closest&&ev.target.closest(".chartwrap"); if(!w||!w.querySelector(".hit")) return; wrap=w; last=null; show(w,ev.clientX,ev.clientY); },{passive:true});
  document.addEventListener("pointermove",ev=>{ if(wrap) show(wrap,ev.clientX,ev.clientY); },{passive:true});
  const end=()=>{ wrap=null; };
  document.addEventListener("pointerup",end); document.addEventListener("pointercancel",end);
  // il tocco è già gestito al pointerdown: il click reale non deve chiudere l'etichetta; fuori dai grafici chiude tutto
  document.addEventListener("click",ev=>{ if(!ev.isTrusted) return; const w=ev.target.closest&&ev.target.closest(".chartwrap");
    if(w&&w.querySelector(".hit")){ ev.stopPropagation(); return; }
    document.querySelectorAll(".chartwrap .tip,.xhair").forEach(x=>x.hidden=true); },true);
})();

/* ---------------- 🍽 diario alimentare: incolla il riepilogo, descrivi il pasto o inseriscilo a mano ----------------
   Salva in alimentazione/ del repository dei dati: giorni.csv (totali del giorno), pasti.csv (un pasto per riga)
   e alimenti.csv (un alimento per riga). Se non c'è rete il giorno resta in coda sul telefono e viene salvato dopo. */
const FD_DAY0=Date.UTC(2026,7,22);   // giorno 1 = 22/08/2026
const fdNum=v=>v===""||v==null||isNaN(+String(v).replace(",","."))?null:+String(v).replace(",",".");
const fdR1=v=>v==null?"":String(Math.round(v*10)/10);
const ymdLocal=t=>{ const d=new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const dayNo=ymd=>Math.round((Date.UTC(+ymd.slice(0,4),+ymd.slice(5,7)-1,+ymd.slice(8,10))-FD_DAY0)/864e5)+1;
const csvCell=v=>{ v=v==null?"":String(v); return /[",\n]/.test(v)?`"${v.replace(/"/g,'""')}"`:v; };
const toCSV=(head,rows,eol="\n")=>[head.join(","),...rows.map(r=>head.map(k=>csvCell(r[k])).join(","))].join(eol)+eol;
const FD_LO=0.925, FD_HI=1.05;
function fdTargetCols(t){ const r=v=>Math.round(v*10)/10;
  return {target:`${String(t.k).replace(/\B(?=(\d{3})+(?!\d))/g,".")} kcal · ${t.p} g`,kcal_min:r(t.k*FD_LO),kcal_max:r(t.k*FD_HI),proteine_min_g:r(t.p*FD_LO),proteine_max_g:r(t.p*FD_HI),carboidrati_min_g:r(t.c*FD_LO),carboidrati_max_g:r(t.c*FD_HI),grassi_min_g:r(t.g*FD_LO),grassi_max_g:r(t.g*FD_HI)}; }
/* stato salvato nel diario: stesse soglie dei colori (PCT_SCALE) */
const fdState=(v,t)=>v==null||!t?"":pctStato(v/t);
let fdFlushing=null;
async function flushFoodQ(){
  if(fdFlushing) return fdFlushing;
  fdFlushing=(async()=>{
    if(!(st.foodQ||[]).length) return true;
    if(!st.settings.ghToken||!st.settings.ghRepo) return false;
    try{ for(const dir of [...new Set(st.foodQ.map(j=>j.dir||"alimentazione/"))]){ const jobs=st.foodQ.filter(j=>(j.dir||"alimentazione/")===dir);
      const get=async f=>{ const r=await gh(dir+f); if(r.status===404) return {rows:[],sha:null,head:[],eol:"\r\n"}; if(!r.ok) throw r.status; const j=await r.json(); const txt=unb64(j.content); return {rows:parseCSV(txt),sha:j.sha,eol:txt.includes("\r\n")?"\r\n":"\n",head:(txt.split(/\r?\n/)[0]||"").split(",").map(x=>x.trim()).filter(Boolean)}; };
      const H=(F,base)=>[...F.head,...base.filter(k=>!F.head.includes(k))];
      const put=async(f,content,sha,msg)=>{ const r=await gh(dir+f,{method:"PUT",body:JSON.stringify({message:msg,content:b64(content),...(sha?{sha}:{})})}); if(!r.ok) throw r.status; };
      const [G,P,A]=await Promise.all([get("giorni.csv"),get("pasti.csv"),get("alimenti.csv")]);
      const dates=[];
      for(const job of jobs){
        const n=dayNo(job.date); dates.push(job.date);
        /* i pasti inseriti a mano su GitHub ("correzione Claude") che il telefono non conosce non vanno mai cancellati */
        let keepP=[], keepA=[];
        if(job.replace){ const skip=new Set([...job.meals.map(m=>String(m.pasto).toLowerCase()),...(((st.mealDays||{})[job.date]||{}).deleted||[])]);
          keepA=A.rows.filter(r=>r.data===job.date&&String(r.fonte||"").includes("correzione Claude")&&!skip.has(String(r.pasto).toLowerCase()));
          const names=new Set(keepA.map(r=>r.pasto)); keepP=P.rows.filter(r=>r.data===job.date&&names.has(r.pasto));
          P.rows=P.rows.filter(r=>r.data!==job.date); A.rows=A.rows.filter(r=>r.data!==job.date); P.rows.push(...keepP); A.rows.push(...keepA); }
        job.meals.forEach(m=>{ P.rows.push({giorno:n,data:job.date,pasto:m.pasto,descrizione:m.desc,kcal:fdR1(m.kcal),proteine_g:fdR1(m.p),carboidrati_g:fdR1(m.c),grassi_g:fdR1(m.g)});
          (m.foods||[]).forEach(f=>A.rows.push({giorno:n,data:job.date,pasto:m.pasto,alimento:f.nome,quantita:f.q,kcal:fdR1(f.kcal),proteine_g:fdR1(f.p),carboidrati_g:fdR1(f.c),grassi_g:fdR1(f.g),fonte:f.src||m.src||"diario",affidabilita:f.aff||""})); });
        // totali del giorno: dall'app esterna se il giorno è stato incollato intero, altrimenti somma dei pasti salvati
        const dm=P.rows.filter(r=>r.data===job.date), s=k=>{ const v=dm.map(r=>fdNum(r[k])).filter(x=>x!=null); return v.length?Math.round(v.reduce((a,b)=>a+b,0)*10)/10:null; };
        const useT=job.replace&&!keepP.length&&job.tot&&job.tot.kcal!=null;
        const old=G.rows.find(r=>r.data===job.date)||{};
        // aggiunta a un giorno già salvato: totali precedenti + nuovi pasti (i vecchi pasti possono non avere tutti i macro)
        const add=k=>{ const a=fdNum(old[{kcal:"kcal",p:"proteine_g",c:"carboidrati_g",g:"grassi_g"}[k]]), v=job.meals.map(m=>m[k]).filter(x=>x!=null), n=v.reduce((x,y)=>x+y,0); return a==null&&!v.length?null:Math.round(((a||0)+n)*10)/10; };
        const app=!job.replace&&old.data;
        const tv=(k,col)=>useT&&job.tot[k]!=null?job.tot[k]:app?add(k):s(col);
        const row={giorno:n,data:job.date,kcal:Math.round(tv("kcal","kcal")||0),proteine_g:fdR1(tv("p","proteine_g")),carboidrati_g:fdR1(tv("c","carboidrati_g")),grassi_g:fdR1(tv("g","grassi_g")),
          giorno_completo:job.complete?"sì":"no",...(old.target&&!job.replace?Object.fromEntries(Object.keys(job.target).map(k=>[k,old[k]??job.target[k]])):job.target),nota:job.nota||(job.replace?"":old.nota)||""};
        { const tg=old.target&&!job.replace?{k:fdNum(old.kcal_min)/FD_LO,p:fdNum(old.proteine_min_g)/FD_LO,c:fdNum(old.carboidrati_min_g)/FD_LO,g:fdNum(old.grassi_min_g)/FD_LO}:job.tgt;
          row.stato_kcal=fdState(fdNum(row.kcal),tg.k); row.stato_proteine=fdState(fdNum(row.proteine_g),tg.p); row.stato_carboidrati=fdState(fdNum(row.carboidrati_g),tg.c); row.stato_grassi=fdState(fdNum(row.grassi_g),tg.g); }
        G.rows=G.rows.filter(r=>r.data!==job.date); G.rows.push(row);
      }
      const by=(a,b)=>a.data<b.data?-1:a.data>b.data?1:0;
      G.rows.sort(by); P.rows.sort(by); A.rows.sort(by);
      const msg=(dir.includes("prova")?"Prova app — ":"")+"Diario alimentare: "+[...new Set(dates)].join(", ");
      await put("pasti.csv",toCSV(H(P,["giorno","data","pasto","descrizione","kcal","proteine_g","carboidrati_g","grassi_g"]),P.rows,P.eol),P.sha,msg);
      await put("alimenti.csv",toCSV(H(A,["giorno","data","pasto","alimento","quantita","kcal","proteine_g","carboidrati_g","grassi_g","fonte","affidabilita"]),A.rows,A.eol),A.sha,msg);
      await put("giorni.csv",toCSV(H(G,["giorno","data","kcal","proteine_g","carboidrati_g","grassi_g","giorno_completo","target","kcal_min","kcal_max","proteine_min_g","proteine_max_g","carboidrati_min_g","carboidrati_max_g","grassi_min_g","grassi_max_g","stato_kcal","stato_proteine","stato_carboidrati","stato_grassi","nota"]),G.rows,G.eol),G.sha,msg);
      // testo originale del recap, per il confronto
      for(const job of jobs) if(job.raw){ await put(`recap/${job.date}.txt`,job.raw,(await (async()=>{ const r=await gh(dir+`recap/${job.date}.txt`); return r.ok?(await r.json()).sha:null; })()),msg); }
      st.foodQ=st.foodQ.filter(j=>!jobs.includes(j)); save(); }
      food=null; try{ localStorage.removeItem("gc_food"); }catch(e){}
      return true;
    }catch(e){ st.foodQErr=`${typeof e==="number"?"GitHub "+e:(e&&e.message)||e} · ${new Date().toLocaleTimeString("it-IT")}`; save(); return false; }
  })();
  try{ return await fdFlushing; } finally{ fdFlushing=null; }
}
window.addEventListener("online",()=>{ if((st.foodQ||[]).length) flushFoodQ(); });
window.addEventListener("online",()=>{ if((st.inbox||[]).some(x=>!x.saved)) flushInbox(); }); setTimeout(()=>{ if((st.inbox||[]).some(x=>!x.saved)) flushInbox(); },4000);
if((st.foodQ||[]).length) setTimeout(flushFoodQ,4000);
$("#btnFood").onclick=()=>openFoodDash();
/* ---------------- 🍽 Pasti: scrivi i pasti come in chat, l'AI li calcola e risponde con le tabelle del diario (formato V4.5) ----------------
   Ogni giorno: st.mealDays[data] = {meals:[{pasto,foods:[{nome,q,kcal,p,c,g,aff}]}], chat:[{r:"u"|"a",t,html}], closed}.
   Dopo ogni aggiornamento il giorno intero viene salvato in alimentazione/ (sostituisce lo stesso giorno, senza duplicati). */
const MD_KG=84.5;
/* target dal diario (ultimo giorno salvato: minimo = 92,5% del target), altrimenti quello delle impostazioni */
function mdTarget(){ const g=(food&&food.giorni)||[]; for(let i=g.length-1;i>=0;i--){ const r=g[i], k=fdNum(r.kcal_min);
    if(k&&fdNum(r.carboidrati_min_g)) return {k:Math.round(k/0.925),p:Math.round(fdNum(r.proteine_min_g)/0.925),c:Math.round(fdNum(r.carboidrati_min_g)/0.925),g:Math.round(fdNum(r.grassi_min_g)/0.925)}; }
  return {k:2675,p:170,c:330,g:75}; }
const MD_RULES=`Sei il responsabile del diario alimentare. L'utente scrive in italiano (a volte con errori o dettato vocale) i pasti consumati: ogni alimento descritto è consumato, salvo indicazione contraria.
Regole:
- Una riga per alimento o ingrediente; separa albumi e tuorli, scarti, brodo bevuto e avanzato. Conta solo l'olio e i condimenti ingeriti.
- Quantità: peso misurato > quantità dichiarata > conversione volumetrica concordata > stima. Usa "~" per le stime. Per le polveri scrivi volume e peso equivalente, es. "40 ml (~15,1 g)". Per alimenti a pezzi numero e peso edibile stimato.
- Valori: etichetta verificata > produttore > banca dati attendibile > stima centrale. Mai intervalli min/max: un solo valore centrale.
- Affidabilità per alimento: "Alta", "Media" o "Bassa".
- Nomi dei pasti: "Colazione", "Pranzo", "Cena", "Snack 1", "Snack 2"… in ordine cronologico; "Snack N." solo per lo snack prima di dormire. Vietati: Colazione 2, Snack senza numero, Spuntino, Snack sera.
- Le aggiunte allo stesso pasto vanno nello stesso pasto: restituisci il pasto completo (alimenti già registrati + nuovi). Le correzioni sostituiscono i dati precedenti. Non duplicare e non inventare.
- Se qualcosa non è chiaro (quantità mancante decisiva, unità ambigua g/ml, prodotto incerto) NON registrare quel pasto: scrivi cosa hai capito e fai domande brevi.
Riferimenti fissi:
- Nitro-Tech Whey Gold (whey dell'utente, "whey", "nutritech"): 34 g = 90 ml; per 34 g 130 kcal, P 24, C 3, F 2,5.
- Yogurt dell'utente (naturale locale): per 100 g 70 kcal, P 4,75, C 5,15, F 3,65.
- Cereali dell'utente: Netto Corn flakes (per 100 g 385 kcal, P 8, C 84, F 1,1) e Netto Pétales 3 cereali (per 100 g 386 kcal, P 8, C 82, F 2). "Cereali mix" = metà Netto Corn flakes e metà Netto 3 cereali (due righe). I Kellogg's Corn Flakes solo se li nomina esplicitamente.
- Burro d'arachidi: 6 kcal/g, P 0,25, C 0,2, F 0,5 per g; 1 cucchiaio ≈ 16 g. Pane quadrato ≈ 27 g a fetta.
- Shake e polveri: se l'utente non scrive il liquido è acqua (0 kcal); non chiederlo. Il latte c'è solo se lo scrive.
- Cacao amaro in polvere ≈ 0,375 g/ml. Banana edibile in volume ≈ 0,64 g/ml.
Preparazioni mangiate in più volte (ragù, purè, shake, pollo cotto per più pasti…):
- Quando l'utente descrive una preparazione intera mettila in "preparazioni_nuove" con gli ingredienti INTERI (quantità totali) e "peso_totale_g" (resa finale) se noto, altrimenti null. Se la mangia subito in parte, nel pasto aggiungi la porzione come alimento con "prep" (nome della preparazione) e "frazione" (quota dell'intera: "un quinto" = 0.2, 550 g su 1.100 g = 0.5). Per queste righe NON calcolare kcal e macro: li calcola l'app.
- Se più avanti dice di averne mangiata un'altra parte, usa la preparazione aperta indicata nel contesto con "prep" e "frazione". Se indica i grammi ma la resa non è nota, chiedi il peso totale. Se comunica la resa, mettila in "preparazioni_aggiorna".
Controlli (scrivili in "anomalie", brevi): quantità poco plausibili, possibili doppioni con pasti già registrati, pasti principali che sembrano mancare rispetto all'ora attuale, preparazione usata oltre il 100%, valori incoerenti.
Schede: se un alimento corrisponde a una scheda dell'elenco, scrivi il suo nome ESATTO in "scheda" e la quantità in numeri in "g", "ml" o "pezzi". Cucchiai e cucchiaini NON convertirli: metti il numero in "cucchiai" o "cucchiaini" (1,5 se "colmo"), li converte l'app. Misurini, tazze e bicchieri convertili in ml; fette e pezzi in "pezzi". In quel caso kcal e macro li calcola l'app dalla scheda: puoi lasciarli 0. Solo se nessuna scheda corrisponde lascia "scheda" vuota e stima kcal e macro; in quel caso compila SEMPRE anche "nome_en" (nome in inglese nello stile USDA, poche parole chiave, es. "chicken thigh raw", "rice white cooked"), "marca" (marca e prodotto se è un confezionato, altrimenti "") e "g" (peso in grammi, stimato se serve): l'app cercherà i valori online. Precedenza tra schede simili: fonte etichetta > standard > storico. Scegli la scheda cruda o cotta secondo come l'utente ha pesato.
Ordine dei pasti: per ogni pasto metti "ora" (HH:MM) se l'utente la dice o si capisce ("a metà mattina" 10:30, "dopo pranzo" 15:30, "prima di cena" 18:30, "mi ero dimenticato la colazione" 08:00), altrimenti null. Un pasto NUOVO non deve mai avere il nome di un pasto già registrato: per uno snack nuovo usa il primo numero libero (la numerazione per ora la rifà l'app). Se l'utente corregge un pasto esistente usa il suo nome e metti "correzione": true.
Rispondi SOLO con JSON valido:
{"capito":"una frase su cosa hai registrato o capito","domande":["…"],"pasti":[{"pasto":"Colazione","ora":null,"correzione":false,"alimenti":[{"nome":"","quantita":"","scheda":"","g":null,"ml":null,"pezzi":null,"cucchiai":null,"cucchiaini":null,"nome_en":"","marca":"","kcal":0,"p":0,"c":0,"f":0,"aff":"Media"}]}],"elimina":["nome pasto da togliere"],"rinomina":[["vecchio","nuovo"]],"preparazioni_nuove":[{"nome":"","ingredienti":[{"nome":"","quantita":"","kcal":0,"p":0,"c":0,"f":0,"aff":"Media"}],"peso_totale_g":null}],"preparazioni_aggiorna":[{"nome":"","peso_totale_g":0}],"anomalie":["…"],"nota":"breve nota sulle stime o vuota"}
Una riga da preparazione nel pasto: {"nome":"Ragù","quantita":"240 g","prep":"Ragù","frazione":0.12}
"pasti" contiene solo i pasti nuovi o modificati, ciascuno completo. Lascia [] ciò che non serve.`;
function mdDay(date){ (st.mealDays ||= {}); const d=st.mealDays[date] ||= {meals:[],chat:[],closed:false};
  if(!d.init||(!d.meals.length&&!d.chat.length)){ const rows=((food&&food.alimenti)||[]).filter(r=>r.data===date);
    if(rows.length&&!d.meals.length){ const by={}; rows.forEach(r=>{ const m=by[r.pasto] ||= {pasto:r.pasto,foods:[]}; m.foods.push({nome:r.alimento,q:r.quantita,kcal:fdNum(r.kcal),p:fdNum(r.proteine_g),c:fdNum(r.carboidrati_g),g:fdNum(r.grassi_g),aff:r.affidabilita||""}); }); d.meals=Object.values(by);
      const g=((food&&food.giorni)||[]).find(r=>r.data===date); d.closed=!!(g&&g.giorno_completo==="sì"); }
    d.init=true; }
  else { const rows=((typeof food!=="undefined"&&food&&food.alimenti)||[]).filter(r=>r.data===date);
    const gR=((typeof food!=="undefined"&&food&&food.giorni)||[]).find(r=>r.data===date);
    if(gR&&!(st.foodQ||[]).some(x=>x.date===date)){ const rc=gR.giorno_completo==="sì"; if(d.closedLocal){ if(rc===d.closed) d.closedLocal=false; } else d.closed=rc; }
    if(rows.length&&!(st.foodQ||[]).some(x=>x.date===date)){
      const sR=rows.map(r=>`${mdName(r.pasto)}|${r.alimento}|${Math.round(fdNum(r.kcal)||0)}`).sort().join(";");
      const sL=d.meals.flatMap(m=>m.foods.map(f=>`${mdName(m.pasto)}|${f.nome}|${Math.round(f.kcal||0)}`)).sort().join(";");
      if(sR!==sL){ const old={}; d.meals.forEach(m=>m.foods.forEach(f=>{ if(f.prep) old[f.nome]=f; })); const by={};
        rows.forEach(r=>{ const m=by[r.pasto] ||= {pasto:r.pasto,foods:[]}; const o=old[r.alimento]; m.foods.push({nome:r.alimento,q:r.quantita,kcal:fdNum(r.kcal),p:fdNum(r.proteine_g),c:fdNum(r.carboidrati_g),g:fdNum(r.grassi_g),aff:r.affidabilita||"",src:String(r.fonte||"").replace(/^app · /,""),...(o?{prep:o.prep,frac:o.frac}:{})}); });
        (d.undo ||= []).push(JSON.stringify(d.meals)); d.meals=Object.values(by); save(); } } }
  return d; }
const mdName=n=>String(n||"").trim().replace(/^spuntino\s*(\d+)$/i,"Snack $1").replace(/^spuntino notturno$/i,"Snack N.").replace(/^colaz\.?$/i,"Colazione");
const mdHM=t=>{ const m=String(t||"").match(/^(\d{1,2})[:.](\d{2})$/); return m?(+m[1])*60+(+m[2]):null; };
const mdAnchor=n=>/^colazione/i.test(n)?480:/^pranzo/i.test(n)?780:/^cena/i.test(n)?1200:/^snack n\.?$/i.test(n)?1410:null;
function mdFillTimes(meals){ let prev=0; meals.forEach(m=>{ if(m.t==null){ const h=mdHM(m.ora), a=mdAnchor(mdName(m.pasto)); m.t=h!=null?h:a!=null?a:prev+1; } prev=Math.max(prev,m.t); }); return meals; }
const mdOrder=m=>m.t!=null?m.t:(mdAnchor(mdName(m.pasto))??600);
/* dopo ogni modifica: pasti in ordine di ora e snack rinumerati Snack 1, 2, 3… (Snack N. resta l'ultimo) */
function mdReorder(d){ mdFillTimes(d.meals); d.meals.sort((a,b)=>a.t-b.t); let k=0; d.meals.forEach(m=>{ const n=mdName(m.pasto); if(/^snack(\s*\d+)?$/i.test(n)) m.pasto="Snack "+(++k); }); }
const mdSum=(list,k)=>list.reduce((a,x)=>a+(x[k]||0),0);
const mdTot=m=>({kcal:mdSum(m.foods,"kcal"),p:mdSum(m.foods,"p"),c:mdSum(m.foods,"c"),g:mdSum(m.foods,"g")});
const mdF=(v,d=1)=>{ if(v==null) return ""; const x=Math.round(v*10**d)/10**d, s=Math.abs(x).toFixed(x%1?d:0).split("."); return (x<0?"−":"")+s[0].replace(/\B(?=(\d{3})+(?!\d))/g,".")+(s[1]?","+s[1]:""); };
const MD_COL=r=>({sotto:"#60A5FA",centrato:pctVerde(r,true),sopra:"#EF4444"})[pctStato(r)]||"#FF00FF";
const MD_ALC=/birra|vino|tequila|cocktail|gin\b|rum\b|vodka|whisk|spritz|liquore|sak[eè]/i;
/* controllo: kcal coerenti con i macro (4·P + 4·C + 9·F), salvo alcolici */
const mdBad=f=>{ if(f.kcal==null||MD_ALC.test(f.nome)) return false; const m=4*(f.p||0)+4*(f.c||0)+9*(f.g||0); return Math.abs(f.kcal-m)>Math.max(25,0.2*f.kcal); };
function mdMealTable(date,m){ const t=mdTot(m);
  return `<div class="mdt"><h4>G${dayNo(date)} — ${date.slice(8,10)}/${date.slice(5,7)}/${date.slice(0,4)} — ${esc(mdName(m.pasto))}</h4><table class="mtab"><tr><th>Alimento</th><th>Quantità</th><th>kcal</th><th>P</th><th>C</th><th>F</th><th>Aff.</th></tr>
    ${m.foods.map(f=>`<tr${mdBad(f)?' class="bad"':''}><td>${mdBad(f)?"⚠ ":""}${esc(f.nome)}</td><td class="q">${esc(f.q||"")}</td><td>${mdF(f.kcal,0)}</td><td>${mdF(f.p)}</td><td>${mdF(f.c)}</td><td>${mdF(f.g)}</td><td class="q">${esc(f.aff||"")}</td></tr>`).join("")}
    <tr class="tot"><td>Totale pasto</td><td></td><td>${mdF(t.kcal,0)}</td><td>${mdF(t.p)}</td><td>${mdF(t.c)}</td><td>${mdF(t.g)}</td><td></td></tr></table></div>`; }
function mdSummary(date){ const d=mdDay(date), T=mdTarget(), meals=mdFillTimes([...d.meals]).sort((a,b)=>mdOrder(a)-mdOrder(b));
  const A={kcal:0,p:0,c:0,g:0}; meals.forEach(m=>{ const t=mdTot(m); Object.keys(A).forEach(k=>A[k]+=t[k]); });
  const tk={kcal:T.k,p:T.p,c:T.c,g:T.g}, K=["kcal","p","c","g"], r=k=>A[k]/tk[k];
  const cell=(v,col,b)=>`<td style="color:${col||"inherit"}${b?";font-weight:600":""}">${v}</td>`;
  const miss=k=>{ const x=tk[k]-A[k], dec=k==="kcal"?0:1; return Math.abs(x)<(dec?0.05:0.5)?cell("0","#E89AAE",1):x>0?cell(mdF(x,dec),"#E89AAE",1):cell("+"+mdF(-x,dec),"#EF4444",1); };
  return `<div class="mdt"><h4>Riepilogo giornaliero — G${dayNo(date)}${d.closed?"":" · aperto"}</h4><table class="mtab sum"><tr><th>Pasto</th><th>kcal</th><th>P</th><th>C</th><th>F</th></tr>
    ${meals.map(m=>{ const t=mdTot(m), n=mdName(m.pasto); return `<tr><td>${esc(/^colazione$/i.test(n)?"Colaz.":n)}</td><td>${mdF(t.kcal,0)}</td><td>${mdF(t.p)}</td><td>${mdF(t.c)}</td><td>${mdF(t.g)}</td></tr>`; }).join("")}
    <tr>${cell("Assunti","#60A5FA",1)}${cell(mdF(A.kcal,0),"#60A5FA",1)}${["p","c","g"].map(k=>cell(mdF(A[k]),MD_COL(r(k)),1)).join("")}</tr>
    <tr><td>% assunti</td>${cell(mdF(100*r("kcal"))+"%",MD_COL(r("kcal")))}${["p","c","g"].map(k=>cell(mdF(100*r(k))+"%",MD_COL(r(k)))).join("")}</tr>
    <tr><td>Target</td><td>${mdF(tk.kcal,0)}</td><td>${mdF(tk.p,0)}</td><td>${mdF(tk.c,0)}</td><td>${mdF(tk.g,0)}</td></tr>
    <tr>${cell("Mancanti","#E89AAE",1)}${K.map(miss).join("")}</tr>
    <tr><td>g/kg</td><td>—</td>${["p","c","g"].map(k=>cell((Math.round(A[k]/MD_KG*100)/100).toLocaleString("it-IT",{minimumFractionDigits:2}),MD_COL(r(k)))).join("")}</tr></table></div>`; }
/* schede fisse (etichette verificate) + schede del diario: i conti li fa l'app, non l'AI */
const MD_CARDS=[
 {nome:"Birds Eye bastoncini di merluzzo",alias:"bastoncini di merluzzo; bastoncini di pesce; bastoncini; fish fingers; cod fish fingers; bastoncini birds eye",per:"100 g",kcal:"198",proteine_g:"13",carboidrati_g:"17",grassi_g:"8.5",pezzo_g:"30",fonte:"etichetta"},
 {nome:"Butter chicken powder",alias:"butter chicken powder; butter chicken; chicken butter; chicken butter powder; polvere butter chicken; butter chicken masala",per:"100 g",kcal:"285",proteine_g:"13",carboidrati_g:"26",grassi_g:"8.8",densita_g_ml:"0.43",fonte:"valori Patak's, marca da confermare"},
 {nome:"Nitro-Tech Whey Gold",alias:"whey; nutritech; nitrotech; proteine in polvere",per:"100 g",kcal:"382.35",proteine_g:"70.59",carboidrati_g:"8.82",grassi_g:"7.35",densita_g_ml:"0.3778",porzione:"1 misurino = 90 ml = 34 g",fonte:"etichetta"},
 {nome:"Yogurt naturale locale",alias:"yogurt; yougurt; yogurt bianco",per:"100 g",kcal:"70",proteine_g:"4.75",carboidrati_g:"5.15",grassi_g:"3.65",densita_g_ml:"1.05",fonte:"etichetta"},
 {nome:"Netto Corn flakes",alias:"corn flakes netto; netto corn flakes; corn flakes; cornflakes",per:"100 g",kcal:"385",proteine_g:"8",carboidrati_g:"84",grassi_g:"1.1",fonte:"etichetta (codice a barre 3250392156619)"},
 {nome:"Kellogg's Corn Flakes",alias:"kellogg's; kelloggs; cereali kellogg",per:"100 g",kcal:"371",proteine_g:"8",carboidrati_g:"81",grassi_g:"1",fonte:"etichetta"},
 {nome:"Netto Pétales & Form' 3 cereali",alias:"netto; petales; 3 cereali; cereali netto; thiers",per:"100 g",kcal:"386",proteine_g:"8",carboidrati_g:"82",grassi_g:"2",fonte:"etichetta"},
 {nome:"Burro d'arachidi",alias:"peanut butter; burro di arachidi; peanuts butter",per:"100 g",kcal:"600",proteine_g:"25",carboidrati_g:"20",grassi_g:"50",porzione:"1 cucchiaio = 16 g",fonte:"diario"},
 {nome:"Pane in cassetta",alias:"pane quadrato; pancarré; pan carrè",per:"100 g",kcal:"265",proteine_g:"8.5",carboidrati_g:"49",grassi_g:"3.2",pezzo_g:"27",porzione:"1 fetta = 27 g",fonte:"diario"},
 {nome:"Cacao amaro in polvere",alias:"cacao; cocoa; cacao powder",per:"100 g",kcal:"229",proteine_g:"19.6",carboidrati_g:"57.9",grassi_g:"13.7",densita_g_ml:"0.375",fonte:"banca dati"},
 {nome:"Latte intero",alias:"latte; milk; whole milk",per:"100 ml",kcal:"61",proteine_g:"3.2",carboidrati_g:"4.8",grassi_g:"3.3",densita_g_ml:"1.03",fonte:"banca dati"},
 {nome:"Banana",alias:"banana; banane",per:"100 g",kcal:"89",proteine_g:"1.1",carboidrati_g:"22.8",grassi_g:"0.3",densita_g_ml:"0.64",fonte:"banca dati"},
 {nome:"Riso bianco crudo",alias:"riso; rice; riso crudo",per:"100 g",kcal:"360",proteine_g:"7.1",carboidrati_g:"80",grassi_g:"0.7",densita_g_ml:"0.8",fonte:"banca dati"},
 {nome:"Uovo intero",alias:"uovo; uova; eggs",per:"1 pz",kcal:"72",proteine_g:"6.3",carboidrati_g:"0.35",grassi_g:"4.8",pezzo_g:"50",fonte:"banca dati"},
 {nome:"Olio extravergine",alias:"olio; olio evo; olio d'oliva; oil",per:"100 g",kcal:"884",proteine_g:"0",carboidrati_g:"0",grassi_g:"100",densita_g_ml:"0.92",porzione:"1 cucchiaio = 13,5 g; 1 cucchiaino = 4,5 g",fonte:"banca dati"},
 {nome:"Miele",alias:"miele; honey",per:"100 g",kcal:"304",proteine_g:"0.3",carboidrati_g:"82.4",grassi_g:"0",porzione:"1 cucchiaio = 21 g",fonte:"banca dati"}];
/* banca dati standard: valori USDA SR Legacy/FNDDS per 100 g (fdc id nella fonte); densità solo per liquidi e polveri; cucchiaio = misurino raso */
const MD_STD=[{"nome": "Petto di pollo crudo", "alias": "pollo; petto di pollo; chicken breast; pollo crudo", "per": "100 g", "kcal": "120.0", "proteine_g": "22.5", "carboidrati_g": "0.0", "grassi_g": "2.62", "fonte": "standard USDA 171077"}, {"nome": "Petto di pollo cotto (arrosto)", "alias": "pollo cotto; pollo arrosto; pollo grigliato cotto; chicken breast cooked", "per": "100 g", "kcal": "165.0", "proteine_g": "31.02", "carboidrati_g": "0.0", "grassi_g": "3.57", "fonte": "standard USDA 171477"}, {"nome": "Coscia di pollo cruda (senza pelle)", "alias": "coscia di pollo; sovracoscia; chicken thigh", "per": "100 g", "kcal": "121.0", "proteine_g": "19.66", "carboidrati_g": "0.0", "grassi_g": "4.12", "fonte": "standard USDA 173627"}, {"nome": "Manzo macinato 90/10 crudo", "alias": "macinato; carne macinata; manzo macinato magro; ground beef", "per": "100 g", "kcal": "176.0", "proteine_g": "20.0", "carboidrati_g": "0.0", "grassi_g": "10.0", "fonte": "standard USDA 174030"}, {"nome": "Manzo macinato 80/20 crudo", "alias": "macinato grasso; hamburger crudo", "per": "100 g", "kcal": "254.0", "proteine_g": "17.17", "carboidrati_g": "0.0", "grassi_g": "20.0", "fonte": "standard USDA 174036"}, {"nome": "Manzo magro (fesa) crudo", "alias": "manzo; manzo magro; bistecca; fesa; beef", "per": "100 g", "kcal": "135.0", "proteine_g": "22.91", "carboidrati_g": "0.0", "grassi_g": "4.09", "fonte": "standard USDA 171816"}, {"nome": "Maiale filetto crudo", "alias": "maiale; filetto di maiale; pork tenderloin", "per": "100 g", "kcal": "109.0", "proteine_g": "20.95", "carboidrati_g": "0.0", "grassi_g": "2.17", "fonte": "standard USDA 168249"}, {"nome": "Maiale lonza crudo", "alias": "lonza; braciola di maiale; pork loin", "per": "100 g", "kcal": "123.0", "proteine_g": "23.75", "carboidrati_g": "0.0", "grassi_g": "3.09", "fonte": "standard USDA 168263"}, {"nome": "Maiale macinato crudo", "alias": "macinato di maiale; ground pork", "per": "100 g", "kcal": "263.0", "proteine_g": "16.88", "carboidrati_g": "0.0", "grassi_g": "21.19", "fonte": "standard USDA 167902"}, {"nome": "Albume crudo", "alias": "albume; albumi; chiara d'uovo; egg white", "per": "100 g", "kcal": "52.0", "proteine_g": "10.9", "carboidrati_g": "0.73", "grassi_g": "0.17", "fonte": "standard USDA 172183", "pezzo_g": "33", "porzione": "1 cucchiaio = 15,2 g; 1 cucchiaino = 5,1 g; 1 pezzo = 33 g", "densita_g_ml": "1.03"}, {"nome": "Tuorlo crudo", "alias": "tuorlo; tuorli; rosso d'uovo; egg yolk", "per": "100 g", "kcal": "322.0", "proteine_g": "15.86", "carboidrati_g": "3.59", "grassi_g": "26.54", "fonte": "standard USDA 172184", "pezzo_g": "17", "porzione": "1 cucchiaio = 15,2 g; 1 cucchiaino = 5,1 g; 1 pezzo = 17 g", "densita_g_ml": "1.03"}, {"nome": "Riso integrale crudo", "alias": "riso integrale; brown rice", "per": "100 g", "kcal": "367.0", "proteine_g": "7.54", "carboidrati_g": "76.25", "grassi_g": "3.2", "fonte": "standard USDA 169703", "densita_g_ml": "0.782", "porzione": "1 cucchiaio = 11,6 g; 1 cucchiaino = 3,9 g"}, {"nome": "Riso bianco cotto", "alias": "riso cotto; riso bollito; cooked rice", "per": "100 g", "kcal": "130.0", "proteine_g": "2.69", "carboidrati_g": "28.17", "grassi_g": "0.28", "fonte": "standard USDA 168878"}, {"nome": "Pasta secca cruda", "alias": "pasta; spaghetti; penne; pasta cruda", "per": "100 g", "kcal": "371.0", "proteine_g": "13.04", "carboidrati_g": "74.67", "grassi_g": "1.51", "fonte": "standard USDA 169736"}, {"nome": "Pasta cotta", "alias": "pasta cotta; spaghetti cotti", "per": "100 g", "kcal": "158.0", "proteine_g": "5.8", "carboidrati_g": "30.86", "grassi_g": "0.93", "fonte": "standard USDA 169737"}, {"nome": "Noodles di riso cotti", "alias": "noodles di riso; rice noodles; pad thai noodles", "per": "100 g", "kcal": "108.0", "proteine_g": "1.79", "carboidrati_g": "24.01", "grassi_g": "0.2", "fonte": "standard USDA 168914"}, {"nome": "Vermicelli di soia secchi", "alias": "glass noodles; vermicelli di fagioli mungo; cellophane", "per": "100 g", "kcal": "351.0", "proteine_g": "0.16", "carboidrati_g": "86.09", "grassi_g": "0.06", "fonte": "standard USDA 174258"}, {"nome": "Patate crude", "alias": "patate; patata; potato", "per": "100 g", "kcal": "77.0", "proteine_g": "2.05", "carboidrati_g": "17.49", "grassi_g": "0.09", "fonte": "standard USDA 170026"}, {"nome": "Patate bollite", "alias": "patate lesse; patate bollite; patate cotte", "per": "100 g", "kcal": "86.0", "proteine_g": "1.71", "carboidrati_g": "20.01", "grassi_g": "0.1", "fonte": "standard USDA 170440"}, {"nome": "Patata dolce cruda", "alias": "patata dolce; patate dolci; batata; sweet potato", "per": "100 g", "kcal": "86.0", "proteine_g": "1.57", "carboidrati_g": "20.12", "grassi_g": "0.05", "fonte": "standard USDA 168482"}, {"nome": "Patata dolce bollita", "alias": "patata dolce cotta; sweet potato cooked", "per": "100 g", "kcal": "76.0", "proteine_g": "1.37", "carboidrati_g": "17.72", "grassi_g": "0.14", "fonte": "standard USDA 168484"}, {"nome": "Pane bianco", "alias": "pane; pane bianco; white bread", "per": "100 g", "kcal": "266.0", "proteine_g": "8.85", "carboidrati_g": "49.42", "grassi_g": "3.33", "fonte": "standard USDA 174924"}, {"nome": "Pane integrale", "alias": "pane integrale; whole wheat bread", "per": "100 g", "kcal": "252.0", "proteine_g": "12.45", "carboidrati_g": "42.71", "grassi_g": "3.5", "fonte": "standard USDA 172688"}, {"nome": "Baguette / pane francese", "alias": "baguette; pane francese; filone", "per": "100 g", "kcal": "272.0", "proteine_g": "10.75", "carboidrati_g": "51.88", "grassi_g": "2.42", "fonte": "standard USDA 172675"}, {"nome": "Fiocchi d'avena", "alias": "avena; fiocchi d'avena; oats; porridge secco", "per": "100 g", "kcal": "379.0", "proteine_g": "13.15", "carboidrati_g": "67.7", "grassi_g": "6.52", "fonte": "standard USDA 173904", "densita_g_ml": "0.342", "porzione": "1 cucchiaio = 5,1 g; 1 cucchiaino = 1,7 g"}, {"nome": "Latte parzialmente scremato (2%)", "alias": "latte parzialmente scremato; latte ps; latte 2%", "per": "100 g", "kcal": "50.0", "proteine_g": "3.3", "carboidrati_g": "4.8", "grassi_g": "1.98", "fonte": "standard USDA 171267", "densita_g_ml": "1.031", "porzione": "1 cucchiaio = 15,2 g; 1 cucchiaino = 5,1 g"}, {"nome": "Panna liquida da montare", "alias": "panna; panna fresca; heavy cream", "per": "100 g", "kcal": "340.0", "proteine_g": "2.84", "carboidrati_g": "2.84", "grassi_g": "36.08", "fonte": "standard USDA 170859", "porzione": "1 cucchiaio = 15,0 g; 1 cucchiaino = 5,0 g", "densita_g_ml": "1.006"}, {"nome": "Yogurt bianco intero (standard)", "alias": "yogurt intero; plain yogurt", "per": "100 g", "kcal": "61.0", "proteine_g": "3.47", "carboidrati_g": "4.66", "grassi_g": "3.25", "fonte": "standard USDA 171284", "densita_g_ml": "1.036", "porzione": "1 cucchiaio = 15,3 g; 1 cucchiaino = 5,1 g"}, {"nome": "Yogurt greco intero", "alias": "yogurt greco; greek yogurt", "per": "100 g", "kcal": "97.0", "proteine_g": "9.0", "carboidrati_g": "3.98", "grassi_g": "5.0", "fonte": "standard USDA 171304", "densita_g_ml": "1.06", "porzione": "1 cucchiaio = 15,7 g; 1 cucchiaino = 5,2 g"}, {"nome": "Mozzarella", "alias": "mozzarella", "per": "100 g", "kcal": "299.0", "proteine_g": "22.17", "carboidrati_g": "2.4", "grassi_g": "22.14", "fonte": "standard USDA 170845"}, {"nome": "Parmigiano", "alias": "parmigiano; grana; parmesan", "per": "100 g", "kcal": "392.0", "proteine_g": "35.75", "carboidrati_g": "3.22", "grassi_g": "25.0", "fonte": "standard USDA 170848"}, {"nome": "Cheddar", "alias": "cheddar; formaggio cheddar", "per": "100 g", "kcal": "403.0", "proteine_g": "22.87", "carboidrati_g": "3.37", "grassi_g": "33.31", "fonte": "standard USDA 173414"}, {"nome": "Ricotta intera", "alias": "ricotta", "per": "100 g", "kcal": "150.0", "proteine_g": "7.54", "carboidrati_g": "7.27", "grassi_g": "10.18", "fonte": "standard USDA 170851"}, {"nome": "Fiocchi di latte", "alias": "fiocchi di latte; cottage cheese", "per": "100 g", "kcal": "98.0", "proteine_g": "11.12", "carboidrati_g": "3.38", "grassi_g": "4.3", "fonte": "standard USDA 172179"}, {"nome": "Burro", "alias": "burro; butter", "per": "100 g", "kcal": "717.0", "proteine_g": "0.85", "carboidrati_g": "0.06", "grassi_g": "81.11", "fonte": "standard USDA 173410", "porzione": "1 cucchiaio = 14,2 g; 1 cucchiaino = 4,7 g", "densita_g_ml": "0.959"}, {"nome": "Zucchero", "alias": "zucchero; sugar; zucchero bianco", "per": "100 g", "kcal": "387.0", "proteine_g": "0.0", "carboidrati_g": "99.98", "grassi_g": "0.0", "fonte": "standard USDA 169655", "porzione": "1 cucchiaio = 12,5 g; 1 cucchiaino = 4,2 g", "densita_g_ml": "0.845"}, {"nome": "Mela", "alias": "mela; mele; apple", "per": "100 g", "kcal": "52.0", "proteine_g": "0.26", "carboidrati_g": "13.81", "grassi_g": "0.17", "fonte": "standard USDA 171688", "pezzo_g": "182", "porzione": "1 pezzo = 182 g"}, {"nome": "Ananas", "alias": "ananas; pineapple", "per": "100 g", "kcal": "50.0", "proteine_g": "0.54", "carboidrati_g": "13.12", "grassi_g": "0.12", "fonte": "standard USDA 169124"}, {"nome": "Mango", "alias": "mango", "per": "100 g", "kcal": "60.0", "proteine_g": "0.82", "carboidrati_g": "14.98", "grassi_g": "0.38", "fonte": "standard USDA 169910"}, {"nome": "Anguria", "alias": "anguria; cocomero; watermelon", "per": "100 g", "kcal": "30.0", "proteine_g": "0.61", "carboidrati_g": "7.55", "grassi_g": "0.15", "fonte": "standard USDA 167765"}, {"nome": "Arancia", "alias": "arancia; arance; orange", "per": "100 g", "kcal": "47.0", "proteine_g": "0.94", "carboidrati_g": "11.75", "grassi_g": "0.12", "fonte": "standard USDA 169097", "pezzo_g": "131", "porzione": "1 pezzo = 131 g"}, {"nome": "Avocado", "alias": "avocado", "per": "100 g", "kcal": "160.0", "proteine_g": "2.0", "carboidrati_g": "8.53", "grassi_g": "14.66", "fonte": "standard USDA 171705"}, {"nome": "Pomodoro", "alias": "pomodoro; pomodori; tomato", "per": "100 g", "kcal": "18.0", "proteine_g": "0.88", "carboidrati_g": "3.89", "grassi_g": "0.2", "fonte": "standard USDA 170457", "pezzo_g": "123", "porzione": "1 pezzo = 123 g"}, {"nome": "Cetriolo", "alias": "cetriolo; cucumber", "per": "100 g", "kcal": "15.0", "proteine_g": "0.65", "carboidrati_g": "3.63", "grassi_g": "0.11", "fonte": "standard USDA 168409"}, {"nome": "Lattuga iceberg", "alias": "lattuga; insalata; iceberg; lettuce", "per": "100 g", "kcal": "14.0", "proteine_g": "0.9", "carboidrati_g": "2.97", "grassi_g": "0.14", "fonte": "standard USDA 169248"}, {"nome": "Broccoli", "alias": "broccoli", "per": "100 g", "kcal": "34.0", "proteine_g": "2.82", "carboidrati_g": "6.64", "grassi_g": "0.37", "fonte": "standard USDA 170379"}, {"nome": "Carota", "alias": "carota; carote; carrot", "per": "100 g", "kcal": "41.0", "proteine_g": "0.93", "carboidrati_g": "9.58", "grassi_g": "0.24", "fonte": "standard USDA 170393", "pezzo_g": "61", "porzione": "1 pezzo = 61 g"}, {"nome": "Cipolla", "alias": "cipolla; cipolle; onion", "per": "100 g", "kcal": "40.0", "proteine_g": "1.1", "carboidrati_g": "9.34", "grassi_g": "0.1", "fonte": "standard USDA 170000", "porzione": "1 cucchiaio = 10,0 g"}, {"nome": "Spinaci crudi", "alias": "spinaci; spinach", "per": "100 g", "kcal": "23.0", "proteine_g": "2.86", "carboidrati_g": "3.63", "grassi_g": "0.39", "fonte": "standard USDA 168462"}, {"nome": "Mais dolce", "alias": "mais; granoturco; corn", "per": "100 g", "kcal": "86.0", "proteine_g": "3.27", "carboidrati_g": "18.7", "grassi_g": "1.35", "fonte": "standard USDA 169998"}, {"nome": "Passata di pomodoro", "alias": "passata; passata di pomodoro; salsa di pomodoro; tomato puree", "per": "100 g", "kcal": "38.0", "proteine_g": "1.65", "carboidrati_g": "8.98", "grassi_g": "0.21", "fonte": "standard USDA 170460", "densita_g_ml": "1.04", "porzione": "1 cucchiaio = 15,4 g; 1 cucchiaino = 5,1 g"}, {"nome": "Ceci cotti", "alias": "ceci; chickpeas; ceci cotti; ceci in scatola", "per": "100 g", "kcal": "164.0", "proteine_g": "8.86", "carboidrati_g": "27.42", "grassi_g": "2.59", "fonte": "standard USDA 173757"}, {"nome": "Fagioli rossi cotti", "alias": "fagioli; fagioli rossi; kidney beans; fagioli cotti; fagioli in scatola; beans", "per": "100 g", "kcal": "127.0", "proteine_g": "8.67", "carboidrati_g": "22.8", "grassi_g": "0.5", "fonte": "standard USDA 175194", "porzione": "1 cucchiaio = 11,0 g"}, {"nome": "Lenticchie cotte", "alias": "lenticchie; lentils", "per": "100 g", "kcal": "116.0", "proteine_g": "9.02", "carboidrati_g": "20.13", "grassi_g": "0.38", "fonte": "standard USDA 172421", "porzione": "1 cucchiaio = 12,3 g"}, {"nome": "Tofu", "alias": "tofu", "per": "100 g", "kcal": "144.0", "proteine_g": "17.27", "carboidrati_g": "2.78", "grassi_g": "8.72", "fonte": "standard USDA 172475"}, {"nome": "Tonno al naturale sgocciolato", "alias": "tonno; tonno in scatola; tuna", "per": "100 g", "kcal": "86.0", "proteine_g": "19.44", "carboidrati_g": "0.0", "grassi_g": "0.96", "fonte": "standard USDA 173709"}, {"nome": "Salmone crudo", "alias": "salmone; salmon", "per": "100 g", "kcal": "208.0", "proteine_g": "20.42", "carboidrati_g": "0.0", "grassi_g": "13.42", "fonte": "standard USDA 175167"}, {"nome": "Tilapia cruda", "alias": "tilapia; pesce bianco", "per": "100 g", "kcal": "96.0", "proteine_g": "20.08", "carboidrati_g": "0.0", "grassi_g": "1.7", "fonte": "standard USDA 175176"}, {"nome": "Gamberi crudi", "alias": "gamberi; gamberetti; shrimp; prawn", "per": "100 g", "kcal": "85.0", "proteine_g": "20.1", "carboidrati_g": "0.0", "grassi_g": "0.51", "fonte": "standard USDA 175179"}, {"nome": "Arachidi tostate", "alias": "arachidi; noccioline; peanuts", "per": "100 g", "kcal": "587.0", "proteine_g": "24.35", "carboidrati_g": "21.26", "grassi_g": "49.66", "fonte": "standard USDA 173806"}, {"nome": "Mandorle", "alias": "mandorle; almonds", "per": "100 g", "kcal": "579.0", "proteine_g": "21.15", "carboidrati_g": "21.55", "grassi_g": "49.93", "fonte": "standard USDA 170567"}, {"nome": "Caffè (senza zucchero)", "alias": "caffè; caffe; coffee; espresso", "per": "100 g", "kcal": "1.0", "proteine_g": "0.12", "carboidrati_g": "0.0", "grassi_g": "0.02", "fonte": "standard USDA 171890", "densita_g_ml": "1.0", "porzione": "1 cucchiaio = 14,8 g; 1 cucchiaino = 4,9 g"}, {"nome": "Acqua", "alias": "acqua; water", "per": "100 g", "kcal": "0.0", "proteine_g": "0.0", "carboidrati_g": "0.0", "grassi_g": "0.0", "fonte": "standard USDA 173647", "densita_g_ml": "1.0", "porzione": "1 cucchiaio = 14,8 g; 1 cucchiaino = 4,9 g"}, {"nome": "Birra", "alias": "birra; beer", "per": "100 g", "kcal": "43.0", "proteine_g": "0.46", "carboidrati_g": "3.55", "grassi_g": "0.0", "fonte": "standard USDA 168746", "densita_g_ml": "1.01", "porzione": "1 cucchiaio = 14,9 g; 1 cucchiaino = 5,0 g"}, {"nome": "Vino rosso", "alias": "vino; vino rosso; wine", "per": "100 g", "kcal": "85.0", "proteine_g": "0.07", "carboidrati_g": "2.61", "grassi_g": "0.0", "fonte": "standard USDA 173190", "densita_g_ml": "0.99", "porzione": "1 cucchiaio = 14,6 g; 1 cucchiaino = 4,9 g"}, {"nome": "Dragon fruit", "alias": "dragon fruit; pitaya; pitahaya; frutto del drago", "per": "100 g", "kcal": "68", "proteine_g": "0.68", "carboidrati_g": "16.2", "grassi_g": "0.21", "fonte": "standard USDA FNDDS 2709234"}];
const mdCards=()=>{ const seen=new Set(MD_CARDS.map(c=>exKey(c.nome)));
  const mine=(st.foodCards||[]).filter(c=>c.nome&&c.k!=null&&!seen.has(exKey(c.nome))).map(c=>{ seen.add(exKey(c.nome)); return {nome:c.nome,alias:(c.alias||[]).join("; "),per:c.per||"100 g",kcal:String(c.k),proteine_g:String(c.p??0),carboidrati_g:String(c.c??0),grassi_g:String(c.g??0),densita_g_ml:c.dens?String(c.dens):"",pezzo_g:c.pz_g?String(c.pz_g):"",porzione:c.por_g?`${c.por_g} g`:c.por_ml?`${c.por_ml} ml`:"",porzione_g:c.por_g?String(c.por_g):"",fonte:c.fonte||"etichetta"}; });
  const std=MD_STD.filter(c=>!seen.has(exKey(c.nome))); std.forEach(c=>seen.add(exKey(c.nome)));
  return [...MD_CARDS,...mine,...std,...(((typeof food!=="undefined"&&food&&food.schede)||[]).filter(s=>s.nome&&!seen.has(exKey(s.nome))))]; };
const mdCardFind=n=>{ const k=exKey(n||""); if(!k) return null; return mdCards().find(c=>exKey(c.nome)===k)||null; };
/* valori dalla scheda: per 100 g, 100 ml o 1 pezzo; converte con densità e peso del pezzo */
function mdFromCard(c,f){ const g=fdNum(f.g), ml=fdNum(f.ml), pz=fdNum(f.pezzi), d=fdNum(c.densita_g_ml), pg=fdNum(c.pezzo_g); let k=null;
  if(/1\s*pz/.test(c.per)){ const n=pz!=null?pz:(g!=null&&pg?g/pg:null); if(n!=null) k=n; }
  else if(/ml/.test(c.per)){ const v=ml!=null?ml:(g!=null&&d?g/d:null); if(v!=null) k=v/100; }
  else { const w=g!=null?g:(ml!=null&&d?ml*d:(pz!=null&&pg?pz*pg:null)); if(w!=null) k=w/100; }
  if(k==null||!(k>=0)) return null;
  return {kcal:fdNum(c.kcal)*k,p:fdNum(c.proteine_g)*k,c:fdNum(c.carboidrati_g)*k,g:fdNum(c.grassi_g)*k,aff:/etichetta/i.test(c.fonte||"")?"Alta":"Media",src:"scheda: "+c.nome}; }
function mdRefs(text){ const sc=mdCards().slice(MD_CARDS.length); const words=new Set(exKey(text).split(" ").filter(w=>w.length>=4)); const out=[];
  sc.forEach(s=>{ const keys=exKey((s.nome||"")+" "+(s.alias||"").replace(/;/g," ")).split(" "); if(keys.some(w=>words.has(w))) out.push(s); });
  return [...MD_CARDS,...out.slice(0,40)].map(s=>`${s.nome} | per ${s.per}: ${s.kcal} kcal, P ${s.proteine_g}, C ${s.carboidrati_g}, F ${s.grassi_g}${s.densita_g_ml?` | densità ${s.densita_g_ml} g/ml`:""}${s.pezzo_g?` | pezzo ${s.pezzo_g} g`:""}${s.porzione?` | porzione ${s.porzione}${s.porzione_g?` = ${s.porzione_g} g`:""}`:""} | fonte ${/etichetta|foto|codice/i.test(s.fonte||"")?"etichetta":/standard/i.test(s.fonte||"")?"standard":"storico"}`).join("\n"); }
/* pasti: Claude Sonnet via OpenRouter (più preciso). L'id esatto lo prendo dall'elenco pubblico dei modelli. */
/* modello predefinito per i pasti: DeepSeek V3.x (economico, modello completo); di riserva GPT-5 mini, sempre via OpenRouter */
/* solo modelli GRATUITI di OpenRouter (id che finiscono con ":free", prezzo 0): nessun credito consumato.
   Preferenza: DeepSeek, Qwen grande, GPT-OSS 120B, poi gli altri gratuiti. Fino a 3 nella stessa richiesta come riserva. */
async function mdFreeModels(){ const s=st.settings; if(s.orFreeV!==171){ s.orFree=[]; s.orFreeV=171; } if((s.orFree||[]).length&&Date.now()-(s.orFreeT||0)<864e5) return s.orFree;
  try{ const r=await fetch("https://openrouter.ai/api/v1/models",AbortSignal.timeout?{signal:AbortSignal.timeout(10000)}:{}); const j=await r.json();
    const free=(j.data||[]).filter(m=>/:free$/.test(m.id)&&+(m.pricing?.prompt||0)===0&&+(m.pricing?.completion||0)===0&&(m.context_length||0)>=32000);
    const rank=id=>/^~|nano|lightning/.test(id)?9:/nvidia\/nemotron-3-ultra/.test(id)?1.5:/nvidia\/nemotron-3\.5-super/.test(id)?4.5:/deepseek\/deepseek-(v3|chat|r1)/.test(id)?0:/z-ai\/glm-\d/.test(id)?1:/qwen\/qwen3[^/]*(235b|max|plus|coder)/.test(id)?2:/gpt-oss-120b/.test(id)?2:/kimi|llama-4-maverick/.test(id)?3:/gemma-4-31b|gemini/.test(id)?4:/gemma-4|mistral-small/.test(id)?5:9;
    const list=free.filter(m=>rank(m.id)<9).sort((a,b)=>rank(a.id)-rank(b.id)||(b.created||0)-(a.created||0)).map(m=>m.id).slice(0,3);
    if(list.length){ s.orFree=list; s.orFreeT=Date.now(); save(); return list; } }catch(e){}
  return (s.orFree||[]).length?s.orFree:OR_FREE_DEF; }
const OR_FREE_DEF=["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","google/gemma-4-31b-it:free"];
const mdNorm=t=>String(t||"").toLowerCase().replace(/⏎|\s+/g,"");
async function mdAsk(date,text,onlyModel){
  const d=mdDay(date), T=mdTarget();
  const cur=d.meals.length?d.meals.map(m=>`${mdName(m.pasto)}: `+m.foods.map(f=>`${f.nome} ${f.q} (${mdF(f.kcal,0)} kcal, P ${mdF(f.p)}, C ${mdF(f.c)}, F ${mdF(f.g)})`).join("; ")).join("\n"):"(nessun pasto registrato)";
  const hist=d.chat.slice(-8).map(x=>(x.r==="u"?"Utente: ":"Diario: ")+(x.t||"")).join("\n");
  const refs=mdRefs(hist+" "+text), pr=mdPrepsOpen();
  const prepTxt=pr.length?pr.map(x=>`- ${x.nome} (dal ${x.creata}): ${x.ing}; totale ${mdF(x.tot.kcal,0)} kcal, P ${mdF(x.tot.p)}, C ${mdF(x.tot.c)}, F ${mdF(x.tot.g)}; resa ${x.peso?x.peso+" g":"non nota"}; rimasto ${Math.round(x.left*100)}%`).join("\n"):"";
  const now=new Date(), ora=date===ymdLocal(Date.now())?` Ora attuale ${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}.`:" Giorno passato.";
  const prompt=`Giorno G${dayNo(date)} (${date}).${ora}${prepTxt?`\nPreparazioni aperte:\n${prepTxt}`:""} Target ${T.k} kcal · P ${T.p} · C ${T.c} · F ${T.g}. Peso 84,5 kg.\nPasti già registrati oggi:\n${cur}\n${refs?`\nSchede alimenti dell'utente (usale se corrispondono):\n${refs}\n`:""}${hist?`\nConversazione recente:\n${hist}\n`:""}\nNuovo messaggio dell'utente:\n${text}`;
  const errs=[];
  if(onlyModel){ const r=await callOpenRouter(MD_RULES,prompt,null,null,{models:[onlyModel],temperature:0}); if(!r.out) return {err:r.err};
    try{ const j=JSON.parse(r.out.replace(/^[\s\S]*?(\{)/,"$1").replace(/\}[^}]*$/,"}")); j._by=r.by||onlyModel; return j; }catch(e){ return {err:"JSON non valido"}; } }
  const pj=(r,by)=>{ try{ const j=JSON.parse(r.out.replace(/^[\s\S]*?(\{)/,"$1").replace(/\}[^}]*$/,"}")); j._by=by; return j; }catch(e){ errs.push("risposta non leggibile"); return null; } };
  if(st.settings.apiKey){ const r=await callGemini(MD_RULES,prompt,null,null,{until:Date.now()+60000}); if(r.out){ const j=pj(r,"Gemini · "+r.by); if(j) return j; } else { errs.push(r.err); if(r.offline) return {err:r.err}; } }
  if(st.settings.orKey){ const fl=await mdFreeModels(); const mm=st.settings.mealModel&&/:free$/.test(st.settings.mealModel)?[st.settings.mealModel,...fl]:fl; const r=await callOpenRouter(MD_RULES,prompt,null,null,{models:[...new Set(mm)].slice(0,3),temperature:0});
    if(r.out){ try{ const j=JSON.parse(r.out.replace(/^[\s\S]*?(\{)/,"$1").replace(/\}[^}]*$/,"}")); j._by=r.by||mm[0]; return j; }catch(e){ errs.push("risposta non leggibile"); } }
    else { errs.push(r.err); if(r.offline) return {err:r.err}; } }
  for(const f of aiOrder().filter(f=>f!==callGemini&&!(st.settings.orKey&&f===callOpenRouter))){ const r=await f(MD_RULES,prompt);
    if(r.out){ try{ const j=JSON.parse(r.out.replace(/^[\s\S]*?(\{)/,"$1").replace(/\}[^}]*$/,"}")); j._by="riserva: "+(r.by||f.name.replace("call","")); return j; }catch(e){ errs.push("risposta non leggibile"); continue; } }
    errs.push(r.err); if(r.offline) break; }
  return {err:errs.filter(Boolean).join("; ")||"nessuna chiave AI configurata"}; }
/* preparazioni: st.preps=[{id,nome,foods,tot,peso,creata,chiusa}]; quanto ne resta = 1 − frazioni usate in tutti i giorni */
const mdPrepUsed=id=>Object.values(st.mealDays||{}).reduce((a,d)=>a+(d.meals||[]).reduce((b,m)=>b+m.foods.reduce((c,f)=>c+(f.prep===id?(f.frac||0):0),0),0),0);
const mdPrepFind=n=>{ const k=exKey(n||""); return (st.preps||[]).filter(x=>!x.chiusa).reverse().find(x=>exKey(x.nome)===k)||(st.preps||[]).filter(x=>!x.chiusa).reverse().find(x=>k&&(exKey(x.nome).includes(k)||k.includes(exKey(x.nome)))); };
function mdPrepsOpen(){ return (st.preps||[]).filter(x=>!x.chiusa).map(x=>({...x,left:1-mdPrepUsed(x.id),ing:x.foods.map(f=>f.nome+" "+f.q).join(", ")})); }
function mdPrepFood(f){ const pr=mdPrepFind(f.prep); if(!pr) return null;
  let fr=fdNum(f.frazione); const g=(String(f.quantita||"").match(/(\d+(?:[.,]\d+)?)\s*g\b/)||[])[1];
  if((fr==null||!(fr>0))&&g&&pr.peso) fr=fdNum(g)/pr.peso; if(!(fr>0)) return null; fr=Math.min(fr,1.5);
  const aff=pr.foods.some(x=>/bassa/i.test(x.aff))?"Bassa":"Media";
  return {nome:`${pr.nome} (preparazione, ${Math.round(fr*1000)/10}%)`,q:String(f.quantita||"").trim()||`${Math.round(fr*100)}%`,kcal:pr.tot.kcal*fr,p:pr.tot.p*fr,c:pr.tot.c*fr,g:pr.tot.g*fr,aff,prep:pr.id,frac:fr}; }
/* cucchiai e cucchiaini: li converte l'app. Peso dalla scheda ("1 cucchiaio = X g"), altrimenti densità × 14,79 ml (cucchiaino 4,93 ml),
   altrimenti cucchiaio standard da 15 ml ≈ 15 g (stima, segnata con ~). Mai chiesto all'utente. */
const mdN=x=>x==null||x===""?null:fdNum(x);
function mdSpoonW(c,tsp){ const t=String((c&&c.porzione)||""); const m=t.match(tsp?/1\s*cucchiaino\s*=\s*([\d.,]+)\s*g/i:/1\s*cucchiaio\s*=\s*([\d.,]+)\s*g/i);
  if(m) return {w:fdNum(m[1]),how:"scheda"}; const d=c&&fdNum(c.densita_g_ml); if(d) return {w:Math.round((tsp?4.93:14.79)*d*10)/10,how:"densità"};
  if(tsp){ const tb=c&&t.match(/1\s*cucchiaio\s*=\s*([\d.,]+)\s*g/i); if(tb) return {w:Math.round(fdNum(tb[1])/3*10)/10,how:"scheda"}; }
  return {w:tsp?5:15,how:"standard"}; }
function mdSpoons(f){ if(f._sp) return; f._sp=1; const nb=mdN(f.cucchiai), nt=mdN(f.cucchiaini); if(!(nb>0||nt>0)||mdN(f.g)!=null) return;
  const c=f.scheda&&mdCardFind(f.scheda); let tot=0; const parts=[]; let est=false;
  [[nb,false,"cucchiai"],[nt,true,"cucchiaini"]].forEach(([n,tsp,lab])=>{ if(!(n>0)) return; const r=mdSpoonW(c,tsp); tot+=n*r.w; if(r.how==="standard") est=true;
    parts.push(`${String(n).replace(".",",")} ${n===1?(tsp?lab.slice(0,-1):lab)+"o":lab} × ${String(r.w).replace(".",",")} g`); });
  f.g=Math.round(tot*10)/10; f._eq=`(${parts.join(" + ")} = ${est?"~":""}${String(f.g).replace(".",",")} g${est?", cucchiaio standard":""})`; if(est&&!f.aff) f.aff="Media"; }
/* equivalenza sempre visibile: ml → g, pezzi → g, cucchiai → g */
function mdEq(c,f){ if(f._eq) return f._eq; const q=String(f.quantita||""), g=mdN(f.g), ml=mdN(f.ml), pz=mdN(f.pezzi), d=c&&fdNum(c.densita_g_ml), pg=c&&fdNum(c.pezzo_g), F=x=>String(Math.round(x*10)/10).replace(".",",");
  if(ml!=null&&g==null){ if(d) return /ml/i.test(q)?`(≈${F(ml*d)} g)`:`(${F(ml)} ml ≈ ${F(ml*d)} g)`; return /ml/i.test(q)?"":`(${F(ml)} ml)`; }
  if(pz!=null&&g==null&&pg) return `(≈${F(pz*pg)} g)`;
  if(g!=null&&!/\d\s*(g|gr|grammi)\b/i.test(q)) return `(${F(g)} g)`;
  return ""; }
function mdApply(date,j){ const d=mdDay(date), changed=[]; (d.undo ||= []).push(JSON.stringify(d.meals)); if(d.undo.length>15) d.undo.shift();
  (j.rinomina||[]).forEach(([a,b])=>{ const m=d.meals.find(x=>mdName(x.pasto).toLowerCase()===mdName(a).toLowerCase()); if(m&&b){ (d.deleted ||= []).push(mdName(a).toLowerCase()); m.pasto=mdName(b); } });
  (j.elimina||[]).forEach(n=>{ (d.deleted ||= []).push(mdName(n).toLowerCase()); d.meals=d.meals.filter(x=>mdName(x.pasto).toLowerCase()!==mdName(n).toLowerCase()); });
  const nf=f=>{ mdSpoons(f); const o={nome:String(f.nome||"").trim(),q:String(f.quantita||f.q||"").trim(),kcal:fdNum(f.kcal),p:fdNum(f.p),c:fdNum(f.c),g:fdNum(f.f),aff:f.aff||"",src:"stima AI"};
    const c=f.scheda&&mdCardFind(f.scheda); if(c){ const v=mdFromCard(c,f); if(v) Object.assign(o,v); else o.src="stima AI (scheda senza quantità)"; }
    else if(f._web){ Object.assign(o,{kcal:f._web.k*f._web.gr/100,p:f._web.p*f._web.gr/100,c:f._web.c*f._web.gr/100,g:f._web.g*f._web.gr/100,aff:"Media",src:"🌐 "+f._web.fonte+": "+f._web.nome,web:f._web}); }
    const eq=mdEq(c,f); if(eq&&!/\(.*\d\s*g\b.*\)/.test(o.q)) o.q=(o.q?o.q+" ":"")+eq;
    return o; };
  (j.preparazioni_nuove||[]).forEach(x=>{ const foods=(x.ingredienti||[]).map(nf).filter(f=>f.nome); if(!x.nome||!foods.length) return; (st.preps ||= []);
    const tot={kcal:mdSum(foods,"kcal"),p:mdSum(foods,"p"),c:mdSum(foods,"c"),g:mdSum(foods,"g")}, old=mdPrepFind(x.nome), peso=fdNum(x.peso_totale_g)||null;
    if(old&&old.creata===date){ Object.assign(old,{foods,tot,peso:peso||old.peso}); } else st.preps.push({id:"p"+Date.now().toString(36)+Math.random().toString(36).slice(2,5),nome:String(x.nome).trim(),foods,tot,peso,creata:date}); });
  (j.preparazioni_aggiorna||[]).forEach(x=>{ const pr=mdPrepFind(x.nome), w=fdNum(x.peso_totale_g); if(pr&&w>0) pr.peso=w; });
  j._miss=[];
  (j.pasti||[]).forEach(p=>{ const foods=(p.alimenti||[]).map(f=>{ if(!f.prep) return nf(f); const r=mdPrepFood(f); if(!r) j._miss.push(`${f.nome||f.prep} ${f.quantita||""}`.trim()); return r; }).filter(f=>f&&f.nome);
    const noq=foods.filter(f=>!f.prep&&!(f.kcal>0)&&!/acqua|caff[eè]|\bt[eè]\b|water|ghiaccio|dolcificante|stevia|\bsale\b|\bpepe\b|spezie|aceto/i.test(f.nome));
    if(noq.length){ (j._noq ||= []).push(...noq.map(f=>`${f.nome} ${f.q||""}`.trim())); return; }
    if(!foods.length) return; let name=mdName(p.pasto)||"Snack"; let i=d.meals.findIndex(x=>mdName(x.pasto).toLowerCase()===name.toLowerCase());
    if(i>=0&&/^snack\s*\d+$/i.test(name)&&!p.correzione){ const ok=new Set(d.meals[i].foods.map(f=>exKey(f.nome))); if(!foods.some(f=>ok.has(exKey(f.nome)))){ name="Snack 99"; i=-1; (j.anomalie ||= []).push(`Registrato come snack nuovo (non ha sostituito ${mdName(p.pasto)}). Se invece era una correzione di ${mdName(p.pasto)}, scrivilo.`); } }
    const old=i>=0?d.meals[i]:null; const h=mdHM(p.ora);
    if(p._agg&&old){ const k=f=>exKey(f.nome)+"|"+String(f.q).replace(/\s/g,""), have=new Set(old.foods.map(k)), nw=foods.filter(f=>!have.has(k(f))); if(nw.length<foods.length) (j.anomalie ||= []).push(`${mdName(p.pasto)}: alcune righe c'erano già, non le ho duplicate.`); if(!nw.length) return; foods.splice(0,foods.length,...old.foods,...nw); }
    const m={pasto:name,foods,ora:p.ora||(old&&old.ora)||null,t:h!=null?h:old?old.t:(mdAnchor(name)??(d.meals.length?Math.max(...mdFillTimes(d.meals).map(x=>x.t))+1:600))}; if(i>=0) d.meals[i]=m; else d.meals.push(m); changed.push(m); });
  mdReorder(d);
  return changed; }
/* ---------------- LETTORE SENZA AI: quantità + alimento → scheda. All'AI va solo quello che qui non si capisce ---------------- */
/* peso di 1 ml per i cibi solidi misurati a volume (da "1 cup" USDA = 236,6 ml) */
const MD_VOL={"Fagioli rossi cotti":0.75,"Ceci cotti":0.69,"Lenticchie cotte":0.84,"Riso bianco cotto":0.67,"Pasta cotta":0.55,"Netto Corn flakes":0.12,"Netto Pétales & Form' 3 cereali":0.12,"Anguria":0.64,"Ananas":0.70,"Mango":0.70,"Burro d'arachidi":1.09,"Miele":1.42};
[...MD_CARDS,...MD_STD].forEach(c=>{ if(MD_VOL[c.nome]&&!c.densita_g_ml) c.densita_g_ml=String(MD_VOL[c.nome]); });
const MD_NUMW={un:1,uno:1,una:1,due:2,tre:3,quattro:4,cinque:5,sei:6,sette:7,otto:8,nove:9,dieci:10,mezzo:.5,mezza:.5};
const MD_HARD=/\b(met[aà]|divis[oaie]|preparat\w*|restant\w*|resto|avanz\w*|togli\w*|elimin\w*|corregg\w*|corrett\w*|invece|sbagliat\w*|cambi\w*|spost\w*|ieri|quanto|quant[ie]|perch[eé]|porzion\w*|un terzo|un quarto|un quinto|circa met[aà]|non)\b|\?|%|\d\s*\/\s*\d/i;
const MD_Q=/(\d+(?:[.,]\d+)?)\s*(kg|grammi|grammo|gr|g|ml|cl|litri|litro|l|cucchiain[oi]|cucchiai[oi]?|cucchio|misurin[oi]|fett[ae]|pezz[oi]|pz)?(?![a-zàèéìòù\d])\.?(\s+(?:colm[oi]|ras[oi]))?/gi;
function mdLev(a,b){ if(Math.abs(a.length-b.length)>2) return 9; let r=[...Array(b.length+1).keys()]; for(let i=1;i<=a.length;i++){ let pr=r[0]; r[0]=i; for(let j=1;j<=b.length;j++){ const t=r[j]; r[j]=Math.min(r[j]+1,r[j-1]+1,pr+(a[i-1]===b[j-1]?0:1)); pr=t; } } return r[b.length]; }
/* ordine: etichette fisse → schede tue → storico usato spesso → banca dati → resto dello storico */
function mdIndex(){ const mine=new Set((st.foodCards||[]).map(c=>exKey(c.nome))), fx=new Set(MD_CARDS.map(c=>c.nome)), sd=new Set(MD_STD.map(c=>c.nome));
  const rk=c=>fx.has(c.nome)?0:mine.has(exKey(c.nome))?1:sd.has(c.nome)?3:(+c.usi>=5?2:4);
  const out=[]; mdCards().map(c=>[rk(c),c]).sort((a,b)=>a[0]-b[0]).forEach(([r,c])=>{ [c.nome,...String(c.alias||"").split(";")].forEach(n=>{ const k=exKey(n); if(k) out.push({k,s:k.split(" ").sort().join(" "),c,r}); }); });
  return out; }
function mdLookup(name,ix){
  const cl=t=>exKey(t).split(" ").filter(w=>!/^(di|del|dell|della|dello|dei|degli|delle|d|da|il|lo|la|i|gli|le|l|con|e|ed|of|in|al|allo|alla|po|net|nett[oi]|circa|pesat[oaie]|pulit[oaie])$/.test(w)||/petal|corn/.test(t)).join(" ");
  const base=String(name).replace(/\(.*?\)/g," ").replace(/\b(per|x)\s+(cuocere|friggere|condire|la cottura|cottura).*$/i," ").replace(/\bsenza\s+(buccia|guscio|osso|pelle)\b/ig," ");
  const k=cl(base); if(!k||k.length<3) return null; const so=k.split(" ").sort().join(" ");
  const strip=x=>x.k.split(" ").filter(w=>!/^(di|d|del|in|al)$/.test(w)).join(" ");
  let h=ix.find(x=>x.k===k)||ix.find(x=>strip(x)===k)||ix.find(x=>strip(x).split(" ").sort().join(" ")===so);
  /* "pollo cotto/crudo": senza una scheda precisa per lo stato di cottura non indovino */
  if(!h){ const max=k.length>=9?2:1; if(max){ let bd=9; ix.forEach(x=>{ if((k.length>=5?x.r<=3:x.r===0&&x.k.length>=4)&&x.k[0]===k[0]){ const d=mdLev(x.k,k); if(d<=max&&d<bd){ bd=d; h=x; } } }); } }
  return h?h.c:null; }
function mdItems(txt,ix){ const bad=[], out=[]; const add=(c,q,nome,x)=>out.push({nome:nome||c.nome,quantita:q,scheda:c.nome,g:null,ml:null,pezzi:null,cucchiai:null,cucchiaini:null,...x});
  let t=txt.replace(/\b(\d+)\s*%/g,"$1 %").replace(/(netto\s+)?(p[eé]tales\s+)?\b(3|tre)\s+cereali/gi,"netto petales");
  for(let line of t.split(/\n|;|\s\+\s|,(?!\d)/)){ line=line.replace(/^[\s\-•*·.:]+|[\s.:]+$/g,""); if(!line) continue;
    if(MD_HARD.test(line)){ bad.push(line); continue; }
    const yolk=line.match(/(\d+)\s*uov[ao]\s*\(?\s*(?:solo|con)?\s*(\d+)\s*(?:ross[oi]|tuorl[oi])\)?/i);
    if(yolk&&+yolk[1]>=+yolk[2]&&line.replace(yolk[0],"").replace(/[()\s]/g,"")===""){ const u=+yolk[2], al=+yolk[1]-u; if(u) add(mdCardFind("Uovo intero"),`${u} pz`,null,{pezzi:u}); if(al) add(mdCardFind("Albume crudo"),`${al} pz`,null,{pezzi:al}); continue; }
    line=line.replace(/\b(un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|mezzo|mezza)\b(?=\s+[a-zà-ù])/gi,w=>MD_NUMW[w.toLowerCase()]).replace(/½/g," 0.5 ");
    const qs=[...line.matchAll(MD_Q)]; if(!qs.length){ bad.push(line); continue; }
    const clean=x=>x.replace(/^[\s,.:=\-]+|[\s,.:=\-]+$/g,"").replace(/\s+(e|ed|con|poi|pi[uù])$/i,"").replace(/^(e|ed|con|poi|pi[uù]|anche)\s+/i,"").trim();
    const pre=clean(line.slice(0,qs[0].index)), post=clean(line.slice(qs[qs.length-1].index+qs[qs.length-1][0].length)); let pairs=null;
    if(!pre) pairs=qs.map((m,i)=>[m,clean(line.slice(m.index+m[0].length,i+1<qs.length?qs[i+1].index:undefined))]);
    else if(!post) pairs=qs.map((m,i)=>[m,clean(line.slice(i?qs[i-1].index+qs[i-1][0].length:0,m.index))]);
    else if(qs.length===1) pairs=[[qs[0],pre.length>=3&&mdLookup(pre+" "+post,ix)?pre+" "+post:/^(net\w*|crud[oaie]|cott[oaie]|senza .*)$/i.test(post)?pre+" "+post:""]];
    if(!pairs||pairs.some(x=>!x[1])){ bad.push(line); continue; }
    for(const [m,name] of pairs){ const n=fdNum(m[1]), u=(m[2]||"").toLowerCase(), q=m[0].trim(); if(!(n>0)){ bad.push(q+" "+name); continue; }
      const x=/^kg$/.test(u)?{g:n*1000}:/^g/.test(u)?{g:n}:u==="ml"?{ml:n}:u==="cl"?{ml:n*10}:/^l/.test(u)?{ml:n*1000}:/^misurin/.test(u)?{ml:n*90}:/^cucchiain/.test(u)?{cucchiaini:n*(/colm/.test(m[3]||"")?1.5:1)}:/^cucch/.test(u)?{cucchiai:n*(/colm/.test(m[3]||"")?1.5:1)}:{pezzi:n};
      const qt=x.pezzi!=null&&!u?`${m[1]} pz`:q;
      /* "cereali" = metà Netto Corn flakes e metà Netto 3 cereali */
      if(/^(i\s+|di\s+)?cereali(\s+(mix|netto|misti))?$/i.test(name.trim())&&(x.g||x.ml)){ ["Netto Corn flakes","Netto Pétales & Form' 3 cereali"].forEach(nm=>{ const h={}; for(const z in x) h[z]=x[z]/2; add(mdCardFind(nm),`${String(n/2).replace(".",",")} ${u}`,null,h); }); continue; }
      if(/^misurin/.test(u)&&!/whey|nitro/i.test(name)){ bad.push(q+" "+name); continue; }
      const c=mdLookup(name,ix); if(!c){ bad.push(q+" "+name); continue; }
      const it={scheda:c.nome,g:null,ml:null,pezzi:null,cucchiai:null,cucchiaini:null,quantita:qt,...x}, tst={...it}; mdSpoons(tst);
      if(!mdFromCard(c,tst)){ bad.push(q+" "+name+" (non so il peso)"); continue; }
      add(c,qt,null,x); } }
  return {out,bad}; }
const MD_MAIN=/riso|pasta|uov|pollo|manzo|maiale|bastoncini|salmone|tonno|tilapia|gamber|patat|fagioli|ceci|lenticchie|noodles|vermicelli|tofu/i;
/* restituisce {pasti (formato dell'AI), rest (testo da dare all'AI), bad (righe non capite)} */
function mdLocal(date,text,ts){ const ix=mdIndex(), d=mdDay(date); let t="\n"+String(text||"").replace(/\r/g,"")+"\n";
  /* "alla colazione manca X" / "aggiungi a colazione X" = aggiunta a quel pasto */
  t=t.replace(/\b(?:all[ao]?|a|nella|nel)[\s.']+(colazione|pranzo|cena)\s+(?:manca(?:va|no)?|aggiungi|c'era anche|anche)\s+(?:il|lo|la|i|gli|le|l')?\s*/gi,"\n$1\n").replace(/\baggiungi\s+(?:a|alla|al)\s+(colazione|pranzo|cena)\b\s*:?/gi,"\n$1\n");
  const H=/(?:^|\s)(?:a\s+)?(colazione|pranzo|cena|snack\s*n\.|(?:snack|spuntino|merenda)(?:\s*\d(?=\s*(?:[:\n]|$)))?)(?=[\s:.,-]|$)\s*[:.,-]?/gi;
  const segs=[]; let m, last=0, name=null; while((m=H.exec(t))){ segs.push({name,txt:t.slice(last,m.index)}); name=m[1]; last=m.index+m[0].length; H.lastIndex=last; } segs.push({name,txt:t.slice(last)});
  const list=segs.filter(x=>x.txt.trim()); const pasti=[], rest=[], bad=[]; let prev=null, sn=0; const now=new Date(ts||Date.now()), sd=ymdLocal(+now), h0=now.getHours()+now.getMinutes()/60;
  const nextDay=sd!==date&&ymdLocal(+now-864e5)===date&&h0<5, H1=sd===date?h0:nextDay?23.9:null; const hm=x=>{ x=Math.max(0,Math.min(1438,Math.round(x))); return String(Math.floor(x/60)).padStart(2,"0")+":"+String(x%60).padStart(2,"0"); };
  /* un pezzo che dipende da un altro ("restante del preparato") va all'AI insieme agli altri non capiti, nello stesso messaggio */
  for(const g of list){ const r=mdItems(g.txt,ix); const raw=(g.name?g.name+"\n":"")+g.txt.trim();
    let nm=g.name?mdName(g.name.trim().replace(/\s+/g," ").replace(/^(spuntino|merenda)/i,"Snack")):null, ora=null;
    if(nm) nm=nm[0].toUpperCase()+nm.slice(1).toLowerCase().replace(/^nack n\.?$/,"nack N.");
    if(r.bad.length||!r.out.length){ rest.push(raw); bad.push(...r.bad); const a=nm&&mdAnchor(nm); if(a) prev=a; continue; }
    const has=n=>d.meals.some(x=>mdName(x.pasto)===n)||pasti.some(x=>x.pasto===n);
    if(!nm){ if(H1==null){ rest.push(raw); bad.push("che pasto è? (giorno passato)"); continue; } const big=r.out.some(f=>MD_MAIN.test(f.scheda));
      nm=H1>=4&&H1<12&&!has("Colazione")?"Colazione":big&&H1>=11.5&&H1<17.5&&!has("Pranzo")?"Pranzo":big&&H1>=17.5&&!has("Cena")?"Cena":"Snack"; if(nm==="Snack") ora=hm(H1*60); }
    if(nm==="Snack"){ if(!ora) ora=hm(prev!=null?prev+60:(H1!=null?H1*60:930)); prev=mdHM(ora); nm="Snack "+(90+(++sn)); } else prev=mdAnchor(nm)??prev;
    const ex=pasti.find(x=>x.pasto===nm); if(ex) ex.alimenti.push(...r.out); else pasti.push({pasto:nm,ora,_agg:true,alimenti:r.out}); }
  return {pasti,rest:rest.join("\n\n"),bad}; }
let mdSaveT=null;
function mdQueueSave(date){ const d=mdDay(date), T=mdTarget();
  st.foodQ=(st.foodQ||[]).filter(x=>!(x.date===date&&x.md));
  const meals=mdFillTimes([...d.meals]).sort((a,b)=>mdOrder(a)-mdOrder(b)).map(m=>{ const t=mdTot(m); return {pasto:mdName(m.pasto),desc:m.foods.map(f=>f.nome).join(", "),kcal:t.kcal,p:t.p,c:t.c,g:t.g,foods:m.foods.map(f=>({...f,src:"app · "+(f.src||"stima AI")}))}; });
  st.foodQ.push({md:true,dir:"alimentazione/",raw:"",date,meals,tot:null,complete:!!d.closed,replace:true,target:fdTargetCols(T),tgt:T,nota:"",at:Date.now()}); save();
  clearTimeout(mdSaveT); mdSaveT=setTimeout(async()=>{ const ok=await flushFoodQ(); if(ok) mdSaveChat(date).catch(()=>{}); const s=$("#mdSync"); if(s){ s.textContent=ok?"☁ Salvato su GitHub":`⏳ Non ancora su GitHub (${st.foodQErr||"motivo sconosciuto"}). Riprovo da solo.`; s.className=(ok?"mdok":"mdq")+" xs"; } if(ok) loadFood(true); },1500); }
/* copia di sicurezza: i messaggi originali e le risposte del giorno in alimentazione/chat/AAAA-MM-GG.md (per ricostruire tutto anche dopo settimane) */
async function mdSaveChat(date){ const d=mdDay(date); if(!d.chat.length||!st.settings.ghToken) return;
  const md=[`# G${dayNo(date)} — ${date}`,"",...d.chat.map(x=>x.r==="u"?`**Tu:** ${x.t}`:`**Diario:** ${x.t}`),"","## Pasti registrati",...mdFillTimes([...d.meals]).sort((a,b)=>mdOrder(a)-mdOrder(b)).flatMap(m=>["",`### ${mdName(m.pasto)}`,"| Alimento | Quantità | kcal | P | C | F | Aff. |","|---|---|--:|--:|--:|--:|---|",...m.foods.map(f=>`| ${f.nome} | ${f.q} | ${mdF(f.kcal,0)} | ${mdF(f.p)} | ${mdF(f.c)} | ${mdF(f.g)} | ${f.aff||""} |`)])].join("\n");
  /* la sezione "## Note manuali" (scritta a mano su GitHub) non va mai persa: la rileggo e la rimetto in fondo */
  let keep="";
  try{ const r=await fetch(`https://api.github.com/repos/${st.settings.ghRepo}/contents/alimentazione/chat/${date}.md`,{headers:{"Authorization":"Bearer "+st.settings.ghToken,"Accept":"application/vnd.github.raw","X-GitHub-Api-Version":"2022-11-28"},cache:"no-store"});
    if(r.ok){ const t=await r.text(), k=t.indexOf("## Note manuali"); if(k>=0) keep="\n\n"+t.slice(k).trim(); }
    else if(r.status!==404) return; }catch(e){ return; }
  await ghPut(`alimentazione/chat/${date}.md`,md+keep+"\n",`Diario: chat ${date}`);
  if((st.preps||[]).length) await ghPut(`alimentazione/preparazioni.json`,JSON.stringify(st.preps,null,1)+"\n",`Diario: preparazioni`); }

/* ---------------- 📝 Note pasti: il testo che scrivi viene salvato così com'è, subito, in alimentazione/inbox/AAAA-MM-GG.md.
   Nessuna AI in mezzo: niente può andare perso o essere capito male. Il diario (CSV) viene compilato dopo, leggendo queste note. */
const nbTime=ts=>new Date(ts).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
function nbParse(md){ const out=[]; String(md||"").split("\n").forEach(l=>{ const m=l.match(/^- (\d\d:\d\d) · ([\s\S]*?) <!--n:([\w-]+)-->\s*$/); if(m) out.push({id:m[3],time:m[1],text:m[2].replace(/⏎/g,"\n")}); }); return out; }
let nbBusy=null;
async function flushInbox(){ if(nbBusy) return nbBusy; if(!st.settings.ghToken) return false;
  nbBusy=(async()=>{ let ok=true; const dates=[...new Set((st.inbox||[]).filter(x=>!x.saved).map(x=>x.date))];
    for(const date of dates){ try{ const path=`alimentazione/inbox/${date}.md`; const g=await gh(path); let remote=[];
        if(g.ok){ const j=await g.json(); remote=nbParse(decodeURIComponent(escape(atob(j.content.replace(/\n/g,""))))); } else if(g.status!==404) throw g.status;
        const mine=(st.inbox||[]).filter(x=>x.date===date), ids=new Set(remote.map(x=>x.id));
        const all=[...remote,...mine.filter(x=>!ids.has(x.id)).map(x=>({id:x.id,time:nbTime(x.ts),text:x.text}))].sort((a,b)=>a.time.localeCompare(b.time));
        const md=`# Note pasti G${dayNo(date)} — ${date}\n\nTesto scritto nell'app, salvato così com'è. Da qui si compila il diario.\n\n`+all.map(x=>`- ${x.time} · ${x.text.replace(/\n/g,"⏎")} <!--n:${x.id}-->`).join("\n")+"\n";
        await ghPut(path,md,`Note pasti ${date}`); mine.forEach(x=>x.saved=true); st.nbErr=""; save(); }
      catch(e){ ok=false; st.nbErr=`${typeof e==="number"?"GitHub "+e:(e&&e.message)||e} · ${nbTime(Date.now())}`; save(); } }
    return ok; })();
  try{ return await nbBusy; } finally{ nbBusy=null; } }
/* ricerca online gratuita per gli alimenti senza scheda: USDA FoodData Central (alimenti semplici) e Open Food Facts (confezionati) */
async function webUSDA(q){ const k=st.settings.usdaKey||"DEMO_KEY";
  const u=`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(k)}&query=${encodeURIComponent(q)}&dataType=${encodeURIComponent("Foundation,SR Legacy")}&pageSize=5&requireAllWords=true`;
  const r=await fetch(u); if(!r.ok) throw new Error("USDA "+r.status); const j=await r.json();
  for(const f of j.foods||[]){ const n=id=>{ const x=(f.foodNutrients||[]).find(y=>y.nutrientId===id); return x?x.value:null; };
    const k=n(1008)??n(2047)??n(2048); if(k==null) continue;
    return {nome:f.description,fonte:"USDA",id:f.fdcId,k,p:n(1003)||0,c:n(1005)||0,g:n(1004)||0}; }
  return null; }
async function webOFF(q,brand){ const u=`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=5&fields=code,product_name,brands,nutriments&app_name=GymCoach`;
  const r=await fetch(u); if(!r.ok) throw new Error("OFF "+r.status); const j=await r.json();
  const bw=exKey(brand||"").split(" ").filter(w=>w.length>=3);
  for(const x of j.products||[]){ const nu=x.nutriments||{}; const k=nu["energy-kcal_100g"]; if(k==null) continue;
    const hay=exKey((x.brands||"")+" "+(x.product_name||"")); if(bw.length&&!bw.every(w=>hay.includes(w))) continue;
    return {nome:[x.brands&&x.brands.split(",")[0],x.product_name].filter(Boolean).join(" ")||q,fonte:"Open Food Facts",id:x.code,k:+k,p:+(nu.proteins_100g||0),c:+(nu.carbohydrates_100g||0),g:+(nu.fat_100g||0)}; }
  return null; }
async function mdWebFill(j){ const todo=[]; (j.pasti||[]).forEach(p=>(p.alimenti||[]).forEach(f=>{ if(!f.prep&&!(f.scheda&&mdCardFind(f.scheda))) todo.push(f); }));
  await Promise.all(todo.map(async f=>{ mdSpoons(f); const gr=mdN(f.g)??mdN(f.ml); if(!(gr>0)) return; const en=String(f.nome_en||"").trim(), br=String(f.marca||"").trim();
    const tries=br?[()=>webOFF(br,br)]:[()=>en&&webUSDA(en)];
    for(const t of tries){ try{ const v=await Promise.race([t(),new Promise(r=>setTimeout(()=>r(null),8000))]); if(v&&v.k>=0&&v.k<=900){ f._web={...v,gr}; return; } }catch(e){} } })); }
function mdWebCard(f){ return {nome:f.nome,alias:[f.nome,f.web.nome].filter(Boolean),per:"100 g",k:Math.round(f.web.k*10)/10,p:Math.round(f.web.p*100)/100,c:Math.round(f.web.c*100)/100,g:Math.round(f.web.g*100)/100,dens:null,por_g:null,por_ml:null,pz_g:null,ean:f.web.fonte==="Open Food Facts"?String(f.web.id||""):"",src:"etichetta",fonte:`${f.web.fonte} ${f.web.id||""}: ${f.web.nome}`,usi:0,ultimo:ymdLocal(Date.now())}; }
/* note già su GitHub ma assenti sul telefono (telefono nuovo, memoria cancellata): le recupero per poterle vedere */
async function nbPullRemote(date){ if(!st.settings.ghToken) return false; try{ const g=await gh(`alimentazione/inbox/${date}.md`); if(!g.ok) return false;
    const j=await g.json(); const remote=nbParse(decodeURIComponent(escape(atob(j.content.replace(/\n/g,""))))); const have=new Set((st.inbox||[]).map(x=>x.id)); let n=0;
    remote.forEach(x=>{ if(have.has(x.id)) return; const [h,m]=x.time.split(":").map(Number); const d=new Date(date+"T00:00:00"); d.setHours(h,m);
      (st.inbox ||= []).push({id:x.id,ts:d.getTime(),date,text:x.text,saved:true,done:true,html:`<p class="muted xs">☁ Nota recuperata da GitHub.</p>`}); n++; });
    if(n) save(); return n>0; }catch(e){ return false; } }
/* calcolo di una nota con l'AI: registra i pasti, restituisce l'HTML con esito, tabella del pasto e riepilogo del giorno */
/* 1) legge l'app con le schede; 2) solo il resto va all'AI; 3) se l'AI non risponde il resto va in coda e riparte da solo */
async function nbProcess(x){ const date=x.date, d=mdDay(date), src=x.rest||x.text; if(!x.rest) d.chat.push({r:"u",t:x.text}); x.last=Date.now(); x.tries=(x.tries||0)+1; save();
  if(!x.rest){ const tw=(st.inbox||[]).find(y=>y!==x&&y.date===date&&y.done&&mdNorm(y.text)===mdNorm(x.text)&&x.ts-y.ts>=0&&x.ts-y.ts<30*60e3&&!/^\[/.test(y.text));
    if(tw){ x.done=true; x.queue=0; x.html=`<p class="mdok">✓ Già registrata alle ${nbTime(tw.ts)}: non la conto due volte.</p>`; d.chat.push({r:"a",t:"Nota identica già registrata: ignorata."}); save(); return; } }
  let L={pasti:[],rest:src,bad:[]}; try{ L=mdLocal(date,src,x.ts); }catch(e){ L.bad=["errore del lettore: "+(e.message||e)]; }
  let j={_by:"l'app, dalle tue schede (senza AI)",pasti:[]}, changed=[], aiErr="";
  if(L.pasti.length){ j.pasti=L.pasti; changed=mdApply(date,j); if(j._noq&&j._noq.length) L.bad.push(...j._noq); x.rest=L.rest; mdQueueSave(date); save(); }
  if(L.rest){ let k; try{ k=aiReady()?await mdAsk(date,L.rest):{err:"nessuna chiave AI"}; if(!k.err){ await mdWebFill(k); const n=(d.undo||[]).length; const c2=mdApply(date,k); if(L.pasti.length&&(d.undo||[]).length>1) d.undo.pop();
        changed=[...changed.filter(m=>d.meals.includes(m)&&!c2.includes(m)),...c2]; const by=L.pasti.length?"app + "+k._by:k._by; k.anomalie=[...(j.anomalie||[]),...(k.anomalie||[])]; j=k; j._by=by; } }catch(e){ k={err:"errore interno: "+(e.message||e)}; }
    if(k.err) aiErr=k.err; }
  if(aiErr){ x.rest=L.rest; x.queue=1; x.done=false; x.err=aiErr; } else { x.rest=""; x.queue=0; x.err=""; }
  const qs=(j.domande||[]).filter(Boolean), bad=changed.flatMap(m=>m.foods.filter(mdBad).map(f=>f.nome));
  const what=m=>`<b>${esc(mdName(m.pasto))}</b>: ${m.foods.map(f=>`${esc(f.nome)} ${esc(f.q||"")} (${mdF(f.kcal,0)} kcal, ${f.prep?"dalla preparazione":/^scheda/.test(f.src||"")?"📇 scheda":f.web?`${esc(f.src)} <button type="button" class="btn sm" data-savecard="${esc(encodeURIComponent(JSON.stringify(mdWebCard(f))))}">📌 Salva come scheda</button>`:"⚠ stima"})`).join(" · ")} — <b>${mdF(mdTot(m).kcal,0)} kcal</b>`;
  const esito=changed.length?`<p class="mdok">✅ Registrato</p><p>${changed.map(what).join("<br>")}</p>`
    :(j.elimina||[]).length?`<p class="mdok">✅ Tolto dal diario: ${esc((j.elimina||[]).join(", "))}</p>`
    :(j._noq||[]).length||aiErr?"":(j.anomalie||[]).length&&!L.rest?`<p class="mdok">✓ C'era già tutto.</p>`:qs.length?`<p class="mdq">❓ NON ancora registrato: rispondi con una nuova nota.</p>`:`<p class="mdko">❌ Niente registrato da questa nota.</p>`;
  x.html=`${esito}${aiErr?`<p class="mdq">⏳ In coda, riprovo da solo: <b>${esc(L.rest).replace(/\n+/g," · ")}</b></p>${L.bad.length?`<p class="xs">Non riconosco da solo: ${esc(L.bad.join("; "))}</p>`:""}<p class="muted xs">L'AI non ha risposto: ${esc(aiErr)}</p>`:""}${(j._noq||[]).length?`<p class="mdko">❌ Pasto NON registrato: non so calcolare ${esc(j._noq.join(", "))}. Riscrivilo con i grammi (o ml) oppure dammi i valori dell'etichetta.</p>`:""}${(j._miss||[]).length?`<p class="warn">⚠ Non registrato: ${esc(j._miss.join(", "))} (manca la resa della preparazione).</p>`:""}${bad.length?`<p class="warn">⚠ Da ricontrollare: ${esc(bad.join(", "))}.</p>`:""}${(j.anomalie||[]).filter(Boolean).length?`<p class="warn">⚠ ${(j.anomalie||[]).filter(Boolean).map(esc).join("<br>⚠ ")}</p>`:""}${qs.length?`<ul>${qs.map(q=>`<li>${esc(q)}</li>`).join("")}</ul>`:""}${changed.map(m=>mdMealTable(date,m)).join("")}${changed.length||(j.elimina||[]).length?mdSummary(date):""}${j.nota?`<p class="muted xs">${esc(j.nota)}</p>`:""}<p class="muted xs">Calcolato con ${esc(j._by||"AI di riserva")}</p>`;
  x.done=!aiErr&&!(j._noq||[]).length&&!!((j.anomalie||[]).length&&!L.rest||changed.length||(j.elimina||[]).length||(j.rinomina||[]).length);
  d.chat.push({r:"a",t:[j.capito,...qs].filter(Boolean).join(" ")+(changed.length?" [registrati: "+changed.map(m=>mdName(m.pasto)).join(", ")+"]":"")+(aiErr?` IN CODA (l'AI non ha risposto: ${aiErr}): ${L.rest.replace(/\n+/g," · ")}`:"")+` {${j._by||"AI"}}`}); save();
  if(changed.length||(j.elimina||[]).length||(j.rinomina||[]).length) mdQueueSave(date); else mdSaveChat(date).catch(()=>{}); }
/* coda automatica: all'apertura, al ritorno in primo piano e quando torna la rete. Nessuna nota resta ferma. */
let nbLock=Promise.resolve(), nbCur=null;
function nbRun(x){ return nbLock=nbLock.catch(()=>{}).then(async()=>{ if(x.done) return; nbCur=x.id; x.busy=true; try{ await nbProcess(x); }catch(e){ x.queue=1; x.html=`<p class="mdq">⏳ In coda, riprovo da solo (${esc(e.message||e)}).</p>`; }finally{ x.busy=false; nbCur=null; save(); } }); }
async function nbAuto(){ if(!st||!(st.inbox||[]).length||navigator.onLine===false) return; const lim=ymdLocal(Date.now()-3*864e5);
  const open=(st.inbox||[]).filter(x=>x.date>=lim&&!x.done&&x.id!==nbCur&&(x.queue||x.busy||(!x.html&&x.ts>Date.now()-864e5))); if(!open.length) return;
  if(st.settings.ghToken){ await loadFood(true); if(!food||food.err) return; }
  const g=new Set(((food&&food.gestite)||[]).map(mdNorm)); let n=0;
  for(const x of open){ if(x.done||x.id===nbCur) continue; x.busy=false; if(g.has(mdNorm(x.text))){ x.done=true; x.queue=0; x.rest=""; x.html=`<p class="mdok">✓ Inserita a mano nel diario.</p>`; n++; continue; }
    if(x.last&&Date.now()-x.last<Math.min(60,3*(x.tries||1))*60e3) continue; await nbRun(x); n++; }
  if(n){ save(); const i=$("#nbDate"), ta=$("#nbText"); if(i&&!(ta&&ta.value.trim())&&!ta?._rec) openNotes(i.value); } }
setTimeout(()=>nbAuto().catch(()=>{}),6000); setInterval(()=>{ if(!document.hidden) nbAuto().catch(()=>{}); },180000);
document.addEventListener("visibilitychange",()=>{ if(!document.hidden) setTimeout(()=>nbAuto().catch(()=>{}),1500); }); window.addEventListener("online",()=>nbAuto().catch(()=>{}));
let orChk=null;
async function orCheck(force){ const key=st.settings.orKey; if(!key) return {ok:false,t:"Manca la chiave OpenRouter in ⚙: uso solo le riserve (Gemini/Groq) se hai le loro chiavi."};
  if(!force&&orChk&&Date.now()-orChk.at<10*60e3) return orChk;
  try{ const r=await fetch("https://openrouter.ai/api/v1/key",{headers:{"Authorization":"Bearer "+key}});
    if(r.status===401) return orChk={at:Date.now(),ok:false,t:"Chiave OpenRouter non valida: correggila in ⚙."};
    if(!r.ok) return orChk={at:Date.now(),ok:false,t:"OpenRouter non risponde ("+r.status+"): userò le riserve."};
    const d=(await r.json()).data||{}; const used=+d.usage_daily||0;
    const lim=d.free_model_daily_requests||(d.is_free_tier===false?1000:50);
    return orChk={at:Date.now(),ok:true,t:`OpenRouter pronto · solo modelli gratuiti (max ${lim} calcoli al giorno)${used>0?` · ⚠ oggi risultano ${used.toFixed(4)} $ di credito usati: controlla`:" · 0 $ spesi oggi"}`}; }
  catch(e){ return {ok:false,t:navigator.onLine===false?"Offline: le note restano sul telefono.":"Non riesco a controllare OpenRouter ("+(e.message||e.name)+")."}; } }
async function openNotes(date){
  const today=ymdLocal(Date.now()); date=date||today;
  if(st.settings.ghToken) await loadFood(!(st.foodQ||[]).some(x=>x.date===date)); else if(!food){ try{ food=JSON.parse(localStorage.getItem("gc_food")||"null"); }catch(e){} }
  const notes=(st.inbox||[]).filter(x=>x.date===date).sort((a,b)=>a.ts-b.ts);
  { const g=new Set(((food&&food.gestite)||[]).map(mdNorm)); notes.forEach(x=>{ if(!x.done&&x.id!==nbCur&&g.has(mdNorm(x.text))){ x.done=true; x.queue=0; x.busy=false; x.html=`<p class="mdok">✓ Inserita a mano nel diario.</p>`; } }); }
  const day=((typeof food!=="undefined"&&food&&food.pasti)||[]).filter(r=>r.data===date);
  openSheet("📝 Pasti",`<div class="fdtop"><input type="date" class="inp" id="nbDate" value="${date}" max="${today}"><span class="muted">G${dayNo(date)}</span></div>
    <p class="muted" style="margin-top:4px">Scrivi o detta tutto quello che mangi, come viene: quantità, preparazioni, correzioni, foto di etichette descritte a parole. <b>Ogni nota viene salvata subito così com'è</b>, poi calcolo il pasto e ti mostro cosa ho registrato con la tabella.</p>
    <div class="nblog">${notes.length?notes.map(x=>`<div class="nbrow"><div class="msg me">${esc(x.text).replace(/\n/g,"<br>")}<br><small class="muted">${nbTime(x.ts)} · ${x.saved?"✓ nota salvata":"⏳ nota non ancora salvata"}</small></div>${x.html?`<div class="msg ai">${x.html}${x.done?"":`<button type="button" class="btn sm" data-reproc="${x.id}">↻ Ricalcola</button>`}</div>`:x.busy?`<div class="msg ai">Calcolo…</div>`:aiReady()?`<div class="msg ai"><button type="button" class="btn sm" data-reproc="${x.id}">Calcola</button></div>`:""}</div>`).join(""):`<p class="muted">Ancora nessuna nota oggi.</p>`}
      ${notes.some(x=>!x.saved)?`<p class="mdq xs">⏳ Alcune note non sono ancora su GitHub${st.nbErr?` (${esc(st.nbErr)})`:""}. Restano sul telefono finché non vanno. <button type="button" class="btn sm" id="nbRetry">Salva ora</button></p>`:notes.length?`<p class="mdok xs">☁ Tutte le note sono su GitHub.</p>`:""}</div>
    <textarea class="inp" id="nbText" rows="3" placeholder="Es. pranzo 150g riso crudo 4 uova un filo d'olio"></textarea>
    <div class="row" style="margin:8px 0">${(mdDay(date).undo||[]).length?`<button type="button" class="btn" id="mdUndo2">↶ Annulla</button>`:""}${SR?`<button type="button" class="btn" id="nbMic">🎤 Detta</button>`:""}<button type="button" class="btn acc" id="nbGo" style="flex:1">Salva nota</button></div>
    <div class="row" style="margin:0 0 8px"><button type="button" class="btn sm" id="nbPhoto">📸 Foto etichetta</button><button type="button" class="btn sm" id="nbScan">📷 Codice a barre</button><input type="file" id="nbFile" accept="image/*" capture="environment" hidden></div>
    <div id="fcForm"></div>
    ${mdDay(date).meals.length?`<label class="chk" style="display:block;margin:6px 0"><input type="checkbox" id="nbClosed" ${mdDay(date).closed?"checked":""}> ✅ Giornata finita (entra nelle medie e nel grafico)${mdDay(date).autoClosed?' <span class="muted xs">· chiusa in automatico</span>':""}</label>`:""}
    ${mdDay(date).meals.length?mdSummary(date):`<p class="muted">Nel diario non c'è ancora niente per G${dayNo(date)}.</p>`}
    <p class="xs ${(st.foodQ||[]).some(x=>x.date===date)?"mdq":"mdok"}">${(st.foodQ||[]).some(x=>x.date===date)?`⏳ Diario non ancora su GitHub${st.foodQErr?` (${esc(st.foodQErr)})`:""}`:mdDay(date).meals.length?"☁ Diario salvato su GitHub":""}</p>
    <p class="xs" id="orStat">${orChk?`<span class="${orChk.ok?"mdok":"mdko"}">${orChk.ok?"✅":"❌"} ${esc(orChk.t)}</span>`:"Controllo OpenRouter…"}</p>
    <p class="xs"><a href="https://github.com/${esc(st.settings.ghRepo||"valeriowork360/GymCoach-dati")}/tree/main/alimentazione/inbox" target="_blank" rel="noopener">📂 Archivio di tutte le note (GitHub)</a> · <a href="https://github.com/${esc(st.settings.ghRepo||"valeriowork360/GymCoach-dati")}/tree/main/alimentazione/chat" target="_blank" rel="noopener">risposte e tabelle</a></p>
    <p class="muted xs">App v${APP_VERSION} · modelli pasti (gratuiti): ${esc((st.settings.orFree||["da scegliere"]).join(", "))}</p>`);
  $("#nbDate").onchange=e=>openNotes(e.target.value);
  if($("#nbClosed")) $("#nbClosed").onchange=e=>{ const d=mdDay(date); d.closed=e.target.checked; d.closedLocal=true; d.autoClosed=false; d.reopened=!e.target.checked&&date<ymdLocal(Date.now()); save(); mdQueueSave(date); openNotes(date); };
  /* i giorni passati rimasti aperti si chiudono da soli (si possono riaprire col segno di spunta) */
  if(st.settings.ghToken&&typeof food!=="undefined"&&food){ const today0=ymdLocal(Date.now());
    (food.giorni||[]).filter(r=>r.giorno_completo!=="sì"&&r.data<today0&&r.data>=ymdLocal(Date.now()-10*864e5)).forEach(r=>{ const d=mdDay(r.data); if(!d.closed&&d.meals.length&&!d.reopened){ d.closed=true; d.closedLocal=true; d.autoClosed=true; save(); mdQueueSave(r.data); } }); }
  $("#sheetBody").querySelectorAll("[data-savecard]").forEach(b=>b.onclick=()=>{ try{ const card=JSON.parse(decodeURIComponent(b.dataset.savecard));
    st.foodCards=[...(st.foodCards||[]).filter(c=>fnorm(c.nome)!==fnorm(card.nome)),card]; (st.cardQ ||= []).push(card); save(); flushCards();
    (st.inbox||[]).forEach(y=>{ if(y.html&&y.html.includes(b.dataset.savecard)) y.html=y.html.split(`<button type="button" class="btn sm" data-savecard="${b.dataset.savecard}">📌 Salva come scheda</button>`).join("✓ scheda salvata"); }); save();
    b.replaceWith(document.createTextNode("✓ scheda salvata")); }catch(e){ alert("Non riesco a salvare la scheda: "+e.message); } });
  const ND={notes:true};
  $("#nbPhoto").onclick=()=>$("#nbFile").click();
  $("#nbFile").onchange=e=>{ const f=e.target.files[0]; e.target.value=""; if(f) fcPhoto(ND,f); };
  $("#nbScan").onclick=()=>fcScan(ND,null);
  if(!openNotes._pulled) openNotes._pulled={}; if(!openNotes._pulled[date]){ openNotes._pulled[date]=1; nbPullRemote(date).then(n=>{ if(n&&$("#nbDate")&&$("#nbDate").value===date) openNotes(date); }); }
  orCheck().then(c=>{ const el=$("#orStat"); if(el) el.innerHTML=`<span class="${c.ok?"mdok":"mdko"}">${c.ok?"✅":"❌"} ${esc(c.t)}</span>`; });
  if($("#nbRetry")) $("#nbRetry").onclick=async()=>{ await flushInbox(); openNotes(date); };
  if($("#nbMic")) $("#nbMic").onclick=()=>{ const ta=$("#nbText"), b=$("#nbMic"); if(b._rec){ b._rec.stop(); return; }
    const r=new SR(); r.lang="it-IT"; r.continuous=true; r.interimResults=false; const base=ta.value; let said="";
    r.onresult=ev=>{ for(let k=ev.resultIndex;k<ev.results.length;k++) if(ev.results[k].isFinal) said+=" "+ev.results[k][0].transcript; ta.value=(base+" "+said).trim(); };
    r.onend=()=>{ b._rec=null; b.textContent="🎤 Detta"; }; r.start(); b._rec=r; b.textContent="⏹ Stop"; };
  const run=async x=>{ x.busy=true; x.done=false; openNotes(date); await nbRun(x); if($("#nbDate")) openNotes($("#nbDate").value); };
  $("#sheetBody").querySelectorAll("[data-reproc]").forEach(b=>b.onclick=()=>{ const x=(st.inbox||[]).find(y=>y.id===b.dataset.reproc); if(x) run(x); });
  if($("#mdUndo2")) $("#mdUndo2").onclick=()=>{ const d=mdDay(date), s=(d.undo||[]).pop(); if(s==null) return; d.meals=JSON.parse(s); save(); mdQueueSave(date); (st.inbox||[]).filter(y=>y.date===date).slice(-1).forEach(y=>{ y.html=(y.html||"")+`<p class="mdok">↶ Annullato: il diario è tornato com'era prima di questa nota.</p>`; y.done=false; }); save(); openNotes(date); };
  $("#nbGo").onclick=async()=>{ const text=$("#nbText").value.trim(); if(!text) return; const ts=Date.now();
    const x={id:ts.toString(36)+Math.random().toString(36).slice(2,5),ts,date,text,saved:false}; (st.inbox ||= []).push(x); save();
    $("#nbText").value=""; flushInbox().then(()=>{ const s=(st.inbox||[]).find(y=>y.id===x.id); if(s&&$("#nbDate")) openNotes(date); });
    await run(x); };
  if(st.settings.ghToken && !food) loadFood().then(()=>{}).catch(()=>{});
}


/* ---------------- 🍽 Alimentazione: dashboard (come il report del diario) + inserimento ---------------- */
/* scala unica sul % del target, usata da grafici, tabelle e stati: blu <89, verde 89–116, rosso 116–120, fucsia >120.
   Verde continuo: fluo a 100, chiaro sotto, scuro sopra; più è lontano da 100 più è trasparente */
const PCT_LO=0.89, PCT_HI=1.16, PCT_SCALE=[[PCT_LO,"#3987e5","sotto"],[PCT_HI,"","centrato"],[1.20,"#d0453b","sopra"],[Infinity,"#d6339a","molto sopra"]];
const pctFascia=r=>PCT_SCALE.find(([lim])=>r<lim), pctStato=r=>r==null?"":pctFascia(r)[2];
function pctVerde(r,testo){ const d=Math.min(1,r<1?(1-r)/(1-PCT_LO):(r-1)/(PCT_HI-1)), F=[57,255,20], L=r<1?[140,248,140]:[16,140,62], m=Math.min(1,d*2.2);
  return `rgba(${F.map((x,j)=>Math.round(x+(L[j]-x)*m)).join(",")},${testo?1:Math.round((1-0.5*d)*100)/100})`; }
const pctCol=r=>r==null?"#6b727c":pctFascia(r)[1]||pctVerde(r);
const pctLegend=()=>`<div class="legend"><span><i style="background:#3987e5"></i>&lt;89%</span><span class="lgv">89%<i style="background:linear-gradient(90deg,${[0.89,0.92,0.95,0.98,1,1.03,1.07,1.11,1.159].map(x=>`${pctVerde(x)} ${Math.round((x<1?(x-0.89)/0.22:0.5+(x-1)/0.32)*100)}%`).join(",")})"><em>100</em></i>116%</span><span><i style="background:#d0453b"></i>116–120%</span><span><i style="background:#d6339a"></i>&gt;120%</span></div>`;
/* target del giorno: fisso (nel diario min e max sono 92,5% e 105%: servono solo a ricavarlo) oppure a intervallo (G1–G58): lì il 100% è il centro */
function fdTargetOf(lo,hi){ if(lo==null||hi==null) return null; return Math.abs(hi/lo-FD_HI/FD_LO)<0.002?{t:lo/FD_LO}:{lo,hi}; }
function fdPct(v,T){ if(v==null||!T) return null; if(T.t) return v/T.t; return v/((T.lo+T.hi)/2); }
/* fascia verde disegnata nei grafici */
const fdBand=T=>{ if(!T) return null; const m=T.t||(T.lo+T.hi)/2; return {lo:m*PCT_LO,hi:m*PCT_HI}; };
/* periodi da 7, 14 o 30 giorni: ‹ torna indietro di un periodo intero, › torna avanti; "off" = quanti periodi indietro */
const fdOff={food:0,dash:0};
function fdFinestra(all,rng,chi){ if(!rng){ fdOff[chi]=0; return all; } const max=Math.max(0,Math.ceil(all.length/rng)-1), o=fdOff[chi]=Math.min(Math.max(0,fdOff[chi]),max), b=all.length-o*rng; return all.slice(Math.max(0,b-rng),b); }
function fdNavHtml(all,days,rng,chi){ if(!rng) return ""; const o=fdOff[chi], anno=new Date(days[0].t).getFullYear()!==new Date(all[all.length-1].t).getFullYear();
  return `<div class="fdnav"><button type="button" data-fo="1" aria-label="Periodo precedente"${days[0]===all[0]?" disabled":""}>‹</button><b>${dateTxt(days[0].t)} – ${dateTxt(days[days.length-1].t)}${anno?" "+new Date(days[days.length-1].t).getFullYear():""}</b><button type="button" data-fo="-1" aria-label="Periodo successivo"${o?"":" disabled"}>›</button></div>`; }
const fdNavBind=(B,chi,draw)=>B.querySelectorAll("[data-fo]").forEach(b=>b.onclick=()=>{ fdOff[chi]+=+b.dataset.fo; draw(); });
const fdTT=T=>!T?"—":T.t?fmtIt(T.t):`${fmtIt(T.lo)}–${fmtIt(T.hi)}`;
const fmtIt=(v,d=0)=>v==null?"—":(Math.round(v*10**d)/10**d).toLocaleString("it-IT",{maximumFractionDigits:d});
function foodDays(f){
  const N=v=>v===""||v==null?null:+String(v).replace(",",".");
  return (f.giorni||[]).map(r=>({g:+r.giorno,d:r.data,t:Date.parse(r.data+"T12:00:00+07:00"),k:N(r.kcal),p:N(r.proteine_g),c:N(r.carboidrati_g),f:N(r.grassi_g),ok:r.giorno_completo!=="no",tg:r.target||"",nota:r.nota||"",
    T:{k:fdTargetOf(N(r.kcal_min),N(r.kcal_max)),p:fdTargetOf(N(r.proteine_min_g),N(r.proteine_max_g)),c:fdTargetOf(N(r.carboidrati_min_g),N(r.carboidrati_max_g)),f:fdTargetOf(N(r.grassi_min_g),N(r.grassi_max_g))}}))
    .filter(x=>!isNaN(x.t)).sort((a,b)=>a.t-b.t);
}
function foodPeriods(days){ const out=[]; days.forEach(x=>{ const key=x.tg+"|"+["k","p","c","f"].map(m=>fdTT(x.T[m])).join("|"); const l=out[out.length-1]; if(l&&l.key===key) l.days.push(x); else out.push({key,days:[x],T:x.T}); });
  out.forEach(p=>{ p.a=p.days[0].g; p.b=p.days[p.days.length-1].g; p.lab=p.a===p.b?`G${p.a}`:`G${p.a}–G${p.b}`; }); return out; }
function foodAvg(list){ const c=list.filter(x=>x.ok), m=k=>{ const v=c.map(x=>x[k]).filter(z=>z!=null); return v.length?v.reduce((a,b)=>a+b,0)/v.length:null; };
  const sp=k=>c.reduce((a,x)=>a+(x[k]||0),0), kc=4*sp("p")+4*sp("c")+9*sp("f");
  return {n:c.length,k:m("k"),p:m("p"),c:m("c"),f:m("f"),pp:kc?4*sp("p")/kc:null,pc:kc?4*sp("c")/kc:null,pf:kc?9*sp("f")/kc:null}; }
/* fascia ±6% che contiene più giorni: valore "abituale" di ogni macro */
function foodSteady(list,k){ const v=list.filter(x=>x.ok&&x[k]!=null); let best=null;
  v.forEach(c=>{ const lo=c[k]*0.94, hi=c[k]*1.06, inn=v.filter(x=>x[k]>=lo&&x[k]<=hi); if(!best||inn.length>best.inn.length) best={inn}; });
  if(!best) return null; const vals=best.inn.map(x=>x[k]); return {mean:vals.reduce((a,b)=>a+b,0)/vals.length,lo:Math.min(...vals),hi:Math.max(...vals),n:vals.length,of:v.length,days:best.inn.map(x=>"G"+x.g)}; }
/* grafico a colonne giorno per giorno con colore sul % del target, fascia del target e linee ai cambi di target */
function foodBars(days,k,opt={}){
  const W=340,H=opt.h||170,L=36,R=6,T=8,B=22, n=days.length; if(!n) return "";
  const val=x=>k==="meal"?opt.val(x):x[k];
  const vs=days.map(val).filter(v=>v!=null), bands=k==="meal"?[]:days.map(x=>x.T[k]).filter(Boolean);
  const top0=opt.top||Math.max(...vs,...bands.map(T=>fdBand(T).hi)), stp=(()=>{ const raw=top0*1.03/4, e=10**Math.floor(Math.log10(raw)), m=raw/e; return (m<=1?1:m<=2?2:m<=2.5?2.5:m<=5?5:10)*e; })(), top=Math.ceil(top0*1.03/stp)*stp;
  const slot=(W-L-R)/n, bw=Math.max(1.5,Math.min(18,slot*0.72)), Y=v=>T+(H-T-B)*(1-v/top), X=i=>L+slot*(i+.5);
  let s=`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img">`;
  for(let v=0;v<=top+1e-9;v+=stp) s+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L-4}" y="${Y(v)+3}" class="ax" text-anchor="end">${v>=1000?fmtIt(v/1000,1)+"k":v}</text>`;
  if(k!=="meal") days.forEach((x,i)=>{ const Tt=x.T[k]; if(!Tt) return; const {lo,hi}=fdBand(Tt); s+=`<rect x="${(L+slot*i).toFixed(1)}" y="${Y(hi).toFixed(1)}" width="${(slot+0.3).toFixed(1)}" height="${(Y(lo)-Y(hi)).toFixed(1)}" fill="#9aa6b2" fill-opacity=".16"/>`; });
  if(k!=="meal") days.forEach((x,i)=>{ if(i&&x.tg!==days[i-1].tg) s+=`<line x1="${(L+slot*i).toFixed(1)}" x2="${(L+slot*i).toFixed(1)}" y1="${T}" y2="${H-B}" stroke="#9aa6b2" stroke-dasharray="3 3" stroke-width="1"/>`; });
  if(opt.avg!=null) s+=`<line x1="${L}" x2="${W-R}" y1="${Y(opt.avg)}" y2="${Y(opt.avg)}" stroke="#e8edf2" stroke-dasharray="4 3" stroke-width="1.2"/>`;
  const every=Math.max(1,Math.ceil(n/6));
  days.forEach((x,i)=>{ const v=val(x), cx=X(i);
    if(v!=null&&v>0){ const y=Y(v), r=Math.min(3,bw/2), col=k==="meal"?opt.col:(!x.ok?"#6b727c":pctCol(fdPct(v,x.T[k])));
      s+=`<path d="M${(cx-bw/2).toFixed(1)},${Y(0).toFixed(1)} V${(y+r).toFixed(1)} Q${(cx-bw/2).toFixed(1)},${y.toFixed(1)} ${(cx-bw/2+r).toFixed(1)},${y.toFixed(1)} H${(cx+bw/2-r).toFixed(1)} Q${(cx+bw/2).toFixed(1)},${y.toFixed(1)} ${(cx+bw/2).toFixed(1)},${(y+r).toFixed(1)} V${Y(0).toFixed(1)} Z" fill="${col}"/>`; }
    if(i%every===0) s+=`<text x="${cx}" y="${H-6}" class="ax" text-anchor="middle">G${x.g}</text>`;
    const pc=k==="meal"?null:fdPct(v,x.T[k]);
    const tip=`<b>G${x.g} · ${new Date(x.t).toLocaleDateString("it-IT",{weekday:"short",day:"2-digit",month:"2-digit"})}</b>${x.ok?"":" · parziale"}<br>${opt.lab||""} ${v!=null?fmtIt(v,k==="k"||k==="meal"?0:1):"—"} ${k==="k"||k==="meal"?"kcal":"g"}${pc!=null?` · ${fmtIt(pc*100,1)}% del target`:""}${k!=="meal"?`<br><span class="muted">Target ${fdTT(x.T[k])}</span>`:""}`;
    s+=`<rect x="${(L+slot*i).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${H-T-B}" fill="transparent" class="hit" data-tip="${esc(tip)}"/>`; });
  return `<div class="chartwrap">${s}</svg><div class="tip" hidden></div></div>`;
}
const foodTabs=on=>`<div class="seg ftabs"><button type="button" data-ft="dash" class="${on==="dash"?"on":""}">📊 Dashboard</button><button type="button" data-ft="in" class="${on==="in"?"on":""}">✍ Pasti</button></div>`;
function bindFoodTabs(){ document.querySelectorAll("#sheetBody [data-ft]").forEach(b=>b.onclick=()=>b.dataset.ft==="dash"?openFoodDash():openNotes()); }
async function openFoodDash(force){
  openSheet("Alimentazione",`${foodTabs("dash")}<div id="fdash"><p class="muted">Carico i dati…</p></div>`); bindFoodTabs();
  if(!st.settings.ghToken){ $("#fdash").innerHTML=`<p class="muted">Collega il backup GitHub in ⚙ Impostazioni: i dati sono nella cartella <b>alimentazione/</b> del tuo repository.</p>`; return; }
  const f=await loadFood(force); const B=$("#fdash"); if(!B) return;
  if(!f||!f.giorni||!f.giorni.length){ B.innerHTML=`<p class="muted">${f&&f.err?"Non riesco a leggere i dati ("+esc(f.err)+").":"Nessun dato di alimentazione."}</p>`; return; }
  const all=foodDays(f), per=foodPeriods(all), rng=st.ui.fdRange??0, days=fdFinestra(all,rng,"dash");
  const first=all[0], last=all[all.length-1], A=foodAvg(all), lp=per[per.length-1], LA=foodAvg(lp.days);
  const pct=v=>v==null?"—":Math.round(v*100)+"%";
  const split=T=>{ const v=k=>T[k]?(T[k].t??(T[k].lo+T[k].hi)/2):null; const p=v("p"),c=v("c"),g=v("f"); if(p==null||c==null||g==null) return "—"; const kc=4*p+4*c+9*g; return `${Math.round(400*p/kc)} / ${Math.round(400*c/kc)} / ${Math.round(900*g/kc)}`; };
  // periodi per le medie: ogni target, dal primo target fisso in poi, ultimi 7/14 giorni e tutto
  const fixedFrom=all.find(x=>x.T.k&&x.T.k.t), sets=[...per.map(p=>({lab:p.lab,days:p.days}))];
  if(fixedFrom&&fixedFrom!==all[0]&&per.filter(p=>p.T.k&&p.T.k.t).length>1) sets.push({lab:`G${fixedFrom.g}–G${last.g}`,days:all.filter(x=>x.g>=fixedFrom.g)});
  sets.push({lab:"Ultimi 14 giorni",days:all.slice(-14)},{lab:"Ultimi 7 giorni",days:all.slice(-7)},{lab:`G${first.g}–G${last.g}`,days:all,bold:true});
  const steadySets=[per[0]&&{lab:per[0].lab,days:per[0].days},fixedFrom&&fixedFrom!==all[0]&&{lab:`G${fixedFrom.g}–G${last.g}`,days:all.filter(x=>x.g>=fixedFrom.g)},per.length>1&&{lab:lp.lab,days:lp.days}].filter(Boolean);
  const M=[["k","Calorie","kcal"],["p","Proteine","g"],["c","Carboidrati","g"],["f","Grassi","g"]];
  // pasti: colazione, pranzo, cena, spuntini/altro
  const mealCat=p=>{ const l=String(p||"").toLowerCase(); return /^colaz/.test(l)?"col":/^pranzo/.test(l)?"pra":/^cena/.test(l)?"cen":"alt"; };
  const mealK={}; (f.pasti||[]).forEach(m=>{ const g=+m.giorno, v=+String(m.kcal||"").replace(",","."); if(!g||isNaN(v)) return; const o=(mealK[g] ||= {col:0,pra:0,cen:0,alt:0}); o[mealCat(m.pasto)]+=v; });
  const MC=[["col","Colazione","#3987e5"],["pra","Pranzo","#f0862a"],["cen","Cena","#199e70"],["alt","Spuntini, shake e altro","#b0569e"]];
  let h=`<div class="seg"><button type="button" data-dr="7" class="${rng===7?"on":""}">7 g</button><button type="button" data-dr="14" class="${rng===14?"on":""}">14 g</button><button type="button" data-dr="30" class="${rng===30?"on":""}">30 g</button><button type="button" data-dr="0" class="${!rng?"on":""}">Tutto</button></div>${fdNavHtml(all,days,rng,"dash")}
    <p class="fdsum">G${first.g}–G${last.g} · ${new Date(first.t).toLocaleDateString("it-IT",{day:"numeric",month:"long"})} – ${new Date(last.t).toLocaleDateString("it-IT",{day:"numeric",month:"long",year:"numeric"})}. In ${A.n} giorni la media è <b>${fmtIt(A.k)} kcal</b>, P ${fmtIt(A.p)} · C ${fmtIt(A.c)} · G ${fmtIt(A.f)} g. ${per.length>1?`Dal G${lp.a} (target ${fdTT(lp.T.k)} kcal · P ${fdTT(lp.T.p)} · C ${fdTT(lp.T.c)} · G ${fdTT(lp.T.f)}) la media è <b>${fmtIt(LA.k)} kcal</b>, P ${fmtIt(LA.p)} · C ${fmtIt(LA.c)} · G ${fmtIt(LA.f)} g.`:""}</p>
    <div class="card"><h3>Calorie giorno per giorno</h3><p class="muted cap">Colonna colorata sul % del target del giorno · fascia grigia = 89–116% del target · tratteggio = cambio di target</p>${pctLegend()}${foodBars(days,"k",{lab:"Calorie"})}</div>
    <div class="card"><h3>Proteine, carboidrati e grassi giorno per giorno</h3>${pctLegend()}${M.slice(1).map(([k,n])=>`<h4 class="fdh4">${n}</h4>${foodBars(days,k,{lab:n,h:130})}`).join("")}</div>
    <div class="card"><h3>Target per periodo</h3><div class="ovt"><table class="ftab"><thead><tr><th>Periodo</th><th>kcal</th><th>P g</th><th>C g</th><th>G g</th><th>% P/C/G</th></tr></thead><tbody>${per.map(p=>`<tr><td>${p.lab}</td><td>${fdTT(p.T.k)}</td><td>${fdTT(p.T.p)}</td><td>${fdTT(p.T.c)}</td><td>${fdTT(p.T.f)}</td><td>${split(p.T)}</td></tr>`).join("")}</tbody></table></div>
      <p class="muted xs">Target a intervallo: il 100% è il centro. Target fissi: % del valore.</p></div>
    <div class="card"><h3>Media giornaliera e ripartizione calorica</h3><div class="ovt"><table class="ftab"><thead><tr><th>Periodo</th><th>Giorni</th><th>kcal</th><th>P</th><th>C</th><th>G</th><th>% P</th><th>% C</th><th>% G</th></tr></thead><tbody>${sets.map(z=>{ const a=foodAvg(z.days); return `<tr class="${z.bold?"b":""}"><td>${z.lab}</td><td>${a.n}</td><td>${fmtIt(a.k)}</td><td>${fmtIt(a.p)}</td><td>${fmtIt(a.c)}</td><td>${fmtIt(a.f)}</td><td>${pct(a.pp)}</td><td>${pct(a.pc)}</td><td>${pct(a.pf)}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="muted xs">Solo giorni completi. Percentuali sui grammi totali del periodo (P e C 4 kcal/g, G 9 kcal/g).</p></div>
    <div class="card"><h3>Valori più costanti</h3><p class="muted cap">Fascia ±6% che contiene più giorni: il valore "abituale" di ogni macro.</p><div class="ovt"><table class="ftab"><thead><tr><th>Periodo</th>${M.map(([,n])=>`<th>${n}</th>`).join("")}</tr></thead><tbody>${steadySets.map(z=>`<tr><td>${z.lab}</td>${M.map(([k])=>{ const q=foodSteady(z.days,k); return `<td>${q?`~${fmtIt(q.mean)} <span class="muted xs">(${fmtIt(q.lo)}–${fmtIt(q.hi)}) · ${q.n}/${q.of} gg</span>`:"—"}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div></div>
    <div class="card"><h3>Calorie per pasto giorno per giorno</h3><p class="muted cap">Stessa scala per tutti · tratteggio = media del pasto nei giorni in cui c'è · vuoto = pasto non fatto</p>${(()=>{ const mTop=Math.max(1,...days.map(x=>Math.max(...Object.values(mealK[x.g]||{col:0})))); return MC.map(([key,n,c])=>{ const vals=days.map(x=>(mealK[x.g]||{})[key]||0).filter(v=>v>0), avg=vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null;
      return `<h4 class="fdh4">${n} · media ${fmtIt(avg)} kcal</h4>${foodBars(days,"meal",{val:x=>(mealK[x.g]||{})[key]||0,col:c,avg,lab:n,h:110,top:mTop})}`; }).join(""); })()}</div>
    <div class="card"><h3>Tutti i giorni</h3><p class="muted cap">Cella colorata sul % del target del giorno. Tocca un giorno per pasti e note.</p>${pctLegend()}<div class="ovt"><table class="ftab fdays"><thead><tr><th>G</th><th>Data</th><th>kcal</th><th>P</th><th>C</th><th>G</th><th>Target</th></tr></thead><tbody>${all.slice().reverse().map(x=>{ const cell=(k,d)=>{ const r=fdPct(x[k],x.T[k]); return `<td class="num" style="background:${x.ok&&r!=null?`color-mix(in srgb,${pctCol(r)} 38%,transparent)`:"transparent"}" title="${r!=null?fmtIt(r*100,1)+"%":""}">${fmtIt(x[k],d)}</td>`; };
      return `<tr data-fg="${x.g}"><td>${x.g}</td><td>${dateTxt(x.t)}</td>${cell("k",0)}${cell("p",1)}${cell("c",1)}${cell("f",1)}<td class="xs">${esc(x.tg)}${x.nota?" 📝":""}</td></tr>`; }).join("")}</tbody></table></div></div>
    <p class="muted" style="margin:10px 2px">Dati fino al ${new Date(last.t).toLocaleDateString("it-IT")} · <a href="#" id="fdashReload">aggiorna</a></p>`;
  B.innerHTML=h; bindTips(B);
  B.querySelectorAll("[data-dr]").forEach(b=>b.onclick=()=>{ st.ui.fdRange=+b.dataset.dr; fdOff.dash=0; save(); openFoodDash(); });
  fdNavBind(B,"dash",()=>openFoodDash());
  $("#fdashReload").onclick=e=>{ e.preventDefault(); openFoodDash(true); };
  B.querySelectorAll("tr[data-fg]").forEach(r=>r.onclick=()=>{ const g=+r.dataset.fg, x=all.find(z=>z.g===g); const nx=r.nextElementSibling;
    if(nx&&nx.classList.contains("fdet")){ nx.remove(); return; }
    const ms=pastiDi(f,g), al=(f.alimenti||[]).filter(a=>+a.giorno===g);
    r.insertAdjacentHTML("afterend",`<tr class="fdet"><td colspan="7">${ms.map(m=>{ const fa=al.filter(a=>a.pasto===m.pasto); return `<div class="fmeal"><b>${esc(m.pasto)}</b> <span class="muted">${fmtIt(+m.kcal)} kcal${m.proteine_g?" · P "+fmtIt(+m.proteine_g,1):""}${m.carboidrati_g?" · C "+fmtIt(+m.carboidrati_g,1):""}${m.grassi_g?" · G "+fmtIt(+m.grassi_g,1):""}</span>${fa.length?`<div class="fal">${fa.map(a=>`<div>${a.fonte==="stimato"?"<i>~</i> ":""}${esc(a.alimento)} <span class="muted">${esc(a.quantita||"")} · ${fmtIt(+a.kcal)} kcal${a.affidabilita?" · "+esc(a.affidabilita):""}</span></div>`).join("")}</div>`:`<br>${esc(m.descrizione)}`}</div>`; }).join("")||"<p class='muted'>Nessun pasto.</p>"}${x.nota?`<div class="xs fnote">📝 ${esc(x.nota)}</div>`:""}</td></tr>`); });
}

/* ---------------- 🧮 alimenti scritti a mano: "40 ml baam whey", "2 cracker cioccolato", "150 g riso" ----------------
   Schede in ordine di precedenza: nuove (etichetta, codice a barre, foto) → storico (schede.csv) → base degli alimenti comuni.
   Le polveri misurate col misurino in ml diventano grammi con la densità della scheda. Tutto sul telefono, senza AI. */
const fnorm=s=>String(s||"").normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/['’`]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const FSTOP=new Set("di del della dello dei degli delle al alla allo ai alle con e ed il la lo le i gli in the of a da un una uno g gr ml pz per".split(" "));
const ftoks=s=>fnorm(s).split(" ").filter(t=>t&&!FSTOP.has(t)&&!/^\d+$/.test(t));
function fcCards(){
  const N=v=>v===""||v==null||isNaN(+String(v).replace(",","."))?null:+String(v).replace(",",".");
  const mk=(o)=>({...o,names:[o.nome,...(o.alias||[])].map(ftoks).filter(t=>t.length)});
  const out=[], seen=new Set();
  const bd={}; (typeof FOODS_BASE!=="undefined"?FOODS_BASE:[]).forEach(f=>{ if(f[8]) [f[0],...f[1].split(";")].forEach(n=>bd[fnorm(n)]=f[8]); });
  (st.foodCards||[]).forEach(c=>{ seen.add(fnorm(c.nome)); out.push(mk({...c,src:c.src||"etichetta"})); });
  ((food&&food.schede)||[]).forEach(r=>{ if(seen.has(fnorm(r.nome))) return; seen.add(fnorm(r.nome));
    out.push(mk({nome:r.nome,alias:String(r.alias||"").split(";").map(x=>x.trim()).filter(Boolean),per:r.per||"100 g",k:N(r.kcal),p:N(r.proteine_g),c:N(r.carboidrati_g),g:N(r.grassi_g),dens:N(r.densita_g_ml)||bd[fnorm(r.nome)]||null,pz_g:N(r.pezzo_g),por_g:N(r.porzione_g),por_ml:N(r.porzione_ml),por_pz:N(r.porzione_pz),por_txt:r.porzione||"",usi:+r.usi||0,ultimo:r.ultimo||"",ean:r.codice||"",src:/storico/.test(r.fonte||"")?"storico":"etichetta",stim:/stimat/.test(r.fonte||"")})); });
  (typeof FOODS_BASE!=="undefined"?FOODS_BASE:[]).forEach(([nome,al,k,p,c,g,por,pz,dens])=>{ if(seen.has(fnorm(nome))) return;
    out.push(mk({nome,alias:al.split(";"),per:"100 g",k,p,c,g,por_g:por||null,pz_g:pz||null,dens:dens||null,src:"base"})); });
  return out;
}
const fcR=(v,d=1)=>v==null?null:Math.round(v*10**d)/10**d;
/* nuova scheda: modulo (precompilato da codice a barre o foto) */
function fcForm(D,v){
  const F=$("#fcForm"); if(!F) return;
  F.innerHTML=`<div class="card fcform"><h3>${v.ean?"Prodotto dal codice a barre":v.fromPhoto?"Etichetta letta dalla foto":"Nuovo prodotto"}</h3>${v.msg?`<p class="muted xs">${esc(v.msg)}</p>`:""}
    <label class="fdnl"><span class="muted xs">Nome</span><input class="inp" id="ffN" value="${esc(v.nome||"")}"></label>
    <label class="fdnl"><span class="muted xs">Come lo scrivi di solito (alias, separati da ;)</span><input class="inp" id="ffA" value="${esc(v.alias||"")}"></label>
    <div class="fcbar"><span class="muted xs">Valori per</span><select class="inp" id="ffPer"><option ${v.per!=="100 ml"?"selected":""}>100 g</option><option ${v.per==="100 ml"?"selected":""}>100 ml</option></select></div>
    <div class="fdv"><label><span>kcal</span><input class="inp" inputmode="decimal" id="ffK" value="${v.k??""}"></label><label><span>Proteine</span><input class="inp" inputmode="decimal" id="ffP" value="${v.p??""}"></label><label><span>Carbo</span><input class="inp" inputmode="decimal" id="ffC" value="${v.c??""}"></label><label><span>Grassi</span><input class="inp" inputmode="decimal" id="ffG" value="${v.g??""}"></label></div>
    <div class="fdv fd3"><label><span>Porzione solita (g)</span><input class="inp" inputmode="decimal" id="ffPor" value="${v.por_g??""}"></label><label><span>Polvere: ml del misurino</span><input class="inp" inputmode="decimal" id="ffMl" value="${v.dml??""}" placeholder="es. 30"></label><label><span>= grammi</span><input class="inp" inputmode="decimal" id="ffMg" value="${v.dg??""}" placeholder="es. 12,5"></label></div>
    <p class="muted xs">Per le polveri: misura col misurino e pesa una volta (es. 30 ml = 12,5 g) così i ml diventano grammi. Per un pezzo (barretta, uovo) metti il peso nella porzione.</p>
    <div class="row"><button type="button" class="btn acc" id="ffSave">Salva scheda</button><button type="button" class="btn" id="ffX">Annulla</button></div><p class="muted" id="ffMsg"></p></div>`;
  F.scrollIntoView({behavior:"smooth",block:"start"});
  $("#ffX").onclick=()=>{ F.innerHTML=""; };
  $("#ffSave").onclick=()=>{ const n=x=>fdNum($(x).value), nome=$("#ffN").value.trim(); if(!nome||n("#ffK")==null){ $("#ffMsg").textContent="Servono almeno nome e kcal."; return; }
    const ml=n("#ffMl"), g=n("#ffMg"), dens=ml&&g?Math.round(g/ml*1000)/1000:(v.dens||null), por=n("#ffPor");
    const card={nome,alias:$("#ffA").value.split(";").map(x=>x.trim()).filter(Boolean),per:$("#ffPer").value,k:n("#ffK"),p:n("#ffP"),c:n("#ffC"),g:n("#ffG"),dens,por_g:por,por_ml:ml&&!por?ml:null,pz_g:null,ean:v.ean||"",src:"etichetta",fonte:v.ean?"codice a barre (Open Food Facts)":v.fromPhoto?"foto etichetta":"etichetta",usi:0,ultimo:ymdLocal(Date.now())};
    st.foodCards=[...(st.foodCards||[]).filter(c=>fnorm(c.nome)!==fnorm(nome)),card]; (st.cardQ ||= []).push(card); save(); flushCards();
    if(D.fcFor){ (D.fcPick ||= {})[D.fcFor]=nome; D.fcFor=null; }
    F.innerHTML=`<p class="okmsg">✓ Scheda "${esc(nome)}" salvata: la riconosco anche le prossime volte.${D.notes?` Ora scrivi la nota con la quantità (es. "150 g ${esc(nome)}").`:""}</p>`; };
}
/* codice a barre: fotocamera (BarcodeDetector) oppure codice scritto; valori da Open Food Facts */
async function fcScan(D,line){
  const ov=document.createElement("div"); ov.className="scanov";
  const BD=window.BarcodeDetector;
  ov.innerHTML=`<div class="scanbox">${BD?`<video playsinline muted></video><div class="scanline"></div>`:""}<p>${BD?"Inquadra il codice a barre":"Questo browser non legge i codici dalla fotocamera: scrivi il numero sotto il codice a barre."}</p>
    <div class="row"><input class="inp" id="scCode" inputmode="numeric" placeholder="Numero del codice (8–13 cifre)"><button type="button" class="btn acc" id="scGo">Cerca</button></div><button type="button" class="btn" id="scX">Chiudi</button><p class="muted" id="scMsg"></p></div>`;
  document.body.appendChild(ov);
  let stream=null, stop=false;
  const close=()=>{ stop=true; if(stream) stream.getTracks().forEach(t=>t.stop()); ov.remove(); };
  ov.querySelector("#scX").onclick=close;
  const look=async code=>{ stop=true; const msg=ov.querySelector("#scMsg"); msg.textContent=`Cerco ${code}…`;
    const known=fcCards().find(c=>c.ean&&String(c.ean)===String(code)); if(known){ close(); const F=$("#fcForm"); if(F) F.innerHTML=`<p class="okmsg">✓ "${esc(known.nome)}" ha già la scheda (${esc(known.per||"100 g")}: ${fcR(known.k)} kcal). Scrivi la nota con la quantità.</p>`; return; }
    try{ const r=await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_it,product_name_en,brands,nutriments,serving_quantity,serving_size,quantity`); const j=await r.json();
      const p=j&&j.status===1&&j.product; const nu=p&&p.nutriments||{};
      if(!p||nu["energy-kcal_100g"]==null&&nu["energy-kcal_100ml"]==null){ close(); D.fcFor=line?line.raw:null; fcForm(D,{nome:line?line.rest:"",alias:line?line.rest:"",ean:code,msg:`Il codice ${code} non è su Open Food Facts (o non ha i valori): inseriscili dall'etichetta oppure usa 📸 Foto etichetta.`}); return; }
      const ml=nu["energy-kcal_100g"]==null; const v=k=>nu[`${k}_${ml?"100ml":"100g"}`];
      close(); D.fcFor=line?line.raw:null;
      fcForm(D,{nome:[p.brands&&p.brands.split(",")[0],p.product_name_it||p.product_name||p.product_name_en].filter(Boolean).join(" "),alias:line?line.rest:"",per:ml?"100 ml":"100 g",k:fcR(v("energy-kcal")),p:fcR(v("proteins")),c:fcR(v("carbohydrates")),g:fcR(v("fat")),por_g:p.serving_quantity?fcR(+p.serving_quantity):"",ean:code,msg:`Da Open Food Facts${p.serving_size?` · porzione indicata: ${p.serving_size}`:""}. Controlla i valori con l'etichetta e salva.`});
    }catch(e){ msg.textContent="Serve la rete per cercare il codice. Puoi inserire i valori a mano con ✍ Nuovo prodotto."; stop=false; } };
  ov.querySelector("#scGo").onclick=()=>{ const c=ov.querySelector("#scCode").value.replace(/\D/g,""); if(c.length>=8) look(c); };
  if(!BD) return;
  try{ stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}}); const vid=ov.querySelector("video"); vid.srcObject=stream; await vid.play();
    const det=new BD({formats:["ean_13","ean_8","upc_a","upc_e","code_128"]});
    const tick=async()=>{ if(stop) return; try{ const r=await det.detect(vid); if(r&&r[0]&&r[0].rawValue){ look(r[0].rawValue); return; } }catch(e){} setTimeout(tick,250); }; tick();
  }catch(e){ ov.querySelector("#scMsg").textContent="Fotocamera non disponibile: scrivi il numero del codice."; }
}
/* foto dell'etichetta letta dall'AI (Gemini Flash-Lite, poi gli altri modelli): una volta per prodotto */
async function fcPhoto(D,file){
  const line=null;
  if(!aiReady()){ fcForm(D,{nome:line?line.rest:"",alias:line?line.rest:"",msg:"Per leggere la foto serve una chiave gratuita in ⚙ (Gemini, Groq o OpenRouter). Intanto puoi copiare i valori dall'etichetta qui."}); return; }
  const F=$("#fcForm"); if(F) F.innerHTML=`<p class="muted">Leggo l'etichetta…</p>`;
  const img=await new Promise(res=>{ const im=new Image(); im.onload=()=>{ const k=Math.min(1,1280/Math.max(im.width,im.height)), c=document.createElement("canvas"); c.width=im.width*k; c.height=im.height*k; c.getContext("2d").drawImage(im,0,0,c.width,c.height); res({mime:"image/jpeg",data:c.toDataURL("image/jpeg",0.85).split(",")[1]}); URL.revokeObjectURL(im.src); }; im.src=URL.createObjectURL(file); });
  const sys='Leggi la tabella nutrizionale nella foto di un\'etichetta. Rispondi SOLO con JSON: {"nome":"marca e prodotto se visibili","per":"100 g" o "100 ml","kcal":n,"p":n,"c":n,"g":n,"porzione_g":n o null,"porzione_testo":"come scritta" o null}. Usa la colonna per 100 g/100 ml; se c\'è solo quella per porzione, ricava i valori per 100 g dalla porzione. Non inventare: null se non leggibile.';
  let res=null; const errs=[];
  if(st.settings.apiKey){ res=await callGemini(sys,"Estrai i valori.",null,img,{models:["gemini-4-hydrogen","gemini-3.8-flash","gemini-flash-lite-latest"]}); if(!res.out){ errs.push(res.err); res=null; } }
  if(!res&&st.settings.orKey){ res=await callOpenRouter(sys,"Estrai i valori.",null,img,{models:["nvidia/nemotron-3.5-super-vl:free","google/gemma-4-31b-it:free","openrouter/free"],temperature:0}); if(!res.out){ errs.push(res.err); res=null; } }
  if(!res&&st.settings.groqKey){ res=await callGroq(sys,"Estrai i valori.",null,img,{json:true}); if(!res.out){ errs.push(res.err); res=null; } }
  let j=null; try{ j=res&&JSON.parse(res.out.replace(/^[\s\S]*?(\{)/,"$1").replace(/\}[^}]*$/,"}")); }catch(e){}
  fcForm(D,j?{nome:j.nome||(line?line.rest:""),alias:line?line.rest:"",per:j.per==="100 ml"?"100 ml":"100 g",k:j.kcal,p:j.p,c:j.c,g:j.g,por_g:j.porzione_g||"",fromPhoto:true,msg:`Letta dalla foto${j.porzione_testo?` · porzione: ${j.porzione_testo}`:""}. Controlla i numeri prima di salvare.`}
    :{nome:line?line.rest:"",alias:line?line.rest:"",msg:`Non sono riuscito a leggere la foto (${errs.join("; ")||"risposta non valida"}). Copia i valori dall'etichetta qui.`});
}
/* salvataggio delle schede nuove in alimentazione/schede.csv */
let cardFlushing=null;
async function flushCards(){
  if(cardFlushing) return cardFlushing;
  cardFlushing=(async()=>{ if(!(st.cardQ||[]).length||!st.settings.ghToken||!st.settings.ghRepo) return false;
    try{ const path="alimentazione/schede.csv"; const r=await gh(path); let rows=[],sha=null,head=[],eol="\r\n";
      if(r.ok){ const j=await r.json(), txt=unb64(j.content); rows=parseCSV(txt); sha=j.sha; head=(txt.split(/\r?\n/)[0]||"").split(",").map(x=>x.trim()).filter(Boolean); eol=txt.includes("\r\n")?"\r\n":"\n"; } else if(r.status!==404) throw r.status;
      st.cardQ.forEach(c=>{ rows=rows.filter(x=>fnorm(x.nome)!==fnorm(c.nome));
        rows.unshift({nome:c.nome,alias:(c.alias||[]).join("; "),per:c.per,kcal:c.k,proteine_g:c.p??"",carboidrati_g:c.c??"",grassi_g:c.g??"",densita_g_ml:c.dens??"",pezzo_g:c.pz_g??"",porzione:c.por_g?`${c.por_g} g`:c.por_ml?`${c.por_ml} ml`:"",porzione_g:c.por_g??"",porzione_ml:c.por_ml??"",porzione_pz:"",usi:c.usi||0,fonte:c.fonte||"etichetta",ultimo:c.ultimo||"",codice:c.ean||""}); });
      const base=["nome","alias","per","kcal","proteine_g","carboidrati_g","grassi_g","densita_g_ml","pezzo_g","porzione","porzione_g","porzione_ml","porzione_pz","usi","fonte","ultimo","codice"];
      const H=[...head,...base.filter(k=>!head.includes(k))];
      const p=await gh(path,{method:"PUT",body:JSON.stringify({message:"Schede alimenti: "+st.cardQ.map(c=>c.nome).join(", "),content:b64(toCSV(H,rows,eol)),...(sha?{sha}:{})})}); if(!p.ok) throw p.status;
      st.cardQ=[]; save(); if(food) food.schede=rows; return true;
    }catch(e){ return false; } })();
  try{ return await cardFlushing; } finally{ cardFlushing=null; }
}
window.addEventListener("online",()=>{ if((st.cardQ||[]).length) flushCards(); });
if((st.cardQ||[]).length) setTimeout(flushCards,5000);

/* riparazione una tantum della seduta LEGS del 29/12/2026: lo stacco rumeno era col bilanciere e la prima serie (20 kg × 19) non era stata registrata */
(function fixRdl2912(){ try{ if(st.ui.fixRdl2912) return; const SID="my8cxysuj822", hit=x=>x.kg===27.5&&x.reps===20&&!x.drop, miss=l=>!l.some(x=>x.kg===20&&x.reps===19), first=t=>({kg:20,reps:19,rir:1,...(t?{t:t-180000}:{})});
  if(st.cur&&st.cur.id===SID){ const k=curList().findIndex((x,i)=>["db_rdl","bb_rdl"].includes(x[0])&&setsOf(i).some(hit)); if(k<0) return;
    if(curList()[k][0]==="db_rdl"){ const ad=k-SESSIONS[st.cur.session].length; if(ad>=0) st.cur.added.filter(x=>EX[x[0]])[ad][0]="bb_rdl"; else (st.cur.subs ||= {})[k]="bb_rdl"; }
    const L=setsOf(k), a=L.findIndex(hit); if(miss(L)) L.splice(a,0,first(L[a].t)); renumExtra(k); st.ui.fixRdl2912=true; save();
    const go=()=>{ drawExbar(); drawTop(); drawChips(); bot(`🔧 Corretto: lo stacco rumeno di oggi è <b>con bilanciere</b> (kg per lato).<br>${setsOf(k).map((x,i)=>`${i+1}) ${esc(setTxt(x))}${x.extra?" · extra":""}`).join("<br>")}`); try{ syncNow(true); }catch(e){} }; setTimeout(go,1200); return; }
  const h=st.history.find(x=>x.id===SID); if(!h) return; const e=h.ex.find(x=>["db_rdl","bb_rdl"].includes(x.ex)&&x.sets.some(hit)); if(!e) return;
  e.ex="bb_rdl"; const a=e.sets.findIndex(hit); if(miss(e.sets)) e.sets.splice(a,0,first(0)); e.sets.forEach((x,i)=>{ if(i<2) delete x.extra; else x.extra=true; }); st.ui.fixRdl2912=true; save(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3000);
 }catch(e){} })();
/* serie salvate sulle vecchie varianti "con bilanciere": tornano sull'esercizio unico, convertite in equivalente per manubrio */
(function mergeBar(){ try{ let ch=false; const bar=(x,cw)=>{ if(x.kg==null||x.sec!=null||x.drop||isBar(x)) return; adjustSet(x,1,cw); ch=true; };
  if(st.cur){ curList().forEach((it,k)=>{ const d=BAR_OF[it[0]]; if(!d||inProg(it[0])) return; const n=SESSIONS[st.cur.session].length;
      if(k>=n&&!((st.cur.subs||{})[k])) st.cur.added.filter(x=>EX[x[0]])[k-n][0]=d; else { st.cur.subs ||= {}; if(origId(k)===d) delete st.cur.subs[k]; else st.cur.subs[k]=d; }
      setsOf(k).forEach(x=>bar(x,barCw())); (st.cur.cw ||= {})[k]=barCw(); ch=true;
      if(st.cur.id==="my8cxysuj822"){ const L=setsOf(k); if(L.length>1&&L[0].pv===27.5&&L[1].pv===20&&L[1].reps===19) L.unshift(L.splice(1,1)[0]); } }); }
  st.history.forEach(h=>{ h.ex.forEach(e=>{ const d=BAR_OF[e.ex]; if(!d||inProg(e.ex)) return; e.ex=d; if(e.al_posto_di===d) delete e.al_posto_di; e.sets.forEach(x=>bar(x,barCw())); ch=true; });
    h.ex.filter(e=>e.ex==="db_rdl").forEach(e=>e.sets.forEach(x=>{ if(/bilanc/i.test(x.m||"")) bar(x,-10); }));   // settembre: barra annotata da 20 kg
    h.ex=h.ex.filter((e,i)=>{ const j=h.ex.findIndex(y=>y.ex===e.ex); if(j===i||!BAR_OK.has(e.ex)) return true; h.ex[j].sets.push(...e.sets); ch=true; return false; }); });
  Object.keys(BAR_OF).forEach(b=>{ if(!inProg(b)) delete st.sugg[b]; });
  if(ch){ save(); if(st.cur) setTimeout(()=>{ drawExbar(); drawTop(); drawChips(); },300); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },4000); }
 }catch(e){ console.warn("mergeBar",e); } })();
/* 29/12/2026: terza serie a tutti gli esercizi per bicipiti, spalle e tricipiti della split in prova */
(function braccia3(){ if(st.ui.braccia3) return; st.ui.braccia3=true; if(st.program&&st.program.quando){ let n=0; Object.values(st.program.sessions).flat().forEach(x=>{ if(["lat_raise","rope_pd","hammer","cable_lat","rev_pec","oh_ext","db_curl"].includes(x[0])&&x[1]===2){ x[1]=3; n++; } }); if(n){ applyProgram(st.program); render(); } } save(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3000); })();
/* 29/12/2026: note di stacco rumeno e leg extension della split in prova */
(function note216(){ if(st.ui.note216) return; st.ui.note216=true; if(st.program&&st.program.quando){ (st.program.sessions.LEGS||[]).forEach(x=>{ if(x[0]==="db_rdl"&&x[5]==="RIR 2, straps") x[5]="RIR 2, straps. Resta tra 8 e 12, non vicino a 20"; if(x[0]==="leg_ext"&&x[5]==="Discesa lenta") x[5]="Discesa lenta. Punta a 10–15, fino a 20 va bene"; }); applyProgram(st.program); } save(); })();
/* 31/12/2026: drop set registrati col numero sul pacco (o per lato) mentre le altre serie dello stesso giorno hanno carrucola, bilanciere o palestra: applico la stessa conversione */
(function dropReali(){ try{ if(st.ui.dropReali) return; st.ui.dropReali=true; const fix=sets=>{ const a=sets.find(x=>!x.drop&&x.pv!=null&&(x.rp>1||x.cw||x.gf)); if(a) sets.forEach(x=>{ if(x.drop&&x.drop.length&&x.drop[0].pv==null) adjustSet(x,a.rp||1,a.cw||0,a.gf||1); }); };
  st.history.forEach(h=>h.ex.forEach(e=>fix(e.sets))); if(st.cur) curList().forEach((_,k)=>fix(setsOf(k))); save(); render(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3000); }catch(e){ console.warn("dropReali",e); } })();

/* 31/12/2026: le due serie da 20 del pushdown (la 1 e la 3) erano con la barra dritta, come diceva la foto in chat */
(function barra3112(){ try{ if(st.ui.barra3112) return; const SID="myb20l4oouxt"; let S=null;
  if(st.cur&&st.cur.id===SID){ const k=curList().findIndex(x=>x[0]==="rope_pd"); if(k>=0) S=setsOf(k); }
  else { const h=st.history.find(x=>x.id===SID), e=h&&h.ex.find(x=>x.ex==="rope_pd"); if(e) S=e.sets; }
  const T=S&&S.filter(x=>x.reps===20&&x.kg===17.5); if(!T||!T.length) return; T.forEach(x=>{ x.att="barra dritta"; delete x.pr; }); st.ui.barra3112=true; save(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3000);
 }catch(e){} })();
/* 31/12/2026: nella PULL il rematore è la Seated row con presa a barra, non la Cybex row (anche nella seduta di oggi, serie comprese) */
(function rowBarra(){ try{ if(st.ui.rowBarra) return; st.ui.rowBarra=true; const DA="cs_row", A="cx_seated_row", SID="mybk9i0qv06q";
  const fix=L=>L.forEach(x=>{ delete x.m; delete x.pr; if(x.kg!=null&&x.sec==null) adjustSet(x,x.rp||1,x.cw||0,gymF(A)); });
  const c=st.cur&&st.cur.session==="PULL"?st.cur:null, L0=c?curList():[], era=L0.findIndex(x=>x[0]===DA);   // prima di cambiare la scheda
  const P=st.program&&st.program.quando&&st.program.sessions.PULL, i=P?P.findIndex(x=>x[0]===DA):-1;
  if(i>=0&&!P.some(x=>x[0]===A)){ P[i]=[A,...P[i].slice(1,5),"Presa a barra"]; applyProgram(st.program);
    if(c){ if((c.subs||{})[i]===A) delete c.subs[i];
      if(era===i){ fix(setsOf(i)); if(c.exIdx===i&&!setsOf(i).length){ c.pending=null; setTimeout(()=>{ try{ introExercise(); }catch(e){} },900); } } } }
  const h=st.history.find(x=>x.id===SID), e=h&&h.ex.find(x=>x.ex===DA); if(e&&!h.ex.some(x=>x.ex===A)){ e.ex=A; if(e.al_posto_di===A) delete e.al_posto_di; fix(e.sets); }
  save(); render(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3000);
 }catch(e){ console.warn("rowBarra",e); } })();
/* 31/12/2026: le Seated row di oggi erano con la sbarra (detto da lui): lo scrivo sulle serie */
(function sbarra3112(){ try{ if(st.ui.sbarra3112) return; const SID="mybk9i0qv06q", ID="cx_seated_row"; let S=null;
  if(st.cur&&st.cur.id===SID){ const k=curList().findIndex(x=>x[0]===ID); if(k>=0) S=setsOf(k); } else { const h=st.history.find(x=>x.id===SID), e=h&&h.ex.find(x=>x.ex===ID); if(e) S=e.sets; }
  if(!S||!S.length) return; S.forEach(x=>{ if(!x.att&&x.sec==null) attSet(x,ID,""); }); st.ui.sbarra3112=true; save(); if(st.cur) drawChips(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3000);
 }catch(e){} })();
/* 31/12/2026: dubbi vecchi risolti con i dati, non con la sua memoria.
   10/12 reverse pec deck "59": è il numero sul pacco 2:1, come i 73 dell'1/12 (73×10 e 59×16 danno lo stesso 1RM; presi come kg reali sarebbe +85% in 9 giorni).
   8/12 leg curl "49,5 × 15" a cedimento subito dopo 32 × 11 a cedimento: non può essere la stessa macchina.
   Seated row fino al 24/12: presa mai segnata; dal 24 al 27/12 −13% in 3 giorni e poi stabile: non le confronto con quelle alla sbarra. */
(function dedotti3112(){ try{ if(st.ui.dedotti3112) return; st.ui.dedotti3112=true; const g=t=>ymdLocal(t), N="dedotto dai dati il 31/12"; let n=0;
  st.history.forEach(h=>h.ex.forEach(e=>{ const d=g(h.start);
    if(e.ex==="rev_pec"&&d==="2026-12-10") e.sets.forEach(x=>{ if(x.kg===59&&!x.rp){ adjustSet(x,2,0,1); delete x.pr; x.note=[x.note,"carrucola 2:1 "+N].filter(Boolean).join(" · "); n++; } });
    if(e.ex==="leg_curl"&&d==="2026-12-08") e.sets.forEach(x=>{ if(x.kg===49.5&&!x.att){ x.att="altra macchina"; delete x.pr; x.note=[x.note,N].filter(Boolean).join(" · "); n++; } });
    if(e.ex==="cx_seated_row"&&d<"2026-12-27") e.sets.forEach(x=>{ if(!x.att){ x.att="presa non segnata"; n++; } }); }));
  if(n){ ["rev_pec","leg_curl","cx_seated_row"].forEach(id=>{ try{ recomputeSugg(id); }catch(e){} }); st.ui.recordVeri=false; save(); setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3500); }
 }catch(e){ console.warn("dedotti",e); } })();
/* 31/12/2026: ricontrollo tutti i record già segnati con la definizione unica di "Migliore" (drop set compresi, almeno 5 rep) e tolgo quelli falsi */
const recTxt=(v,e)=>{ const n=z=>kgTxt(Math.round(z*10)/10); return v>e+0.05?`alla pari con la tua migliore (${n(v)} contro ${n(e)} kg stimati, differenza entro il 3%: la stima non è così precisa).`:`massimale stimato ${n(v)} kg, avevi già ${n(e)} kg.`; };
/* 02/01/2027: un solo Calf raise, con la posizione (in piedi / seduto). La voce "Calf seduto" sparisce e le sue serie tornano nel Calf.
   Da seduto il 29/12 e il 2/1 i kg erano per lato (25 = 50; il 29/12 è dedotto: 25×15 RIR 0 è identica al 2/1); a ottobre era un carico unico centrale, già totale */
function unisciCalf(h){ let n=0; const S=h.ex.find(e=>e.ex==="seat_calf"), c0=h.ex.find(e=>e.ex==="calf");
  if(S){ S.sets.forEach(x=>{ if(x.sec!=null) return; if(/^(?:fulcro più vicino alla seduta · )?25 kg per lato$/.test(x.note||"")) delete x.note; attSet(x,"calf","seduto",h.start<Date.UTC(2026,11,1)); }); if(c0){ c0.sets.push(...S.sets); h.ex.splice(h.ex.indexOf(S),1); } else { S.ex="calf"; if(S.al_posto_di==="calf") delete S.al_posto_di; } n++; }
  const c=h.ex.find(e=>e.ex==="calf"); if(c&&c.al_posto_di==="seat_calf") delete c.al_posto_di; if(c) c.sets.forEach(x=>{ if(x.gf===2&&x.pv!=null&&!x.att){ attSet(x,"calf","seduto"); delete x.pr; n++; }   // 2/1: messo da lui come 25 = 50 con "palestra solita"
    else if(/^Seated/i.test(x.m||"")&&!x.att){ attSet(x,"calf","seduto",true); if(/gamba|unilaterale/i.test((x.rr||"")+(x.note||""))) x.att="seduto, una gamba"; delete x.pr; n++; } });
  return n; }
(function unCalf(){ try{ if(st.ui.unCalf) return; st.ui.unCalf=true; const C=st.cur; let n=0;
  if(st.gymRatio&&st.gymRatio.calf===2) delete st.gymRatio.calf;   // il doppio vale solo da seduto: con "palestra solita" raddoppiava anche il calf in piedi
  const P=st.program&&st.program.sessions; if(P) Object.values(P).forEach(L=>L.forEach(x=>{ if(x[0]==="seat_calf"){ x[0]="calf"; if(x[1]===2) x[1]=3; n++; } })); if(P) applyProgram(st.program);
  /* serie rimesse per errore dalla v236 quando lui le aveva già riscritte */
  const doppie=S=>{ const V=S.filter(x=>x.t===1798868820000||x.t===1798869060000); if(V.length&&S.length-V.length>=2) V.forEach(x=>S.splice(S.indexOf(x),1)); };
  st.history.forEach(h=>{ if(h.id==="mydyfd8ji6lz") h.ex.forEach(e=>{ if(e.ex==="seat_calf") doppie(e.sets); }); n+=unisciCalf(h); });
  if(C){ Object.keys(C.subs||{}).forEach(k=>{ if(C.subs[k]==="seat_calf") C.subs[k]="calf"; if(C.subs[k]==="calf"&&origId(+k)==="calf") delete C.subs[k]; }); (C.added||[]).forEach(x=>{ if(x[0]==="seat_calf") x[0]="calf"; });
    curList().forEach((y,k)=>{ if(y[0]!=="calf") return; const S=setsOf(k); doppie(S); (C.att ||= {})[k]="seduto"; (C.unico ||= {})[k]=false; S.forEach(x=>{ if(/fulcro più vicino/.test(x.note||"")) delete x.note; attSet(x,"calf","seduto"); delete x.pr; n++; }); renumExtra(k); if(C.prevSugg) delete C.prevSugg.seat_calf; }); }
  if(st.exNotes&&st.exNotes.seat_calf){ st.exNotes.calf ||= st.exNotes.seat_calf; delete st.exNotes.seat_calf; } [st.sugg,st.gymRatio,st.myVid].forEach(o=>o&&delete o.seat_calf);
  try{ recomputeSugg("calf"); }catch(e){} save(); if(C) render(); if(n) setTimeout(()=>{ try{ syncNow(true); }catch(e){} },4000); }catch(e){ console.warn("unCalf",e); } })();
/* v236: riscrive il messaggio della v234-235 che diceva "51,9 kg, avevi già 50,7 kg" */
(function msgRecord(){ try{ if(st.ui.msg236) return; st.ui.msg236=true; const N=s=>+s.replace(",","."); let n=0; [st.cur,...st.history.slice(-3)].forEach(h=>h&&(h.chat||[]).forEach(x=>{ if(!/non era un record/.test(x.text||"")) return; x.text=x.text.replace(/massimale stimato ([\d,]+) kg, avevi già ([\d,]+) kg\./g,(t,a,b)=>N(a)>N(b)+0.05?(n++,recTxt(N(a),N(b))):t); })); if(n){ save(); if(st.cur) render(); } }catch(e){ console.warn("msg236",e); } })();
(function recordVeri(){ try{ if(st.ui.recordVeri===234) return; st.ui.recordVeri=234; const H=st.history, C=st.cur, via=[]; let tolti=0;
  const giusti=(id,x,altre)=>{ const b=prBest(id,x), R={e:0,kg:b.kg,repsAt:b.repsAt,all:b.all}; let B=b.B; altre.forEach(y=>{ if(attS(y)!==attS(x)||y.sec!=null||y.kg==null||!y.reps) return; recAdd(R,y); if(countsInStats(y)) B=aggiungi(y,B); });
    return {e:B?B.v:0,ok:{e1rm:!!B&&batte(x,B),kg:x.kg>R.kg+0.05,reps:!R.all.some(([w,n])=>w>=x.kg-0.05&&n>=x.reps)}}; };
  const giro=(id,sets,oggi)=>sets.forEach((x,j)=>{ if(!x.pr||!x.pr.length||x.drop) return; const g=giusti(id,x,sets.slice(0,j)), p=x.pr.filter(z=>g.ok[z]!==false); if(p.length===x.pr.length) return;
    tolti+=x.pr.length-p.length; if(oggi&&x.pr.includes("e1rm")&&!p.includes("e1rm")) via.push(`${esc(EX[id].n)} ${setW(x)} × ${x.reps}: ${recTxt(e1(x)||0,g.e)}`); if(p.length) x.pr=p; else delete x.pr; });
  const O=H.slice().sort((a,b)=>a.start-b.start); st.cur=null;
  try{ O.forEach((h,i)=>{ st.history=O.slice(0,i); h.ex.forEach(e=>EX[e.ex]&&giro(e.ex,e.sets)); }); } finally { st.history=H; st.cur=C; }
  if(C){ const L=curList().map((y,k)=>[y[0],setsOf(k)]); st.cur=null; try{ L.forEach(([id,s])=>EX[id]&&giro(id,s,true)); } finally { st.cur=C; } }
  st.ui.recTolti=(st.ui.recTolti||0)+tolti; save(); if(via.length) setTimeout(()=>{ try{ bot(`🔧 Corretto, non era un record:<br>${via.join("<br>")}`); drawExbar(); }catch(e){} },1000); if(tolti) setTimeout(()=>{ try{ syncNow(true); }catch(e){} },3500);
 }catch(e){ console.warn("recordVeri",e); } })();
controlloAvvio();
