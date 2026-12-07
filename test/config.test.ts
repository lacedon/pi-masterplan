import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, loadConfig } from "../src/config.ts";

function file(content: string): string {
  const p = join(mkdtempSync(join(tmpdir(), "masterplan-")), "c.json");
  writeFileSync(p, content);
  return p;
}

test("defaults when file missing", () => {
  assert.deepEqual(loadConfig("/nonexistent"), { config: DEFAULT_CONFIG, warnings: [] });
});

test("partial file merges", () => {
  const { config, warnings } = loadConfig(file('{"transcriptMaxWidth": 100}'));
  assert.deepEqual(config, { ...DEFAULT_CONFIG, transcriptMaxWidth: 100 });
  assert.deepEqual(warnings, []);
});

test("invalid values ignored with warning", () => {
  const { config, warnings } = loadConfig(file('{"sidebarWidth": -3, "layout": "left"}'));
  assert.deepEqual(config, DEFAULT_CONFIG);
  assert.equal(warnings.length, 2);
});

test("bad JSON", () => {
  const { config, warnings } = loadConfig(file("{nope"));
  assert.deepEqual(config, DEFAULT_CONFIG);
  assert.equal(warnings.length, 1);
});

test("namingModel must be provider/model-id", () => {
  assert.equal(loadConfig(file('{"namingModel": "a/b"}')).config.namingModel, "a/b");
  const r = loadConfig(file('{"namingModel": "nomodel"}'));
  assert.equal(r.config.namingModel, undefined);
  assert.equal(r.warnings.length, 1);
});

test("sidebarPosition: right by default, left accepted, other values warned", () => {
  assert.equal(DEFAULT_CONFIG.sidebarPosition, "right");
  assert.equal(loadConfig(file('{"sidebarPosition": "left"}')).config.sidebarPosition, "left");
  const bad = loadConfig(file('{"sidebarPosition": "top"}'));
  assert.equal(bad.config.sidebarPosition, "right");
  assert.equal(bad.warnings.length, 1);
});
