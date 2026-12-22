/**
 * ============================================================================
 * SERVICE WORKER — LOGBOOK RPA (SDS-PE)
 * Estratégia: Network-First (sempre busca a versão mais recente no GitHub Pages)
 * Fallback Offline: mantém o aplicativo abrindo sem internet (inclusive via
 * links com ?prefixo=PP-XXXXXX dos QR Codes dos cases).
 * ============================================================================
 */

const CACHE_NAME = "logbook-rpa-network-first-v3";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png"
];

const OPTIONAL_ASSETS = [
  "./icon-512.png"
];

// 1. Instalação: faz pré-cache dos arquivos essenciais e ativa imediatamente
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Pré-cache obrigatório com validação na rede (evita guardar cópia velha do HTTP cache)
      await Promise.all(
        CORE_ASSETS.map(async (url) => {
          try {
            const req = new Request(url, { cache: "no-cache" });
            const res = await fetch(req);
            if (res && res.ok) {
              await cache.put(url, res);
            }
          } catch (err) {
            // Se falhar algum item secundário durante instalação offline, não aborta
          }
        })
      );

      // Pré-cache opcional (ex.: icon-512.png, caso exista no repositório)
      await Promise.all(
        OPTIONAL_ASSETS.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: "no-cache" }));
            if (res && res.ok) {
              await cache.put(url, res);
            }
          } catch (err) {}
        })
      );
    })
  );
  self.skipWaiting();
});

// 2. Ativação: remove caches antigos (logbook-rpa-v2.x) e assume controle imediato
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    ).then(() => self.clients.claim())
  );
});

// 3. Interceptação de requisições: Network-First para arquivos do próprio app
self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Ignora POST/PUT/DELETE (ex.: gravações na API do Google Apps Script)
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Não intercepta APIs externas nem mapas (Apps Script, Open-Meteo, Esri, OSM, Nominatim, Leaflet CDN)
  if (url.origin !== self.location.origin) return;

  // Navegação de página (inclusive links com ?prefixo=PP-XXXXXX ou ?v=...)
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const freshRes = await fetch(new Request(req.url, { cache: "no-cache" }));
          if (freshRes && freshRes.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put("./index.html", freshRes.clone());
            return freshRes;
          }
          throw new Error("Resposta HTTP inválida");
        } catch (err) {
          const cachedIndex = await caches.match("./index.html");
          if (cachedIndex) return cachedIndex;
          const cachedAny = await caches.match(req, { ignoreSearch: true });
          if (cachedAny) return cachedAny;
          return new Response(
            "<h1>Logbook RPA — Sem conexão</h1><p>Conecte-se à internet uma vez para atualizar o aplicativo.</p>",
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
      })()
    );
    return;
  }

  // Demais arquivos locais (manifest.json, ícones, etc.): Network-First com fallback no cache
  event.respondWith(
    (async () => {
      try {
        const freshRes = await fetch(new Request(req.url, { cache: "no-cache" }));
        if (freshRes && freshRes.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, freshRes.clone());
          return freshRes;
        }
        throw new Error("Resposta HTTP inválida");
      } catch (err) {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        return new Response("", { status: 504, statusText: "Offline" });
      }
    })()
  );
});
