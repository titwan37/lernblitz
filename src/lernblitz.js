/* =========================================================================
   1. CONSTANTS, FAST OPENROUTER POOL & GLOBAL STATE
   ========================================================================= */
const STORAGE_KEYS = {
    LEADERBOARD: 'lernblitz_leaderboard_v1',
    PROFILE: 'lernblitz_profile_v1',
    SETTINGS: 'lernblitz_settings_v2',
    QUIZ_CACHE: 'lernblitz_quiz_cache_v2',
    OPENROUTER_KEY: 'lernblitz_openrouter_key',
    DASHSCOPE_KEY: 'lernblitz_dashscope_key'
};

// OpenRouter auto-router for currently available free models (avoids 404s on retired :free slugs)
const OPENROUTER_FAST_MODELS = [
    'openrouter/free'
];

// Set your OpenRouter key here or enter it once in the UI ("Turbo-Einstellungen")
const DEFAULT_OPENROUTER_KEY = (typeof window !== 'undefined' && window.__LERNBLITZ_ENV__ && window.__LERNBLITZ_ENV__.OPENROUTER_API_KEY) || '';
const DEFAULT_DASHSCOPE_KEY = (typeof window !== 'undefined' && window.__LERNBLITZ_ENV__ && window.__LERNBLITZ_ENV__.DASHSCOPE_API_KEY) || '';

let currentLang = 'de';

function t(key, params = {}) {
    const dict = (typeof I18N !== 'undefined' && I18N && (I18N[currentLang] || I18N.de)) || {};
    let str = dict[key] || (typeof I18N !== 'undefined' && I18N && I18N.de && I18N.de[key]) || key;
    for (const [k, v] of Object.entries(params)) {
        str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
    return str;
}

const LEVELS = [
    { key: 'level_1', name: 'Anfänger', minXp: 0 },
    { key: 'level_2', name: 'Lernender', minXp: 500 },
    { key: 'level_3', name: 'Kenner', minXp: 1500 },
    { key: 'level_4', name: 'Experte', minXp: 3500 },
    { key: 'level_5', name: 'Meister', minXp: 7000 },
    { key: 'level_6', name: 'Legende', minXp: 12000 }
];

const BADGE_DEFS = [
    { id: 'first_finish', icon: '🎯', titleKey: 'badge_first_finish_title', descKey: 'badge_first_finish_desc', title: 'Erster Abschluss', desc: 'Schließe dein erstes 20-Fragen-Quiz ab.' },
    { id: 'blitz_answer', icon: '⚡', titleKey: 'badge_blitz_answer_title', descKey: 'badge_blitz_answer_desc', title: 'Blitzantwort', desc: 'Beantworte eine Frage in unter 3 Sekunden richtig.' },
    { id: 'streak_5', icon: '🔥', titleKey: 'badge_streak_5_title', descKey: 'badge_streak_5_desc', title: '5er-Serie', desc: 'Erreiche 5 richtige Antworten in Folge.' },
    { id: 'streak_10', icon: '💥', titleKey: 'badge_streak_10_title', descKey: 'badge_streak_10_desc', title: '10er-Serie', desc: 'Erreiche 10 richtige Antworten in Folge.' },
    { id: 'perfect_20', icon: '👑', titleKey: 'badge_perfect_20_title', descKey: 'badge_perfect_20_desc', title: 'Perfekte 20/20', desc: 'Beantworte alle 20 Fragen fehlerfrei.' },
    { id: 'knowledge_hunter', icon: '🦉', titleKey: 'badge_knowledge_hunter_title', descKey: 'badge_knowledge_hunter_desc', title: 'Wissensjäger', desc: 'Sammle insgesamt 50 richtige Antworten.' }
];

let state = {
    activeTab: 'lesson',
    lesson: null,           // { filename, text, wordCount, isSample, hash }
    baseQuestions: [],      // Up to 20 generated questions
    quiz: null,             // Active quiz session state
    leaderboardSort: 'score',
    soundEnabled: true,
    darkMode: false,
    provider: 'openrouter', // 'openrouter' | 'qwen' | 'ollama' | 'local'
    instantStart: true,
    quizLength: Math.min(25, Math.max(5, Number(localStorage.getItem('lernblitz_quiz_length')) || 20)),     // Start immediately once first 5 questions arrive
    generationInFlight: false,
    waitingForNextBatch: false,
    lastSavedRecordId: null
};

/* =========================================================================
   2. PWA SETUP & PDF.JS WORKER
   ========================================================================= */
function initPWA() {
    try {
        const iconUrl = document.getElementById('app-icon').getAttribute('href');
        const manifest = {
            name: 'LernBlitz – Gamifizierte Schnelllern-Quiz-PWA',
            short_name: 'LernBlitz',
            lang: 'de',
            start_url: '.',
            display: 'standalone',
            background_color: '#030712',
            theme_color: '#4f46e5',
            icons: [
                { src: iconUrl, sizes: '192x192', type: 'image/svg+xml' },
                { src: iconUrl, sizes: '512x512', type: 'image/svg+xml' }
            ]
        };
        const blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
        document.getElementById('dynamic-manifest').setAttribute('href', URL.createObjectURL(blob));
    } catch (e) { }

    if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
        try {
            const swCode = `
              const CACHE = 'lernblitz-v2';
              self.addEventListener('install', () => self.skipWaiting());
              self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
              self.addEventListener('fetch', e => {
                if (e.request.method !== 'GET') return;
                e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
              });
            `;
            navigator.serviceWorker.register(URL.createObjectURL(new Blob([swCode], { type: 'application/javascript' }))).catch(() => { });
        } catch (e) { }
    }

    function updateNetworkPill() {
        const pill = document.getElementById('network-pill');
        if (!pill) return;
        if (navigator.onLine) {
            pill.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono-num font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25';
            pill.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Online';
        } else {
            pill.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono-num font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25';
            pill.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>Offline';
        }
    }
    window.addEventListener('online', updateNetworkPill);
    window.addEventListener('offline', updateNetworkPill);
    updateNetworkPill();

    if (window.pdfjsLib) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
}

/* =========================================================================
   3. WEB AUDIO API CHIMES
   ========================================================================= */
let audioCtx = null;
function playChime(type) {
    if (!state.soundEnabled) return;
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;

        if (type === 'finish') {
            [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
                const o = audioCtx.createOscillator();
                const g = audioCtx.createGain();
                o.type = 'sine';
                o.connect(g);
                g.connect(audioCtx.destination);
                const t = now + idx * 0.08;
                o.frequency.setValueAtTime(freq, t);
                g.gain.setValueAtTime(0.11, t);
                g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
                o.start(t);
                o.stop(t + 0.3);
            });
            return;
        }

        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        if (type === 'correct') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(523.25, now);
            osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.11);
            gain.gain.setValueAtTime(0.13, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
        } else {
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(240, now);
            osc.frequency.exponentialRampToValueAtTime(160, now + 0.16);
            gain.gain.setValueAtTime(0.13, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        }
        osc.start(now);
        osc.stop(now + 0.24);
    } catch (e) { }
}

/* =========================================================================
   4. PERSISTENCE, LESSON CACHE & SETTINGS
   ========================================================================= */
function hashText(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return 'h_' + (h >>> 0).toString(36) + '_' + str.length;
}

function getCachedQuiz(lessonHash) {
    try {
        const cache = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUIZ_CACHE) || '{}');
        const entry = cache[lessonHash];
        const minCount = state.quizLength || 20;
        if (entry && Array.isArray(entry.questions) && entry.questions.length >= minCount) {
            return entry.questions;
        }
    } catch (e) { }
    return null;
}

function saveCachedQuiz(lessonHash, questions) {
    if (!lessonHash || !Array.isArray(questions) || questions.length < 5) return;
    try {
        const cache = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUIZ_CACHE) || '{}');
        cache[lessonHash] = { questions: questions.slice(0, 25), savedAt: Date.now() };
        // Keep max 15 lessons in localStorage
        const keys = Object.keys(cache).sort((a, b) => (cache[b].savedAt || 0) - (cache[a].savedAt || 0));
        const trimmed = {};
        keys.slice(0, 15).forEach(k => { trimmed[k] = cache[k]; });
        localStorage.setItem(STORAGE_KEYS.QUIZ_CACHE, JSON.stringify(trimmed));
    } catch (e) { }
}

function clearQuizCache() {
    try { localStorage.removeItem(STORAGE_KEYS.QUIZ_CACHE); } catch (e) { }
    document.getElementById('cache-banner')?.classList.add('hidden');
    showToast(t('toast_cache_cleared'), 'info');
}

function loadProfile() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.PROFILE);
        if (raw) return JSON.parse(raw);
    } catch (e) { }
    return { playerName: 'Lernprofi', xp: 0, quizzesPlayed: 0, totalCorrect: 0, bestStreak: 0, badges: [] };
}

function saveProfile(profile) {
    try { localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(profile)); } catch (e) { }
    renderHeaderProfile();
    renderAchievements();
}

function loadLeaderboard() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.LEADERBOARD);
        if (raw) return JSON.parse(raw);
    } catch (e) { }
    return [];
}

function saveLeaderboard(entries) {
    try { localStorage.setItem(STORAGE_KEYS.LEADERBOARD, JSON.stringify(entries)); } catch (e) { }
}

function loadSettings() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
        if (raw) {
            const s = JSON.parse(raw);
            state.soundEnabled = s.soundEnabled !== false;
            state.darkMode = !!s.darkMode;
            state.provider = s.provider || 'openrouter';
            state.instantStart = s.instantStart !== false;
        } else {
            state.darkMode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        }
    } catch (e) { }
    applyTheme();
    applySoundIcon();
}

function saveSettings() {
    try {
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify({
            soundEnabled: state.soundEnabled,
            darkMode: state.darkMode,
            provider: state.provider,
            instantStart: state.instantStart
        }));
    } catch (e) { }
}

function toggleTheme() {
    state.darkMode = !state.darkMode;
    applyTheme();
    saveSettings();
}

function applyTheme() {
    document.documentElement.classList.toggle('dark', state.darkMode);
    document.getElementById('theme-icon-sun')?.classList.toggle('hidden', !state.darkMode);
    document.getElementById('theme-icon-moon')?.classList.toggle('hidden', state.darkMode);
}

function toggleSound() {
    state.soundEnabled = !state.soundEnabled;
    applySoundIcon();
    saveSettings();
    showToast(state.soundEnabled ? t('toast_sound_on') : t('toast_sound_off'), 'info');
}

function applySoundIcon() {
    document.getElementById('sound-icon-on')?.classList.toggle('hidden', !state.soundEnabled);
    document.getElementById('sound-icon-off')?.classList.toggle('hidden', state.soundEnabled);
}

function openSettingsModal() {
    document.getElementById('settings-provider').value = state.provider;
    document.getElementById('settings-instant-start').checked = state.instantStart;
    document.getElementById('settings-openrouter-key').value = localStorage.getItem(STORAGE_KEYS.OPENROUTER_KEY) || DEFAULT_OPENROUTER_KEY;
    document.getElementById('settings-dashscope-key').value = localStorage.getItem(STORAGE_KEYS.DASHSCOPE_KEY) || DEFAULT_DASHSCOPE_KEY;
    const resBox = document.getElementById('llm-endpoint-test-results');
    if (resBox) {
        resBox.classList.add('hidden');
        resBox.innerHTML = '';
    }
    const m = document.getElementById('settings-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
}

function closeSettingsModal() {
    const m = document.getElementById('settings-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
}

function saveSettingsFromModal() {
    state.provider = document.getElementById('settings-provider').value;
    state.instantStart = document.getElementById('settings-instant-start').checked;
    const orKey = document.getElementById('settings-openrouter-key').value.trim();
    const dsKey = document.getElementById('settings-dashscope-key').value.trim();
    if (orKey) localStorage.setItem(STORAGE_KEYS.OPENROUTER_KEY, orKey);
    else localStorage.removeItem(STORAGE_KEYS.OPENROUTER_KEY);
    if (dsKey) localStorage.setItem(STORAGE_KEYS.DASHSCOPE_KEY, dsKey);
    else localStorage.removeItem(STORAGE_KEYS.DASHSCOPE_KEY);
    saveSettings();
    closeSettingsModal();
    showToast(t('toast_settings_saved'), 'success');
}

async function testLlmEndpoints() {
    const btn = document.getElementById('btn-test-llm-endpoints');
    const box = document.getElementById('llm-endpoint-test-results');
    if (!box) return;
    const orKey = (document.getElementById('settings-openrouter-key')?.value || '').trim() || DEFAULT_OPENROUTER_KEY;
    const dsKey = (document.getElementById('settings-dashscope-key')?.value || '').trim() || DEFAULT_DASHSCOPE_KEY;
    if (btn) btn.disabled = true;
    box.classList.remove('hidden');
    box.innerHTML = '<div class="text-slate-500">Teste Endpunkte…</div>';

    const probe = async (name, fn) => {
        const t0 = performance.now();
        try {
            const detail = await fn();
            const ms = Math.round(performance.now() - t0);
            return `<div class="text-emerald-600 dark:text-emerald-400">✓ ${name}: ${detail} (${ms} ms)</div>`;
        } catch (err) {
            const ms = Math.round(performance.now() - t0);
            return `<div class="text-rose-600 dark:text-rose-400">✗ ${name}: ${err.message} (${ms} ms)</div>`;
        }
    };

    const checks = await Promise.all([
        probe('OpenRouter', async () => {
            if (!orKey) throw new Error('Kein API-Schlüssel');
            const r = await fetch('https://openrouter.ai/api/v1/models', {
                headers: { Authorization: `Bearer ${orKey}` },
                signal: AbortSignal.timeout(8000),
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return 'OK (HTTP 200)';
        }),
        probe('DashScope/Qwen', async () => {
            if (!dsKey) throw new Error('Kein API-Schlüssel');
            const r = await fetch('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models', {
                headers: { Authorization: `Bearer ${dsKey}` },
                signal: AbortSignal.timeout(8000),
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return 'OK (HTTP 200)';
        }),
        probe('IONOS Ollama', async () => {
            const isLocal = window.location.protocol === 'file:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
            const url = isLocal ? 'https://afastudio.ch/api-ionos-ollama/api/tags' : '/api-ionos-ollama/api/tags';
            const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const data = await r.json();
            return `OK (${(data.models || []).length} Modelle)`;
        }),
    ]);

    box.innerHTML = checks.join('');
    if (btn) btn.disabled = false;
}

async function autoProbeFastestLlm() {
    const pill = document.getElementById('llm-status-pill');
    const lamp = document.getElementById('llm-status-lamp');
    const text = document.getElementById('llm-status-text');
    const orKey = localStorage.getItem(STORAGE_KEYS.OPENROUTER_KEY) || DEFAULT_OPENROUTER_KEY;
    const dsKey = localStorage.getItem(STORAGE_KEYS.DASHSCOPE_KEY) || DEFAULT_DASHSCOPE_KEY;
    const isLocal = window.location.protocol === 'file:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const ollamaUrl = isLocal ? 'https://afastudio.ch/api-ionos-ollama/api/tags' : '/api-ionos-ollama/api/tags';

    const probeOne = async (provider, label, fn) => {
        const t0 = performance.now();
        await fn();
        return { provider, label, ms: Math.round(performance.now() - t0) };
    };

    const tasks = [];
    if (orKey) {
        tasks.push(probeOne('openrouter', 'OpenRouter', async () => {
            const r = await fetch('https://openrouter.ai/api/v1/models', {
                headers: { Authorization: `Bearer ${orKey}` },
                signal: AbortSignal.timeout(8000),
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
        }));
    }
    if (dsKey) {
        tasks.push(probeOne('qwen', 'Qwen', async () => {
            const r = await fetch('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models', {
                headers: { Authorization: `Bearer ${dsKey}` },
                signal: AbortSignal.timeout(8000),
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
        }));
    }
    tasks.push(probeOne('ollama', 'Ollama', async () => {
        const r = await fetch(ollamaUrl, { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
    }));

    const settled = await Promise.allSettled(tasks);
    const ok = settled
        .filter((s) => s.status === 'fulfilled')
        .map((s) => s.value)
        .sort((a, b) => a.ms - b.ms);

    if (ok.length > 0) {
        const cloud = ok.filter((x) => x.provider === 'openrouter' || x.provider === 'qwen');
        const fastest = cloud.length > 0 ? cloud[0] : ok[0];
        state.provider = fastest.provider;
        diagLog('INFO', `Auto-selected LLM: ${fastest.label}`, `${fastest.ms} ms`);
        saveSettings();
        if (pill && lamp && text) {
            pill.className = 'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-mono-num font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 transition';
            lamp.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500';
            text.textContent = `${fastest.label} · ${fastest.ms}ms`;
        }
    } else if (pill && lamp && text) {
        lamp.className = 'w-1.5 h-1.5 rounded-full bg-amber-500';
        text.textContent = 'Local';
    }
}

/* =========================================================================
   5. UI UTILITIES (Toast, Confirm Modal, Tabs)
   ========================================================================= */
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const colors = {
        info: 'bg-slate-900 dark:bg-slate-800 text-white border-slate-700',
        success: 'bg-emerald-600 text-white border-emerald-500',
        error: 'bg-rose-600 text-white border-rose-500',
        warning: 'bg-amber-400 text-slate-950 border-amber-300'
    };
    const el = document.createElement('div');
    el.className = `pointer-events-auto px-4 py-3 rounded-xl text-xs font-bold shadow-lg border animate-pop ${colors[type] || colors.info}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(-6px)';
        el.style.transition = 'all 0.25s ease';
        setTimeout(() => el.remove(), 260);
    }, 3000);
}

let confirmCallback = null;
function openConfirmModal(title, message, onConfirm) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    confirmCallback = onConfirm;
    const modal = document.getElementById('confirm-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeConfirmModal() {
    const modal = document.getElementById('confirm-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    confirmCallback = null;
}

function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
    document.getElementById(`view-${tabName}`)?.classList.remove('hidden');

    document.querySelectorAll('.nav-tab-desktop').forEach(btn => {
        const isActive = btn.dataset.tab === tabName;
        btn.className = `nav-tab-desktop flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
            isActive
                ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
        }`;
    });

    document.querySelectorAll('.nav-tab-mobile').forEach(btn => {
        const isActive = btn.dataset.tab === tabName;
        btn.className = `nav-tab-mobile flex flex-col items-center justify-center py-2 rounded-xl text-[11px] font-bold transition ${
            isActive
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
        }`;
    });

    stopSuspenseTicks();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    if (tabName === 'leaderboard') renderLeaderboard();
    if (tabName === 'achievements') renderAchievements();
}

/* =========================================================================
   6. SAMPLE LESSON & FILE UPLOAD (.PDF / .MD)
   ========================================================================= */
const SAMPLE_LESSON_MD = `# Schnellkurs: Künstliche Intelligenz & Moderne Software-Architektur

## 1. Grundlagen der Künstlichen Intelligenz
**Künstliche Intelligenz (KI)** bezeichnet Systeme, die Aufgaben ausführen, für die normalerweise menschliche Intelligenz erforderlich ist. Ein zentrales Teilgebiet ist **Maschinelles Lernen (ML)**, bei dem Algorithmen Muster aus Daten erkennen, statt explizit programmiert zu werden. **Deep Learning** nutzt mehrschichtige künstliche neuronale Netze, um komplexe Daten wie Bilder, Sprache und Text zu verarbeiten.

- **Überwachtes Lernen (Supervised Learning)**: Das Modell lernt anhand von gelabelten Trainingsdaten mit bekannten Ein- und Ausgabepaaren.
- **Unüberwachtes Lernen (Unsupervised Learning)**: Das Modell entdeckt eigenständig verborgene Strukturen oder Cluster in ungelabelten Daten.
- **Bestärkendes Lernen (Reinforcement Learning)**: Ein Agent lernt durch Versuch und Irrtum mithilfe von Belohnungen und Strafen in einer Umgebung.
- **Overfitting (Überanpassung)**: Tritt auf, wenn ein Modell die Trainingsdaten auswendig lernt und bei neuen, unbekannten Daten schlecht generalisiert.

## 2. Große Sprachmodelle (LLMs) & Transformer
Die moderne Sprach-KI basiert auf der **Transformer-Architektur**, die 2017 vorgestellt wurde. Ihr Herzstück ist der **Self-Attention-Mechanismus**, mit dem das Modell Beziehungen zwischen allen Wörtern eines Satzes parallel gewichten kann.

- **Tokenisierung**: Text wird vor der Verarbeitung in kleinere Einheiten (Tokens) zerlegt, etwa Wörter oder Wortteile.
- **Kontextfenster (Context Window)**: Die maximale Anzahl an Tokens, die ein Sprachmodell gleichzeitig in einer Anfrage berücksichtigen kann.
- **Halluzination**: Bezeichnet das Phänomen, dass ein LLM plausibel klingende, aber faktisch falsche Informationen generiert.
- **RAG (Retrieval-Augmented Generation)**: Kombiniert ein Sprachmodell mit einer externen Wissensdatenbank, um aktuelle und faktentreue Antworten zu liefern.
- **Temperatur (Temperature)**: Ein Parameter, der die Kreativität bzw. Zufälligkeit der Wortwahl bei der Textgenerierung steuert.

## 3. Moderne Software-Architektur & Web-Apps
Skalierbare Anwendungen setzen heute häufig auf **Microservices**, bei denen ein System in kleine, unabhängig deploybare Dienste aufgeteilt wird. Im Gegensatz dazu bündelt ein **Monolith** alle Funktionen in einer einzigen ausführbaren Einheit.

- **REST-API**: Ein Architekturstil für Webdienste, der auf zustandslosen HTTP-Anfragen (GET, POST, PUT, DELETE) basiert.
- **GraphQL**: Eine Abfragesprache für APIs, mit der Clients exakt die benötigten Datenfelder anfordern können.
- **Containerisierung (Docker)**: Verpackt eine Anwendung samt all ihrer Abhängigkeiten in ein portables, isoliertes Paket.
- **CI/CD (Continuous Integration / Continuous Deployment)**: Automatisiert das Testen, Bauen und Ausliefern von Software-Änderungen.

## 4. Progressive Web Apps (PWA) & Performance
Eine **Progressive Web App (PWA)** ist eine Webanwendung, die sich wie eine native App verhält und offline funktionieren kann.

- **Service Worker**: Ein Hintergrundskript im Browser, das Netzwerkanfragen abfängt, Caching steuert und Offline-Fähigkeit ermöglicht.
- **Web App Manifest**: Eine JSON-Datei, die Name, Icons, Start-URL und Darstellungsmodus einer PWA definiert.
- **LocalStorage**: Ein browserbasierter Schlüssel-Wert-Speicher, der Daten dauerhaft lokal auf dem Gerät des Nutzers ablegt.
- **Lazy Loading**: Eine Technik zur Performance-Optimierung, bei der Bilder oder Module erst dann geladen werden, wenn sie wirklich benötigt werden.
- **Idempotenz**: Eine Eigenschaft von Operationen, bei der mehrfaches Ausführen dasselbe Ergebnis liefert wie einmaliges Ausführen.`;

function loadSampleLesson() {
    setLoadedLesson('Schnellkurs_KI_und_Architektur.md', SAMPLE_LESSON_MD, true);
    showToast(t('toast_sample_loaded'), 'success');
}

async function handleFile(file) {
    const name = file.name || 'Lektion';
    const lower = name.toLowerCase();
    const spinner = document.getElementById('upload-spinner');

    if (!lower.endsWith('.pdf') && !lower.endsWith('.md') && !lower.endsWith('.markdown')) {
        showToast(t('toast_invalid_file'), 'error');
        return;
    }

    spinner.classList.remove('hidden');
    try {
        const extractedText = (lower.endsWith('.pdf')
            ? await extractTextFromPDF(file)
            : await readMarkdownFile(file)).trim();

        if (extractedText.length < 40) {
            showToast(t('toast_too_short'), 'warning');
            return;
        }
        setLoadedLesson(name, extractedText, false);
        showToast(`"${name}" geladen!`, 'success');
    } catch (err) {
        showToast('Fehler beim Lesen der Datei.', 'error');
    } finally {
        spinner.classList.add('hidden');
    }
}

function readMarkdownFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('FileReader error'));
        reader.readAsText(file, 'UTF-8');
    });
}

async function extractTextFromPDF(file) {
    if (!window.pdfjsLib) throw new Error('PDF.js nicht verfügbar');
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullText = '';
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        fullText += content.items.map(item => item.str).join(' ') + '\n\n';
    }
    return fullText;
}

function setLoadedLesson(filename, text, isSample) {
    const words = text.split(/\s+/).filter(Boolean).length;
    const hash = hashText(text);
    state.lesson = { filename, text, wordCount: words, isSample, hash };

    document.getElementById('lesson-filename').textContent = filename;
    document.getElementById('lesson-meta').textContent = `${words.toLocaleString('de-DE')} Wörter • Bereit für 20 Fragen`;
    document.getElementById('lesson-preview-text').textContent = text;
    document.getElementById('lesson-loaded-card').classList.remove('hidden');

    // Check instant 0ms local cache
    const cached = getCachedQuiz(hash);
    document.getElementById('cache-banner').classList.toggle('hidden', !cached);
}

function toggleLessonPreview() {
    const box = document.getElementById('lesson-preview-box');
    const btn = document.getElementById('btn-toggle-preview');
    const isHidden = box.classList.toggle('hidden');
    btn.textContent = isHidden ? 'Textvorschau anzeigen' : 'Textvorschau ausblenden';
}

function startFromCachedQuiz() {
    if (!state.lesson) return;
    const cached = getCachedQuiz(state.lesson.hash);
    if (!cached) return;
    persistPlayerNameInput();
    const targetCount = state.quizLength || 20;
    state.baseQuestions = cached.slice(0, targetCount);
    state.generationInFlight = false;
    startQuizSession(targetCount);
    showToast(t('toast_cache_started'), 'success');
}

function persistPlayerNameInput() {
    const nameInput = document.getElementById('player-name-input').value.trim();
    if (!nameInput) return;
    const profile = loadProfile();
    profile.playerName = nameInput;
    saveProfile(profile);
}

/* =========================================================================
   7. ULTRA-FAST PARALLEL 4×5 QUIZ ENGINE (OpenRouter + Sofort-Start)
   ========================================================================= */

/**
 * Splits lesson text into N balanced chunks on paragraph/sentence boundaries
 * so each parallel LLM call has a smaller prompt (faster TTFT) and covers
 * a distinct part of the lesson without duplicate questions.
 */
function splitLessonIntoChunks(text, numChunks = 4) {
    const cleaned = text.replace(/\n{3,}/g, '\n\n').trim().slice(0, 16000);
    if (cleaned.length < 700) {
        return Array.from({ length: numChunks }, (_, i) => ({
            text: cleaned,
            focusHint: `Schwerpunkt Teil ${i + 1} von ${numChunks} (unterschiedliche Aspekte!)`
        }));
    }
    const chunkSize = Math.ceil(cleaned.length / numChunks);
    const chunks = [];
    for (let i = 0; i < numChunks; i++) {
        const start = Math.max(0, i * chunkSize - 120);
        const end = Math.min(cleaned.length, (i + 1) * chunkSize + 120);
        chunks.push({
            text: cleaned.slice(start, end),
            focusHint: `Abschnitt ${i + 1}/${numChunks}`
        });
    }
    return chunks;
}

/**
 * Compact prompt: short JSON keys cut output tokens by ~38% = ~38% faster generation.
 */
function buildCompactPrompt(chunkText, count, focusHint) {
    const fullText = (typeof state !== 'undefined' && state.lesson && state.lesson.text) ? state.lesson.text : chunkText;
    const detected = detectContentLanguage(fullText, false);
    return `Create EXACTLY ${count} high-quality, concise multiple-choice questions (${focusHint}) based on the text.
Language requirement: strictly write all questions, options, and explanations in ${detected.name}.
Respond ONLY with valid JSON without markdown fences:
{"q":[{"q":"Question text","o":["A","B","C","D"],"c":0,"e":"1 concise sentence explanation","t":"Topic"}]}
Rules:
- "o" must have exactly 4 plausible options.
- "c" is an integer (0-3) pointing to the correct option.
- No duplicate questions. Ensure clarity and correct grammar.

Text:
"""
${chunkText}
"""`;
}

/**
 * Tolerant JSON parser: strips <think> blocks, markdown fences, and supports
 * both compact (q/o/c/e/t) and verbose (question/options/correctIndex/explanation/topic) schemas.
 */
function parseQuizJsonPayload(rawText) {
    if (!rawText) throw new Error('Empty response');
    let clean = rawText
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/```json\s*/gi, '')
        .replace(/```\s*/g, '')
        .trim();

    let parsed;
    try {
        parsed = JSON.parse(clean);
    } catch {
        const objMatch = clean.match(/\{[\s\S]*\}/);
        const arrMatch = clean.match(/\[[\s\S]*\]/);
        if (objMatch) parsed = JSON.parse(objMatch[0]);
        else if (arrMatch) parsed = JSON.parse(arrMatch[0]);
        else throw new Error('No JSON found in LLM response');
    }

    const rawList = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed.q) ? parsed.q : (Array.isArray(parsed.questions) ? parsed.questions : []));

    return rawList
        .map(item => {
            if (!item || typeof item !== 'object') return null;
            const question = (item.q || item.question || '').toString().trim();
            const options = Array.isArray(item.o) ? item.o : (Array.isArray(item.options) ? item.options : null);
            const rawIdx = item.c !== undefined ? item.c : item.correctIndex;
            const correctIndex = Number(rawIdx);
            const explanation = (item.e || item.explanation || 'Gut gemerkt!').toString().trim();
            const topic = (item.t || item.topic || 'Lektion').toString().trim().slice(0, 28);

            if (!question || !options || options.length !== 4 || Number.isNaN(correctIndex) || correctIndex < 0 || correctIndex > 3) {
                return null;
            }
            return {
                question,
                options: options.map(x => String(x).trim()),
                correctIndex,
                explanation,
                topic
            };
        })
        .filter(Boolean);
}

/**
 * Single fast OpenRouter batch call with per-request timeout and automatic model failover.
 */
async function fetchOpenRouterBatch(chunkText, count, focusHint, batchIdx, apiKey) {
    // Rotate starting model per batch so 4 parallel requests hit 4 different free models simultaneously
    const rotatedModels = [
        ...OPENROUTER_FAST_MODELS.slice(batchIdx % 4),
        ...OPENROUTER_FAST_MODELS.slice(0, batchIdx % 4)
    ];

    const prompt = buildCompactPrompt(chunkText, count, focusHint);
    let lastError = null;

    for (const model of rotatedModels.slice(0, 3)) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 14000);
        const t0 = performance.now();
        diagLog('INFO', `LLM query → OpenRouter [B${batchIdx + 1}]`, model);
        try {
            const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                signal: controller.signal,
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                    'HTTP-Referer': window.location.origin || 'https://afa-studio.ch',
                    'X-Title': 'LernBlitz PWA'
                },
                body: JSON.stringify({
                    model,
                    temperature: 0.25,
                    max_tokens: 1100,
                    messages: [
                        { role: 'system', content: 'You are a fast quiz generator. Reply ONLY with compact, valid JSON. Strictly write all questions, options, and explanations in the exact language of the source text.' },
                        { role: 'user', content: prompt }
                    ]
                })
            });
            clearTimeout(timeoutId);
            if (!res.ok) throw new Error(`HTTP ${res.status} (${model})`);
            const data = await res.json();
            const content = data?.choices?.[0]?.message?.content;
            const parsed = parseQuizJsonPayload(content);
            if (parsed.length >= Math.min(3, count)) {
                const ms = Math.round(performance.now() - t0);
                diagLog('INFO', `LLM reply ← OpenRouter [B${batchIdx + 1}]`, `${model} · ${parsed.length} Q · ${ms} ms`);
                return { questions: parsed.slice(0, count), model };
            }
            throw new Error(`Too few valid questions (${parsed.length}) from ${model}`);
        } catch (err) {
            clearTimeout(timeoutId);
            lastError = err;
            const ms = Math.round(performance.now() - t0);
            diagLog('WARN', `LLM fail ← OpenRouter [B${batchIdx + 1}]`, `${model} · ${err.message} · ${ms} ms`);
            console.warn(`[LernBlitz B${batchIdx + 1}] ${model} failed:`, err.message);
        }
    }
    throw lastError || new Error('OpenRouter batch failed');
}

/**
 * Parallel Qwen-Plus batch call (DashScope).
 */
async function fetchQwenBatch(chunkText, count, focusHint, apiKey) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 16000);
    const t0 = performance.now();
    diagLog('INFO', 'LLM query → DashScope/Qwen', 'qwen-plus');
    try {
        const res = await fetch('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions', {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: 'qwen-plus',
                temperature: 0.25,
                max_tokens: 1600,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: 'Du bist ein schneller Quiz-Generator. Antworte ausschließlich mit validem JSON.' },
                    { role: 'user', content: buildCompactPrompt(chunkText, count, focusHint) }
                ]
            })
        });
        clearTimeout(timeoutId);
        if (!res.ok) throw new Error('Qwen HTTP ' + res.status);
        const data = await res.json();
        const parsed = parseQuizJsonPayload(data?.choices?.[0]?.message?.content);
        if (parsed.length >= Math.min(3, count)) return { questions: parsed.slice(0, count), model: 'qwen-plus' };
        throw new Error('Too few questions from Qwen');
    } catch (err) {
        clearTimeout(timeoutId);
        throw err;
    }
}

/**
 * IONOS Ollama fallback (compact batch).
 */
async function fetchOllamaBatch(chunkText, count, focusHint) {
    const baseUrl = '/api-ionos-ollama';
    const tagsRes = await fetch(`${baseUrl}/api/tags`);
    if (!tagsRes.ok) throw new Error('Ollama unreachable');
    const models = (await tagsRes.json())?.models || [];
    if (!models.length) throw new Error('No Ollama models');
    const modelName = localStorage.getItem('lernblitz_ollama_model') || models[0].name;

    const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: modelName,
            stream: false,
            format: 'json',
            messages: [
                { role: 'system', content: 'Reply ONLY with compact, valid JSON. Strictly write all questions, options, and explanations in the exact language of the source text.' },
                { role: 'user', content: buildCompactPrompt(chunkText, count, focusHint) }
            ]
        })
    });
    if (!res.ok) throw new Error('Ollama HTTP ' + res.status);
    const data = await res.json();
    const parsed = parseQuizJsonPayload(data?.message?.content);
    if (parsed.length >= 3) return { questions: parsed.slice(0, count), model: modelName };
    throw new Error('Invalid Ollama payload');
}

function updateBatchPill(idx, status) {
    const el = document.getElementById(`batch-pill-${idx}`);
    if (!el) return;
    if (status === 'loading') {
        el.className = 'px-2 py-1.5 rounded-lg text-center bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20 animate-pulse';
        el.textContent = `B${idx + 1} ⏳`;
    } else if (status === 'done') {
        el.className = 'px-2 py-1.5 rounded-lg text-center bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30';
        el.textContent = `B${idx + 1} ✓`;
    } else {
        el.className = 'px-2 py-1.5 rounded-lg text-center bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30';
        el.textContent = `B${idx + 1} ⚡`;
    }
}

async function generateAndStartQuiz() {
    if (!state.lesson) {
        showToast(t('toast_no_lesson'), 'warning');
        return;
    }

    persistPlayerNameInput();

    const btn = document.getElementById('btn-generate-start');
    const label = document.getElementById('btn-generate-label');
    const pipeBar = document.getElementById('generation-pipeline-bar');
    const statusEl = document.getElementById('generation-status');
    const timerEl = document.getElementById('gen-timer-readout');

    // Instant local mode selected or offline
    if (state.provider === 'local' || !navigator.onLine) {
        const targetCount = state.quizLength || 20;
        state.baseQuestions = generateQuestionsLocally(state.lesson.text).slice(0, targetCount);
        state.generationInFlight = false;
        startQuizSession(targetCount);
        showToast(t('toast_local_started', { count: targetCount }), 'info');
        return;
    }

    const openRouterKey = localStorage.getItem(STORAGE_KEYS.OPENROUTER_KEY) || DEFAULT_OPENROUTER_KEY;
    const dashScopeKey = localStorage.getItem(STORAGE_KEYS.DASHSCOPE_KEY) || DEFAULT_DASHSCOPE_KEY;

    if (state.provider === 'openrouter' && !openRouterKey) {
        showToast(t('toast_no_api_key'), 'warning');
        openSettingsModal();
        return;
    }

    btn.disabled = true;
    btn.classList.add('opacity-75', 'cursor-wait');
    label.textContent = 'Turbo-Generierung läuft …';
    pipeBar.classList.remove('hidden');
    statusEl.textContent = '4 parallele KI-Batches (je 5 Fragen) gestartet …';

    const genStartMs = performance.now();
    const genTimerInterval = setInterval(() => {
        timerEl.textContent = `${((performance.now() - genStartMs) / 1000).toFixed(1)} s`;
    }, 100);

    for (let i = 0; i < 4; i++) updateBatchPill(i, 'loading');

    const chunks = splitLessonIntoChunks(state.lesson.text, 4);
    const shuffleChunks = document.getElementById('toggle-shuffle-questions').checked;
    const orderedChunks = shuffleChunks ? shuffleArray(chunks) : chunks;

    state.baseQuestions = [];
    state.generationInFlight = true;
    state.waitingForNextBatch = false;
    let quizLaunched = false;

    const handleBatchSuccess = (batchIdx, questions, modelUsed) => {
        updateBatchPill(batchIdx, 'done');
        // Deduplicate by normalized question prefix
        const existingKeys = new Set(state.baseQuestions.map(q => q.question.toLowerCase().slice(0, 48)));
        const fresh = questions.filter(q => !existingKeys.has(q.question.toLowerCase().slice(0, 48)));
        state.baseQuestions.push(...fresh);

        const elapsed = ((performance.now() - genStartMs) / 1000).toFixed(1);
        const targetCount = state.quizLength || 20;
        statusEl.textContent = `${Math.min(state.baseQuestions.length, targetCount)}/${targetCount} Fragen bereit (${elapsed} s)`;

        if (!quizLaunched && state.instantStart && state.baseQuestions.length >= 5) {
            quizLaunched = true;
            startQuizSession(targetCount);
            updateQuizLoadingPill();
            showToast(t('toast_instant_started', { sec: elapsed }), 'success');
        } else if (quizLaunched) {
            appendQuestionsToActiveQuiz(fresh);
        }
    };

    const runSingleBatch = async (chunk, idx) => {
        try {
            if (state.provider === 'openrouter' && openRouterKey) {
                const res = await fetchOpenRouterBatch(chunk.text, 5, chunk.focusHint, idx, openRouterKey);
                handleBatchSuccess(idx, res.questions, res.model);
                return;
            }
            if (state.provider === 'qwen' && dashScopeKey) {
                const res = await fetchQwenBatch(chunk.text, 5, chunk.focusHint, dashScopeKey);
                handleBatchSuccess(idx, res.questions, res.model);
                return;
            }
            if (state.provider === 'ollama') {
                const res = await fetchOllamaBatch(chunk.text, 5, chunk.focusHint);
                handleBatchSuccess(idx, res.questions, res.model);
                return;
            }
            throw new Error('No configured provider key');
        } catch (err) {
            // Secondary cross-provider fallback
            try {
                if (state.provider !== 'openrouter' && openRouterKey) {
                    const res = await fetchOpenRouterBatch(chunk.text, 5, chunk.focusHint, idx, openRouterKey);
                    handleBatchSuccess(idx, res.questions, res.model);
                    return;
                }
                if (state.provider !== 'qwen' && dashScopeKey) {
                    const res = await fetchQwenBatch(chunk.text, 5, chunk.focusHint, dashScopeKey);
                    handleBatchSuccess(idx, res.questions, res.model);
                    return;
                }
            } catch { }
            updateBatchPill(idx, 'fallback');
        }
    };

    // Fire all 4 batches concurrently!
    await Promise.allSettled(orderedChunks.map((chunk, idx) => runSingleBatch(chunk, idx)));

    // Guarantee exactly 20 questions (top up locally if a batch failed)
    if (state.baseQuestions.length < 20) {
        const localFallback = generateQuestionsLocally(state.lesson.text);
        const existingKeys = new Set(state.baseQuestions.map(q => q.question.toLowerCase().slice(0, 48)));
        const filler = localFallback.filter(q => !existingKeys.has(q.question.toLowerCase().slice(0, 48)));
        const targetCount = state.quizLength || 20;
        const needed = Math.max(0, targetCount - state.baseQuestions.length);
        const added = filler.slice(0, needed);
        state.baseQuestions.push(...added);
        if (quizLaunched && added.length > 0) {
            appendQuestionsToActiveQuiz(added);
        }
    }

    const targetCount = state.quizLength || 20;
    state.baseQuestions = state.baseQuestions.slice(0, targetCount);
    state.generationInFlight = false;
    saveCachedQuiz(state.lesson.hash, state.baseQuestions);
    document.getElementById('cache-banner')?.classList.remove('hidden');

    clearInterval(genTimerInterval);
    const totalElapsed = ((performance.now() - genStartMs) / 1000).toFixed(1);

    btn.disabled = false;
    btn.classList.remove('opacity-75', 'cursor-wait');
    label.textContent = `${targetCount}-Fragen-Quiz generieren & starten`;
    pipeBar.classList.add('hidden');

    if (!quizLaunched) {
        startQuizSession(targetCount);
        showToast(t('toast_all_generated', { count: targetCount, sec: totalElapsed }), 'success');
    } else {
        updateQuizLoadingPill();
        if (state.waitingForNextBatch) {
            state.waitingForNextBatch = false;
            nextQuestion();
        }
    }
}

/**
 * Smart offline/local fallback generator (0 ms)
 */
function generateQuestionsLocally(text) {
    const detected = detectContentLanguage(text);
    const isJa = detected.code === 'ja';
    const isId = detected.code === 'id';

    const items = [];
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let currentTopic = isJa ? 'レッスン' : (isId ? 'Materi' : 'Lektion');

    const definitions = [];
    for (const line of lines) {
        if (/^#{1,3}\s+/.test(line)) {
            currentTopic = line.replace(/^#{1,3}\s+/, '').replace(/^\d+\.\s*/, '').trim().slice(0, 28);
            continue;
        }
        const cleanLine = line.replace(/^[-*•]\s+/, '');
        // Match both standard Latin colon ":" and Japanese full-width colon "："
        const colonMatch = cleanLine.match(/^\*{0,2}([^:*：]{2,65})\*{0,2}\s*[:：]\s*(.{10,})$/);
        if (colonMatch) {
            definitions.push({
                term: colonMatch[1].replace(/\*\*/g, '').trim(),
                def: colonMatch[2].replace(/\*\*/g, '').trim(),
                topic: currentTopic
            });
        }
    }

    const allDefs = definitions.map(d => d.def);
    const allTerms = definitions.map(d => d.term);

    // Build Term <-> Definition pairs
    definitions.forEach((entry, idx) => {
        const distractors = shuffleArray(allDefs.filter((_, i) => i !== idx)).slice(0, 3);
        const placeholder = isJa ? 'テキストで定義されていない用語' : (isId ? 'Konsep lain yang tidak tercantum' : 'Nicht definierter Begriff');
        while (distractors.length < 3) distractors.push(placeholder);

        // Question A: Term -> Definition
        let qTextA = `Was beschreibt den Begriff „${entry.term}“ am besten?`;
        if (isJa) qTextA = `「${entry.term}」の説明として最も適切なものはどれですか？`;
        else if (isId) qTextA = `Apa penjelasan yang paling tepat untuk istilah "${entry.term}"?`;

        items.push({
            question: qTextA,
            options: [entry.def, ...distractors],
            correctIndex: 0,
            explanation: `${entry.term}: ${entry.def}`,
            topic: entry.topic
        });

        // Question B: Definition -> Term
        if (definitions.length >= 4) {
            const termDistractors = shuffleArray(allTerms.filter((_, i) => i !== idx)).slice(0, 3);
            let qTextB = `Welcher Begriff passt zu folgender Beschreibung: „${entry.def}“?`;
            if (isJa) qTextB = `次の説明に当てはまる用語はどれですか：「${entry.def}」`;
            else if (isId) qTextB = `Istilah manakah yang sesuai dengan deskripsi berikut: "${entry.def}"?`;

            items.push({
                question: qTextB,
                options: [entry.term, ...termDistractors],
                correctIndex: 0,
                explanation: isJa ? `正解は「${entry.term}」です。` : `Jawaban yang benar adalah "${entry.term}".`,
                topic: entry.topic
            });
        }
    });

// Cloze deletion: support Latin sentence ends (. ! ?) and CJK (。)
    const sentenceDelim = isJa ? /(?<=[。！？])\s*/ : /(?<=[.!?])\s+/;
    const sentences = text
        .replace(/^#{1,6}\s+.*$/gm, '')
        .split(sentenceDelim)
        .map(s => s.trim())
        .filter(s => s.length >= 30 && s.length <= 220);

    const boldRegex = isJa ? /[\*「『【]([^\*」』】]{2,20})[\*」』】]/ : /\*\*([^*]{3,40})\*\*/;

    for (const s of sentences) {
        if (items.length >= 24) break;
        const match = s.match(boldRegex);
        if (!match) continue;
        const target = match[1].trim();
        const blanked = s.replace(match[0], '【 ____ 】');
        if (blanked === s) continue;

        const termPool = allTerms.filter(t => t !== target);
        const distractors = shuffleArray(termPool).slice(0, 3);
        while (distractors.length < 3) {
            distractors.push(isJa ? `選択肢 ${distractors.length + 1}` : `Pilihan ${distractors.length + 1}`);
        }

        let clozeQ = `Ergänze die Lücke: „${blanked}“`;
        if (isJa) clozeQ = `空欄に入る適切な言葉を選んでください：「${blanked}」`;
        else if (isId) clozeQ = `Lengkapi bagian yang kosong: "${blanked}"`;

        items.push({
            question: clozeQ,
            options: [target, ...distractors],
            correctIndex: 0,
            explanation: s,
            topic: isJa ? '文脈理解' : 'Pemahaman Teks'
        });
    }

    // Top up to 20
    const result = shuffleArray(items).slice(0, 20);
    while (result.length < 20) {
        const base = result[result.length % Math.max(1, result.length)];
        if (base) {
            result.push({ ...base, question: `(${isJa ? '復習' : 'Review'} #${result.length + 1}) ${base.question}` });
        } else {
            result.push({
                question: isJa ? '読み込んだレッスンに関する質問' : 'Pertanyaan tentang materi pelajaran',
                options: [
                    isJa ? '内容を能動的に思い出すことで学習効果が高まります。' : 'Mengingat secara aktif memperkuat retensi belajar.',
                    isJa ? 'このテキストには内容がありません。' : 'Materi ini tidak memiliki konten.',
                    isJa ? 'クイズとして学習できません。' : 'Materi tidak dapat dipelajari.',
                    isJa ? 'ランダムな数字のみです。' : 'Hanya berisi angka acak.'
                ],
                correctIndex: 0,
                explanation: isJa ? 'アクティブリコール（想起訓練）は非常に効果的な学習手法です。' : 'Active recall adalah metode belajar yang terbukti efektif.',
                topic: isJa ? '学習法' : 'Metode Belajar'
            });
        }
    }
    return result.slice(0, 20);
}

function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

/* =========================================================================
   8. GAMIFIED 20-QUESTION QUIZ ENGINE (Supports Progressive Appending)
   ========================================================================= */
let timerInterval = null;

function prepareQuestionItem(q, shuffleA) {
    const indexedOptions = q.options.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
    const finalOpts = shuffleA ? shuffleArray(indexedOptions) : indexedOptions;
    return {
        question: q.question,
        options: finalOpts.map(o => o.text),
        correctIndex: finalOpts.findIndex(o => o.isCorrect),
        explanation: q.explanation || 'Gut gemerkt!',
        topic: q.topic || 'Allgemein'
    };
}

function startQuizSession(expectedTotal = 20) {
    const shuffleQ = document.getElementById('toggle-shuffle-questions').checked;
    const shuffleA = document.getElementById('toggle-shuffle-answers').checked;

    let prepared = state.baseQuestions.map(q => prepareQuestionItem(q, shuffleA));
    if (shuffleQ) prepared = shuffleArray(prepared);

    state.quiz = {
        questions: prepared,
        expectedTotal,
        shuffleQ,
        shuffleA,
        currentIndex: 0,
        score: 0,
        correctCount: 0,
        streak: 0,
        maxStreak: 0,
        startTime: Date.now(),
        questionStartTime: Date.now(),
        answers: [],
        answeredCurrent: false,
        blitzUnlockedInRun: false
    };

    state.lastSavedRecordId = null;

    document.getElementById('quiz-empty-state').classList.add('hidden');
    document.getElementById('quiz-summary-container').classList.add('hidden');
    document.getElementById('quiz-active-container').classList.remove('hidden');

    switchTab('quiz');
    startLiveTimer();
    renderCurrentQuestion();
    updateQuizLoadingPill();
}

function appendQuestionsToActiveQuiz(newRawQuestions) {
    const qz = state.quiz;
    if (!qz || !newRawQuestions.length) return;

    const prepared = newRawQuestions.map(q => prepareQuestionItem(q, qz.shuffleA));
    const roomLeft = Math.max(0, qz.expectedTotal - qz.questions.length);
    if (roomLeft <= 0) return;

    const toAdd = prepared.slice(0, roomLeft);
    // Keep played + current question intact, shuffle only the unplayed tail if shuffleQ is on
    const playedAndCurrent = qz.questions.slice(0, qz.currentIndex + 1);
    let unplayedTail = [...qz.questions.slice(qz.currentIndex + 1), ...toAdd];
    if (qz.shuffleQ) unplayedTail = shuffleArray(unplayedTail);
    qz.questions = [...playedAndCurrent, ...unplayedTail];

    updateQuizLoadingPill();

    // If user already tapped "Weiter" while waiting for the next batch, advance immediately
    if (state.waitingForNextBatch && qz.currentIndex < qz.questions.length - 1) {
        state.waitingForNextBatch = false;
        nextQuestion();
    }
}

function updateQuizLoadingPill() {
    const pill = document.getElementById('quiz-loading-pill');
    const txt = document.getElementById('quiz-loading-text');
    if (!pill || !state.quiz) return;
    if (state.generationInFlight && state.quiz.questions.length < state.quiz.expectedTotal) {
        pill.classList.remove('hidden');
        txt.textContent = `${state.quiz.questions.length}/${state.quiz.expectedTotal} geladen`;
    } else {
        pill.classList.add('hidden');
    }
}

function replayQuizShuffled() {
    if (!state.baseQuestions || state.baseQuestions.length < 20) {
        switchTab('lesson');
        return;
    }
    document.getElementById('toggle-shuffle-questions').checked = true;
    document.getElementById('toggle-shuffle-answers').checked = true;
    startQuizSession(20);
    showToast(t('toast_reshuffled'), 'info');
}

function startLiveTimer() {
    stopLiveTimer();
    timerInterval = setInterval(() => {
        if (!state.quiz) return;
        const elapsedSec = Math.floor((Date.now() - state.quiz.startTime) / 1000);
        document.getElementById('quiz-timer-val').textContent = formatTime(elapsedSec);
    }, 250);
}

function stopLiveTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

function formatTime(totalSeconds) {
    const m = Math.floor(totalSeconds / 60);
    const s = Math.floor(totalSeconds % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getComboMultiplier(streak) {
    if (streak >= 10) return 3;
    if (streak >= 5) return 2;
    if (streak >= 3) return 1.5;
    return 1;
}

function renderCurrentQuestion() {
    const qz = state.quiz;
    const q = qz.questions[qz.currentIndex];
    if (!q) return;

    // Stop previous audio when advancing to a new question
    stopSuspenseTicks();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    qz.answeredCurrent = false;
    qz.questionStartTime = Date.now();

    const totalDisplay = Math.max(qz.expectedTotal, qz.questions.length);
    document.getElementById('quiz-progress-label').textContent = `Frage ${qz.currentIndex + 1} / ${totalDisplay}`;
    document.getElementById('quiz-topic-badge').textContent = q.topic;
    document.getElementById('quiz-score-val').textContent = qz.score.toLocaleString('de-DE');
    document.getElementById('quiz-streak-val').textContent = qz.streak;
    document.getElementById('quiz-multiplier-val').textContent = `×${getComboMultiplier(qz.streak)}`;
    document.getElementById('quiz-progress-bar').style.width = `${((qz.currentIndex + 1) / totalDisplay) * 100}%`;

    document.getElementById('quiz-question-text').textContent = q.question;
    document.getElementById('quiz-feedback-box').classList.add('hidden');
    document.getElementById('quiz-next-row').classList.add('hidden');

    // Question header with speaker icon
    const qTextEl = document.getElementById('quiz-question-text');
    qTextEl.innerHTML = `
      <div class="flex items-start justify-between gap-3">
        <span>${escapeHtml(q.question)}</span>
        <button id="btn-speak-question" type="button" 
          title="Frage vorlesen" aria-label="Vorlesen"
          class="shrink-0 p-2 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-500 hover:text-indigo-600 transition">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.536 8.464a5 5 0 010 7.072M18.364 5.636a9 9 0 010 12.728M11 5L6 9H2v6h4l5 4V5z"/>
          </svg>
        </button>
      </div>
    `;

    document.getElementById('btn-speak-question').addEventListener('click', () => {
        const sourceText = (state.lesson && state.lesson.text) ? state.lesson.text : q.question;
        const lang = (sourceText.length > 80 && typeof detectContentLanguage === 'function')
            ? detectContentLanguage(sourceText, false).code
            : currentLang;
        speakQuestionWithOptions(q, lang);
    });

    if (state.soundEnabled) {
        const sourceText = (state.lesson && state.lesson.text) ? state.lesson.text : q.question;
        const lang = (sourceText.length > 80 && typeof detectContentLanguage === 'function')
            ? detectContentLanguage(sourceText, false).code
            : currentLang;
        speakQuestionWithOptions(q, lang);
    }

    const grid = document.getElementById('quiz-options-grid');
    grid.innerHTML = '';
    const letters = ['A', 'B', 'C', 'D'];

    q.options.forEach((optText, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.idx = idx;
        btn.className = 'quiz-opt-btn w-full text-left p-4 rounded-2xl border-2 border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:border-indigo-500 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 active:scale-[0.99] flex items-start gap-3.5';
        btn.innerHTML = `
          <span class="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border font-mono-num font-bold text-sm flex items-center justify-center shrink-0 mt-0.5">
            ${letters[idx]}
          </span>
          <span class="text-sm sm:text-base font-medium leading-snug pt-1">${escapeHtml(optText)}</span>
        `;
        btn.addEventListener('click', () => selectAnswer(idx));
        grid.appendChild(btn);
    });
}

function selectAnswer(selectedIdx) {
    const qz = state.quiz;
    if (!qz || qz.answeredCurrent) return;
    qz.answeredCurrent = true;

    const q = qz.questions[qz.currentIndex];
    const elapsedSec = Math.max(0.1, (Date.now() - qz.questionStartTime) / 1000);
    const isCorrect = selectedIdx === q.correctIndex;

    let pointsEarned = 0;
    if (isCorrect) {
        qz.correctCount++;
        qz.streak++;
        if (qz.streak > qz.maxStreak) qz.maxStreak = qz.streak;
        if (elapsedSec < 3.0) qz.blitzUnlockedInRun = true;

        const speedBonus = Math.max(0, Math.round((15 - elapsedSec) * 5));
        pointsEarned = Math.round((100 + speedBonus) * getComboMultiplier(qz.streak));
        qz.score += pointsEarned;
        playChime('correct');
    } else {
        qz.streak = 0;
        playChime('wrong');
    }

    qz.answers.push({
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        selectedIndex: selectedIdx,
        isCorrect,
        timeSec: Number(elapsedSec.toFixed(1)),
        pointsEarned,
        explanation: q.explanation
    });

    stopSuspenseTicks();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    playAnswerSound(isCorrect);

    document.getElementById('quiz-score-val').textContent = qz.score.toLocaleString('de-DE');
    document.getElementById('quiz-streak-val').textContent = qz.streak;
    document.getElementById('quiz-multiplier-val').textContent = `×${getComboMultiplier(qz.streak)}`;

    document.querySelectorAll('.quiz-opt-btn').forEach((btn, idx) => {
        btn.disabled = true;
        if (idx === q.correctIndex) {
            btn.className = 'quiz-opt-btn w-full text-left p-4 rounded-2xl border-2 border-emerald-500 bg-emerald-500/15 flex items-start gap-3.5';
        } else if (idx === selectedIdx && !isCorrect) {
            btn.className = 'quiz-opt-btn w-full text-left p-4 rounded-2xl border-2 border-rose-500 bg-rose-500/15 animate-shake flex items-start gap-3.5';
        } else {
            btn.classList.add('opacity-45');
        }
    });

    const fbBox = document.getElementById('quiz-feedback-box');
    const fbTitle = document.getElementById('quiz-feedback-title');
    const fbExp = document.getElementById('quiz-feedback-explanation');
    const fbDelta = document.getElementById('quiz-points-delta');

    fbBox.classList.remove('hidden');
    if (isCorrect) {
        fbBox.className = 'rounded-2xl p-4 border animate-pop bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-100';
        fbTitle.textContent = t('feedback_correct', { sec: elapsedSec.toFixed(1) });
        fbDelta.className = 'shrink-0 font-mono-num text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-600 text-white';
        fbDelta.textContent = `+${pointsEarned} Pkt`;
    } else {
        fbBox.className = 'rounded-2xl p-4 border animate-pop bg-rose-500/10 border-rose-500/30 text-rose-900 dark:text-rose-100';
        fbTitle.textContent = t('feedback_wrong', { sec: elapsedSec.toFixed(1) });
        fbDelta.className = 'shrink-0 font-mono-num text-xs font-bold px-2.5 py-1 rounded-lg bg-rose-600 text-white';
        fbDelta.textContent = `Serie zurückgesetzt`;
    }
    fbExp.textContent = q.explanation;

    const nextBtn = document.getElementById('btn-next-question');
    const isLast = !state.generationInFlight && qz.currentIndex >= qz.questions.length - 1;
    nextBtn.disabled = false;
    nextBtn.textContent = isLast ? 'Auswertung anzeigen →' : 'Weiter →';
    document.getElementById('quiz-next-row').classList.remove('hidden');
}

function nextQuestion() {
    const qz = state.quiz;
    if (!qz || !qz.answeredCurrent) return;

    if (qz.currentIndex < qz.questions.length - 1) {
        qz.currentIndex++;
        renderCurrentQuestion();
    } else if (state.generationInFlight) {
        // Ultra-fast player caught up to background batches: wait briefly and auto-advance
        state.waitingForNextBatch = true;
        const nextBtn = document.getElementById('btn-next-question');
        nextBtn.disabled = true;
        nextBtn.textContent = 'Nächste Fragen laden …';
    } else {
        finishQuiz();
    }
}

/* =========================================================================
   9. END-OF-QUIZ SUMMARY, XP, BADGES & CONFETTI
   ========================================================================= */
function finishQuiz() {
    stopLiveTimer();
    playChime('finish');

    const qz = state.quiz;
    const totalTimeSec = Math.max(1, Math.round((Date.now() - qz.startTime) / 1000));
    const avgTimeSec = qz.answers.reduce((sum, a) => sum + a.timeSec, 0) / Math.max(1, qz.answers.length);
    const totalQ = qz.questions.length;
    const pct = Math.round((qz.correctCount / totalQ) * 100);

    const profile = loadProfile();
    const xpEarned = Math.round(qz.score * 0.25 + qz.correctCount * 15);
    profile.xp += xpEarned;
    profile.quizzesPlayed += 1;
    profile.totalCorrect += qz.correctCount;
    if (qz.maxStreak > profile.bestStreak) profile.bestStreak = qz.maxStreak;

    const newlyUnlocked = [];
    const unlock = (id) => {
        if (!profile.badges.includes(id)) {
            profile.badges.push(id);
            newlyUnlocked.push(BADGE_DEFS.find(b => b.id === id));
        }
    };

    unlock('first_finish');
    if (qz.blitzUnlockedInRun) unlock('blitz_answer');
    if (qz.maxStreak >= 5) unlock('streak_5');
    if (qz.maxStreak >= 10) unlock('streak_10');
    if (qz.correctCount === totalQ && totalQ >= 20) unlock('perfect_20');
    if (profile.totalCorrect >= 50) unlock('knowledge_hunter');
    saveProfile(profile);

    const record = {
        id: 'rec_' + Date.now(),
        player: profile.playerName || 'Lernprofi',
        lesson: state.lesson ? state.lesson.filename : 'Lektion',
        score: qz.score,
        correct: qz.correctCount,
        total: totalQ,
        totalTimeSec,
        avgTimeSec: Number(avgTimeSec.toFixed(1)),
        dateIso: new Date().toISOString()
    };
    const lb = loadLeaderboard();
    lb.push(record);
    saveLeaderboard(lb);
    state.lastSavedRecordId = record.id;

    document.getElementById('quiz-active-container').classList.add('hidden');
    document.getElementById('quiz-summary-container').classList.remove('hidden');

    let emoji = '💪';
    let headline = t('summary_headline_low');
    if (pct >= 90) { emoji = '🏆'; headline = t('summary_headline_90'); }
    else if (pct >= 70) { emoji = '🎉'; headline = t('summary_headline_70'); }
    else if (pct >= 50) { emoji = '👍'; headline = t('summary_headline_50'); }

    document.getElementById('summary-emoji').textContent = emoji;
    document.getElementById('summary-headline').textContent = headline;
    document.getElementById('summary-lesson-title').textContent = record.lesson;
    document.getElementById('summary-score').textContent = qz.score.toLocaleString();
    document.getElementById('summary-accuracy').textContent = `${qz.correctCount} / ${totalQ} (${pct}%)`;
    document.getElementById('summary-total-time').textContent = formatTime(totalTimeSec);
    document.getElementById('summary-avg-time').textContent = `${avgTimeSec.toFixed(1)} s`;
    document.getElementById('summary-max-streak').textContent = qz.maxStreak;
    const xpBadge = document.getElementById('summary-xp-earned-badge');
    if (xpBadge) xpBadge.textContent = t('summary_xp_earned', { xp: xpEarned });
    document.getElementById('summary-player-name').value = profile.playerName;

    const badgeBox = document.getElementById('summary-new-badges');
    const badgeList = document.getElementById('summary-new-badges-list');
    if (newlyUnlocked.length > 0) {
        badgeBox.classList.remove('hidden');
        badgeList.innerHTML = newlyUnlocked.map(b => `
          <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-400/50 text-xs font-bold">
            <span>${b.icon}</span> ${t(b.titleKey)}
          </span>
        `).join('');
    } else {
        badgeBox.classList.add('hidden');
    }

    stopSuspenseTicks();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    const reviewContainer = document.getElementById('review-list-container');
    reviewContainer.classList.add('hidden');
    document.getElementById('review-chevron').style.transform = 'rotate(0deg)';
    const wrongCount = totalQ - qz.correctCount;
    document.getElementById('review-subtitle').textContent = wrongCount === 0
        ? `Perfekt! Alle ${totalQ} Fragen richtig beantwortet.`
        : `${wrongCount} Fehler zum gezielten Nachlernen • Alle ${totalQ} Fragen ansehen`;

    reviewContainer.innerHTML = qz.answers.map((a, idx) => `
      <div class="p-4 sm:p-5 ${a.isCorrect ? '' : 'bg-rose-500/5'}">
        <span class="font-mono-num text-xs font-bold ${a.isCorrect ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">
          ${a.isCorrect ? t('review_q_correct', { num: idx + 1, sec: a.timeSec }) : t('review_q_wrong', { num: idx + 1, sec: a.timeSec })}
        </span>
        <p class="text-sm font-bold mt-1">${escapeHtml(a.question)}</p>
        ${!a.isCorrect ? `<p class="text-xs text-rose-600 dark:text-rose-400 mt-1.5"><strong>Deine Antwort:</strong> ${escapeHtml(a.options[a.selectedIndex])}</p>` : ''}
        <p class="text-xs text-emerald-700 dark:text-emerald-400 mt-1"><strong>${t('review_correct_answer')}</strong> ${escapeHtml(a.options[a.correctIndex])}</p>
        <p class="text-xs text-slate-600 dark:text-slate-400 mt-1.5 bg-slate-100/80 dark:bg-slate-800/60 p-2.5 rounded-lg">${escapeHtml(a.explanation)}</p>
      </div>
    `).join('');

    if (pct >= 65) launchConfetti();

}

function saveCurrentRecord() {
    const newName = document.getElementById('summary-player-name').value.trim();
    if (!newName) {
        showToast(t('toast_enter_name'), 'warning');
        return;
    }
    const profile = loadProfile();
    profile.playerName = newName;
    saveProfile(profile);
    document.getElementById('player-name-input').value = newName;

    if (state.lastSavedRecordId) {
        const lb = loadLeaderboard();
        const item = lb.find(r => r.id === state.lastSavedRecordId);
        if (item) {
            item.player = newName;
            saveLeaderboard(lb);
        }
    }
    showToast(t('toast_leaderboard_updated'), 'success');
}

function toggleReviewList() {
    const el = document.getElementById('review-list-container');
    const chev = document.getElementById('review-chevron');
    const hidden = el.classList.toggle('hidden');
    chev.style.transform = hidden ? 'rotate(0deg)' : 'rotate(180deg)';
}

function launchConfetti() {
    const canvas = document.getElementById('confetti-canvas');
    canvas.classList.remove('hidden');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const ctx = canvas.getContext('2d');
    const colors = ['#4285f4', '#34a853', '#fbbc04', '#ea4335', '#a855f7'];
    const particles = Array.from({ length: 90 }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * -canvas.height * 0.5,
        w: Math.random() * 8 + 5,
        h: Math.random() * 5 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        vx: (Math.random() - 0.5) * 3,
        vy: Math.random() * 4 + 2.5,
        rot: Math.random() * 360,
        vRot: (Math.random() - 0.5) * 8
    }));
    let frames = 0;
    function draw() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        particles.forEach(p => {
            p.x += p.vx; p.y += p.vy; p.rot += p.vRot;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate((p.rot * Math.PI) / 180);
            ctx.fillStyle = p.color;
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
            ctx.restore();
        });
        if (++frames < 140) requestAnimationFrame(draw);
        else canvas.classList.add('hidden');
    }
    requestAnimationFrame(draw);
}

/* =========================================================================
   10. LEADERBOARD & ACHIEVEMENTS
   ========================================================================= */
function setLeaderboardSort(sortKey) {
    state.leaderboardSort = sortKey;
    renderLeaderboard();
}

function renderLeaderboard() {
    document.querySelectorAll('.lb-sort-btn').forEach(btn => {
        const active = btn.dataset.sort === state.leaderboardSort;
        btn.className = `lb-sort-btn px-3.5 py-2 rounded-xl text-xs font-bold transition ${
            active
                ? 'bg-primary-gradient text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
        }`;
    });

    const allEntries = loadLeaderboard();
    const filterSelect = document.getElementById('lb-lesson-filter');
    const currentFilter = filterSelect.value || 'ALL';
    const lessons = Array.from(new Set(allEntries.map(e => e.lesson)));
    filterSelect.innerHTML = '<option value="ALL">Alle Lektionen</option>' +
        lessons.map(l => `<option value="${escapeHtml(l)}" ${l === currentFilter ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');

    let entries = currentFilter === 'ALL' ? [...allEntries] : allEntries.filter(e => e.lesson === currentFilter);
    if (state.leaderboardSort === 'score') entries.sort((a, b) => b.score - a.score || a.totalTimeSec - b.totalTimeSec);
    else if (state.leaderboardSort === 'speed') entries.sort((a, b) => a.avgTimeSec - b.avgTimeSec || b.score - a.score);
    else entries.sort((a, b) => new Date(b.dateIso) - new Date(a.dateIso));

    const listEl = document.getElementById('leaderboard-list');
    if (entries.length === 0) {
        listEl.innerHTML = `
          <div class="text-center py-10 text-slate-500 dark:text-slate-400">
            <div class="text-4xl mb-2">📊</div>
            <p class="font-bold text-sm">Noch keine Rekorde vorhanden</p>
            <p class="text-xs mt-1">Spiele dein erstes 20-Fragen-Quiz, um dich hier einzutragen!</p>
          </div>`;
        return;
    }

    const medals = ['🥇', '🥈', '🥉'];
    listEl.innerHTML = entries.map((e, idx) => {
        const rankDisplay = idx < 3 ? medals[idx] : `#${idx + 1}`;
        const dateStr = new Date(e.dateIso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
        return `
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/70 border hover:border-indigo-400/60 transition">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-white dark:bg-slate-950 border font-mono-num font-bold text-base flex items-center justify-center shrink-0">
                ${rankDisplay}
              </div>
              <div class="min-w-0">
                <div class="font-bold text-sm truncate">${escapeHtml(e.player)}</div>
                <div class="text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(e.lesson)} • ${dateStr}</div>
              </div>
            </div>
            <div class="grid grid-cols-4 gap-2 sm:gap-4 text-center sm:text-right shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 font-mono-num">
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Punkte</div>
                <div class="text-sm font-bold text-indigo-600 dark:text-indigo-400">${e.score.toLocaleString('de-DE')}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Treffer</div>
                <div class="text-sm font-bold text-emerald-600 dark:text-emerald-400">${e.correct}/${e.total}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Zeit</div>
                <div class="text-sm font-bold">${formatTime(e.totalTimeSec)}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Ø / Frage</div>
                <div class="text-sm font-bold text-amber-600 dark:text-amber-400">${e.avgTimeSec} s</div>
              </div>
            </div>
          </div>`;
    }).join('');
}

function requestClearLeaderboard() {
    openConfirmModal(
        'Rekorde löschen?',
        'Möchtest du wirklich alle Einträge aus der Bestenliste dauerhaft entfernen?',
        () => {
            saveLeaderboard([]);
            renderLeaderboard();
            showToast(t('toast_leaderboard_cleared'), 'info');
        }
    );
}

function getLevelInfo(xp) {
    let current = LEVELS[0], next = LEVELS[1];
    for (let i = 0; i < LEVELS.length; i++) {
        if (xp >= LEVELS[i].minXp) { current = LEVELS[i]; next = LEVELS[i + 1] || null; }
    }
    const progressPct = next ? Math.min(100, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100)) : 100;
    return { current, next, progressPct };
}

function renderHeaderProfile() {
    const profile = loadProfile();
    const { current } = getLevelInfo(profile.xp);
    document.getElementById('header-level-name').textContent = t(current.key || current.name);
    document.getElementById('header-xp').textContent = `${profile.xp.toLocaleString()} XP`;
}

function renderAchievements() {
    const profile = loadProfile();
    const { current, next, progressPct } = getLevelInfo(profile.xp);

    document.getElementById('ach-level-title').textContent = t(current.key || current.name);
    document.getElementById('ach-total-xp').textContent = `${profile.xp.toLocaleString()} XP`;
    document.getElementById('ach-next-level-hint').textContent = next
        ? t('ach_next_level', { xp: (next.minXp - profile.xp).toLocaleString(), next: t(next.key || next.name) })
        : t('ach_max_level');
    document.getElementById('ach-xp-bar').style.width = `${progressPct}%`;
    document.getElementById('stat-quizzes-played').textContent = profile.quizzesPlayed;
    document.getElementById('stat-total-correct').textContent = profile.totalCorrect;
    document.getElementById('stat-best-streak').textContent = profile.bestStreak;

    document.getElementById('achievements-grid').innerHTML = BADGE_DEFS.map(b => {
        const unlocked = profile.badges.includes(b.id);
        return `
          <div class="p-4 rounded-2xl border transition ${
              unlocked
                  ? 'bg-amber-500/10 border-amber-400/50'
                  : 'bg-slate-50/70 dark:bg-slate-900/50 opacity-55 grayscale'
          }">
            <div class="flex items-center gap-3">
              <div class="w-12 h-12 rounded-2xl bg-white dark:bg-slate-950 border flex items-center justify-center text-2xl shrink-0">
                ${b.icon}
              </div>
              <div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <h4 class="font-bold text-sm">${t(b.titleKey)}</h4>
                  ${unlocked ? `<span class="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">${t('badge_unlocked')}</span>` : ''}
                </div>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${t(b.descKey)}</p>
              </div>
            </div>
          </div>`;
    }).join('');
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* =========================================================================
   11. INITIALIZATION (All DOM listeners safely bound after DOMContentLoaded)
   ========================================================================= */
const DIAG_LOGS = [];
function diagLog(level, msg, detail = '') {
    const ts = new Date().toLocaleTimeString();
    const entry = { ts, level, msg, detail };
    DIAG_LOGS.push(entry);
    if (DIAG_LOGS.length > 100) DIAG_LOGS.shift();
    const list = document.getElementById('diag-log-list');
    const count = document.getElementById('diag-count');
    const lamp = document.getElementById('diag-lamp');
    if (count) count.textContent = String(DIAG_LOGS.length);
    if (lamp && level === 'ERROR') lamp.className = 'w-1.5 h-1.5 rounded-full bg-rose-500';
    if (list) {
        const color = level === 'ERROR' ? 'text-rose-400' : level === 'WARN' ? 'text-amber-300' : 'text-emerald-300';
        const row = document.createElement('div');
        row.className = color;
        row.textContent = `[${ts}] [${level}] ${msg}${detail ? ' — ' + detail : ''}`;
        list.appendChild(row);
        list.scrollTop = list.scrollHeight;
    }
}

function toggleDiagConsole() {
    document.getElementById('diag-panel')?.classList.toggle('hidden');
}

function clearDiagLogs() {
    DIAG_LOGS.length = 0;
    const list = document.getElementById('diag-log-list');
    const count = document.getElementById('diag-count');
    const lamp = document.getElementById('diag-lamp');
    if (list) list.innerHTML = '';
    if (count) count.textContent = '0';
    if (lamp) lamp.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400';
}

window.addEventListener('error', (e) => {
    diagLog('ERROR', e.message || 'Uncaught error', `${e.filename || ''}:${e.lineno || 0}`);
});

window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : String(e.reason);
    diagLog('ERROR', 'Unhandled Promise rejection', reason);
});

let I18N = {};

async function loadI18nCatalog() {
    try {
        const res = await fetch('./src/lernblitz_i18n.json');
        if (res.ok) {
            const data = await res.json();
            if (data && typeof data === 'object') {
                I18N = data;
                try { localStorage.setItem('lernblitz_i18n', JSON.stringify(data)); } catch {}
                return;
            }
        }
        diagLog('WARN', `Failed to fetch ./src/lernblitz_i18n.json (HTTP ${res.status})`);
    } catch (err) {
        diagLog('WARN', 'Cannot fetch ./src/lernblitz_i18n.json (use HTTP server instead of file://)', err?.message || String(err));
        try {
            const cached = JSON.parse(localStorage.getItem('lernblitz_i18n') || 'null');
            if (cached && typeof cached === 'object') I18N = cached;
        } catch {}
    }
}

/**
 * Speaks text using the native Web Speech API.
 * @param {string} text - The question or answer text to pronounce.
 * @param {string} [langCode] - Target locale: 'de', 'fr', 'en', 'it', 'ja', 'id'.
 */
let suspenseTickTimer = null;
let suspenseAudioCtx = null;

function playClockTick(isAccent = false) {
    if (!state.soundEnabled) return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!suspenseAudioCtx) suspenseAudioCtx = new AudioCtx();
        if (suspenseAudioCtx.state === 'suspended') suspenseAudioCtx.resume();
        const now = suspenseAudioCtx.currentTime;
        const osc = suspenseAudioCtx.createOscillator();
        const gain = suspenseAudioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(isAccent ? 1200 : 880, now);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        osc.connect(gain);
        gain.connect(suspenseAudioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.05);
    } catch {}
}

function startSuspenseTicks() {
    stopSuspenseTicks();
    if (!state.soundEnabled) return;
    let step = 0;
    playClockTick(true);
    suspenseTickTimer = setInterval(() => {
        step++;
        playClockTick(step % 2 === 0);
    }, 650);
}

function stopSuspenseTicks() {
    if (suspenseTickTimer) {
        clearInterval(suspenseTickTimer);
        suspenseTickTimer = null;
    }
}

function playAnswerSound(isCorrect) {
    if (!state.soundEnabled) return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!suspenseAudioCtx) suspenseAudioCtx = new AudioCtx();
        if (suspenseAudioCtx.state === 'suspended') suspenseAudioCtx.resume();
        const now = suspenseAudioCtx.currentTime;
        const osc = suspenseAudioCtx.createOscillator();
        const gain = suspenseAudioCtx.createGain();
        if (isCorrect) {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(523.25, now);
            osc.frequency.setValueAtTime(659.25, now + 0.08);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
            osc.connect(gain);
            gain.connect(suspenseAudioCtx.destination);
            osc.start(now);
            osc.stop(now + 0.25);
        } else {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(220, now);
            osc.frequency.linearRampToValueAtTime(140, now + 0.22);
            gain.gain.setValueAtTime(0.09, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
            osc.connect(gain);
            gain.connect(suspenseAudioCtx.destination);
            osc.start(now);
            osc.stop(now + 0.26);
        }
    } catch {}
}

function speakQuestionWithOptions(q, langCode) {
    if (!q) return;
    const letters = ['A', 'B', 'C', 'D'];
    const opts = Array.isArray(q.options)
        ? q.options.map((opt, idx) => `${letters[idx] || idx + 1}: ${opt}`).join('. ... ')
        : '';
    const fullText = opts ? `${q.question} ... ${opts}.` : q.question;
    speakText(fullText, langCode, { withSuspense: true });
}

function speakText(text, langCode, opts = {}) {
    if (!('speechSynthesis' in window)) {
        showToast('TTS wird von diesem Browser nicht unterstützt.', 'warning');
        return;
    }

    stopSuspenseTicks();
    const wasSpeaking = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    if (wasSpeaking) {
        window.speechSynthesis.cancel();
    }

    if (!text || !text.trim()) return;

    // Detect language if not provided (matches your app's language state or doc detection)
    const targetLang = langCode || currentLang || document.documentElement.lang || 'de';

    const langMap = {
        'de': 'de-DE',
        'fr': 'fr-FR',
        'en': 'en-US',
        'it': 'it-IT',
        'ja': 'ja-JP',
        'id': 'id-ID'
    };

    const bcp47 = langMap[targetLang] || targetLang;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = bcp47;
    utterance.rate = targetLang === 'ja' ? 0.95 : 1.0; // Slightly adjust pace for Asian syllabaries
    utterance.pitch = 1.0;

    // Pick best matching native voice if available
    const voices = window.speechSynthesis.getVoices();
    if (voices && voices.length > 0) {
        const matchedVoice = voices.find(v => v.lang === bcp47) ||
                             voices.find(v => v.lang.startsWith(targetLang));
        if (matchedVoice) {
            utterance.voice = matchedVoice;
        }
    }

    // Visual feedback on the speaker button
    const btn = document.getElementById('btn-speak-question');
    if (btn) btn.classList.add('animate-pulse', 'text-indigo-500');

    utterance.onend = () => {
        stopSuspenseTicks();
        if (btn) btn.classList.remove('animate-pulse', 'text-indigo-500');
    };
    utterance.onerror = () => {
        stopSuspenseTicks();
        if (btn) btn.classList.remove('animate-pulse', 'text-indigo-500');
    };

    const doSpeak = () => {
        try {
            if (opts && opts.withSuspense) startSuspenseTicks();
            window.speechSynthesis.resume();
            window.speechSynthesis.speak(utterance);
        } catch (err) {
            stopSuspenseTicks();
            if (btn) btn.classList.remove('animate-pulse', 'text-indigo-500');
        }
    };
    if (wasSpeaking) {
        setTimeout(doSpeak, 50);
    } else {
        doSpeak();
    }
}

// Warm up voices on browser load (Chrome / Android quirk)
if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
    };
}

/**
 * Detect language of the input document based on script and common stopwords
 */
function detectContentLanguage(text, logDiag = true) {
    const sample = String(text || '');
    let result = { code: 'en', name: 'English' };

    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) {
        result = { code: 'ja', name: 'Japanese (日本語)' };
    } else {
        const lower = sample.toLowerCase();
        const scores = {
            de: (lower.match(/\b(der|die|das|und|in|den|von|zu|mit|ist|im|für|auf|eine|ein|nicht|als|auch|werden|bei)\b/g) || []).length,
            fr: (lower.match(/\b(le|la|les|des|un|une|et|dans|par|pour|est|que|qui|avec|sur|pas|nous|vous|sont)\b/g) || []).length,
            it: (lower.match(/\b(il|lo|la|i|gli|le|un|una|che|di|da|in|con|su|per|non|sono|come|anche)\b/g) || []).length,
            id: (lower.match(/\b(yang|dan|di|ke|dari|adalah|untuk|pada|ini|itu|dengan|sebagai|dalam|atau|tidak)\b/g) || []).length,
            en: (lower.match(/\b(the|and|is|are|of|to|in|that|for|with|on|as|by|this|from|be|not|or)\b/g) || []).length
        };
        const labels = {
            de: 'German (Deutsch)',
            fr: 'French (Français)',
            it: 'Italian (Italiano)',
            id: 'Indonesian (Bahasa Indonesia)',
            en: 'English'
        };
        let bestCode = 'en';
        let bestScore = scores.en;
        for (const code of ['de', 'fr', 'it', 'id']) {
            if (scores[code] > bestScore) {
                bestScore = scores[code];
                bestCode = code;
            }
        }
        if (bestScore > 0) {
            result = { code: bestCode, name: labels[bestCode] };
        }
    }

    if (logDiag && typeof diagLog === 'function') {
        diagLog('INFO', `Detected content language: '${result.code}'`, result.name);
    }
    return result;
}

function detectLanguage() {
    const supported = ['de', 'fr', 'en', 'it', 'ja', 'id'];
    try {
        const params = new URLSearchParams(window.location.search);
        const rawUrl = (params.get('lg') || params.get('lang') || '').toLowerCase().split(/[-_]/)[0];
        const urlLang = rawUrl === 'jp' ? 'ja' : rawUrl;
        if (supported.includes(urlLang)) return urlLang;
    } catch {}
    const saved = localStorage.getItem('lernblitz_lang');
    if (saved && supported.includes(saved)) return saved;
    const langs = navigator.languages || [navigator.language || 'de'];
    for (const l of langs) {
        const base = String(l).toLowerCase().split(/[-_]/)[0];
        if (supported.includes(base)) return base;
    }
    return 'de';
}

async function setLanguage(lang) {
    if (!I18N || !I18N[lang]) {
        await loadI18nCatalog();
    }
    const code = ['de', 'fr', 'en', 'it', 'ja', 'id'].includes(lang) ? lang : 'de';
    currentLang = code;
    localStorage.setItem('lernblitz_lang', code);
    document.documentElement.lang = code;
    try {
        const url = new URL(window.location.href);
        url.searchParams.set('lg', code);
        window.history.replaceState(null, '', url.toString());
    } catch {}
    const sel = document.getElementById('lang-select');
    if (sel) sel.value = code;
    const dict = I18N[code] || I18N.de;
    if (!dict) {
        diagLog('WARN', `i18n dictionary missing for '${code}'`);
        return;
    }
    let updated = 0;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (key && dict[key]) {
            el.textContent = dict[key];
            updated++;
        }
    });
    document.querySelectorAll('[data-i18n-attr]').forEach((el) => {
        const spec = el.getAttribute('data-i18n-attr') || '';
        spec.split(',').forEach((pair) => {
            const [attr, key] = pair.split(':').map((s) => s.trim());
            if (attr && key && dict[key]) {
                el.setAttribute(attr, dict[key]);
                updated++;
            }
        });
    });
    setQuizLength(state.quizLength);
    renderHeaderProfile();
    renderAchievements();
    renderLeaderboard();
    diagLog('INFO', `Language switched to '${code}'`, `${updated} elements updated`);
}

function setQuizLength(val) {
    const n = Math.min(25, Math.max(5, Math.round(Number(val) || 20)));
    state.quizLength = n;
    try { localStorage.setItem('lernblitz_quiz_length', String(n)); } catch {}
    const slider = document.getElementById('quiz-length-slider');
    const badge = document.getElementById('quiz-length-value');
    if (slider) slider.value = String(n);
    if (badge) badge.textContent = String(n);
    const genLabel = document.getElementById('btn-generate-label');
    if (genLabel) genLabel.textContent = t('btn_generate_quiz', { count: n });
    const cacheTitle = document.getElementById('cache-banner-title');
    if (cacheTitle) cacheTitle.textContent = t('cache_banner_title', { count: n });
}

window.addEventListener('DOMContentLoaded', () => {
    setQuizLength(state.quizLength);
    void loadI18nCatalog().then(() => setLanguage(detectLanguage()));
    void autoProbeFastestLlm();
    initPWA();
    loadSettings();

    // Modal bindings
    document.getElementById('confirm-cancel').addEventListener('click', closeConfirmModal);
    document.getElementById('confirm-ok').addEventListener('click', () => {
        if (confirmCallback) confirmCallback();
        closeConfirmModal();
    });
    document.getElementById('btn-open-settings').addEventListener('click', openSettingsModal);
    document.getElementById('btn-close-settings').addEventListener('click', closeSettingsModal);
    document.getElementById('btn-save-settings').addEventListener('click', saveSettingsFromModal);

    // Dropzone bindings
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('file-input');
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('border-indigo-500', 'bg-indigo-500/5');
    });
    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('border-indigo-500', 'bg-indigo-500/5');
    });
    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('border-indigo-500', 'bg-indigo-500/5');
        if (e.dataTransfer.files?.[0]) handleFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', (e) => {
        if (e.target.files?.[0]) {
            handleFile(e.target.files[0]);
            fileInput.value = '';
        }
    });

    // Keyboard shortcuts: 1-4 to answer, Enter for Next
    document.addEventListener('keydown', (e) => {
        if (state.activeTab !== 'quiz' || !state.quiz) return;
        if (document.getElementById('quiz-active-container').classList.contains('hidden')) return;
        if (['1', '2', '3', '4'].includes(e.key) && !state.quiz.answeredCurrent) {
            selectAnswer(parseInt(e.key, 10) - 1);
        } 
        else if (e.key.toLowerCase() === 'r' && !state.quiz.answeredCurrent) {
            const q = state.quiz.questions[state.quiz.currentIndex];
            if (q) {
                const sourceText = (state.lesson && state.lesson.text) ? state.lesson.text : q.question;
                const lang = (sourceText.length > 80 && typeof detectContentLanguage === 'function')
                    ? detectContentLanguage(sourceText, false).code
                    : currentLang;
                speakQuestionWithOptions(q, lang);
            }
        }
        else if (e.key === 'Enter' && state.quiz.answeredCurrent) {
            e.preventDefault();
            nextQuestion();
        }
    });

    const profile = loadProfile();
    document.getElementById('player-name-input').value = profile.playerName || '';
    renderHeaderProfile();
    renderAchievements();
    renderLeaderboard();
    switchTab('lesson');
});