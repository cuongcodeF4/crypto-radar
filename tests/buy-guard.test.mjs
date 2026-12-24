// Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The site has no package.json, so Node would read a plain .js file as CommonJS; load it as a module instead
const source = readFileSync(new URL("../public/buy-guard.js", import.meta.url), "utf8");
const { BUY_LIMITS, buyAllowance } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const DAY = 86400000;
const now = Date.UTC(2026, 11, 25);
const ago = (days, usd) => ({ at: now - days * DAY, usd });

test("first buy is one small tranche", () => {
  assert.equal(buyAllowance(5000, [], now, true).usd, 500);
});

test("nothing is allowed without a buy signal", () => {
  const a = buyAllowance(5000, [], now, false);
  assert.equal(a.usd, 0);
  assert.equal(a.reason, "signal");
});

test("a second buy waits 7 days even when the signal stays on", () => {
  const a = buyAllowance(5000, [ago(6, 500)], now, true);
  assert.equal(a.usd, 0);
  assert.equal(a.reason, "gap");
  assert.equal(a.nextAt, now + DAY);
  assert.equal(buyAllowance(5000, [ago(7, 500)], now, true).usd, 500);
});

test("30-day cap stops further buys until the oldest one expires", () => {
  const a = buyAllowance(5000, [ago(28, 500), ago(16, 500), ago(8, 500)], now, true);
  assert.equal(a.usd, 0);
  assert.equal(a.reason, "cap");
  assert.equal(a.nextAt, now + 2 * DAY);
  assert.equal(a.spent, 1500);
});

test("the last tranche is cut to what is left under the cap", () => {
  assert.equal(buyAllowance(5000, [ago(8, 1200)], now, true).usd, 300);
});

test("a large buy made outside the app also uses up the cap", () => {
  const a = buyAllowance(5000, [ago(8, 4000), ago(20, 100)], now, true);
  assert.equal(a.usd, 0);
  assert.equal(a.nextAt, now + 22 * DAY);
});

test("the reopening date after a cap also respects the 7-day gap", () => {
  const buys = [ago(29, 500), ago(16, 500), ago(1, 500)];
  const a = buyAllowance(5000, buys, now, true);
  assert.equal(a.reason, "cap");
  assert.ok(buyAllowance(5000, buys, a.nextAt, true).usd > 0, "buying must really be possible on the promised date");
});

test("following every signal for 30 days never spends more than 30%", () => {
  const buys = [];
  for (let d = 0; d < 30; d++) {
    const at = now + d * DAY;
    const { usd } = buyAllowance(5000, buys, at, true);
    if (usd > 0) buys.push({ at, usd });
  }
  assert.equal(buys.reduce((s, b) => s + b.usd, 0), 1500);
});

test("the limits written in the advice text match the limits enforced here", () => {
  const src = readFileSync(new URL("../collector/fetch_metrics.py", import.meta.url), "utf8");
  const text = src.match(/BUY_LIMIT_VI = "([^"]+)"/)[1];
  assert.deepEqual(text.match(/\d+/g).map(Number), [BUY_LIMITS.perBuy * 100, BUY_LIMITS.gapDays, BUY_LIMITS.windowCap * 100, BUY_LIMITS.windowDays]);
});
