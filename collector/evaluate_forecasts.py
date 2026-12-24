#!/usr/bin/env python3
"""Evaluate matured BTC & ETH price forecasts, update adaptive weights, and flag postmortem misses."""

from __future__ import annotations

import argparse
import contextlib
import io
import json
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from forecast_engine import (
    FEATURE_NAMES,
    HORIZON_SPECS,
    LEARNING_LOG_PATH,
    LEDGER_PATH,
    PRIOR_WEIGHTS,
    STATE_DIR,
    TZ_VN,
    WEIGHTS_PATH,
    clamp,
    default_weights_store,
    load_ledger,
    load_weights,
    save_ledger,
    save_weights,
    summarize_accuracy,
)

EVAL_REPORT_PATH = STATE_DIR / "eval_report.json"
WEEKLY_REPORTS_PATH = STATE_DIR / "weekly_reports.json"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BTC-Radar/3.0"


def fetch_price_at(symbol: str, when: datetime) -> float:
    """Binance price at the minute `when` falls in: a late run must not score with the current price."""
    start_ms = int(when.timestamp()) // 60 * 60_000
    req = urllib.request.Request(
        f"https://api.binance.com/api/v3/klines?symbol={symbol}USDT&interval=1m&startTime={start_ms}&limit=1",
        headers={"User-Agent": USER_AGENT},
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return float(json.loads(resp.read().decode("utf-8"))[0][1])


def load_learning_log(path: Path = LEARNING_LOG_PATH) -> dict[str, Any]:
    if not path.exists():
        return {"version": 1, "calibrations": [], "postmortems": []}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("calibrations", [])
            data.setdefault("postmortems", [])
            return data
    except Exception:
        pass
    return {"version": 1, "calibrations": [], "postmortems": []}


def save_learning_log(log: dict[str, Any], path: Path = LEARNING_LOG_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    log["calibrations"] = (log.get("calibrations") or [])[-50:]
    log["postmortems"] = (log.get("postmortems") or [])[-30:]
    path.write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8")


def apply_online_update(
    weights_store: dict[str, Any],
    symbol: str,
    horizon: str,
    features: dict[str, float],
    predicted_return_pct: float,
    actual_return_pct: float,
    in_range: bool,
) -> dict[str, Any]:
    """Bounded regularized online gradient update + band calibration (guards against overfitting)."""
    spec = HORIZON_SPECS[horizon]
    cfg = weights_store["assets"][symbol][horizon]
    w_map = cfg["weights"]
    priors = PRIOR_WEIGHTS[horizon]

    scale = max(spec["max_ret_pct"] * 0.65, 3.0)
    y_pred = clamp(predicted_return_pct / scale, -1.0, 1.0)
    y_actual = clamp(actual_return_pct / scale, -1.0, 1.0)
    err = y_actual - y_pred  # >0 means model was too bearish; <0 means too bullish

    lr = 0.045
    reg = 0.02
    deltas: dict[str, float] = {}
    for fn in FEATURE_NAMES:
        x = float(features.get(fn, 0.0))
        old_w = float(w_map.get(fn, priors[fn]))
        new_w = old_w + lr * err * x - reg * (old_w - priors[fn])
        new_w = round(clamp(new_w, -0.35, 0.70), 4)
        w_map[fn] = new_w
        if abs(new_w - old_w) >= 0.001:
            deltas[fn] = round(new_w - old_w, 4)

    old_bias = float(cfg.get("bias", 0.0))
    new_bias = round(clamp(old_bias + 0.03 * err - 0.02 * old_bias, -0.25, 0.25), 4)
    cfg["bias"] = new_bias

    # Calibrate confidence band toward ~68% empirical in-range coverage
    old_vm = float(cfg.get("vol_mult", 1.0))
    new_vm = round(clamp(old_vm + (0.03 if not in_range else -0.015), 0.70, 1.65), 3)
    cfg["vol_mult"] = new_vm
    cfg["updates"] = int(cfg.get("updates", 0)) + 1

    weights_store["total_updates"] = int(weights_store.get("total_updates", 0)) + 1
    weights_store["model_version"] = f"v3.{weights_store['total_updates']}"
    return {"bias": new_bias, "vol_mult": new_vm, "weight_deltas": deltas}


def evaluate_matured_entries(
    ledger: dict[str, Any],
    weights_store: dict[str, Any],
    price_at: Callable[[str, datetime], float],
    now_utc: datetime,
) -> dict[str, Any]:
    now_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    now_vn = now_utc.astimezone(TZ_VN).strftime("%Y-%m-%d %H:%M")

    evaluated_now: list[dict[str, Any]] = []
    significant_misses: list[dict[str, Any]] = []
    weight_updates: list[dict[str, Any]] = []

    for entry in ledger.get("entries", []):
        if entry.get("status") != "pending":
            continue
        sym = entry.get("symbol")
        h = entry.get("horizon")
        if sym not in ("BTC", "ETH") or h not in HORIZON_SPECS:
            continue
        try:
            due_dt = datetime.fromisoformat(entry["due_at_utc"].replace("Z", "+00:00"))
        except Exception:
            continue
        if now_utc < due_dt:
            continue

        try:
            actual_px = price_at(sym, due_dt)
        except Exception as exc:
            print(f"Chưa lấy được giá lúc đáo hạn ({exc}); các dự đoán còn lại chờ lần chạy sau", file=sys.stderr)
            break

        base_px = float(entry["base_price"])
        pred_ret = float(entry["predicted_return_pct"])
        actual_ret = ((actual_px / base_px) - 1.0) * 100.0
        err_pct = pred_ret - actual_ret
        abs_err = abs(err_pct)

        spec = HORIZON_SPECS[h]
        miss_thr = float(spec["miss_threshold_pct"])
        direction = entry.get("direction", "FLAT")
        if direction == "FLAT":
            dir_hit = abs(actual_ret) <= miss_thr * 0.45
        else:
            dir_hit = (pred_ret >= 0 and actual_ret >= 0) or (pred_ret < 0 and actual_ret < 0)

        in_range = float(entry["low_price"]) <= actual_px <= float(entry["high_price"])
        sig_miss = abs_err >= miss_thr or ((not dir_hit) and abs(actual_ret) >= miss_thr * 0.65)

        entry.update(
            {
                "status": "evaluated",
                "evaluated_at_utc": now_iso,
                "evaluated_at_vn": now_vn,
                "actual_price": round(actual_px, 2),
                "actual_return_pct": round(actual_ret, 2),
                "error_pct": round(err_pct, 2),
                "abs_error_pct": round(abs_err, 2),
                "direction_hit": dir_hit,
                "in_range": in_range,
                "significant_miss": sig_miss,
            }
        )

        upd = apply_online_update(
            weights_store,
            sym,
            h,
            entry.get("features") or {},
            pred_ret,
            actual_ret,
            in_range,
        )
        weight_updates.append({"id": entry["id"], "symbol": sym, "horizon": h, **upd})
        evaluated_now.append(entry)

        if sig_miss:
            significant_misses.append(
                {
                    "id": entry["id"],
                    "symbol": sym,
                    "horizon": h,
                    "created_at_utc": entry["created_at_utc"],
                    "due_at_utc": entry["due_at_utc"],
                    "base_price": base_px,
                    "target_price": entry["target_price"],
                    "actual_price": round(actual_px, 2),
                    "predicted_return_pct": pred_ret,
                    "actual_return_pct": round(actual_ret, 2),
                    "error_pct": round(err_pct, 2),
                    "direction_hit": dir_hit,
                    "in_range": in_range,
                    "drivers": entry.get("drivers") or [],
                    "features": entry.get("features") or {},
                }
            )

    if evaluated_now:
        weights_store["updated_at_utc"] = now_iso

    return {
        "evaluated_at_utc": now_iso,
        "evaluated_at_vn": now_vn,
        "evaluated_now_count": len(evaluated_now),
        "significant_miss_count": len(significant_misses),
        "needs_postmortem": len(significant_misses) > 0,
        "model_version": weights_store.get("model_version", "v3.1"),
        "significant_misses": significant_misses,
        "weight_updates": weight_updates,
        "accuracy": {
            "BTC": summarize_accuracy(ledger, "BTC"),
            "ETH": summarize_accuracy(ledger, "ETH"),
        },
    }


def run_self_test() -> None:
    now = datetime(2026, 11, 25, 6, 0, tzinfo=timezone.utc)
    weights = default_weights_store()
    old_w_spot = weights["assets"]["BTC"]["12h"]["weights"]["spot_flow"]
    ledger = {
        "version": 1,
        "entries": [
            {
                "id": "BTC_12h_test1",
                "symbol": "BTC",
                "horizon": "12h",
                "created_at_utc": "2026-11-24T12:00:00Z",
                "created_at_vn": "2026-11-24 19:00",
                "due_at_utc": "2026-11-25T00:00:00Z",
                "base_price": 60000.0,
                "target_price": 59100.0,
                "low_price": 57900.0,
                "high_price": 60300.0,
                "predicted_return_pct": -1.5,
                "direction": "DOWN",
                "confidence_pct": 62.0,
                "model_version": "v3.0",
                "features": {"spot_flow": -0.8, "mean_reversion": 0.9, "trend_cycle": -0.6},
                "drivers": ["Coinbase Prem âm"],
                "status": "pending",
            },
            {
                "id": "ETH_1w_future",
                "symbol": "ETH",
                "horizon": "1w",
                "created_at_utc": "2026-11-24T12:00:00Z",
                "created_at_vn": "2026-11-24 19:00",
                "due_at_utc": "2026-12-01T12:00:00Z",
                "base_price": 1700.0,
                "target_price": 1620.0,
                "low_price": 1500.0,
                "high_price": 1740.0,
                "predicted_return_pct": -4.7,
                "direction": "DOWN",
                "confidence_pct": 60.0,
                "model_version": "v3.0",
                "features": {"spot_flow": -0.5},
                "drivers": [],
                "status": "pending",
            },
        ],
    }
    # Binance unreachable -> nothing is scored, the entry waits for the next run
    def offline(symbol: str, when: datetime) -> float:
        raise OSError("offline")

    with contextlib.redirect_stderr(io.StringIO()):
        waiting = evaluate_matured_entries(ledger, weights, offline, now)
    assert waiting["evaluated_now_count"] == 0 and ledger["entries"][0]["status"] == "pending"

    # BTC actually rallied +5% to $63,000 -> significant miss! mean_reversion (+0.9) was right, spot_flow (-0.8) was wrong
    # The run is 6h late: score with the price at due time ($63,000), not the price when the job runs ($70,000)
    due = datetime(2026, 11, 25, 0, 0, tzinfo=timezone.utc)
    report = evaluate_matured_entries(ledger, weights, lambda symbol, when: 63000.0 if when == due else 70000.0, now)
    assert ledger["entries"][0]["actual_price"] == 63000.0
    assert report["evaluated_now_count"] == 1
    assert report["needs_postmortem"] is True
    assert report["significant_miss_count"] == 1
    assert ledger["entries"][0]["status"] == "evaluated"
    assert ledger["entries"][1]["status"] == "pending"
    # Weight on wrong bearish factor (spot_flow) should decrease; weight on right bullish factor (mean_reversion) should increase
    assert weights["assets"]["BTC"]["12h"]["weights"]["spot_flow"] < old_w_spot
    assert weights["assets"]["BTC"]["12h"]["weights"]["mean_reversion"] > PRIOR_WEIGHTS["12h"]["mean_reversion"]
    assert weights["assets"]["BTC"]["12h"]["bias"] > 0.0
    assert weights["assets"]["BTC"]["12h"]["vol_mult"] > 1.0
    assert weights["model_version"] == "v3.1"
    wk = build_weekly_reports(ledger, {"calibrations": [], "postmortems": []}, weights, now)
    assert wk["weeks"] and wk["weeks"][0]["assets"]["BTC"]["evaluated_count"] == 1
    assert wk["weeks"][0]["assets"]["BTC"]["items"][0]["price_diff_usd"] == 3900.0
    print("evaluate_forecasts.py self-test PASSED")


def iso_week_key(dt_str: str) -> tuple[str, str]:
    dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00")).astimezone(TZ_VN)
    iso = dt.isocalendar()
    monday = dt - timedelta(days=dt.weekday())
    sunday = monday + timedelta(days=6)
    return f"{iso.year}-W{iso.week:02d}", f"{monday.strftime('%d/%m')} – {sunday.strftime('%d/%m/%Y')}"


def build_weekly_reports(
    ledger: dict[str, Any],
    learning_log: dict[str, Any],
    weights_store: dict[str, Any],
    now_utc: datetime,
) -> dict[str, Any]:
    """Aggregate forecast vs actual price diffs, missed factors, and lessons by ISO week."""
    cur_wk, cur_rng = iso_week_key(now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"))
    weeks: dict[str, dict[str, Any]] = {
        cur_wk: {
            "week_id": cur_wk,
            "week_range": cur_rng,
            "assets": {"BTC": {"evaluated": [], "pending": 0}, "ETH": {"evaluated": [], "pending": 0}},
            "calibrations_count": 0,
            "postmortems": [],
        }
    }

    def ensure_wk(wk_id: str, wk_rng: str) -> dict[str, Any]:
        if wk_id not in weeks:
            weeks[wk_id] = {
                "week_id": wk_id,
                "week_range": wk_rng,
                "assets": {"BTC": {"evaluated": [], "pending": 0}, "ETH": {"evaluated": [], "pending": 0}},
                "calibrations_count": 0,
                "postmortems": [],
            }
        return weeks[wk_id]

    for e in ledger.get("entries", []):
        sym = e.get("symbol")
        if sym not in ("BTC", "ETH"):
            continue
        if e.get("status") == "evaluated" and e.get("evaluated_at_utc"):
            wk_id, wk_rng = iso_week_key(e["evaluated_at_utc"])
            w = ensure_wk(wk_id, wk_rng)
            base_px = float(e.get("base_price") or 0.0)
            tgt_px = float(e.get("target_price") or 0.0)
            act_px = float(e.get("actual_price") or 0.0)
            w["assets"][sym]["evaluated"].append(
                {
                    "id": e.get("id"),
                    "horizon": e.get("horizon"),
                    "created_at_vn": e.get("created_at_vn"),
                    "evaluated_at_vn": e.get("evaluated_at_vn"),
                    "base_price": base_px,
                    "target_price": tgt_px,
                    "actual_price": act_px,
                    "price_diff_usd": round(act_px - tgt_px, 2),
                    "predicted_return_pct": e.get("predicted_return_pct"),
                    "actual_return_pct": e.get("actual_return_pct"),
                    "error_pct": e.get("error_pct"),
                    "abs_error_pct": e.get("abs_error_pct"),
                    "direction_hit": e.get("direction_hit"),
                    "in_range": e.get("in_range"),
                    "significant_miss": e.get("significant_miss"),
                    "drivers": e.get("drivers") or [],
                }
            )
        elif e.get("status") == "pending" and e.get("due_at_utc"):
            wk_id, wk_rng = iso_week_key(e["due_at_utc"])
            if wk_id == cur_wk:
                weeks[cur_wk]["assets"][sym]["pending"] += 1

    for cal in learning_log.get("calibrations", []):
        ts = cal.get("timestamp_utc")
        if ts:
            wk_id, wk_rng = iso_week_key(ts)
            ensure_wk(wk_id, wk_rng)["calibrations_count"] += len(cal.get("updates") or [])

    for pm in learning_log.get("postmortems", []):
        ts = pm.get("timestamp_utc")
        if ts:
            wk_id, wk_rng = iso_week_key(ts)
            ensure_wk(wk_id, wk_rng)["postmortems"].append(pm)

    compiled: list[dict[str, Any]] = []
    for wk_id in sorted(weeks.keys(), reverse=True)[:8]:
        w = weeks[wk_id]
        assets_out: dict[str, Any] = {}
        for sym in ("BTC", "ETH"):
            ev = w["assets"][sym]["evaluated"]
            if ev:
                mae = round(sum(abs(float(x.get("error_pct") or 0.0)) for x in ev) / len(ev), 2)
                avg_usd = round(sum(abs(float(x.get("price_diff_usd") or 0.0)) for x in ev) / len(ev), 2)
                hit = round(sum(1 for x in ev if x.get("direction_hit")) / len(ev) * 100.0, 1)
                in_rng = round(sum(1 for x in ev if x.get("in_range")) / len(ev) * 100.0, 1)
                misses = sum(1 for x in ev if x.get("significant_miss"))
            else:
                mae = avg_usd = hit = in_rng = None
                misses = 0
            assets_out[sym] = {
                "evaluated_count": len(ev),
                "pending_count": w["assets"][sym]["pending"],
                "mae_pct": mae,
                "avg_abs_diff_usd": avg_usd,
                "direction_hit_pct": hit,
                "in_range_pct": in_rng,
                "miss_count": misses,
                "items": list(reversed(ev))[:20],
            }
        compiled.append(
            {
                "week_id": wk_id,
                "week_range": w["week_range"],
                "calibrations_count": w["calibrations_count"],
                "assets": assets_out,
                "postmortems": list(reversed(w["postmortems"]))[:10],
            }
        )

    return {
        "generated_at_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generated_at_vn": now_utc.astimezone(TZ_VN).strftime("%Y-%m-%d %H:%M GMT+7"),
        "model_version": weights_store.get("model_version", "v3.1"),
        "weeks": compiled,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate matured BTC & ETH price forecasts and calibrate weights.")
    parser.add_argument("--self-test", action="store_true", help="Run offline unit checks.")
    parser.add_argument("--weekly-report", action="store_true", help="Rebuild and print weekly prediction-vs-actual report.")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return 0

    now_utc = datetime.now(timezone.utc)
    ledger = load_ledger()
    weights = load_weights()
    log = load_learning_log()

    if args.weekly_report:
        weekly = build_weekly_reports(ledger, log, weights, now_utc)
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        WEEKLY_REPORTS_PATH.write_text(json.dumps(weekly, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(weekly, ensure_ascii=False, indent=2))
        return 0

    report = evaluate_matured_entries(ledger, weights, fetch_price_at, now_utc)

    save_ledger(ledger)
    if report["evaluated_now_count"] > 0:
        save_weights(weights)
        log["calibrations"].append(
            {
                "timestamp_utc": report["evaluated_at_utc"],
                "timestamp_vn": report["evaluated_at_vn"],
                "model_version": report["model_version"],
                "evaluated_count": report["evaluated_now_count"],
                "miss_count": report["significant_miss_count"],
                "updates": report["weight_updates"],
            }
        )
        save_learning_log(log)

    weekly = build_weekly_reports(ledger, log, weights, now_utc)
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    EVAL_REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    WEEKLY_REPORTS_PATH.write_text(json.dumps(weekly, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
