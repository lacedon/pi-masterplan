import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArchiveStore } from "../src/archive-store.ts";

const tmp = () => join(mkdtempSync(join(tmpdir(), "arch-")), "state.json");

test("roundtrip persists across instances; remove drops id", () => {
  const f = tmp();
  const a = new ArchiveStore(f);
  assert.equal(a.warning, undefined);
  a.setArchived("s1", true);
  a.setArchived("s2", true);
  assert.equal(new ArchiveStore(f).isArchived("s1"), true);
  a.setArchived("s2", false);
  a.remove("s1");
  const b = new ArchiveStore(f);
  assert.equal(b.isArchived("s1"), false);
  assert.equal(b.isArchived("s2"), false);
});

test("corrupt state: empty store, .bak, warning", () => {
  for (const bad of ["{x", '{"archived":[1]}', "[]"]) {
    const f = tmp();
    writeFileSync(f, bad);
    const s = new ArchiveStore(f);
    assert.equal(s.isArchived("a"), false);
    assert.equal(readFileSync(f + ".bak", "utf8"), bad);
    assert.ok(s.warning);
  }
});

test("write error sets warning, does not throw", () => {
  const s = new ArchiveStore(join(tmp(), "no", "dir", "x.json"));
  s.setArchived("a", true);
  assert.ok(s.warning);
});
