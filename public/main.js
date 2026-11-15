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
        description: "Mystery · Detective",
        longDescription: "Search a cloned hard drive to solve a suspicious death.",
        symbol: "⌕",
        category: "MYSTERY · FORENSIC",
        href: "Unsent/unsent.html"
    }
    };


    // =====================================
    // DYNAMIC GAME ART
    // =====================================
    function getGameArtHTML(gameId) {
        if (gameId === "unsent") {
            return `
                <div style="position: absolute; inset: 0; background: #09090b; display: flex; justify-content: center; align-items: center; overflow: hidden;">
                    
                    <!-- Ambient Background Glow -->
                    <div style="position: absolute; width: 200%; height: 200%; background: radial-gradient(circle at center, rgba(59,130,246,0.1) 0%, transparent 60%); pointer-events: none;"></div>

                    <!-- Sleek Dark Monitor Bezel -->
                    <div style="position: relative; width: 80%; height: 75%; background: #18181b; border: 1px solid #27272a; border-radius: 8px; box-shadow: 0 20px 40px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.05); display: flex; justify-content: center; align-items: center; padding: 8px; transform: scale(0.95);">
                        
                        <!-- Monitor Stand (fake, just to give it weight) -->
                        <div style="position: absolute; bottom: -20px; width: 60px; height: 20px; background: #18181b; border: 1px solid #27272a; border-bottom: none; border-radius: 0 0 8px 8px; box-shadow: inset 0 -2px 5px rgba(0,0,0,0.5);"></div>
                        <div style="position: absolute; bottom: -30px; width: 120px; height: 10px; background: #18181b; border: 1px solid #27272a; border-radius: 4px;"></div>

                        <!-- The Screen -->
                        <div style="position: relative; width: 100%; height: 100%; background: #000000; border-radius: 4px; overflow: hidden; display: flex; flex-direction: column; padding: 20px;">
                            
                            <!-- Screen Scanlines -->
                            <div style="position: absolute; inset: 0; background: repeating-linear-gradient(0deg, rgba(0,0,0,0.3), rgba(0,0,0,0.3) 1px, transparent 1px, transparent 3px); pointer-events: none; z-index: 2;"></div>
                            
                            <!-- Screen Glow -->
                            <div style="position: absolute; inset: 0; background: radial-gradient(circle at 50% 50%, rgba(59,130,246,0.15) 0%, transparent 80%); pointer-events: none; z-index: 3;"></div>

                            <!-- Terminal Header -->
                            <div style="z-index: 4; font-family: monospace; color: #3b82f6; font-size: 9px; opacity: 0.7; display: flex; justify-content: space-between; margin-bottom: 20px;">
                                <span>SYS.OVERRIDE // ACTIVE</span>
                                <span>OCT 24, 2026</span>
                            </div>
                            
                            <!-- Main Title -->
                            <div style="z-index: 4; font-family: 'Courier New', monospace; color: #ffffff; font-size: 28px; font-weight: 900; letter-spacing: 4px; margin: auto; text-shadow: 0 0 15px rgba(59,130,246,0.6);">
                                UNSENT
                            </div>
                            
                            <!-- Subtitle / Status -->
                            <div style="z-index: 4; font-family: monospace; color: #ef4444; font-size: 10px; letter-spacing: 1px; text-align: center; margin-top: 5px; margin-bottom: auto; opacity: 0.8;">
                                [ UNAUTHORIZED ACCESS DETECTED ]
                            </div>
                        </div>
                    </div>

                    <!-- Realistic Yellow Sticky Note -->
                    <!-- Placed on the top right, overlapping the bezel -->
                    <div style="position: absolute; top: 10%; right: 8%; width: 95px; height: 95px; background: #fef08a; padding: 10px; transform: rotate(4deg); box-shadow: 2px 4px 10px rgba(0,0,0,0.5), inset 0 0 20px rgba(0,0,0,0.05); z-index: 10; display: flex; flex-direction: column; justify-content: center; align-items: center; border-radius: 1px;">
                        
                        <!-- Tape piece -->
                        <div style="position: absolute; top: -8px; left: 50%; transform: translateX(-50%) rotate(-2deg); width: 40px; height: 16px; background: rgba(255,255,255,0.4); box-shadow: 0 1px 2px rgba(0,0,0,0.1);"></div>

                        <div style="font-family: 'Courier New', monospace; color: #422006; font-size: 10px; font-weight: bold; letter-spacing: 0.5px; text-align: center; line-height: 1.2;">
                            EVIDENCE<br>
                            <span style="font-size: 8px; opacity: 0.7;">CLASSIFIED</span>
                        </div>
                        
                        <!-- A little red circle stamp -->
                        <div style="position: absolute; bottom: 8px; right: 8px; width: 18px; height: 18px; border: 2px solid #ef4444; border-radius: 50%; transform: rotate(-15deg); opacity: 0.6;"></div>
                    </div>

                </div>
            `;
        }
        
        // Default to Numera art
        return `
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
        `;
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
                style="z-index: 100; position: absolute; top: 12px; right: 12px;"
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
            // Only switch pages if the button actually has a data-page attribute
            if (item.dataset.page) {
                showPage(item.dataset.page);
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
                openRules
            );

            return card;
    }

    // Called by auth.js when the user logs in or out
window.refreshHubData = function() {
    // Force reload of data based on the new auth state
    recentlyPlayed = loadRecentlyPlayed();
    favouriteGames = loadFavourites();
    
    // Re-render UI
    if (typeof renderRecentlyPlayed === "function") renderRecentlyPlayed();
    if (typeof renderFavourites === "function") renderFavourites();
    if (typeof refreshFavouriteButtons === "function") refreshFavouriteButtons();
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
    // needs no extra code.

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

const alphaAccordion = document.getElementById("alpha-accordion");
const toggleAlpha = document.getElementById("toggle-alpha");
const alphaDropdown = document.getElementById("alpha-dropdown");

if (toggleAlpha && alphaDropdown && alphaAccordion) {
    toggleAlpha.addEventListener("click", () => {
        const isOpen = alphaDropdown.classList.toggle("hidden");
        alphaAccordion.classList.toggle("open", !isOpen);
    });
}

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