# pi-sidebar-cockpit

A Pi coding agent package that shows, at a glance and without reading the transcript, what the current session is about, the plan and its progress, what Pi is doing right now, and the other sessions of the project. It also makes blocking dialogs visually distinct from the main context.

> **Status: implemented (0.1.0).** Needs Pi 1.8.x. The sidebar, transcript cap and dialog styling work only in Pi's default `fullscreen` mode; in `regular` mode you get the bar and a one-time notice. Dialog styling and the sidebar rely on Pi 1.8.x internals.

## Screenshots

**Plan in progress, two sub-agents running in parallel.** The sidebar on the right shows the session name, the plan from `task_list` (`▸` in progress, `○` pending) and the live status `Running step-2 +1` with one line per sub-agent.

![Two sub-agents running in parallel](screenshots/01.png)

**Plan advancing.** Finished steps are ticked (`✓`) while the next sub-agent runs.

![Steps 1 and 2 done, step 3 running](screenshots/02.png)

![Steps 1 to 3 done, step 4 running](screenshots/03.png)

**Sessions list** (`alt+o`, the `[ Sessions alt+o ]` button, or `/cockpit-sessions`): this project's sessions, newest first, with the current one marked `●`.

![Sessions modal](screenshots/04.png)

**All done.** Every step is ticked and the status is `Done` with its timer.

![Plan finished, status Done](screenshots/05.png)

## Features

- **Two layouts** showing the same information:
  - sidebar on the right (default) or left (session name, plan, live status, sessions button);
  - bordered bar above the editor (public API only, implemented first; collapsed by default, expandable).
- **Session name** with automatic naming after the first user message (never delays the reply; a name you set with `/name` is kept).
- **Plan** read from the pi-power-pack `task_list`, with done/pending/in-progress/blocked markers.
- **Live status** with timers: waiting for you (open dialog or a question at the end of the turn), running a tool, thinking, running sub-agents, done, plus sub-agents and background terminals.
- **Sessions modal** for the current project: switch, archive/unarchive, delete (with confirmation).
- **Dialog styling**: `ask_user` popups get a dimmed background and their own popup background; for Pi built-in prompts (`confirm`, `select`, `input`, `editor`) the area above the prompt is dimmed.
- Transcript max width cap (fullscreen mode only).

Only TUI mode renders UI. In `rpc`/`json`/`print` modes only automatic session naming runs.

## Installation

```sh
pi install git:github.com/lacedon/pi-sidebar-cockpit
```

## Fullscreen vs regular mode

| | `fullscreen` (default) | `regular` |
|---|---|---|
| Sidebar layout | yes | no, bar is used |
| Bar layout | yes | yes |
| Transcript width cap | yes | no |
| Dialog styling (dim, popup background) | yes | no, dialogs stay unstyled |

Narrow terminals (below `sidebarMinTerminalWidth`) also fall back to the bar.

## pi-power-pack integration (optional)

pi-power-pack is not required. Without it the plan shows `no plan`, no sub-agent/terminal lines are shown, and only built-in prompts get dialog styling.

## Configuration

File: `~/.pi/agent/pi-sidebar-cockpit.json`. A missing file or missing keys use defaults; invalid values are ignored with one warning.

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

Archive state is stored in `~/.pi/agent/pi-sidebar-cockpit.state.json`.

## Keybindings

| Key | Action |
|---|---|
| `alt+s` (`toggleSidebarKey`) | Show/hide sidebar, or collapse/expand bar |
| `alt+o` (`sessionsKey`) | Open sessions modal |

The sessions modal can also be opened with the `/cockpit-sessions` command.

Inside the sessions modal:

| Key | Action |
|---|---|
| `up` / `down` | Move |
| `enter` | Switch to session |
| `a` | Archive / unarchive |
| `d` | Delete (asks for confirmation; not the current session) |
| `h` | Toggle show archived |
| `esc` | Close |

## Compatibility check

The sidebar and dialog styling hook into Pi 1.8.x internals (not public API). After updating Pi, run:

```sh
npm run smoke
```

It starts real Pi in a PTY with temporary agent/session dirs (no LLM calls), checks the sidebar renders, survives `/reload`, falls back to the bar on a narrow terminal, and exits cleanly. Exit code 1 means the integration needs attention. Requires `python3` and `pi` on `PATH`.

## Design

See [docs/specs/2026-12-04-pi-sidebar-cockpit-design.md](docs/specs/2026-12-04-pi-sidebar-cockpit-design.md).
