# Repository Guidelines

## Project Overview

OneClick Snooze — Chrome MV3 extension (manifest v1.5.3) that snoozes tabs: close a tab now, Chrome reopens it later via `chrome.alarms`. Vanilla JS: no framework, no build system, no `package.json`, no dependencies, no CI. UI localized via Chrome's official `_locales` + `chrome.i18n` in 17 languages (en, ru, de, es, zh_CN, uk, fr, pt_BR, it, pl, tr, ja, zh_TW, ko, nl, vi, id). GitHub: https://github.com/zaharenok/oneclick-snooze (branch `main`).

## Architecture & Data Flow

```
popup.js (UI controller) ──► chrome.storage.local ──► chrome.alarms ──► background.js
        │                        'snoozedTabs'           'snooze_{id}'       service worker
        └───────────────────────── 'settings' ──────────────────────┘   (+ 'catchup', 'automode')
                                                                    └► offscreen doc (restore sound)

i18n (hybrid): popup + background load _locales/<lang>/messages.json directly (lib/messages.js).
Locale = stored 'locale' choice (in-app switcher in Settings) else browser UI locale, default "en".
manifest still uses __MSG_*__ + default_locale "en" (official, CWS-compatible).
```

No module system at runtime. `background/background.js` is a **classic** service worker: `importScripts('alarmManager.js', '../lib/messages.js', '../lib/queueStagger.js')`. `popup/popup.html` loads classic `<script>`s in a fixed order — `../lib/messages.js` → `locales.js` → `sounds.js` → `../lib/queueStagger.js` → `popup.js` — order matters, each depends on the previous file's globals.

1. **Manual snooze (popup)**: preset click → `calculateScheduledTime(preset)` → `staggerScheduledTime()` (+5 s per active tab already targeting that slot; «Tomorrow», «Weekends», custom date) → tabData pushed to `snoozedTabs` → `chrome.alarms.create('snooze_{id}')` → `chrome.tabs.remove()` after 300 ms. Only http/https URLs pass `validateUrl`. Edit path (`updateTabSchedule`) clears the old alarm, re-staggers, re-creates.
2. **Restore (background)**: `onAlarm` (`snooze_*` and `catchup`) and `onStartup` all funnel into `restoreOverdueTabs()`, guarded by a `_restoreLock` mutex. It drains due tabs one-by-one in `scheduledTime` order with `RESTORE_GAP_MS` (5000 ms) between restores — simultaneous alarms open as a queue, not a burst. Per tab: mark `status: 'expired'` + `completedAt` in storage **BEFORE** `chrome.tabs.create` (crash-safe; catch-up retries) → notification (only when fired by an individual snooze alarm, not catchup) → restore sound.
3. **Auto Snooze (v1.5.0, `settings.autoMode.enabled`)**: periodic `automode` alarm (15 min) runs `runAutoModeCheck()` → pure `AlarmManager.selectTabsForAutoSnooze(tabs, cfg, now)` (tab cap + inactivity via `tabs.Tab.lastAccessed`; never touches active/pinned/audible/`chrome://` tabs) → same snooze pipeline with `preset: 'auto_<preset>'`, staggered. Popup re-arms/clears the alarm by sending `{type:'settingsUpdated'}` after `saveSettings()`; `onInstalled`/`onStartup` also re-arm it. Dashboard shows a status strip (`#auto-strip`, `renderAutoStrip()`).
4. **Sounds**: popup plays via `SoundManager` (fetch + `AudioContext.decodeAudioData` — `new Audio()` is unreliable in MV3 popups). Background restore sound goes through a lazily created offscreen document (`AUDIO_PLAYBACK`): `playRestoreSound()` → `chrome.runtime.sendMessage({type:'play-sound'})` → offscreen plays `sounds/restore.wav` → document closed after ~3 s.
5. **Locale chain**: stored `locale` > `chrome.i18n.getUILanguage()` > alias (`zh`→`zh_CN`, `pt`→`pt_BR`) > `'en'` (`messagesResolveLocale` in lib/messages.js). Sparse locales always merge en fallback (`messagesLoad`).

### Known duplication (deliberate, be careful)

- `calculateScheduledTime` in THREE places: `popup/popup.js`, `lib/settings.js`, `background/alarmManager.js`. They already diverge (alarmManager hardcodes 21:00/09:00/09:00 and throws on unknown preset; popup reads configurable `currentSettings.presets` and returns null; settings.js is settings-aware). Changing a preset = three-way edit.
- `DEFAULT_SETTINGS` ×3: popup.js `loadSettings` (only copy with `soundEnabled: true`), popup.js `resetSettings` (lacks it), `lib/settings.js` (lacks it). All carry `autoMode`.
- `formatCountdown` ×2: popup.js (returns `i18n.get('time.now')`) and alarmManager.js (returns plain `'now'`).
- Restore-queue gap: `RESTORE_GAP_MS` (background/background.js) must equal `RESTORE_QUEUE_GAP_MS` (lib/queueStagger.js), both 5000 ms — both files carry "must match" comments.
- `generateId` duplicated inline in background auto-snooze; the read→stagger→persist→alarm→remove block is copy-pasted across popup snooze functions.

## Key Directories

|Path|Purpose|
|---|---|
|`background/`|`background.js` (service worker: alarm listener, startup catch-up, auto-snooze, offscreen audio) + `alarmManager.js` (static-only `AlarmManager`, joined via `importScripts`)|
|`popup/`|`popup.html` (4 nav tabs + modals; script order matters), `popup.js` (~1760-line monolith: ALL UI logic), `popup.css` (self-hosted Inter woff2 in `popup/fonts/`), `locales.js` (`I18n` wrapper, global `i18n`), `sounds.js` (`SoundManager`, global `soundManager`)|
|`lib/`|`messages.js` — shared i18n core (popup `<script>` + background `importScripts`). `queueStagger.js` — pure `staggerScheduledTime()`. `repeat.js` — pure `advanceRepeatTime(scheduledTime, repeat, now)` for recurring snoozes (`daily`/`weekdays`/`weekly`); daily/weekdays re-anchor to wall-clock (stagger seconds preserved), weekly = +7d steps from `scheduledTime`; both popup (`<script>`) and background (`importScripts`) load it. `storage.js`, `settings.js` — `Storage`/`Settings` reference implementations, **unused at runtime** (popup/background talk to `chrome.storage.local` directly); kept for schema docs + Node tests. All lib files + alarmManager carry CommonJS guards (`if (typeof module !== 'undefined')`) for the tests.|
|`offscreen/`|Offscreen document (`AUDIO_PLAYBACK`) playing the restore sound when the popup is closed; message contract `{type:'play-sound'}`.|
|`icons/`|Production PNGs 16/32/48/128 referenced by manifest. `icons/concepts/` = design exploration (shipped icons are the `a-moon` set) — NEVER reference from manifest.|
|`sounds/`|`snooze.wav`, `restore.wav` (fetched from extension contexts, not in manifest).|
|`_locales/`|`<code>/messages.json` for the 17 Chrome locales. `en` is source of truth (each entry has a `description`); all other locales carry `message` only.|
|`tests/`|Three framework-free Node scripts (see Testing & QA).|
|`store-listing/`|`master.py` (TITLES/SHORTS/LONGS for 17 locales) + `build.py` (validate + generate `out/<lang>.md`; `out/` gitignored).|

## Development Commands

No build/test/lint tooling exists. Manual workflow:

1. `chrome://extensions` → enable Developer mode → "Load unpacked" → select this repo folder.
2. After every change: reload the extension (service worker dies on edit) and reopen the popup.

```bash
node --check popup/popup.js        # quick syntax check (all files are classic scripts)

node tests/check-locales.js        # 17-locale parity + manifest wiring + code refs
node tests/check-stagger.js        # restore-queue logic
node tests/check-automode.js       # auto-snooze selection logic

python3 store-listing/build.py     # validates listing table, generates store-listing/out/<lang>.md
```

## Code Conventions & Common Patterns

- ES classes with `static` methods for managers (`AlarmManager`, `Storage`, `Settings`); instance classes with a single global for UI (`const i18n`, `const soundManager`). One-line `// purpose` header comment per file; `// ── Section ──` dividers.
- `chrome.*` callbacks wrapped in `new Promise((resolve) => ...)` and consumed with `async/await`. `onMessage` listeners return `true` when responding async; fire-and-forget sends use `.catch(() => {})`.
- Single quotes, semicolons, 2-space indent. No linter/formatter config — match surrounding style.
- New UI strings MUST be added to `_locales/en/messages.json` (with a `description`) AND translated into all 16 other locales (message-only). Message names are FLAT underscores (`nav_dashboard`); markup uses `data-i18n="key.path"` (dot form), JS uses `i18n.get('key.path')` / `i18n.get('key.path', [subs])` for `$n` placeholders. `node tests/check-locales.js` enforces parity, manifest wiring, and that every literal key referenced in popup.js/popup.html/background.js exists in en.
- Settings readers deep-merge nested objects on top of defaults (`settings.autoMode = { ...DEFAULT.autoMode, ...(settings.autoMode || {}) }` after `{ ...DEFAULT_SETTINGS, ...stored }`) — replicated in every settings reader; do the same for any new settings key.
- Crash-safety comments state invariants («Mark expired BEFORE opening», «Persist BEFORE closing tabs») — keep them when editing those code paths.
- Tab lists are rendered by building innerHTML template strings (titles/URLs interpolated unescaped) with handlers re-attached via `querySelectorAll` after each render — existing pattern; follow it rather than silently refactoring.

## Important Files

- `manifest.json` — MV3; permissions `alarms`, `storage`, `tabs`, `notifications`, `offscreen`; `host_permissions: <all_urls>`; classic service worker (no `"type": "module"`); `default_locale: "en"`; name/description/action title via `__MSG_*__`.
- `popup/popup.js` — entry point for all UI behavior; has its own `DEFAULT_SETTINGS` copies — grep before editing. Init awaits `i18n.ready` before rendering.
- `popup/locales.js` — `I18n` over lib/messages.js: `get()` maps dotted→underscore + forwards `$n`, `setLocale()` persists to storage 'locale', `updateUI()` applies `data-i18n`, `localeTag()` gives BCP47 for `Intl`.
- `lib/messages.js` — locale core shared by popup and background (`messagesResolveLocale`, `messagesSub`, `messagesLoad`, `MESSAGES_SUPPORTED`).
- `background/alarmManager.js` — `AlarmManager` statics: `calculateScheduledTime`, `selectNextDueTab`, `countDueTabs`, `selectTabsForAutoSnooze`, `formatCountdown`. The selection functions are pure (no `chrome.*`) and Node-testable.
- `background/background.js` — alarm/startup/message listeners, `restoreOverdueTabs()`, `ensureAutoModeAlarm()`, `playRestoreSound()`.
- `lib/queueStagger.js` — pure `staggerScheduledTime(baseTime, existingTabs, excludeId)`.
- `PLAN.md` (Russian) — dev plan; next-session tasks in «Приоритет 1». `КОНКУРЕНТЫ.md` (Russian) — competitor research. `PRIVACY.md` (English) — store privacy policy.

## Runtime/Tooling Preferences

- Pure classic scripts — do NOT convert to ES modules; `background.js` uses `importScripts`.
- No npm, no bundler, no transpiler; files load directly in Chrome. Node is used only for running tests/syntax checks; Python 3 only for store-listing.
- Notification icon path `'../icons/icon48.png'` is relative to the service worker — leave as-is. Prefer the callback form of `chrome.notifications.create` over assuming promise support.
- Versioned release zips in root (`oneclick-snooze-1.4.1.zip` … `1.5.1.zip`) are manual artifacts, not build output.

### Pitfalls

- Preset logic divergence (see duplication list) — three-way edit required for `calculateScheduledTime`.
- `popup.js` is a ~1760-line monolith — grep for the symbol before editing; `DEFAULT_SETTINGS` exists in multiple copies.
- Store/manifest name (v1.4.2+) is keyword-led per locale (en `extName` = "Tab Snooze - Save Tabs for Later & Reopen") and MUST stay in sync with `TITLES`/`SHORTS` in `store-listing/master.py` (master keys: zh_CN→zh, zh_TW→tw, pt_BR→pt). Rewording CTA tails requires updating the `CTA` dict in `store-listing/build.py`. The in-product popup keeps the hardcoded brand "🦉 OneClick Snooze" + `Free` badge by design.
- `check-locales.js` scans only LITERAL i18n keys; dynamically concatenated keys (string ending in `.`) are skipped — reference new keys literally somewhere or the test won't guard them.
- `PLAN.md` is partially stale (says 5 languages; repo has 17) — trust the code and this file over it.

## Testing & QA

Three automated tests, no CI, no test framework, no coverage. Each accumulates failures and exits 1 on any mismatch; they `require()` the CommonJS-guarded modules directly (all tested logic is pure, no chrome mocking):

- `tests/check-locales.js` — validates `_locales`: all 17 locales with exactly en's key set, non-empty messages, `$n` placeholder parity, manifest `default_locale` + `__MSG_*__` refs resolve in en, every literal `i18n.get`/`data-i18n`/`msgs.*` key in popup.js/popup.html/background.js exists in en, and pure locale logic in lib/messages.js (resolve precedence, alias mapping, substitution).
- `tests/check-stagger.js` — restore queue: `staggerScheduledTime` (same-slot offsets, edited-tab exclusion, legacy offsets) and `AlarmManager.selectNextDueTab` / `countDueTabs`.
- `tests/check-automode.js` — Auto Snooze: `selectTabsForAutoSnooze` (cap, inactivity `>=` threshold, `idleHours: 0` disables, active/pinned/audible/service-page exclusions, oldest-first, unknown `lastAccessed`, dedupe) and relative `1h`/`3h`/`6h` presets in `AlarmManager.calculateScheduledTime`.

Test-eligible pure logic (no `chrome.*`): `Settings.calculateScheduledTime`, `AlarmManager.calculateScheduledTime`, `AlarmManager.formatCountdown`, `AlarmManager.selectNextDueTab`, `AlarmManager.countDueTabs`, `AlarmManager.selectTabsForAutoSnooze`, `staggerScheduledTime`. Keep new logic pure + CommonJS-guarded to stay testable.

Manual QA matrix: `PLAN.md` «Приоритет 2» (presets, languages, sounds, navigation/counters); «Приоритет 4.2» = pre-publish browser matrix (Chrome, Brave, Edge).

### Storage schema

- `snoozedTabs` (array): `{ id (base36 timestamp+random), tabId, url, title, favicon, scheduledTime (epoch ms; may carry +5 s queue offset), createdTime, preset ('evening'|'tomorrow'|'nextweek'|'custom'|'minutes_<n>'|smart ids|'auto_<preset>'), presetLabel, status: 'active'|'expired', completedAt?, repeat? ('daily'|'weekdays'|'weekly'), lastRestoredAt? (set on each recurring restore), isCurrentTab? (transient, popup-only) }`. History = records with `status: 'expired'`; never pruned except `clearHistory()`. Recurring tabs never expire on restore: background (`restoreOverdueTabs`) and popup `openTabNow` advance `scheduledTime` via `advanceRepeatTime` and re-create the `snooze_` alarm.
- `settings`: `{ presets: [{id, label, icon, hour, minute, enabled}], showCompleted, completedDuration, soundEnabled, focusRestoredTab, desktopNotifications?, autoMode: { enabled, maxTabs, idleHours, snoozePreset: '1h'|'3h'|'6h'|'12h'|'tomorrow'|'nextweek' } }`.
- `locale`: string code from the in-app switcher (separate key, not inside settings).
- Alarms: `snooze_{tabData.id}` (background ignores anything else), plus periodic `catchup` (5 min) and `automode` (15 min, only when autoMode enabled).
