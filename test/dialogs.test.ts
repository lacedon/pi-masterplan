import { test } from "node:test";
import assert from "node:assert/strict";
import { DialogTracker } from "../src/dialogs.ts";

test("non-custom prompt is open, not overlay", () => {
  const d = new DialogTracker();
  d.promptStart("select");
  assert.ok(d.isOpen() && !d.isOverlay());
});
test("custom needs ask_user", () => {
  const d = new DialogTracker();
  d.promptStart("custom");
  assert.ok(!d.isOpen());
  d.askUserStart();
  assert.ok(d.isOpen() && d.isOverlay());
});
test("nesting and floor", () => {
  const d = new DialogTracker();
  d.promptStart("select"); d.promptStart("select"); d.promptEnd("select");
  assert.ok(d.isOpen());
  d.promptEnd("select"); d.promptEnd("select");
  assert.ok(!d.isOpen());
  d.promptStart("select");
  assert.ok(d.isOpen());
});
test("own modal suppresses custom", () => {
  const d = new DialogTracker();
  d.setOwnModalOpen(true); d.askUserStart(); d.promptStart("custom");
  assert.ok(!d.isOpen());
});
test("dialog tracker resets", () => {
  const d = new DialogTracker();
  d.askUserStart(); d.promptStart("custom"); d.promptStart("select"); d.setOwnModalOpen(true);
  d.reset();
  assert.ok(!d.isOpen());
  d.askUserStart(); d.promptStart("custom");
  assert.ok(d.isOverlay());
  d.promptEnd("custom");
  assert.ok(!d.isOpen());
});

test("non-custom plus custom is open, not overlay", () => {
  const d = new DialogTracker();
  d.askUserStart(); d.promptStart("custom"); d.promptStart("select");
  assert.ok(d.isOpen() && !d.isOverlay());
});
