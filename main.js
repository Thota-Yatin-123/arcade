    // =====================================
    // ARCADE — HUB APPLICATION
    // =====================================


    // GAME INFORMATION

    const games = {
        numera: {
            name: "NUMERA",
            description: "Strategy · Card game",
            symbol: "∑",
            category: "STRATEGY · CARD GAME",
            href: "Numera/numera.html"
        }
    };


    // =====================================
    // PAGE ELEMENTS
    // =====================================

    const homePage = document.getElementById("home-page");
    const libraryPage = document.getElementById("library-page");
    const otherPage = document.getElementById("other-page");

    const pageTitle = document.getElementById("page-title");
    const otherTitle = document.getElementById("other-title");

    const recentTrack = document.getElementById("recent-track");
    const showMoreButton = document.getElementById("show-more-button");
    const emptyRecent = document.getElementById("empty-recent");

    const rulesModal = document.getElementById("rules-modal");

    const navItems = document.querySelectorAll(".nav-item");


    // =====================================
    // RECENTLY PLAYED STORAGE
    // =====================================

    function loadRecentlyPlayed() {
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
    // NAVIGATION
    // =====================================

    function showPage(page) {
        homePage.classList.add("hidden");
        libraryPage.classList.add("hidden");
        otherPage.classList.add("hidden");

        if (page === "Home") {
            homePage.classList.remove("hidden");
            pageTitle.textContent = "Home";
        } else if (page === "Games") {
            libraryPage.classList.remove("hidden");
            pageTitle.textContent = "Game Library";
        } else {
            otherPage.classList.remove("hidden");
            pageTitle.textContent = page;
            otherTitle.textContent = page;
        }

        navItems.forEach(item => {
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
            showPage(item.dataset.page);
        });
    });


    // =====================================
    // GAME LAUNCHING
    // =====================================

    function launchGame(gameId) {
        if (!games[gameId]) return;

        addToRecentlyPlayed(gameId);

        window.location.href = games[gameId].href;
    }


    // =====================================
    // GAMES LIBRARY
    // =====================================

    const gameGrid = document.getElementById("game-grid");

    function renderGameLibrary() {
        gameGrid.innerHTML = "";

        // Add `index` to the loop parameters
        Object.entries(games).forEach(([gameId, game], index) => {
            const card = document.createElement("article");
            card.className = "game-card";

            // Add the stagger animation
            card.style.opacity = "0"; // Start invisible
            card.style.animation = `cardFadeIn 0.5s ease forwards`;
            card.style.animationDelay = `${index * 0.15}s`; // 0.15s delay per card

            card.innerHTML = `
                <div class="game-art">
                    <div class="math-symbol symbol-one">+</div>
                    <div class="math-symbol symbol-two">×</div>
                    <div class="math-symbol symbol-three">÷</div>
                    <div class="math-symbol symbol-four">−</div>

                    <div class="numera-logo">
                        NUM<span>∑</span>RA
                    </div>

                    <p class="art-subtitle">
                        THE ART OF MATHEMATICAL WARFARE
                    </p>
                </div>

                <div class="game-info">
                    <p class="game-category">${game.category}</p>
                    <h3>${game.name}</h3>
                    <p class="game-description">
                        Turn mathematics into your greatest weapon.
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
                openRules
            );

            gameGrid.appendChild(card);
        });
    }


    // =====================================
    // RECENTLY PLAYED DISPLAY
    // =====================================

    function renderRecentlyPlayed() {
        recentTrack.innerHTML = "";

        if (recentlyPlayed.length === 0) {
            emptyRecent.classList.remove("hidden");
            showMoreButton.classList.add("hidden");
            return;
        }

        emptyRecent.classList.add("hidden");

        recentlyPlayed.forEach(gameId => {
            const game = games[gameId];
            if (!game) return;

            const card = document.createElement("article");
            card.className = "recent-card";
            card.tabIndex = 0;
            card.setAttribute("role", "button");
            card.setAttribute("aria-label", `Play ${game.name}`);

            card.innerHTML = `
                <div class="recent-art">
                <div class="math-symbol symbol-one">+</div>
                <div class="math-symbol symbol-two">×</div>
                <div class="math-symbol symbol-three">÷</div>
                <div class="math-symbol symbol-four">−</div>

                <div class="numera-logo">
                    NUM<span>∑</span>RA
                </div>
                <p class="art-subtitle">
                    THE ART OF MATHEMATICAL WARFARE
                </p>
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
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    launchGame(gameId);
                }
            });

            recentTrack.appendChild(card);
        });

        recentTrack.scrollLeft = 0;
        updateShowMoreButton();
    }


    // =====================================
    // SHOW MORE / HORIZONTAL SCROLLING
    // =====================================

    function updateShowMoreButton() {
        requestAnimationFrame(() => {
            const hasOverflow =
                recentTrack.scrollWidth > recentTrack.clientWidth + 2;

            showMoreButton.classList.toggle("hidden", !hasOverflow);
        });
    }

    showMoreButton.addEventListener("click", () => {
        const scrollAmount = recentTrack.clientWidth * 0.8;

        const atEnd =
            recentTrack.scrollLeft + recentTrack.clientWidth
            >= recentTrack.scrollWidth - 5;

        if (atEnd) {
            recentTrack.scrollTo({ left: 0, behavior: "smooth" });
        } else {
            recentTrack.scrollBy({ left: scrollAmount, behavior: "smooth" });
        }
    });

    window.addEventListener("resize", updateShowMoreButton);


    // =====================================
    // RULES MODAL
    // =====================================

    function resetRulesTabs() {
        const tabs = document.querySelectorAll(".rules-tab");
        const panels = document.querySelectorAll(".rules-tab-panel");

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
        const tabs = document.querySelectorAll(".rules-tab");
        const panels = document.querySelectorAll(".rules-tab-panel");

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

    function openRules() {
        rulesModal.classList.remove("hidden");
        resetRulesTabs();
    }

    function closeRules() {
        rulesModal.classList.add("hidden");
    }

    document.getElementById("close-modal").addEventListener(
        "click",
        closeRules
    );

    rulesModal.addEventListener("click", event => {
        if (event.target === rulesModal) {
            closeRules();
        }
    });

    document.addEventListener("keydown", event => {
        if (
            event.key === "Escape" &&
            !rulesModal.classList.contains("hidden")
        ) {
            closeRules();
        }
    });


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

        if (!splashScreen || !splashLogo || !targetLogo) return;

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
            // We subtract 10px from X to visually compensate for the letter-spacing gap on the right
            const translateX = (targetCenterX - startCenterX) - 7; 
            const translateY = targetCenterY - startCenterY;
            
            // We scale it to EXACTLY the target size, then multiply by 0.6 to make it 
            // shrink even smaller at the end, hiding any pixel-perfect snapping.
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