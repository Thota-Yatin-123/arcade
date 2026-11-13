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

// =====================================
// THE ADAPTER: Scalable Game Configs
// =====================================
const GAME_CONFIGS = {
    "numera": {
        name: "NUMERA",
        summary: [
            { label: "Total Matches", key: "total", color: "main" },
            { label: "Wins", key: "wins", color: "success" },
            { label: "Losses", key: "losses", color: "danger" },
            { label: "Win Rate", key: "winrate", color: "accent", suffix: "%" }
        ],
        formatMatchStats: (stats) => `${stats.damageDealt || 0} DMG · ${stats.cardsPlayed || 0} Cards`
    },
    "axiom": {
        name: "AXIOM",
        summary: [
            { label: "Total Runs", key: "total", color: "main" },
            { label: "Best Score", key: "bestScore", color: "accent" },
            { label: "Levels Beaten", key: "levels", color: "success" },
            { label: "Deaths", key: "deaths", color: "danger" }
        ],
        formatMatchStats: (stats) => `${stats.score || 0} PTS · ${stats.timeTaken || 0}s`
    }
};

async function openProfileModal() {
    if (!window.currentUser) return;
    
    const modal = document.getElementById("profile-modal");
    const list = document.getElementById("profile-match-list");
    const filterDropdown = document.getElementById("profile-game-filter");
    
    modal.classList.remove("hidden");
    
    document.getElementById("profile-modal-username").textContent = window.currentUsername;
    document.getElementById("profile-modal-avatar").textContent = window.currentUsername.charAt(0);
    document.getElementById("profile-modal-joined").textContent = `Joined: ${new Date(window.currentUser.created_at).toLocaleDateString()}`;
    
    list.innerHTML = `
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div></div>
        <div class="skeleton-card"><div class="skeleton-title"></div><div class="skeleton-text"></div></div>
    `;

    try {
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

        window.allProfileMatches = participations.map(p => {
            const match = matchesData.find(m => m.id === p.match_id);
            return {
                outcome: p.outcome,
                stats: p.stats || {},
                matches: match || { game_id: "numera", match_type: "ai", created_at: p.created_at }
            };
        });

        const uniqueGames = [...new Set(window.allProfileMatches.map(m => m.matches.game_id))];
        let dropdownHTML = `<option value="all">ALL GAMES</option>`;
        
        uniqueGames.forEach(gameId => {
            const config = GAME_CONFIGS[gameId];
            const displayName = config ? config.name : gameId.toUpperCase();
            dropdownHTML += `<option value="${gameId}">${displayName}</option>`;
        });
        
        filterDropdown.innerHTML = dropdownHTML;
        
        filterDropdown.onchange = (e) => {
            const selectedGame = e.target.value;
            updateProfileStats(selectedGame);
            renderProfileMatchList(selectedGame);
        };

        updateProfileStats("all");
        renderProfileMatchList("all");

    } catch (err) {
        console.error("Failed to load profile:", err);
        list.innerHTML = '<p class="admin-empty">Failed to load match history.</p>';
    }
}

function updateProfileStats(gameId) {
    const grid = document.getElementById("profile-stats-grid");
    
    const matches = gameId === "all" 
        ? window.allProfileMatches 
        : window.allProfileMatches.filter(m => m.matches.game_id === gameId);

    if (gameId === "all") {
        const total = matches.length;
        const wins = matches.filter(m => m.outcome === "win").length;
        const winrate = total > 0 ? Math.round((wins / total) * 100) : 0;
        
        grid.innerHTML = `
            <div class="profile-stat-box">
                <p class="profile-stat-label">Total Games</p>
                <p class="profile-stat-value">${total}</p>
            </div>
            <div class="profile-stat-box">
                <p class="profile-stat-label">Games Won</p>
                <p class="profile-stat-value text-success">${wins}</p>
            </div>
            <div class="profile-stat-box">
                <p class="profile-stat-label">Win Rate</p>
                <p class="profile-stat-value text-accent">${winrate}%</p>
            </div>
            <div class="profile-stat-box">
                <p class="profile-stat-label">Games Played</p>
                <p class="profile-stat-value">${new Set(matches.map(m => m.matches.game_id)).size}</p>
            </div>
        `;
        return;
    }

    const config = GAME_CONFIGS[gameId];
    if (!config) return;

    const calculatedStats = {};
    
    const total = matches.length;
    const wins = matches.filter(m => m.outcome === "win").length;
    const losses = matches.filter(m => m.outcome === "loss").length;

    calculatedStats.total = total;
    calculatedStats.wins = wins;
    calculatedStats.losses = losses;
    calculatedStats.winrate = total > 0 ? Math.round((wins / total) * 100) : 0;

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
        const type = m.match_type === 'ai' ? 'vs AI' : 'vs Player';
        
        const config = GAME_CONFIGS[m.game_id] || {
            name: m.game_id.toUpperCase(),
            formatMatchStats: () => "Stats unavailable"
        };

        const outcomeClass = match.outcome === 'win' ? 'win' : (match.outcome === 'loss' ? 'loss' : 'draw');
        const outcomeText = match.outcome === 'draw' ? 'DRAW' : match.outcome.toUpperCase();

        return `
            <div class="match-card ${outcomeClass}">
                <div class="match-info">
                    <h4>${config.name} <span style="color:var(--text-faint); font-size:10px; margin-left:5px;">(${type})</span></h4>
                    <p>${date} · ${config.formatMatchStats(match.stats)}</p>
                </div>
                <div class="match-outcome">${outcomeText}</div>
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
        const { error } = await supabaseClient.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: window.location.origin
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
            .select("is_admin, theme")
            .eq("id", session.user.id)
            .single();

        const isAdmin = profile ? profile.is_admin : false;

        // Sync Theme from Database
        if (profile && profile.theme) {
            const isLight = profile.theme === "light";
            applyTheme(isLight);
            localStorage.setItem("arcadeTheme", profile.theme);
        }
        
        // 2. Set the display name
        let displayName = session.user.email.split("@")[0].toUpperCase();
        if (isAdmin) displayName = "ADMIN"; // Or keep their name and add an icon
        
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
        
        // Remove admin button if it exists
        const adminBtn = document.getElementById("dropdown-admin");
        if (adminBtn) adminBtn.remove();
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
    });
});

// Load Bugs (Admin)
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
                <h4>${bug.username || 'Anonymous'} <span style="color:#777e95">· ${new Date(bug.created_at).toLocaleDateString()}</span></h4>
                <div style="display: flex; gap: 8px; margin-top: 5px;">
                    <span class="tag hub-tag">${bug.type.toUpperCase()}</span>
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
                <h4>${player.username} ${player.is_admin ? '👑' : ''}</h4>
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
    const dot = document.getElementById("profile-notification-dot");
    const dropdownDot = document.getElementById("dropdown-my-reports-dot");
    
    if ((!dot && !dropdownDot) || !window.currentUser) {
        if (dot) dot.classList.add("hidden");
        if (dropdownDot) dropdownDot.classList.add("hidden");
        return;
    }
    
    // Look for any resolved reports that haven't been read yet
    const { data, error } = await supabaseClient
        .from("bug_reports")
        .select("id")
        .eq("user_id", window.currentUser.id)
        .eq("is_resolved", true)
        .eq("is_read_by_user", false);
        
    if (!error && data && data.length > 0) {
        if (dot) dot.classList.remove("hidden");
        if (dropdownDot) dropdownDot.classList.remove("hidden");
    } else {
        if (dot) dot.classList.add("hidden");
        if (dropdownDot) dropdownDot.classList.add("hidden");
    }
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
        
        // Hide BOTH dots immediately
        const dot = document.getElementById("profile-notification-dot");
        const dropdownDot = document.getElementById("dropdown-my-reports-dot");
        
        if (dot) dot.classList.add("hidden");
        if (dropdownDot) dropdownDot.classList.add("hidden");
        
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
                    <span class="tag hub-tag">${bug.type.toUpperCase()}</span>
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