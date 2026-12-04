/* =========================================================================
   1. PWA SETUP (Dynamic Manifest, Safe Service Worker, Online/Offline Pill)
   ========================================================================= */
(function initPWA() {
    try {
        const iconUrl = document.getElementById('app-icon').getAttribute('href');
        const manifest = {
            name: 'LernBlitz – Gamifizierte Schnelllern-Quiz-PWA',
            short_name: 'LernBlitz',
            lang: 'de',
            start_url: '.',
            display: 'standalone',
            background_color: '#0f172a',
            theme_color: '#312e81',
            icons: [
                { src: iconUrl, sizes: '192x192', type: 'image/svg+xml' },
                { src: iconUrl, sizes: '512x512', type: 'image/svg+xml' }
            ]
        };
        const blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
        const manifestUrl = URL.createObjectURL(blob);
        document.getElementById('dynamic-manifest').setAttribute('href', manifestUrl);
    } catch (e) {
        // Graceful fallback in restricted environments
    }

    // Safe Service Worker registration (degrades gracefully in sandboxed iframes)
    if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
        try {
            const swCode = `
            const CACHE = 'lernblitz-v1';
            self.addEventListener('install', e => self.skipWaiting());
            self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
            self.addEventListener('fetch', e => {
              if (e.request.method !== 'GET') return;
              e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
            });
          `;
            const swBlob = new Blob([swCode], { type: 'application/javascript' });
            const swUrl = URL.createObjectURL(swBlob);
            navigator.serviceWorker.register(swUrl).catch(() => { });
        } catch (e) {
            // Ignore in sandboxed environments
        }
    }

    function updateNetworkPill() {
        const pill = document.getElementById('network-pill');
        if (navigator.onLine) {
            pill.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30';
            pill.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>Online';
        } else {
            pill.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30';
            pill.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>Offline-Modus';
        }
    }
    window.addEventListener('online', updateNetworkPill);
    window.addEventListener('offline', updateNetworkPill);
    updateNetworkPill();
})();

// Configure PDF.js worker
if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

/* =========================================================================
   2. CONSTANTS, STORAGE & GLOBAL STATE
   ========================================================================= */
const STORAGE_KEYS = {
    LEADERBOARD: 'lernblitz_leaderboard_v1',
    PROFILE: 'lernblitz_profile_v1',
    SETTINGS: 'lernblitz_settings_v1'
};

const LEVELS = [
    { name: 'Anfänger', minXp: 0 },
    { name: 'Lernender', minXp: 500 },
    { name: 'Kenner', minXp: 1500 },
    { name: 'Experte', minXp: 3500 },
    { name: 'Meister', minXp: 7000 },
    { name: 'Legende', minXp: 12000 }
];

const BADGE_DEFS = [
    { id: 'first_finish', icon: '🎯', title: 'Erster Abschluss', desc: 'Schließe dein erstes 20-Fragen-Quiz ab.' },
    { id: 'blitz_answer', icon: '⚡', title: 'Blitzantwort', desc: 'Beantworte eine Frage in unter 3 Sekunden richtig.' },
    { id: 'streak_5', icon: '🔥', title: '5er-Serie', desc: 'Erreiche 5 richtige Antworten in Folge.' },
    { id: 'streak_10', icon: '💥', title: '10er-Serie', desc: 'Erreiche 10 richtige Antworten in Folge.' },
    { id: 'perfect_20', icon: '👑', title: 'Perfekte 20/20', desc: 'Beantworte alle 20 Fragen fehlerfrei.' },
    { id: 'knowledge_hunter', icon: '🦉', title: 'Wissensjäger', desc: 'Sammle insgesamt 50 richtige Antworten.' }
];

let state = {
    activeTab: 'lesson',
    lesson: null, // { filename, text, wordCount, isSample }
    baseQuestions: [], // 20 generated questions
    quiz: null, // Active quiz session state
    leaderboardSort: 'score',
    soundEnabled: true,
    darkMode: false,
    lastSavedRecordId: null
};

/* =========================================================================
   3. WEB AUDIO API (Synthesized Subtle UI Chimes - No External Audio)
   ========================================================================= */
let audioCtx = null;
function playChime(type) {
    if (!state.soundEnabled) return;
    try {
        if (!audioCtx) {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);

        if (type === 'correct') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(523.25, now); // C5
            osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12); // G5
            gain.gain.setValueAtTime(0.14, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
            osc.start(now);
            osc.stop(now + 0.26);
        } else if (type === 'wrong') {
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(240, now);
            osc.frequency.exponentialRampToValueAtTime(160, now + 0.18);
            gain.gain.setValueAtTime(0.14, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
            osc.start(now);
            osc.stop(now + 0.25);
        } else if (type === 'finish') {
            [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
                const o = audioCtx.createOscillator();
                const g = audioCtx.createGain();
                o.type = 'sine';
                o.connect(g);
                g.connect(audioCtx.destination);
                const t = now + idx * 0.09;
                o.frequency.setValueAtTime(freq, t);
                g.gain.setValueAtTime(0.12, t);
                g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
                o.start(t);
                o.stop(t + 0.32);
            });
        }
    } catch (e) {
        // Audio not available
    }
}

/* =========================================================================
   4. PERSISTENCE HELPERS (Profile, Settings, Leaderboard)
   ========================================================================= */
function loadProfile() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.PROFILE);
        if (raw) return JSON.parse(raw);
    } catch (e) { }
    return {
        playerName: 'Lernprofi',
        xp: 0,
        quizzesPlayed: 0,
        totalCorrect: 0,
        bestStreak: 0,
        badges: []
    };
}

function saveProfile(profile) {
    try {
        localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(profile));
    } catch (e) { }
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
    try {
        localStorage.setItem(STORAGE_KEYS.LEADERBOARD, JSON.stringify(entries));
    } catch (e) { }
}

function loadSettings() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
        if (raw) {
            const s = JSON.parse(raw);
            state.soundEnabled = s.soundEnabled !== false;
            state.darkMode = !!s.darkMode;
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
            darkMode: state.darkMode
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
    document.getElementById('theme-icon-sun').classList.toggle('hidden', !state.darkMode);
    document.getElementById('theme-icon-moon').classList.toggle('hidden', state.darkMode);
}

function toggleSound() {
    state.soundEnabled = !state.soundEnabled;
    applySoundIcon();
    saveSettings();
    showToast(state.soundEnabled ? 'Soundeffekte aktiviert' : 'Soundeffekte stummgeschaltet', 'info');
}

function applySoundIcon() {
    document.getElementById('sound-icon-on').classList.toggle('hidden', !state.soundEnabled);
    document.getElementById('sound-icon-off').classList.toggle('hidden', state.soundEnabled);
}

/* =========================================================================
   5. UI UTILITIES (Toast, Custom Confirm Modal, Navigation)
   ========================================================================= */
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const colors = {
        info: 'bg-slate-900 dark:bg-slate-800 text-white border-slate-700',
        success: 'bg-emerald-600 text-white border-emerald-500',
        error: 'bg-rose-600 text-white border-rose-500',
        warning: 'bg-amber-500 text-slate-950 border-amber-400'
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
    }, 3200);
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

document.getElementById('confirm-cancel').addEventListener('click', closeConfirmModal);
document.getElementById('confirm-ok').addEventListener('click', () => {
    if (confirmCallback) confirmCallback();
    closeConfirmModal();
});

function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
    const activeView = document.getElementById(`view-${tabName}`);
    if (activeView) activeView.classList.remove('hidden');

    // Desktop nav styles
    document.querySelectorAll('.nav-tab-desktop').forEach(btn => {
        const isActive = btn.dataset.tab === tabName;
        btn.className = `nav-tab-desktop flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${isActive
            ? 'bg-white text-indigo-950 shadow-sm'
            : 'text-indigo-200 hover:bg-white/10 hover:text-white'
            }`;
    });

    // Mobile nav styles
    document.querySelectorAll('.nav-tab-mobile').forEach(btn => {
        const isActive = btn.dataset.tab === tabName;
        btn.className = `nav-tab-mobile flex flex-col items-center justify-center py-2 rounded-xl text-[11px] font-bold transition ${isActive
            ? 'bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`;
    });

    if (tabName === 'leaderboard') renderLeaderboard();
    if (tabName === 'achievements') renderAchievements();
}

/* =========================================================================
   6. BUILT-IN GERMAN SAMPLE LESSON (.MD)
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
    showToast('Beispiel-Lektion erfolgreich geladen!', 'success');
}

/* =========================================================================
   7. FILE UPLOAD (.PDF & .MD) & EXTRACTION
   ========================================================================= */
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('border-indigo-500', 'bg-indigo-50/50', 'dark:bg-indigo-950/30');
});
dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('border-indigo-500', 'bg-indigo-50/50', 'dark:bg-indigo-950/30');
});
dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('border-indigo-500', 'bg-indigo-50/50', 'dark:bg-indigo-950/30');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFile(e.dataTransfer.files[0]);
    }
});
fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
        handleFile(e.target.files[0]);
        fileInput.value = '';
    }
});

async function handleFile(file) {
    const name = file.name || 'Lektion';
    const lower = name.toLowerCase();
    const spinner = document.getElementById('upload-spinner');

    if (!lower.endsWith('.pdf') && !lower.endsWith('.md') && !lower.endsWith('.markdown')) {
        showToast('Bitte nur .PDF- oder .MD-Dateien hochladen.', 'error');
        return;
    }

    spinner.classList.remove('hidden');
    try {
        let extractedText = '';
        if (lower.endsWith('.pdf')) {
            extractedText = await extractTextFromPDF(file);
        } else {
            extractedText = await readMarkdownFile(file);
        }

        extractedText = extractedText.trim();
        if (extractedText.length < 40) {
            showToast('Die Datei enthält zu wenig lesbaren Text.', 'warning');
            return;
        }

        setLoadedLesson(name, extractedText, false);
        showToast(`"${name}" erfolgreich geladen!`, 'success');
    } catch (err) {
        showToast('Fehler beim Lesen der Datei. Bitte erneut versuchen.', 'error');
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
        const pageStr = content.items.map(item => item.str).join(' ');
        fullText += pageStr + '\n\n';
    }
    return fullText;
}

function setLoadedLesson(filename, text, isSample) {
    const words = text.split(/\s+/).filter(Boolean).length;
    state.lesson = { filename, text, wordCount: words, isSample };

    document.getElementById('lesson-filename').textContent = filename;
    document.getElementById('lesson-meta').textContent = `${words.toLocaleString('de-DE')} Wörter • Bereit für 20 Fragen`;
    document.getElementById('lesson-preview-text').textContent = text;
    document.getElementById('lesson-loaded-card').classList.remove('hidden');
}

function toggleLessonPreview() {
    const box = document.getElementById('lesson-preview-box');
    const btn = document.getElementById('btn-toggle-preview');
    const isHidden = box.classList.toggle('hidden');
    btn.textContent = isHidden ? 'Textvorschau anzeigen' : 'Textvorschau ausblenden';
}

/* =========================================================================
   8. 20-QUESTION GENERATOR (Gemini API + Smart Local Fallback)
   ========================================================================= */
async function generateAndStartQuiz() {
    if (!state.lesson) {
        showToast('Bitte lade zuerst eine Lektion.', 'warning');
        return;
    }

    // Persist player name
    const nameInput = document.getElementById('player-name-input').value.trim();
    const profile = loadProfile();
    if (nameInput) {
        profile.playerName = nameInput;
        saveProfile(profile);
    }

    const btn = document.getElementById('btn-generate-start');
    const label = document.getElementById('btn-generate-label');
    const status = document.getElementById('generation-status');

    btn.disabled = true;
    btn.classList.add('opacity-75', 'cursor-wait');
    label.textContent = '20 Fragen werden erstellt …';
    status.classList.remove('hidden');

    let questions = null;

    // 1. Try Qwen-Plus (Alibaba DashScope) first if online (ultra fast & high quality)
    if (navigator.onLine) {
        try {
            label.textContent = 'Fragen via Qwen-Plus generieren …';
            questions = await generateQuestionsWithQwenPlus(state.lesson.text);
            if (questions && questions.length >= 20) {
                showToast('⚡ 20 Fragen erfolgreich mit Qwen-Plus generiert!', 'success');
            }
        } catch (e) {
            console.warn('[LernBlitz] Qwen-Plus failed, falling back to IONOS Ollama:', e);
            questions = null;
        }
    }

    // 2. Fallback to IONOS localhost Ollama if Qwen-Plus failed or offline
    if ((!questions || questions.length < 20) && navigator.onLine) {
        try {
            label.textContent = 'Fallback: Fragen via Ollama generieren …';
            questions = await generateQuestionsWithOllama(state.lesson.text);
            if (questions && questions.length >= 20) {
                showToast('🦙 20 Fragen mit lokalem Ollama generiert!', 'info');
            }
        } catch (e) {
            console.warn('[LernBlitz] Ollama failed, falling back to smart local parser:', e);
            questions = null;
        }
    }

    // 3. Fallback to smart offline heuristic generator
    if (!questions || questions.length < 20) {
        questions = generateQuestionsLocally(state.lesson.text, state.lesson.isSample);
        showToast('Lokal generiertes 20-Fragen-Quiz gestartet!', 'info');
    }

    btn.disabled = false;
    btn.classList.remove('opacity-75', 'cursor-wait');
    label.textContent = '20-Fragen-Quiz generieren & starten';
    status.classList.add('hidden');

    state.baseQuestions = questions.slice(0, 20);
    startQuizSession();
}

async function generateQuestionsWithQwenPlus(lessonText) {
    const apiKey = localStorage.getItem('lernblitz_dashscope_key') || "sk-1c4a7da8ede6459cb047835f216b4d0b";
    const apiUrl = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions";

    const truncatedText = lessonText.slice(0, 18000);
    const prompt = `Analysiere den folgenden Lektionstext und erstelle EXAKT 20 hochwertige, abwechslungsreiche Multiple-Choice-Fragen zum schnellen Lernen.
Antworte AUSSCHLIESSLICH mit einem JSON-Objekt im Format:
{"questions": [{"question": "...", "options": ["A", "B", "C", "D"], "correctIndex": 0, "explanation": "...", "topic": "..."}]}
Regeln:
- Sprache der Fragen und Antworten: passend zur Lektion (Standard: Deutsch).
- Keine doppelten Fragen. Decke möglichst viele verschiedene Konzepte der Lektion ab.
- Jede Frage hat genau 4 Antwortmöglichkeiten (options), genau eine richtige Antwort (correctIndex 0-3), eine kurze prägnante Erklärung (explanation) zur Wissensfestigung und ein kurzes Themen-Tag (topic).

Lektionstext:
"""
${truncatedText}
"""`;

    const res = await fetch(apiUrl, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: 'qwen-plus',
            messages: [
                { role: 'system', content: 'Du bist ein didaktischer Quiz-Generator. Antworte ausschließlich mit einem validen JSON-Objekt.' },
                { role: 'user', content: prompt }
            ],
            response_format: { type: 'json_object' },
            temperature: 0.3
        })
    });

    if (!res.ok) throw new Error('Qwen-Plus HTTP ' + res.status);
    const data = await res.json();
    const rawText = data?.choices?.[0]?.message?.content;
    if (!rawText) throw new Error('Empty response from Qwen-Plus');

    let parsed;
    try {
        parsed = JSON.parse(rawText);
    } catch (err) {
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
        else throw err;
    }

    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.questions) ? parsed.questions : []);
    const valid = list.filter(q =>
        q && typeof q.question === 'string' &&
        Array.isArray(q.options) && q.options.length === 4 &&
        typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
    );
    if (valid.length >= 20) return valid.slice(0, 20);
    throw new Error(`Invalid schema or fewer than 20 questions (got ${valid.length})`);
}

async function generateQuestionsWithOllama(lessonText) {
    const baseUrl = '/api-ionos-ollama';
    const tagsRes = await fetch(`${baseUrl}/api/tags`, { method: 'GET' });
    if (!tagsRes.ok) throw new Error('Ollama tags HTTP ' + tagsRes.status);
    const tagsData = await tagsRes.json();
    const models = Array.isArray(tagsData?.models) ? tagsData.models : [];
    if (models.length === 0) throw new Error('No Ollama models installed');

    const preferred = localStorage.getItem('lernblitz_ollama_model');
    const modelName = (preferred && models.some(m => m.name === preferred))
        ? preferred
        : models[0].name;

    const truncatedText = lessonText.slice(0, 12000);
    const prompt = `Analysiere den folgenden Lektionstext und erstelle EXAKT 20 hochwertige, abwechslungsreiche Multiple-Choice-Fragen zum schnellen Lernen.
Antworte AUSSCHLIESSLICH mit einem JSON-Objekt im Format:
{"questions": [{"question": "...", "options": ["A", "B", "C", "D"], "correctIndex": 0, "explanation": "...", "topic": "..."}]}
Regeln:
- Sprache der Fragen und Antworten: passend zur Lektion (Standard: Deutsch).
- Keine doppelten Fragen. Decke möglichst viele verschiedene Konzepte der Lektion ab.
- Jede Frage hat genau 4 Antwortmöglichkeiten (options), genau eine richtige Antwort (correctIndex 0-3), eine kurze prägnante Erklärung (explanation) und ein kurzes Themen-Tag (topic).

Lektionstext:
"""
${truncatedText}
"""`;

    const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: modelName,
            stream: false,
            format: 'json',
            messages: [
                { role: 'system', content: 'Du bist ein präziser Quiz-Generator. Gib nur valides JSON zurück.' },
                { role: 'user', content: prompt }
            ]
        })
    });
    if (!res.ok) throw new Error('Ollama chat HTTP ' + res.status);
    const data = await res.json();
    const rawText = data?.message?.content;
    if (!rawText) throw new Error('Empty Ollama response');
    const parsed = JSON.parse(rawText);
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.questions) ? parsed.questions : []);
    const valid = list.filter(q =>
        q && typeof q.question === 'string' &&
        Array.isArray(q.options) && q.options.length === 4 &&
        typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
    );
    if (valid.length >= 20) return valid.slice(0, 20);
    throw new Error('Invalid Ollama schema or fewer than 20 questions');
}

async function generateQuestionsWithGemini(lessonText) {
    const apiKey = ""; // Automatically provided at runtime
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`;

    const truncatedText = lessonText.slice(0, 18000);
    const prompt = `Analysiere den folgenden Lektionstext und erstelle EXAKT 20 hochwertige, abwechslungsreiche Multiple-Choice-Fragen zum schnellen Lernen.
Regeln:
- Sprache der Fragen und Antworten: passend zur Lektion (Standard: Deutsch).
- Keine doppelten Fragen. Decke möglichst viele verschiedene Konzepte der Lektion ab.
- Jede Frage hat genau 4 Antwortmöglichkeiten (options), genau eine richtige Antwort (correctIndex 0-3), eine kurze prägnante Erklärung (explanation) zur Wissensfestigung und ein kurzes Themen-Tag (topic).

Lektionstext:
"""
${truncatedText}
"""`;

    const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
                type: "ARRAY",
                items: {
                    type: "OBJECT",
                    properties: {
                        question: { type: "STRING" },
                        options: { type: "ARRAY", items: { type: "STRING" } },
                        correctIndex: { type: "INTEGER" },
                        explanation: { type: "STRING" },
                        topic: { type: "STRING" }
                    },
                    required: ["question", "options", "correctIndex", "explanation", "topic"]
                }
            }
        }
    };

    // Exponential backoff (1s, 2s, 4s) without logging retries as errors
    const delays = [1000, 2000, 4000];
    let lastErr = null;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
            const res = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!rawText) throw new Error('Empty response');
            const parsed = JSON.parse(rawText);
            if (Array.isArray(parsed)) {
                const valid = parsed.filter(q =>
                    q && typeof q.question === 'string' &&
                    Array.isArray(q.options) && q.options.length === 4 &&
                    typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
                );
                if (valid.length >= 20) return valid.slice(0, 20);
            }
            throw new Error('Invalid schema');
        } catch (err) {
            lastErr = err;
            if (attempt < delays.length) {
                await new Promise(r => setTimeout(r, delays[attempt]));
            }
        }
    }
    throw lastErr || new Error('Gemini API failed');
}

/**
 * Smart offline/local fallback generator:
 * Parses Markdown/PDF text (bold terms, colon definitions, bullet points, headings, sentences)
 * to construct 20 distinct multiple-choice questions so the app always works seamlessly.
 */
function generateQuestionsLocally(text, isSample) {
    const items = [];
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let currentTopic = 'Lektion';

    // 1. Extract "Term: Definition" or "**Term**: Definition" pairs
    const definitions = [];
    for (const line of lines) {
        if (/^#{1,3}\s+/.test(line)) {
            currentTopic = line.replace(/^#{1,3}\s+/, '').replace(/^\d+\.\s*/, '').trim().slice(0, 32);
            continue;
        }
        const cleanLine = line.replace(/^[-*•]\s+/, '');
        const colonMatch = cleanLine.match(/^\*{0,2}([^:*]{2,65})\*{0,2}\s*:\s*(.{18,})$/);
        if (colonMatch) {
            definitions.push({
                term: colonMatch[1].replace(/\*\*/g, '').trim(),
                def: colonMatch[2].replace(/\*\*/g, '').trim(),
                topic: currentTopic
            });
        }
    }

    // Build definition-based questions
    const allDefs = definitions.map(d => d.def);
    const allTerms = definitions.map(d => d.term);

    definitions.forEach((entry, idx) => {
        // Question type A: Given term, find definition
        const distractors = shuffleArray(allDefs.filter((_, i) => i !== idx)).slice(0, 3);
        while (distractors.length < 3) {
            distractors.push('Ein nicht in dieser Lektion definierter Fachbegriff.');
        }
        const options = [entry.def, ...distractors];
        items.push({
            question: `Was beschreibt der Begriff „${entry.term}“ am treffendsten?`,
            options,
            correctIndex: 0,
            explanation: `${entry.term}: ${entry.def}`,
            topic: entry.topic
        });

        // Question type B: Given definition, find term
        if (definitions.length >= 4) {
            const termDistractors = shuffleArray(allTerms.filter((_, i) => i !== idx)).slice(0, 3);
            items.push({
                question: `Welcher Begriff passt zu folgender Beschreibung: „${entry.def}“?`,
                options: [entry.term, ...termDistractors],
                correctIndex: 0,
                explanation: `Gesucht war „${entry.term}“.`,
                topic: entry.topic
            });
        }
    });

    // 2. Extract bold terms in sentences for cloze-deletion if we need more questions
    const sentences = text
        .replace(/^#{1,6}\s+.*$/gm, '')
        .split(/(?<=[.!?])\s+/)
        .map(s => s.replace(/\s+/g, ' ').trim())
        .filter(s => s.length >= 45 && s.length <= 240);

    const keywordPool = new Set(allTerms);
    sentences.forEach(s => {
        const matches = s.match(/\*\*([^*]{3,40})\*\*/g);
        if (matches) {
            matches.forEach(m => keywordPool.add(m.replace(/\*\*/g, '').trim()));
        }
    });

    // Add generic high-value words from text if pool is small
    const words = text.match(/\b[A-ZÄÖÜ][a-zäöüßA-ZÄÖÜ-]{4,}\b/g) || [];
    words.forEach(w => keywordPool.add(w));
    const poolArr = Array.from(keywordPool);

    for (const s of sentences) {
        if (items.length >= 24) break;
        const boldMatch = s.match(/\*\*([^*]{3,40})\*\*/);
        let target = boldMatch ? boldMatch[1].trim() : null;
        if (!target) {
            const candidates = s.match(/\b[A-ZÄÖÜ][a-zäöüßA-ZÄÖÜ-]{5,}\b/g);
            if (candidates && candidates.length > 0) {
                target = candidates[Math.floor(candidates.length / 2)];
            }
        }
        if (!target) continue;

        const cleanSentence = s.replace(/\*\*/g, '');
        const blanked = cleanSentence.replace(target, '________');
        if (blanked === cleanSentence) continue;

        const distractors = shuffleArray(poolArr.filter(w => w.toLowerCase() !== target.toLowerCase())).slice(0, 3);
        while (distractors.length < 3) {
            distractors.push(`Konzept ${distractors.length + 1}`);
        }

        items.push({
            question: `Ergänze die Lücke im folgenden Satz aus der Lektion: „${blanked}“`,
            options: [target, ...distractors],
            correctIndex: 0,
            explanation: `Vollständiger Satz: ${cleanSentence}`,
            topic: 'Textverständnis'
        });
    }

    // Guarantee exactly 20 questions
    const result = shuffleArray(items).slice(0, 20);
    let padIdx = 1;
    while (result.length < 20) {
        const base = result[result.length % Math.max(1, result.length)];
        if (base) {
            result.push({
                ...base,
                question: `(Wiederholung #${padIdx++}) ${base.question}`
            });
        } else {
            result.push({
                question: `Lernfrage #${result.length + 1}: Welche Aussage trifft auf deine geladene Lektion zu?`,
                options: [
                    'Sie enthält strukturierte Kernkonzepte zum schnellen Wiederholen.',
                    'Sie enthält ausschließlich leere Seiten.',
                    'Sie kann nicht als Quiz gelernt werden.',
                    'Sie besteht nur aus zufälligen Zahlen.'
                ],
                correctIndex: 0,
                explanation: 'Aktives Abrufen (Active Recall) festigt die Inhalte deiner Lektion besonders effektiv.',
                topic: 'Lernmethode'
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
   9. GAMIFIED 20-QUESTION QUIZ ENGINE
   ========================================================================= */
let timerInterval = null;

function startQuizSession() {
    const shuffleQ = document.getElementById('toggle-shuffle-questions').checked;
    const shuffleA = document.getElementById('toggle-shuffle-answers').checked;

    let prepared = state.baseQuestions.map((q) => {
        const indexedOptions = q.options.map((text, idx) => ({
            text,
            isCorrect: idx === q.correctIndex
        }));
        const finalOpts = shuffleA ? shuffleArray(indexedOptions) : indexedOptions;
        return {
            question: q.question,
            options: finalOpts.map(o => o.text),
            correctIndex: finalOpts.findIndex(o => o.isCorrect),
            explanation: q.explanation || 'Gut gemerkt!',
            topic: q.topic || 'Allgemein'
        };
    });

    if (shuffleQ) {
        prepared = shuffleArray(prepared);
    }

    state.quiz = {
        questions: prepared,
        currentIndex: 0,
        score: 0,
        correctCount: 0,
        streak: 0,
        maxStreak: 0,
        startTime: Date.now(),
        questionStartTime: Date.now(),
        totalElapsedMs: 0,
        answers: [], // { question, options, correctIndex, selectedIndex, isCorrect, timeSec, pointsEarned, explanation }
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
}

function replayQuizShuffled() {
    if (!state.baseQuestions || state.baseQuestions.length < 20) {
        switchTab('lesson');
        return;
    }
    // Force fresh shuffle on replay
    document.getElementById('toggle-shuffle-questions').checked = true;
    document.getElementById('toggle-shuffle-answers').checked = true;
    startQuizSession();
    showToast('Quiz neu gemischt – viel Erfolg!', 'info');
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
    qz.answeredCurrent = false;
    qz.questionStartTime = Date.now();

    // Update HUD
    document.getElementById('quiz-progress-label').textContent = `Frage ${qz.currentIndex + 1} / ${qz.questions.length}`;
    document.getElementById('quiz-topic-badge').textContent = q.topic;
    document.getElementById('quiz-score-val').textContent = qz.score.toLocaleString('de-DE');
    document.getElementById('quiz-streak-val').textContent = qz.streak;
    const mult = getComboMultiplier(qz.streak);
    document.getElementById('quiz-multiplier-val').textContent = `x${mult}`;
    document.getElementById('quiz-progress-bar').style.width = `${((qz.currentIndex + 1) / qz.questions.length) * 100}%`;

    // Question text
    document.getElementById('quiz-question-text').textContent = q.question;

    // Hide feedback & next row
    document.getElementById('quiz-feedback-box').classList.add('hidden');
    document.getElementById('quiz-next-row').classList.add('hidden');

    // Render 4 option buttons
    const grid = document.getElementById('quiz-options-grid');
    grid.innerHTML = '';
    const letters = ['A', 'B', 'C', 'D'];

    q.options.forEach((optText, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.idx = idx;
        btn.className = 'quiz-opt-btn w-full text-left p-4 rounded-2xl border-2 border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 active:scale-[0.99] transition flex items-start gap-3.5';
        btn.innerHTML = `
          <span class="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-extrabold text-sm flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
            ${letters[idx]}
          </span>
          <span class="text-sm sm:text-base font-semibold text-slate-800 dark:text-slate-100 leading-snug pt-1">${escapeHtml(optText)}</span>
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

        const basePoints = 100;
        const speedBonus = Math.max(0, Math.round((15 - elapsedSec) * 5)); // Up to +75 speed bonus
        const multiplier = getComboMultiplier(qz.streak);
        pointsEarned = Math.round((basePoints + speedBonus) * multiplier);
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

    // Update HUD immediately
    document.getElementById('quiz-score-val').textContent = qz.score.toLocaleString('de-DE');
    document.getElementById('quiz-streak-val').textContent = qz.streak;
    document.getElementById('quiz-multiplier-val').textContent = `x${getComboMultiplier(qz.streak)}`;

    // Highlight options
    const buttons = document.querySelectorAll('.quiz-opt-btn');
    buttons.forEach((btn, idx) => {
        btn.disabled = true;
        btn.classList.remove('hover:border-indigo-400', 'hover:bg-indigo-50/40');
        if (idx === q.correctIndex) {
            btn.className = 'quiz-opt-btn w-full text-left p-4 rounded-2xl border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 transition flex items-start gap-3.5';
        } else if (idx === selectedIdx && !isCorrect) {
            btn.className = 'quiz-opt-btn w-full text-left p-4 rounded-2xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/60 animate-shake transition flex items-start gap-3.5';
        } else {
            btn.classList.add('opacity-50');
        }
    });

    // Show explanation box
    const fbBox = document.getElementById('quiz-feedback-box');
    const fbTitle = document.getElementById('quiz-feedback-title');
    const fbExp = document.getElementById('quiz-feedback-explanation');
    const fbDelta = document.getElementById('quiz-points-delta');

    fbBox.classList.remove('hidden');
    if (isCorrect) {
        fbBox.className = 'rounded-2xl p-4 border animate-pop bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100';
        fbTitle.textContent = `✓ Richtig! (${elapsedSec.toFixed(1)} s)`;
        fbDelta.className = 'shrink-0 text-xs font-extrabold px-2.5 py-1 rounded-lg bg-emerald-600 text-white';
        fbDelta.textContent = `+${pointsEarned} Pkt`;
    } else {
        fbBox.className = 'rounded-2xl p-4 border animate-pop bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100';
        fbTitle.textContent = `✕ Leider falsch (${elapsedSec.toFixed(1)} s)`;
        fbDelta.className = 'shrink-0 text-xs font-extrabold px-2.5 py-1 rounded-lg bg-rose-600 text-white';
        fbDelta.textContent = `Serie zurückgesetzt`;
    }
    fbExp.textContent = q.explanation;

    // Show Next Button
    const nextBtn = document.getElementById('btn-next-question');
    nextBtn.textContent = qz.currentIndex === qz.questions.length - 1 ? 'Auswertung anzeigen →' : 'Weiter →';
    document.getElementById('quiz-next-row').classList.remove('hidden');
}

function nextQuestion() {
    const qz = state.quiz;
    if (!qz || !qz.answeredCurrent) return;
    if (qz.currentIndex < qz.questions.length - 1) {
        qz.currentIndex++;
        renderCurrentQuestion();
    } else {
        finishQuiz();
    }
}

// Keyboard shortcuts: 1-4 to answer, Enter for Next
document.addEventListener('keydown', (e) => {
    if (state.activeTab !== 'quiz' || !state.quiz) return;
    if (document.getElementById('quiz-active-container').classList.contains('hidden')) return;
    if (['1', '2', '3', '4'].includes(e.key) && !state.quiz.answeredCurrent) {
        selectAnswer(parseInt(e.key, 10) - 1);
    } else if (e.key === 'Enter' && state.quiz.answeredCurrent) {
        e.preventDefault();
        nextQuestion();
    }
});

/* =========================================================================
   10. END-OF-QUIZ SUMMARY, XP, BADGES & CONFETTI
   ========================================================================= */
function finishQuiz() {
    stopLiveTimer();
    playChime('finish');

    const qz = state.quiz;
    const totalTimeSec = Math.max(1, Math.round((Date.now() - qz.startTime) / 1000));
    const avgTimeSec = qz.answers.reduce((sum, a) => sum + a.timeSec, 0) / qz.answers.length;
    const pct = Math.round((qz.correctCount / qz.questions.length) * 100);

    // XP & Profile update
    const profile = loadProfile();
    const xpEarned = Math.round(qz.score * 0.25 + qz.correctCount * 15);
    profile.xp += xpEarned;
    profile.quizzesPlayed += 1;
    profile.totalCorrect += qz.correctCount;
    if (qz.maxStreak > profile.bestStreak) profile.bestStreak = qz.maxStreak;

    // Check Badges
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
    if (qz.correctCount === 20) unlock('perfect_20');
    if (profile.totalCorrect >= 50) unlock('knowledge_hunter');

    saveProfile(profile);

    // Auto-save to Leaderboard
    const record = {
        id: 'rec_' + Date.now(),
        player: profile.playerName || 'Lernprofi',
        lesson: state.lesson ? state.lesson.filename : 'Lektion',
        score: qz.score,
        correct: qz.correctCount,
        total: qz.questions.length,
        totalTimeSec,
        avgTimeSec: Number(avgTimeSec.toFixed(1)),
        dateIso: new Date().toISOString()
    };
    const lb = loadLeaderboard();
    lb.push(record);
    saveLeaderboard(lb);
    state.lastSavedRecordId = record.id;

    // Populate Summary UI
    document.getElementById('quiz-active-container').classList.add('hidden');
    document.getElementById('quiz-summary-container').classList.remove('hidden');

    let emoji = '💪';
    let headline = 'Weiter so – Übung macht den Meister!';
    if (pct >= 90) { emoji = '🏆'; headline = 'Herausragend! Absolutes Meister-Niveau!'; }
    else if (pct >= 70) { emoji = '🎉'; headline = 'Stark gemacht! Das Wissen sitzt!'; }
    else if (pct >= 50) { emoji = '👍'; headline = 'Gute Basis – noch eine Runde!'; }

    document.getElementById('summary-emoji').textContent = emoji;
    document.getElementById('summary-headline').textContent = headline;
    document.getElementById('summary-lesson-title').textContent = record.lesson;
    document.getElementById('summary-score').textContent = qz.score.toLocaleString('de-DE');
    document.getElementById('summary-accuracy').textContent = `${qz.correctCount} / 20 (${pct}%)`;
    document.getElementById('summary-total-time').textContent = formatTime(totalTimeSec);
    document.getElementById('summary-avg-time').textContent = `${avgTimeSec.toFixed(1)} s`;
    document.getElementById('summary-max-streak').textContent = qz.maxStreak;
    document.getElementById('summary-xp-earned').textContent = xpEarned;
    document.getElementById('summary-player-name').value = profile.playerName;

    // Newly unlocked badges
    const badgeBox = document.getElementById('summary-new-badges');
    const badgeList = document.getElementById('summary-new-badges-list');
    if (newlyUnlocked.length > 0) {
        badgeBox.classList.remove('hidden');
        badgeList.innerHTML = newlyUnlocked.map(b => `
          <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-bold text-slate-800 dark:text-slate-100 shadow-xs">
            <span>${b.icon}</span> ${b.title}
          </span>
        `).join('');
    } else {
        badgeBox.classList.add('hidden');
    }

    // Build review list
    const reviewContainer = document.getElementById('review-list-container');
    reviewContainer.classList.add('hidden');
    document.getElementById('review-chevron').style.transform = 'rotate(0deg)';
    const wrongCount = qz.questions.length - qz.correctCount;
    document.getElementById('review-subtitle').textContent = wrongCount === 0
        ? 'Perfekt! Alle 20 Fragen richtig beantwortet.'
        : `${wrongCount} Fehler zum gezielten Nachlernen • Alle 20 Fragen ansehen`;

    reviewContainer.innerHTML = qz.answers.map((a, idx) => `
        <div class="p-4 sm:p-5 ${a.isCorrect ? '' : 'bg-rose-50/40 dark:bg-rose-950/20'}">
          <div class="flex items-start justify-between gap-2">
            <span class="text-xs font-extrabold ${a.isCorrect ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">
              Frage ${idx + 1} • ${a.isCorrect ? 'Richtig' : 'Falsch'} (${a.timeSec} s)
            </span>
          </div>
          <p class="text-sm font-bold text-slate-900 dark:text-white mt-1">${escapeHtml(a.question)}</p>
          ${!a.isCorrect ? `<p class="text-xs text-rose-600 dark:text-rose-400 mt-1.5"><strong>Deine Antwort:</strong> ${escapeHtml(a.options[a.selectedIndex])}</p>` : ''}
          <p class="text-xs text-emerald-700 dark:text-emerald-400 mt-1"><strong>Richtige Antwort:</strong> ${escapeHtml(a.options[a.correctIndex])}</p>
          <p class="text-xs text-slate-600 dark:text-slate-400 mt-1.5 bg-slate-100/80 dark:bg-slate-800/60 p-2.5 rounded-lg">${escapeHtml(a.explanation)}</p>
        </div>
      `).join('');

    if (pct >= 65) {
        launchConfetti();
    }
}

function saveCurrentRecord() {
    const newName = document.getElementById('summary-player-name').value.trim();
    if (!newName) {
        showToast('Bitte gib einen Spielernamen ein.', 'warning');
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
    showToast('Eintrag in der Bestenliste aktualisiert!', 'success');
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
    const colors = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];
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
            p.x += p.vx;
            p.y += p.vy;
            p.rot += p.vRot;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate((p.rot * Math.PI) / 180);
            ctx.fillStyle = p.color;
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
            ctx.restore();
        });
        frames++;
        if (frames < 140) {
            requestAnimationFrame(draw);
        } else {
            canvas.classList.add('hidden');
        }
    }
    requestAnimationFrame(draw);
}

/* =========================================================================
   11. LEADERBOARD (Bestenliste / Rekordtabelle)
   ========================================================================= */
function setLeaderboardSort(sortKey) {
    state.leaderboardSort = sortKey;
    renderLeaderboard();
}

function renderLeaderboard() {
    // Update sort buttons
    document.querySelectorAll('.lb-sort-btn').forEach(btn => {
        const active = btn.dataset.sort === state.leaderboardSort;
        btn.className = `lb-sort-btn px-3.5 py-2 rounded-xl text-xs font-bold transition ${active
            ? 'bg-indigo-600 text-white shadow-sm'
            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`;
    });

    const allEntries = loadLeaderboard();

    // Populate lesson filter dropdown
    const filterSelect = document.getElementById('lb-lesson-filter');
    const currentFilter = filterSelect.value || 'ALL';
    const lessons = Array.from(new Set(allEntries.map(e => e.lesson)));
    filterSelect.innerHTML = '<option value="ALL">Alle Lektionen</option>' +
        lessons.map(l => `<option value="${escapeHtml(l)}" ${l === currentFilter ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');

    let entries = currentFilter === 'ALL' ? [...allEntries] : allEntries.filter(e => e.lesson === currentFilter);

    if (state.leaderboardSort === 'score') {
        entries.sort((a, b) => b.score - a.score || a.totalTimeSec - b.totalTimeSec);
    } else if (state.leaderboardSort === 'speed') {
        entries.sort((a, b) => a.avgTimeSec - b.avgTimeSec || b.score - a.score);
    } else {
        entries.sort((a, b) => new Date(b.dateIso) - new Date(a.dateIso));
    }

    const listEl = document.getElementById('leaderboard-list');
    if (entries.length === 0) {
        listEl.innerHTML = `
          <div class="text-center py-10 text-slate-500 dark:text-slate-400">
            <div class="text-4xl mb-2">📊</div>
            <p class="font-bold text-sm text-slate-700 dark:text-slate-200">Noch keine Rekorde vorhanden</p>
            <p class="text-xs mt-1">Spiele dein erstes 20-Fragen-Quiz, um dich hier einzutragen!</p>
          </div>
        `;
        return;
    }

    const medals = ['🥇', '🥈', '🥉'];
    listEl.innerHTML = entries.map((e, idx) => {
        const rankDisplay = idx < 3 ? medals[idx] : `#${idx + 1}`;
        const dateStr = new Date(e.dateIso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
        return `
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center font-black text-base shrink-0">
                ${rankDisplay}
              </div>
              <div class="min-w-0">
                <div class="font-extrabold text-sm text-slate-900 dark:text-white truncate">${escapeHtml(e.player)}</div>
                <div class="text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(e.lesson)} • ${dateStr}</div>
              </div>
            </div>

            <div class="grid grid-cols-4 gap-2 sm:gap-4 text-center sm:text-right shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/60 dark:border-slate-800">
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Punkte</div>
                <div class="text-sm font-black text-indigo-600 dark:text-indigo-400 tabular-nums">${e.score.toLocaleString('de-DE')}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Treffer</div>
                <div class="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">${e.correct}/${e.total}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Zeit</div>
                <div class="text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums">${formatTime(e.totalTimeSec)}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase font-bold text-slate-400">Ø / Frage</div>
                <div class="text-sm font-bold text-amber-600 dark:text-amber-400 tabular-nums">${e.avgTimeSec} s</div>
              </div>
            </div>
          </div>
        `;
    }).join('');
}

function requestClearLeaderboard() {
    openConfirmModal(
        'Rekorde löschen?',
        'Möchtest du wirklich alle Einträge aus der Bestenliste dauerhaft entfernen?',
        () => {
            saveLeaderboard([]);
            renderLeaderboard();
            showToast('Bestenliste wurde zurückgesetzt.', 'info');
        }
    );
}

/* =========================================================================
   12. XP, LEVELS & ACHIEVEMENTS (Erfolge)
   ========================================================================= */
function getLevelInfo(xp) {
    let current = LEVELS[0];
    let next = LEVELS[1];
    for (let i = 0; i < LEVELS.length; i++) {
        if (xp >= LEVELS[i].minXp) {
            current = LEVELS[i];
            next = LEVELS[i + 1] || null;
        }
    }
    const progressPct = next
        ? Math.min(100, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100))
        : 100;
    return { current, next, progressPct };
}

function renderHeaderProfile() {
    const profile = loadProfile();
    const { current } = getLevelInfo(profile.xp);
    document.getElementById('header-level-name').textContent = current.name;
    document.getElementById('header-xp').textContent = `${profile.xp.toLocaleString('de-DE')} XP`;
}

function renderAchievements() {
    const profile = loadProfile();
    const { current, next, progressPct } = getLevelInfo(profile.xp);

    document.getElementById('ach-level-title').textContent = current.name;
    document.getElementById('ach-total-xp').textContent = `${profile.xp.toLocaleString('de-DE')} XP`;
    document.getElementById('ach-next-level-hint').textContent = next
        ? `Noch ${(next.minXp - profile.xp).toLocaleString('de-DE')} XP bis ${next.name}`
        : 'Höchster Rang erreicht!';
    document.getElementById('ach-xp-bar').style.width = `${progressPct}%`;

    document.getElementById('stat-quizzes-played').textContent = profile.quizzesPlayed;
    document.getElementById('stat-total-correct').textContent = profile.totalCorrect;
    document.getElementById('stat-best-streak').textContent = profile.bestStreak;

    const grid = document.getElementById('achievements-grid');
    grid.innerHTML = BADGE_DEFS.map(b => {
        const unlocked = profile.badges.includes(b.id);
        return `
          <div class="p-4 rounded-2xl border transition ${unlocked
                ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800/80 shadow-xs'
                : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 opacity-60 grayscale'
            }">
            <div class="flex items-center gap-3">
              <div class="w-12 h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-2xl shrink-0">
                ${b.icon}
              </div>
              <div>
                <div class="flex items-center gap-1.5">
                  <h4 class="font-extrabold text-sm text-slate-900 dark:text-white">${b.title}</h4>
                  ${unlocked ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">Freigeschaltet</span>' : ''}
                </div>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${b.desc}</p>
              </div>
            </div>
          </div>
        `;
    }).join('');
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/* =========================================================================
   13. INITIALIZATION
   ========================================================================= */
window.addEventListener('DOMContentLoaded', () => {
    loadSettings();
    const profile = loadProfile();
    document.getElementById('player-name-input').value = profile.playerName || '';
    renderHeaderProfile();
    renderAchievements();
    renderLeaderboard();
    switchTab('lesson');
});