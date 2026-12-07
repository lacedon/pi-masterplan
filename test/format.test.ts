import { test } from "node:test";
import assert from "node:assert/strict";
import { formatAgo, formatElapsed } from "../src/format.ts";

test("formatElapsed", () => {
  assert.equal(formatElapsed(12_000), "12s");
  assert.equal(formatElapsed(185_000), "3m 05s");
  assert.equal(formatElapsed(3_720_000), "1h 02m");
  assert.equal(formatElapsed(0), "0s");
});

test("formatAgo", () => {
  const now = new Date(1e12);
  const ago = (ms: number) => formatAgo(new Date(1e12 - ms), now);
  assert.equal(ago(30_000), "now");
  assert.equal(ago(5 * 60_000), "5m");
  assert.equal(ago(2 * 3_600_000), "2h");
  assert.equal(ago(3 * 86_400_000), "3d");
});
