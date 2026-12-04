# pi-sidebar-cockpit

A Pi coding agent package that shows, at a glance and without reading the transcript, what the current session is about, the plan and its progress, what Pi is doing right now, and the other sessions of the project. It also makes blocking dialogs visually distinct from the main context.

> **Status: in design / not yet implemented.** This README describes the planned behaviour from the design spec. The sidebar layout, dialog dimming and `ask_user` restyling depend on feasibility spikes and may fall back to simpler behaviour (see the spec, section 11).

## Features

- **Two layouts** showing the same information:
  - left sidebar (session name, plan, live status, sessions button);
  - bordered bar above the editor (public API only, implemented first; collapsed by default, expandable).
- **Session name** with automatic naming after the first user message (never delays the reply; a name you set with `/name` is kept).
- **Plan** read from the pi-power-pack `task_list`, with done/pending/in-progress/blocked markers.
- **Live status** with timers: waiting for your answer, running a tool, thinking, waiting for you, plus sub-agents and background terminals.
- **Sessions modal** for the current project: switch, archive/unarchive, delete (with confirmation).
- **Dialog dimming and popup background** for `ask_user` and Pi built-in prompts (`confirm`, `select`, `input`, `editor`).
- Transcript max width cap.

Only TUI mode renders UI. In `rpc`/`json`/`print` modes only automatic session naming runs.

## Installation

```sh
pi install https://github.com/lacedon/pi-sidebar-cockpit
```

(The git URL is a placeholder.)

## pi-power-pack integration (optional)

pi-power-pack is not required. Without it the plan shows `no plan`, no sub-agent/terminal lines are shown, and only built-in prompts get dialog styling.

## Configuration

File: `~/.pi/agent/pi-sidebar-cockpit.json`. A missing file or missing keys use defaults; invalid values are ignored with one warning.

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

Archive state is stored in `~/.pi/agent/pi-sidebar-cockpit.state.json`.

## Keybindings

| Key | Action |
|---|---|
| `ctrl+b` (`toggleSidebarKey`) | Show/hide sidebar, or collapse/expand bar |
| `ctrl+o` (`sessionsKey`) | Open sessions modal |

Inside the sessions modal:

| Key | Action |
|---|---|
| `up` / `down` | Move |
| `enter` | Switch to session |
| `a` | Archive / unarchive |
| `d` | Delete (asks for confirmation; not the current session) |
| `h` | Toggle show archived |
| `esc` | Close |

## Design

See [docs/specs/2026-12-04-pi-sidebar-cockpit-design.md](docs/specs/2026-12-04-pi-sidebar-cockpit-design.md).
