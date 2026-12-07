# Changelog

## [0.1.0] - 2026-12-04

### Added

- Sidebar (fullscreen mode), pinned to the right edge by default or on the left (`sidebarPosition`), and bordered bar above the editor showing session name, plan, live status and a sessions button; narrow terminals fall back to the bar.
- Automatic session naming after the first user message (optional `namingModel`; a name set with `/name` is kept).
- Plan from the pi-power-pack `task_list`; live status with timers, sub-agents and background terminals.
- Sessions modal (`alt+o`, `/masterplan-sessions`): switch, archive/unarchive, delete with confirmation.
- Dialog styling: dimmed background for `ask_user` and built-in prompts (fullscreen only).
- Transcript max width cap (fullscreen only).
- `alt+s` toggles the sidebar (or collapses/expands the bar).
- `npm run smoke`: PTY compatibility check against real Pi.
