// Brake on impulsive buying: small tranches, spaced out, capped per 30 days.
// BUY_LIMIT_VI / BUY_LIMIT_EN in collector/fetch_metrics.py state the same numbers.
export const BUY_LIMITS = { perBuy: 0.10, gapDays: 7, windowDays: 30, windowCap: 0.30 };

const DAY = 86400000;

/**
 * How much may be bought now. `buys` = [{ at: ms, usd }], BTC and ETH together because they share one capital.
 * reason: null (allowed) | "signal" (no buy signal) | "gap" (bought too recently) | "cap" (30-day cap reached)
 */
export function buyAllowance(capital, buys, now, hasSignal) {
  const recent = buys.filter((b) => now - b.at < BUY_LIMITS.windowDays * DAY).sort((a, b) => a.at - b.at);
  const spent = recent.reduce((sum, b) => sum + b.usd, 0);
  const capUsd = Math.round(capital * BUY_LIMITS.windowCap);
  const blocked = (reason, nextAt = null) => ({ usd: 0, spent, capUsd, reason, nextAt });

  if (!hasSignal) return blocked("signal");

  const last = recent.length ? recent[recent.length - 1].at : -Infinity;
  const gapEnd = last + BUY_LIMITS.gapDays * DAY;

  if (spent >= capUsd) {
    // Room opens again when enough old buys leave the window
    let left = spent;
    for (const b of recent) {
      left -= b.usd;
      if (left < capUsd) return blocked("cap", Math.max(gapEnd, b.at + BUY_LIMITS.windowDays * DAY));
    }
  }

  if (now < gapEnd) return blocked("gap", gapEnd);

  return { usd: Math.round(Math.min(capital * BUY_LIMITS.perBuy, capUsd - spent)), spent, capUsd, reason: null, nextAt: null };
}
