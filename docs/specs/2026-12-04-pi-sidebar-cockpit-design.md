# pi-sidebar-cockpit — Design

Status: draft for review
Date: 2026-12-04
Target: Pi coding agent 1.8.x, interactive TUI mode (`fullscreen` default; `regular` supported where noted)

## 1. Goal

Change how Pi looks so the user can see, at a glance and without reading the transcript:

- what the current session is about,
- the plan and its progress,
- what Pi is doing right now (or whether it waits for the user),
- the other sessions of this project, and switch between them.

And make blocking dialogs visually distinct from the main context.

## 2. Scope

### In scope

1. Two layouts showing the same information: a left sidebar (session name, plan, live status, sessions button) and a bordered bar above the editor (§5.3).
2. Automatic session naming after the first user message.
3. Sessions modal: list, switch, archive/unarchive, delete.
4. Dialog styling: dimmed background + distinct popup background for `ask_user` and Pi built-in prompts.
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

File: `~/.pi/agent/pi-sidebar-cockpit.json` (resolved via `getAgentDir()`). Missing file or missing keys use defaults. Invalid values are ignored with one `notify` warning.

| Key | Default | Meaning |
|---|---|---|
| `layout` | `sidebar` | `sidebar` or `bar` |
| `transcriptMaxWidth` | `120` | Max columns for transcript and editor |
| `sidebarWidth` | `32` | Sidebar columns |
| `sidebarMinTerminalWidth` | `100` | Below this terminal width the sidebar layout switches to the bar |
| `sidebarVisible` | `true` | Visible on start |
| `toggleSidebarKey` | `ctrl+b` | Sidebar layout: show/hide sidebar. Bar layout: collapse/expand bar |
| `sessionsKey` | `ctrl+o` | Open sessions modal |
| `dimSidebarOnDialog` | `true` | Dim sidebar together with the main area under a dialog |
| `namingModel` | unset | `provider/model-id` for session naming; unset = truncate, no LLM |

State file: `~/.pi/agent/pi-sidebar-cockpit.state.json` — `{ "archived": { "<sessionId>": "<ISO date>" } }`. Writes are atomic (temp file + rename). A corrupt file is treated as empty and backed up as `.bak`.

## 5. Layout

### 5.1 Target: real column (Approach B)

```
| sidebar (32) | transcript + editor (≤120) | empty |
```

- The plugin renders Pi's main content at width `min(terminal - sidebarWidth, transcriptMaxWidth)` and draws the sidebar in the left columns.
- Wider terminals: extra space stays empty on the right.
- Sidebar hidden via toggle: transcript still capped at `transcriptMaxWidth`.
- Terminal narrower than `sidebarMinTerminalWidth`: the bar layout is used automatically until the terminal is wide enough again.

### 5.2 Fallback

If the spike (§11) shows B is impossible or relies on non-public internals that are too fragile, `layout: sidebar` behaves as `layout: bar` and a one-time notice explains why. (Replaces the earlier left-overlay fallback.)

### 5.3 Bar layout

Widget above the editor (`ctx.ui.setWidget(..., { placement: "aboveEditor" })`), public API, no spike needed. Implemented first.

Rounded box in the theme border colour. Collapsed (default) = 4 lines:

```
╭──────────────────────────────────────────────────────────────────────────────────╮
│ Fix login redirect after Auth0 callback  ·  ▸ Thinking 12s     [Sessions ctrl+o] │
│ Plan 3/7 ▸ Add unit tests for redirect   ·  2 sub-agents · 1 terminal            │
╰──────────────────────────────────────────────────────────────────────────────────╯
```

- Line 1: session name (truncated) · primary status + timer · sessions button (clickable in fullscreen, `sessionsKey` always).
- Line 2: plan `done/total ▸ in-progress step` or `no plan` · background work as counts (omitted when none).
- Expanded (`toggleSidebarKey`): adds up to 2 lines, one per sub-agent/terminal with state and timer (`+N more` if they do not fit). Max 6 lines total.
- Full plan list is not shown in the bar layout.
- Width: same as the transcript (capped at `transcriptMaxWidth` when the width-control spike succeeds, otherwise full width).
- Narrow terminals: name truncated first, then the button shrinks to `[ctrl+o]`.

## 6. Sidebar sections

Content definitions shared by both layouts; the bar shows them in compact form (§5.3). In the sidebar, top to bottom. Each line is truncated with `truncateToWidth`; no section shows transcript content.

### 6.1 Session

- Current session name (wrapped to at most 3 lines).
- Before the name exists: `New session`.

### 6.2 Plan

- Source: pi-power-pack `task_list` state, read from the shared activity dock registry (`Symbol.for("shariq-pi-extensions/activity-dock/v1")`) or, if the dock does not expose tasks, from the latest `task_list` session entry.
- One line per task: `✓` completed, `▸` in progress, `○` pending, `✗` blocked/cancelled. Completed tasks dimmed.
- No list, or pi-power-pack absent: `no plan`.
- Long plans: show the in-progress task with neighbours and `+N more`.

### 6.3 Status

One primary line plus zero or more background lines, each with an elapsed timer (`12s`, `3m 05s`, `1h 02m`). Timer refreshes once per second only while something is running.

Primary state, highest priority first:

1. `Waiting for your answer` — a blocking dialog is open.
2. `Running <tool>` — tool name only, no arguments.
3. `Thinking` — model is generating/reasoning.
4. `Waiting for you` — agent turn ended, idle.

Background lines (from the activity dock, if present):

5. One line per sub-agent: `<name> · working|thinking|waiting · <elapsed>`.
6. One line per running background terminal: `<title> · <elapsed>`.

Sources: Pi agent/turn/tool lifecycle events for 2–4; dialog open/close tracking for 1; activity dock for 5–6.

### 6.4 Sessions button

- Bottom of the sidebar: `[ Sessions ctrl+o ]`.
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
| `d` | Delete — asks for confirmation; deletes the session file |
| `h` | Toggle show archived |
| `esc` | Close |

Rules:

- The current session cannot be deleted from the modal (shows a notice).
- Archiving the current session is allowed; it stays visible while current.
- Delete is irreversible; confirmation text names the session.
- Deleting also removes its archive flag.

## 9. Dialog styling

Applies to pi-power-pack `ask_user` and Pi built-in `confirm`, `select`, `input`, `editor` prompts.

- While a blocking dialog is open, everything behind it (transcript, editor, sidebar when `dimSidebarOnDialog`) is redrawn dimmed to emulate 50% opacity: foreground colours mixed 50% toward the theme background (`mixColors`), or faint attribute on terminals without truecolor.
- Popup gets a solid background derived from the theme: a step lighter than the main background on dark themes, darker on light themes (`theme.appearance`).
- Position unchanged (centred).
- Dimming ends when the dialog closes, is cancelled, or the session switches.

## 10. Implementation order

1. Shared state layer (config, archive state, status tracker, plan/dock reader, naming) + bar layout + sessions modal. Uses public APIs only; delivers all information features.
2. Spikes below.
3. Dialog styling, sidebar layout and transcript cap, per spike outcomes.

## 11. Spikes

Each spike produces a short written finding and a go/fallback decision. Spike code is throwaway.

1. **Width control.** Can an extension render Pi's main content at a reduced width and draw columns beside it using public APIs only? If only via internals, how many touch points and how likely to break on update? → decides sidebar vs bar-only fallback (§5.2).
2. **Dimming.** Can an extension post-process already-rendered lines behind an overlay (recolour) using public APIs? → if not, fallback: popup background + border only, no dimming.
3. **Styling `ask_user`.** Can the plugin detect pi-power-pack's `ask_user` dialog and restyle it without forking (e.g. via blocked-dialog status, overlay hooks, or tool lifecycle events)? → if not, fallback: built-in prompts only, plus an upstream proposal to pi-power-pack.
4. **Activity dock.** Confirm the dock exposes task list, sub-agent states, and terminals with enough fields (names, states, start times). → if not, fallback: read session entries / `setStatus` text.
5. **Dialog detection.** Confirm a reliable signal for "blocking dialog open/closed" (needed for status line 1 and dimming).

## 12. Error handling

- Missing pi-power-pack or unexpected dock shape: sections degrade (`no plan`, no background lines); never throw into Pi's render loop.
- All render code wrapped so one failing section renders `—` instead of breaking the TUI.
- Naming failures fall back to truncation silently.
- State/config file errors: defaults + single warning.

## 13. Testing

- Unit tests (pure functions): naming rule, truncation, elapsed formatting, plan line formatting, status priority, archive state load/save, sessions sort/filter.
- Component render tests: sidebar and modal at widths 20/32/40, bar collapsed/expanded at widths 60/100/120, wide characters, theme switch, `visibleWidth` of every line ≤ width.
- Manual checklist: fullscreen and regular modes, resize across `sidebarMinTerminalWidth` (sidebar ↔ bar switch), toggle key in both layouts, mouse click on button, dialog dimming with and without pi-power-pack, switch/archive/delete flows.
