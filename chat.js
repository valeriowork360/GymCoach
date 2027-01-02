"use strict";
/* ================= CHAT DELL'ALLENAMENTO =================
   1. leggi(): lettore rigoroso. Registra subito, senza AI, solo se OGNI parola e OGNI numero del messaggio hanno un senso. Mai a indovinare.
   2. interpreta(): tutto il resto va all'LLM, che risponde con un elenco di azioni (JSON). L'app le controlla e le esegue lei,
      poi mostra il risultato vero con «↶ Annulla». L'LLM non può dire di aver fatto qualcosa che non è stato fatto.
   3. Senza AI (offline o limiti): valgono le regole locali per le correzioni; altrimenti il messaggio resta e si può riprovare.
   4. Ogni messaggio interpretato finisce in chat/_interpretazioni.md su GitHub: gli errori si vedono lì, senza che l'utente li segnali. */

/* ---------- 1. lettore rigoroso ---------- */
const RD={
  kg:/^(?:kg|kgs|kili|kilo|chili|chilo|k|lg|kh|jg|gk|hg|kq|kf|kv|ig|og)$/, lb:/^(?:lbs?|libbr[ae]|pounds?|ln|lv|ib|lbd|lba)$/,
  rep:/^(?:r[eiwo]p{1,2}s?|rwps?|rps|rep\.?|eip|tep|ripet\w*|repet\w*|reps?|volte|colpi|rpi|rrip)$/, rir:/^(?:rir|tir|rit|rie|eir|rri|irr|ror|rur|riir|rirr|buffer)$/,
  x:/^(?:x|×|\*|per)$/, drop:/^(?:drop|dropset|dropsets|stripping|scalando|scalare)$/, fail:/^(?:cedimento|fallimento|failure)$/,
  skip:/^(?:ho|fatto|fatte|fatti|con|da|di|a|e|ed|poi|ok|the|with|at|and|for|then|did)$/ };
function leggiRiga(line){
  let t=norm(line).replace(/[()\[\]]/g," ").replace(/\bdrop[\s-]*sets?\b/g," drop ").replace(/\b(?:serie continua|senza pausa|senza recupero)\b/g," continua ").replace(/\bvirgola\b/g,".").replace(/(\d)\s+\.\s+(\d)/g,"$1.$2")
    .replace(/\bo\s*(?=(?:rir|tir)\b)/g,"0 ").replace(/\b(rir|tir)\s*o\b/g,"$1 0").replace(/@/g," rir ").replace(/\b(?:in canna|di riserva)\b/g," rir ");
  /* "un/uno/una" non sono un numero, se non dopo RIR */
  if(/\b(?:un|una)\b/i.test(line)) return null;
  const T=[]; const re=/(\d+(?:\.\d+)?)|([a-zà-ù]+)|([×*,;:.+\-–\/])|(\S)/g; let m;
  while((m=re.exec(t))){
    if(m[1]!=null){ T.push({k:"N",v:+m[1]}); continue; }
    if(m[4]) return null;
    if(m[3]){ T.push({k:/[×*]/.test(m[3])?"X":/[-–\/]/.test(m[3])?"-":","}); continue; }
    const w=m[2], k=RD.kg.test(w)?"K":RD.lb.test(w)?"L":RD.rep.test(w)?"R":RD.rir.test(w)?"I":RD.x.test(w)?"X":RD.drop.test(w)||w==="continua"?"D":RD.fail.test(w)?"F":RD.skip.test(w)?"":null;
    if(k==null){ const g=w.match(/^(kg|lbs?|rep|rip|rir|x)(x|kg|lbs?|rep|rip|rir)$/); if(!g) return null; [g[1],g[2]].forEach(z=>T.push({k:RD.kg.test(z)?"K":RD.lb.test(z)?"L":RD.rep.test(z)?"R":RD.rir.test(z)?"I":"X"})); continue; }
    if(k==="D") T.push({k:"D",cont:w==="continua"}); else if(k) T.push({k}); }
  const drop=T.some(x=>x.k==="D"), fail=T.some(x=>x.k==="F"); let A=T.filter(x=>x.k!=="D"&&x.k!=="F");
  /* intervallo di RIR "2-3", "1/2" */
  for(let i=0;i+2<A.length;i++) if(A[i].k==="N"&&A[i+1].k==="-"&&A[i+2].k==="N"){ if(A[i+2].v===A[i].v+1&&A[i+2].v<=6) A.splice(i,3,{k:"Q",v:A[i].v+0.5}); else return null; }
  A=A.filter(x=>x.k!=="-");
  let S=A.map(x=>x.k).join(""), i=0; const V=[];
  if(!/[NQ]/.test(S)) return fail&&!S?{sets:[{kg:null,unit:null,reps:null,rir:0}],drop}:null;
  const sets=[], at=r=>{ const z=S.slice(i).match(r); return z?z[0]:null; }, nums=s=>A.slice(i,i+s.length).filter(x=>x.k==="N"||x.k==="Q").map(x=>x.v), U=s=>/L/.test(s)?"lb":/K/.test(s)?"kg":null;
  while(i<S.length){ let z, o={kg:null,unit:null,reps:null,rir:null};
    if((z=at(/^,+/))){ i+=z.length; continue; }
    const put=(s,f)=>{ const n=nums(s); f(n); i+=s.length; };
    if((z=at(/^(?:[KL]N|N[KL])X?,?(?:RN|NR|N(?![KLX])),?/))) put(z,n=>{ o.kg=n[0]; o.reps=n[1]; o.unit=U(z); o.mk=true; });                 // 12kg x 10 · kg 12x rep 10
    else if((z=at(/^NXN[KL](?![N])/))&&!sets.length&&i+z.length>=S.replace(/[,IQN]*$/,"").length&&!/X/.test(S.slice(i+z.length))) put(z,n=>{ o.reps=n[0]; o.kg=n[1]; o.unit=U(z); o.mk=true; });   // 10 x 40 kg
    else if((z=at(/^NX(?:RN|NR|N),?/))) put(z,n=>{ o.kg=n[0]; o.reps=n[1]; o.mk=true; });                                                      // 40x10
    else if((z=at(/^(?:NR|RN)X?,?(?:N[KL]|[KL]N),?/))) put(z,n=>{ o.reps=n[0]; o.kg=n[1]; o.unit=U(z); o.mk=true; });                            // 12 rip 40 kg
    else if((z=at(/^NRN$/))&&!sets.length&&A[i+2].v<=5) put(z,n=>{ o.reps=n[0]; o.rir=n[1]; });                                                  // 10 rep 0
    else if((z=at(/^N(?:NR|RN(?!I)),?/))) put(z,n=>{ o.kg=n[0]; o.reps=n[1]; o.mk=true; });                                                         // 40 10 rip
    else if((z=at(/^N,?N[KL](?!N?[XR])/))&&!sets.length) put(z,n=>{ o.reps=n[0]; o.kg=n[1]; o.unit=U(z); });                                                // 10 40kg
    else if((z=at(/^(?:NI|IN|QI|IQ|Q)/))&&!sets.length){ put(z,n=>{ o.rir=n[0]; }); if(i<S.length) return null; o.solo="rir"; sets.push(o); break; }
    else if((z=at(/^(?:NR|RN),?/))) put(z,n=>{ o.reps=n[0]; });
    else if((z=at(/^(?:N[KL]|[KL]N),?/))) put(z,n=>{ o.kg=n[0]; o.unit=U(z); });
    else if((z=at(/^NN(?![KLXRI])/))&&!sets.length) put(z,n=>{ o.kg=n[0]; o.reps=n[1]; });                                                      // 18 8 2
    else if((z=at(/^N(?=,?(?:NI|IN|QI|IQ)$)/))&&!sets.length){ put(z,n=>{ o.bare=n[0]; }); if((z=at(/^,?(?:NI|IN|QI|IQ)$/))) put(z,n=>{ o.rir=n[0]; }); }   // 15 0rir
    else if((z=at(/^N$/))&&!sets.length) put(z,n=>{ o.bare=n[0]; });
    else if(sets.length&&(z=at(/^[KL]$/))){ if(sets.some(s=>s.unit)) return null; sets.forEach(s=>s.unit=U(z)); i++; continue; }                 // 165x3 154x4 lb
    else return null;
    if(o.bare==null){ if((z=at(/^,*(?:I[NQ]|[NQ]I),?/))) put(z,n=>{ o.rir=n[0]; }); else if((o.kg!=null||o.reps!=null)&&(z=at(/^,*[NQ](?![KLXRI]),?/))&&!(z.replace(/,/g,"")==="N"&&nums(z)[0]>6)) put(z,n=>{ o.rir=n[0]; }); }
    sets.push(o); }
  if(!sets.length) return null;
  { const u=(sets.find(s=>s.unit)||{}).unit; if(u) sets.forEach(s=>{ if(!s.unit&&s.kg!=null) s.unit=u; }); }
  if(sets.length>1&&sets.some(s=>s.kg==null||s.reps==null||!s.mk)) return null;
  for(const s of sets){ if(s.reps!=null&&(s.reps<1||s.reps>60||s.reps%1)) return null; if(s.kg!=null&&(s.kg<=0||s.kg>700)) return null; if(s.rir!=null&&s.rir>10) return null; if(fail&&s.rir==null) s.rir=0; }
  return {sets,drop}; }
/* messaggio intero: null = non tutto è chiaro → LLM */
function leggi(text){ const L=text.split(/\n+/).map(x=>x.trim()).filter(Boolean), out=[]; if(!L.length||/\?/.test(text)) return null; let drop=false;
  for(const l of L){ const r=leggiRiga(l); if(!r){ if(/^(?:drop\s*set|drop)$/i.test(l)){ drop=true; continue; } return null; } drop=drop||r.drop; out.push(r); }
  if(!out.length) return null; if(out.length>1&&out.some(r=>r.sets.some(s=>s.kg==null||s.reps==null))) return null;
  return {righe:out,sets:out.flatMap(r=>r.sets),drop}; }
/* serie scritta per intero con parole in più ("… 1 rir spalla un po' stanca"): la registro subito e le parole restano come nota */
const NON_NOTA=/\b(?:non|era|erano|ero|invece|corregg\w*|sbagliat\w*|errore|prima|seconda|terza|quarta|ultima|precedente|manca\w*|mancava\w*|dimenticat\w*|aggiung\w*|togli\w*|cancella\w*|elimina\w*|sposta\w*|cambi\w*|metti\w*|serie|drop\w*|scal\w*|totali|volevo|intendevo|anzi|ma|carrucol\w*|pacco|lato|bilanciere|manubri\w*|was|not|instead|wrong|forgot|add|move|delete)\b/i;
function leggiConNota(text){ if(/\n|\?/.test(text)||NON_NOTA.test(text)||findExStrict(text)) return null;
  const m=text.match(/^\s*((?:kg\s*)?\d+(?:[.,]\d+)?\s*(?:kg|lbs?|x|×)[^a-z]*(?:(?:kg|lbs?|x|rip\w*|reps?|con|da)\b[^a-z]*)*(?:\brir\s*\d(?:\s*[-\/]\s*\d)?|\d\s*rir\b))[\s,.;:\-–(]+([^\d]+)$/i); if(!m) return null;
  const r=leggiRiga(m[1]); if(!r||r.sets.length!==1) return null; const s=r.sets[0]; if(s.kg==null||s.reps==null||s.rir==null) return null;
  if(!EXTRA_OK(m[2])) return null; return {...s,note:m[2].replace(/[()]/g,"").replace(/\s+/g," ").trim().slice(0,120)}; }
/* la serie dentro un messaggio con altre parole: kg, rep e RIR detti chiaramente, una volta sola. {s: serie, resto: parole in più} */
function serieDentro(text){ if(/\?/.test(text)) return null; const resto=[], t=norm(text).replace(/\b(?:(?:sul|del|di|al)\s+)?pacco\b/g," ").replace(/[a-zà-ù]+/g,w=>{ const ok=/^(kg|lbs?|rep|rip|rir|x)(x|kg|lbs?|rep|rip|rir)$/.test(w)||["kg","lb","rep","rir","x"].some(k=>RD[k].test(w)); if(!ok&&!RD.skip.test(w)) resto.push(w); return ok?w:" "; }).replace(/[^\da-zà-ù.,×*\/\-\s]/g," ");
  const r=leggiRiga(t); if(!r||r.sets.length!==1) return null; const s=r.sets[0]; if(s.kg==null||s.reps==null||s.rir==null||!/rir|tir|canna/i.test(text)||!(s.unit||s.mk)) return null; return {s,resto:resto.join(" ")}; }
/* le parole in più sono una presa dell'esercizio ("35kg corda 15 0rir"), un "sul pacco" o una nota: si registra subito */
function conParole(text){ const z=serieDentro(text); if(!z) return null; const id=item()[0], pr=z.resto&&PRESE[id]&&PRESE[id].find(o=>z.resto===o||attNorm(id,z.resto)===o||attNorm(id,z.resto)===""&&attBase(id)===o); if(pr) return {...z.s,presa:pr}; if(!z.resto) return CARR.test(text)?null:z.s; return !NON_NOTA.test(text)&&!findExStrict(text)&&EXTRA_OK(z.resto)?{...z.s,note:z.resto.slice(0,120)}:null; }
const EXTRA_OK=t=>!exSameId(t)&&!/\b(?:row|press|curl|squat|machine|macchina|panca|cavi|lat)\b/i.test(t);

/* ---------- invio di un messaggio ---------- */
const CARR=/carrucol|pulley|\b2\s*[:x×]\s*1\b|met[aà] (?:del|sul) pacco/;
async function onSend(text){
  text=text.trim(); if(!text||!st.cur) return;
  unlockAudio(); user(text);
  const t=text.toLowerCase().trim(), i=st.cur.exIdx;
  /* comandi: solo se il messaggio è esattamente quello */
  if(/^annulla( la| l'ultima)? (correzione|modifica)$/.test(t)) return annullaAI()||unFix();
  if(/^(annulla|cancella)( ultima)?( serie)?$/.test(t)) return lasciaMeta()||annullaAI()||undoSet();
  if(/^(salta|prossimo|successivo|avanti|next)( esercizio)?$/.test(t)) return goEx(i+1);
  if(/^(indietro|precedente)( esercizio)?$/.test(t)) return goEx(i-1);
  if(/^(fine|termina|finito|chiudi)( la)?( sessione| allenamento)?$/.test(t)&&!(isTimeIt(item())&&t==="finito")) return finishSession();
  if(/^(storico|progressi)$/.test(t)) return showHistoryEx();
  if(/^(studi|enciclopedia|fonti)$/.test(t)) return openStudi();
  if(/^(riepilogo|registrato|oggi|serie di oggi|storico (di )?oggi|cosa ho fatto)$/.test(t)) return sessionLog();
  if(isTimeIt(item())){
    if(/^(avvia|via|start|inizia|parti|timer)$/.test(t)) return startHold();
    if(/^(fatto|fatta|ok|finito|completato|done|giro fatto)$/.test(t)) return logTimed();
    return interpreta(text); }
  if(!st.cur.pending&&/^(same( as before)?|same again|come prima|uguale|stessa( serie)?|idem|ripeti)$/.test(t)){ const l=setsOf(i).filter(x=>x.kg!=null&&x.reps&&x.sec==null&&!x.drop).pop();
    if(!l) return bot("Su questo esercizio non c'è ancora una serie da ripetere.");
    return logSet({kg:l.pv!=null?l.pv:valOf(l),unit:unitOf(l),unitOk:true,reps:l.reps,rir:l.rir}); }
  if(BAR_OK.has(item()[0])&&/^(?:con (?:il |i )?)?(bilanciere|manubri)$/.test(t)) return setBar(i,/bil/.test(t));
  { const m=BAR_OK.has(item()[0])&&t.match(/^(?:no,? )?(?:l'ultima |la serie |le serie )?(?:era|erano|fatt[ae])(?: fatt[ae])? (?:con |col |su |sul )?(?:il |i )?(bilanciere|manubri)$/); if(m&&setsOf(i).length){ esegui([{tipo:"attrezzo",valore:m[1],anche_fatte:true}],text,i); return; } }
  if(rispostaPend(text,t)) return;
  if(!st.cur.pending&&!isTimeIt(item())){ const q=leggi(text), L=senzaRir(); if(q&&q.sets.length===1&&q.sets[0].solo==="rir"&&L.length) return mettiRir(L[L.length-1].x.t,q.sets[0].rir); }   // "rir 1" per la serie rimasta senza
  /* serie */
  let r=leggi(text);
  if(!r&&/bilanciere|barbell|manubri|dumbbell|\blato\b|\bside\b/i.test(t)){ const c=t.replace(/\(?\s*\b(?:(?:per|a|ogni|each|per ogni)\s+)?(?:lato|side)\b\s*\)?/g," ").replace(/\(?\s*\b(?:(?:su|sul|sui|col|coi|con|con il|con i|al|per)\s+)?(?:bilanciere|barbell|manubri|manubrio|dumbbells?)\b\s*\)?/g," ");
    const q=leggi(c); if(q&&q.sets.every(s=>s.kg!=null&&s.reps!=null)&&eqText(text)!==text) r=q;
    /* solo peso e attrezzo ("30kg bilanciere"): imposto l'attrezzo se serve e chiedo le rep, senza passare dall'AI */
    else if(q&&q.sets.length===1&&q.sets[0].kg!=null&&q.sets[0].reps==null&&q.sets[0].rir==null&&BAR_OK.has(item()[0])&&/bilanciere|barbell|manubri|dumbbell/i.test(t)){ const bil=/bilanciere|barbell/i.test(t); if(barMode(i)!==bil) setBar(i,bil); r=q; } }
  if(r&&registra(r,text)) return;
  /* serie completa + nome esatto di un esercizio: "60kg 10 rep 1 rir seated row" */
  if(!r){ const id=!/\?/.test(text)&&findExStrict(text); if(id){ let z=null; [EX[id].n,EX[id].n0,EX[id].n.replace(/\s*\(.*?\)\s*/g," ").trim(),(EX[id].n.match(/\(([^)]+)\)/)||[])[1]].filter(Boolean).some(n=>{ const p=t.indexOf(n.toLowerCase()); if(p<0) return false; z=leggi(t.slice(0,p)+" "+t.slice(p+n.length)); return true; });
      const s=z&&z.sets.length===1&&!z.drop&&z.sets[0]; if(s&&s.kg!=null&&s.reps!=null&&s.rir!=null){ st.cur.pending=null; ricorda(text); return esegui([{tipo:"cambia_esercizio",nome:EX[id].n,id},{tipo:"serie",kg:s.kg,unita:s.unit,rip:s.reps,rir:s.rir}],text,i); } } }
  if(!r){ const s=leggiConNota(text); if(s){ nuovoPeso(s.kg); st.cur.pending=null; ricorda(text); return logSet(s); } }
  if(!r){ const s=conParole(text); if(s){ nuovoPeso(s.kg); st.cur.pending=null; ricorda(text); const {presa,...q}=s, k=i; if(presa){ const id=item()[0], v=attNorm(id,presa); (st.cur.att ||= {})[k]=v; } return logSet(q); } }
  return interpreta(text);
}
/* il messaggio aveva una serie ma non è stata registrata: la ripropongo con un tocco, mai in silenzio */
function salvaSerie(text){ const z=serieDentro(text); if(!z||isTimeIt(item())) return false; const s=z.s, es=st.cur.exIdx; st.cur.pending={need:"conferma",az:[{tipo:"serie",kg:s.kg,unita:s.unit||prefUnit(),rip:s.reps,rir:s.rir}],text,es}; save();
  bot(`⚠ <b>Non ancora registrata.</b> Aggiungo ${wTxt(s.kg,s.unit||prefUnit())} × ${s.reps}, RIR ${kgTxt(s.rir)}?`); drawChips(); return true; }
/* risposta diretta alla domanda in sospeso (RIR, ripetizioni, carico, unità) */
function rispostaPend(text,t){ const P=st.cur.pending; if(!P) return false; const i=st.cur.exIdx;
  if(P.need==="unit"){ let u=null;
    if(/^(?:no,?\s*)?(?:lb|lbs|libbre|pounds?)$/.test(t)) u="lb"; else if(/^(?:no,?\s*)?(?:kg|chili|kili)$/.test(t)) u="kg"; else if(/^s[iì]$/.test(t)) u=P.alt; else if(/^no$/.test(t)) u=P.unit;
    if(u){ logSet({...P,unit:u,unitOk:true}); return true; }
    if(/^(?:con )?(?:la )?(?:carrucola|pulley)$/.test(t)){ setAdj(i,2,adjOf(i).cw); logSet({...P,unit:P.unit,unitOk:true}); return true; }
    if(t==="pacco diverso"){ logSet({...P,unit:P.unit,unitOk:true,noPr:true}); openList(); const g=$(`#sheetBody [data-gym="${i}"]`); if(g) g.click(); return true; }
    return false; }
  if(P.need==="conferma"){ if(/^(?:s[iì]|ok|esatto|giusto|conferma|yes)$/.test(t)){ const a=P.az,x=P.text; st.cur.pending=null; esegui(a,x,P.es); return true; } if(/^(?:no|annulla)$/.test(t)){ st.cur.pending=null; save(); drawChips(); bot("Ok, non ho cambiato niente. Riscrivimelo come preferisci."); return true; } return false; }
  { const m=P.need==="reps"&&P.kg!=null&&t.match(/^(\d{1,2})\s*[ ,;x]\s*([0-6](?:[.,]5)?)$/); if(m&&+m[1]>0){ ricorda(text); logSet({...P,reps:+m[1],rir:+m[2].replace(",",".")}); return true; } }   // 15 0
  const r=leggi(text); if(!r||r.sets.length!==1||P.need==="ai") return false; const s=r.sets[0];
  /* peso già detto ("35 kg"), poi "15 0rir", "15rep 0rir", "15 0": la serie è completa */
  if(P.kg!=null&&(P.need==="reps"||P.need==="rir")&&s.solo!=="rir"){ let reps=null, rir=null; if(s.kg==null&&s.rir!=null){ reps=s.reps??s.bare; rir=s.rir; } else if(P.need==="reps"&&s.kg!=null&&s.reps!=null&&s.rir==null&&!s.unit&&!s.mk&&s.reps<=6){ reps=s.kg; rir=s.reps; }
    if(reps&&reps%1===0&&reps<=60&&rir!=null){ ricorda(text); logSet({...P,reps,rir}); return true; } }
  if(P.need==="rir"){ const v=s.rir!=null&&s.kg==null&&s.reps==null?s.rir:s.bare; if(v!=null&&v<=10&&s.kg==null&&s.reps==null){ logSet({...P,rir:v}); return true; } }
  if(P.need==="reps"&&s.kg==null){ const v=s.reps??s.bare; if(v&&v%1===0&&v<=60){ logSet({...P,reps:v,rir:s.rir??P.rir}); return true; } }
  if(P.need==="kg"&&s.reps==null&&(s.kg??s.bare)!=null){ logSet({...P,kg:s.kg??s.bare,unit:s.unit??null}); return true; }
  return false; }
/* "25" da solo dopo una serie a 25 kg è il peso della serie dopo, non 25 ripetizioni: vale il peso appena usato o quello consigliato */
function pesoNoto(v){ const l=setsOf(st.cur.exIdx).filter(x=>x.kg!=null&&x.sec==null).pop(), g=isTimeIt(item())?null:suggested(item()[0]), p=l&&l.reps?coachSet(item(),l).p:null; return [l&&(l.pv!=null?l.pv:valOf(l)),p,l?null:g&&g.v].some(z=>z!=null&&Math.abs(z-v)<0.05); }
/* serie scritta a metà (manca il RIR o altro): si lascia perdere, senza toccare quelle registrate */
const aMeta=()=>{ const P=st.cur.pending; return P&&P.need!=="conferma"&&P.kg!=null&&(P.reps!=null||P.need==="reps")?P:null; }, metaTxt=P=>`${wTxt(P.kg,P.unit||prefUnit())}${P.reps!=null?" × "+P.reps:""}`;
function lasciaMeta(){ const P=aMeta(); if(!P) return false; st.cur.pending=null; st.cur.lineQ=[]; save(); bot(`Tolta <b>${metaTxt(P)}</b>: era a metà, non era ancora registrata. Le serie registrate non cambiano${setsOf(st.cur.exIdx).length?`: ${setsOf(st.cur.exIdx).map((x,j)=>`${j+1}) ${esc(setTxt0(x))}`).join(" · ")}`:""}.`); drawExbar(); drawChips(); return true; }
/* esegue quello che il lettore ha capito; false = non basta, decide l'LLM */
function registra(r,text){ const S=r.sets, P=st.cur.pending;
  if(S.length===1){ const s={...S[0]};
    if(s.solo==="rir"||s.kg==null&&s.reps==null&&s.bare==null) return false;      // un RIR da solo senza domanda aperta
    if(s.bare!=null){ const hi=item()[3]; if(P) return false; if(!pesoNoto(s.bare)&&s.bare%1===0&&s.bare<=hi+8&&s.bare<=60) s.reps=s.bare; else s.kg=s.bare; delete s.bare; }
    if(r.drop||st.cur.dropMode) return false;
    if(s.kg!=null&&s.reps!=null&&s.unit==null&&!s.mk){ const ref=refKg(item()[0]); if(ref){ const q=v=>{ const d=Math.min(Math.abs(Math.log(toKg(v,"kg")/ref)),Math.abs(Math.log(toKg(v,"lb")/ref))); return d; }; if(q(s.kg)>1.1&&q(s.reps)<0.4) return false; } }   // "10 40": numeri scambiati?
    if(P&&P.kg!=null&&P.reps!=null&&s.kg!=null&&s.reps!=null&&!(P.kg===s.kg&&P.reps===s.reps)){
      if(s.rir!=null||(st.cur.lineQ||[]).some(q=>q.kg===s.kg&&q.reps===s.reps)){ nuovoPeso(s.kg); st.cur.pending=null; st.cur.lineQ=[]; ricorda(text); logSet(s); return true; }   // serie completa, o ripetuta: si registra subito
      (st.cur.lineQ ||= []).push(s); save(); bot(`Ho letto anche <b>${kgTxt(s.kg)} × ${s.reps}</b>. ${P.need==="rir"?"Prima dimmi il RIR di":"Prima rispondi per la serie"} <b>${wTxt(P.kg,P.unit||prefUnit())} × ${P.reps}</b>.`); drawChips(); return true; }
    if(P&&P.need!=="ai"&&s.kg==null&&s.reps!=null&&P.need==="rir") return false;
    if(s.kg!=null) nuovoPeso(s.kg); st.cur.pending=null; ricorda(text); logSet(s); return true; }
  const giu=S.every((x,k)=>!k||x.kg<S[k-1].kg), una=r.righe.length===1, rir=S.map(x=>x.rir).filter(x=>x!=null), kw=r.drop||st.cur.dropMode;
  const pairs=S.map(x=>({kg:x.kg,unit:x.unit,reps:x.reps}));
  if(kw||una&&(S.length>=3&&giu||S.length>=4)&&rir.length<2){ if(rir.length>1) return false; st.cur.dropMode=false; st.cur.pending=null; ricorda(text); logDrop(pairs,rir.length?`rir ${rir[0]}`:""); return true; }
  if(una&&S.length===2&&giu&&!rir.length){ st.cur.pending={need:"dropOr2",text,pairs}; save(); bot(`Ho letto <b>${pairs.map(x=>x.kg+" × "+x.reps).join("</b> e <b>")}</b>. È un <b>drop set</b> (una serie senza pausa) o <b>due serie</b> separate?`); drawChips(); return true; }
  st.cur.pending=null; ricorda(text); st.cur.lineQ=S.map(x=>({kg:x.kg,unit:x.unit,reps:x.reps,rir:x.rir})); runLineQ(); return true; }
const ricorda=text=>{ st.cur.lastTxt=text; };

/* ---------- 2. interprete (LLM) ---------- */
function statoTxt(){ const L=curList(); let u=null; L.forEach((_,k)=>setsOf(k).forEach((x,j)=>{ if(!u||(x.t||0)>=u.t) u={t:x.t||0,k,j}; }));
  const righe=L.map((x,k)=>{ const tm=isTimeIt(x), id=x[0], a=tm?"a tempo":barMode(k)?"bilanciere, kg per lato":modeOf(id)+(adjOf(k).r>1?", carrucola 2:1 attiva":"");
    return `${k===st.cur.exIdx?"▶ ":""}es ${k+1}: ${EX[id].n} (${tm?x[1]+" giri":x[1]+" serie "+x[2]+"-"+x[3]}; ${a}${BAR_OK.has(id)?"; attrezzo cambiabile manubri/bilanciere":""})${setsOf(k).map((s,j)=>` | n${j+1}: ${setTxt0(s)}`).join("")}`; }).join("\n");
  const P=st.cur.pending, lp=isTimeIt(item())?null:lastPerf(item()[0]);
  return `SEDUTA ${st.cur.session}. ▶ = esercizio corrente.\n${righe}\nUltima serie registrata: ${u?`es ${u.k+1} n${u.j+1}`:"nessuna"}.\n${P&&P.kg!=null||P&&P.reps!=null?`Serie a metà, NON ancora registrata: ${P.kg??"?"} ${P.unit||""} × ${P.reps??"?"} RIR ${P.rir??"?"} (l'app ha chiesto: ${P.need}).\n`:""}${P&&P.need==="dropOr2"?`L'app ha chiesto se «${P.text}» è un drop set o due serie: NON ancora registrato.\n`:""}Ultima volta su questo esercizio: ${lp?perfTxt(lp.sets):"mai fatto"}. Unità in uso: ${isTimeIt(item())?"kg":prefUnit()}.`; }
const INTERPRETE=`Sei l'interprete di un'app che registra allenamenti. L'utente scrive o detta di fretta, in italiano (a volte inglese), con refusi e parole storpiate dalla dettatura. Capisci che cosa VUOLE e rispondi SOLO con un oggetto JSON, senza altro testo:
{"azioni":[...],"chiedi":"","domanda":false}
AZIONI (es = numero dell'esercizio, n = numero della serie in quell'esercizio; se ometti es vale quello corrente ▶):
{"tipo":"serie","es":1,"kg":40,"unita":"kg","rip":10,"rir":1,"nota":""} serie nuova appena fatta. Metti null a ciò che non è detto. Più serie = più azioni. Se la serie si è fermata per cedimento (anche solo della presa) rir=0 e nota breve.
{"tipo":"serie","scalini":[{"kg":12,"rip":10},{"kg":8,"rip":6}],"unita":"kg","rir":0} drop set / serie continua: UNA serie con più carichi senza pausa.
{"tipo":"modifica","es":1,"n":2,"kg":35} cambia una serie GIÀ registrata: solo i campi da cambiare (kg, unita, rip, rir, nota, scalini). Per un drop set manda tutti gli scalini giusti, compresi quelli già registrati.
{"tipo":"elimina","es":1,"n":2}
{"tipo":"sposta","es":2,"n":1,"a_es":1}
{"tipo":"attrezzo","es":1,"valore":"bilanciere","anche_fatte":false} valore bilanciere o manubri; anche_fatte=true se parla di serie già registrate.
{"tipo":"carrucola","es":1,"rapporto":2} rapporto 2 = il carico reale è metà del pacco, 1 = senza carrucola. Vale anche per le serie già fatte.
{"tipo":"attacco","es":5,"serie":[1,3],"valore":"barra dritta"} maniglia, attacco o impugnatura diversa dalla solita su serie GIÀ registrate (elenco dei numeri n). Senza "serie" vale per le prossime. valore breve in italiano: corda, barra dritta, barra a V, barra EZ, maniglia singola, triangolo, presa neutra… Non è un cambio di esercizio. Nel Calf raise è la posizione: valore "seduto" o "in piedi". Vale anche per una MACCHINA diversa dalla solita (leva, fulcro, pacco diversi): valore "altra macchina", con due azioni, una per le serie già fatte e una senza "serie" per le prossime.
{"tipo":"vai","es":3} passa a un esercizio di oggi.
{"tipo":"cambia_esercizio","nome":"..."} sostituisce quello corrente (macchina occupata, ne fa un altro al suo posto).
{"tipo":"aggiungi_esercizio","nome":"..."} esercizio in più, non in elenco.
{"tipo":"recupero","secondi":120}
{"tipo":"comando","nome":"annulla"} se c'è una serie a metà toglie solo quella, altrimenti l'ultima registrata; nomi: annulla, ripristina, storico, riepilogo, fine, fatto (giro a tempo completato).
REGOLE
1. Usa solo numeri detti dall'utente o presenti nella seduta. Non inventare e non completare a caso.
2. Prima capisci se parla di una serie NUOVA o di una GIÀ registrata: "erano", "era", "non 10 ma 12", "sbagliato", "manca", "hai dimenticato" = modifica (o scalino mancante). "I 35 erano kg" = la serie con 35 va in kg.
3. "E un drop set" dopo due serie registrate separate = unisci: modifica la prima con tutti gli scalini ed elimina la seconda.
4. Se c'è una serie a metà e il messaggio la completa, manda la serie intera. Se dice che quella a metà è sbagliata o mai fatta, comando annulla; non eliminare serie registrate.
5. Se nomina un esercizio dell'elenco, usa il suo numero; se non è nell'elenco e fa una serie lì, metti prima cambia_esercizio o aggiungi_esercizio (se quello corrente ha già serie, aggiungi), poi la serie senza es.
6. Se è una domanda, un commento o una richiesta di consiglio: "azioni":[] e "domanda":true. Un commento con un fatto utile sull'ultima serie può essere anche una modifica con nota.
7. Se restano due interpretazioni davvero diverse, "azioni":[] e in "chiedi" UNA domanda breve e concreta. Testo senza senso (dettatura casuale): chiedi. Non chiedere quando il senso è chiaro.
ESEMPI
"36 x5 30 x 5 ha ceduto la presa delle mani" → {"azioni":[{"tipo":"serie","kg":36,"unita":null,"rip":5,"rir":0,"nota":"presa ceduta"},{"tipo":"serie","kg":30,"unita":null,"rip":5,"rir":0,"nota":"presa ceduta"}]}
"Mancano 6 rep da 5kg nel dropset" con ultima serie es 2 n1 drop 10→7,5 kg × 10+6 → {"azioni":[{"tipo":"modifica","es":2,"n":1,"scalini":[{"kg":10,"rip":10},{"kg":7.5,"rip":6},{"kg":5,"rip":6}]}]}
"60kg 10 rep 1 rir seated row" con Seated row = es 4 → {"azioni":[{"tipo":"vai","es":4},{"tipo":"serie","es":4,"kg":60,"unita":"kg","rip":10,"rir":1}]}
"era sul pacco con la carrucola" → {"azioni":[{"tipo":"carrucola","rapporto":2}]}
"quelle da 20 rep le ho fatte con la barra dritta" con es 5 n1 ×20, n2 ×12, n3 ×20 → {"azioni":[{"tipo":"attacco","es":5,"serie":[1,3],"valore":"barra dritta"}]}
"la macchina era diversa, il fulcro è più vicino" con es 5 n1 → {"azioni":[{"tipo":"attacco","es":5,"serie":[1],"valore":"altra macchina"},{"tipo":"attacco","es":5,"valore":"altra macchina"}]}
"il macchinario sembra più pesante del solito" → {"azioni":[],"domanda":true}`;
const NOTA_FOTO=`\n\nAL MESSAGGIO È ALLEGATA UNA FOTO: guardala per capire a che cosa si riferisce (maniglia o attacco del cavo, attrezzo, macchinario, pacco pesi con il perno, manubri). Le parole dell'utente dicono che cosa fare, la foto completa quello che manca ("fatte con" + foto di una barra = attacco "barra dritta"). Usa numeri letti nella foto solo se si leggono bene. Se la foto non basta, "chiedi" dicendo che cosa vedi. Non rispondere mai che non vedi immagini.`;
const AZ_TIPI=["serie","attacco","modifica","elimina","sposta","attrezzo","carrucola","vai","cambia_esercizio","aggiungi_esercizio","recupero","comando"];
function leggiJSON(out){ const s=String(out||""), a=s.indexOf("{"), b=s.lastIndexOf("}"); if(a<0||b<=a) return null; let j; try{ j=JSON.parse(s.slice(a,b+1)); }catch(e){ return null; }
  if(!Array.isArray(j.azioni)) j.azioni=j.tipo?[j]:[]; if(j.azioni.some(x=>!x||!AZ_TIPI.includes(x.tipo))) return null;
  return j.azioni.length||j.domanda||String(j.chiedi||"").trim()?j:null; }
/* prova i servizi a cascata sovrapposta: il primo parte subito, gli altri se il precedente fallisce o tarda; vince la prima risposta valida */
function gara(calls,valida,passo,tetto){ return new Promise(ok=>{ const errs=[], t0=Date.now(); let next=0, vivi=0, fine=false, tm=null;
  const chiudi=v=>{ if(fine) return; fine=true; clearTimeout(tm); clearTimeout(cap); ok({...v,errs,ms:Date.now()-t0}); };
  const cap=setTimeout(()=>chiudi({err:`nessuna risposta in ${Math.round(tetto/1000)} secondi`}),tetto);
  const parti=()=>{ clearTimeout(tm); if(fine) return; if(next>=calls.length){ if(!vivi) chiudi({err:errs.join("; ")||"nessun servizio AI"}); return; }
    const f=calls[next++]; vivi++; tm=setTimeout(parti,passo);
    Promise.resolve().then(f).catch(e=>({err:String(e&&e.message||e)})).then(r=>{ vivi--; if(fine) return; const v=r&&r.out?valida(r.out):null; if(v) return chiudi({val:v,by:r.by}); errs.push(r&&r.out?`risposta non leggibile (${r.by||"?"})`:r&&r.err||"errore"); if(r&&r.offline) return chiudi({err:"nessuna connessione",offline:true}); parti(); }); };
  parti(); }); }
let codaAI=Promise.resolve();
let fotoRiprova=null;
function interpreta(text,img){ const cur=st.cur, es=cur.exIdx, p=codaAI.then(()=>st.cur===cur?interpreta1(text,es,img):null).catch(e=>{ console.log(e); if(st.cur) bot("Qualcosa è andato storto con questo messaggio: "+esc(e.message||e)); }); codaAI=p; return p; }
/* due concetti che il modello gratuito a volte scambia per commenti */
const SBAGL=/sbagliat|digitat\w* male|scritt\w* male|errore|non (?:l'?\s*)?ho (?:mai )?(?:fatt|effettuat)|non esiste|non c'è mai stata/i;
const MACCH=/(?:macchin\w*|attrezzo|macchinario)\b.{0,25}\b(?:divers\w*|nuov[ao]|non (?:è|era) (?:la|lo) (?:stess\w*|solit\w*))|(?:altr[ao]|divers[ao]|nuov[ao])\s+(?:macchin\w*|attrezzo|palestra)/i;
async function interpreta1(text,es,img){ fotoRiprova=null; const dt=(img?"📷 ":"")+text;
  if(!aiReady()||navigator.onLine===false) return senzaAI(text,aiReady()?"telefono offline":"nessuna chiave AI",img);
  const cur=st.cur, recent=cur.chat.slice(-9,-1).filter(m=>m.who!=="sys").map(m=>(m.who==="user"?"Utente: ":"App: ")+m.text.replace(/<[^>]+>/g," ").replace(/\s+/g," ").slice(0,160)).join("\n");
  const prompt=`${statoTxt()}\n\nMessaggi recenti:\n${recent||"nessuno"}\n\nMESSAGGIO DA INTERPRETARE: ${text}${img?NOTA_FOTO:""}`, wait=drawMsg({who:"bot",text:"…",cls:"typing"});
  const F={groq:()=>callGroq(INTERPRETE,prompt,null,img,{json:true}),gemini:()=>callGemini(INTERPRETE,prompt,null,img,{until:Date.now()+(img?22000:16000),think:img?"low":"minimal"}),openrouter:()=>callOpenRouter(INTERPRETE,prompt,null,img,{temperature:0})};
  const res=await gara((img?["gemini","groq","openrouter"]:["groq","gemini","openrouter"]).filter(k=>st.settings[AI_KEY[k]]).map(k=>F[k]),leggiJSON,img?5000:2500,img?28000:18000);
  if(wait) wait.remove(); if(st.cur!==cur) return;
  if(!res.val){ return senzaAI(text,res.err,img); }
  const j=res.val, meta={by:res.by,ms:res.ms};
  if(j.azioni.length){ const no=controlla(j.azioni,text,es); if(no&&no.chiedi){ diario(dt,"chiesto: "+no.chiedi,j,meta); cur.pending={need:"conferma",az:j.azioni,text,es}; save(); bot(no.chiedi); return drawChips(); }
    if(no){ diario(dt,"✗ azione non valida: "+no.err,j,meta); if(!cur.pending) cur.pending={need:"ai"}; save(); bot(`Non ho cambiato niente: ${esc(no.err)}. Dimmi esercizio, serie e valore giusto, per esempio <i>«la serie 2 erano 12 kg»</i>.`); return drawChips(); }
    diario(dt,"ok",j,meta); esegui(j.azioni,text,es); if(j.domanda&&/\?/.test(text)) return askAI(text,img); return; }
  if(j.domanda&&!/\?/.test(text)){
    if(aMeta()&&SBAGL.test(text)){ diario(dt,"ok",{azioni:"serie a metà tolta"},meta); return lasciaMeta(); }
    if(MACCH.test(text)&&!isTimeIt(item())&&!VARI[item()[0]]){ const n=setsOf(es).filter(x=>x.sec==null).length, v="altra macchina", az=[...(n?[{tipo:"attacco",es:es+1,serie:setsOf(es).map((_,k)=>k+1),valore:v}]:[]),{tipo:"attacco",es:es+1,valore:v}]; diario(dt,"ok",{azioni:az},meta); esegui(az,text,es); setsOf(es).forEach(x=>{ if(!x.note) x.note=text.replace(/\s+/g," ").slice(0,120); }); save(); return; } }
  if(j.domanda&&salvaSerie(text)){ diario(dt,"chiesto: serie non registrata",null,meta); return; }
  if(j.domanda){ diario(dt,"domanda",null,meta); return askAI(text,img); }
  diario(dt,"chiesto: "+j.chiedi,null,meta); if(!cur.pending) cur.pending={need:"ai"}; save(); bot(esc(j.chiedi)); drawChips(); }

/* ---------- controllo ed esecuzione delle azioni ---------- */
const nOk=v=>v==null||v===""||(typeof v!=="boolean"&&isFinite(+String(v).replace(",",".")));
const nV=v=>v==null||v===""?null:+String(v).replace(",",".");
function pulisci(a){ ["kg","rip","rir","es","n","a_es","rapporto","secondi"].forEach(k=>{ if(k in a) a[k]=nOk(a[k])?nV(a[k]):NaN; }); if(a.scalini) a.scalini=[].concat(a.scalini).map(d=>({kg:nV(d.kg),rip:nV(d.rip)})); a.unita=/^l/i.test(a.unita||"")?"lb":/^k/i.test(a.unita||"")?"kg":null; }
/* null = tutto bene; {err} = impossibile; {chiedi} = numeri che l'utente non ha detto: chiedo conferma */
function controlla(az,text,es){ const L=curList(), n0=L.length; let nuovi=0; const strani=[];
  const noti=new Set((norm(fixUnits(text)).match(/\d+(?:\.\d+)?/g)||[]).map(Number)); const add=v=>{ if(v!=null) noti.add(Math.round(v*100)/100); };
  L.forEach((_,k)=>setsOf(k).forEach(x=>{ [x.kg,x.v,x.pv,x.reps,x.rir].forEach(add); (x.drop||[]).forEach(d=>[d.kg,d.v,d.reps].forEach(add)); }));
  { const P=st.cur.pending; if(P){ [P.kg,P.reps,P.rir].forEach(add); (norm(P.text||"").match(/\d+(?:\.\d+)?/g)||[]).forEach(z=>noti.add(+z)); } st.cur.chat.slice(-8).filter(m=>m.who==="user").forEach(m=>(norm(m.text).match(/\d+(?:\.\d+)?/g)||[]).forEach(z=>noti.add(+z))); }
  /* correzione di una serie ancora a metà: è quella serie, con i valori nuovi */
  { const P=st.cur.pending; if(P&&(P.kg!=null||P.reps!=null)&&az.length===1&&az[0].tipo==="modifica"&&!az[0].scalini&&(az[0].es==null||+az[0].es===es+1)&&(az[0].n==null||!setsOf(es)[az[0].n-1])){ const a=az[0]; Object.assign(a,{tipo:"serie",kg:a.kg??P.kg,unita:a.unita||P.unit,rip:a.rip??P.reps,rir:a.rir??P.rir}); delete a.n; } }
  const nt=v=>{ if(v!=null&&!noti.has(Math.round(v*100)/100)) strani.push(v); };
  const tolte={};
  for(const a of az){ pulisci(a); if([a.kg,a.rip,a.rir,a.es,a.n,a.a_es].some(v=>typeof v==="number"&&isNaN(v))) return {err:"numero non valido"};
    if(a.tipo==="aggiungi_esercizio") nuovi++; const k=(a.es||es+1)-1;
    if(a.es!=null&&!(a.es>=1&&a.es<=n0+nuovi)) return {err:"esercizio inesistente"};
    if(["modifica","elimina","sposta"].includes(a.tipo)){ const S=setsOf(k); if(!L[k]||!S.length) return {err:"nessuna serie da cambiare lì"}; if(a.n==null) a.n=S.length; if(!S[a.n-1]) return {err:"quella serie non c'è"}; if(tolte[k+"."+a.n]) return {err:"azioni in conflitto"}; if(a.tipo!=="modifica") tolte[k+"."+a.n]=1; if(S[a.n-1].sec!=null&&a.tipo==="modifica") return {err:"è un esercizio a tempo"}; }
    if(a.tipo==="modifica"&&a.kg==null&&a.rip==null&&a.rir==null&&!a.scalini&&!a.nota&&!a.unita) return {err:"nessuna modifica indicata"};
    if(a.tipo==="sposta"&&(!L[a.a_es-1]||a.a_es-1===k||isTimeIt(L[a.a_es-1])!==isTimeIt(L[k]))) return {err:"destinazione non valida"};
    if(a.tipo==="attacco"){ if(!L[k]||isTimeIt(L[k])||!String(a.valore||"").trim()) return {err:"attacco non riconosciuto"}; if(a.serie==null&&a.n!=null) a.serie=[a.n]; if(a.serie!=null){ a.serie=[...new Set([].concat(a.serie).map(Number))]; if(a.serie.some(n=>!setsOf(k)[n-1])) return {err:"quella serie non c'è"}; if(!a.serie.length) a.serie=null; } }
    if(a.tipo==="attrezzo"&&!/^(bilanciere|manubri)$/.test(a.valore||"")) return {err:"attrezzo non riconosciuto"};
    if(a.tipo==="carrucola"&&![1,2].includes(a.rapporto)) return {err:"rapporto non valido"};
    if(/_esercizio$/.test(a.tipo)&&!String(a.nome||"").trim()) return {err:"manca il nome dell'esercizio"};
    if(a.tipo==="recupero"&&!(a.secondi>=5&&a.secondi<=1200)) return {err:"durata non valida"};
    if(a.tipo==="comando"&&!/^(annulla|ripristina|storico|riepilogo|fine|fatto)$/.test(a.nome||"")) return {err:"comando sconosciuto"};
    if(a.tipo==="serie"||a.tipo==="modifica"){ if(a.tipo==="serie"&&a.kg==null&&a.rip==null&&!a.scalini) return {err:"serie senza numeri"};
      if(a.kg!=null&&!(a.kg>0&&a.kg<=700)||a.rip!=null&&!(a.rip>=1&&a.rip<=60&&a.rip%1===0)||a.rir!=null&&!(a.rir>=0&&a.rir<=10)) return {err:"valori impossibili"};
      if(a.scalini&&(a.scalini.length<2||a.scalini.some(d=>!(d.kg>0&&d.kg<=700&&d.rip>=1&&d.rip<=60&&d.rip%1===0)))) return {err:"drop set incompleto"};
      nt(a.kg); nt(a.rip); if(a.rir) nt(a.rir); (a.scalini||[]).forEach(d=>{ nt(d.kg); nt(d.rip); }); } }
  /* l'AI vuole togliere una serie registrata ma i numeri detti sono di un'altra: chiedo prima */
  if(!az.some(a=>/^(modifica|sposta|serie)$/.test(a.tipo))) for(const a of az){ const via=a.tipo==="elimina"?setsOf((a.es||es+1)-1)[a.n-1]:a.tipo==="comando"&&a.nome==="annulla"&&!aMeta()?setsOf(es)[setsOf(es).length-1]:null; if(!via||via.sec!=null) continue;
    const R=[...text.matchAll(/(\d+)\s*(?:rep|rip|volte|colpi)/gi)].map(m=>+m[1]), N=(text.match(/\d+(?:[.,]\d+)?/g)||[]).map(z=>+z.replace(',','.')), ha=[via.kg,via.v,via.pv,via.reps,via.rir,a.n,...(via.drop||[]).flatMap(d=>[d.kg,d.v,d.reps])], rr=[via.reps,...(via.drop||[]).map(d=>d.reps)];
    if(R.some(v=>!rr.includes(v))||N.length&&!N.some(v=>ha.some(h=>h!=null&&Math.abs(h-v)<0.05))) return {chiedi:`Vuoi togliere <b>${esc(setTxt0(via))}</b>, che è già registrata?`}; }
  if(az.some(a=>a.tipo==="comando"&&a.nome==="fine")) return {chiedi:"Chiudo la seduta?"};
  if(strani.length) return {chiedi:`Ho capito: <b>${esc(az.map(azTxt).join(" · "))}</b>. Confermi?`};
  return null; }
function azTxt(a){ const E=k=>k&&curList()[k-1]?" su "+EX[curList()[k-1][0]].n:"", v=a.scalini?"drop "+a.scalini.map(d=>kgTxt(d.kg)+"×"+d.rip).join(" "):[a.kg!=null?kgTxt(a.kg)+" "+(a.unita||prefUnit()):"",a.rip!=null?a.rip+" rep":"",a.rir!=null?"RIR "+a.rir:""].filter(Boolean).join(" ").replace(/\s+/g," ");
  return a.tipo==="serie"?`serie ${v}${E(a.es)}`:a.tipo==="modifica"?`correggo la serie ${a.n}${E(a.es)}: ${v||a.nota||a.unita}`:a.tipo==="elimina"?`tolgo la serie ${a.n}${E(a.es)}`:a.tipo==="sposta"?`sposto la serie ${a.n}${E(a.es)} →${E(a.a_es)}`:a.tipo==="attacco"?`${a.serie?"serie "+a.serie.join(" e "):"prossime serie"}${E(a.es)} con ${a.valore}`:a.tipo.replace(/_/g," ")+" "+(a.nome||a.valore||a.rapporto||a.secondi||a.es||""); }
function trovaEx(nome){ const ok=id=>id&&EX[id]&&EX[id].kind!=="time"?id:null; return ok(exSameId(nome))||ok(findExStrict(nome))||ok(exSearch(nome,Object.keys(EX).filter(i=>EX[i].kind!=="time"&&!EX_ALIAS[i]))[0]); }
function modificaSerie(k,j,a){ const x=setsOf(k)[j], u=a.unita||unitOf(x);
  if(a.scalini){ const ag=[x.rp||1,x.cw||0,x.gf||1]; ["rp","pv","cw","raw"].forEach(z=>delete x[z]); x.drop=a.scalini.map(d=>({kg:toKg(d.kg,u),...(u==="lb"?{v:d.kg}:{}),reps:d.rip})); x.kg=x.drop[0].kg; if(u==="lb"){ x.u="lb"; x.v=x.drop[0].v; } else { delete x.u; delete x.v; } x.reps=x.drop.reduce((s,d)=>s+d.reps,0); x.tipo=x.drop.every((d,i)=>!i||d.kg<x.drop[i-1].kg)?"drop set":"serie continua"; if(x.rir==null) x.rir=0; adjustSet(x,...ag); }
  else { const pv=x.pv!=null?x.pv:valOf(x), kg=a.kg!=null?a.kg:a.unita&&a.unita!==unitOf(x)&&!x.drop?pv:null;
    if((kg!=null||a.rip!=null)&&x.drop){ delete x.drop; delete x.tipo; }   // non è più un drop set
    if(kg!=null){ const rp=x.rp>1?x.rp:0, cw=x.cw||0, had=rp||cw||(x.gf&&x.gf!==1); ["rp","pv","cw","raw"].forEach(z=>delete x[z]); x.kg=toKg(kg,u); if(u==="lb"){ x.u="lb"; x.v=kg; } else { delete x.u; delete x.v; } if(had) adjustSet(x,rp||1,cw); }
    if(a.rip!=null){ x.reps=a.rip; delete x.rr; } }
  if(a.rir!=null){ x.rir=a.rir; if(a.rir%1) x.rt=`${Math.floor(a.rir)}–${Math.ceil(a.rir)}`; else delete x.rt; }
  if(a.nota) x.note=String(a.nota).slice(0,120); delete x.pr; }
function esegui(az,text,es){ const c=st.cur, snap={cur:JSON.stringify({...c,chat:null,ann:null}),sugg:JSON.stringify(st.sugg)}, soloSerie=az.every(a=>a.tipo==="serie"||a.tipo==="vai"), toc=new Set(), da=[], nuove=[], msg=[];
  const primaErr=c.lastTxt; let qui=es, stop=false;
  if(az.some(a=>a.tipo==="serie"||a.tipo==="modifica")&&c.pending) c.pending=null;
  c.lineQ=[];
  for(const a of az){ if(stop) break; const k=(a.es||qui+1)-1;
    if(a.tipo==="serie") nuove.push([k,a]);
    else if(a.tipo==="modifica"){ const x=setsOf(k)[a.n-1], pr=setTxt0(x); modificaSerie(k,a.n-1,a); toc.add(k); msg.push(`${esc(EX[curList()[k][0]].n)}, serie ${a.n}<br><span class="muted">prima: ${esc(pr)}</span><br><b>ora: ${esc(setTxt0(x))}</b>${x.note&&a.nota?` 📝 ${esc(x.note)}`:""}${rmLine(x,curList()[k][0])}`); try{ prCheck(curList()[k][0],x,k); }catch(e){} }
    else if(a.tipo==="elimina"||a.tipo==="sposta"){ da.push({k,x:setsOf(k)[a.n-1],a}); }
    else if(a.tipo==="attrezzo"){ const id=curList()[k][0], on=a.valore==="bilanciere"; if(!BAR_OK.has(id)){ msg.push(`Su ${esc(EX[id].n)} non si può scegliere tra manubri e bilanciere.`); continue; }
      setBar(k,on); if(a.anche_fatte) setsOf(k).forEach(x=>{ if(x.kg!=null&&!x.drop&&!!x.cw!==on) adjustSet(x,1,on?barCw():0); }); toc.add(k); msg.push(`${esc(EX[id].n)}: <b>${on?"bilanciere (kg per lato)":"manubri"}</b>${a.anche_fatte&&setsOf(k).length?" · corrette anche le serie fatte":""}`); }
    else if(a.tipo==="attacco"){ const id=curList()[k][0], v=attNorm(id,a.valore), nome=v||attBase(id)||"presa solita"; if(VARI[id]&&v&&!PRESE[id].includes(v)){ msg.push(`${esc(EX[id].n)}: la posizione è ${PRESE[id].join(" o ")}. Le serie restano come sono.`); continue; } toc.add(k);
      if(a.serie){ a.serie.forEach(n=>{ const x=setsOf(k)[n-1]; if(!x) return; attSet(x,id,v,!!(c.unico||{})[k]); delete x.pr; try{ prCheck(id,x,k); }catch(e){} }); msg.push(`${esc(EX[id].n)}, serie ${a.serie.join(" e ")}: <b>${esc(nome)}</b>${v?`<br><span class="muted">Confrontate solo con altre serie fatte così.</span>`:""}`); }
      else { (c.att ||= {})[k]=v; if(!v) delete c.att[k]; msg.push(`${esc(EX[id].n)}, prossime serie: <b>${esc(nome)}</b>`); } }
    else if(a.tipo==="carrucola"&&c.pending&&c.pending.need==="unit"&&k===c.exIdx){ const P=c.pending; setAdj(k,a.rapporto,adjOf(k).cw); return logSet({...P,unitOk:true}); }
    else if(a.tipo==="carrucola"){ setAdj(k,a.rapporto,adjOf(k).cw); toc.add(k); msg.push(`${esc(EX[curList()[k][0]].n)}: <b>${a.rapporto===2?"carrucola 2:1, il carico reale è metà del pacco":"senza carrucola"}</b>`); }
    else if(a.tipo==="vai"){ if(k!==c.exIdx) goEx(k); qui=k; }
    else if(/_esercizio$/.test(a.tipo)){ const id0=a.id||trovaEx(a.nome), id=id0&&BAR_OF[id0]&&curList().some(y=>y[0]===BAR_OF[id0])?BAR_OF[id0]:id0, al=id&&EX_ALIAS[id]||id, gia=id?curList().findIndex(y=>y[0]===al):-1;
      if(!id){ openSwap(a.nome); msg.push(`Non trovo «${esc(a.nome)}»: scegli o crea l'esercizio dall'elenco.`); stop=true; }
      else if(gia>=0){ if(gia!==c.exIdx) goEx(gia); qui=gia; if(id!==id0) setBar(gia,true); }
      else if(a.tipo==="aggiungi_esercizio"||setsOf(c.exIdx).length){ addExToSession(id); qui=curList().findIndex(y=>y[0]===id); if(qui<0) qui=c.exIdx; else if(qui!==c.exIdx) goEx(qui); }
      else { swapTo(id); qui=c.exIdx; } }
    else if(a.tipo==="recupero") startTimer(a.secondi);
    else if(a.tipo==="comando"){ ({annulla:()=>lasciaMeta()||annullaAI()||undoSet(),ripristina:redoSet,storico:()=>showHistoryEx(),riepilogo:()=>sessionLog(),fine:finishSession,fatto:()=>isTimeIt(item())?logTimed():null})[a.nome](); if(st.cur!==c) return; }
  }
  da.forEach(({k,x,a})=>{ const S=setsOf(k), j=S.indexOf(x); if(j<0) return; S.splice(j,1); toc.add(k); const nm=esc(EX[curList()[k][0]].n);
    if(a.tipo==="elimina") msg.push(`Tolta da ${nm}: ${esc(setTxt0(x))}`); else { const d=a.a_es-1; setsOf(d).push(x); toc.add(d); msg.push(`${esc(setTxt0(x))}: da ${nm} a <b>${esc(EX[curList()[d][0]].n)}</b>`); } });
  toc.forEach(k=>{ if(!isTimeIt(curList()[k])){ renumExtra(k); fixSugg(k); } });
  save();
  /* serie incompleta su un altro esercizio: ci vado, così le domande su rip e RIR restano su quello giusto */
  { const m=nuove.find(([k,a])=>k!==c.exIdx&&!a.scalini&&(a.rip==null||a.rir==null||a.kg==null)); if(m&&!stop&&!isTimeIt(curList()[m[0]])) goEx(m[0]); }
  /* serie nuove: sull'esercizio corrente come sempre; su un altro le aggiungo lì senza spostare l'utente */
  if(!stop&&nuove.length){ const altre=nuove.filter(([k])=>k!==c.exIdx), mie=nuove.filter(([k])=>k===c.exIdx);
    const qua=c.exIdx; altre.forEach(([k,a])=>withEx(k,()=>a.scalini?logDrop(a.scalini.map(d=>({kg:d.kg,unit:a.unita,reps:d.rip})),`rir ${a.rir??0}`):isTimeIt(curList()[k])?logTimed():logSet({kg:a.kg,unit:a.unita,reps:a.rip,rir:a.rir,note:a.nota||"",__in:true}))); if(altre.length&&c.exIdx!==qua){ c.exIdx=qua; save(); }
    if(isTimeIt(item())&&mie.length) logTimed(); else if(mie.length){ c.lineQ=mie.map(([,a])=>a.scalini?{drop:a.scalini.map(d=>({kg:d.kg,unit:a.unita,reps:d.rip})),rir:a.rir}:{kg:a.kg,unit:a.unita,reps:a.rip,rir:a.rir,note:a.nota||""}); runLineQ(); } }
  if(!soloSerie){ if(toc.size&&!c.pending){ const w=[...toc].map(k=>setsOf(k).length>1&&!isTimeIt(curList()[k])?`<div class="muted xs">${esc(EX[curList()[k][0]].n)} ora: ${setsOf(k).map((x,j)=>`${j+1}) ${esc(setTxt(x))}${x.extra?" · extra":""}`).join(" · ")}</div>`:"").join(""); 
      c.ann={...snap,dopo:JSON.stringify(c.log),text}; if(primaErr&&az.some(a=>a.tipo!=="attacco")){ diario(primaErr,"corretto dopo con: "+text); c.lastTxt=null; }
      bot(`✏️ ${msg.join("<br>")}${w}<div class="qact"><button type="button" class="qa" data-act="annai|0">↶ Annulla</button></div>`); fixSync(); }
    else if(msg.length) bot(msg.join("<br>")); }
  save(); drawExbar(); drawTop(); drawChips(); }
/* rimette tutto com'era prima dell'ultima modifica capita dall'LLM (solo se dopo non è cambiato altro) */
function annullaAI(){ const c=st.cur, a=c&&c.ann; if(!a||a.dopo!==JSON.stringify(c.log)) return false; const o=JSON.parse(a.cur), chat=c.chat; Object.keys(c).forEach(k=>delete c[k]); Object.assign(c,o,{chat,ann:null,pending:null,lineQ:[]}); st.sugg=JSON.parse(a.sugg);
  diario(a.text,"✗ annullato dall'utente"); save(); drawVideo(); drawExbar(); drawTop(); drawChips(); fixSync(); bot("↶ Annullata l'ultima modifica: tutto com'era prima."); return true; }

/* ---------- 3. senza AI ---------- */
function senzaAI(text,perche,img){ if(img){ diario("📷 "+text,"✗ AI: "+perche); st.cur.riprova=text; fotoRiprova=img; save();
    bot(`Non ho cambiato niente: ${/offline|connessione/.test(perche)?"il telefono è offline":"ora nessun servizio gratuito che legge le foto risponde"}. Riprova, oppure scrivimi a parole che cosa si vede.<div class="qact"><button type="button" class="qa acc" data-act="riprova|0">↻ Riprova</button></div>`); return drawChips(); }
  const t=text.toLowerCase().trim(), i=st.cur.exIdx, tm=isTimeIt(item()); diario(text,"✗ AI: "+perche); if(salvaSerie(text)) return;
  if(!tm){ const f=fixUnits(text);
    if(addPart(f)) return; if(isFix(t)&&/\d/.test(t)&&!CARR.test(t)) return fixSet(f.replace(/\b(?:un|una|uno)\b/gi," "));
    if(/^(sposta|metti|muovi)\b/.test(t)&&/(precedente|prima|successiv|dopo)/.test(t)) return moveLastSet(t);
    if(CARR.test(t)&&!/\d+\s*(kg|lb|rip|x\s*\d)/.test(t)){ const off=/(senza|niente|no|togli)\b/.test(t); setAdj(i,off?1:2,adjOf(i).cw); save(); drawExbar(); drawTop(); drawChips(); return sys(off?"⚙ Carrucola tolta.":"⚙ Carrucola 2:1: il carico reale è metà del pacco."); }
    if(isHistoryQ(t)) return showHistoryEx(findExInText(t)||item()[0]);
    const m=t.match(/^(?:cerca|trova|cambia|sostituisci)(?: esercizio)?(?: con)?\s*(.*)$/); if(m) return openSwap(m[1],!m[1]);
    if(FAIL_RE.test(t)&&!isQuestion(t)){ const P=setPairs(f); if(P.length&&(f.match(/\d+(?:[.,]\d+)?/g)||[]).length===P.length*2){ st.cur.pending=null; st.cur.lineQ=P.map(x=>({...x,rir:0,note:noteOf(f)})); return runLineQ(); } } }
  st.cur.riprova=text; save();
  bot(`Non ho registrato niente: per capire questo messaggio mi serve l'AI, ma ${/offline|connessione/.test(perche)?"il telefono è offline":/chiave/.test(perche)?"manca una chiave gratuita in ⚙":"ora i servizi gratuiti non rispondono"}.<br>Una serie scritta come <i>24 kg 9 rep RIR 2</i> la registro sempre, anche senza rete.<div class="qact"><button type="button" class="qa acc" data-act="riprova|0">↻ Riprova</button></div>`); drawChips(); }

/* ---------- 4. diario delle interpretazioni → chat/_interpretazioni.md ---------- */
function diario(text,esito,j,meta){ const L=(st.interp ||= []); L.push({t:Date.now(),es:st.cur?EX[item()[0]].n:"",x:String(text).slice(0,300),e:String(esito).replace(/<[^>]+>/g,"").slice(0,300),...(j&&j.azioni?{a:JSON.stringify(j.azioni).slice(0,600)}:{}),...(meta?{by:meta.by,ms:meta.ms}:{})}); if(L.length>200) L.splice(0,L.length-200); st.interpNew=true; save(); }
function interpMd(){ return `# Messaggi interpretati dall'AI nella chat dell'allenamento\n\nGli ultimi ${(st.interp||[]).length}. ✗ = da sistemare. «corretto dopo» = la registrazione precedente era sbagliata o cambiata.\n\n`+(st.interp||[]).slice().reverse().map(r=>`- ${new Date(r.t).toLocaleString("it-IT")} · ${r.es} · «${r.x.replace(/\n/g," ⏎ ")}» → ${r.e}${r.a?` \`${r.a}\``:""}${r.by?` (${r.by}, ${(r.ms/1000).toFixed(1)} s)`:""}`).join("\n")+"\n"; }
