# ⚡ LernBlitz — Gamified Fast-Learning Quiz PWA

[![PWA Ready](https://img.shields.io/badge/PWA-Standalone%20%26%20Offline-4f46e5?style=flat-square&logo=pwa)](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps)
[![Tailwind CSS](https://img.shields.io/badge/UI-Tailwind%20CSS%20%2B%20Custom%20Tokens-06b6d4?style=flat-square&logo=tailwindcss)](https://tailwindcss.com/)
[![LLM Acceleration](https://img.shields.io/badge/AI-4%C3%97%20Parallel%20Batches-a855f7?style=flat-square&logo=openai)](https://openrouter.ai/)
[![Languages](https://img.shields.io/badge/i18n-DE%20%7C%20FR%20%7C%20EN%20%7C%20IT-10b981?style=flat-square)](#-internationalization-i18n)
[![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)

> **LernBlitz** is a high-speed, gamified Progressive Web App (PWA) designed to turn lecture slides, school notes, and study guides (`.pdf`, `.md`) into structured, active-recall quizzes in seconds.

Built to eliminate student generation wait times, **LernBlitz** couples a parallel multi-provider LLM pipeline with an instant local fallback, streak multipliers, sound effects, level progression, and local leaderboards.

---

## 📸 Key Highlights

- **⚡ Sub-4-Second Start ("Sofort-Start"):** Partitions input materials into 4 concurrent batches. As soon as the first 5 questions land (~2–4 s), the quiz launches immediately while the remaining questions stream in the background.
- **📄 Client-Side PDF & Markdown Extraction:** Extracts structured text on-device using PDF.js and FileReader—no document uploads to third-party file servers.
- **💾 0 ms Lesson Cache:** Content-hashed (FNV-1a) cache in `localStorage` reopens studied documents instantly without invoking an LLM.
- **🎮 Active-Recall Gamification:** Dynamic score tracking, speed bonuses (<3 s answers), combo multipliers ($\times 1$ to $\times 3$), Web Audio API sound effects, confetti animations, 6 player tiers, and 6 unlockable badges.
- **🔌 Multi-Provider LLM Resilience:** Native failover orchestration across **OpenRouter** (fast free MoE/small models), **Alibaba DashScope (Qwen-Plus)**, self-hosted **IONOS Ollama**, and an offline **regex/heuristic parser**.
- **🌐 Multilingual UI (i18n):** Complete interface localization for German (`DE`), French (`FR`), English (`EN`), and Italian (`IT`).
- **🛠️ Embedded Diagnostic Console:** Live telemetry panel tracking model latency, network probes, and background batch health directly on mobile.

---

## 🏗️ Architecture & Generation Pipeline

```mermaid
flowchart TD
    A[Upload .pdf or .md] --> B[Text Normalization & FNV-1a Hash]
    B --> C{Cache Hit?}
    C -->|Yes| D[⚡ Launch Quiz Instantly (0 ms)]
    C -->|No| E[Split Text into 4 Chunks]
    
    E --> F1[Batch 1: 5 Questions]
    E --> F2[Batch 2: 5 Questions]
    E --> F3[Batch 3: 5 Questions]
    E --> F4[Batch 4: 5 Questions]

    F1 -.->|Arrives at ~2-4s| G[🚀 Sofort-Start: Launch Question 1]
    F2 -.->|Background Stream| H[Append & Shuffle Queue]
    F3 -.->|Background Stream| H
    F4 -.->|Background Stream| H
    H --> I[20-Question Summary & XP Settlement]
    
    subgraph Providers [Resilient Multi-Provider Fallback]
        P1[OpenRouter Turbo: Gemma-4, Nemotron-3, GPT-OSS]
        P2[DashScope: Qwen-Plus]
        P3[Self-Hosted IONOS Ollama]
        P4[Offline Deterministic Heuristic Engine]
    end
    F1 --- Providers

```

---

## 🚀 Quick Start

### 1. Static Execution (Local Browser)

Because LernBlitz is a client-centric web application, you can run it using any static HTTP server:

```bash
# Clone the repository
git clone [https://github.com/titwan37/lernblitz-pwa.git](https://github.com/titwan37/lernblitz-pwa.git)
cd lernblitz-pwa

# Run with Python
python3 -m http.server 8080

# Or run with Node.js
npx serve .

```

Open `http://localhost:8080` in your browser.

### 2. Environment Configuration (Optional)

To avoid manually entering API keys in the UI modal across multiple devices, create an `env.js` file in the root directory:

```javascript
// env.js (ignored in .gitignore)
window.__LERNBLITZ_ENV__ = {
  OPENROUTER_API_KEY: "sk-or-v1-your-openrouter-key",
  DASHSCOPE_API_KEY: "sk-your-dashscope-key"
};

```

*Note: If no `env.js` is present, users can enter keys locally via the in-app **Turbo-Einstellungen** modal (`⚙️`). Keys remain stored strictly in browser `localStorage`.*

---

## 🗂️ Project Structure

```text
lernblitz-pwa/
├── index.html               # Main application layout, HUD, modals, and views
├── env.js                   # (Optional) Local runtime API key overrides
├── src/
│   ├── lernblitz.js         # Core application logic, quiz runner, & LLM client
│   ├── style.css            # Custom design tokens, animations, & mobile typography
│   └── lernblitz_i18n.json  # Multilingual dictionaries (DE, FR, EN, IT)
├── icons/                   # PWA manifest icons & vector assets
└── README.md

```

---

## 🧠 LLM Providers & Acceleration Strategies

| Provider | Target Models | Concurrency | Latency |
| --- | --- | --- | --- |
| **OpenRouter Turbo** | `google/gemma-4-26b-a4b-it:free`<br>

<br>`nvidia/nemotron-3-nano-30b-a3b:free`<br>

<br>`openai/gpt-oss-20b:free`<br>

<br>`nvidia/nemotron-nano-9b-v2:free` | 4 parallel requests (1 per chunk) | ~2.5s – 5.0s |
| **DashScope** | `qwen-plus` | 2–4 parallel requests | ~3.0s – 6.0s |
| **IONOS Ollama** | Self-hosted local instances (`qwen2.5-coder`, `ministral`) | Sequential / 2 parallel | Hardware dependent |
| **Offline Heuristic** | Deterministic regex extractor (`Term: Definition` & Cloze) | In-browser JS | **0 ms** |

### Token Optimization

Prompts enforce a compact JSON schema (`q`, `o`, `c`, `e`, `t`), cutting generation payload size by **~38%** compared to verbose key names. This reduces time-to-first-token (TTFT) and transmission times on cellular connections.

---

## 🎮 Gamification Mechanics

* **Combo Multipliers:**
* $\mathbf{\times 1.0}$: Base (1–2 correct answers in a row)
* $\mathbf{\times 1.5}$: 3–4 correct streak
* $\mathbf{\times 2.0}$: 5–9 correct streak
* $\mathbf{\times 3.0}$: 10+ consecutive correct answers


* **Speed Bonus:** Earn up to $+75$ extra points when answering in under 15 seconds:
$$\text{SpeedBonus} = \max\bigl(0,\, (15 - \text{elapsedSeconds}) \times 5\bigr)$$


* **Progression Tiers:**
`Anfänger` (0 XP) ➔ `Lernender` (500 XP) ➔ `Kenner` (1,500 XP) ➔ `Experte` (3,500 XP) ➔ `Meister` (7,000 XP) ➔ `Legende` (12,000 XP).
* **Persistent Leaderboard:** Filter records by score, answer velocity, or date; sortable across distinct uploaded documents.

---

## 📱 Mobile & PWA Installation

LernBlitz is built thumb-first for mobile browsers:

* **iOS:** Open in Safari ➔ Tap **Share** ➔ **Add to Home Screen**.
* **Android:** Open in Chrome ➔ Tap **Install App** on the browser prompt.
* **Desktop:** Supports Chrome / Edge standalone PWA windows.

---

## 🛡️ Security & Privacy

1. **Local File Extraction:** Uploaded PDFs and Markdown files are parsed locally inside the browser via Web Workers; files are never transmitted to an intermediary backend.
2. **Client-Side Key Management:** Third-party LLM API keys are stored solely in the user's browser `localStorage` and dispatched via direct HTTPS calls.
3. **No External Tracking:** No third-party behavioral trackers or cookies are loaded.

---

## 📄 License

Distributed under the **MIT License**. Feel free to adapt, extend, and use it for personal or classroom learning.