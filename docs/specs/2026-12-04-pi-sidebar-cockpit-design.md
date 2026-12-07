# pi-sidebar-cockpit — Design

Status: approved; updated after spikes (docs/spikes/2026-12-04-spike-findings.md)
Date: 2026-12-04
Target: Pi coding agent 1.8.x, interactive TUI mode. `fullscreen` (default): both layouts. `regular`: bar layout only, no transcript cap.

## 1. Goal

Change how Pi looks so the user can see, at a glance and without reading the transcript:

- what the current session is about,
- the plan and its progress,
- what Pi is doing right now (or whether it waits for the user),
- the other sessions of this project, and switch between them.

And make blocking dialogs visually distinct from the main context.

## 2. Scope

### In scope

1. Two layouts showing the same information: a sidebar on the right (default) or left (session name, plan, live status, sessions button) and a bordered bar above the editor (§5.3).
2. Automatic session naming after the first user message.
3. Sessions modal: list, switch, archive/unarchive, delete.
4. Dialog styling: overlay prompts (`ask_user`, other blocking `custom` overlays) get a dimmed background + distinct popup background; inline built-in prompts get the area above them dimmed (§9).
5. Transcript max width (cap).

### Out of scope

- Renaming sessions from the modal (use `/name` in the session).
- Sessions from other projects (cwd only).
- Generating summaries when the modal opens.
- Session preview in the modal.

## 3. Packaging

- Standalone Pi package `pi-sidebar-cockpit`, own GitHub repo, installed with `pi install`.
- TypeScript, one extension entry point.
- **No hard dependency on pi-power-pack.** When pi-power-pack is absent: plan shows "no plan", no sub-agent/terminal lines, and only built-in prompts get dialog styling.
- Only TUI mode renders UI. In `rpc`/`json`/`print` modes the extension does nothing except automatic session naming.

## 4. Configuration

File: `~/.pi/agent/pi-sidebar-cockpit.json` (resolved via `getAgentDir()`). Missing file or missing keys use defaults. Invalid values are ignored with a one-time `notify` warning (each distinct warning once per Pi process, also across `/reload` and session switches).

| Key | Default | Meaning |
|---|---|---|
| `layout` | `sidebar` | `sidebar` or `bar` |
| `transcriptMaxWidth` | `120` | Max columns for transcript and editor |
| `sidebarWidth` | `32` | Sidebar columns |
| `sidebarPosition` | `right` | `right`: sidebar pinned to the right terminal edge; `left`: sidebar at the left edge |
| `sidebarMinTerminalWidth` | `100` | Below this terminal width the sidebar layout switches to the bar |
| `sidebarVisible` | `true` | Visible on start |
| `toggleSidebarKey` | `alt+s` | Sidebar layout: show/hide sidebar. Bar layout: collapse/expand bar |
| `sessionsKey` | `alt+o` | Open sessions modal |
| `dimSidebarOnDialog` | `true` | Dim sidebar together with the main area under a dialog |
| `namingModel` | unset | `provider/model-id` for session naming; unset = truncate, no LLM |

State file: `~/.pi/agent/pi-sidebar-cockpit.state.json` — `{ "archived": { "<sessionId>": "<ISO date>" } }`. Writes are atomic (per-process temp file `<file>.<pid>.tmp` + rename) and re-read the file first, so archive changes from several Pi processes are merged. A corrupt file is treated as empty and backed up as `.bak` (the warning says when the backup could not be written).

## 5. Layout

### 5.1 Target: real column (Approach B)

```
| sidebar (32) | transcript + editor (≤120) | empty |
```

- Fullscreen only. The plugin wraps Pi's layout root (read from the TUI's set layout root `layoutRoot`, the single non-public touch point; no root set → fallback) in an `HStack` and renders Pi's main content at width `min(terminal - sidebarWidth, transcriptMaxWidth)` and draws the sidebar at the `sidebarPosition` edge.
- `right` (default): `| transcript (≤ cap) | empty | sidebar |` — the sidebar is pinned to the terminal's right edge; extra space sits between transcript and sidebar.
- `left`: `| sidebar | transcript (≤ cap) | empty |` — extra space stays empty on the right.
- A one-column `│` border (theme `border` colour) runs the full height on the sidebar edge facing the transcript.
- Sidebar hidden via toggle: transcript still capped at `transcriptMaxWidth`.
- `layout: bar` in fullscreen uses the same wrap with the sidebar never visible, so the cap applies regardless of layout (no self-check; a failed wrap just means no cap). Regular mode: no cap.
- Terminal narrower than `sidebarMinTerminalWidth`: the bar layout is used automatically until the terminal is wide enough again (layout entry `visible(viewport)`, no resize listener).

### 5.2 Fallback

`layout: sidebar` behaves as `layout: bar`, with a one-time notice (once per Pi process), when: Pi runs in `regular` mode; Pi's layout root cannot be read or is not a layout node; or the first-frame self-check after wrapping fails (original root restored).

### 5.3 Bar layout

Widget above the editor (`ctx.ui.setWidget(..., { placement: "aboveEditor" })`), public API, no spike needed. Implemented first.

Rounded box in the theme border colour. Collapsed (default) = 4 lines:

```
╭──────────────────────────────────────────────────────────────────────────────────╮
│ Fix login redirect after Auth0 callback  ·  ▸ Thinking 12s     [Sessions alt+o] │
│ Plan 3/7 ▸ Add unit tests for redirect   ·  2 sub-agents · 1 terminal            │
╰──────────────────────────────────────────────────────────────────────────────────╯
```

- Line 1: session name (truncated) · primary status + timer · sessions button (clickable in fullscreen, `sessionsKey` always).
- Line 2: plan `done/total ▸ in-progress step` or `no plan` · background work as counts (omitted when none).
- Expanded (`toggleSidebarKey`): adds up to 2 lines, one per sub-agent/terminal with state and timer (`+N more` if they do not fit). Max 6 lines total.
- Full plan list is not shown in the bar layout.
- Width: same as the transcript. In fullscreen the bar lives inside the capped column; in regular mode it is full width.
- Narrow terminals: name truncated first, then the button shrinks to `[alt+o]`.

## 6. Sidebar sections

Content definitions shared by both layouts; the bar shows them in compact form (§5.3). In the sidebar, top to bottom. Each line is truncated with `truncateToWidth`; no section shows transcript content.

### 6.1 Session

- Current session name (wrapped to at most 3 lines).
- Before the name exists: `New session`.

### 6.2 Plan

- Source: latest `task-list-state` custom session entry on the current branch (`data.state.tasks`), falling back to the latest `task_list` tool result `details.state`. The activity dock is not used for the plan (it only holds partial tasks).
- One line per task: `✓` completed, `▸` in progress, `○` pending, `✗` blocked/cancelled. Completed tasks in the theme's success colour (implementation choice, replaces dimming).
- No list, or pi-power-pack absent: `no plan`.
- Long plans: show the in-progress task with neighbours and `+N more`.

### 6.3 Status

One primary line plus zero or more background lines, each with an elapsed timer (`12s`, `3m 05s`, `1h 02m`). Every primary state, including `Done`, shows its elapsed time; the view refreshes every second.

Primary state, highest priority first:

1. `Waiting for you` — a blocking dialog (modal, `ask_user`) is open.
2. `Running <tool>` — tool name only, no arguments.
3. `Thinking` — model is generating/reasoning.
4. `Running <sub-agent>` — the agent's own turn ended but sub-agents are still running (`Running <first title> +N` for several). From the activity dock; absent without pi-power-pack.
5. `Waiting for you` — turn ended with an open question. Pi has no signal for this, so it is a guess: the last non-empty line of the run's final assistant message ends with `?`.
6. `Done` — turn ended, nothing awaits the user.

Background lines (from the activity dock, if present):

5. One line per sub-agent: `◆ <title> · <activity> <elapsed>`, where activity is a tool name or `thinking` (no waiting state is exposed).
6. One line per running background terminal: `$ <title> <elapsed>`.

Sources: Pi agent/turn/tool lifecycle events for 2–4; dialog tracking (§9) for 1; activity dock (`Symbol.for("shariq-pi-extensions/activity-dock/v1")`, keyed by `ctx.ui`, items labelled `Subagent`/`Terminal`) for 5–6. Elapsed times for 5–6 are the plugin's own first-seen timers per dock item id; dock `detail` times are stale.

### 6.4 Sessions button

- Bottom of the sidebar: `[ Sessions alt+o ]`.
- Click (fullscreen mode, via `MouseRegion`) or `sessionsKey` opens the sessions modal.

## 7. Session naming

Runs once, after the first user message of a session, in the background; never delays the agent's reply.

1. If the session already has a name (e.g. `/name`), do nothing.
2. If the first message is ≤120 characters and does not start with `/` (slash command or skill invocation) → use it as the name.
3. Otherwise, if `namingModel` is set → ask it for one line, ≤120 characters, describing the user's request. Strip quotes/newlines, hard-truncate to 120.
4. Otherwise, or if the model call fails/times out (15 s) → first 120 characters of the message (single line).
5. Save with `pi.setSessionName()`. If the user set a name while the call was running, keep the user's name.

## 8. Sessions modal

Centred overlay opened by the sidebar button or `sessionsKey`.

- Source: `SessionManager.list(ctx.cwd)` (current project only). No LLM calls.
- Row: `name` (or first message truncated if unnamed) · relative last activity (`5m`, `2h`, `3d`) · message count. Current session marked `●` and labelled `current`.
- Sort: most recently active first.
- Default view hides archived sessions.

| Key | Action |
|---|---|
| `↑/↓` | Move |
| `enter` | Switch to session (same as `/resume`) |
| `a` | Archive / unarchive |
| `d` | Delete — asks for confirmation; moves the file to trash via the `trash` CLI when installed, else deletes it (same as Pi's `/resume` picker) |
| `h` | Toggle show archived |
| `esc` | Close |

Rules:

- The current session cannot be deleted from the modal (shows a notice).
- Archiving the current session is allowed; it stays visible while current.
- Delete is irreversible; confirmation text names the session.
- Deleting also removes its archive flag.

## 9. Dialog styling

Detection: `ui_prompt_start`/`ui_prompt_end` (public). A depth counter, not a boolean. `kind: "custom"` counts only while an `ask_user` tool call is running (`tool_execution_start`/`_end`); our own sessions modal never counts. State is cleared on `session_start`/`session_shutdown` because `ui_prompt_end` is not emitted when Pi resets the UI.

Two kinds of dialogs:

- **Overlay prompts** (`ask_user`, centred): everything behind is dimmed (transcript, editor, sidebar when `dimSidebarOnDialog`); the popup gets a solid background. Position unchanged.
- **Inline prompts** (built-in `select`, `confirm`, `input`, `editor`, rendered in the editor slot): rows above the input dock are dimmed; the prompt keeps normal colours; no popup background. The dock height is read from Pi's last layout frame; verified in real Pi (PTY) for both layouts.

Rendering:

- Dimming emulates 50% opacity: truecolor/256-colour foregrounds mixed 50% toward the background (`mixColors`); basic 16-colour cells and terminals without truecolor get the faint attribute.
- Background colour: `tui.queryTerminalColors()` when reported, else `theme.appearance` guess (dark `#1e1e1e`, light `#ffffff`). Popup background: one step lighter on dark, darker on light.
- Implemented by instance patches (never prototype) of the protected TUI methods `compositeOverlays` (dimming) and `compositeLineAt` (popup background). Feature-detected; if missing, dialogs stay unstyled.
- Dimming ends when the dialog closes, is cancelled, or the session switches.
- Dialog styling is fullscreen-only; in regular mode dialogs are left unstyled.
- Known limit: after a runtime TUI mode switch via the `/settings` dialog, dialog styling is off until the next session start (the layout wrap is re-applied, the dialog patches are not).

## 10. Implementation order

1. Shared state layer (config, archive state, status tracker, plan/dock reader, naming) + bar layout + sessions modal. Uses public APIs only; delivers all information features.
2. Spikes below.
3. Dialog styling, sidebar layout and transcript cap, per spike outcomes.

## 11. Spikes (done)

Findings: `docs/spikes/2026-12-04-spike-findings.md`. Results: 1 GO via one internal read, fullscreen only; 2 GO via instance patch; 3 GO via instance patch, no pi-power-pack fork; 4 GO reduced (no timestamps, plan from session entries); 5 GO public API. Original questions kept below for reference.

Each spike produces a short written finding and a go/fallback decision. Spike code is throwaway.

1. **Width control.** Can an extension render Pi's main content at a reduced width and draw columns beside it using public APIs only? If only via internals, how many touch points and how likely to break on update? → decides sidebar vs bar-only fallback (§5.2).
2. **Dimming.** Can an extension post-process already-rendered lines behind an overlay (recolour) using public APIs? → if not, fallback: popup background + border only, no dimming.
3. **Styling `ask_user`.** Can the plugin detect pi-power-pack's `ask_user` dialog and restyle it without forking (e.g. via blocked-dialog status, overlay hooks, or tool lifecycle events)? → if not, fallback: built-in prompts only, plus an upstream proposal to pi-power-pack.
4. **Activity dock.** Confirm the dock exposes task list, sub-agent states, and terminals with enough fields (names, states, start times). → if not, fallback: read session entries / `setStatus` text.
5. **Dialog detection.** Confirm a reliable signal for "blocking dialog open/closed" (needed for status line 1 and dimming).

## 12. Error handling

- Missing pi-power-pack or unexpected dock shape: sections degrade (`no plan`, no background lines); never throw into Pi's render loop.
- All render code wrapped so one failing section renders `—` instead of breaking the TUI.
- All Pi-internal touch points (layout root read, `compositeOverlays`, `compositeLineAt`) are feature-detected, live in one module, and are restored on `session_shutdown` only if still ours. A failed first-frame self-check restores the original root and falls back to the bar.
- Naming failures fall back to truncation silently.
- State/config file errors: defaults + single warning.

## 13. Testing

- Unit tests (pure functions): naming rule, truncation, elapsed formatting, plan line formatting, status priority, archive state load/save, sessions sort/filter.
- Component render tests: sidebar and modal at widths 20/32/40, bar collapsed/expanded at widths 60/100/120, wide characters, theme switch, `visibleWidth` of every line ≤ width.
- Fake-terminal tests: real `TuiAltScreen` with a fake `Terminal`, asserting on `getScreenLines()` for layout, mouse and dimming.
- PTY smoke test running `pi -e .` in fullscreen, as the compatibility check after each Pi update.
- Manual checklist: fullscreen and regular modes, resize across `sidebarMinTerminalWidth` (sidebar ↔ bar switch), toggle key in both layouts, mouse click on button, dialog dimming with and without pi-power-pack, switch/archive/delete flows.
