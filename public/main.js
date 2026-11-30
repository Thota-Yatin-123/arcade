// =====================================
// ARCADE — HUB APPLICATION
// =====================================


// GAME INFORMATION

const games = {
    numera: {
        name: "NUMERA",
        description: "Strategy · Card game",
        longDescription: "Turn mathematics into your greatest weapon.",
        symbol: "∑",
        category: "STRATEGY · CARD GAME",
        href: "Numera/numera.html"
    },
    unsent: {
        name: "UNSENT",
        description: "Mystery · Forensic",
        longDescription: "Search a cloned hard drive to solve a suspicious death.",
        symbol: "⌕",
        category: "MYSTERY · FORENSIC",
        href: "Unsent/unsent.html"
    },
    flashpoint: {
        name: "FLASHPOINT",
        description: "Reflex · Timed",
        longDescription: "Tap first. Dodge the bombs. Survive the rule shifts.",
        symbol: "⚡",
        category: "REFLEX · TIMED",
        href: "Flashpoint/flashpoint.html"
    }
};


// =====================================
// DYNAMIC GAME ART
// =====================================
function getGameArtHTML(gameId) {
    if (gameId === "unsent") {
        return `
<style>
  @keyframes unsent-scan { 0% { transform: translateY(-100%); } 100% { transform: translateY(100%); } }
  @keyframes unsent-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
  @keyframes unsent-flicker { 0%, 100% { opacity: 1; } 92% { opacity: 1; } 93% { opacity: .82; } 94% { opacity: 1; } 97% { opacity: .9; } }
  @keyframes unsent-glitch { 0%, 90%, 100% { transform: translate(0); } 92% { transform: translate(-2px, 1px); } 94% { transform: translate(2px, -1px); } 96% { transform: translate(-1px, 0); } }
  @keyframes unsent-type { from { width: 0; } to { width: 100%; } }
  @keyframes unsent-bar { 0% { width: 8%; } 60% { width: 87%; } 100% { width: 87%; } }
</style>

<div style="position:relative;width:100%;height:100%;min-height:200px;overflow:hidden;background:radial-gradient(ellipse at 50% 38%, #0d2a2b 0%, #071416 55%, #03090a 100%);font-family:'JetBrains Mono','Inter',monospace;color:#7ff5d8;container-type:size;animation:unsent-flicker 6s infinite;">

  <!-- grid -->
  <div style="position:absolute;inset:0;background-image:linear-gradient(rgba(127,245,216,.05) 1px, transparent 1px),linear-gradient(90deg, rgba(127,245,216,.05) 1px, transparent 1px);background-size:6% 4.5%;"></div>

  <!-- top bar -->
  <div style="position:absolute;top:0;left:0;right:0;height:7%;min-height:18px;background:linear-gradient(180deg,#123638,#0b2224);border-bottom:1px solid rgba(127,245,216,.35);display:flex;align-items:center;padding:0 3%;gap:6px;font-size:clamp(7px,2.4cqw,10px);letter-spacing:.08em;">
    <span style="width:7px;height:7px;border-radius:50%;background:#ff5f57;display:inline-block;"></span>
    <span style="width:7px;height:7px;border-radius:50%;background:#febc2e;display:inline-block;"></span>
    <span style="width:7px;height:7px;border-radius:50%;background:#28c840;display:inline-block;"></span>
    <span style="margin-left:6px;opacity:.75;">forensics@case-0417 ~ /mail/drafts</span>
    <span style="margin-left:auto;color:#ff5d6c;">● REC</span>
  </div>

  <!-- background log wall -->
  <div style="position:absolute;top:9%;left:4%;right:4%;font-size:clamp(6px,2.1cqw,9px);line-height:1.55;color:rgba(127,245,216,.38);white-space:nowrap;overflow:hidden;">
    <div>$ recover --deleted --user=m.hale</div>
    <div>[ok] 214 drafts located / 0 delivered</div>
    <div>[..] decrypting 0x4F2A…9C1E</div>
    <div>[warn] timestamp mismatch 03:12 → 03:47</div>
    <div>[ok] recipient: <span style="color:#ff5d6c;">REDACTED</span></div>
  </div>

  <!-- draft email window (lower) -->
  <div style="position:absolute;left:6%;right:6%;bottom:8%;height:30%;background:rgba(5,20,22,.92);border:1px solid rgba(127,245,216,.5);box-shadow:0 0 18px rgba(127,245,216,.18), inset 0 0 20px rgba(127,245,216,.05);border-radius:4px;padding:3.5% 4%;box-sizing:border-box;overflow:hidden;">
    <div style="font-size:clamp(6px,2cqw,9px);display:flex;justify-content:space-between;opacity:.7;border-bottom:1px dashed rgba(127,245,216,.3);padding-bottom:3%;margin-bottom:4%;">
      <span>DRAFT — NEVER SENT</span><span>03:47:12</span>
    </div>
    <div style="font-size:clamp(7px,2.5cqw,11px);line-height:1.5;color:#c9fff3;">
      <div style="overflow:hidden;white-space:nowrap;width:100%;animation:unsent-type 4s steps(32) infinite alternate;">I should have told you before</div>
      <div style="color:#7ff5d8;">the fire. I<span style="animation:unsent-blink 1s infinite;background:#7ff5d8;color:#7ff5d8;margin-left:2px;">_</span></div>
    </div>
    <div style="position:absolute;left:4%;right:4%;bottom:6%;height:4px;background:rgba(127,245,216,.15);border-radius:2px;">
      <div style="height:100%;background:linear-gradient(90deg,#7ff5d8,#ff5d6c);border-radius:2px;animation:unsent-bar 5s ease-in-out infinite alternate;"></div>
    </div>
  </div>

  <!-- TITLE -->
  <div style="position:absolute;left:0;right:0;top:27%;text-align:center;">
    <div style="font-family:'JetBrains Mono',monospace;font-weight:800;font-size:clamp(30px,17cqw,72px);letter-spacing:.14em;padding-left:.14em;color:#eafffa;text-shadow:0 0 6px rgba(127,245,216,.9),0 0 22px rgba(127,245,216,.55),2px 0 0 rgba(255,93,108,.7),-2px 0 0 rgba(80,160,255,.6);animation:unsent-glitch 5s infinite;">UNSENT</div>
    <div style="margin-top:2%;font-family:'Inter',sans-serif;font-size:clamp(6px,2.1cqw,9px);letter-spacing:.42em;padding-left:.42em;color:rgba(127,245,216,.7);text-transform:uppercase;">every draft hides a truth</div>
  </div>

  <!-- CRT overlays -->
  <div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg, rgba(0,0,0,.22) 0, rgba(0,0,0,.22) 1px, transparent 1px, transparent 3px);pointer-events:none;mix-blend-mode:multiply;"></div>
  <div style="position:absolute;left:0;right:0;height:30%;background:linear-gradient(180deg,transparent,rgba(127,245,216,.09),transparent);animation:unsent-scan 4.5s linear infinite;pointer-events:none;"></div>
  <div style="position:absolute;inset:0;box-shadow:inset 0 0 70px rgba(0,0,0,.85);pointer-events:none;"></div>
</div>`;
    }

    if (gameId === "numera") {
        return `
<style>
  @keyframes numera-float-a { 0%, 100% { transform: translateY(0) rotate(-14deg); } 50% { transform: translateY(-6%) rotate(-10deg); } }
  @keyframes numera-float-b { 0%, 100% { transform: translateY(0) rotate(11deg); } 50% { transform: translateY(5%) rotate(15deg); } }
  @keyframes numera-float-c { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-4%) rotate(2deg); } }
  @keyframes numera-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
  @keyframes numera-spin { from { transform: translate(-50%,-50%) rotate(0deg); } to { transform: translate(-50%,-50%) rotate(360deg); } }
  @keyframes numera-spin-rev { from { transform: translate(-50%,-50%) rotate(360deg); } to { transform: translate(-50%,-50%) rotate(0deg); } }
  @keyframes numera-sheen { 0% { transform: translateX(-130%) skewX(-18deg); } 55%, 100% { transform: translateX(260%) skewX(-18deg); } }
  @keyframes numera-drift { 0% { transform: translateY(0); opacity: 0; } 15% { opacity: .8; } 85% { opacity: .8; } 100% { transform: translateY(-120%); opacity: 0; } }
</style>

<div style="position:relative;width:100%;height:100%;min-height:200px;overflow:hidden;container-type:size;font-family:'Inter','Segoe UI',sans-serif;color:#e8f1ff;background:radial-gradient(ellipse at 50% 30%, #1b2a6b 0%, #0c1238 48%, #05071c 100%);">

  <!-- perspective grid floor -->
  <div style="position:absolute;left:-30%;right:-30%;bottom:-8%;height:48%;background-image:linear-gradient(rgba(0,229,255,.28) 1px, transparent 1px),linear-gradient(90deg, rgba(0,229,255,.28) 1px, transparent 1px);background-size:9% 14%;transform:perspective(220px) rotateX(62deg);transform-origin:bottom;-webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 70%);mask-image:linear-gradient(180deg,transparent 0%,#000 70%);"></div>

  <!-- central geometric rings -->
  <div style="position:absolute;left:50%;top:40%;width:92cqw;height:92cqw;border:1px solid rgba(0,229,255,.3);border-radius:50%;transform:translate(-50%,-50%);animation:numera-spin 40s linear infinite;">
    <div style="position:absolute;top:-4px;left:50%;width:8px;height:8px;margin-left:-4px;background:#00e5ff;border-radius:50%;box-shadow:0 0 10px #00e5ff;"></div>
  </div>
  <div style="position:absolute;left:50%;top:40%;width:66cqw;height:66cqw;border:1px dashed rgba(255,77,184,.35);transform:translate(-50%,-50%) rotate(45deg);animation:numera-spin-rev 55s linear infinite;"></div>
  <div style="position:absolute;left:50%;top:40%;width:66cqw;height:66cqw;border:1px solid rgba(0,229,255,.22);transform:translate(-50%,-50%);animation:numera-spin 70s linear infinite;"></div>

  <!-- glow orb -->
  <div style="position:absolute;left:50%;top:40%;width:60cqw;height:60cqw;transform:translate(-50%,-50%);background:radial-gradient(circle, rgba(0,229,255,.28) 0%, rgba(120,80,255,.14) 45%, transparent 70%);animation:numera-pulse 4s ease-in-out infinite;"></div>

  <!-- ambient glowing symbols -->
  <div style="position:absolute;left:7%;top:8%;font-family:'JetBrains Mono','Courier New',monospace;font-size:clamp(14px,8cqw,30px);color:rgba(0,229,255,.55);text-shadow:0 0 10px rgba(0,229,255,.8);animation:numera-pulse 3.2s ease-in-out infinite;">∑</div>
  <div style="position:absolute;right:8%;top:9%;font-family:'JetBrains Mono','Courier New',monospace;font-size:clamp(14px,8cqw,30px);color:rgba(255,77,184,.6);text-shadow:0 0 10px rgba(255,77,184,.8);animation:numera-pulse 4.1s ease-in-out infinite;">π</div>
  <div style="position:absolute;left:10%;top:52%;font-family:'JetBrains Mono','Courier New',monospace;font-size:clamp(12px,6.5cqw,24px);color:rgba(0,229,255,.4);text-shadow:0 0 8px rgba(0,229,255,.7);animation:numera-pulse 5s ease-in-out infinite;">√</div>
  <div style="position:absolute;right:9%;top:50%;font-family:'JetBrains Mono','Courier New',monospace;font-size:clamp(12px,6.5cqw,24px);color:rgba(255,200,80,.45);text-shadow:0 0 8px rgba(255,200,80,.7);animation:numera-pulse 3.7s ease-in-out infinite;">∞</div>

  <!-- drifting equation fragments -->
  <div style="position:absolute;left:4%;bottom:6%;font-family:'JetBrains Mono','Courier New',monospace;font-size:clamp(6px,2.3cqw,10px);color:rgba(0,229,255,.5);white-space:nowrap;animation:numera-drift 7s linear infinite;">7 × 8 − 12 = 44</div>
  <div style="position:absolute;right:5%;bottom:10%;font-family:'JetBrains Mono','Courier New',monospace;font-size:clamp(6px,2.3cqw,10px);color:rgba(255,77,184,.5);white-space:nowrap;animation:numera-drift 9s linear 2s infinite;">x² + y² = 169</div>
  <div style="position:absolute;left:36%;bottom:4%;font-family:'JetBrains Mono','Courier New',monospace;font-size:clamp(6px,2.3cqw,10px);color:rgba(255,200,80,.45);white-space:nowrap;animation:numera-drift 8s linear 4s infinite;">∑ n = 55</div>

  <!-- TITLE BLOCK (upper-middle, never overlapped by cards) -->
  <div style="position:absolute;left:0;right:0;top:24%;text-align:center;z-index:10;">
    <div style="position:relative;display:inline-block;overflow:hidden;">
      <div style="font-family:'Orbitron','Rajdhani','Inter',sans-serif;font-weight:900;font-size:clamp(28px,16.5cqw,68px);letter-spacing:.12em;padding-left:.12em;line-height:1;background:linear-gradient(180deg,#ffffff 0%,#9eeeff 45%,#3fa9ff 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 8px rgba(0,229,255,.75)) drop-shadow(0 0 24px rgba(80,120,255,.6));">NUMERA</div>
      <div style="position:absolute;top:0;bottom:0;left:0;width:30%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);animation:numera-sheen 5s ease-in-out infinite;mix-blend-mode:overlay;"></div>
    </div>
    <div style="margin:3% auto 0;width:62%;height:1px;background:linear-gradient(90deg,transparent,#00e5ff,#ff4db8,transparent);box-shadow:0 0 8px rgba(0,229,255,.8);"></div>
    <div style="margin-top:3%;font-family:'Inter',sans-serif;font-weight:600;font-size:clamp(6px,2.4cqw,10.5px);letter-spacing:.3em;padding-left:.3em;text-transform:uppercase;color:rgba(200,225,255,.85);text-shadow:0 0 8px rgba(0,229,255,.5);">The Art of Mathematical Warfare</div>
  </div>

  <!-- FLOATING CARDS (confined to bottom band, clear of title and tagline) -->
  <div style="position:absolute;left:0;right:0;bottom:3%;height:34%;z-index:5;pointer-events:none;">

    <!-- left card (Blue Numeral) -->
    <div style="position:absolute;left:12%;bottom:6%;width:23%;aspect-ratio:5/7;border-radius:7%;background:linear-gradient(155deg,#13204f,#0a1033);border:1px solid rgba(0,229,255,.7);box-shadow:0 0 14px rgba(0,229,255,.45),0 8px 16px rgba(0,0,0,.6);animation:numera-float-a 6s ease-in-out infinite;overflow:hidden;">
      <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:'JetBrains Mono','Courier New',monospace;font-weight:800;font-size:clamp(24px,14cqw,48px);color:#00e5ff;text-shadow:0 0 14px rgba(0,229,255,.9);">5</div>
    </div>

    <!-- center card (Purple Operator) -->
    <div style="position:absolute;left:50%;bottom:12%;margin-left:-13%;width:26%;aspect-ratio:5/7;border-radius:7%;background:linear-gradient(155deg,#3a1050,#14072e);border:1px solid rgba(255,77,184,.85);box-shadow:0 0 18px rgba(255,77,184,.55),0 10px 20px rgba(0,0,0,.65);animation:numera-float-c 5s ease-in-out infinite;overflow:hidden;">
      <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:'JetBrains Mono','Courier New',monospace;font-weight:800;font-size:clamp(26px,15cqw,52px);color:#ffb3e1;text-shadow:0 0 14px rgba(255,77,184,1);">×</div>
      <div style="position:absolute;top:0;bottom:0;left:0;width:40%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.25),transparent);animation:numera-sheen 4.5s ease-in-out 1s infinite;"></div>
    </div>

    <!-- right card (Yellow Function) -->
    <div style="position:absolute;right:12%;bottom:4%;width:23%;aspect-ratio:5/7;border-radius:7%;background:linear-gradient(155deg,#43310a,#1a1204);border:1px solid rgba(255,200,80,.75);box-shadow:0 0 14px rgba(255,200,80,.45),0 8px 16px rgba(0,0,0,.6);animation:numera-float-b 6.8s ease-in-out infinite;overflow:hidden;">
      <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:'JetBrains Mono','Courier New',monospace;font-weight:800;font-size:clamp(20px,11cqw,38px);color:#ffd166;text-shadow:0 0 14px rgba(255,200,80,.9);">∞</div>
    </div>
  </div>

  <!-- HUD corner brackets -->
  <div style="position:absolute;top:3%;left:3%;width:7%;aspect-ratio:1/1;border-top:2px solid rgba(0,229,255,.7);border-left:2px solid rgba(0,229,255,.7);"></div>
  <div style="position:absolute;top:3%;right:3%;width:7%;aspect-ratio:1/1;border-top:2px solid rgba(0,229,255,.7);border-right:2px solid rgba(0,229,255,.7);"></div>
  <div style="position:absolute;bottom:3%;left:3%;width:7%;aspect-ratio:1/1;border-bottom:2px solid rgba(0,229,255,.7);border-left:2px solid rgba(0,229,255,.7);"></div>
  <div style="position:absolute;bottom:3%;right:3%;width:7%;aspect-ratio:1/1;border-bottom:2px solid rgba(0,229,255,.7);border-right:2px solid rgba(0,229,255,.7);"></div>

  <!-- vignette -->
  <div style="position:absolute;inset:0;box-shadow:inset 0 0 60px rgba(0,0,0,.75);pointer-events:none;z-index:20;"></div>
</div>`;
    }

    if (gameId === "flashpoint") {
        return `
<style>
  @keyframes fp-pulse { 0%, 100% { opacity: .4; transform: scale(1); } 50% { opacity: 1; transform: scale(1.08); } }
</style>
<div style="position:relative;width:100%;height:100%;min-height:200px;overflow:hidden;background:radial-gradient(ellipse at 50% 50%, #1a1a2e 0%, #050508 100%);font-family:'Inter',sans-serif;color:#fff;container-type:size;">

  <div style="position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.03) 1px, transparent 1px),linear-gradient(90deg, rgba(255,255,255,.03) 1px, transparent 1px);background-size:10% 10%;"></div>

  <div style="position:absolute;left:15%;top:18%;width:22%;aspect-ratio:1;background:#3b82f6;border-radius:8px;box-shadow:0 0 30px rgba(59,130,246,.6);animation:fp-pulse 2s ease-in-out infinite;"></div>
  <div style="position:absolute;right:15%;top:18%;width:22%;aspect-ratio:1;background:#fbbf24;border-radius:8px;box-shadow:0 0 30px rgba(251,191,36,.6);animation:fp-pulse 2s ease-in-out .5s infinite;"></div>
  <div style="position:absolute;left:15%;bottom:18%;width:22%;aspect-ratio:1;background:#ef4444;border-radius:8px;box-shadow:0 0 30px rgba(239,68,68,.6);animation:fp-pulse 2s ease-in-out 1s infinite;"></div>
  <div style="position:absolute;right:15%;bottom:18%;width:22%;aspect-ratio:1;background:#3b82f6;border-radius:8px;box-shadow:0 0 30px rgba(59,130,246,.6);animation:fp-pulse 2s ease-in-out 1.5s infinite;"></div>

  <div style="position:absolute;left:0;right:0;top:44%;text-align:center;z-index:5;">
    <div style="font-family:'Orbitron','Inter',sans-serif;font-weight:900;font-size:clamp(20px,11cqw,44px);letter-spacing:.1em;background:linear-gradient(180deg,#fff,#3b82f6);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 8px rgba(59,130,246,.8));">FLASHPOINT</div>
    <div style="margin-top:4%;font-size:clamp(6px,2.2cqw,9px);letter-spacing:.3em;color:rgba(200,220,255,.7);">TAP · DODGE · SURVIVE</div>
  </div>
</div>`;
    }
}

// =====================================
// PAGE ELEMENTS
// =====================================

const homePage = document.getElementById("home-page");
const libraryPage = document.getElementById("library-page");
const otherPage = document.getElementById("other-page");

const pageTitle = document.getElementById("page-title");
const otherTitle = document.getElementById("other-title");

const recentTrack = document.getElementById("recent-track");
const emptyRecent = document.getElementById("empty-recent");

const rulesModal = document.getElementById("rules-modal");

const navItems = document.querySelectorAll(".nav-item");

// True on phone-sized windows. Used only for mobile-specific behaviour.
const mobileQuery = window.matchMedia("(max-width: 768px)");


// =====================================
// RECENTLY PLAYED STORAGE
// =====================================

function loadRecentlyPlayed() {
    if (!window.currentUser) return []; // <-- Guard clause
    try {
        const savedGames = localStorage.getItem("recentlyPlayed");
        const parsed = savedGames ? JSON.parse(savedGames) : [];
        return parsed.filter(id => games[id]);
    } catch (error) {
        console.error("Could not load game history:", error);
        return [];
    }
}

let recentlyPlayed = loadRecentlyPlayed();

function saveRecentlyPlayed() {
    if (!window.currentUser) return; // <-- Guard clause
    try {
        localStorage.setItem(
            "recentlyPlayed",
            JSON.stringify(recentlyPlayed)
        );
    } catch (error) {
        console.error("Could not save game history:", error);
    }
}

function addToRecentlyPlayed(gameId) {
    if (!games[gameId]) return;

    recentlyPlayed = recentlyPlayed.filter(id => id !== gameId);
    recentlyPlayed.unshift(gameId);

    saveRecentlyPlayed();
    renderRecentlyPlayed();
}


// =====================================
// FAVOURITES STORAGE
// =====================================

const FAVOURITES_KEY = "favouriteGames";

function loadFavourites() {
    if (!window.currentUser) return []; // <-- Guard clause
    try {
        const saved = localStorage.getItem(FAVOURITES_KEY);
        const parsed = saved ? JSON.parse(saved) : [];
        if (!Array.isArray(parsed)) return [];

        // Drop unknown games and duplicates.
        return parsed.filter((id, i) => games[id] && parsed.indexOf(id) === i);
    } catch (error) {
        console.error("Could not load favourite games:", error);
        return [];
    }
}

let favouriteGames = loadFavourites();

function saveFavourites() {
    if (!window.currentUser) return; // <-- Guard clause
    try {
        localStorage.setItem(FAVOURITES_KEY, JSON.stringify(favouriteGames));
    } catch (error) {
        console.error("Could not save favourite games:", error);
    }
}

function isFavourite(gameId) {
    return favouriteGames.includes(gameId);
}

// Draws any new <i data-lucide="..."> placeholders as SVGs.
function drawIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
        window.lucide.createIcons();
    }
}

function favouriteLabel(gameId) {
    const name = games[gameId].name;
    return isFavourite(gameId)
        ? `Remove ${name} from favourites`
        : `Add ${name} to favourites`;
}

// The heart button that sits in the top-right of a card's art.
// Its size and position now come from style.css (44px on touch screens).
function favouriteButtonHTML(gameId) {
    const fav = isFavourite(gameId);

    return `
        <button
            type="button"
            class="favourite-btn${fav ? " is-fav" : ""}"
            data-game-id="${gameId}"
            aria-pressed="${fav}"
            aria-label="${favouriteLabel(gameId)}"
            title="${favouriteLabel(gameId)}"
            style="z-index: 100;"
        ><i data-lucide="heart"></i></button>
    `;
}

// Updates every heart already on the page, without rebuilding the cards
// (rebuilding would replay the entrance animation and reset scrolling).
function refreshFavouriteButtons() {
    document.querySelectorAll(".favourite-btn").forEach(button => {
        const gameId = button.dataset.gameId;
        if (!games[gameId]) return;

        const fav = isFavourite(gameId);

        button.classList.toggle("is-fav", fav);
        button.setAttribute("aria-pressed", String(fav));
        button.setAttribute("aria-label", favouriteLabel(gameId));
        button.title = favouriteLabel(gameId);
    });
}

function toggleFavourite(gameId) {
    if (!games[gameId]) return;

    if (isFavourite(gameId)) {
        favouriteGames = favouriteGames.filter(id => id !== gameId);
    } else {
        favouriteGames.push(gameId);
    }

    saveFavourites();
    refreshFavouriteButtons();
    renderFavourites();
}

// One listener for every heart, present and future. It runs in the
// CAPTURE phase on purpose: the recent cards launch the game from their
// own click listener, and a normal (bubbling) document listener would
// only hear the click after that had already fired.
document.addEventListener("click", event => {
    const button = event.target.closest(".favourite-btn");
    if (!button) return;

    event.stopPropagation();
    toggleFavourite(button.dataset.gameId);
}, true);


// =====================================
// NAVIGATION
// =====================================

function showPage(page) {
    homePage.classList.add("hidden");
    libraryPage.classList.add("hidden");
    otherPage.classList.add("hidden");

    const friendsPage = document.getElementById("friends-page");
    if (friendsPage) friendsPage.classList.add("hidden");

    const roomsPage = document.getElementById("rooms-page");
    if (roomsPage) roomsPage.classList.add("hidden");

    if (page === "Home") {
        homePage.classList.remove("hidden");
        pageTitle.textContent = "Home";
    } else if (page === "Games") {
        libraryPage.classList.remove("hidden");
        pageTitle.textContent = "Game Library";
    } else if (page === "Friends") {
        if (friendsPage) friendsPage.classList.remove("hidden");
        pageTitle.textContent = "Friends";
        if (typeof window.refreshFriendsPage === "function") {
            window.refreshFriendsPage();
        }
    } else if (page === "Rooms") {
        if (roomsPage) roomsPage.classList.remove("hidden");
        pageTitle.textContent = "Game Rooms";
        if (typeof window.loadActiveRooms === "function") {
            window.loadActiveRooms();
        }
    } else {
        otherPage.classList.remove("hidden");
        pageTitle.textContent = page;
        otherTitle.textContent = page;
    }

    navItems.forEach(item => {
        // Only buttons that carry a data-page take part in the active state.
        // (The mobile Profile tab and the Report a Bug button have none.)
        if (!item.dataset.page) return;

        const isActive = item.dataset.page === page;
        item.classList.toggle("active", isActive);
        if (isActive) {
            item.setAttribute("aria-current", "page");
        } else {
            item.removeAttribute("aria-current");
        }
    });
}

navItems.forEach(item => {
    item.addEventListener("click", () => {
        // Only switch pages if the button actually has a data-page attribute
        if (item.dataset.page) {
            showPage(item.dataset.page);

            // On phones the page is one long scroll, so a new tab should
            // start at the top. Desktop behaviour is left exactly as it was.
            if (mobileQuery.matches) {
                window.scrollTo(0, 0);
            }
        }
    });
});


// =====================================
// GAME LAUNCHING
// =====================================

async function launchGame(gameId) {
    if (!games[gameId]) return;

    addToRecentlyPlayed(gameId);

    // Save the token to sessionStorage so the game page can use it
    if (window.authToken) {
        sessionStorage.setItem("arcadeAuthToken", window.authToken);
    }
    
    // Pass the username to the game
    if (window.currentUsername) {
        sessionStorage.setItem("arcadeUsername", window.currentUsername);
    }

    // Update "Currently Playing" status in DB
    if (window.currentUser && window.supabaseClient) {
        console.log("Attempting to update status to:", games[gameId].name);
        const { error } = await window.supabaseClient.from("profiles").update({
            current_game: games[gameId].name
        }).eq("id", window.currentUser.id);

        if (error) {
            console.error("Failed to update game status:", error);
        } else {
            console.log("Successfully updated game status!");
        }
    } else {
        console.warn("Missing window.currentUser or window.supabaseClient");
    }

    window.location.href = games[gameId].href;
}


// =====================================
// GAMES LIBRARY
// =====================================

const gameGrid = document.getElementById("game-grid");
const favouritesTrack = document.getElementById("favourites-track");
const emptyFavourites = document.getElementById("empty-favourites");

// Builds one library card. Used by the Games page and by the Home
// page's Favourite Games, so both look and behave the same.
function createGameCard(gameId, index, animate) {
    const game = games[gameId];

    const card = document.createElement("article");
    card.className = "game-card";

    // Add the stagger animation
    if (animate) {
        card.style.opacity = "0"; // Start invisible
        card.style.animation = `cardFadeIn 0.5s ease forwards`;
        card.style.animationDelay = `${index * 0.15}s`; // 0.15s delay per card
    }

    card.innerHTML = `
        <div class="game-art" data-game="${gameId}" style="position: relative;">
            ${getGameArtHTML(gameId)}
            ${favouriteButtonHTML(gameId)}
        </div>

        <div class="game-info">
            <p class="game-category">${game.category}</p>
            <h3>${game.name}</h3>
            <p class="game-description">
                ${game.longDescription}
            </p>

            <div class="game-actions">
                <button class="play-button">
                    PLAY <span>→</span>
                </button>
                <button
                    class="rules-button"
                    aria-label="How to play"
                    title="How to play"
                >?</button>
            </div>
        </div>
    `;

    card.querySelector(".play-button").addEventListener(
        "click",
        () => launchGame(gameId)
    );

    card.querySelector(".rules-button").addEventListener(
        "click",
        () => openRules(gameId)
    );

    return card;
}

// Called by auth.js when the user logs in or out
window.refreshHubData = function () {
    // Force reload of data based on the new auth state
    recentlyPlayed = loadRecentlyPlayed();
    favouriteGames = loadFavourites();

    // Re-render UI
    if (typeof renderRecentlyPlayed === "function") renderRecentlyPlayed();
    if (typeof renderFavourites === "function") renderFavourites();
    if (typeof refreshFavouriteButtons === "function") refreshFavouriteButtons();
    if (typeof window.onRoomsAuthChange === "function") window.onRoomsAuthChange();
};

function renderGameLibrary() {
    gameGrid.innerHTML = "";

    Object.keys(games).forEach((gameId, index) => {
        gameGrid.appendChild(createGameCard(gameId, index, true));
    });

    drawIcons();
}


// =====================================
// HOME PAGE SECTIONS
// =====================================
//
// Every section on the Home page (Recently Played, Favourite Games, and
// any added later) shows its games as the same compact card: click it to
// launch the game, no expanding Play / Rules buttons. Those belong to the
// Games page only (createGameCard above).
//
// On desktop these sections are horizontal scrolling tracks. On phones
// style.css turns the same markup into a vertical grid, so no JS is needed.
//
// To add a new Home section:
//   1. In index.html, copy the "Favourite Games" block: a .recent-container
//      holding a .recent-track and a .show-more-button, plus an empty-state
//      paragraph.
//   2. Give it an array of game ids and call:
//          renderHomeSection(track, emptyElement, ids)
//      The scroll arrow and the hearts are handled for you.

// The compact card shared by every Home section.
function createCompactCard(gameId) {
    const game = games[gameId];

    const card = document.createElement("article");
    card.className = "recent-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `Play ${game.name}`);

    card.innerHTML = `
        <div class="recent-art" data-game="${gameId}" style="position: relative;">
            ${getGameArtHTML(gameId)}
            ${favouriteButtonHTML(gameId)}
        </div>

        <div class="recent-details">
            <h3>${game.name}</h3>
            <p>${game.description}</p>
        </div>
    `;

    card.addEventListener("click", () => {
        launchGame(gameId);
    });

    card.addEventListener("keydown", event => {
        // Enter / Space on the heart is for the heart, not the card.
        if (event.target.closest(".favourite-btn")) return;

        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            launchGame(gameId);
        }
    });

    return card;
}

// Fills one section's track with compact cards and shows its empty state
// when there is nothing to show. `keepScroll` leaves the row where the
// player had scrolled it (used when a heart is toggled).
function renderHomeSection(track, emptyElement, gameIds, keepScroll = false) {
    const scrollLeft = track.scrollLeft;
    const ids = gameIds.filter(id => games[id]);

    track.innerHTML = "";
    emptyElement.classList.toggle("hidden", ids.length > 0);

    ids.forEach(gameId => {
        track.appendChild(createCompactCard(gameId));
    });

    drawIcons();

    track.scrollLeft = keepScroll ? scrollLeft : 0;
    updateShowMoreButton();
}

function renderRecentlyPlayed() {
    renderHomeSection(recentTrack, emptyRecent, recentlyPlayed);
}

function renderFavourites() {
    renderHomeSection(favouritesTrack, emptyFavourites, favouriteGames, true);
}


// =====================================
// SHOW MORE / HORIZONTAL SCROLLING
// =====================================
//
// Works for every .recent-container on the page, so a new Home section
// needs no extra code. On phones the track is a vertical grid with no
// overflow, so the button stays hidden (and style.css hides it anyway).

function updateShowMoreButton() {
    requestAnimationFrame(() => {
        document.querySelectorAll(".recent-container").forEach(container => {
            const track = container.querySelector(".recent-track");
            const button = container.querySelector(".show-more-button");
            if (!track || !button) return;

            const hasOverflow = track.scrollWidth > track.clientWidth + 2;

            button.classList.toggle("hidden", !hasOverflow);
        });
    });
}

document.querySelectorAll(".recent-container .show-more-button").forEach(button => {
    button.addEventListener("click", () => {
        const track = button.closest(".recent-container").querySelector(".recent-track");

        const scrollAmount = track.clientWidth * 0.8;

        const atEnd =
            track.scrollLeft + track.clientWidth
            >= track.scrollWidth - 5;

        if (atEnd) {
            track.scrollTo({ left: 0, behavior: "smooth" });
        } else {
            track.scrollBy({ left: scrollAmount, behavior: "smooth" });
        }
    });
});

window.addEventListener("resize", updateShowMoreButton);


// =====================================
// RULES MODAL
// =====================================

function resetRulesTabs() {
    const modal = document.getElementById("rules-modal");
    if (!modal) return;
    const tabs = modal.querySelectorAll(".rules-tab");
    const panels = modal.querySelectorAll(".rules-tab-panel");

    tabs.forEach((tab, i) => {
        const isActive = i === 0;
        tab.classList.toggle("active", isActive);
        tab.setAttribute("aria-selected", isActive ? "true" : "false");
    });

    panels.forEach((panel, i) => {
        panel.classList.toggle("active", i === 0);
    });
}

function initRulesTabs() {
    const modal = document.getElementById("rules-modal");
    if (!modal) return;
    const tabs = modal.querySelectorAll(".rules-tab");
    const panels = modal.querySelectorAll(".rules-tab-panel");

    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            const target = tab.dataset.tab;

            tabs.forEach(t => {
                const isActive = t === tab;
                t.classList.toggle("active", isActive);
                t.setAttribute("aria-selected", isActive ? "true" : "false");
            });

            panels.forEach(p => {
                p.classList.toggle("active", p.dataset.panel === target);
            });
        });
    });
}

const unsentRulesModal = document.getElementById("unsent-rules-modal");

function openRules(gameId) {
    if (gameId === "unsent") {
        unsentRulesModal.classList.remove("hidden");
    } else {
        rulesModal.classList.remove("hidden");
        resetRulesTabs();
    }
}

function closeRules() {
    rulesModal.classList.add("hidden");
    if (unsentRulesModal) unsentRulesModal.classList.add("hidden");
}

document.getElementById("close-modal").addEventListener("click", closeRules);
if (document.getElementById("close-unsent-rules")) {
    document.getElementById("close-unsent-rules").addEventListener("click", closeRules);
}

rulesModal.addEventListener("click", event => {
    if (event.target === rulesModal) closeRules();
});
if (unsentRulesModal) {
    unsentRulesModal.addEventListener("click", event => {
        if (event.target === unsentRulesModal) closeRules();
    });
}

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        if (!rulesModal.classList.contains("hidden")) closeRules();
        if (unsentRulesModal && !unsentRulesModal.classList.contains("hidden")) closeRules();
    }
});

// UNSENT specific tab logic
const unsentModal = document.getElementById("unsent-rules-modal");
if (unsentModal) {
    const unsentTabs = unsentModal.querySelectorAll("[data-unsent-tab]");
    const unsentPanels = unsentModal.querySelectorAll("[data-unsent-panel]");

    unsentTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            const target = tab.dataset.unsentTab;

            unsentTabs.forEach(t => {
                const isActive = t === tab;
                t.classList.toggle("active", isActive);
                t.setAttribute("aria-selected", isActive ? "true" : "false");
            });

            unsentPanels.forEach(p => {
                p.classList.toggle("active", p.dataset.unsentPanel === target);
            });
        });
    });
}


// =====================================
// RIGHT-CLICK SUPPRESSION
// =====================================

// Disable the browser context menu across the entire hub.
// UX choice, not a protection mechanism — DevTools, page source,
// and browser menus all remain available.
document.addEventListener("contextmenu", event => {
    event.preventDefault();
});


// =====================================
// INITIALIZE APPLICATION
// =====================================

renderGameLibrary();
renderRecentlyPlayed();
renderFavourites();
showPage("Home");
initRulesTabs();

// =====================================
// SPLASH SCREEN TRANSITION
// =====================================

window.addEventListener("load", () => {
    const splashScreen = document.getElementById("splash-screen");

    // If the user is returning from a game, skip the splash screen entirely
    if (sessionStorage.getItem("skipSplash") === "true") {
        sessionStorage.removeItem("skipSplash");
        if (splashScreen) splashScreen.remove();
        return;
    }

    // Let the user see the pulsing logo for 1.2 seconds
    setTimeout(() => {
        const splashLogo = document.querySelector(".splash-logo");
        const targetLogo = document.querySelector(".sidebar .logo");

        if (!splashScreen) return;

        // Missing pieces: never leave the splash covering the page.
        if (!splashLogo || !targetLogo) {
            splashScreen.remove();
            return;
        }

        // MOBILE FALLBACK: on phones the sidebar becomes a bottom nav and its
        // logo is display:none, so there is nowhere for the splash logo to fly
        // to (its rect would be 0,0 and the logo would shoot into the corner).
        // Fade the splash out in place instead.
        const targetHidden =
            window.getComputedStyle(targetLogo).display === "none" ||
            targetLogo.getBoundingClientRect().width === 0;

        if (targetHidden) {
            splashLogo.style.animation = "none";
            splashLogo.style.transition = "opacity 0.35s ease, transform 0.35s ease";
            splashScreen.style.transition = "opacity 0.35s ease";

            void splashLogo.offsetWidth;

            splashLogo.style.transform = "scale(0.92)";
            splashLogo.style.opacity = "0";
            splashScreen.style.opacity = "0";

            setTimeout(() => {
                splashScreen.remove();
            }, 380);
            return;
        }

        // 1. Stop the pulse
        splashLogo.style.animation = "none";

        // 2. Measure
        const startRect = splashLogo.getBoundingClientRect();
        const targetRect = targetLogo.getBoundingClientRect();

        // 3. Calculate Centers
        const startCenterX = startRect.left + startRect.width / 2;
        const startCenterY = startRect.top + startRect.height / 2;
        const targetCenterX = targetRect.left + targetRect.width / 2;
        const targetCenterY = targetRect.top + targetRect.height / 2;

        // 4. Calculate Move & Scale
        // We subtract 7px from X to visually compensate for the letter-spacing gap on the right
        const translateX = (targetCenterX - startCenterX) - 7;
        const translateY = targetCenterY - startCenterY;

        // Scale it to the target size (slightly under, to hide pixel-perfect snapping).
        const scale = (targetRect.width / startRect.width) * 0.925;

        // 5. Hide the target
        targetLogo.style.opacity = "0";

        // 6. Animate
        splashLogo.style.transition = "transform 0.9s cubic-bezier(0.4, 0, 0.2, 1)";
        splashScreen.style.transition = "background-color 0.9s ease";

        void splashLogo.offsetWidth;

        // 7. Fire
        splashLogo.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
        splashScreen.style.backgroundColor = "transparent";

        // 8. Cleanup with the crossfade
        splashLogo.addEventListener("transitionend", function onEnd(e) {
            if (e.propertyName !== "transform") return;
            splashLogo.removeEventListener("transitionend", onEnd);

            // Fast 0.15s crossfade at the end
            splashLogo.style.transition = "opacity 0.15s ease";
            targetLogo.style.transition = "opacity 0.15s ease";

            splashLogo.style.opacity = "0";
            targetLogo.style.opacity = "1";

            setTimeout(() => {
                splashScreen.remove();
            }, 150);
        });
    }, 1200);
});

// =====================================
// CHANGELOG MODAL
// =====================================

const versionBadge = document.getElementById("version-badge");
const versionNumberEl = document.getElementById("version-number");
const changelogModal = document.getElementById("changelog-modal");
const closeChangelog = document.getElementById("close-changelog");

// --- Changelog "seen" tracking --------------------------------
// The badge pulses green until the player opens the changelog
// for the current version. When you bump the version string in
// the HTML, the pulse re-appears automatically.

const CHANGELOG_SEEN_KEY = "arcadeChangelogSeen";

function getCurrentVersion() {
    return versionNumberEl ? versionNumberEl.textContent.trim() : null;
}

function hasUnseenChangelog() {
    const current = getCurrentVersion();
    if (!current) return false;

    let seen = null;
    try {
        seen = localStorage.getItem(CHANGELOG_SEEN_KEY);
    } catch {
        return true;
    }
    return seen !== current;
}

function markChangelogSeen() {
    const current = getCurrentVersion();
    if (!current) return;

    try {
        localStorage.setItem(CHANGELOG_SEEN_KEY, current);
    } catch (error) {
        console.error("Could not save changelog state:", error);
    }

    if (versionBadge) versionBadge.classList.remove("has-update");

    // Let the mobile sheet (auth.js) drop its "new" highlight too.
    document.dispatchEvent(new CustomEvent("changelog-seen"));
}

if (versionBadge) {
    versionBadge.classList.toggle("has-update", hasUnseenChangelog());
}

if (versionBadge && changelogModal) {
    versionBadge.addEventListener("click", () => {
        changelogModal.classList.remove("hidden");
        markChangelogSeen();
    });
}

if (closeChangelog && changelogModal) {
    closeChangelog.addEventListener("click", () => {
        changelogModal.classList.add("hidden");
    });
}

if (changelogModal) {
    changelogModal.addEventListener("click", (event) => {
        if (event.target === changelogModal) {
            changelogModal.classList.add("hidden");
        }
    });
}

// =====================================
// SERVER PING MONITOR
// =====================================

const PING_INTERVAL_MS = 10000;   // probe every 10 s
const PING_TIMEOUT_MS  = 3000;    // give up after 3 s

const pingDot = document.getElementById("ping-dot");
let pingIntervalHandle = null;
let pingInFlight = false;

function pingQuality(ms) {
    if (ms === null) return "unknown";
    if (ms < 80)  return "good";
    if (ms < 160) return "ok";
    return "bad";
}

function renderPing(ms) {
    if (!pingDot) return;
    pingDot.dataset.quality = pingQuality(ms);

    const value = pingDot.querySelector(".ping-badge-value");
    if (value) {
        value.textContent = ms === null ? "— ms" : `${ms} ms`;
    }
}

async function probePing() {
    if (pingInFlight || document.hidden || !pingDot) return;
    pingInFlight = true;

    const ctrl  = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PING_TIMEOUT_MS);
    const t0    = performance.now();

    try {
        await fetch("/", {
            method: "HEAD",
            cache: "no-store",
            signal: ctrl.signal,
        });
        renderPing(Math.round(performance.now() - t0));
    } catch {
        renderPing(null);
    } finally {
        clearTimeout(timer);
        pingInFlight = false;
    }
}

function startPingMonitor() {
    if (pingIntervalHandle || !pingDot) return;
    renderPing(null);
    probePing();
    pingIntervalHandle = setInterval(probePing, PING_INTERVAL_MS);
}

// Refresh immediately when the user returns to the tab
document.addEventListener("visibilitychange", () => {
    if (!document.hidden) probePing();
});

startPingMonitor();

// =====================================
// SHARE BUTTON
// =====================================
const shareBtn = document.getElementById("share-btn");
if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(window.location.origin);
            if (typeof window.showHubToast === "function") {
                window.showHubToast("Link copied to clipboard!", true);
            } else {
                alert("Link copied to clipboard!");
            }
        } catch (err) {
            console.error("Failed to copy link:", err);
        }
    });
}

// =====================================
// NOTIFICATION CENTER
// =====================================

const notifBell = document.getElementById("notification-bell");
const notifDropdown = document.getElementById("notification-dropdown");
const notifBadge = document.getElementById("notification-badge");
const notifList = document.getElementById("notification-list");
const markAllReadBtn = document.getElementById("mark-all-read");

let currentNotifications = [];

// Toggle dropdown
notifBell.addEventListener("click", (e) => {
    e.stopPropagation();
    notifDropdown.classList.toggle("hidden");
});

// Close dropdown when clicking outside
document.addEventListener("click", (e) => {
    if (!notifDropdown.classList.contains("hidden") && !notifDropdown.contains(e.target)) {
        notifDropdown.classList.add("hidden");
    }
});

// Fetch notifications
async function loadNotifications() {
    if (!window.currentUser || !window.supabaseClient) return;

    try {
        const { data, error } = await window.supabaseClient
            .from("notifications")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(20);

        if (error) throw error;

        currentNotifications = data || [];
        renderNotifications();

    } catch (err) {
        console.error("Failed to load notifications:", err.message, err.details, err.hint);
    }
}

function renderNotifications() {
    const unreadCount = currentNotifications.filter(n => !n.is_read).length;

    // Update Badge
    if (unreadCount > 0) {
        notifBadge.textContent = unreadCount;
        notifBadge.classList.remove("hidden");
    } else {
        notifBadge.classList.add("hidden");
    }

    // Render List
    if (currentNotifications.length === 0) {
        notifList.innerHTML = `<p class="empty-notifications">No new notifications.</p>`;
        return;
    }

    notifList.innerHTML = currentNotifications.map(notif => {
        const date = new Date(notif.created_at).toLocaleDateString();
        return `
            <div class="notification-item ${notif.is_read ? '' : 'unread'}">
                <div>
                    <strong>${notif.type.replace('_', ' ').toUpperCase()}</strong><br>
                    ${notif.message}
                    <span class="notification-time">${date}</span>
                </div>
            </div>
        `;
    }).join("");
}

// Mark all as read
markAllReadBtn.addEventListener("click", async () => {
    if (!window.currentUser || !window.supabaseClient) return;

    const unreadIds = currentNotifications.filter(n => !n.is_read).map(n => n.id);
    if (unreadIds.length === 0) return;

    try {
        await window.supabaseClient
            .from("notifications")
            .update({ is_read: true })
            .in("id", unreadIds);

        loadNotifications(); // Refresh
    } catch (err) {
        console.error("Failed to mark as read:", err);
    }
});

// Call this when the user logs in (add it to your auth initialization)
window.loadNotifications = loadNotifications;

// =====================================
// ROOMS PAGE LOGIC
// Frontend only. Everything goes through Supabase RPCs:
// create_room, join_room, leave_room, list_open_rooms, get_my_room,
// set_room_game, kick_member, launch_game.
// Every user-controlled string (usernames, codes) is written with
// textContent, never innerHTML, so it cannot inject markup.
// =====================================
(function () {
    const POLL_MS = 2000;

    // Player-count rules per game. Keys match the values stored in the DB.
    const GAME_RULES = {
        numera: { label: "NUMERA", min: 2, max: 2, rule: "exactly 2 players" },
        unsent: { label: "UNSENT", min: 1, max: 1, rule: "to be played solo (1 player)" }
    };

    // Statuses that mean the host has already launched the game.
    const LAUNCHED_STATUSES = ["in_game", "playing", "launched", "started", "active"];

    const $ = id => document.getElementById(id);

    const els = {
        browse: $("rooms-browse"),
        lobby: $("rooms-lobby"),
        list: $("active-rooms-list"),
        createBtn: $("create-room-btn"),
        publicToggle: $("create-room-public"),
        refreshBtn: $("refresh-rooms-btn"),
        joinForm: $("join-code-form"),
        joinInput: $("join-code-input"),
        joinBtn: $("join-code-btn"),
        code: $("lobby-code"),
        visibility: $("lobby-visibility"),
        copyBtn: $("copy-code-btn"),
        leaveBtn: $("leave-room-btn"),
        leaveText: $("leave-room-text"),
        deleteBtn: $("delete-room-btn"),
        togglePublicBtn: $("toggle-public-btn"),
        togglePublicText: $("toggle-public-text"),
        count: $("lobby-count"),
        players: $("lobby-players"),
        gameSelect: $("lobby-game-select"),
        hostNote: $("lobby-host-note"),
        waitNote: $("lobby-wait-note"),
        warning: $("lobby-warning"),
        warningText: $("lobby-warning-text"),
        launchBtn: $("launch-game-btn")
    };

    // Nothing to wire up if the Rooms markup is missing.
    if (!els.browse || !els.lobby) return;

    // ---------- State ----------
    let currentRoom = null;      // last normalised room from get_my_room()
    let pollHandle = null;
    let pollInFlight = false;
    let renderSignature = "";
    let gameChangePending = false;
    let launching = false;
    let busy = false;            // blocks double-clicks on create/join/leave

    // ---------- Helpers ----------
    function toast(message, ok) {
        if (typeof window.showHubToast === "function") {
            window.showHubToast(message, !!ok);
        } else {
            alert(message);
        }
    }

    function errMessage(err, fallback) {
        return (err && err.message) ? err.message : fallback;
    }

    async function rpc(name, args) {
        if (!window.supabaseClient) throw new Error("Not connected to the server.");
        const { data, error } = await window.supabaseClient.rpc(name, args);
        if (error) throw error;
        return data;
    }

    function requireLogin(action) {
        if (window.currentUser) return true;
        toast(`You must be logged in to ${action}.`, false);
        return false;
    }

    function makeEl(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function icon(name) {
        const i = document.createElement("i");
        i.setAttribute("data-lucide", name);
        return i;
    }

    function redraw() {
        if (window.lucide && typeof window.lucide.createIcons === "function") {
            window.lucide.createIcons();
        }
    }

    function gameLabel(gameId) {
        const id = String(gameId || "").toLowerCase();
        if (GAME_RULES[id]) return GAME_RULES[id].label;
        return id ? id.toUpperCase() : "UNKNOWN";
    }

    // ---------- Normalisers (tolerant of slightly different RPC shapes) ----------
    function normalizeMyRoom(raw) {
        if (Array.isArray(raw)) raw = raw[0];
        if (!raw || typeof raw !== "object") return null;

        const room = (raw.room && typeof raw.room === "object") ? raw.room : raw;
        const id = room.id || raw.room_id || null;
        if (!id) return null;

        const rawMembers = raw.members || room.members || [];
        const members = (Array.isArray(rawMembers) ? rawMembers : []).map(m => ({
            id: m.user_id || m.id || null,
            username: String(
                m.username || m.display_name ||
                (m.profiles && m.profiles.username) || "Player"
            )
        }));

        const publicFlag = room.is_public ?? room.public ?? raw.is_public;

        return {
            id,
            code: String(room.room_code || room.code || raw.room_code || raw.code || ""),
            game: String(room.game_id || room.game || raw.game_id || raw.game || "numera").toLowerCase(),
            isPublic: publicFlag === undefined ? true : !!publicFlag,
            status: String(room.status || raw.status || "").toLowerCase(),
            sessionId: raw.session_id || raw.sessionId || room.session_id || room.sessionId || null,
            hostId: raw.host_id || room.host_id || null,
            members
        };
    }

    function normalizeOpenRoom(r) {
        const memberCount = r.member_count ?? r.members_count ?? r.player_count ??
            (Array.isArray(r.members) ? r.members.length : null);
        return {
            code: String(r.room_code || r.code || ""),
            host: String(
                r.host_username || r.host_name || r.username ||
                (r.profiles && r.profiles.username) || "Unknown"
            ),
            game: String(r.game_id || r.game || "numera").toLowerCase(),
            memberCount
        };
    }

    // ---------- View switching ----------
    function showBrowse() {
        els.lobby.classList.add("hidden");
        els.browse.classList.remove("hidden");
    }

    function showLobbyView() {
        els.browse.classList.add("hidden");
        els.lobby.classList.remove("hidden");
    }

    // ---------- Public room list ----------
    function messageRow(text) {
        els.list.replaceChildren(makeEl("p", "admin-empty", text));
    }

    function buildRoomCard(room) {
        const card = makeEl("div", "room-card");

        const info = makeEl("div", "room-card-info");
        info.appendChild(makeEl("div", "room-code", room.code || "------"));
        info.appendChild(makeEl("div", "room-host", `Host: ${room.host}`));

        const meta = makeEl("div", "room-meta");
        meta.appendChild(makeEl("span", "room-chip is-accent", gameLabel(room.game)));
        if (room.memberCount !== null && room.memberCount !== undefined) {
            const rule = GAME_RULES[room.game];
            const cap = rule ? `/${rule.max}` : "";
            meta.appendChild(makeEl("span", "room-chip", `${room.memberCount}${cap} players`));
        }
        info.appendChild(meta);

        const joinBtn = makeEl("button", "rooms-btn rooms-btn-primary", "JOIN");
        joinBtn.type = "button";
        joinBtn.addEventListener("click", () => joinByCode(room.code));

        card.appendChild(info);
        card.appendChild(joinBtn);
        return card;
    }

    async function refreshList() {
        if (!window.supabaseClient) {
            messageRow("Server connection unavailable.");
            return;
        }

        els.refreshBtn.classList.add("is-spinning");
        try {
            const data = await rpc("list_open_rooms");
            const rooms = (Array.isArray(data) ? data : []).map(normalizeOpenRoom).filter(r => r.code);

            if (rooms.length === 0) {
                messageRow("No open rooms right now. Create one!");
            } else {
                els.list.replaceChildren(...rooms.map(buildRoomCard));
            }
        } catch (err) {
            console.error("list_open_rooms failed:", err);
            messageRow("Could not load rooms. Try refreshing.");
        } finally {
            els.refreshBtn.classList.remove("is-spinning");
        }
    }

    // ---------- Lobby rendering ----------
    function isHost(room) {
        return !!(window.currentUser && room.hostId && room.hostId === window.currentUser.id);
    }

    function evaluatePlayerCount(room) {
        const rule = GAME_RULES[room.game];
        const n = room.members.length;
        if (!rule) return { ok: true, message: "" };

        if (n < rule.min) {
            const missing = rule.min - n;
            return {
                ok: false,
                message: `${rule.label} needs ${rule.rule}. Waiting for ${missing} more player${missing === 1 ? "" : "s"}.`
            };
        }
        if (n > rule.max) {
            const extra = n - rule.max;
            return {
                ok: false,
                message: `${rule.label} needs ${rule.rule}. Too many players: remove ${extra} or pick another game.`
            };
        }
        return { ok: true, message: "" };
    }

    function buildPlayerRow(member, room, hostView) {
        const row = makeEl("li", "lobby-player");
        const isMe = window.currentUser && member.id === window.currentUser.id;
        const memberIsHost = member.id && member.id === room.hostId;
        if (isMe) row.classList.add("is-me");

        const initial = (member.username.trim().charAt(0) || "?").toUpperCase();
        row.appendChild(makeEl("div", "lobby-avatar", initial));
        row.appendChild(makeEl("span", "lobby-player-name", member.username));

        if (memberIsHost) row.appendChild(makeEl("span", "lobby-tag host", "HOST"));
        if (isMe) row.appendChild(makeEl("span", "lobby-tag you", "YOU"));

        if (hostView && !isMe && member.id) {
            const kick = makeEl("button", "lobby-kick-btn");
            kick.type = "button";
            kick.title = "Kick player";
            kick.setAttribute("aria-label", `Kick ${member.username}`);
            kick.appendChild(icon("user-x"));
            kick.addEventListener("click", () => kickMember(member.id));
            row.appendChild(kick);
        }
        return row;
    }

    function renderLobby(room) {
        const hostView = isHost(room);
        const check = evaluatePlayerCount(room);

        // Skip DOM work when nothing changed, so polling never steals focus
        // from the game selector or flickers the list.
        const signature = JSON.stringify([
            room.id, room.code, room.game, room.isPublic, room.status, hostView,
            launching, room.members.map(m => [m.id, m.username])
        ]);
        if (signature === renderSignature) return;
        renderSignature = signature;

        els.code.textContent = room.code || "------";
        els.visibility.textContent = room.isPublic ? "PUBLIC" : "PRIVATE";
        els.count.textContent = String(room.members.length);

        els.players.replaceChildren(...room.members.map(m => buildPlayerRow(m, room, hostView)));

        if (!gameChangePending) els.gameSelect.value = room.game;
        els.gameSelect.disabled = !hostView;

        els.warning.classList.toggle("hidden", check.ok);
        els.warningText.textContent = check.message;

        // Host-only controls: launch, visibility toggle, delete.
        els.launchBtn.classList.toggle("hidden", !hostView);
        els.launchBtn.disabled = !(hostView && check.ok) || launching;
        els.hostNote.classList.toggle("hidden", hostView);
        els.waitNote.classList.toggle("hidden", hostView);

        els.togglePublicBtn.classList.toggle("hidden", !hostView);
        els.togglePublicText.textContent = room.isPublic ? "MAKE PRIVATE" : "MAKE PUBLIC";

        els.deleteBtn.classList.toggle("hidden", !hostView);
        els.leaveText.textContent = hostView ? "LEAVE (KEEP ROOM)" : "LEAVE";

        // Swap the lock icon to match the action the button will perform.
        const toggleIcon = els.togglePublicBtn.querySelector("[data-lucide], svg");
        if (toggleIcon) {
            const fresh = icon(room.isPublic ? "lock" : "globe");
            toggleIcon.replaceWith(fresh);
        }

        redraw();
    }

    // ---------- Polling ----------
    function stopPolling() {
        if (pollHandle) clearInterval(pollHandle);
        pollHandle = null;
    }

    function startPolling() {
        stopPolling();
        pollHandle = setInterval(pollTick, POLL_MS);
    }

    async function fetchMyRoom() {
        const data = await rpc("get_my_room");
        return normalizeMyRoom(data);
    }

    function leaveToBrowse(message) {
        stopPolling();
        currentRoom = null;
        renderSignature = "";
        launching = false;
        gameChangePending = false;
        showBrowse();
        refreshList();
        if (message) toast(message, false);
    }

    function redirectToSession(room, sessionId) {
        stopPolling();

        const href = (typeof games !== "undefined" && games[room.game] && games[room.game].href)
            ? games[room.game].href
            : "Numera/numera.html";

        // Same hand-off launchGame() does, so the game page can authenticate.
        if (window.authToken) {
            try { sessionStorage.setItem("arcadeAuthToken", window.authToken); } catch (e) { /* ignore */ }
        }

        window.location.href = `${href}?session=${encodeURIComponent(sessionId)}`;
    }

    async function pollTick() {
        if (pollInFlight || document.hidden || !window.currentUser) return;
        pollInFlight = true;

        try {
            const room = await fetchMyRoom();

            if (!room) {
                // Left elsewhere, kicked, or the room closed.
                if (currentRoom) leaveToBrowse("You are no longer in this room.");
                return;
            }

            currentRoom = room;

            // Non-hosts follow the host into the game once it launches.
            if (!isHost(room) && room.sessionId && LAUNCHED_STATUSES.includes(room.status)) {
                redirectToSession(room, room.sessionId);
                return;
            }

            renderLobby(room);
        } catch (err) {
            console.warn("get_my_room poll failed:", err);
        } finally {
            pollInFlight = false;
        }
    }

    function enterLobby(room) {
        currentRoom = room;
        renderSignature = "";
        showLobbyView();
        renderLobby(room);
        startPolling();
    }

    // ---------- Actions ----------
    async function createRoom() {
        if (busy || !requireLogin("create a room")) return;
        busy = true;
        els.createBtn.disabled = true;

        try {
            await rpc("create_room", { p_public: !!els.publicToggle.checked });
            const room = await fetchMyRoom();
            if (!room) throw new Error("Room was created but could not be loaded.");
            enterLobby(room);
        } catch (err) {
            console.error("create_room failed:", err);
            toast(errMessage(err, "Failed to create room."), false);
        } finally {
            busy = false;
            els.createBtn.disabled = false;
        }
    }

    async function joinByCode(rawCode) {
        const code = String(rawCode || "").trim().toUpperCase();
        if (!code) {
            toast("Enter a room code first.", false);
            return;
        }
        if (busy || !requireLogin("join a room")) return;
        busy = true;
        els.joinBtn.disabled = true;

        try {
            await rpc("join_room", { p_code: code });
            const room = await fetchMyRoom();
            if (!room) throw new Error("Joined, but the room could not be loaded.");
            els.joinInput.value = "";
            enterLobby(room);
        } catch (err) {
            console.error("join_room failed:", err);
            toast(errMessage(err, "Could not join that room."), false);
            refreshList();
        } finally {
            busy = false;
            els.joinBtn.disabled = false;
        }
    }

    async function leaveRoom() {
        if (busy) return;
        busy = true;
        els.leaveBtn.disabled = true;

        try {
            await rpc("leave_room");
            leaveToBrowse();
        } catch (err) {
            console.error("leave_room failed:", err);
            toast(errMessage(err, "Could not leave the room."), false);
        } finally {
            busy = false;
            els.leaveBtn.disabled = false;
        }
    }

    async function togglePublic() {
        if (busy || !currentRoom || !isHost(currentRoom)) return;
        busy = true;
        els.togglePublicBtn.disabled = true;

        const makePublic = !currentRoom.isPublic;

        try {
            await rpc("set_room_public", { p_room: currentRoom.id, p_public: makePublic });
            currentRoom.isPublic = makePublic;
            renderSignature = "";
            renderLobby(currentRoom);
            toast(makePublic ? "Room is now public." : "Room is now private.", true);
        } catch (err) {
            console.error("set_room_public failed:", err);
            toast(errMessage(err, "Could not change room visibility."), false);
        } finally {
            busy = false;
            els.togglePublicBtn.disabled = false;
        }
    }

    // 1. Open the custom modal instead of the native confirm
    function deleteRoom() {
        if (busy || !currentRoom || !isHost(currentRoom)) return;
        document.getElementById("delete-room-modal").classList.remove("hidden");
    }

    // 2. Wire up the modal buttons
    document.getElementById("cancel-delete-btn")?.addEventListener("click", () => {
        document.getElementById("delete-room-modal").classList.add("hidden");
    });

    document.getElementById("confirm-delete-btn")?.addEventListener("click", async () => {
        document.getElementById("delete-room-modal").classList.add("hidden");

        if (busy || !currentRoom || !isHost(currentRoom)) return;
        busy = true;
        els.deleteBtn.disabled = true;

        try {
            await rpc("delete_room", { p_room: currentRoom.id });
            leaveToBrowse();
            toast("Room deleted.", true);
        } catch (err) {
            console.error("delete_room failed:", err);
            toast(errMessage(err, "Could not delete the room."), false);
        } finally {
            busy = false;
            els.deleteBtn.disabled = false;
        }
    });

    async function changeGame() {
        if (!currentRoom || !isHost(currentRoom)) return;
        const wanted = els.gameSelect.value;
        if (wanted === currentRoom.game) return;

        gameChangePending = true;
        els.gameSelect.disabled = true;

        try {
            await rpc("set_room_game", { p_room: currentRoom.id, p_game: wanted });
            currentRoom.game = wanted;
        } catch (err) {
            console.error("set_room_game failed:", err);
            toast(errMessage(err, "Could not change the game."), false);
            els.gameSelect.value = currentRoom.game;
        } finally {
            gameChangePending = false;
            renderSignature = "";
            pollTick();
        }
    }

    async function kickMember(userId) {
        if (!currentRoom || !isHost(currentRoom)) return;

        try {
            await rpc("kick_member", { p_room: currentRoom.id, p_user: userId });
            pollTick();
        } catch (err) {
            console.error("kick_member failed:", err);
            toast(errMessage(err, "Could not kick that player."), false);
        }
    }

    async function launchRoomGame() {
        if (launching || !currentRoom || !isHost(currentRoom)) return;
        if (!evaluatePlayerCount(currentRoom).ok) return;

        launching = true;
        els.launchBtn.disabled = true;
        const room = currentRoom;

        try {
            const data = await rpc("launch_game", { p_room: room.id });
            const first = Array.isArray(data) ? data[0] : data;
            const sessionId = (first && typeof first === "object")
                ? (first.sessionId || first.session_id || first.id)
                : first;

            if (!sessionId) throw new Error("The server did not return a session.");
            redirectToSession(room, sessionId);
        } catch (err) {
            console.error("launch_game failed:", err);
            toast(errMessage(err, "Could not launch the game."), false);
            launching = false;
            renderSignature = "";
            renderLobby(room);
        }
    }

    async function copyCode() {
        if (!currentRoom || !currentRoom.code) return;
        try {
            await navigator.clipboard.writeText(currentRoom.code);
            toast("Room code copied!", true);
        } catch (err) {
            toast("Could not copy the code.", false);
        }
    }

    // ---------- Wiring ----------
    els.createBtn.addEventListener("click", createRoom);
    els.refreshBtn.addEventListener("click", refreshList);
    els.leaveBtn.addEventListener("click", leaveRoom);
    els.deleteBtn.addEventListener("click", deleteRoom);
    els.togglePublicBtn.addEventListener("click", togglePublic);
    els.copyBtn.addEventListener("click", copyCode);
    els.launchBtn.addEventListener("click", launchRoomGame);
    els.gameSelect.addEventListener("change", changeGame);

    els.joinForm.addEventListener("submit", event => {
        event.preventDefault();
        joinByCode(els.joinInput.value);
    });

    els.joinInput.addEventListener("input", () => {
        els.joinInput.value = els.joinInput.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    });

    // Refresh straight away when the player returns to the tab.
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && currentRoom) pollTick();
    });

    // showPage("Rooms") in the navigation calls this. If the player is already
    // in a room (even after a page reload) they land back in the lobby.
    window.loadActiveRooms = async function () {
        if (window.currentUser && window.supabaseClient) {
            try {
                const room = await fetchMyRoom();
                if (room) {
                    enterLobby(room);
                    return;
                }
            } catch (err) {
                console.warn("get_my_room failed:", err);
            }
        }

        if (currentRoom) leaveToBrowse();
        showBrowse();
        refreshList();
    };

    // Called by the auth code on login/logout (see window.refreshHubData).
    window.onRoomsAuthChange = function () {
        if (!window.currentUser) {
            stopPolling();
            currentRoom = null;
            renderSignature = "";
            showBrowse();
        }
    };
})();
document.getElementById("delete-room-modal")?.addEventListener("click", (event) => {
    if (event.target.id === "delete-room-modal") {
        document.getElementById("delete-room-modal").classList.add("hidden");
    }
});

// =====================================
// SERVICE WORKER (PWA)
// =====================================
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch(error => {
            console.error("Service worker registration failed:", error);
        });
    });
}