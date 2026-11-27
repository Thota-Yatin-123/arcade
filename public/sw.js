// =====================================
// ARCADE — HUB SERVICE WORKER
// =====================================
//
// Network first, cache as the fallback, for the Hub's static shell ONLY.
// Everything else (Numera, UNSENT, Socket.IO, Supabase, CDN scripts, the
// ping monitor's HEAD requests) is left to the browser as if this file did
// not exist.
//
// Bump CACHE_VERSION when SHELL_FILES changes or to throw away old caches.

const CACHE_PREFIX = "arcade-hub-";
const CACHE_VERSION = "v1";
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const SHELL_FILES = [
    "/",
    "/index.html",
    "/style.css",
    "/main.js",
    "/auth.js",
    "/manifest.json"
];

// Only cache real responses from our own server. server.js puts a
// Content-Security-Policy with "frame-ancestors" on everything it sends, so
// a 200 page from someone else (a host's "waking up" screen, a captive
// Wi-Fi portal) cannot overwrite the cached Hub.
// If you ever remove that header in server.js, update this check too.
function isCacheable(response) {
    const csp = response.headers.get("content-security-policy") || "";
    return response.status === 200 &&
        !response.redirected &&
        csp.includes("frame-ancestors");
}


// INSTALL: download the whole shell. If any file fails, the install fails
// and the browser tries again on a later visit.
self.addEventListener("install", event => {
    event.waitUntil((async () => {
        const entries = await Promise.all(SHELL_FILES.map(async path => {
            // "reload" skips the HTTP cache, so we never precache stale files.
            const response = await fetch(path, { cache: "reload" });
            if (!isCacheable(response)) {
                throw new Error(`Could not precache ${path} (status ${response.status})`);
            }
            return [path, response];
        }));

        const cache = await caches.open(CACHE_NAME);
        await Promise.all(entries.map(([path, response]) => cache.put(path, response)));

        await self.skipWaiting();
    })());
});


// ACTIVATE: delete older versions of this cache, leaving any others alone.
self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(
            names
                .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
                .map(name => caches.delete(name))
        );
        await self.clients.claim();
    })());
});


// FETCH
self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET") return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (!SHELL_FILES.includes(url.pathname)) return;

    event.respondWith(networkFirst(event, url.pathname));
});

// The cache key is the path alone, so URLs such as "/?code=..." (login
// redirects) are never stored, and still open offline.
async function networkFirst(event, path) {
    let response;

    try {
        response = await fetch(event.request);
    } catch (error) {
        const cached = await matchShell(path);
        if (cached) return cached;
        throw error;
    }

    if (isCacheable(response)) {
        const copy = response.clone();
        event.waitUntil(
            caches.open(CACHE_NAME)
                .then(cache => cache.put(path, copy))
                .catch(error => console.warn("[sw] could not update cache:", error))
        );
    } else if (response.status >= 500) {
        // Server error (for example mid-deploy): prefer the saved copy.
        const cached = await matchShell(path);
        if (cached) return cached;
    }

    return response;
}

async function matchShell(path) {
    const cache = await caches.open(CACHE_NAME);
    return cache.match(path);
}