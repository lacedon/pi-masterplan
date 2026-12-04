# pi-sidebar-cockpit — Spike findings

Date: 2026-12-04 · Pi 1.8.0 · pi-power-pack 0.11.3 · Spec: `docs/specs/2026-12-04-pi-sidebar-cockpit-design.md` §11

Paths below are relative to:
- `PI` = `~/.pi/agent/install/releases/1.8.0/node_modules/@earendil-works/pi-coding-agent/dist`
- `TUI` = `~/.pi/agent/install/releases/1.8.0/node_modules/@earendil-works/pi-tui/dist`
- `PP` = `~/.pi/agent/npm/node_modules/pi-power-pack/extensions`

Prototypes (throwaway, not in repo): `/tmp/psc-spikes/` — `a-layout.mjs`, `b-dim.mjs`, `c-visible.mjs`, `d-popupbg.mjs` (real `TuiAltScreen` + fake terminal), `spike.ts` + `drive.py` (real Pi 1.8.0 in a PTY, no LLM calls; output in `out/`).
Method: tmux is unavailable, so Pi was driven through a Python PTY driver. The spike extension dumps `tui.getScreenLines()` and an event log to files. Nothing was viewed in an interactive terminal, so look and feel (colours, flicker) is unverified.

## Summary

| # | Spike | Verdict | Touch points outside public API |
|---|---|---|---|
| 1 | Width control (sidebar column + transcript cap) | **GO via internals (minimal)**, fullscreen only. Regular mode: bar only | 1 read: Pi's current layout root (`tui.getMountedRoots()[0]` / `tui.layoutRoot`). Everything else is documented public API |
| 2 | Dimming | **GO via internals** | 1 protected method patched on the TUI instance: `compositeOverlays` |
| 3 | Styling `ask_user` | **GO via internals.** Detection is public; popup background needs 1 more patch | `compositeLineAt` (protected, same instance-patch technique). No fork of pi-power-pack |
| 4 | Activity dock | **GO, reduced.** Dock gives sub-agents and terminals but no timestamps or task counts. Plan comes from session entries | Reads a `Symbol.for` global owned by pi-power-pack (not Pi) |
| 5 | Dialog open/close detection | **GO public API** (`ui_prompt_start` / `ui_prompt_end`) | none |

Pi dialogs are not what the spec assumes (see "Spec changes").

---

## Spike 1 — Width control

**Question.** Can an extension render Pi's main content at a reduced width and draw columns beside it?

**Verdict: GO via internals (minimal), fullscreen only.**

### Evidence
- Fullscreen is the default (`tuiMode` default `"fullscreen"`, `PI/../docs/settings.md:100`). In fullscreen, Pi renders a layout tree set with `tui.setLayoutRoot(root)`. The root is a `VStack` of a transcript `ScrollView` and an input dock (`PI/modes/interactive/chat-viewport.js:3-27`, mounted in `interactive-mode.js:701-709` and created at `:787-800`).
- Layout engine: `TUI/layout.js` (`layoutComponent`, `renderLayoutFrame`). `HStack` and `VStack` entries support `basis`, `grow`, `shrink`, `minSize`, `maxSize` and `visible(viewport)` (`TUI/components/stack.d.ts:3-10`).
- `isViewportTUI(tui)` and `ViewportTUI.setLayoutRoot()` are exported (`TUI/index.d.ts`, `TUI/tui.d.ts:277-282`) and documented in `pi-tui/README.md:118-150` and `PI/../docs/tui.md:37`. `TuiAltScreen.setLayoutRoot` is at `TUI/tui-alt-screen.js:150-155`.
- An extension gets the `tui` object through public APIs: factory arguments of `ctx.ui.setWidget`, `setFooter`, `setHeader` and `custom` (`PI/core/extensions/types.d.ts:117-156`). It is a Proxy that always points at the current renderer (`PI/modes/interactive/tui-renderer.js`, `createInteractiveTuiReference`, wired at `interactive-mode.js:477`). `isViewportTUI`, `setLayoutRoot` and property reads all work through the proxy.
- **The only non-public step:** to keep Pi's transcript, editor and dock (including `transcriptScrollView`, which Pi holds a reference to), the extension must wrap Pi's existing root. No public getter exists. The root is readable as `tui.getMountedRoots()[0]` (protected method, `TUI/tui-alt-screen.js:160`) or the private field `tui.layoutRoot` (`:52`, `:1468`). Both work at runtime through the proxy; the TS types hide them.
- Rebuilding the root from `tui.children` (7 components in fullscreen) with a new `ScrollView` is possible but breaks Pi's `transcriptScrollView` reference (scrollbar setting, `interactive-mode.js:1711`). Not recommended.

### Proof
- Real Pi 1.8.0, fullscreen PTY (`/tmp/psc-spikes/out/events.log`, `base.json`):
  - `tui captured: mode=fullscreen isViewportTUI=true`
  - `layoutRoot ctor=VStack getMountedRoots()[0]===layoutRoot true children=7`
  - After `setLayoutRoot(HStack([sidebar(32), piRoot(maxSize 100)]))` the screen shows the sidebar in cols 0–31 and Pi's full UI in the right column. The editor and footer also respect the narrower width.
  - `/reload`: the `session_shutdown` handler restored the original root and `session_start` re-wrapped it. No residue.
- Fake terminal with the real `TuiAltScreen` (`a-layout.mjs`, `c-visible.mjs`):
  - Main column is exactly `maxSize` wide; the rest of the terminal stays empty on the right.
  - Wheel events inside the main column scroll the transcript (`scrollTop` changes, follow-mode turns off).
  - A `MouseRegion` button in the sidebar column receives `press` / `release` / `click` only for its own row. The layout hit-test is geometric (`TUI/layout.js`, `getLayoutBoxesAt`).
  - `visible: v => sidebarOn && v.width >= 100` on the sidebar entry hides it automatically below `sidebarMinTerminalWidth`, evaluated every frame. No resize listener is needed. With the sidebar hidden the main column is still capped and left-aligned.
- Regular mode (`pi --tui-mode regular`): `isViewportTUI=false` (`events.log`, "not fullscreen -> no wrap"). There is no layout engine, since the terminal owns scrollback (`pi-tui/README.md:121`). **A sidebar and transcript cap are impossible in regular mode.**

### Recommended implementation
1. In `session_start` (UI mode only) call `ctx.ui.setWidget("psc-probe", (tui) => { captured = tui; return emptyComponent })`. The factory runs synchronously. Use a throwaway widget key and remove it afterwards, or reuse the bar widget.
2. If `!isViewportTUI(tui)` → bar layout only, one-time notice (spec §5.2 wording applies to regular mode).
3. `const root = tui.getMountedRoots?.()[0] ?? tui.layoutRoot`. If it is missing, or is not a `Stack`/`ScrollView` (no `Symbol.for("@earendil-works/pi-tui/layout-node")` method) → fall back to bar.
4. `tui.setLayoutRoot(new HStack([{component: sidebarColumn, basis: sidebarWidth, grow: 0, shrink: 0, visible: v => state.sidebarVisible && v.width >= minTerminalWidth}, {component: root, basis: 0, grow: 1, shrink: 1, maxSize: transcriptMaxWidth}]))`.
   - Sidebar column: `VStack([{component: body, basis: 0, grow: 1, minSize: 0}, {component: MouseRegion(button), basis: "auto"}])`. The spike's toy sidebar used `basis: auto` and shrank the button to 0 rows; use `basis: 0` and `grow: 1`.
   - Keep the same wrapper for the cap when the sidebar is hidden. A hidden sidebar is `visible: false`, not a different tree.
5. Bar layout while in fullscreen: the bar widget lives in the dock inside the capped main column, so the cap applies automatically. In the sidebar layout the bar widget renders `[]` (it can read `tui.terminal.columns` or use the same width test).
6. Teardown: on `session_shutdown`, `tui.setLayoutRoot(originalRoot)` only if `tui.layoutRoot === ourWrapper`.
7. Mode switch (`/settings` → TUI mode): Pi creates a new TUI and mounts its own root (`interactive-mode.js:719-762`). Our wrapper is silently dropped. Detect it from the bar widget's `render()` (it stays mounted, and the `tui` proxy points to the new renderer): if `tui.getMountedRoots()[0] !== ourWrapper`, re-apply or fall back. Not exercised live (needs `/settings`); this follows from the source.

### Risk (Pi updates)
- Touch point: reading the current root. If Pi renames or removes it, fallback to bar (feature-detect, never throw).
- Behavioural coupling: Pi's root must be a layout node (`VStack`) so it can be nested in an `HStack`. This holds in 1.8.0. If Pi turns the root into a non-layout-node component, nesting breaks (it would be rendered as a leaf and cropped). A startup self-check (render one frame, compare `getScreenLines()` row count / widths) detects that.
- Overlays (modal, `ask_user`) centre relative to the whole terminal, not the main column. They may overlap the sidebar. Acceptable.
- The scrollbar sits at the right edge of the capped column, not at the terminal edge.
- Risk level: **low–medium**. One private read, the rest documented.

---

## Spike 2 — Dimming

**Question.** Can an extension recolour already-rendered lines behind an overlay with public APIs only?

**Verdict: GO via internals.** No public hook exists, so it is not "public API". A degraded public alternative is listed below.

### Evidence
- Frame pipeline (`TUI/tui-alt-screen.js:1462-1481`): `renderLayoutFrame(...)` → `screen = compositeOverlays(screen, w, h)` → selection → output. The base lines are a plain `string[]` passed to `compositeOverlays` (`TUI/tui.js:1078`, `protected` in `TUI/tui.d.ts:415`), which overlays composite on top of. Overlays render via their own component, so they are not in the base lines.
- No public hook runs after layout and before overlays. Component-level wrapping cannot work: the layout engine paints only leaf components' `render()` output, and nested stacks are laid out by `Symbol.for("@earendil-works/pi-tui/layout-node")` (`TUI/layout.js`), so a wrapper around the root cannot post-process the painted rows.

### Proof
- Real Pi (`during-overlay.json`, `during-select.json`): instance patch `tui.compositeOverlays = function (lines, w, h) { return orig.call(this, dimmed ? lines.map(dim) : lines, w, h) }` installed from an extension. During a dialog the screen rows carried recoloured SGR (`rawBodyRow`: `38;2;60;60;60` for text originally ~rgb 90 grey; sidebar text faint `\x1b[2m`). When the dialog closed the patch was removed and `/reload` restored it cleanly (`delete tui.compositeOverlays` restores the prototype method).
- Fake terminal (`b-dim.mjs`, `dim.mjs`): `dimAnsi` remaps SGR `38/48;2;r;g;b` and `38/48;5;n` toward the background via public `mixColors`/`colorToRgb`/`rgbColor` (`TUI/index.d.ts`). Basic 16-colour codes (30–37, 90–97) cannot be mixed without a palette, so they get SGR 2 (faint). A reset (`\x1b[0m`) re-arms faint. The overlay row stays undimmed because the overlay is composited after the dimmed base.
- Excluding the sidebar from dimming (`dimSidebarOnDialog: false`): `sliceByColumn(line, 0, sidebarWidth, true) + dim(sliceByColumn(line, sidebarWidth, …, true))` works (`c-visible.mjs`).

### Recommended implementation
- Patch only the TUI instance, never the prototype. Feature-detect `typeof tui.compositeOverlays === "function"`.
- Store `orig`. On teardown restore only if `tui.compositeOverlays === ourPatch` (else another extension chained on top; leave it).
- Dim state is driven by Spike 5 events. Call `tui.requestRender(true)` on change.
- Background colour source, public: `tui.queryTerminalColors({timeoutMs})` (`TUI/tui.d.ts:272`) or `theme.colors` / `theme.appearance` guess. Pi's own theme has no plain "background" token. Tokens set to `""` resolve to the terminal default (`PI/modes/interactive/theme/theme.js:164-188`). Use `appearance` (dark `#1e1e1e` / light `#fff`) when the terminal does not report colours.
- Faint-only fallback (no truecolor): prefix `\x1b[2m`, re-arm after each reset.

### Public-only alternative (not prototyped)
A full-screen backdrop overlay (`ctx.ui.custom(..., {overlay: true, overlayOptions: {nonCapturing: true}})`) rendering a dimmed snapshot of `tui.getScreenLines()`. Downsides:
- The snapshot is frozen, so the transcript does not update behind it.
- `ask_user`'s overlay may be shown before or after the backdrop (z-order race via `focusOrder`).
- `getScreenLines()` is a public method of `TuiAltScreen` but not on the `TUI`/`ViewportTUI` interface.

### Risk
`compositeOverlays` is `protected`; a rename in a Pi update disables dimming (feature-detect, degrade to no dimming, keep popup border). Medium.

### Inline dialogs need different handling (see "Spec changes")
For Pi's built-in `select`/`confirm`/`input`/`editor` there is no overlay. The dialog sits in the editor slot, which is part of the base lines (`interactive-mode.js:2303-2325`). A naive dim also dims the dialog itself; this was confirmed in `during-select.json`. Not prototyped: dim only the rows above the dock. Dock height is the rendered height of `tui.children[1..6]` (public `children`, 7 entries in fullscreen). Needs a prototype during implementation.

---

## Spike 3 — Styling pi-power-pack `ask_user`

**Question.** Can the plugin detect and restyle `ask_user` without forking?

**Verdict: GO via internals (popup background).** Detection works on public API.

### Evidence
- `ask_user` opens `ctx.ui.custom(..., {overlay: true, overlayOptions: {width: "72%", minWidth: 48, maxHeight: "86%", anchor: "center", margin: 1}})` (`PP/ask-user/index.ts:315-358`). It does not pass `blocked`. Its content draws a framed box (`frameTop`/`frameBottom`, `PP/shared/tui-dashboard.ts:64-76`) with no background except a `selectedBg` on the highlighted option (`PP/ask-user/index.ts:254`).
- Detection (public): `ctx.ui.custom` is wrapped by the runner, so `ui_prompt_start {kind: "custom", title: undefined}` fires (`PI/core/extensions/runner.js:366-401`). Verified live for a custom overlay (`events.log`: `ui_prompt_start kind=custom title=undefined`). The tool lifecycle events `tool_execution_start` / `tool_execution_end` with `toolName === "ask_user"` identify it precisely (`PI/core/extensions/types.d.ts:1269-1271`). `ask_user` itself was not run (needs an LLM); behaviour is derived from source plus the identical `custom`/overlay code path exercised live.
- `kind: "custom"` is ambiguous. The docs say `custom` also hosts non-blocking UI (`PI/../docs/tui.md:140`). Power-pack's `/tasks` and `/term` dashboards are also `custom` overlays. Use `tool_execution_start(ask_user)` as the gate (see Spike 5).

### Proof
`d-popupbg.mjs`: patching `tui.compositeLineAt(baseLine, overlayLine, col, w, total)` (`TUI/tui.js:1150`, called per overlay line at `:1133`) to wrap the overlay line with `\x1b[48;2;r;g;bm`, re-applied after every `\x1b[0m`/`\x1b[49m`, and padded to the overlay width, produces a solid popup background. Styled text inside keeps its own foreground. Highlighted option backgrounds still win because they come later in the line. This works for any overlay, including ones we do not own, so no pi-power-pack fork is needed.

### Recommended implementation
- Same instance-patch technique as Spike 2, second hook `compositeLineAt`. Apply the background only while the dialog gate is open (`ask_user` running or `ui_prompt_start` of a non-self `custom`).
- Our own sessions modal can set its own background in its component and skip the patch (gate off while our modal is the only prompt).
- No upstream proposal to pi-power-pack is needed. It would be a nicety: pass `blocked: {kind: "question", ...}` so terminals show Pi as blocked.

### Risk
`compositeLineAt` is `protected`. If removed, popups just stay unstyled (border only). Medium. Both patches live in one small module with feature detection.

---

## Spike 4 — Activity dock

**Question.** Does the dock expose task list, sub-agent state and terminals with enough fields?

**Verdict: GO, reduced.** Sub-agents and terminals are available as text fields. The plan is not complete in the dock.

### Evidence
- The registry is `globalThis[Symbol.for("shariq-pi-extensions/activity-dock/v1")]`, a `WeakMap<ctx.ui, Map<source, ActivityItem[]>>` (`PP/shared/activity-dock.ts:20-35`). The key is `ctx.ui`, and the runner returns the same object to every extension (`PI/core/extensions/runner.js:633` `get ui() { return runner.uiContext }`). The registry is process-global, so reading it needs no import from pi-power-pack.
- `ActivityItem` = `{id, label, title, detail?, state, priority?}` (`:9-16`). There is **no start time, no structured state, no elapsed number**.
  - Terminals (`PP/background-terminals/index.ts:113-130`, source `"background-terminals"`): `label "Terminal"`, `title`, `detail = "<elapsed> · <last output line>"`, `state "active"`. Only running terminals are published.
  - Sub-agents (`PP/subagents/index.ts:530-545`, source `"subagents"`): `label "Subagent"`, `title`, `detail = "<tool|thinking> · <elapsed>"`, `state "active"`. Only running snapshots; **no "waiting"/blocked state**.
  - Tasks (`PP/task-list/index.ts:114-140`, source `ACTIVITY_SOURCE`): only non-terminal tasks while active, or the last 3 when finished, with `label "Tasks i/total"`, `title = content`, `detail = status`. Completed tasks drop out, so `done/total` is not reconstructible. Finished lists disappear after a linger timeout.
- `detail` elapsed text is **stale**. The live dump showed `detail: "0s"` for a terminal that had run for several seconds (`dock.json`, `during-overlay.json`, `after.json`): it only refreshes on manager events.
- Registry presence is checkable. `dockRegistryPresent` was `true` in the run and the key is created lazily by pi-power-pack, so handle `undefined`. After `/reload` the registry returned `{}` and was repopulated later by pi-power-pack, so always look up by the current `ctx.ui`, never cache the map.

### Proof (real Pi)
`/term start sleep 90` → `reg.get(ctx.ui)` returned `{"background-terminals":[{id:"term-1",label:"Terminal",title:"sleep 90",detail:"0s",state:"active",priority:50}]}` (`/tmp/psc-spikes/out/dock.json`). The widget `Active work 1 / ◆ Terminal sleep 90 · 0s` was visible in the screen dump.

### Plan source (fallback from spec §6.2, now primary)
The full task list is persisted: `pi.appendEntry("task-list-state", {state: {tasks: [{id, content, status, priority, note, updatedAt}], revision, ...}})` (`PP/task-list/state.ts:14`, `PP/task-list/index.ts:152-155`). `restoreTaskList` reads it through `ctx.sessionManager.getBranch()` and also falls back to `toolResult.details.state` for `toolName === "task_list"` (`PP/task-list/state.ts:94-108`). Public API only.
- Refresh triggers: `tool_execution_end` with `toolName === "task_list"`, `turn_end`, `agent_end`, `session_start`, `session_tree`, plus the 1 s tick while anything runs. There is no event for `appendEntry` made by the `/tasks` dashboard, so also re-read on the tick or render, scanning entries in reverse from the end.
- Statuses: `pending | in_progress | completed | blocked | cancelled` (`PP/task-list/types.ts:1`). This maps directly to the spec glyphs.

### Recommended implementation
- Plan: session entries (above). Dock `Tasks` items are ignored.
- Sub-agents / terminals: dock items grouped by `label` (`"Subagent"`, `"Terminal"`) or by source key. Elapsed time is our own: first-seen timestamp per `item.id`, removed when the item disappears. Sub-agent activity text = first segment of `detail` split by ` · ` (tool name or `thinking`); treat it as an opaque string, display it when present.
- Wrap the read in try/catch and validate the shape (`Array.isArray`, string fields). Unknown shape → no background lines.
- Dock appearing/disappearing triggers no event: refresh on the 1 s tick and `tool_execution_*`/`turn_*` events, and re-render on `agent_*` events.

### Risk
Reading another package's private global (`.../v1`). Mitigated by shape validation and the session-entry fallback. If power-pack renames the key, background lines vanish, which the spec already accepts (§12). Low–medium.

---

## Spike 5 — Dialog open/close detection

**Question.** Is there a reliable signal for "blocking dialog open/closed"?

**Verdict: GO public API.**

### Evidence
- `pi.on("ui_prompt_start" | "ui_prompt_end", (event, ctx) => ...)`. Event shape: `{type, reason: "ui_prompt", kind: "select"|"confirm"|"input"|"editor"|"custom", title?}` (`PI/core/extensions/types.d.ts:836-848`, handler types `:1262-1263`). Documented in `PI/../docs/extensions.md:697-720`.
- Implementation: the runner wraps `ctx.ui.select/confirm/input/editor/custom` (`PI/core/extensions/runner.js:366-401`). Start is emitted at call time; end fires in `.finally()` of the prompt promise, so it covers confirm, cancel and abort. Nested prompts coalesce into one outer span (`uiPromptDepth`). Both events are emitted through `queueMicrotask`, so there is a one-tick delay (not awaited).

### Proof (real Pi, `events.log`)
- `ui_prompt_start kind=select title=Spike select` → … → `ui_prompt_end kind=select title=Spike select`; closing via Esc resolved to `undefined`, and the end event still fired.
- `ui_prompt_start kind=custom title=undefined` → `ui_prompt_end kind=custom` for an overlay.

### Caveats
1. **Session switch / `/reload` can leave a prompt open without an end event.** `resetExtensionUI` disposes dialogs and overlays and "leaves the promises pending" (`PI/modes/interactive/interactive-mode.js:2082-2100`), so `.finally` never runs. Always clear the dialog state in `session_shutdown` / `session_start` too (spec §9 already wants dimming to end on session switch).
2. Only extension-initiated `ctx.ui.*` prompts are reported. Pi's own selectors (`/model`, `/settings`, `/resume`, login) do not go through this wrapper, so they are not detected. This does not matter for the spec (it covers extension prompts).
3. `custom` includes non-blocking UI. Treat `custom` as blocking only when:
   - `tool_execution_start` for `ask_user` is active (until its `tool_execution_end`), or
   - it matches an allow-list. Do not treat our own sessions modal as a dialog.
4. Overlapping prompts: keep a counter/set from start/end events, not a boolean.
5. Optional hardening: `ctx.ui.custom(..., {blocked: {...}})` only drives terminal program status and is not an extension-visible signal.

### Recommended implementation
`dialogOpen = counter > 0 && (kind !== "custom" || askUserActive)`. Reset on `session_shutdown`. Status line 1 `Waiting for your answer` uses the same flag.

---

## Spec changes recommended

1. **§9 / §2.4 "popup centred, position unchanged" is wrong for built-in prompts.** `ctx.ui.select/confirm/input/editor` render inline in the editor slot, replacing the editor, at the bottom of the main column (`interactive-mode.js:2303-2335`). Only `ask_user` and other `custom({overlay: true})` prompts are centred popups. Restate:
   - overlay prompts: dim everything behind + popup background;
   - inline prompts: dim the rows above the dock (needs a small prototype); the prompt itself keeps normal colours; no popup background.
2. **§5.1 / §5.2:** Real column (Approach B) is feasible only in fullscreen (the default). In `regular` mode (`pi --tui-mode regular` or settings `tuiMode`) there is no layout engine: sidebar and transcript cap are impossible, so use the bar layout without a cap there. Replace the §5.2 fallback text with "regular mode, or Pi's layout root unavailable → bar". Add `tuiMode` to the support table (§Target line).
3. **§5.1:** Document the one non-public touch point (reading Pi's layout root) and the `visible(viewport)` auto-switch. The resize rule can be implemented as `visible: v => v.width >= sidebarMinTerminalWidth` with no listener.
4. **§5.3:** The bar width cap works automatically in fullscreen because the widget sits in the capped dock. In regular mode it is full width.
5. **§6.2 Plan:** make session entries (`task-list-state`, fallback `task_list` tool-result `details.state`) the primary source, not the dock. The dock holds partial tasks only.
6. **§6.3 Status:**
   - Drop the sub-agent `waiting` state (dock exposes only running sub-agents with a tool or `thinking`).
   - Elapsed timers are the plugin's own (first-seen per dock item id). Dock `detail` elapsed values are stale.
   - Background line = `<title> · <activity|thinking> · <elapsed>`.
7. **§9:** `ask_user` detection is `tool_execution_start(ask_user)` plus `ui_prompt_start(kind: custom)`. `custom` alone is ambiguous (non-blocking UI, other dashboards). State that dimming/popup styling relies on instance patches of `compositeOverlays` and `compositeLineAt`, with silent degradation to border-only (existing fallback).
8. **§11 spike 3 / §3:** no upstream pi-power-pack change is required. Optional nicety: ask them to pass `blocked: {kind: "question", message}`. Not a dependency.
9. **§12 error handling:** add "all Pi-internal patches are feature-detected and restore on `session_shutdown` (only if still ours); a failed self-check (first frame after wrapping) restores the original root and falls back to bar". Add "dialog state is cleared on `session_shutdown`/`session_start` because `ui_prompt_end` is not emitted when Pi resets the UI".
10. **§13 testing:** add the fake-terminal harness used here (`TuiAltScreen` with a fake `Terminal`, assert on `getScreenLines()`) for layout, mouse and dim tests, plus a PTY smoke test of `pi -e` as a post-update compatibility check for the three internals (layout root read, `compositeOverlays`, `compositeLineAt`).

## Open risks and unverified

- Mode switch at runtime (`/settings` → TUI mode) not exercised live; derived from `switchTuiMode` (`interactive-mode.js:719-762`).
- `ask_user` itself was not executed (needs a model). Detection and styling were proven on an equivalent `custom` overlay and against its source.
- Dimming of inline prompts (rows above the dock) is not prototyped.
- Interactive look and feel (colour contrast of dimmed text on real themes, faint rendering in specific terminals, flicker on resize) was not visually checked. Only escape sequences and screen text were inspected.
- Basic 16-colour SGR cannot be mixed without the terminal palette, so those cells use faint only.
- All three internals are Pi 1.8.x specific. Pin a compatibility check to Pi updates (item 10).
