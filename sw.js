/* =========================================================
   LINCE CARROS E MOTOS - SERVICE WORKER (APP ABRE SEM INTERNET)
   Mesmo funcionamento do app de caminhões. Diferença importante:
   ao atualizar, só apaga caches DESTE app (prefixo "lince-cm-"),
   para não apagar o cache do app de caminhões se os dois estiverem no mesmo site.
   ========================================================= */
const PREFIXO = 'lince-cm-';
const CACHE = PREFIXO + 'v16';
const ARQUIVOS_APP = ['./', 'index.html', 'script.js', 'style.css', 'manifest.json'];
const HOSTS_ESTATICOS = ['unpkg.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com', 'i.postimg.cc'];
const HOSTS_CORS = ['unpkg.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const TEMPO_LIMITE_REDE = 3000;
const MODO_REDE_LENTA = 30000;
let redeLentaAte = 0;

self.addEventListener('install', e => {
    e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS_APP)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
    e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIXO) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin === self.location.origin) e.respondWith(redePrimeiro(e, req));
    else if (HOSTS_ESTATICOS.includes(url.hostname)) e.respondWith(cachePrimeiro(e, req));
});

async function redePrimeiro(e, req) {
    const cache = await caches.open(CACHE);
    const navegacao = req.mode === 'navigate';
    const mesmaVersao = async () => navegacao ? qualquerVersao() : cache.match(req);
    const qualquerVersao = async () => (await cache.match(req, { ignoreSearch: true })) || (navegacao ? cache.match('index.html') : undefined);
    const daRede = fetch(req).then(async resp => {
        if (resp.ok) {
            await cache.put(req, resp.clone());
            for (const k of await cache.keys(req, { ignoreSearch: true })) if (k.url !== req.url) await cache.delete(k);
        }
        return resp;
    });
    e.waitUntil(daRede.catch(() => {}));
    return new Promise((resolve, reject) => {
        let respondido = false;
        const responder = r => { if (!respondido) { respondido = true; resolve(r); } };
        const limite = Date.now() < redeLentaAte ? 0 : TEMPO_LIMITE_REDE;
        const timer = setTimeout(() => mesmaVersao().then(r => { if (r) { redeLentaAte = Date.now() + MODO_REDE_LENTA; responder(r); } }), limite);
        daRede.then(r => { clearTimeout(timer); responder(r); }).catch(async () => {
            clearTimeout(timer);
            const r = await qualquerVersao();
            if (r) responder(r); else if (!respondido) { respondido = true; reject(new Error('Sem internet e sem cópia salva')); }
        });
    });
}

async function cachePrimeiro(e, req) {
    const cache = await caches.open(CACHE);
    const salvo = await cache.match(req);
    const cors = HOSTS_CORS.includes(new URL(req.url).hostname);
    if (salvo && !cors) return salvo;
    const busca = (cors && req.mode === 'no-cors') ? fetch(req.url, { mode: 'cors', credentials: 'omit' }).catch(() => fetch(req)) : fetch(req);
    const atualizar = busca.then(resp => {
        if (resp.ok || (resp.type === 'opaque' && !salvo)) e.waitUntil(cache.put(req, resp.clone()).catch(() => {}));
        return resp;
    });
    if (salvo) { e.waitUntil(atualizar.catch(() => {})); return salvo; }
    return atualizar;
}
