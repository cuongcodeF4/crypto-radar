#!/usr/bin/env python3
"""Risk light (RED / YELLOW / GREY) with a self-scoring alert log. It warns about risk; it never predicts a price."""

from __future__ import annotations

import argparse
import copy
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

ROOT_DIR = Path(__file__).resolve().parent.parent
ALERT_LOG_PATH = ROOT_DIR / "state" / "alerts.json"

HORIZON_DAYS = 14  # an alert is right when price falls at least DROP_PCT within this time
DROP_PCT = -10.0
RED_HOLD_DAYS = 7  # RED stays on this long after two signals were on together

SIGNAL_LABELS: dict[str, tuple[str, str]] = {
    "selling_shock": ("Bán tháo mạnh trong 24h", "Heavy selling in 24h"),
    "etf_outflow": ("Tiền rút mạnh khỏi ETF", "Large ETF outflow"),
    "stablecoin_outflow": ("Stablecoin bị rút trong 7 ngày", "Stablecoins shrinking over 7 days"),
    "funding_hot": ("Đòn bẩy Long quá nóng", "Overheated Long leverage"),
    "cycle_top": ("Giá ở vùng đỉnh chu kỳ", "Price at cycle-top valuation"),
}

# Phone notifications are cut after about 180 characters
SIGNAL_SHORT = {"selling_shock": "bán tháo", "etf_outflow": "ETF bị rút", "stablecoin_outflow": "stablecoin bị rút", "funding_hot": "đòn bẩy nóng", "cycle_top": "giá vùng đỉnh"}

# Replay 2019-09..2026-12 with this code, checked every 2 hours like the live job, scored on hourly lows:
# 14-day windows that started with RED on, and how many saw a 10% fall. base_pct is the same count for any moment.
# The rule was picked on this data, so history only counts half below.
RED_HISTORY: dict[str, dict[str, float]] = {
    "BTC": {"hits": 14, "alerts": 23, "base_pct": 29.0},
    "ETH": {"hits": 18, "alerts": 28, "base_pct": 41.0},
}
HISTORY_WEIGHT = 0.5
PRIOR_ALERTS = 2.0  # pulls a small sample toward the base rate
TRUST_RATIO = 1.3  # below this multiple of the base rate RED is no better than an ordinary day


def danger_signals(
    symbol: str,
    spot: dict[str, Any],
    futures: dict[str, Any],
    stablecoins: dict[str, Any],
    etf: dict[str, Any],
    onchain: dict[str, Any],
) -> dict[str, bool | None]:
    """True = on, False = off, None = no data."""

    def at_least(val: float | None, limit: float) -> bool | None:
        return None if val is None else val >= limit

    def at_most(val: float | None, limit: float) -> bool | None:
        return None if val is None else val <= limit

    def both(a: bool | None, b: bool | None) -> bool | None:
        if (a is not None and not a) or (b is not None and not b):
            return False
        return None if a is None or b is None else True

    def either(a: bool | None, b: bool | None) -> bool | None:
        return True if a or b else (None if a is None or b is None else False)

    funding = futures.get("funding_rate_8h_pct")  # Binance, the series the rule was tested on
    if funding is None:
        funding = futures.get("agg_funding_8h_pct")
    return {
        "selling_shock": both(at_least(spot.get("spot_vol_ratio"), 1.8), at_most(spot.get("change_24h_pct"), -5.0)),
        "etf_outflow": at_most(etf.get("flow_5d_usd"), -250e6 if symbol == "ETH" else -1e9),
        "stablecoin_outflow": at_most(stablecoins.get("change_7d_usd"), -2e9),
        "funding_hot": at_least(funding, 0.035),
        "cycle_top": either(at_least(spot.get("mayer_multiple"), 2.2), at_least(onchain.get("mvrv"), 3.0)),
    }


def pick_level(signals: dict[str, bool | None], red_recently: bool, careful: bool) -> str:
    """`careful` = another reason not to chase (sharp rise, cautious advice): YELLOW is a discipline reminder, not a forecast."""
    on = sum(v is True for v in signals.values())
    missing = sum(v is None for v in signals.values())
    if on >= 2 or red_recently:
        return "RED"
    if on + missing >= 2:
        return "UNKNOWN"
    return "YELLOW" if on == 1 or careful else "GREY"


def new_log() -> dict[str, Any]:
    return {"version": 1, "last_two_signals": {}, "alerts": []}


def load_alert_log(errors: list[str], path: Path = ALERT_LOG_PATH) -> dict[str, Any]:
    if not path.exists():
        return new_log()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("alerts"), list):
            return {**new_log(), **data}
        reason = "sai cấu trúc"
    except ValueError as exc:
        reason = str(exc)
    aside = path.with_name(f"{path.stem}.broken-{datetime.now(timezone.utc):%Y%m%dT%H%M%S}{path.suffix}")
    path.rename(aside)
    errors.append(f"alerts: file hỏng ({reason}), đã cất thành {aside.name}")
    return new_log()


def save_alert_log(log: dict[str, Any], path: Path = ALERT_LOG_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def log_alert(log: dict[str, Any], symbol: str, level: str, price: float | None, signals_on: list[str], now: datetime) -> bool:
    """Write down what the light said. GREY is logged too: it shows how often price falls without any warning."""
    if level not in ("RED", "YELLOW", "GREY") or not price:
        return False
    for e in reversed(log["alerts"]):
        if e["symbol"] == symbol and e["level"] == level:
            if now - parse_iso(e["at_utc"]) < timedelta(days=HORIZON_DAYS):
                return False
            break
    log["alerts"].append(
        {
            "symbol": symbol,
            "level": level,
            "at_utc": iso(now),
            "due_utc": iso(now + timedelta(days=HORIZON_DAYS)),
            "price": price,
            "signals": signals_on,
            "result": None,
        }
    )
    return True


def score_due(
    log: dict[str, Any],
    now: datetime,
    price_range: Callable[[str, datetime, datetime], tuple[float, float]],
    errors: list[str],
) -> None:
    """Score each alert whose 14 days are over with the lowest price inside its own window."""
    for e in log["alerts"]:
        start, due = parse_iso(e["at_utc"]), parse_iso(e["due_utc"])
        if e["result"] is not None or now < due:
            continue
        try:
            low, high = price_range(e["symbol"], start, due)
        except Exception as exc:
            errors.append(f"alerts: chưa chấm được {e['symbol']} {e['at_utc']}: {exc}")
            continue  # tried again on the next run
        e["worst_pct"] = round((low / e["price"] - 1.0) * 100.0, 1)
        e["best_pct"] = round((high / e["price"] - 1.0) * 100.0, 1)
        e["result"] = "hit" if low <= e["price"] * (1.0 + DROP_PCT / 100.0) else "miss"


def live_count(log: dict[str, Any], symbol: str, level: str) -> tuple[int, int]:
    done = [e for e in log["alerts"] if e["symbol"] == symbol and e["level"] == level and e["result"]]
    return sum(e["result"] == "hit" for e in done), len(done)


def red_record(log: dict[str, Any], symbol: str) -> dict[str, Any]:
    """How often RED was right. `trusted` turns False when it stops beating an ordinary day."""
    hist = RED_HISTORY[symbol]
    hits, alerts = live_count(log, symbol, "RED")
    base = hist["base_pct"] / 100.0
    weight = HISTORY_WEIGHT * hist["alerts"] + alerts + PRIOR_ALERTS
    estimate = (HISTORY_WEIGHT * hist["hits"] + hits + PRIOR_ALERTS * base) / weight
    return {
        "history_hits": int(hist["hits"]),
        "history_alerts": int(hist["alerts"]),
        "live_hits": hits,
        "live_alerts": alerts,
        "estimate_pct": round(estimate * 100.0),
        "base_pct": round(hist["base_pct"]),
        "trusted": estimate >= TRUST_RATIO * base,
    }


def run_self_test() -> None:
    now = datetime(2026, 12, 25, tzinfo=timezone.utc)
    calm = {
        "spot": {"spot_vol_ratio": 1.0, "change_24h_pct": 0.5, "mayer_multiple": 1.0},
        "futures": {"funding_rate_8h_pct": 0.01},
        "stablecoins": {"change_7d_usd": 1e9},
        "etf": {"flow_5d_usd": 1e8},
        "onchain": {"mvrv": 1.5},
    }

    def signals(symbol: str = "BTC", **changes: dict[str, Any]) -> dict[str, bool | None]:
        return danger_signals(symbol, *({**calm[k], **changes.get(k, {})} for k in ("spot", "futures", "stablecoins", "etf", "onchain")))

    assert signals() == {"selling_shock": False, "etf_outflow": False, "stablecoin_outflow": False, "funding_hot": False, "cycle_top": False}
    assert signals(spot={"spot_vol_ratio": 1.8, "change_24h_pct": -5.0})["selling_shock"] is True
    assert signals(spot={"spot_vol_ratio": 1.8, "change_24h_pct": 5.0})["selling_shock"] is False
    assert signals(etf={"flow_5d_usd": -3e8})["etf_outflow"] is False and signals("ETH", etf={"flow_5d_usd": -3e8})["etf_outflow"] is True
    assert signals(onchain={"mvrv": None}, spot={"mayer_multiple": 2.3})["cycle_top"] is True
    assert signals(etf={"flow_5d_usd": None})["etf_outflow"] is None, "no data is not the same as no warning"

    assert signals(onchain={"mvrv": None}, spot={"mayer_multiple": 1.5})["cycle_top"] is None, "the missing half could still turn it on"

    # Level: two signals -> RED; a missing source that could make it two -> UNKNOWN, never GREY
    off = signals()
    one, two = {**off, "etf_outflow": True}, {**off, "etf_outflow": True, "stablecoin_outflow": True}
    assert pick_level(two, False, False) == "RED"
    assert pick_level(off, True, False) == "RED", "stays RED for a few days after the signals fade"
    assert pick_level({**one, "funding_hot": None}, False, False) == "UNKNOWN"
    assert pick_level({**off, "funding_hot": None}, False, False) == "GREY"
    assert pick_level({**two, "funding_hot": None}, False, False) == "RED"
    assert pick_level(one, False, False) == "YELLOW" and pick_level(off, False, True) == "YELLOW" and pick_level(off, False, False) == "GREY"

    # One log entry per 14 days and level, so scored windows never overlap
    log = new_log()
    assert log_alert(log, "BTC", "RED", 50000.0, ["etf_outflow", "stablecoin_outflow"], now) is True
    assert log_alert(log, "BTC", "RED", 49000.0, [], now + timedelta(days=13)) is False
    assert log_alert(log, "ETH", "RED", 1500.0, [], now) is True and log_alert(log, "BTC", "GREY", 50000.0, [], now) is True
    assert log_alert(log, "BTC", "UNKNOWN", 50000.0, [], now) is False

    # Scoring waits for the full 14 days, uses the real low, and keeps the entry when prices cannot be read
    asked: list[tuple[str, datetime, datetime]] = []

    def prices(symbol: str, start: datetime, end: datetime) -> tuple[float, float]:
        asked.append((symbol, start, end))
        return (44900.0, 51000.0) if symbol == "BTC" else (1400.0, 1600.0)

    def offline(symbol: str, start: datetime, end: datetime) -> tuple[float, float]:
        raise OSError("offline")

    errors: list[str] = []
    score_due(log, now + timedelta(days=13), prices, errors)
    assert not asked and all(e["result"] is None for e in log["alerts"])
    score_due(log, now + timedelta(days=15), offline, errors)
    assert errors and all(e["result"] is None for e in log["alerts"])
    score_due(log, now + timedelta(days=15), prices, errors)
    red_btc, red_eth, grey_btc = log["alerts"]
    assert red_btc["result"] == "hit" and red_btc["worst_pct"] == -10.2 and red_eth["result"] == "miss" and grey_btc["result"] == "hit"
    assert asked[0] == ("BTC", now, now + timedelta(days=14)), "scored over its own window, however late the job runs"

    # One coin that cannot be read must not block the other one
    mixed = new_log()
    log_alert(mixed, "ETH", "RED", 1500.0, [], now)
    log_alert(mixed, "BTC", "RED", 50000.0, [], now)

    def no_eth(symbol: str, start: datetime, end: datetime) -> tuple[float, float]:
        if symbol == "ETH":
            raise OSError("no candles")
        return 40000.0, 51000.0

    score_due(mixed, now + timedelta(days=15), no_eth, [])
    assert [e["result"] for e in mixed["alerts"]] == [None, "hit"]

    # Track record: history counts half; repeated misses must take the RED light away, hits must bring it back
    fresh = red_record(new_log(), "BTC")
    assert fresh["trusted"] is True and fresh["live_alerts"] == 0 and fresh["base_pct"] < fresh["estimate_pct"] < 100
    bad = new_log()
    for i in range(12):
        log_alert(bad, "BTC", "RED", 100.0, [], now + timedelta(days=14 * i))
    score_due(bad, now + timedelta(days=400), lambda *_: (99.0, 101.0), [])
    assert red_record(bad, "BTC")["live_alerts"] == 12 and red_record(bad, "BTC")["trusted"] is False
    assert red_record(bad, "ETH")["trusted"] is True, "each coin has its own record"
    good = copy.deepcopy(bad)
    for e in good["alerts"]:
        e["result"] = "hit"
    assert red_record(good, "BTC")["trusted"] is True and red_record(good, "BTC")["estimate_pct"] > fresh["estimate_pct"]

    # A damaged log is set aside, never overwritten
    import tempfile

    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "alerts.json"
        save_alert_log(log, path)
        assert load_alert_log([], path) == log
        path.write_text('{"alerts": [', encoding="utf-8")
        warned: list[str] = []
        assert load_alert_log(warned, path) == new_log() and warned
        assert [p.read_text(encoding="utf-8") for p in Path(tmp).glob("alerts.broken-*.json")] == ['{"alerts": [']

    print("risk_light.py self-test PASSED")


def main() -> int:
    parser = argparse.ArgumentParser(description="Risk light rules and alert log.")
    parser.add_argument("--self-test", action="store_true", help="Run offline unit checks.")
    if parser.parse_args().self_test:
        run_self_test()
    return 0


if __name__ == "__main__":
    sys.exit(main())
