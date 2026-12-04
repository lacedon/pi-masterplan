# pi-sidebar-cockpit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Pi package that adds a bar/sidebar cockpit (session name, plan, live status, sessions modal) and dialog styling to Pi's TUI.

**Architecture:** Pure state modules (config, archive store, naming, plan reader, status/dialog trackers, dock reader) feed shared section renderers. Two views consume them: a bar widget above the editor (public API) and a sidebar column that wraps Pi's fullscreen layout root. All Pi-internal touch points live in one module (`src/pi-internals.ts`), are feature-detected, and fall back to the bar or to unstyled dialogs.

**Tech Stack:** TypeScript (ESM), Node >= 26 (native type stripping for tests), `node:test` + `node:assert/strict`, `tsc --noEmit` for types. Host packages `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` 1.8.x as `peerDependencies: "*"` and `devDependencies` (tests/types only). No runtime dependencies.

**Spec:** `docs/specs/2026-12-04-pi-sidebar-cockpit-design.md` (read fully). **Spike findings:** `docs/spikes/2026-12-04-spike-findings.md` (source line refs, recommended techniques). Throwaway prototypes from the spikes are in `/tmp/psc-spikes/` (may be gone; findings describe them).

## Global Constraints

- Pi 1.8.x. Host packages never in `dependencies` (packages.md: duplicate classes).
- Config file `~/.pi/agent/pi-sidebar-cockpit.json` via `getAgentDir()`; state file `~/.pi/agent/pi-sidebar-cockpit.state.json`.
- Defaults: `layout: "sidebar"`, `transcriptMaxWidth: 120`, `sidebarWidth: 32`, `sidebarMinTerminalWidth: 100`, `sidebarVisible: true`, `toggleSidebarKey: "alt+s"`, `sessionsKey: "alt+o"`, `dimSidebarOnDialog: true`, `namingModel: undefined`.
- Session name max 120 characters, single line. Naming model timeout 15 s.
- Plan glyphs: `✓` completed, `▸` in_progress, `○` pending, `✗` blocked/cancelled. Empty plan text: `no plan`. Unnamed session text: `New session`.
- Status labels exactly: `Waiting for your answer`, `Running <tool>`, `Thinking`, `Waiting for you`.
- Bar: rounded box (`╭╮╰╯─│`), 4 lines collapsed, max 6 expanded.
- UI only when `ctx.hasUI && ctx.mode === "tui"`; other modes: naming only.
- Never throw into Pi's render loop: every `render()` catches and renders `—` for the failing section.
- Internal patches: instance only (never prototype), restored on `session_shutdown` only if still ours.
- All rendered lines: `visibleWidth(line) <= width`.

## Review Focus

1. Session switch / `/reload` while a dialog is open: dim and "Waiting for your answer" must clear (no `ui_prompt_end` arrives). → Task 3 test `dialog tracker resets`.
2. pi-power-pack absent or dock shape changed: no crash, `no plan`, no background lines. → Task 3 test `readDock tolerates garbage`.
3. Narrow terminals (bar at width 40, sidebar entry hidden below 100): no overflow, name truncated first, button shrinks to `[alt+o]`. → Task 6 test `bar at narrow width`.
4. User runs `/name` while the naming model call is pending: user's name wins. → Task 4 test `user name wins race`.
5. Deleting the current session or a corrupted state file: current is refused; corrupt state is backed up to `.bak` and treated as empty. → Task 5 tests `refuses current` / `corrupt state`.

---

## File Structure

```
package.json             pi manifest, scripts, peer/dev deps
tsconfig.json
src/index.ts             extension entry: wiring of events, shortcuts, views
src/config.ts            config load + defaults + validation
src/archive-store.ts     archived-session flags, atomic JSON state file
src/format.ts            elapsed / relative-time / truncation helpers
src/plan.ts              read task list from session entries, plan lines
src/dock.ts              read + validate pi-power-pack activity dock, first-seen timers
src/status.ts            StatusTracker (primary state + since)
src/dialogs.ts           DialogTracker (prompt depth, ask_user gate)
src/naming.ts            naming rule + model call + race handling
src/sessions.ts          session rows (sort/filter/mark), delete file
src/ui/sections.ts       shared section renderers (session, plan, status)
src/ui/bar.ts            BarComponent (widget above editor)
src/ui/sidebar.ts        SidebarColumn (VStack + MouseRegion button)
src/ui/sessions-modal.ts SessionsModal overlay component
src/pi-internals.ts      layout-root wrap, dialog patches (all non-public access)
src/dim.ts               ANSI dimming + popup background line transforms
test/*.test.ts           unit and fake-terminal tests
test/helpers/fake-terminal.ts  TuiAltScreen + fake Terminal harness
test/smoke/pty-smoke.py  PTY smoke test of `pi -e .` (compat check)
```

---

### Task 1: Package scaffold + config

**Files:**
- Create: `package.json`, `tsconfig.json`, `src/config.ts`, `src/index.ts` (empty default export for now), `.gitignore` (`node_modules`)
- Test: `test/config.test.ts`

**Interfaces:**
- Produces:
  - `type Layout = "sidebar" | "bar"`
  - `interface CockpitConfig { layout: Layout; transcriptMaxWidth: number; sidebarWidth: number; sidebarMinTerminalWidth: number; sidebarVisible: boolean; toggleSidebarKey: string; sessionsKey: string; dimSidebarOnDialog: boolean; namingModel?: string }`
  - `const DEFAULT_CONFIG: CockpitConfig`
  - `function configPath(): string` → `join(getAgentDir(), "pi-sidebar-cockpit.json")`
  - `function statePath(): string` → `join(getAgentDir(), "pi-sidebar-cockpit.state.json")`
  - `function loadConfig(file?: string): { config: CockpitConfig; warnings: string[] }`

- [ ] **Step 1: Scaffold.** `package.json`: `"type": "module"`, `"keywords": ["pi-package"]`, `"pi": { "extensions": ["./src/index.ts"] }`, `"engines": { "node": ">=26" }`, scripts `"test": "node --test test/*.test.ts"`, `"check": "tsc --noEmit"`. `peerDependencies` and `devDependencies`: `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui` (`"*"` / `"^1.8.0"`), dev `typescript`, `@types/node`. `tsconfig.json`: `strict`, `module`/`moduleResolution` `nodenext`, `allowImportingTsExtensions`, `noEmit`, `verbatimModuleSyntax`, `erasableSyntaxOnly` (Node type stripping: no enums, no parameter properties). Relative imports use `.ts` extensions. Run `npm install`.

- [ ] **Step 2: Write failing tests** in `test/config.test.ts` (use a temp dir file):
  - `defaults when file missing`: `loadConfig("/nonexistent")` deep-equals `{ config: DEFAULT_CONFIG, warnings: [] }`.
  - `partial file merges`: file `{"transcriptMaxWidth": 100}` → `config.transcriptMaxWidth === 100`, other keys default.
  - `invalid values ignored with warning`: `{"sidebarWidth": -3, "layout": "left"}` → both default, `warnings.length === 2`.
  - `bad JSON`: file `{nope` → defaults, 1 warning.

- [ ] **Step 3: Run** `npm test` → FAIL (module missing).
- [ ] **Step 4: Implement `src/config.ts`.** Numbers must be positive integers; `layout` one of the two values; keys non-empty strings; `namingModel` `provider/model-id` string.
- [ ] **Step 5: Run** `npm test && npm run check` → PASS.
- [ ] **Step 6: Commit** `git add -A && git commit -m "feat: package scaffold and config loader"`

---

### Task 2: Formatting + plan reader

**Files:**
- Create: `src/format.ts`, `src/plan.ts`
- Test: `test/format.test.ts`, `test/plan.test.ts`

**Interfaces:**
- Produces:
  - `formatElapsed(ms: number): string` → `"12s"`, `"3m 05s"`, `"1h 02m"`
  - `formatAgo(then: Date, now: Date): string` → `"now"` (<60 s), `"5m"`, `"2h"`, `"3d"`
  - `type TaskStatus = "pending" | "in_progress" | "completed" | "blocked" | "cancelled"`
  - `interface PlanTask { id: string; content: string; status: TaskStatus }`
  - `readPlan(entries: readonly SessionEntry[]): PlanTask[] | undefined` (`SessionEntry` from pi-coding-agent; pass `ctx.sessionManager.getBranch()`)
  - `planSummary(tasks: PlanTask[] | undefined): string` → `"3/7 ▸ <in-progress content>"` or `"no plan"`
  - `planLines(tasks: PlanTask[] | undefined, maxLines: number): string[]` (unstyled `"<glyph> <content>"`; window around the in-progress task, last line `"+N more"` when cut)

- [ ] **Step 1: Write failing tests.**
  - `formatElapsed`: `12_000→"12s"`, `185_000→"3m 05s"`, `3_720_000→"1h 02m"`, `0→"0s"`.
  - `formatAgo`: 30 s → `"now"`, 5 min → `"5m"`, 2 h → `"2h"`, 3 d → `"3d"`.
  - `readPlan` uses latest `custom` entry with `customType === "task-list-state"` and `data.state.tasks`; with none, the latest `toolResult` message for `toolName === "task_list"` with `details.state.tasks`; returns `undefined` when neither; ignores tasks with unknown status or non-string content.
  - `planSummary`: tasks `[completed, completed, completed, in_progress "Add tests", pending×3]` → `"3/7 ▸ Add tests"`; all completed → `"7/7 ✓"`; `undefined` or `[]` → `"no plan"`.
  - `planLines` with 10 tasks, in-progress at index 6, `maxLines 5` → 4 task lines containing index 6, then `"+6 more"`.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement.** Entry shapes: see spike findings §4 "Plan source" (`PP/task-list/state.ts:94-108`). Scan entries from the end.
- [ ] **Step 4: Run** `npm test && npm run check` → PASS.
- [ ] **Step 5: Commit** `feat: formatting helpers and plan reader`

---

### Task 3: Status, dialog tracker, dock reader

**Files:**
- Create: `src/status.ts`, `src/dialogs.ts`, `src/dock.ts`
- Test: `test/status.test.ts`, `test/dialogs.test.ts`, `test/dock.test.ts`

**Interfaces:**
- Consumes: `formatElapsed` (Task 2).
- Produces:
  - `type PrimaryKind = "dialog" | "tool" | "thinking" | "idle"`
  - `class StatusTracker { constructor(now?: () => number); agentStart(): void; agentEnd(): void; toolStart(toolName: string): void; toolEnd(toolName: string): void; primary(dialogOpen: boolean): { kind: PrimaryKind; label: string; since: number } }`
  - `class DialogTracker { promptStart(kind: string): void; promptEnd(kind: string): void; askUserStart(): void; askUserEnd(): void; reset(): void; isOpen(): boolean; isOverlay(): boolean; setOwnModalOpen(open: boolean): void }`
  - `interface DockItem { id: string; kind: "subagent" | "terminal"; title: string; activity?: string; since: number }`
  - `class DockReader { constructor(now?: () => number); read(ui: object): DockItem[] }`
  - `DOCK_KEY = Symbol.for("shariq-pi-extensions/activity-dock/v1")`

- [ ] **Step 1: Write failing tests.**
  - Status: idle initially (`"Waiting for you"`); `agentStart` → `"Thinking"`; `toolStart("bash")` → `"Running bash"`; `toolEnd` → `"Thinking"`; `agentEnd` → idle; `primary(true)` → `"Waiting for your answer"` regardless; `since` resets on each kind change and not on repeated same-kind calls (fake clock).
  - Dialogs: `promptStart("select")` → `isOpen() && !isOverlay()`; `promptStart("custom")` without ask_user → `!isOpen()`; `askUserStart(); promptStart("custom")` → `isOpen() && isOverlay()`; nested start/start/end → still open; `setOwnModalOpen(true); promptStart("custom")` → not open; **`dialog tracker resets`**: open then `reset()` → closed and depth 0.
  - Dock: with `globalThis[DOCK_KEY]` a `WeakMap` → `Map{"subagents":[{id,label:"Subagent",title,detail:"bash · 4s",state:"active"}],"background-terminals":[{id,label:"Terminal",title:"npm test",detail:"0s · ok"}],"task-list":[…]}` → two items, task items ignored, subagent `activity === "bash"`, terminal has no activity; `since` is first-seen and stable across reads; item gone then back → new `since`. **`readDock tolerates garbage`**: registry missing, not a WeakMap, entry not an array, items missing `id` → `[]` / skipped, never throws.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Dialog rule from spec §9: `open = depth > 0 && (nonCustomDepth > 0 || (askUserActive && !ownModalOpen))`. Dock: look up `registry.get(ui)` on every read, never cache the map; group by `label` `"Subagent"`/`"Terminal"`; activity = first ` · ` segment of `detail` for subagents.
- [ ] **Step 4: Run** `npm test && npm run check` → PASS.
- [ ] **Step 5: Commit** `feat: status, dialog and dock trackers`

---

### Task 4: Session naming

**Files:**
- Create: `src/naming.ts`
- Test: `test/naming.test.ts`

**Interfaces:**
- Produces:
  - `decideName(firstMessage: string): { kind: "direct"; name: string } | { kind: "model" }` — direct when trimmed text ≤120 chars, single line after collapsing whitespace, and not starting with `/`.
  - `fallbackName(text: string): string` — whitespace collapsed to one line, cut to 120 (`…` included in the 120).
  - `cleanModelOutput(text: string): string | undefined` — first non-empty line, strip surrounding quotes, cut to 120; `undefined` if empty.
  - `interface NamingDeps { getName(): string | undefined; setName(name: string): void; summarize?: (text: string, signal: AbortSignal) => Promise<string> }`
  - `nameSession(firstMessage: string, deps: NamingDeps, timeoutMs = 15_000): Promise<void>`

- [ ] **Step 1: Write failing tests.**
  - `decideName("Fix login redirect")` → direct; 121-char text → model; `"/skill:debug foo"` → model; `"line1\nline2"` short → direct `"line1 line2"`.
  - `nameSession` with existing name → `setName` not called.
  - model path: `summarize` resolves `'"Fix Auth0 redirect"\nextra'` → `setName("Fix Auth0 redirect")`.
  - no `summarize` → `setName(fallbackName(text))`; `summarize` rejects or exceeds timeout (use `timeoutMs: 10`) → fallback name.
  - **`user name wins race`**: `getName` returns `undefined` at start, `"Mine"` after `summarize` resolves → `setName` not called.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Re-check `getName()` right before `setName`.
- [ ] **Step 4: Wire in `src/index.ts`:** on `input` store the latest `event.text` if no name yet; on `agent_start`, once per session id, call `nameSession` without awaiting. `summarize` exists only when `config.namingModel` resolves via `ctx.modelRegistry.find(provider, id)`; it calls `ctx.modelRegistry.complete(model, { systemPrompt: "Summarize the user's request as one line, max 120 characters. Output only the line.", messages: [user text] }, { signal })` and returns the text content. `getName = pi.getSessionName`, `setName = pi.setSessionName`. Runs in every mode.
- [ ] **Step 5: Run** `npm test && npm run check` → PASS. Manual: `pi -e .`, send a 300-char message with `namingModel` set → `/resume` shows the generated name.
- [ ] **Step 6: Commit** `feat: automatic session naming`

---

### Task 5: Archive store + session rows + delete

**Files:**
- Create: `src/archive-store.ts`, `src/sessions.ts`
- Test: `test/archive-store.test.ts`, `test/sessions.test.ts`

**Interfaces:**
- Consumes: `statePath()` (Task 1), `formatAgo` (Task 2).
- Produces:
  - `class ArchiveStore { constructor(file: string); isArchived(id: string): boolean; setArchived(id: string, archived: boolean): void; remove(id: string): void; warning?: string }` — loads on construct; every change writes atomically (`writeFileSync(tmp)` + `renameSync`).
  - `interface SessionRow { id: string; path: string; title: string; ago: string; messageCount: number; current: boolean; archived: boolean }`
  - `buildRows(sessions: SessionInfo[], opts: { currentId: string; isArchived: (id: string) => boolean; showArchived: boolean; now: Date }): SessionRow[]` — title = `name` ?? `firstMessage` collapsed to one line ?? `"New session"`; sort by `modified` desc; hide archived unless `showArchived`, but never hide current.
  - `deleteSessionFile(path: string): Promise<void>` — `trash` CLI first (`spawnSync("trash", [path])`, prefix `--` if path starts with `-`), else `fs.promises.unlink`.
  - `canDelete(row: SessionRow): boolean` → `!row.current`

- [ ] **Step 1: Write failing tests.**
  - Store: set/get roundtrip persists across new instances; `remove` drops the id; **`corrupt state`**: file `{x` → empty store, `<file>.bak` exists with the old content, `warning` set.
  - Rows: sort order; archived hidden/shown; current archived still shown and `current: true`; unnamed uses first message; `ago` via fake `now`.
  - **`refuses current`**: `canDelete` false for current row.
  - `deleteSessionFile` on a temp file → file gone (works with or without `trash` installed).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test && npm run check` → PASS.
- [ ] **Step 5: Commit** `feat: archive store and session rows`

---

### Task 6: Section renderers + bar layout (first usable release)

**Files:**
- Create: `src/ui/sections.ts`, `src/ui/bar.ts`, `test/helpers/fake-terminal.ts`
- Modify: `src/index.ts`
- Test: `test/bar.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - `interface CockpitView { sessionName: string; plan: PlanTask[] | undefined; primary: { label: string; since: number }; background: DockItem[]; now: number }`
  - `type ViewSource = () => CockpitView`
  - `sessionSection(view, width, theme, maxLines): string[]`, `planSection(view, width, theme, maxLines): string[]`, `statusSection(view, width, theme): string[]` — styled with theme tokens (`accent`, `muted`, `dim`, `success`, `warning`), each line truncated with `truncateToWidth`.
  - `class BarComponent implements Component { constructor(source: ViewSource, theme: Theme, opts: { sessionsKey: string; onSessionsClick: () => void }); expanded: boolean; render(width: number): string[]; invalidate(): void }`
  - `createFakeTui(cols: number, rows: number): { tui: TuiAltScreen; screen(): string[]; resize(cols, rows): void; mouse(...) }` — port of the spike harness (`/tmp/psc-spikes/a-layout.mjs`; findings §1 "Proof").

- [ ] **Step 1: Write failing tests** (`BarComponent` rendered directly, plain theme stub):
  - collapsed at width 100 → exactly 4 lines, first starts `╭`, last starts `╰`; line 2 contains session name, `Thinking 12s`, `[Sessions alt+o]`; line 3 contains `3/7 ▸` and `2 sub-agents · 1 terminal`.
  - no background items → counts part omitted.
  - expanded with 3 dock items → 6 lines, last content line `+1 more`.
  - **`bar at narrow width`**: width 40 → every line `visibleWidth === 40`, button rendered as `[alt+o]`, name truncated with `…`.
  - a section throwing → that segment renders `—`, no throw.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** sections and bar. Button click in fullscreen: wrap the button segment's row in `MouseRegion` only if trivial; otherwise rely on the key (sidebar has the clickable button, Task 8).
- [ ] **Step 4: Wire in `src/index.ts`** (TUI mode only): on `session_start` load config (notify warnings once), create trackers, `ctx.ui.setWidget("pi-sidebar-cockpit", (tui, theme) => new BarComponent(...), { placement: "aboveEditor" })`; route events `agent_start/agent_end/tool_execution_start/tool_execution_end/ui_prompt_start/ui_prompt_end/session_info_changed/turn_end` to trackers and `tui.requestRender()`; 1 s `setInterval` only while primary is not idle or dock has items; `registerShortcut(config.toggleSidebarKey)` toggles `expanded`; on `session_shutdown` clear interval, `dialogs.reset()`, remove widget. View source reads `pi.getSessionName()`, `readPlan(ctx.sessionManager.getBranch())`, `dockReader.read(ctx.ui)`.
- [ ] **Step 5: Run** `npm test && npm run check` → PASS. Manual: `pi -e .` → bar visible, status changes while the agent works, `alt+s` expands.
- [ ] **Step 6: Commit** `feat: bar layout`

---

### Task 7: Sessions modal

**Files:**
- Create: `src/ui/sessions-modal.ts`
- Modify: `src/index.ts`
- Test: `test/sessions-modal.test.ts`

**Interfaces:**
- Consumes: `buildRows`, `ArchiveStore`, `deleteSessionFile`, `canDelete` (Task 5); `DialogTracker.setOwnModalOpen` (Task 3).
- Produces:
  - `type ModalResult = { action: "switch"; path: string } | undefined`
  - `class SessionsModal implements Component { constructor(deps: { load: (showArchived: boolean) => Promise<SessionRow[]>; archive: ArchiveStore; confirmDelete: (title: string) => Promise<boolean>; deleteFile: (path: string) => Promise<void>; notify: (msg: string) => void; done: (r: ModalResult) => void; requestRender: () => void; theme: Theme; keybindings: KeybindingsManager }); render(width): string[]; handleInput(data: string): void; invalidate(): void }`
  - `openSessionsModal(ctx: ExtensionContext, deps): Promise<void>` in `src/index.ts`: `ctx.ui.custom(..., { overlay: true, overlayOptions: { anchor: "center", width: "70%", minWidth: 50, maxHeight: "80%" } })`, then `ctx.switchSession(path)` on `switch`.

- [ ] **Step 1: Write failing tests** (component driven with key strings):
  - renders rows `● <title> · current`, `<title> · 5m · 12 msgs`; header shows key hints `enter switch · a archive · d delete · h archived · esc close`.
  - `↓ enter` → `done({action:"switch", path: rows[1].path})`.
  - `a` on a row → `archive.setArchived(id, true)` and row disappears (unless current); in archived view `a` unarchives.
  - `h` toggles archived view (reloads rows with `showArchived: true`).
  - `d` on current → `notify` called, `deleteFile` not called; `d` on other → `confirmDelete(title)`; true → `deleteFile(path)`, `archive.remove(id)`, row removed; false → nothing.
  - `esc` → `done(undefined)`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Row list via pi-tui `SelectList` or a simple windowed list; modal draws its own background (theme `customMessageBg` or computed popup colour from Task 9 if available — plain border is fine here). `confirmDelete` uses `ctx.ui.confirm("Delete session?", "<title> — this cannot be undone")`; mark modal open via `dialogs.setOwnModalOpen(true/false)` around `custom()`.
- [ ] **Step 4: Wire** `registerShortcut(config.sessionsKey)` and bar `onSessionsClick` → `openSessionsModal`. `load` = `SessionManager.list(ctx.cwd)` → `buildRows`.
- [ ] **Step 5: Run** `npm test && npm run check` → PASS. Manual: `alt+o` → list, switch, archive, show archived, delete (confirm) another session.
- [ ] **Step 6: Commit** `feat: sessions modal`

---

### Task 8: Sidebar layout (fullscreen)

**Files:**
- Create: `src/ui/sidebar.ts`, `src/pi-internals.ts` (layout part)
- Modify: `src/index.ts`, `src/ui/bar.ts`
- Test: `test/sidebar.test.ts`

**Interfaces:**
- Consumes: section renderers, `ViewSource` (Task 6); `createFakeTui` (Task 6).
- Produces:
  - `class SidebarColumn` — `VStack([{ component: body, basis: 0, grow: 1, minSize: 0 }, { component: new MouseRegion(button, { onClick }), basis: "auto" }])`; body = session (≤3 lines), plan (`planLines`, remaining height), status sections; button `[ Sessions alt+o ]`.
  - `captureTui(ctx: ExtensionContext): TUI | undefined` — via throwaway `setWidget` factory (findings §1 step 1).
  - `wrapLayoutRoot(tui, sidebar: Component, opts: { sidebarWidth: number; maxWidth: number; minTerminalWidth: number; isVisible: () => boolean }): { wrapper: Component; original: Component } | { error: string }` — `isViewportTUI(tui)` false → `{error: "regular mode"}`; root from `tui.getMountedRoots?.()[0] ?? tui.layoutRoot`; must have the `Symbol.for("@earendil-works/pi-tui/layout-node")` method; then `tui.setLayoutRoot(new HStack([sidebar entry with visible: v => isVisible() && v.width >= minTerminalWidth, {component: root, basis: 0, grow: 1, shrink: 1, maxSize: maxWidth}]))`.
  - `unwrapLayoutRoot(tui, handle): void` — restores only if the current root is still `handle.wrapper`.
  - `selfCheck(tui, sidebarWidth): boolean` — after first render, `getScreenLines()` row count equals terminal rows and sidebar text appears in cols `0..sidebarWidth`.
  - `BarComponent` gains `hidden: () => boolean`; renders `[]` while the sidebar is active and visible at the current width.

- [ ] **Step 1: Write failing tests** with `createFakeTui(140, 40)` and a stub root `VStack`:
  - wrap → sidebar text in cols 0–31, root content starts at col 32, root width 108 (`min(140-32, 120)`).
  - at 200 cols → root width 120, cols 152–199 empty.
  - resize to 90 → sidebar hidden, root starts at col 0, width 90.
  - mouse click on button row → `onClick` called once; click elsewhere → not.
  - `isViewportTUI` false stub → `{ error }`; root without layout-node symbol → `{ error }`.
  - unwrap restores original; unwrap after foreign `setLayoutRoot` leaves it alone.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: Wire:** if `config.layout === "sidebar"`: capture tui → wrap → self-check on next render; on any error restore and fall back to bar with one `notify` naming the reason. `alt+s` toggles sidebar visibility in sidebar layout. Bar's `render()` re-applies the wrap if `tui.getMountedRoots?.()[0] !== wrapper` (TUI mode switch, findings §1 step 7). `session_shutdown` → unwrap.
- [ ] **Step 5: Run** `npm test && npm run check` → PASS. Manual: `pi -e .` at ≥140 cols → sidebar + capped transcript; shrink below 100 → bar appears; `pi --tui-mode regular -e .` → bar + one notice; `/reload` → no residue.
- [ ] **Step 6: Commit** `feat: sidebar layout`

---

### Task 9: Dialog styling

**Files:**
- Create: `src/dim.ts`
- Modify: `src/pi-internals.ts` (patches), `src/index.ts`
- Test: `test/dim.test.ts`, `test/dialog-styling.test.ts`

**Interfaces:**
- Consumes: `DialogTracker` (Task 3), `createFakeTui` (Task 6).
- Produces:
  - `dimLine(line: string, bg: RGB, amount = 0.5): string` — remaps SGR `38;2;r;g;b` / `38;5;n` via `mixColors`; basic 16-colour or default fg → SGR 2 (faint), re-armed after every reset.
  - `popupBgLine(line: string, bg: RGB, width: number): string` — prefix `48;2` bg, re-apply after every `0m`/`49m`, pad to `width`.
  - `resolveColors(tui, theme): Promise<{ base: RGB; popup: RGB }>` — `tui.queryTerminalColors({ timeoutMs: 200 })` else `theme.appearance` guess (`#1e1e1e` / `#ffffff`); popup = base lightened 8% (dark) or darkened 6% (light).
  - `installDialogPatches(tui, opts: { state: () => { dim: "none" | "all" | "aboveDock"; popup: boolean }; colors: { base: RGB; popup: RGB }; sidebarCols: () => number; dimSidebar: boolean; dockHeight: () => number }): () => void` — instance-patches `compositeOverlays` (dim base lines) and `compositeLineAt` (popup bg on overlay lines); returns uninstall (restores only if still ours). Missing methods → no-op uninstall.

- [ ] **Step 1: Write failing tests.**
  - `dimLine("\x1b[38;2;200;200;200mhi\x1b[0m", {r:0,g:0,b:0})` → contains `38;2;100;100;100`; `"\x1b[31mred\x1b[0m x"` → contains `\x1b[2m` before `red` and after the reset; plain `"abc"` → faint; visible text unchanged (`stripAnsi`).
  - `popupBgLine` → every segment carries the bg after resets; `visibleWidth === width`.
  - Fake TUI: overlay open with state `{dim:"all", popup:true}` → base rows dimmed, overlay rows undimmed with bg; `dimSidebar:false` → cols `0..sidebarCols` unchanged; state `{dim:"aboveDock"}` → last `dockHeight()` rows unchanged; uninstall → output identical to unpatched.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: Prototype inline-prompt dimming in real Pi** (spec §9, findings §2 last paragraph): `dockHeight` = rendered height of `tui.children[1..]` (input dock) at current width. Verify with `pi -e .` + an extension command calling `ctx.ui.select`. If the dock height cannot be determined reliably, set `aboveDock` → `none` and record the decision in the spec §9.
- [ ] **Step 5: Wire:** state = dialogs open ? (overlay ? `{dim:"all", popup:true}` : `{dim:"aboveDock", popup:false}`) : none. `tool_execution_start/end` with `toolName === "ask_user"` → `askUserStart/End`. `requestRender(true)` on change. Install on `session_start` (TUI), uninstall on `session_shutdown`.
- [ ] **Step 6: Run** `npm test && npm run check` → PASS. Manual: trigger `ask_user` (ask the agent to ask you a question) → background dimmed, popup has its own background; built-in `select` → area above dimmed; Esc → all restored; switch session while a dialog is open → no stuck dimming.
- [ ] **Step 7: Commit** `feat: dialog styling`

---

### Task 10: PTY smoke test + docs

**Files:**
- Create: `test/smoke/pty-smoke.py`, `CHANGELOG.md`
- Modify: `README.md`, `package.json` (script `"smoke": "python3 test/smoke/pty-smoke.py"`)

- [ ] **Step 1: Write the smoke test** (port of `/tmp/psc-spikes/drive.py`; findings "Method"): spawn `pi -e . --tui-mode fullscreen` in a 160×45 PTY with `PI_CODING_AGENT_SESSION_DIR` set to a temp dir (sessions isolated; no LLM calls), wait for first frame, assert the sidebar's `New session` text and `[ Sessions alt+o ]` appear left of col 32, send `/reload`, assert again, exit with `ctrl+c` twice. Exit code 0/1.
- [ ] **Step 2: Run** `npm run smoke` → PASS.
- [ ] **Step 3: Update README**: status → implemented; remove the "placeholder" note if the repo URL is final; document the compat check ("after updating Pi, run `npm run smoke`") and the regular-mode limitation. `CHANGELOG.md` `## [0.1.0]`; `package.json` `"version": "0.1.0"`.
- [ ] **Step 4: Run** `npm test && npm run check && npm run smoke` → all PASS.
- [ ] **Step 5: Commit** `chore: smoke test, docs, 0.1.0`
