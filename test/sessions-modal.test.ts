import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesKey, visibleWidth } from "@earendil-works/pi-tui";
import { SessionsModal, type ModalResult } from "../src/ui/sessions-modal.ts";
import type { SessionRow } from "../src/sessions.ts";

const theme = { fg: (_c: string, s: string) => s, bold: (s: string) => s } as never;
const ids: Record<string, string> = { "tui.select.up": "up", "tui.select.down": "down", "tui.select.confirm": "enter", "tui.select.cancel": "escape" };
const keybindings = { matches: (d: string, id: string) => !!ids[id] && matchesKey(d, ids[id] as never) } as never;
const row = (id: string, over: Partial<SessionRow> = {}): SessionRow =>
  ({ id, path: `/p/${id}`, title: `t-${id}`, ago: "5m", messageCount: 12, current: false, archived: false, depth: 0, ...over });

function setup(rows: SessionRow[], archivedRows: SessionRow[] = []) {
  const log = { done: [] as ModalResult[], notify: [] as string[], deleted: [] as string[], archived: [] as [string, boolean][], removed: [] as string[], loads: [] as boolean[] };
  const m = new SessionsModal({
    load: async (a) => { log.loads.push(a); return a ? archivedRows : rows; },
    archive: { setArchived: (id: string, v: boolean) => log.archived.push([id, v]), remove: (id: string) => log.removed.push(id) } as never,
    deleteFile: async (p) => { log.deleted.push(p); },
    notify: (s) => log.notify.push(s),
    done: (r) => log.done.push(r),
    requestRender: () => {},
    theme, keybindings,
  });
  return { m, log, text: (w = 80) => m.render(w).join("\n") };
}
const rows3 = () => [row("a", { current: true }), row("b"), row("c")];
const flush = () => new Promise((r) => setImmediate(r));

test("renders rows, current marker and header hints within width", async () => {
  const { m, text } = setup(rows3());
  await m.ready;
  const t = text(70);
  assert.match(t, /● t-a · current/);
  assert.match(t, /t-b · 5m · 12 msgs/);
  assert.match(t, /enter switch · a archive · d delete · h archived · esc close/);
  for (const l of m.render(70)) assert.ok(visibleWidth(l) <= 70);
});

test("empty list shows No sessions", async () => {
  const { m, text } = setup([]);
  await m.ready;
  assert.match(text(), /No sessions/);
});

test("down enter switches to second row; esc closes", async () => {
  const { m, log } = setup(rows3());
  await m.ready;
  m.handleInput("\x1b[B"); m.handleInput("\r");
  assert.deepEqual(log.done, [{ action: "switch", path: "/p/b" }]);
  m.handleInput("\x1b");
  assert.deepEqual(log.done[1], undefined);
});

test("a archives and removes row; current row stays", async () => {
  const { m, log, text } = setup(rows3());
  await m.ready;
  m.handleInput("\x1b[B"); m.handleInput("a");
  assert.deepEqual(log.archived, [["b", true]]);
  assert.doesNotMatch(text(), /t-b/);
  m.handleInput("\x1b[A"); m.handleInput("a");
  assert.match(text(), /t-a/);
});

test("h toggles archived view; a unarchives; marker shown", async () => {
  const { m, log, text } = setup(rows3(), [row("z", { archived: true })]);
  await m.ready;
  m.handleInput("h"); await m.ready;
  assert.deepEqual(log.loads, [false, true]);
  assert.match(text(), /t-z.*archived/);
  m.handleInput("a");
  assert.deepEqual(log.archived, [["z", false]]);
  assert.match(text(), /No sessions/);
});

test("d on current notifies only", async () => {
  const { m, log } = setup(rows3());
  await m.ready;
  m.handleInput("d");
  assert.deepEqual(log.notify, ["The current session cannot be deleted"]);
  m.handleInput("y"); await flush();
  assert.deepEqual(log.deleted, []);
});

test("d then y deletes file, archive entry, row", async () => {
  const { m, log, text } = setup(rows3());
  await m.ready;
  m.handleInput("\x1b[B"); m.handleInput("d");
  assert.match(text(), /Delete "t-b"\? This cannot be undone\. y\/n/);
  m.handleInput("y"); await flush();
  assert.deepEqual(log.deleted, ["/p/b"]);
  assert.deepEqual(log.removed, ["b"]);
  assert.doesNotMatch(text(), /t-b/);
});

test("d then other key cancels; delete error notifies and keeps row", async () => {
  const { m, log, text } = setup(rows3());
  await m.ready;
  m.handleInput("\x1b[B"); m.handleInput("d"); m.handleInput("n");
  assert.deepEqual(log.deleted, []);
  assert.doesNotMatch(text(), /Delete "/);
  assert.deepEqual(log.done, []);
  const e = setup(rows3());
  await e.m.ready;
  (e.m as any).deps.deleteFile = async () => { throw new Error("boom"); };
  e.m.handleInput("\x1b[B"); e.m.handleInput("d"); e.m.handleInput("y"); await flush();
  assert.match(e.log.notify[0], /boom/);
  assert.match(e.text(), /t-b/);
});

test("down on an empty list does not stick: after reload enter switches to the first row", async () => {
  const { m, log } = setup([], rows3());
  await m.ready;
  m.handleInput("\x1b[B");
  m.handleInput("h"); await m.ready;
  m.handleInput("\r");
  assert.deepEqual(log.done, [{ action: "switch", path: "/p/a" }]);
});

test("child sessions are indented under their parent with ↳", async () => {
  const { m, text } = setup([row("p"), row("k", { depth: 1, title: "subagent: step-1" }), row("g", { depth: 2, title: "nested" })]);
  await m.ready;
  const t = text(70);
  assert.match(t, /▸ t-p · 5m/);
  assert.match(t, /   ↳ subagent: step-1 · 5m/);
  assert.match(t, /     ↳ nested · 5m/);
});
