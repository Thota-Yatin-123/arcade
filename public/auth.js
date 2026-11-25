// REPLACE WITH YOUR ACTUAL KEYS
const SUPABASE_URL = "https://yyoezfklawpdirwgehjc.supabase.co";
const SUPABASE_KEY = "sb_publishable_jFRh7ZbOu4e_9FrUD3Qkyg_gh-Sv_Vo";

window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const supabaseClient = window.supabaseClient; // Keep local reference for auth.js

let isSignUp = false;

const authModal = document.getElementById("auth-modal");
const authButton = document.getElementById("auth-button");
const closeAuth = document.getElementById("close-auth");
const authForm = document.getElementById("auth-form");
const authTitle = document.getElementById("auth-title");
const authSubmit = document.getElementById("auth-submit");
const authError = document.getElementById("auth-error");
const authToggleRow = document.getElementById("auth-toggle-row");
const authToggleLink = document.getElementById("auth-toggle-link");
const authToggleText = document.getElementById("auth-toggle-text");
const authVerifyState = document.getElementById("auth-verify-state");
const authVerifyEmail = document.getElementById("auth-verify-email");
const authBackToLogin = document.getElementById("auth-back-to-login");

// ---------- Helpers ----------

function setAuthMessage(text, isSuccess = false) {
    authError.textContent = text;
    authError.classList.toggle("auth-success", isSuccess);
}

function escapeHTML(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// =====================================
// TOAST NOTIFICATIONS
// =====================================
window.showHubToast = function(message, isSuccess = true) {
    let container = document.getElementById("toast-container");
    if (!container) {
        container = document.createElement("div");
        container.id = "toast-container";
        document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `hub-toast ${isSuccess ? "success" : "error"}`;
    
    // Use Lucide icon if available, otherwise fallback to dot
    const iconName = isSuccess ? "check-circle" : "alert-circle";
    toast.innerHTML = `<i data-lucide="${iconName}" style="width: 16px; height: 16px; color: ${isSuccess ? 'var(--success)' : 'var(--danger)'};"></i> <span>${message}</span>`;
    
    container.appendChild(toast);
    if (window.lucide) window.lucide.createIcons();

    // Trigger slide-in
    requestAnimationFrame(() => toast.classList.add("show"));

    // Remove after 3.5s
    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 300);
    }, 3500);
};

function setMode(signUp) {
    isSignUp = signUp;
    authTitle.textContent = isSignUp ? "SIGN UP" : "LOG IN";
    authSubmit.textContent = isSignUp ? "CREATE ACCOUNT" : "ENTER";
    authToggleText.textContent = isSignUp ? "Already have an account?" : "Don't have an account?";
    authToggleLink.textContent = isSignUp ? "Log in" : "Sign up";
}

function showFormState() {
    authVerifyState.classList.add("hidden");
    authForm.classList.remove("hidden");
    authTitle.classList.remove("hidden");
    authError.classList.remove("hidden");
    authToggleRow.classList.remove("hidden");
}

function showVerifyState(email) {
    authVerifyEmail.textContent = email; 
    authForm.classList.add("hidden");
    authTitle.classList.add("hidden");
    authError.classList.add("hidden");
    authToggleRow.classList.add("hidden");
    authVerifyState.classList.remove("hidden");
}

function resetToLogin() {
    setMode(false);
    authForm.reset();
    setAuthMessage("");
    showFormState();
}

// ---------- Events ----------

authToggleLink.addEventListener("click", (e) => {
    e.preventDefault();
    setMode(!isSignUp);
    authForm.reset();
    setAuthMessage("");
});

// Grab the new dropdown elements
const profileContainer = document.getElementById("profile-container");
const profileDropdown = document.getElementById("profile-dropdown");
const dropdownLogout = document.getElementById("dropdown-logout");
const dropdownProfile = document.getElementById("dropdown-profile");
const dropdownSettings = document.getElementById("dropdown-settings");
const dropdownMyReports = document.getElementById("dropdown-my-reports");

// Open/Close Dropdown or Modal
authButton.addEventListener("click", (e) => {
    e.stopPropagation(); // Stop the click from bubbling to the document
    
    if (authButton.textContent.trim() === "LOG IN") {
        resetToLogin(); 
        authModal.classList.remove("hidden");
    } else {
        // Toggle the dropdown
        profileDropdown.classList.toggle("hidden");
    }
});

// Close dropdown when clicking anywhere else
document.addEventListener("click", (e) => {
    if (!profileDropdown.classList.contains("hidden") && !profileContainer.contains(e.target)) {
        profileDropdown.classList.add("hidden");
    }
});

// Handle Profile Button
dropdownProfile.addEventListener("click", () => {
    profileDropdown.classList.add("hidden");
    openProfileModal();
});

// Close Profile Modal
const closeProfileBtn = document.getElementById("close-profile");
if (closeProfileBtn) {
    closeProfileBtn.addEventListener("click", () => {
        document.getElementById("profile-modal").classList.add("hidden");
    });
}

// Global state
window.allProfileMatches = [];
window.profileElo = { current: null, peak: null };

// =====================================
// THE ADAPTER: Scalable Game Configs
// =====================================
const GAME_CONFIGS = {
    "numera": {
        name: "NUMERA",
        layout: "competitive", // Total | Won / Lost / Win rate | ELO
        formatMatchStats: (stats) => `${stats.damageDealt || 0} DMG · ${stats.cardsPlayed || 0} Cards`
    },
};

// ---------- Match-mode helpers ----------
// Normalises whatever is stored in matches.match_type into one of:
// "ai" | "ranked" | "friend" | "quick"
function normalizeMatchMode(matchType, stats) {
    const t = String(matchType || "").toLowerCase();
    if (t === "ai" || t === "bot" || t === "computer" || stats.aiName || stats.ai_name) return "ai";
    if (t === "ranked" || t === "rated" || t === "competitive") return "ranked";
    if (t === "friend" || t === "friends" || t === "private" || t === "room" || t === "custom") return "friend";
    return "quick"; // quick / casual / public / anything else
}

const MODE_LABELS = {
    ai: "VS AI",
    ranked: "RANKED",
    friend: "FRIEND MATCH",
    quick: "QUICK GAME"
};

function capitalize(s) {
    s = String(s || "");
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function describeOpponent(mode, row) {
    const stats = row.stats || {};
    if (mode === "ai") {
        const name = stats.aiName || stats.ai_name || "AI";
        const diff = stats.aiDifficulty || stats.ai_difficulty;
        return diff ? `${name} (${capitalize(diff)})` : name;
    }
    return row.opponent_username || "Unknown player";
}

async function openProfileModal() {
    if (!window.currentUser) return;

    const modal = document.getElementById("profile-modal");
    const list = document.getElementById("profile-match-list");

    modal.classList.remove("hidden");

    document.getElementById("profile-modal-username").textContent = window.currentUsername;
    document.getElementById("profile-modal-avatar").textContent = window.currentUsername.charAt(0);
    document.getElementById("profile-modal-joined").textContent = `Joined: ${new Date(window.currentUser.created_at).toLocaleDateString()}`;

    list.innerHTML = `
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div></div>
    `;

    // ADD THIS LINE: Wipe any old cached matches from a previous session
    window.allProfileMatches = [];

    try {
        // ELO lives on the profile row
        const [eloRes, historyRes] = await Promise.all([
            supabaseClient
                .from("profiles")
                .select("elo_rating, peak_elo")
                .eq("id", window.currentUser.id)
                .maybeSingle(),
            supabaseClient.rpc("get_my_match_history", { p_limit: 100 })
        ]);

        window.profileElo = {
            current: eloRes.data ? eloRes.data.elo_rating : null,
            peak: eloRes.data ? eloRes.data.peak_elo : null
        };

        let rows;
        if (historyRes.error) {
            // Fallback if the SQL function hasn't been created yet:
            // still show history, just without opponent usernames.
            console.warn("get_my_match_history unavailable, using fallback:", historyRes.error);
            rows = await loadMatchHistoryFallback();
        } else {
            rows = historyRes.data || [];
        }

        window.allProfileMatches = rows.map(r => {
            const stats = r.stats || {};
            return {
                outcome: r.outcome,
                stats,
                opponentUsername: r.opponent_username || null,
                mode: normalizeMatchMode(r.match_type, stats),
                matches: {
                    game_id: r.game_id || "numera",
                    match_type: r.match_type || "ai",
                    created_at: r.created_at
                }
            };
        });

        updateProfileStats("numera");
        renderProfileMatchList("numera");

    } catch (err) {
        console.error("Failed to load profile:", err);
        list.innerHTML = '<p class="admin-empty">Failed to load match history.</p>';
    }
}

// Old-style query (no opponent usernames). Only used if the RPC is missing.
async function loadMatchHistoryFallback() {
    const { data: participations, error: pError } = await supabaseClient
        .from("match_participants")
        .select("match_id, outcome, stats, created_at")
        .eq("user_id", window.currentUser.id)
        .order("created_at", { ascending: false })
        .limit(100);
    if (pError) throw pError;

    const matchIds = participations.map(p => p.match_id);
    let matchesData = [];
    if (matchIds.length > 0) {
        const { data: mData, error: mError } = await supabaseClient
            .from("matches")
            .select("id, game_id, match_type, created_at")
            .in("id", matchIds);
        if (mError) throw mError;
        matchesData = mData;
    }

    return participations.map(p => {
        const m = matchesData.find(x => x.id === p.match_id) || {};
        return {
            outcome: p.outcome,
            stats: p.stats,
            game_id: m.game_id,
            match_type: m.match_type,
            created_at: m.created_at || p.created_at,
            opponent_username: null
        };
    });
}

function updateProfileStats(gameId) {
    const grid = document.getElementById("profile-stats-grid");

    const matches = gameId === "all"
        ? window.allProfileMatches
        : window.allProfileMatches.filter(m => m.matches.game_id === gameId);

    const config = GAME_CONFIGS[gameId];
    const total = matches.length;
    const wins = matches.filter(m => m.outcome === "win").length;
    const losses = matches.filter(m => m.outcome === "loss").length;
    const winrate = total > 0 ? Math.round((wins / total) * 100) : 0;

    // Numera / All Games: Total | Won-Lost-Win rate | ELO
    if (gameId === "all" || (config && config.layout === "competitive")) {
        const elo = window.profileElo.current;
        const peak = window.profileElo.peak;

        grid.classList.add("profile-stats-competitive");
        grid.innerHTML = `
            <div class="profile-stat-box">
                <p class="profile-stat-label">Total Games Played</p>
                <p class="profile-stat-value">${total}</p>
            </div>
            <div class="profile-stat-box profile-stat-record">
                <div class="record-cell">
                    <p class="profile-stat-label">Won</p>
                    <p class="profile-stat-value text-success">${wins}</p>
                </div>
                <div class="record-cell">
                    <p class="profile-stat-label">Lost</p>
                    <p class="profile-stat-value text-danger">${losses}</p>
                </div>
                <div class="record-cell">
                    <p class="profile-stat-label">Win Rate</p>
                    <p class="profile-stat-value text-accent">${winrate}%</p>
                </div>
            </div>
            <div class="profile-stat-box">
                <p class="profile-stat-label">ELO</p>
                <p class="profile-stat-value text-accent">${elo !== null && elo !== undefined ? elo : "—"}</p>
                ${peak ? `<p class="profile-stat-sub">Peak ${peak}</p>` : ""}
            </div>
        `;
        return;
    }

    // Other games (e.g. AXIOM) keep their own summary grid
    grid.classList.remove("profile-stats-competitive");
    if (!config || !config.summary) return;

    const calculatedStats = { total, wins, losses, winrate };

    if (gameId === "axiom") {
        calculatedStats.bestScore = Math.max(0, ...matches.map(m => m.stats.score || 0));
        calculatedStats.levels = matches.reduce((sum, m) => sum + (m.stats.levelsBeaten || 0), 0);
        calculatedStats.deaths = matches.reduce((sum, m) => sum + (m.stats.deaths || 0), 0);
    }

    grid.innerHTML = config.summary.map(stat => {
        const value = calculatedStats[stat.key] !== undefined ? calculatedStats[stat.key] : 0;
        const suffix = stat.suffix || "";
        const colorClass = `text-${stat.color}`;

        return `
            <div class="profile-stat-box">
                <p class="profile-stat-label">${stat.label}</p>
                <p class="profile-stat-value ${colorClass}">${value}${suffix}</p>
            </div>
        `;
    }).join("");
}

function renderProfileMatchList(gameId) {
    const list = document.getElementById("profile-match-list");

    const filteredMatches = gameId === "all"
        ? window.allProfileMatches
        : window.allProfileMatches.filter(m => m.matches.game_id === gameId);

    if (filteredMatches.length === 0) {
        list.innerHTML = '<p class="admin-empty">No matches played yet.</p>';
        return;
    }

    list.innerHTML = filteredMatches.map(match => {
        const m = match.matches;
        const date = new Date(m.created_at).toLocaleDateString();

        const config = GAME_CONFIGS[m.game_id] || {
            name: String(m.game_id).toUpperCase(),
            formatMatchStats: () => "Stats unavailable"
        };

        const outcome = String(match.outcome || "draw").toLowerCase();
        const outcomeClass = outcome === "win" ? "win" : (outcome === "loss" ? "loss" : "draw");
        const verdict = outcome === "win" ? "VICTORY" : (outcome === "loss" ? "DEFEAT" : "DRAW");

        const modeLabel = MODE_LABELS[match.mode];
        const opponent = describeOpponent(match.mode, {
            stats: match.stats,
            opponent_username: match.opponentUsername
        });

        // Show ELO change on ranked games if the game reported it
        let eloChange = "";
        if (match.mode === "ranked" && typeof match.stats.eloChange === "number") {
            const d = match.stats.eloChange;
            eloChange = ` · ${d >= 0 ? "+" : ""}${d} ELO`;
        }

        return `
            <div class="match-card ${outcomeClass}">
                <div class="match-info">
                    <h4>${escapeHTML(config.name)} <span class="match-mode-badge mode-${match.mode}">${modeLabel}</span></h4>
                    <p class="match-opponent">vs ${escapeHTML(opponent)}</p>
                    <p>${date} · ${escapeHTML(config.formatMatchStats(match.stats))}${eloChange}</p>
                </div>
                <div class="match-outcome">${verdict}</div>
            </div>
        `;
    }).join("");
}

// Handle Settings Button
dropdownSettings.addEventListener("click", () => {
    profileDropdown.classList.add("hidden");
    if (typeof showToast === "function") {
        showToast("Settings menu coming soon.");
    } else {
        window.showHubToast("Settings menu coming soon.", true);
    }
});

// Handle Logout from inside the dropdown
dropdownLogout.addEventListener("click", () => {
    profileDropdown.classList.add("hidden");
    supabaseClient.auth.signOut();
});

closeAuth.addEventListener("click", () => {
    authModal.classList.add("hidden");
});

authBackToLogin.addEventListener("click", resetToLogin);

// Handle Google OAuth Login
const googleLoginBtn = document.getElementById("google-login-btn");
if (googleLoginBtn) {
    googleLoginBtn.addEventListener("click", async () => {
        // Explicitly build the callback URL
        const redirectUrl = window.location.hostname === "localhost" 
            ? "http://localhost:3000" 
            : "https://arcade-wqg2.onrender.com";
        
        const { error } = await supabaseClient.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: redirectUrl
            }
        });
        
        if (error) {
            setAuthMessage(error.message);
        }
    });
}

authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    setAuthMessage("");
    authSubmit.disabled = true;

    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;

    try {
        if (isSignUp) {
            const { data, error } = await supabaseClient.auth.signUp({ email, password });
            if (error) {
                setAuthMessage(error.message);
            } else if (data.session) {
                authModal.classList.add("hidden");
            } else {
                showVerifyState(email);
            }
        } else {
            const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) {
                setAuthMessage(error.message);
            } else {
                authModal.classList.add("hidden");
            }
        }
    } catch (err) {
        setAuthMessage("Something went wrong. Please try again.");
    } finally {
        authSubmit.disabled = false;
    }
});

// =====================================
// MOBILE PROFILE SHEET (bottom sheet)
// The Profile tab in the mobile bottom nav opens #mobile-sheet.
// Every row delegates to the SAME handlers the desktop UI uses, so no
// account logic is duplicated here. On desktop the sheet is display:none
// in CSS and this code never opens it.
// =====================================

const mobileSheetQuery = window.matchMedia("(max-width: 768px)");

const mobileSheet = document.getElementById("mobile-sheet");
const mobileProfileBtn = document.getElementById("mobile-profile-btn");
const mobileProfileDot = document.getElementById("mobile-profile-dot");
const mobileReportsDot = document.getElementById("mobile-row-reports-dot");

const mobileSheetUser = document.getElementById("mobile-sheet-user");
const mobileSheetAvatar = document.getElementById("mobile-sheet-avatar");
const mobileSheetName = document.getElementById("mobile-sheet-name");
const mobileSheetEmail = document.getElementById("mobile-sheet-email");
const mobileSheetLogin = document.getElementById("mobile-sheet-login");
const mobileSheetAccount = document.getElementById("mobile-sheet-account");
const mobileSheetLogoutGroup = document.getElementById("mobile-sheet-logout-group");
const mobileAdminRow = document.getElementById("mobile-row-admin");
const mobileThemeRow = document.getElementById("mobile-row-theme");
const mobileThemeMeta = document.getElementById("mobile-theme-meta");
const mobileChangelogRow = document.getElementById("mobile-row-changelog");
const mobileVersionMeta = document.getElementById("mobile-version-meta");

const mobileState = { loggedIn: false, name: "", email: "", isAdmin: false };

function setReportDots(show) {
    [
        document.getElementById("profile-notification-dot"),
        document.getElementById("dropdown-my-reports-dot"),
        mobileProfileDot,
        mobileReportsDot
    ].forEach(el => {
        if (el) el.classList.toggle("hidden", !show);
    });
}

function syncMobileSheet(patch) {
    if (!mobileSheet) return;
    if (patch) Object.assign(mobileState, patch);

    const { loggedIn, name, email, isAdmin } = mobileState;

    if (mobileSheetUser) mobileSheetUser.classList.toggle("hidden", !loggedIn);
    if (mobileSheetLogin) mobileSheetLogin.classList.toggle("hidden", loggedIn);
    if (mobileSheetAccount) mobileSheetAccount.classList.toggle("hidden", !loggedIn);
    if (mobileSheetLogoutGroup) mobileSheetLogoutGroup.classList.toggle("hidden", !loggedIn);
    if (mobileAdminRow) mobileAdminRow.classList.toggle("hidden", !(loggedIn && isAdmin));

    if (mobileSheetName) mobileSheetName.textContent = name || "User";
    if (mobileSheetEmail) mobileSheetEmail.textContent = email || "";
    if (mobileSheetAvatar) mobileSheetAvatar.textContent = (name || "U").charAt(0).toUpperCase();

    if (!loggedIn) setReportDots(false);
}

// Keeps the Theme row's label + icon in step with the real theme.
function syncMobileTheme() {
    if (!mobileThemeRow || !mobileThemeMeta) return;

    const isLight = document.documentElement.classList.contains("light-theme");
    mobileThemeMeta.textContent = isLight ? "LIGHT" : "DARK";

    const oldIcon = mobileThemeRow.querySelector("[data-lucide], svg");
    if (oldIcon) {
        const fresh = document.createElement("i");
        fresh.setAttribute("data-lucide", isLight ? "sun" : "moon");
        oldIcon.replaceWith(fresh);
        if (window.lucide) window.lucide.createIcons();
    }
}

function syncMobileVersion() {
    const versionEl = document.getElementById("version-number");
    const badge = document.getElementById("version-badge");

    if (mobileVersionMeta && versionEl) {
        mobileVersionMeta.textContent = versionEl.textContent.trim();
    }
    if (mobileChangelogRow && badge) {
        mobileChangelogRow.classList.toggle("has-update", badge.classList.contains("has-update"));
    }
}

function openMobileSheet() {
    if (!mobileSheet || !mobileSheetQuery.matches) return;

    syncMobileVersion();
    syncMobileTheme();
    mobileSheet.classList.remove("hidden");
    document.body.classList.add("sheet-open");

    if (window.lucide) window.lucide.createIcons();
}

function closeMobileSheet() {
    if (!mobileSheet) return;
    mobileSheet.classList.add("hidden");
    document.body.classList.remove("sheet-open");
}

// Run a row's action after closing the sheet (the sheet sits above modals).
function sheetAction(rowId, action) {
    const row = document.getElementById(rowId);
    if (!row) return;
    row.addEventListener("click", () => {
        closeMobileSheet();
        action();
    });
}

// Inline username editing inside the sheet (same rules as the desktop pencil).
function startMobileUsernameEdit() {
    if (!window.currentUser || !mobileSheetName || mobileSheetName.tagName === "INPUT") return;

    const currentName = window.currentUsername || mobileSheetName.textContent;

    const input = document.createElement("input");
    input.type = "text";
    input.value = currentName;
    input.maxLength = 20;
    input.className = "username-edit-input";
    input.style.fontSize = "16px"; // stops iOS zooming on focus
    input.setAttribute("aria-label", "Edit username");

    mobileSheetName.replaceWith(input);
    input.focus();
    input.select();

    let finished = false;
    const finish = async (save) => {
        if (finished) return;
        finished = true;

        const newName = input.value.trim();
        input.replaceWith(mobileSheetName);

        if (save) await applyUsernameChange(newName, currentName);
    };

    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
        } else if (e.key === "Escape") {
            e.stopPropagation();
            finish(false);
        }
    });
    input.addEventListener("blur", () => finish(true));
}

if (mobileSheet) {
    // Profile tab in the bottom nav
    if (mobileProfileBtn) {
        mobileProfileBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            openMobileSheet();
        });
    }

    // Tap the dimmed backdrop to close
    mobileSheet.addEventListener("click", (e) => {
        if (e.target === mobileSheet) closeMobileSheet();
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !mobileSheet.classList.contains("hidden")) {
            closeMobileSheet();
        }
    });

    // Rotating to a wide screen: never leave the sheet stranded open
    const onSheetBreakpoint = (e) => { if (!e.matches) closeMobileSheet(); };
    if (mobileSheetQuery.addEventListener) {
        mobileSheetQuery.addEventListener("change", onSheetBreakpoint);
    } else if (mobileSheetQuery.addListener) {
        mobileSheetQuery.addListener(onSheetBreakpoint);
    }

    // Logged out
    sheetAction("mobile-sheet-login", () => {
        resetToLogin();
        authModal.classList.remove("hidden");
    });

    // Account rows
    sheetAction("mobile-row-profile", () => openProfileModal());
    sheetAction("mobile-row-reports", () => dropdownMyReports.click());
    sheetAction("mobile-row-admin", () => openAdminPanel());
    sheetAction("mobile-row-settings", () => dropdownSettings.click());
    sheetAction("mobile-row-logout", () => supabaseClient.auth.signOut());

    // Username edits happen inside the sheet, so it stays open
    const usernameRow = document.getElementById("mobile-row-username");
    if (usernameRow) usernameRow.addEventListener("click", startMobileUsernameEdit);

    // App rows
    const themeRow = document.getElementById("mobile-row-theme");
    if (themeRow) {
        // Theme changes live, so the sheet stays open and the label updates.
        themeRow.addEventListener("click", () => {
            const toggle = document.getElementById("theme-toggle");
            if (toggle) toggle.click();
        });
    }

    sheetAction("mobile-row-share", () => {
        const share = document.getElementById("share-btn");
        if (share) share.click();
    });
    sheetAction("mobile-row-bug", () => {
        const bug = document.getElementById("feedback-button");
        if (bug) bug.click();
    });
    sheetAction("mobile-row-changelog", () => {
        const badge = document.getElementById("version-badge");
        if (badge) badge.click();
    });

    // main.js announces when the changelog has been opened
    document.addEventListener("changelog-seen", syncMobileVersion);
}

// ----------------------------------------------------
// UI TOGGLES: THEME & FEEDBACK
// ----------------------------------------------------

// =====================================
// UNIVERSAL THEME TOGGLE (DB + LOCAL)
// =====================================
const themeToggle = document.getElementById("theme-toggle");

function applyTheme(isLight) {
    if (isLight) {
        document.documentElement.classList.add("light-theme");
        if (themeToggle) themeToggle.innerHTML = '<i data-lucide="sun"></i>';
    } else {
        document.documentElement.classList.remove("light-theme");
        if (themeToggle) themeToggle.innerHTML = '<i data-lucide="moon"></i>';
    }
    if (window.lucide) window.lucide.createIcons();

    // Keep the mobile sheet's Theme row in sync
    syncMobileTheme();
}

// 1. Initial load (from LocalStorage, to prevent flash)
applyTheme(localStorage.getItem("arcadeTheme") === "light");

// 2. Handle the click
if (themeToggle) {
    themeToggle.addEventListener("click", async () => {
        const isLight = !document.documentElement.classList.contains("light-theme");
        const newTheme = isLight ? "light" : "dark";
        
        // Update UI immediately
        applyTheme(isLight);
        
        // Save locally (for guests and fast loading)
        localStorage.setItem("arcadeTheme", newTheme);

        // Save to Database if logged in
        if (window.currentUser) {
            await supabaseClient
                .from("profiles")
                .update({ theme: newTheme })
                .eq("id", window.currentUser.id);
        }
    });
}


// ----------------------------------------------------
// BUG REPORT LOGIC
// ----------------------------------------------------

const bugModal = document.getElementById("bug-modal");
const closeBug = document.getElementById("close-bug");
const feedbackButton = document.getElementById("feedback-button");
const bugForm = document.getElementById("bug-form");
const bugSubmit = document.getElementById("bug-submit");
const bugSuccess = document.getElementById("bug-success");
const bugType = document.getElementById("bug-type");
const bugDescription = document.getElementById("bug-description");

if (feedbackButton) {
    feedbackButton.addEventListener("click", () => {
        // Reset to form state
        bugForm.classList.remove("hidden");
        bugSuccess.classList.add("hidden");
        bugForm.reset();
        
        // Open Modal
        bugModal.classList.remove("hidden");
    });
}

if (closeBug) {
    closeBug.addEventListener("click", () => {
        bugModal.classList.add("hidden");
    });
}

if (bugForm) {
    bugForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        bugSubmit.disabled = true;
        bugSubmit.textContent = "SUBMITTING...";

        // Submit to Supabase
        const { error } = await supabaseClient
            .from("bug_reports")
            .insert([
                {
                    user_id: window.currentUser ? window.currentUser.id : null,
                    type: bugType.value,
                    description: bugDescription.value
                }
            ]);

        bugSubmit.disabled = false;
        bugSubmit.textContent = "SUBMIT REPORT";

        if (error) {
            window.showHubToast("Failed to submit bug.", false);
        } else {
            // Show Success State
            bugForm.classList.add("hidden");
            bugSuccess.classList.remove("hidden");
            if (window.lucide) window.lucide.createIcons();
        }
    });
}

// ----------------------------------------------------
// AUTH STATE MANAGEMENT
// ----------------------------------------------------

supabaseClient.auth.onAuthStateChange(async (event, session) => {
    const dropdownAvatar = document.getElementById("dropdown-avatar");
    const dropdownUsername = document.getElementById("dropdown-username");
    const dropdownEmail = document.getElementById("dropdown-email");

    // Save token globally for Socket.IO
    window.authToken = session ? session.access_token : null;

    if (session && session.user) {
        window.currentUser = session.user;
        
        // 1. Fetch their profile from the database to check if they are an admin
        const { data: profile, error } = await supabaseClient
            .from("profiles")
            .select("is_admin, theme, username")
            .eq("id", session.user.id)
            .single();

        const isAdmin = profile ? profile.is_admin : false;

        // Sync Theme from Database
        if (profile && profile.theme) {
            const isLight = profile.theme === "light";
            applyTheme(isLight);
            localStorage.setItem("arcadeTheme", profile.theme);
        }
        
        // 2. Set the display name (fallback to email prefix if no username set)
        let displayName = session.user.email.split("@")[0].toUpperCase();
        if (profile && profile.username) {
            displayName = profile.username;
        }
        
        window.currentUsername = displayName;
        
        // Show My Reports button for logged-in users
        if (dropdownMyReports) dropdownMyReports.style.display = "flex";

        // Check for new admin replies
        checkUnreadReports();

        // 3. Update Topbar Button
        authButton.textContent = displayName;
        authButton.style.background = isAdmin ? "#a83243" : "#30264b"; // Red for admin, Purple for normal
        authButton.style.color = "#fff";

        // 4. Update Dropdown Header
        if (dropdownAvatar) dropdownAvatar.textContent = displayName.charAt(0);
        if (dropdownUsername) dropdownUsername.textContent = displayName;
        if (dropdownEmail) dropdownEmail.textContent = session.user.email;

        // 4b. Update the mobile bottom sheet
        syncMobileSheet({
            loggedIn: true,
            name: displayName,
            email: session.user.email,
            isAdmin: !!isAdmin
        });
        
        // 5. Admin Powers: Show a secret Admin button in the dropdown!
        let adminBtn = document.getElementById("dropdown-admin");
        if (isAdmin && !adminBtn) {
            // If they are admin and the button doesn't exist, create it
            adminBtn = document.createElement("button");
            adminBtn.id = "dropdown-admin";
            adminBtn.className = "dropdown-profile-btn"; // Reuse styling
            adminBtn.innerHTML = `<span>ADMIN PANEL</span><i data-lucide="shield-alert"></i>`;
            adminBtn.style.color = "#ff4757"; // Red text
            
            const profileDropdown = document.getElementById("profile-dropdown");
            profileDropdown.insertBefore(adminBtn, profileDropdown.firstChild);
            
            if (window.lucide) window.lucide.createIcons();
            
            // Wire up the click listener for the Admin Panel
            adminBtn.addEventListener("click", () => {
                profileDropdown.classList.add("hidden");
                openAdminPanel();
            });
        } else if (!isAdmin && adminBtn) {
            adminBtn.remove(); // If a normal user logs in, remove the button
        }

    } else {
        // Logged out
        window.currentUser = null;
        authButton.textContent = "LOG IN";
        authButton.style.background = "";
        authButton.style.color = "";

        // Reset the mobile bottom sheet to its logged-out state
        syncMobileSheet({ loggedIn: false, name: "", email: "", isAdmin: false });
        
        // Remove admin button if it exists
        const adminBtn = document.getElementById("dropdown-admin");
        if (adminBtn) adminBtn.remove();

        // --- Clear Friends Page on Logout ---
        const friendsList = document.getElementById("friends-list");
        if (friendsList) friendsList.innerHTML = '<p class="admin-empty">Log in to see your friends.</p>';
        
        const pendingRequestsList = document.getElementById("pending-requests-list");
        if (pendingRequestsList) pendingRequestsList.innerHTML = '<p class="admin-empty">Log in to see requests.</p>';
        
        const friendSearchInput = document.getElementById("friend-search-input");
        if (friendSearchInput) friendSearchInput.value = "";
        
        const friendSearchResults = document.getElementById("friend-search-results");
        if (friendSearchResults) friendSearchResults.innerHTML = "";
        // ------------------------------------
    }

    if (typeof window.refreshHubData === "function") {
        window.refreshHubData();
    }
});

// ----------------------------------------------------
// ADMIN PANEL LOGIC
// ----------------------------------------------------

const adminModal = document.getElementById("admin-modal");
const closeAdmin = document.getElementById("close-admin");

async function openAdminPanel() {
    if (!adminModal) return;
    adminModal.classList.remove("hidden");
    
    // Default to Bugs tab
    document.querySelectorAll(".admin-tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".admin-tab-content").forEach(c => c.classList.remove("active"));
    document.querySelector('[data-admin-tab="bugs"]').classList.add("active");
    document.getElementById("admin-tab-bugs").classList.add("active");
    
    loadBugReports();
}

if (closeAdmin) {
    closeAdmin.addEventListener("click", () => adminModal.classList.add("hidden"));
}

// Handle Tab Switching
document.querySelectorAll(".admin-tab").forEach(tab => {
    tab.addEventListener("click", () => {
        document.querySelectorAll(".admin-tab").forEach(t => t.classList.remove("active"));
        document.querySelectorAll(".admin-tab-content").forEach(c => c.classList.remove("active"));
        
        tab.classList.add("active");
        const target = tab.dataset.adminTab;
        document.getElementById(`admin-tab-${target}`).classList.add("active");
        
        if (target === "bugs") loadBugReports();
        if (target === "players") loadPlayers();
        if (target === "reports") loadPlayerReports();
    });
});

// Load Bugs (Admin)
async function loadBugReports() {
    const list = document.getElementById("admin-bug-list");
    if (!list) return;
        list.innerHTML = `
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
    `;
    
    const { data, error } = await supabaseClient
        .from("bug_reports")
        .select("*")
        .order("created_at", { ascending: false });

    if (error || !data || data.length === 0) {
        list.innerHTML = '<p class="admin-empty">No bug reports found.</p>';
        return;
    }

    window.adminBugData = data; // Store data for the resolve modal
    const esc = escapeHTML;

    list.innerHTML = data.map(bug => {
        let statusLabel = "PENDING TRIAGE";
        let statusClass = "status-pending";
        let actionButtons = `
            <div style="display: flex; gap: 8px;">
                <button class="admin-icon-btn valid" title="Valid Report" data-action="triage-valid" data-id="${esc(bug.id)}"><i data-lucide="check"></i></button>
                <button class="admin-icon-btn invalid" title="Invalid Report" data-action="triage-invalid" data-id="${esc(bug.id)}"><i data-lucide="x"></i></button>
            </div>
        `;

        if (bug.status === "invalid") {
            statusLabel = "INVALID";
            statusClass = "status-invalid";
            actionButtons = "";
        } else if (bug.status === "in_progress") {
            statusLabel = "IN PROGRESS";
            statusClass = "status-progress";
            actionButtons = `<button class="admin-action-btn btn-unban" data-action="close-bug" data-id="${esc(bug.id)}">MARK RESOLVED</button>`;
        } else if (bug.status === "resolved") {
            statusLabel = "RESOLVED";
            statusClass = "status-closed";
            actionButtons = "";
        }

        return `
        <div class="admin-card" style="align-items: flex-start;">
            <div class="admin-card-info" style="flex: 1;">
                <h4>${esc(bug.username || 'Anonymous')} <span style="color:#777e95">· ${new Date(bug.created_at).toLocaleDateString()}</span></h4>
                <div style="display: flex; gap: 8px; margin-top: 5px;">
                    <span class="tag hub-tag">${esc(String(bug.type).toUpperCase())}</span>
                    <span class="tag ${statusClass}">${statusLabel}</span>
                </div>
                <p style="margin-top:10px; line-height:1.5;">${esc(bug.description)}</p>
                ${bug.admin_reply ? `<div class="admin-reply-box">"${esc(bug.admin_reply)}"</div>` : ''}
            </div>
            ${actionButtons}
        </div>
    `}).join("");
    
    if (window.lucide) window.lucide.createIcons();
}

// Global function for the Admin to close a bug
// Admin marks the bug as Valid or Invalid
window.triageBug = async function(bugId, isValid) {
    let updateData = {};
    
    if (isValid) {
        updateData = { status: "in_progress" };
    } else {
        updateData = { 
            status: "invalid", 
            is_resolved: true,
            admin_reply: "Thank you for your report. We reviewed it, but unfortunately we could not verify or reproduce the issue at this time."
        };
    }

    const { error } = await supabaseClient
        .from("bug_reports")
        .update(updateData)
        .eq("id", bugId);

    if (error) window.showHubToast("Failed to update report.", false);
    else loadBugReports();
};

// Admin marks a valid bug as Resolved (Opens Modal)
window.closeBugReport = function(bugId) {
    const bug = window.adminBugData ? window.adminBugData.find(b => b.id === bugId) : null;
    if (!bug) return;

    // Populate the modal
    document.getElementById("resolve-bug-user").textContent = bug.username || "Anonymous";
    document.getElementById("resolve-bug-desc").textContent = bug.description;
    document.getElementById("resolve-bug-message").value = ""; // Clear previous text
    
    // Set the bugId on the form so we know what to update
    document.getElementById("resolve-bug-form").dataset.bugId = bugId;

    // Show modal and focus the textarea
    document.getElementById("resolve-bug-modal").classList.remove("hidden");
    document.getElementById("resolve-bug-message").focus();
};

// Handle the Resolve Bug Modal form submission
const resolveBugForm = document.getElementById("resolve-bug-form");
if (resolveBugForm) {
    resolveBugForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        
        const bugId = e.target.dataset.bugId;
        const reply = document.getElementById("resolve-bug-message").value.trim();
        const submitBtn = document.getElementById("resolve-bug-submit");

        if (!reply) {
            window.showHubToast("Please enter a message.", false);
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = "SENDING...";

        const { error } = await supabaseClient
            .from("bug_reports")
            .update({ 
                status: "resolved", 
                is_resolved: true,
                admin_reply: reply
            })
            .eq("id", bugId);

        submitBtn.disabled = false;
        submitBtn.textContent = "SEND RESOLUTION";

        if (error) {
            window.showHubToast("Failed to close bug.", false);
        } else {
            document.getElementById("resolve-bug-modal").classList.add("hidden");
            window.showHubToast("Bug marked as resolved!", true);
            loadBugReports();
        }
    });
}

// Close the Resolve Bug Modal
const closeResolveBugBtn = document.getElementById("close-resolve-bug");
if (closeResolveBugBtn) {
    closeResolveBugBtn.addEventListener("click", () => {
        document.getElementById("resolve-bug-modal").classList.add("hidden");
    });
}

// Load Players
async function loadPlayers() {
    const list = document.getElementById("admin-player-list");
    if (!list) return;
        list.innerHTML = `
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
    `;
    
    const { data, error } = await supabaseClient
        .from("profiles")
        .select("*")
        .order("updated_at", { ascending: false });

    if (error || !data || data.length === 0) {
        list.innerHTML = '<p class="admin-empty">No players found.</p>';
        return;
    }

    list.innerHTML = data.map(player => `
        <div class="admin-card">
            <div class="admin-card-info">
                <h4>${escapeHTML(player.username)} ${player.is_admin ? '👑' : ''}</h4>
                <p>${player.is_banned ? '<span style="color:#ff4757">BANNED</span>' : 'Active'}</p>
            </div>
            ${player.is_admin ? '' : `
                <button class="admin-action-btn ${player.is_banned ? 'btn-unban' : 'btn-ban'}" 
                        data-action="toggle-ban" data-id="${escapeHTML(player.id)}" data-banned="${player.is_banned ? 'true' : 'false'}">
                    ${player.is_banned ? 'UNBAN' : 'BAN'}
                </button>
            `}
        </div>
    `).join("");
}

// Toggle Ban
window.toggleBan = async function(userId, isBanned) {
    const { error } = await supabaseClient
        .from("profiles")
        .update({ is_banned: !isBanned })
        .eq("id", userId);

    if (error) {
        window.showHubToast("Failed to update ban.", false);
    } else {
        loadPlayers(); // Refresh the list
    }
};

// Delegated handlers for the admin lists (replaces inline onclick attributes)
const adminBugList = document.getElementById("admin-bug-list");
if (adminBugList) {
    adminBugList.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-action]");
        if (!btn || !adminBugList.contains(btn)) return;
        const id = btn.dataset.id;
        if (btn.dataset.action === "triage-valid") window.triageBug(id, true);
        else if (btn.dataset.action === "triage-invalid") window.triageBug(id, false);
        else if (btn.dataset.action === "close-bug") window.closeBugReport(id);
    });
}

const adminPlayerList = document.getElementById("admin-player-list");
if (adminPlayerList) {
    adminPlayerList.addEventListener("click", (e) => {
        const btn = e.target.closest('[data-action="toggle-ban"]');
        if (btn && adminPlayerList.contains(btn)) {
            window.toggleBan(btn.dataset.id, btn.dataset.banned === "true");
        }
    });
}

// ----------------------------------------------------
// NOTIFICATION LOGIC
// ----------------------------------------------------

async function checkUnreadReports() {
    if (!window.currentUser) {
        setReportDots(false);
        return;
    }
    
    // Look for any resolved reports that haven't been read yet
    const { data, error } = await supabaseClient
        .from("bug_reports")
        .select("id")
        .eq("user_id", window.currentUser.id)
        .eq("is_resolved", true)
        .eq("is_read_by_user", false);
        
    setReportDots(!error && !!data && data.length > 0);
}

async function markReportsAsRead() {
    if (!window.currentUser) return;
    
    // Update all resolved, unread reports to "read"
    const { error } = await supabaseClient
        .from("bug_reports")
        .update({ is_read_by_user: true })
        .eq("user_id", window.currentUser.id)
        .eq("is_read_by_user", false)
        .eq("is_resolved", true);
        
    if (error) {
        console.error("Failed to mark reports as read:", error);
    }
}

// ----------------------------------------------------
// USER MY REPORTS LOGIC
// ----------------------------------------------------

const myReportsModal = document.getElementById("my-reports-modal");
const closeMyReports = document.getElementById("close-my-reports");

if (dropdownMyReports) {
    dropdownMyReports.addEventListener("click", () => {
        profileDropdown.classList.add("hidden");
        myReportsModal.classList.remove("hidden");
        
        // Hide ALL unread dots immediately (desktop + mobile)
        setReportDots(false);
        
        markReportsAsRead();
        loadMyReports();
    });
}

if (closeMyReports) {
    closeMyReports.addEventListener("click", () => myReportsModal.classList.add("hidden"));
}

async function loadMyReports() {
    const list = document.getElementById("my-reports-list");
    if (!list || !window.currentUser) return;

        list.innerHTML = `
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>
    `;

    const { data, error } = await supabaseClient
        .from("bug_reports")
        .select("*")
        .eq("user_id", window.currentUser.id)
        .order("created_at", { ascending: false });

    if (error || !data || data.length === 0) {
        list.innerHTML = '<p class="admin-empty">You haven\'t submitted any bug reports yet.</p>';
        return;
    }

    const esc = escapeHTML;

    list.innerHTML = data.map(bug => {
        let statusLabel = "PENDING REVIEW";
        let statusClass = "status-pending";

        if (bug.status === "invalid") {
            statusLabel = "INVALID";
            statusClass = "status-invalid";
        } else if (bug.status === "in_progress") {
            statusLabel = "IN PROGRESS";
            statusClass = "status-progress";
        } else if (bug.status === "resolved") {
            statusLabel = "RESOLVED";
            statusClass = "status-closed";
        }

        return `
        <div class="admin-card" style="align-items: flex-start;">
            <div class="admin-card-info" style="width: 100%;">
                <h4>${new Date(bug.created_at).toLocaleDateString()}</h4>
                <div style="display: flex; gap: 8px; margin-top: 5px;">
                    <span class="tag hub-tag">${esc(String(bug.type).toUpperCase())}</span>
                    <span class="tag ${statusClass}">${statusLabel}</span>
                </div>
                <p style="margin-top:10px; line-height:1.5;">${esc(bug.description)}</p>
                ${bug.admin_reply ? `
                    <div class="admin-reply-box" style="border-left-color: ${bug.status === 'invalid' ? '#ff4757' : '#5ac47a'};">
                        <strong>Admin Reply:</strong> "${esc(bug.admin_reply)}"
                    </div>
                ` : ''}
            </div>
        </div>
    `}).join("");
}

// =====================================
// FRIENDS SYSTEM LOGIC
// =====================================

const friendSearchInput = document.getElementById("friend-search-input");
const friendSearchResults = document.getElementById("friend-search-results");

const FRIEND_SEARCH_DEBOUNCE_MS = 300;
const FRIEND_SEARCH_LIMIT = 10;
const FRIEND_SKELETONS = Array.from({ length: 3 }, () => `
    <div class="skeleton-card">
        <div class="skeleton-title"></div>
        <div class="skeleton-text short"></div>
    </div>
`).join("");

let friendSearchTimer = null;
let friendSearchRequestId = 0; // lets us discard out-of-order responses

window.refreshFriendsPage = async function () {
    if (friendSearchInput) friendSearchInput.value = "";
    clearFriendSearchResults();

    if (!window.currentUser) {
        const list = document.getElementById("friends-list");
        if (list) list.innerHTML = '<p class="admin-empty">Log in to see your friends.</p>';
        return;
    }

    loadFriendsList();
    loadPendingRequests();
};

// 1. LIVE SEARCH (debounced)
function clearFriendSearchResults() {
    clearTimeout(friendSearchTimer);
    friendSearchRequestId++; // invalidate any in-flight request
    if (friendSearchResults) friendSearchResults.innerHTML = "";
}

if (friendSearchInput && friendSearchResults) {
    friendSearchInput.addEventListener("input", () => {
        clearTimeout(friendSearchTimer);

        const query = friendSearchInput.value.trim();
        
        // FIX 1: Minimum 2 characters to prevent full-table scans
        if (!window.currentUser || query.length < 2) {
            clearFriendSearchResults();
            return;
        }

        friendSearchTimer = setTimeout(() => executeFriendSearch(query), FRIEND_SEARCH_DEBOUNCE_MS);
    });

    // One delegated listener handles both buttons (no inline onclick needed)
    friendSearchResults.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-action]");
        if (!btn || btn.disabled) return;

        if (btn.dataset.action === "add") {
            sendFriendRequest(btn.dataset.id, btn);
        } else if (btn.dataset.action === "report") {
            window.reportPlayer(btn.dataset.id, btn.dataset.name);
        }
    });
}

// 2. SEARCH + RENDER
async function executeFriendSearch(query) {
    if (!window.currentUser || !query) {
        clearFriendSearchResults();
        return;
    }

    const requestId = ++friendSearchRequestId;
    const userId = window.currentUser.id;
    friendSearchResults.innerHTML = FRIEND_SKELETONS;

    // FIX 2: Prefix search (index-friendly) instead of leading-wildcard substring search
    // Escape LIKE wildcards so "_" and "%" are matched literally
    const escapedQuery = query.replace(/[\\%_]/g, "\\$&");
    const pattern = `${escapedQuery}%`; 

    const [profilesRes, friendshipsRes] = await Promise.all([
        supabaseClient
            .from("profiles")
            .select("id, username, is_admin")
            .ilike("username", pattern)
            .neq("id", userId)
            .limit(FRIEND_SEARCH_LIMIT),
        supabaseClient
            .from("friendships")
            .select("user_id, friend_id, status")
            .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
    ]);

    // A newer search (or a clear) happened while we were waiting
    if (requestId !== friendSearchRequestId || !window.currentUser) return;

    if (profilesRes.error || friendshipsRes.error) {
        friendSearchResults.innerHTML = '<p class="admin-empty">Search failed. Please try again.</p>';
        return;
    }

    const players = profilesRes.data || [];
    if (players.length === 0) {
        friendSearchResults.innerHTML = '<p class="admin-empty">No players found.</p>';
        return;
    }

    // otherUserId -> "pending" | "accepted"
    const statusByPlayer = new Map(
        (friendshipsRes.data || []).map(f => [
            f.user_id === userId ? f.friend_id : f.user_id,
            f.status
        ])
    );

    friendSearchResults.innerHTML = players
        .map(player => friendResultCardHTML(player, statusByPlayer.get(player.id)))
        .join("");

    if (window.lucide) window.lucide.createIcons();
}

function addFriendButtonHTML(playerId, status) {
    if (status === "accepted") {
        return `<button type="button" class="friend-action-btn add is-friend" disabled
                    data-tooltip="Already Friends" aria-label="Already friends">
                    <i data-lucide="user-check"></i></button>`;
    }
    if (status === "pending") {
        return `<button type="button" class="friend-action-btn add" disabled
                    data-tooltip="Request Pending" aria-label="Friend request pending">
                    <i data-lucide="clock"></i></button>`;
    }
    return `<button type="button" class="friend-action-btn add" data-action="add"
                data-id="${escapeHTML(playerId)}" data-tooltip="Add Friend" aria-label="Add Friend">
                <i data-lucide="user-plus"></i></button>`;
}

function friendResultCardHTML(player, status) {
    // If the player is an Admin, hide the report button (and show a crown instead?)
    const reportButton = player.is_admin ? `
        <button type="button" class="friend-action-btn" disabled
            data-tooltip="Cannot report Admin" aria-label="Admin">
            <i data-lucide="shield-check" style="color: var(--accent-text);"></i>
        </button>
    ` : `
        <button type="button" class="friend-action-btn report" data-action="report"
            data-id="${escapeHTML(player.id)}" data-name="${escapeHTML(player.username)}" data-tooltip="Report Player" aria-label="Report Player">
            <i data-lucide="flag"></i>
        </button>
    `;

    return `
        <div class="admin-card">
            <div class="admin-card-info">
                <h4>${escapeHTML(player.username)}</h4>
            </div>
            <div class="friend-actions">
                ${addFriendButtonHTML(player.id, status)}
                ${reportButton}
            </div>
        </div>
    `;
}

// 3. SEND REQUEST
async function sendFriendRequest(friendId, btn) {
    if (!window.currentUser) return;

    btn.disabled = true; // block double-clicks while the insert is in flight

    const { error } = await supabaseClient
        .from("friendships")
        .insert([{ user_id: window.currentUser.id, friend_id: friendId, status: "pending" }]);

    if (error) {
        btn.disabled = false;
        window.showHubToast("Failed to send request.", false);
        return;
    }

    window.showHubToast("Friend request sent!", true);

    // Flip this one button in place instead of re-running the whole search
    btn.outerHTML = addFriendButtonHTML(friendId, "pending");
    if (window.lucide) window.lucide.createIcons();
}

// 4. REPORT PLAYER
window.reportPlayer = function (playerId, playerName) {
    const modal = document.getElementById("report-player-modal");
    if (!modal) return;

    // Set the target user
    document.getElementById("report-target-name").textContent = playerName.toUpperCase();
    document.getElementById("report-player-form").dataset.targetId = playerId;
    
    // Reset form
    document.getElementById("report-player-form").reset();
    
    modal.classList.remove("hidden");
};

// Close Report Modal
document.getElementById("close-report-player")?.addEventListener("click", () => {
    document.getElementById("report-player-modal").classList.add("hidden");
});

// Handle Report Submission
document.getElementById("report-player-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("report-submit");
    const targetId = e.target.dataset.targetId;
    const reason = document.getElementById("report-reason").value;
    const description = document.getElementById("report-description").value;

    btn.disabled = true;
    btn.textContent = "SUBMITTING...";

    const { error } = await supabaseClient
        .from("player_reports")
        .insert([{
            reporter_id: window.currentUser.id,
            reported_id: targetId,
            reason: reason,
            description: description
        }]);

    btn.disabled = false;
    btn.textContent = "SUBMIT REPORT";

    if (error) {
        window.showHubToast("Failed to submit report.", false);
    } else {
        document.getElementById("report-player-modal").classList.add("hidden");
        window.showHubToast("Report submitted to Admin.", true);
    }
});

// 4. LOAD FRIENDS LIST
async function loadFriendsList() {
    const list = document.getElementById("friends-list");
    if (!list) return;
    if (list.innerHTML === "") list.innerHTML = '<div class="skeleton-card"><div class="skeleton-title"></div></div>';

    const { data, error } = await supabaseClient
        .from("friendships")
        .select(`
            id, user_id, friend_id, status,
            user:profiles!friendships_user_id_fkey(username, last_seen, current_game),
            friend:profiles!friendships_friend_id_fkey(username, last_seen, current_game)
        `)
        .eq("status", "accepted")
        .or(`user_id.eq.${window.currentUser.id},friend_id.eq.${window.currentUser.id}`);

    if (error || !data || data.length === 0) {
        list.innerHTML = '<p class="admin-empty">You have no friends yet. Search above to add some!</p>';
        return;
    }

        list.innerHTML = data.map(f => {
        const isSender = f.user_id === window.currentUser.id;
        const friendProfile = isSender ? f.friend : f.user;
        const friendName = friendProfile.username;
        
        // Calculate Online Status (handle null last_seen for older accounts)
        const lastSeen = friendProfile.last_seen ? new Date(friendProfile.last_seen) : new Date(0);
        const now = new Date();
        const isOnline = (now - lastSeen) < 120000; // 2 minutes in ms
        
        let statusText = isOnline ? "● Online" : "Offline";
        if (isOnline && friendProfile.current_game) {
            statusText = `● Playing: ${friendProfile.current_game}`;
        }

        const statusColor = isOnline ? "var(--success)" : "var(--text-muted)";
        
        return `
            <div class="admin-card">
                <div class="admin-card-info">
                    <h4>${escapeHTML(friendName)}</h4>
                    <p style="color: ${statusColor}; font-size: 10px; font-weight: bold; margin-top: 4px;">
                        ${statusText}
                    </p>
                </div>
                <button class="admin-action-btn btn-ban" onclick="removeFriend('${f.id}')">REMOVE</button>
            </div>
        `;
    }).join("");
}

// 5. LOAD PENDING REQUESTS
async function loadPendingRequests() {
    const list = document.getElementById("pending-requests-list");
    if (!list) return;

    const { data, error } = await supabaseClient
        .from("friendships")
        .select(`
            id, user_id,
            sender:profiles!friendships_user_id_fkey(username)
        `)
        .eq("friend_id", window.currentUser.id)
        .eq("status", "pending");

    if (error || !data || data.length === 0) {
        list.innerHTML = '<p class="admin-empty">No pending requests.</p>';
        return;
    }

    list.innerHTML = data.map(req => `
        <div class="admin-card">
            <div class="admin-card-info">
                <h4>${escapeHTML(req.sender.username)}</h4>
            </div>
            <div style="display:flex; gap:5px;">
                <button class="admin-action-btn btn-unban" onclick="acceptFriendRequest('${req.id}')">ACCEPT</button>
                <button class="admin-action-btn btn-ban" onclick="declineFriendRequest('${req.id}')">DECLINE</button>
            </div>
        </div>
    `).join("");
}

// 6. ACCEPT / DECLINE / REMOVE
window.acceptFriendRequest = async function(requestId) {
    await supabaseClient.from("friendships").update({ status: "accepted" }).eq("id", requestId);
    window.showHubToast("Friend added!", true);
    loadFriendsList();
    loadPendingRequests();
};

window.declineFriendRequest = async function(requestId) {
    await supabaseClient.from("friendships").delete().eq("id", requestId);
    loadPendingRequests();
};

window.removeFriend = async function(friendshipId) {
    if (!confirm("Remove this friend?")) return;
    await supabaseClient.from("friendships").delete().eq("id", friendshipId);
    loadFriendsList();
};

// =====================================
// EDIT USERNAME LOGIC
// =====================================
const editUsernameBtn = document.getElementById("edit-username-btn");
const dropdownUsername = document.getElementById("dropdown-username");

// Shared by the desktop pencil and the mobile sheet.
// Returns true when the name was actually changed.
async function applyUsernameChange(newName, currentName) {
    // If it's empty, unchanged, or too short, do nothing
    if (!newName || newName === currentName || newName.length < 3) {
        if (newName.length > 0 && newName.length < 3) {
            window.showHubToast("Username must be at least 3 characters.", false);
        }
        return false;
    }

    // Save to Database
    const { error } = await supabaseClient
        .from("profiles")
        .update({ username: newName })
        .eq("id", window.currentUser.id);

    if (error) {
        // 23505 is the Postgres error code for Unique Violation
        if (error.code === "23505") {
            window.showHubToast("That username is already taken!", false);
        } else {
            window.showHubToast("Failed to update username.", false);
        }
        return false;
    }

    // Success! Update UI everywhere the name is shown
    window.currentUsername = newName;
    dropdownUsername.textContent = newName;
    syncMobileSheet({ name: newName });
    window.showHubToast("Username updated!", true);

    // Update the topbar button if it's not an Admin
    if (authButton.textContent.trim() !== "LOG IN" && authButton.textContent.trim() !== "ADMIN") {
        authButton.textContent = newName;
    }

    return true;
}

if (editUsernameBtn) {
    editUsernameBtn.addEventListener("click", () => {
        const currentName = dropdownUsername.textContent;
        const input = document.createElement("input");
        input.type = "text";
        input.value = currentName;
        input.maxLength = 20;
        input.className = "username-edit-input";

        // Replace the span with the input
        dropdownUsername.replaceWith(input);
        input.focus();
        input.select();

        let saving = false;

        const saveName = async () => {
            if (saving) return;
            saving = true;
            const newName = input.value.trim();

            await applyUsernameChange(newName, currentName);
            input.replaceWith(dropdownUsername);
        };

        // Save on Enter, Cancel on Escape
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                input.blur(); // triggers blur event
            }
            if (e.key === "Escape") {
                input.removeEventListener("blur", saveName);
                input.replaceWith(dropdownUsername);
            }
        });

        // Save when clicking away
        input.addEventListener("blur", saveName);
    });
}

// =====================================
// ADMIN: LOAD PLAYER REPORTS
// =====================================
async function loadPlayerReports() {
    const list = document.getElementById("admin-report-list");
    if (!list) return;
    list.innerHTML = '<div class="skeleton-card"><div class="skeleton-title"></div></div>';

    // Fetch reports and join the usernames
    const { data, error } = await supabaseClient
        .from("player_reports")
        .select(`
            id, reason, description, status,
            reporter:profiles!player_reports_reporter_id_fkey(username),
            reported:profiles!player_reports_reported_id_fkey(id, username, is_banned)
        `)
        .order("created_at", { ascending: false });

    if (error || !data || data.length === 0) {
        list.innerHTML = '<p class="admin-empty">No player reports found.</p>';
        return;
    }

    list.innerHTML = data.map(report => {
        const reportedUser = report.reported;
        const isBanned = reportedUser.is_banned;
        const reporterName = report.reporter ? report.reporter.username : "Anonymous";

        return `
        <div class="admin-card" style="align-items: flex-start;">
            <div class="admin-card-info" style="flex: 1;">
                <h4>Reported: <span style="color: var(--danger)">${escapeHTML(reportedUser.username)}</span></h4>
                <p style="margin-top: 4px;">By: ${escapeHTML(reporterName)}</p>
                <div style="display: flex; gap: 8px; margin-top: 8px;">
                    <span class="tag hub-tag" style="text-transform:uppercase">${escapeHTML(report.reason)}</span>
                    ${isBanned ? '<span class="tag status-invalid">BANNED</span>' : ''}
                </div>
                <p style="margin-top:10px; line-height:1.5;">${escapeHTML(report.description)}</p>
            </div>
            <div style="display:flex; gap:5px;">
                <button class="admin-action-btn ${isBanned ? 'btn-unban' : 'btn-ban'}" 
                        onclick="window.toggleBan('${reportedUser.id}', ${isBanned}); setTimeout(loadPlayerReports, 500)">
                    ${isBanned ? 'UNBAN' : 'BAN'}
                </button>
            </div>
        </div>
        `;
    }).join("");
}

// =====================================
// REALTIME PRESENCE LISTENER
// =====================================
let realtimeChannel = null;

function startRealtimeFriendsListener() {
    if (realtimeChannel) return; // Already running

    console.log("[Realtime] Connecting...");
    
    realtimeChannel = supabaseClient.channel('public:profiles')
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, payload => {
            console.log("[Realtime] Update received:", payload);
            // Only refresh if the user is actually on the friends page
            const friendsPage = document.getElementById("friends-page");
            if (friendsPage && !friendsPage.classList.contains("hidden")) {
                loadFriendsList();
            }
        })
        .subscribe((status) => {
            console.log("[Realtime] Status:", status);
        });
}

function stopRealtimeFriendsListener() {
    if (realtimeChannel) {
        supabaseClient.removeChannel(realtimeChannel);
        realtimeChannel = null;
        console.log("[Realtime] Disconnected");
    }
}

// Start listener only after user logs in
const originalOnAuthStateChange = supabaseClient.auth.onAuthStateChange;
supabaseClient.auth.onAuthStateChange((event, session) => {
    if (session) {
        startRealtimeFriendsListener();
    } else {
        stopRealtimeFriendsListener();
    }
});

// =====================================
// GLOBAL ONLINE HEARTBEAT
// =====================================
async function pingOnlineStatus() {
    if (!window.currentUser || !window.supabaseClient) return;
    
    const isGamePage = window.location.pathname.includes("/Numera/");
    
    const updateData = { last_seen: new Date().toISOString() };
    if (!isGamePage) {
        updateData.current_game = null; 
    }

    const { error } = await window.supabaseClient
        .from("profiles")
        .update(updateData)
        .eq("id", window.currentUser.id);
        
    if (error) {
        console.error("[Heartbeat] Failed:", error.message, "| Code:", error.code, "| Details:", error.details);
    }
}

// 1. Ping every 30 seconds
setInterval(pingOnlineStatus, 30000);

// 3. Ping when user returns to tab
document.addEventListener("visibilitychange", () => {
    if (!document.hidden) pingOnlineStatus();
});

// FIX 3: Client-side Presence Ticker
// If a friend closes their browser, no DB update fires to tell us. 
// We must periodically re-evaluate the UI to drop them to Offline.
setInterval(() => {
    const friendsPage = document.getElementById("friends-page");
    // Only refresh if the user is currently looking at the Friends tab
    if (friendsPage && !friendsPage.classList.contains("hidden")) {
        loadFriendsList();
    }
}, 30000); // Every 30 seconds

// 3. Force a ping immediately when the user logs in
supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        setTimeout(pingOnlineStatus, 500); // Small delay to ensure window.currentUser is set
    }
});

setTimeout(() => { if(window.loadNotifications) window.loadNotifications(); }, 2000);