// Copia dell'app sul telefono. I file con la versione (?v=N) non cambiano mai: si usano subito dalla copia. La pagina si chiede alla rete per 3,5 secondi, poi vale la copia: l'app parte anche con linea lenta o assente.
const V = "236", CACHE = "gymcoach-v" + V;
const FILES = ["style.css","data.js","foods_base.js","studi.js","chat.js","salva.js","app.js"].map(f => f + "?v=" + V);
const fresca = u => fetch(new Request(u, {cache: "reload"})).then(r => { if (!r.ok) throw r.status; return r; });
async function prendi() {   // tutto o niente, e solo se pagina e script sono davvero di questa versione
  const R = await Promise.all(["./", ...FILES].map(fresca)), c = await caches.open(CACHE);
  if (!(await R[0].clone().text()).includes(`app-version" content="${V}"`) || !(await R[R.length - 1].clone().text()).includes(`APP_VERSION = "${V}"`)) throw "versione diversa";
  await Promise.all(["./", ...FILES].map((f, i) => c.put(f, R[i])));
}
self.addEventListener("install", e => { e.waitUntil(prendi().catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
async function rete(req, chiave, ms, tieni) {
  const c = await caches.open(CACHE), copia = await c.match(chiave, {ignoreSearch: chiave !== "./"});
  const p = fetch(req, {cache: "no-cache"}).then(async r => { if (r.ok && await tieni(r.clone())) await c.put(chiave, r.clone()); return r; });
  if (!copia) return p;
  p.catch(() => {});
  return Promise.race([p.then(r => r.ok ? r : copia, () => copia), new Promise(k => setTimeout(() => k(copia), ms))]);
}
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  const nome = u.pathname.split("/").pop(), v = u.searchParams.get("v");
  if (u.searchParams.has("prova")) return;
  if (e.request.mode === "navigate" || nome === "" || nome === "index.html") e.respondWith(rete(e.request, "./", 3500, async r => (await r.text()).includes(`app-version" content="${V}"`)));
  else if (v) e.respondWith(caches.match(nome + "?v=" + v).then(r => r || fetch(e.request, {cache: "no-cache"}).then(async x => { if (x.ok && v === V && (nome !== "app.js" || (await x.clone().text()).includes(`APP_VERSION = "${V}"`))) (await caches.open(CACHE)).put(nome + "?v=" + v, x.clone()); return x; })));
  else e.respondWith(rete(e.request, nome, 6000, async () => true));
});

// tocco sulla notifica di fine recupero: torna nell'app
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(l => l.length ? l[0].focus() : self.clients.openWindow("./"))); });
