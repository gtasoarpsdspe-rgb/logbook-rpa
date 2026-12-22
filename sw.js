/**
 * ============================================================================
 * SERVICE WORKER — LOGBOOK RPA (SDS-PE)
 * Estratégia: Network-First com Timeout de 2,5 segundos (campo / 4G fraco)
 * - Com internet boa: carrega sempre a versão mais recente do GitHub Pages.
 * - Com sinal 4G fraco/travado (> 2,5 s) ou offline: abre imediatamente o
 *   cache local (inclusive via QR Codes ?prefixo=PP-XXXXXX dos cases).
 * - No 1º acesso absoluto (sem cache prévio): aguarda a rede sem cortar em 2,5 s.
 * ============================================================================
 */

const CACHE_NAME = "logbook-rpa-network-first-v3.1";
const NETWORK_TIMEOUT_MS = 2500;

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png"
];

const OPTIONAL_ASSETS = [
  "./icon-512.png"
];

/**
 * Executa fetch validando na rede (no-cache) com limite máximo de tempo.
 */
async function fetchComTimeout(url, timeoutMs) {
  if (typeof AbortController === "undefined") {
    return fetch(url, { cache: "no-cache" });
  }

  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      cache: "no-cache",
      signal: controller.signal
    });
  } finally {
    clearTimeout(timerId);
  }
}

// 1. Instalação: faz pré-cache dos arquivos essenciais e ativa imediatamente
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        CORE_ASSETS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: "no-cache" });
            if (res && res.ok) {
              await cache.put(url, res);
            }
          } catch (err) {
            // Não aborta a instalação caso haja falha momentânea de rede
          }
        })
      );

      await Promise.all(
        OPTIONAL_ASSETS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: "no-cache" });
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

// 2. Ativação: remove caches antigos e assume controle imediato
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

// 3. Interceptação de requisições: Network-First com Timeout de 2,5 s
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
        const cachedIndex =
          (await caches.match("./index.html")) ||
          (await caches.match(req, { ignoreSearch: true }));

        try {
          // Só aplica corte de 2,5 s se já houver cópia local pronta para fallback
          const freshRes = cachedIndex
            ? await fetchComTimeout(req.url, NETWORK_TIMEOUT_MS)
            : await fetch(req.url, { cache: "no-cache" });

          if (freshRes && freshRes.ok) {
            const copia = freshRes.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copia))
            );
            return freshRes;
          }
          throw new Error("Resposta HTTP inválida");
        } catch (err) {
          if (cachedIndex) return cachedIndex;
          return new Response(
            "<h1>Logbook RPA — Sem conexão</h1><p>Conecte-se à internet uma vez para carregar o aplicativo.</p>",
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
      })()
    );
    return;
  }

  // Demais arquivos locais (manifest.json, ícones, etc.): Network-First com Timeout de 2,5 s
  event.respondWith(
    (async () => {
      const cached = await caches.match(req, { ignoreSearch: true });

      try {
        const freshRes = cached
          ? await fetchComTimeout(req.url, NETWORK_TIMEOUT_MS)
          : await fetch(req.url, { cache: "no-cache" });

        if (freshRes && freshRes.ok) {
          const copia = freshRes.clone();
          event.waitUntil(
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copia))
          );
          return freshRes;
        }
        throw new Error("Resposta HTTP inválida");
      } catch (err) {
        if (cached) return cached;
        return new Response("", { status: 504, statusText: "Offline" });
      }
    })()
  );
});
