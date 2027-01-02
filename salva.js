/* ---------------- protezione dei dati (v233) ----------------
   Tre copie: 1) localStorage del telefono; 2) specchio in IndexedDB, più una copia al giorno (7 giorni); 3) GitHub, con tutte le versioni passate.
   Regola: una copia con meno sedute non sostituisce mai una copia che ne ha di più, a meno che le sedute siano state eliminate a mano (st.eliminate). */
const GC_LS="gymcoach_v1", GC_ROTTO="gymcoach_v1_rotto";
const COPIE=(()=>{ let p=null; const open=()=>p||(p=new Promise((ok,no)=>{ const r=indexedDB.open("gymcoach",1); r.onupgradeneeded=()=>r.result.createObjectStore("copie"); r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error); }));
  const op=(m,f)=>open().then(d=>new Promise((ok,no)=>{ const t=d.transaction("copie",m), q=f(t.objectStore("copie")); t.oncomplete=()=>ok(q&&q.result); t.onerror=t.onabort=()=>no(t.error); }));
  return {get:k=>op("readonly",s=>s.get(k)),set:(k,v)=>op("readwrite",s=>s.put(v,k)),del:k=>op("readwrite",s=>s.delete(k)),keys:()=>op("readonly",s=>s.getAllKeys()),svuota:()=>op("readwrite",s=>s.clear())}; })();
const SP={pronto:false,ids:new Set(),timer:null,testo:null,rotto:false,revAvvio:0,remotoOk:false,serieCur:0};
const nSerieEx=ex=>(ex||[]).reduce((a,e)=>a+((e.sets||[]).length),0);
const gcAvvii=()=>{ try{ return JSON.parse(localStorage.getItem("gc_avvii")||"[]"); }catch(e){ return []; } };
/* testo non leggibile: lo tengo da parte prima che qualcosa lo sovrascriva */
function leggiStato(){ const t=localStorage.getItem(GC_LS); if(!t) return null; try{ const s=JSON.parse(t); if(!s||!Array.isArray(s.history)) throw 0; SP.revAvvio=s.rev||0; return s; }catch(e){ SP.rotto=true; try{ localStorage.setItem(GC_ROTTO,t); }catch(_){} SP.chiavi=Object.fromEntries([...t.matchAll(/"(ghToken|ghRepo|apiKey|orKey|groqKey|usdaKey)":"([^"\\]+)"/g)].map(m=>[m[1],m[2]])); window.gcLog&&gcLog({tipo:"memoria rovinata",msg:t.length+" caratteri"}); return null; } }
/* ogni salvataggio: telefono subito, specchio dopo un attimo */
function scriviStato(st){ st.rev=(st.rev||0)+1; st.disp ||= Math.random().toString(36).slice(2,10); const t=JSON.stringify(st); let ok=true;
  try{ localStorage.setItem(GC_LS,t); }catch(e){ /* memoria piena: libero le copie che si riscaricano da sole e riprovo */ ["gc_food","gc_duetto",GC_ROTTO].forEach(k=>{ try{ localStorage.removeItem(k); }catch(_){} }); try{ localStorage.setItem(GC_LS,t); }catch(_){ ok=false; window.gcLog&&gcLog({tipo:"salvataggio non riuscito",msg:String(e.name||e)}); } }
  SP.testo=t; SP.st=st; clearTimeout(SP.timer); SP.timer=setTimeout(specchia,ok?700:0); return ok; }
async function specchia(){ if(!SP.pronto||!SP.testo) return; clearTimeout(SP.timer); const t=SP.testo, st=SP.st, via=st.eliminate||{}; SP.testo=null;
  const ids=new Set(st.history.map(h=>h.id)); if([...SP.ids].some(i=>!ids.has(i)&&!via[i])){ recuperaDaCopia(); return; }   // mancano sedute non eliminate: lo specchio non si tocca
  try{ const o={at:Date.now(),rev:st.rev,stato:t}; await COPIE.set("ultimo",o); SP.ids=ids; const g="g:"+new Date().toLocaleDateString("sv-SE"); await COPIE.set(g,o);
    const K=(await COPIE.keys()).filter(k=>/^g:/.test(k)).sort(); for(const k of K.slice(0,-7)) await COPIE.del(k); }catch(e){ console.warn("specchio",e); } }
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="hidden") specchia(); }); window.addEventListener("pagehide",()=>specchia());
