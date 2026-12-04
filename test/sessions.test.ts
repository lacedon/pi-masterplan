import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRows, canDelete, deleteSessionFile } from "../src/sessions.ts";

const now = new Date("2026-01-01T12:00:00Z");
const s = (id: string, minsAgo: number, extra: object = {}) =>
  ({ path: `/p/${id}`, id, cwd: "/", created: new Date(+now - 1e7), modified: new Date(+now - minsAgo * 60000), messageCount: 3, firstMessage: "", ...extra }) as any;
const opts = (o: object = {}) => ({ currentId: "a", isArchived: (id: string) => id === "b" || id === "a", showArchived: false, now, ...o });

test("sort, archived hidden, current archived kept", () => {
  const list = [s("c", 30), s("b", 5), s("a", 60), s("d", 10)];
  assert.deepEqual(buildRows(list, opts()).map((r) => r.id), ["d", "c", "a"]);
  assert.deepEqual(buildRows(list, opts({ showArchived: true })).map((r) => r.id), ["b", "d", "c", "a"]);
  const cur = buildRows(list, opts())[2];
  assert.equal(cur.current, true);
  assert.equal(cur.archived, true);
  assert.equal(cur.ago, "1h");
});

test("titles", () => {
  const rows = buildRows([s("n", 1, { name: "Named", firstMessage: "x" }), s("f", 2, { firstMessage: "  hi\n there  " }), s("e", 3, { name: "" })], opts({ currentId: "" }));
  assert.deepEqual(rows.map((r) => r.title), ["Named", "hi there", "New session"]);
});

test("refuses current", () => {
  const [r] = buildRows([s("a", 1)], opts());
  assert.equal(canDelete(r), false);
  assert.equal(canDelete({ ...r, current: false }), true);
});

test("deleteSessionFile unlink fallback (no real trash)", async () => {
  const f = join(mkdtempSync(join(tmpdir(), "del-")), "s.jsonl");
  writeFileSync(f, "x");
  await deleteSessionFile(f, "definitely-not-a-command-xyz");
  assert.equal(existsSync(f), false);
  await assert.rejects(deleteSessionFile(f, "definitely-not-a-command-xyz"));
});
