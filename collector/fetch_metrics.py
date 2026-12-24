#!/usr/bin/env python3
"""Deterministic BTC & ETH v3 early-warning, cycle-positioning & 6-horizon forecast collector (stdlib only)."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from forecast_engine import (
    LEARNING_LOG_PATH,
    TZ_VN,
    generate_forecasts,
    load_ledger,
    load_weights,
    record_forecasts_if_due,
    save_ledger,
    summarize_accuracy,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
STATE_DIR = ROOT_DIR / "state"
LATEST_SNAPSHOT_PATH = STATE_DIR / "latest_snapshot.json"
LATEST_AI_PATH = STATE_DIR / "latest_ai.json"
SLOW_CACHE_PATH = STATE_DIR / "slow_cache.json"

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BTC-Radar/3.0"
BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
)


def fetch_text(url: str, timeout: int = 12, ua: str = USER_AGENT) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def fetch_json(url: str, timeout: int = 12, ua: str = USER_AGENT) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def sma(values: list[float], period: int) -> float | None:
    if len(values) < period or period <= 0:
        return None
    return sum(values[-period:]) / period


def ema(values: list[float], period: int) -> float | None:
    if len(values) < period or period <= 0:
        return None
    k = 2.0 / (period + 1)
    cur = sum(values[:period]) / period
    for v in values[period:]:
        cur = v * k + cur * (1.0 - k)
    return cur


def wilder_rsi(closes: list[float], period: int = 14) -> float | None:
    if len(closes) <= period:
        return None
    deltas = [closes[i] - closes[i - 1] for i in range(1, len(closes))]
    avg_gain = sum(max(d, 0.0) for d in deltas[:period]) / period
    avg_loss = sum(max(-d, 0.0) for d in deltas[:period]) / period
    for d in deltas[period:]:
        avg_gain = (avg_gain * (period - 1) + max(d, 0.0)) / period
        avg_loss = (avg_loss * (period - 1) + max(-d, 0.0)) / period
    if avg_loss == 0.0:
        return 100.0
    rs = avg_gain / avg_loss
    return 100.0 - (100.0 / (1.0 + rs))


def realized_vol_ann_pct(closes: list[float], period: int = 30) -> float | None:
    if len(closes) < period + 1 or period <= 1:
        return None
    window = closes[-(period + 1) :]
    rets = [math.log(window[i] / window[i - 1]) for i in range(1, len(window)) if window[i - 1] > 0 and window[i] > 0]
    if len(rets) < period:
        return None
    mean = sum(rets) / len(rets)
    var = sum((r - mean) ** 2 for r in rets) / (len(rets) - 1)
    return math.sqrt(var) * math.sqrt(365.0) * 100.0


def bollinger_width_pct(closes: list[float], period: int = 20) -> float | None:
    if len(closes) < period or period <= 1:
        return None
    win = closes[-period:]
    mid = sum(win) / period
    if mid <= 0:
        return None
    var = sum((v - mid) ** 2 for v in win) / period
    return (4.0 * math.sqrt(var) / mid) * 100.0


def pct_change(new: float | None, old: float | None) -> float | None:
    if new is None or old is None or old == 0:
        return None
    return (new / old - 1.0) * 100.0


def rnd(val: float | None, digits: int = 2) -> float | None:
    return None if val is None else round(val, digits)


def load_json_if_exists(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def fetch_cached(
    cache: dict[str, Any],
    key: str,
    ttl_hours: float,
    fetcher: Callable[[], dict[str, Any]],
    errors: list[str],
    now_ts: float,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """Use local cache for daily/weekly endpoints to avoid rate limits; fall back to stale on error."""
    entry = cache.get(key)
    if (
        not force_refresh
        and isinstance(entry, dict)
        and isinstance(entry.get("data"), dict)
        and entry["data"]
        and (now_ts - float(entry.get("ts", 0))) < ttl_hours * 3600.0
    ):
        return dict(entry["data"])
    try:
        data = fetcher()
        if data:
            cache[key] = {"ts": now_ts, "data": data}
            return data
    except Exception as exc:
        errors.append(f"{key}: {exc}")
    if isinstance(entry, dict) and isinstance(entry.get("data"), dict) and entry["data"]:
        stale = dict(entry["data"])
        stale["_stale"] = True
        return stale
    return {}


def parse_farside_number(cell: str) -> float | None:
    s = cell.strip().replace(",", "").replace("\xa0", "")
    if not s or s in ("-", "—", "N/A"):
        return None
    neg = s.startswith("(") and s.endswith(")")
    if neg:
        s = s[1:-1]
    try:
        val = float(s)
        return -val if neg else val
    except ValueError:
        return None


def parse_farside_etf_html(html_text: str, flagship_ticker: str = "IBIT") -> dict[str, Any]:
    """Parse Farside Investors daily US Spot BTC/ETH ETF flow HTML table ($M -> USD)."""
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", html_text, re.S)
    date_re = re.compile(r"^\d{1,2}\s+[A-Za-z]{3}\s+\d{4}$")
    flag_idx: int | None = None
    total_idx: int | None = None
    daily_rows: list[tuple[str, float, float | None]] = []

    for r in rows:
        cells = [re.sub(r"<[^>]+>", "", c).strip() for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", r, re.S)]
        if not cells:
            continue
        if "Total" in cells and (cells[0] in ("Date", "") or flagship_ticker in cells):
            total_idx = cells.index("Total")
            flag_idx = cells.index(flagship_ticker) if flagship_ticker in cells else None
            continue
        if total_idx is not None and len(cells) > total_idx and date_re.match(cells[0]):
            tot = parse_farside_number(cells[total_idx])
            if tot is None:
                continue
            fl = parse_farside_number(cells[flag_idx]) if flag_idx is not None and len(cells) > flag_idx else None
            daily_rows.append((cells[0], tot, fl))

    if not daily_rows:
        raise ValueError(f"No daily ETF rows found for {flagship_ticker}")

    last_date, flow_1d_m, fl_1d_m = daily_rows[-1]
    flow_5d_m = sum(x[1] for x in daily_rows[-5:])
    flow_20d_m = sum(x[1] for x in daily_rows[-20:])
    fl_5d_vals = [x[2] for x in daily_rows[-5:] if x[2] is not None]
    fl_5d_m = sum(fl_5d_vals) if fl_5d_vals else None

    streak = 0
    if flow_1d_m != 0:
        sign = 1 if flow_1d_m > 0 else -1
        for _, tot, _ in reversed(daily_rows):
            if (tot > 0 and sign > 0) or (tot < 0 and sign < 0):
                streak += sign
            else:
                break

    res: dict[str, Any] = {
        "last_date": last_date,
        "flow_1d_usd": rnd(flow_1d_m * 1e6, 0),
        "flow_5d_usd": rnd(flow_5d_m * 1e6, 0),
        "flow_20d_usd": rnd(flow_20d_m * 1e6, 0),
        "flagship_ticker": flagship_ticker,
        "flagship_1d_usd": rnd(fl_1d_m * 1e6, 0) if fl_1d_m is not None else None,
        "flagship_5d_usd": rnd(fl_5d_m * 1e6, 0) if fl_5d_m is not None else None,
        "streak_days": streak,
    }
    if flagship_ticker == "IBIT":
        res["ibit_1d_usd"] = res["flagship_1d_usd"]
        res["ibit_5d_usd"] = res["flagship_5d_usd"]
    return res


def compute_coinbase_premium(cb_candles: list[list[Any]], bn_hourly: list[list[Any]]) -> dict[str, float | None]:
    bn_map = {int(k[0]) // 1000: float(k[4]) for k in bn_hourly}
    diffs: list[tuple[int, float]] = []
    for c in cb_candles:
        ts_sec = int(c[0])
        bn_close = bn_map.get(ts_sec)
        if bn_close and bn_close > 0:
            diffs.append((ts_sec, (float(c[4]) / bn_close - 1.0) * 100.0))
    diffs.sort(key=lambda x: x[0])
    vals = [v for _, v in diffs]
    if not vals:
        return {"coinbase_premium_pct": None, "coinbase_premium_24h_pct": None, "coinbase_premium_7d_pct": None}
    return {
        "coinbase_premium_pct": rnd(vals[-1], 4),
        "coinbase_premium_24h_pct": rnd(sum(vals[-24:]) / len(vals[-24:]), 4),
        "coinbase_premium_7d_pct": rnd(sum(vals[-168:]) / len(vals[-168:]), 4),
    }


def fetch_asset_spot_flows(symbol: str, errors: list[str]) -> dict[str, Any]:
    pair = f"{symbol}USDT"
    cb_pair = f"{symbol}-USD"
    out: dict[str, Any] = {}
    try:
        ticker = fetch_json(f"https://api.binance.com/api/v3/ticker/24hr?symbol={pair}")
        daily = fetch_json(f"https://api.binance.com/api/v3/klines?symbol={pair}&interval=1d&limit=400")
        weekly = fetch_json(f"https://api.binance.com/api/v3/klines?symbol={pair}&interval=1w&limit=210")
        hourly = fetch_json(f"https://api.binance.com/api/v3/klines?symbol={pair}&interval=1h&limit=170")

        price = float(ticker["lastPrice"])
        change_24h = float(ticker["priceChangePercent"])
        quote_vol_24h = float(ticker["quoteVolume"])

        d_closes = [float(k[4]) for k in daily]
        d_highs = [float(k[2]) for k in daily]
        d_quote_vols = [float(k[7]) for k in daily]
        d_taker_buy_q = [float(k[10]) for k in daily]
        w_closes = [float(k[4]) for k in weekly]

        h_last24 = hourly[-24:]
        h_tot_q = sum(float(k[7]) for k in h_last24)
        h_buy_q = sum(float(k[10]) for k in h_last24)
        spot_cvd_24h = 2.0 * h_buy_q - h_tot_q
        spot_taker_ratio_24h = (h_buy_q / h_tot_q) if h_tot_q > 0 else None
        spot_cvd_7d = 2.0 * sum(d_taker_buy_q[-7:]) - sum(d_quote_vols[-7:])

        vol_20d_avg = sma(d_quote_vols[:-1], 20)
        high_90d = max(d_highs[-90:]) if len(d_highs) >= 90 else max(d_highs)

        ma20d = sma(d_closes, 20)
        ma50d = sma(d_closes, 50)
        ma111d = sma(d_closes, 111)
        ma200d = sma(d_closes, 200)
        ma350d = sma(d_closes, 350)
        ma200w = sma(w_closes, 200)
        ema50w = ema(w_closes, 50)

        out = {
            "price": rnd(price, 2),
            "closed_daily_price": rnd(d_closes[-2], 2) if len(d_closes) >= 2 else None,
            "closed_weekly_price": rnd(w_closes[-2], 2) if len(w_closes) >= 2 else None,
            "change_24h_pct": rnd(change_24h, 2),
            "change_7d_pct": rnd(pct_change(price, d_closes[-8] if len(d_closes) >= 8 else None), 2),
            "change_30d_pct": rnd(pct_change(price, d_closes[-31] if len(d_closes) >= 31 else None), 2),
            "change_90d_pct": rnd(pct_change(price, d_closes[-91] if len(d_closes) >= 91 else None), 2),
            "high_90d": rnd(high_90d, 2),
            "drawdown_90d_pct": rnd(pct_change(price, high_90d), 2),
            "spot_vol_24h_usd": rnd(quote_vol_24h, 0),
            "spot_vol_20d_avg_usd": rnd(vol_20d_avg, 0),
            "spot_vol_ratio": rnd(quote_vol_24h / vol_20d_avg, 2) if vol_20d_avg else None,
            "spot_cvd_24h_usd": rnd(spot_cvd_24h, 0),
            "spot_cvd_7d_usd": rnd(spot_cvd_7d, 0),
            "spot_taker_buy_ratio_24h": rnd(spot_taker_ratio_24h, 4),
            "ma20d": rnd(ma20d, 2),
            "ma50d": rnd(ma50d, 2),
            "ma200d": rnd(ma200d, 2),
            "ma200w": rnd(ma200w, 2),
            "ema50w": rnd(ema50w, 2),
            "mayer_multiple": rnd(price / ma200d, 3) if ma200d else None,
            "pi_cycle_ratio": rnd(ma111d / (2.0 * ma350d), 3) if (symbol == "BTC" and ma111d and ma350d) else None,
            "rsi14d": rnd(wilder_rsi(d_closes, 14), 2),
            "rsi14w": rnd(wilder_rsi(w_closes, 14), 2),
            "rv30d_ann_pct": rnd(realized_vol_ann_pct(d_closes[:-1], 30), 1),
            "bb_width_20d_pct": rnd(bollinger_width_pct(d_closes, 20), 2),
        }

        try:
            cb_candles = fetch_json(f"https://api.exchange.coinbase.com/products/{cb_pair}/candles?granularity=3600")
            out.update(compute_coinbase_premium(cb_candles, hourly))
        except Exception as exc:
            errors.append(f"{symbol.lower()}_coinbase_premium: {exc}")
    except Exception as exc:
        errors.append(f"{symbol.lower()}_binance_spot: {exc}")
    return out


def fetch_crypto_internals(errors: list[str]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    try:
        ethbtc_kl = fetch_json("https://api.binance.com/api/v3/klines?symbol=ETHBTC&interval=1d&limit=32")
        ec = [float(k[4]) for k in ethbtc_kl]
        if ec:
            out["ethbtc"] = rnd(ec[-1], 5)
            out["ethbtc_7d_pct"] = rnd(pct_change(ec[-1], ec[-8] if len(ec) >= 8 else None), 2)
            out["ethbtc_30d_pct"] = rnd(pct_change(ec[-1], ec[-31] if len(ec) >= 31 else None), 2)
    except Exception as exc:
        errors.append(f"binance_ethbtc: {exc}")
    try:
        cg = fetch_json("https://api.coingecko.com/api/v3/global", timeout=10)
        dom = (cg.get("data") or {}).get("market_cap_percentage") or {}
        if dom.get("btc") is not None:
            out["btc_dominance_pct"] = rnd(float(dom["btc"]), 2)
        if dom.get("eth") is not None:
            out["eth_dominance_pct"] = rnd(float(dom["eth"]), 2)
    except Exception as exc:
        errors.append(f"coingecko_dom: {exc}")
    return out


def parse_deribit_expiry(inst_name: str) -> datetime | None:
    parts = inst_name.split("-")
    if len(parts) < 2:
        return None
    try:
        return datetime.strptime(parts[1], "%d%b%y").replace(hour=8, tzinfo=timezone.utc)
    except ValueError:
        return None


def compute_deribit_derivatives(symbol: str, now_utc: datetime, errors: list[str]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    prefix = symbol.lower()
    perp_name = f"{symbol}-PERPETUAL"
    try:
        end_ms = int(now_utc.timestamp() * 1000)
        start_ms = int((now_utc - timedelta(days=2)).timestamp() * 1000)
        dvol_res = fetch_json(
            f"https://www.deribit.com/api/v2/public/get_volatility_index_data"
            f"?currency={symbol}&resolution=3600&start_timestamp={start_ms}&end_timestamp={end_ms}"
        )
        rows = (dvol_res.get("result") or {}).get("data") or []
        if rows:
            out["dvol"] = rnd(float(rows[-1][4]), 2)
            if len(rows) >= 25:
                out["dvol_24h_chg"] = rnd(float(rows[-1][4]) - float(rows[-25][4]), 2)
    except Exception as exc:
        errors.append(f"{prefix}_deribit_dvol: {exc}")

    try:
        futs = (fetch_json(f"https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency={symbol}&kind=future").get("result")) or []
        perp_mark = next((float(x["mark_price"]) for x in futs if x.get("instrument_name") == perp_name and x.get("mark_price")), None)
        best_q: tuple[float, float, str] | None = None
        if perp_mark and perp_mark > 0:
            for x in futs:
                name = x.get("instrument_name", "")
                if name == perp_name or not x.get("mark_price"):
                    continue
                exp = parse_deribit_expiry(name)
                if not exp:
                    continue
                dte = (exp - now_utc).total_seconds() / 86400.0
                if 45.0 <= dte <= 150.0:
                    dist = abs(dte - 90.0)
                    ann_basis = ((float(x["mark_price"]) / perp_mark) - 1.0) * (365.0 / dte) * 100.0
                    if best_q is None or dist < best_q[0]:
                        best_q = (dist, ann_basis, name)
        if best_q:
            out["quarterly_basis_ann_pct"] = rnd(best_q[1], 2)
            out["quarterly_contract"] = best_q[2]
    except Exception as exc:
        errors.append(f"{prefix}_deribit_futures: {exc}")

    try:
        opts = (fetch_json(f"https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency={symbol}&kind=option", timeout=15).get("result")) or []
        put_oi = call_oi = 0.0
        by_exp: dict[str, list[dict[str, Any]]] = {}
        for o in opts:
            name = o.get("instrument_name", "")
            oi = float(o.get("open_interest") or 0.0)
            if name.endswith("-P"):
                put_oi += oi
            elif name.endswith("-C"):
                call_oi += oi
            parts = name.split("-")
            if len(parts) == 4 and o.get("mark_iv") and o.get("underlying_price"):
                by_exp.setdefault(parts[1], []).append(o)

        if call_oi > 0:
            out["options_pc_oi_ratio"] = rnd(put_oi / call_oi, 3)

        target_exp: str | None = None
        best_dist = 999.0
        for exp_str, contracts in by_exp.items():
            exp_dt = parse_deribit_expiry(f"{symbol}-{exp_str}")
            if not exp_dt:
                continue
            dte = (exp_dt - now_utc).total_seconds() / 86400.0
            if 14.0 <= dte <= 50.0 and len(contracts) >= 10:
                if abs(dte - 30.0) < best_dist:
                    best_dist = abs(dte - 30.0)
                    target_exp = exp_str

        if target_exp:
            contracts = by_exp[target_exp]
            spot_ref = float(contracts[0]["underlying_price"])
            otm_pct = 0.12 if symbol == "ETH" else 0.10
            target_put, target_call = spot_ref * (1.0 - otm_pct), spot_ref * (1.0 + otm_pct)
            best_put: tuple[float, float] | None = None
            best_call: tuple[float, float] | None = None
            for c in contracts:
                parts = c["instrument_name"].split("-")
                strike, iv = float(parts[2]), float(c["mark_iv"])
                if iv <= 0 or iv > 300:
                    continue
                if parts[3] == "P":
                    d = abs(strike - target_put)
                    if best_put is None or d < best_put[0]:
                        best_put = (d, iv)
                elif parts[3] == "C":
                    d = abs(strike - target_call)
                    if best_call is None or d < best_call[0]:
                        best_call = (d, iv)
            if best_put and best_call:
                out["options_skew_30d_pct"] = rnd(best_call[1] - best_put[1], 2)
                out["options_skew_expiry"] = target_exp
    except Exception as exc:
        errors.append(f"{prefix}_deribit_options: {exc}")
    return out


def fetch_asset_derivatives(symbol: str, now_utc: datetime, errors: list[str]) -> dict[str, Any]:
    pair = f"{symbol}USDT"
    okx_id = f"{symbol}-USDT-SWAP"
    prefix = symbol.lower()
    out: dict[str, Any] = {}
    exchanges_oi: dict[str, float] = {}
    w_fund_num = w_fund_den = oi_7d_now = oi_7d_ago = 0.0

    try:
        oi = fetch_json(f"https://fapi.binance.com/fapi/v1/openInterest?symbol={pair}")
        prem = fetch_json(f"https://fapi.binance.com/fapi/v1/premiumIndex?symbol={pair}")
        oi_hist = fetch_json(f"https://fapi.binance.com/futures/data/openInterestHist?symbol={pair}&period=1d&limit=8")
        retail_ls = fetch_json(f"https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol={pair}&period=1d&limit=2")
        top_ls = fetch_json(f"https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol={pair}&period=1d&limit=2")
        taker_ls = fetch_json(f"https://fapi.binance.com/futures/data/takerlongshortRatio?symbol={pair}&period=1d&limit=2")

        oi_coin = float(oi["openInterest"])
        mark_price = float(prem["markPrice"])
        index_price = float(prem.get("indexPrice") or mark_price)
        perp_basis_pct = ((mark_price / index_price) - 1.0) * 100.0 if index_price > 0 else None
        funding_8h = float(prem["lastFundingRate"]) * 100.0
        funding_ann = funding_8h * 3.0 * 365.0

        exchanges_oi["binance"] = round(oi_coin, 1)
        w_fund_num += oi_coin * funding_8h
        w_fund_den += oi_coin

        oi_coin_7d_pct = oi_usd_7d_pct = None
        if len(oi_hist) >= 2:
            bn_now, bn_old = float(oi_hist[-1]["sumOpenInterest"]), float(oi_hist[0]["sumOpenInterest"])
            oi_coin_7d_pct = pct_change(bn_now, bn_old)
            oi_usd_7d_pct = pct_change(float(oi_hist[-1]["sumOpenInterestValue"]), float(oi_hist[0]["sumOpenInterestValue"]))
            oi_7d_now += bn_now
            oi_7d_ago += bn_old

        retail_latest = retail_ls[-1] if retail_ls else {}
        top_latest = top_ls[-1] if top_ls else {}
        taker_latest = taker_ls[-1] if taker_ls else {}
        ret_ratio = float(retail_latest["longShortRatio"]) if "longShortRatio" in retail_latest else None
        top_ratio = float(top_latest["longShortRatio"]) if "longShortRatio" in top_latest else None
        ls_div = (ret_ratio - top_ratio) if (ret_ratio is not None and top_ratio is not None) else None

        out.update(
            {
                "mark_price": rnd(mark_price, 2),
                "perp_basis_pct": rnd(perp_basis_pct, 4),
                "oi_coin": rnd(oi_coin, 1),
                "oi_btc": rnd(oi_coin, 1),
                "oi_usd": rnd(oi_coin * mark_price, 0),
                "oi_btc_7d_pct": rnd(oi_coin_7d_pct, 2),
                "oi_usd_7d_pct": rnd(oi_usd_7d_pct, 2),
                "funding_rate_8h_pct": rnd(funding_8h, 4),
                "funding_rate_ann_pct": rnd(funding_ann, 2),
                "retail_ls_ratio": rnd(ret_ratio, 2),
                "retail_long_pct": rnd(float(retail_latest["longAccount"]) * 100.0, 1) if "longAccount" in retail_latest else None,
                "top_ls_ratio": rnd(top_ratio, 2),
                "top_long_pct": rnd(float(top_latest["longAccount"]) * 100.0, 1) if "longAccount" in top_latest else None,
                "ls_divergence": rnd(ls_div, 2),
                "futures_taker_ratio_1d": rnd(float(taker_latest["buySellRatio"]), 3) if "buySellRatio" in taker_latest else None,
            }
        )
    except Exception as exc:
        errors.append(f"{prefix}_binance_futures: {exc}")

    try:
        bt = fetch_json(f"https://api.bybit.com/v5/market/tickers?category=linear&symbol={pair}")
        item = ((bt.get("result") or {}).get("list") or [{}])[0]
        bybit_oi = float(item["openInterest"])
        bybit_fund_8h = float(item["fundingRate"]) * 100.0
        exchanges_oi["bybit"] = round(bybit_oi, 1)
        w_fund_num += bybit_oi * bybit_fund_8h
        w_fund_den += bybit_oi

        boi = fetch_json(f"https://api.bybit.com/v5/market/open-interest?category=linear&symbol={pair}&intervalTime=1d&limit=8")
        blist = (boi.get("result") or {}).get("list") or []
        if len(blist) >= 2:
            oi_7d_now += float(blist[0]["openInterest"])
            oi_7d_ago += float(blist[-1]["openInterest"])
    except Exception as exc:
        errors.append(f"{prefix}_bybit_futures: {exc}")

    try:
        ooi = fetch_json(f"https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId={okx_id}")
        ofund = fetch_json(f"https://www.okx.com/api/v5/public/funding-rate?instId={okx_id}")
        okx_oi = float((ooi.get("data") or [{}])[0]["oiCcy"])
        okx_fund_8h = float((ofund.get("data") or [{}])[0]["fundingRate"]) * 100.0
        exchanges_oi["okx"] = round(okx_oi, 1)
        w_fund_num += okx_oi * okx_fund_8h
        w_fund_den += okx_oi
    except Exception as exc:
        errors.append(f"{prefix}_okx_futures: {exc}")

    if exchanges_oi:
        agg_oi = sum(exchanges_oi.values())
        ref_px = out.get("mark_price")
        out["exchanges_oi_coin"] = exchanges_oi
        out["agg_oi_coin"] = rnd(agg_oi, 1)
        out["agg_oi_btc"] = rnd(agg_oi, 1)
        if ref_px:
            out["agg_oi_usd"] = rnd(agg_oi * ref_px, 0)
        if w_fund_den > 0:
            agg_f = w_fund_num / w_fund_den
            out["agg_funding_8h_pct"] = rnd(agg_f, 4)
            out["agg_funding_ann_pct"] = rnd(agg_f * 3.0 * 365.0, 2)
        if oi_7d_ago > 0:
            out["agg_oi_btc_7d_pct"] = rnd(pct_change(oi_7d_now, oi_7d_ago), 2)

    out.update(compute_deribit_derivatives(symbol, now_utc, errors))
    return out


def fetch_stablecoins(errors: list[str]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    try:
        payload = fetch_json("https://stablecoins.llama.fi/stablecoins?includePrices=false", timeout=20)
        assets = payload.get("peggedAssets") or []
        tot_cur = tot_1d = tot_7d = tot_30d = 0.0
        by_sym: dict[str, dict[str, float]] = {}

        for a in assets:
            cur = float((a.get("circulating") or {}).get("peggedUSD") or 0.0)
            if cur <= 0:
                continue
            p1 = float((a.get("circulatingPrevDay") or {}).get("peggedUSD") or cur)
            p7 = float((a.get("circulatingPrevWeek") or {}).get("peggedUSD") or cur)
            p30 = float((a.get("circulatingPrevMonth") or {}).get("peggedUSD") or cur)
            tot_cur += cur
            tot_1d += p1
            tot_7d += p7
            tot_30d += p30

            sym = str(a.get("symbol") or "").upper()
            if sym in ("USDT", "USDC") and sym not in by_sym:
                by_sym[sym] = {"mcap": cur, "d7": cur - p7, "d30": cur - p30}

        if tot_cur > 0:
            out = {
                "mcap_usd": rnd(tot_cur, 0),
                "change_1d_usd": rnd(tot_cur - tot_1d, 0),
                "change_7d_usd": rnd(tot_cur - tot_7d, 0),
                "change_30d_usd": rnd(tot_cur - tot_30d, 0),
            }
            for sym in ("USDT", "USDC"):
                if sym in by_sym:
                    k = sym.lower()
                    out[f"{k}_mcap_usd"] = rnd(by_sym[sym]["mcap"], 0)
                    out[f"{k}_change_7d_usd"] = rnd(by_sym[sym]["d7"], 0)
                    out[f"{k}_change_30d_usd"] = rnd(by_sym[sym]["d30"], 0)
    except Exception as exc:
        errors.append(f"defillama_stablecoins: {exc}")
    return out


def fetch_btc_etf_flows() -> dict[str, Any]:
    return parse_farside_etf_html(fetch_text("https://farside.co.uk/bitcoin-etf-flow-all-data/", timeout=15, ua=BROWSER_UA), "IBIT")


def fetch_eth_etf_flows() -> dict[str, Any]:
    return parse_farside_etf_html(fetch_text("https://farside.co.uk/ethereum-etf-flow-all-data/", timeout=15, ua=BROWSER_UA), "ETHA")


def fetch_fear_greed(errors: list[str]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    try:
        data = fetch_json("https://api.alternative.me/fng/?limit=8").get("data", [])
        if data:
            cur_val = int(data[0]["value"])
            prev_7d = int(data[-1]["value"]) if len(data) >= 2 else cur_val
            out = {"value": cur_val, "classification": data[0].get("value_classification", ""), "change_7d": cur_val - prev_7d}
    except Exception as exc:
        errors.append(f"alternative_fng: {exc}")
    return out


def fetch_btc_onchain_raw() -> dict[str, Any]:
    out: dict[str, Any] = {}
    try:
        cm = fetch_json(
            "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMVRVCur&frequency=1d&page_size=5",
            timeout=10,
            ua=BROWSER_UA,
        )
        rows = cm.get("data") or []
        if rows:
            out["mvrv_cm"] = rnd(float(rows[-1]["CapMVRVCur"]), 3)
            out["mvrv_cm_date"] = str(rows[-1].get("time", ""))[:10]
    except Exception:
        pass

    for key, url, field in (
        ("realized_price", "https://bitcoin-data.com/v1/realized-price/last", "realizedPrice"),
        ("sth_realized_price", "https://bitcoin-data.com/v1/sth-realized-price/last", "sthRealizedPrice"),
        ("sopr", "https://bitcoin-data.com/v1/sopr/last", "sopr"),
        ("nupl", "https://bitcoin-data.com/v1/nupl/last", "nupl"),
    ):
        try:
            d = fetch_json(url, timeout=10, ua=BROWSER_UA)
            if field in d and d[field] is not None:
                out[key] = rnd(float(d[field]), 2 if "price" in key else 4)
                if "d" in d and "onchain_date" not in out:
                    out["onchain_date"] = d["d"]
        except Exception:
            pass

    try:
        bh = fetch_json("https://api.blockchain.info/charts/hash-rate?timespan=90days&format=json", timeout=10, ua=BROWSER_UA)
        vals = [float(p["y"]) / 1e6 for p in (bh.get("values") or []) if p.get("y")]
        if len(vals) >= 65:
            ma30, ma60 = sma(vals, 30), sma(vals, 60)
            p14_30, p14_60 = sma(vals[:-14], 30), sma(vals[:-14], 60)
            out["hashrate_30d_ehs"] = rnd(ma30, 1)
            out["hashrate_60d_ehs"] = rnd(ma60, 1)
            if ma30 is not None and ma60 is not None:
                if ma30 < ma60:
                    out["hash_ribbons_state"] = "CAPITULATION"
                elif p14_30 is not None and p14_60 is not None and p14_30 < p14_60:
                    out["hash_ribbons_state"] = "RECOVERY"
                else:
                    out["hash_ribbons_state"] = "HEALTHY"
    except Exception:
        pass

    if not out:
        raise RuntimeError("all BTC onchain endpoints failed")
    return out


def fetch_eth_onchain_raw() -> dict[str, Any]:
    out: dict[str, Any] = {}
    try:
        cm = fetch_json(
            "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=eth&metrics=CapMVRVCur&frequency=1d&page_size=5",
            timeout=10,
            ua=BROWSER_UA,
        )
        rows = cm.get("data") or []
        if rows:
            out["mvrv_cm"] = rnd(float(rows[-1]["CapMVRVCur"]), 3)
            out["mvrv"] = out["mvrv_cm"]
            out["mvrv_cm_date"] = str(rows[-1].get("time", ""))[:10]
    except Exception:
        pass

    try:
        tvl_rows = fetch_json("https://api.llama.fi/v2/historicalChainTvl/Ethereum", timeout=12, ua=BROWSER_UA)
        tvls = [float(r["tvl"]) for r in tvl_rows if r.get("tvl")]
        if tvls:
            cur = tvls[-1]
            out["tvl_usd"] = rnd(cur, 0)
            out["tvl_7d_pct"] = rnd(pct_change(cur, tvls[-8] if len(tvls) >= 8 else None), 2)
            out["tvl_30d_pct"] = rnd(pct_change(cur, tvls[-31] if len(tvls) >= 31 else None), 2)
    except Exception:
        pass

    if not out:
        raise RuntimeError("all ETH onchain endpoints failed")
    return out


def parse_fred_csv(csv_text: str) -> list[tuple[str, float]]:
    rows: list[tuple[str, float]] = []
    for line in csv_text.splitlines()[1:]:
        parts = line.split(",")
        if len(parts) != 2:
            continue
        dt_str, val_str = parts[0].strip(), parts[1].strip()
        if not val_str or val_str == ".":
            continue
        try:
            rows.append((dt_str, float(val_str)))
        except ValueError:
            continue
    return rows


def compute_us_net_liquidity_billions(
    walcl_m: list[tuple[str, float]],
    wtregen_m: list[tuple[str, float]],
    rrp_b: list[tuple[str, float]],
) -> dict[str, Any]:
    if not walcl_m or not wtregen_m or not rrp_b:
        return {}
    tga_map = dict(wtregen_m)
    rrp_dates = [d for d, _ in rrp_b]
    rrp_vals = [v for _, v in rrp_b]

    def latest_on_or_before(target_date: str) -> float | None:
        for i in range(len(rrp_dates) - 1, -1, -1):
            if rrp_dates[i] <= target_date:
                return rrp_vals[i]
        return None

    series: list[tuple[str, float]] = []
    for dt_str, w_val in walcl_m[-20:]:
        t_val = tga_map.get(dt_str)
        r_val = latest_on_or_before(dt_str)
        if t_val is not None and r_val is not None:
            series.append((dt_str, (w_val / 1000.0) - (t_val / 1000.0) - r_val))

    if not series:
        return {}
    cur_dt, cur_b = series[-1]
    return {
        "us_net_liq_b": rnd(cur_b, 1),
        "us_net_liq_4w_b": rnd(cur_b - series[-5][1], 1) if len(series) >= 5 else None,
        "us_net_liq_12w_b": rnd(cur_b - series[-13][1], 1) if len(series) >= 13 else None,
        "us_net_liq_date": cur_dt,
    }


def fetch_fred_macro_raw() -> dict[str, Any]:
    out: dict[str, Any] = {}
    parsed: dict[str, list[tuple[str, float]]] = {}
    for sid in ("WALCL", "WTREGEN", "RRPONTSYD", "DFII10", "BAMLH0A0HYM2"):
        try:
            rows = parse_fred_csv(fetch_text(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}", timeout=12))
            if rows:
                parsed[sid] = rows
        except Exception:
            pass

    if all(k in parsed for k in ("WALCL", "WTREGEN", "RRPONTSYD")):
        out.update(compute_us_net_liquidity_billions(parsed["WALCL"], parsed["WTREGEN"], parsed["RRPONTSYD"]))
    if "DFII10" in parsed:
        ry = parsed["DFII10"]
        prev20 = ry[-21][1] if len(ry) >= 21 else ry[0][1]
        out["real_yield_10y"] = rnd(ry[-1][1], 2)
        out["real_yield_20d_bps"] = rnd((ry[-1][1] - prev20) * 100.0, 1)
    if "BAMLH0A0HYM2" in parsed:
        hy = parsed["BAMLH0A0HYM2"]
        prev20 = hy[-21][1] if len(hy) >= 21 else hy[0][1]
        out["hy_spread_pct"] = rnd(hy[-1][1], 2)
        out["hy_spread_20d_bps"] = rnd((hy[-1][1] - prev20) * 100.0, 1)

    if not out:
        raise RuntimeError("FRED endpoints unavailable")
    return out


def fetch_yahoo_macro(errors: list[str]) -> dict[str, Any]:
    symbols = {
        "us10y": "%5ETNX",
        "dxy": "DX-Y.NYB",
        "qqq": "QQQ",
        "spx": "%5EGSPC",
        "vix": "%5EVIX",
        "usdjpy": "JPY=X",
        "hyg": "HYG",
        "ief": "IEF",
        "gold": "GC=F",
    }
    out: dict[str, Any] = {}
    raw_series: dict[str, list[float]] = {}
    for key, sym in symbols.items():
        try:
            payload = fetch_json(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range=2mo&interval=1d", timeout=12)
            raw_closes = payload["chart"]["result"][0]["indicators"]["quote"][0].get("close", [])
            closes = [float(c) for c in raw_closes if c is not None]
            if closes:
                raw_series[key] = closes
                cur = closes[-1]
                p1 = closes[-2] if len(closes) >= 2 else None
                p5 = closes[-6] if len(closes) >= 6 else None
                p20 = closes[-21] if len(closes) >= 21 else None
                item: dict[str, Any] = {
                    "value": rnd(cur, 3 if key == "us10y" else 2),
                    "change_1d_pct": rnd(pct_change(cur, p1), 2),
                    "change_5d_pct": rnd(pct_change(cur, p5), 2),
                }
                if key == "us10y":
                    item["change_1d_bps"] = rnd((cur - p1) * 100.0, 1) if p1 is not None else None
                    item["change_5d_bps"] = rnd((cur - p5) * 100.0, 1) if p5 is not None else None
                    item["change_20d_bps"] = rnd((cur - p20) * 100.0, 1) if p20 is not None else None
                if key not in ("hyg", "ief"):
                    out[key] = item
        except Exception as exc:
            errors.append(f"yahoo_{key}: {exc}")

    if "hyg" in raw_series and "ief" in raw_series:
        n = min(len(raw_series["hyg"]), len(raw_series["ief"]))
        ratios = [raw_series["hyg"][-n + i] / raw_series["ief"][-n + i] for i in range(n) if raw_series["ief"][-n + i] > 0]
        if ratios:
            out["hyg_ief_ratio"] = {
                "value": rnd(ratios[-1], 4),
                "change_5d_pct": rnd(pct_change(ratios[-1], ratios[-6] if len(ratios) >= 6 else None), 2),
                "change_20d_pct": rnd(pct_change(ratios[-1], ratios[-21] if len(ratios) >= 21 else None), 2),
            }
    return out


def score_asset(
    symbol: str,
    spot: dict[str, Any],
    futures: dict[str, Any],
    stablecoins: dict[str, Any],
    fng: dict[str, Any],
    macro: dict[str, Any],
    etf: dict[str, Any],
    onchain: dict[str, Any],
) -> dict[str, Any]:
    """Dual-axis scoring (7-pillar Trend/Risk + Contrarian Stretch/Reversal) calibrated per asset."""
    is_eth = symbol == "ETH"
    flags: list[str] = []
    pillars: dict[str, str] = {}

    price = spot.get("price")
    ma200d, ma200w, ema50w = spot.get("ma200d"), spot.get("ma200w"), spot.get("ema50w")
    mayer, pi_ratio = spot.get("mayer_multiple"), spot.get("pi_cycle_ratio")
    rsi14d, rsi14w = spot.get("rsi14d"), spot.get("rsi14w")
    vol_ratio = spot.get("spot_vol_ratio")
    chg_24h, chg_7d, dd_90d = spot.get("change_24h_pct"), spot.get("change_7d_pct"), spot.get("drawdown_90d_pct")
    cb_prem_24h, cb_prem_7d = spot.get("coinbase_premium_24h_pct"), spot.get("coinbase_premium_7d_pct")
    spot_cvd_7d, taker_ratio_24h = spot.get("spot_cvd_7d_usd"), spot.get("spot_taker_buy_ratio_24h")
    bb_width = spot.get("bb_width_20d_pct")

    mvrv, sth_mvrv, sth_rp = onchain.get("mvrv"), onchain.get("sth_mvrv"), onchain.get("sth_realized_price")
    sopr, nupl, hr_state = onchain.get("sopr"), onchain.get("nupl"), onchain.get("hash_ribbons_state")
    tvl_30d = onchain.get("tvl_30d_pct")

    qqq_1d = (macro.get("qqq") or {}).get("change_1d_pct")
    qqq_5d = (macro.get("qqq") or {}).get("change_5d_pct")
    rel_1d = rnd(chg_24h - qqq_1d, 2) if (chg_24h is not None and qqq_1d is not None) else None
    rel_5d = rnd(chg_7d - qqq_5d, 2) if (chg_7d is not None and qqq_5d is not None) else None

    # 1. Cycle Structure
    below_200d = below_50w = False
    if price is None:
        pillars["cycle"] = "UNKNOWN"
    else:
        below_200d = ma200d is not None and price < ma200d
        below_200w = ma200w is not None and price < ma200w
        below_50w = ema50w is not None and price < ema50w
        below_sth = sth_mvrv is not None and sth_mvrv < 1.0
        overheated = (mayer is not None and mayer >= 2.2) or (pi_ratio is not None and pi_ratio >= 0.95) or (rsi14w is not None and rsi14w >= 82)
        if below_200w or (below_200d and below_50w) or (below_200d and sth_mvrv is not None and sth_mvrv < 0.90):
            pillars["cycle"] = "RED"
            if below_200w:
                flags.append(f"{symbol} dưới MA200W (${ma200w:,.0f})")
            if below_200d:
                flags.append(f"{symbol} dưới MA200D (${ma200d:,.0f})")
        elif below_200d or below_50w or below_sth:
            pillars["cycle"] = "YELLOW"
            flags.append(f"{symbol} dưới giá vốn STH (${sth_rp:,.0f})" if (below_sth and sth_rp) else f"{symbol} mất hỗ trợ trung hạn (MA200D/EMA50W)")
        elif overheated:
            pillars["cycle"] = "YELLOW"
            flags.append(f"Chu kỳ quá nóng (Mayer {mayer}, RSI14W {rsi14w})")
        else:
            pillars["cycle"] = "GREEN"

    # 2. Derivatives (Multi-ex, two-sided)
    funding = futures.get("agg_funding_8h_pct")
    if funding is None:
        funding = futures.get("funding_rate_8h_pct")
    oi_7d = futures.get("agg_oi_btc_7d_pct")
    if oi_7d is None:
        oi_7d = futures.get("oi_btc_7d_pct")
    retail_ls, ls_div = futures.get("retail_ls_ratio"), futures.get("ls_divergence")
    q_basis, opt_skew = futures.get("quarterly_basis_ann_pct"), futures.get("options_skew_30d_pct")

    if all(v is None for v in (funding, retail_ls, oi_7d, q_basis)):
        pillars["derivatives"] = "UNKNOWN"
    else:
        deriv_risk = 0
        us_selling = (cb_prem_24h is not None and cb_prem_24h <= -0.05) or ((etf.get("flow_5d_usd") or 0) < 0)
        weak_struct = below_200d or below_50w or (chg_7d or 0) < -3.0
        if retail_ls is not None and retail_ls >= 2.45:
            deriv_risk += 2 if (us_selling or weak_struct) else 1
            flags.append(f"Retail Long quá dày (L/S {retail_ls}, {futures.get('retail_long_pct')}% Long) — rủi ro quét thanh lý")
        elif (retail_ls is not None and retail_ls >= 2.15 and us_selling) or (ls_div is not None and ls_div >= 0.80 and (us_selling or (chg_7d or 0) < -3.0)):
            deriv_risk += 1
            flags.append(f"Phân kỳ Retail vs Top Trader (+{ls_div:.2f})" if (ls_div is not None and ls_div >= 0.80) else f"Retail nghiêng Long (L/S {retail_ls})")
        if oi_7d is not None and oi_7d > -3.0 and (chg_7d or 0) < -8:
            deriv_risk += 1
            flags.append(f"Giá giảm mạnh nhưng OI chưa xả ({oi_7d:+.1f}% 7D)")
        if (funding is not None and funding >= 0.04) or (q_basis is not None and q_basis >= 20.0):
            deriv_risk += 2 if (oi_7d is not None and oi_7d >= 10.0) else 1
            flags.append(f"Đòn bẩy Long quá nóng (Fund {funding:+.4f}%)" if funding is not None else f"Quarterly Basis nóng ({q_basis}%)")
        elif funding is not None and funding <= -0.02:
            deriv_risk += 1
            flags.append(f"Funding 8h âm cực đoan ({funding:+.4f}%)")
        elif q_basis is not None and q_basis < 0.0:
            deriv_risk += 1
            flags.append(f"Futures backwardation ({q_basis:+.1f}% ann)")
        pillars["derivatives"] = "RED" if deriv_risk >= 2 else ("YELLOW" if deriv_risk == 1 else "GREEN")

    # 3. ETF & Fresh Liquidity (calibrated thresholds for BTC vs ETH)
    st_30d, st_7d, usdc_30d = stablecoins.get("change_30d_usd"), stablecoins.get("change_7d_usd"), stablecoins.get("usdc_change_30d_usd")
    etf_5d, etf_20d = etf.get("flow_5d_usd"), etf.get("flow_20d_usd")
    net_liq_4w = macro.get("us_net_liq_4w_b")
    etf_5d_red = -250e6 if is_eth else -1.0e9
    etf_20d_red = -700e6 if is_eth else -2.5e9
    etf_5d_yel = -80e6 if is_eth else -300e6

    if all(v is None for v in (st_30d, st_7d, etf_5d, etf_20d, net_liq_4w)):
        pillars["liquidity"] = "UNKNOWN"
    else:
        liq_red = liq_yel = False
        if etf_5d is not None and etf_5d <= etf_5d_red:
            liq_red = True
            flags.append(f"{symbol} ETF xả mạnh 5D ({etf_5d / 1e6:+.0f}M)" if is_eth else f"Spot ETF xả mạnh 5D ({etf_5d / 1e9:+.2f}B)")
        elif etf_20d is not None and etf_20d <= etf_20d_red:
            liq_red = True
            flags.append(f"{symbol} ETF rút ròng 20D ({etf_20d / 1e6:+.0f}M)" if is_eth else f"Spot ETF rút ròng 20D ({etf_20d / 1e9:+.2f}B)")
        elif etf_5d is not None and etf_5d <= etf_5d_yel:
            liq_yel = True

        if st_30d is not None and st_30d <= -5e9:
            liq_red = True
            flags.append(f"Stablecoin rút mạnh 30D ({st_30d / 1e9:+.2f}B)")
        elif (st_30d is not None and st_30d < 0) or (st_7d is not None and st_7d <= -2e9) or (usdc_30d is not None and usdc_30d <= -2e9):
            liq_yel = True

        if net_liq_4w is not None and net_liq_4w <= -250.0 and (st_30d or 0) < 0:
            liq_red = True
            flags.append(f"Thanh khoản ròng Mỹ co mạnh 4W ({net_liq_4w:+.0f}B)")
        elif net_liq_4w is not None and net_liq_4w <= -150.0:
            liq_yel = True

        pillars["liquidity"] = "RED" if liq_red else ("YELLOW" if liq_yel else "GREEN")

    # 4. US Macro & Credit
    us10y_obj = macro.get("us10y") or {}
    us10y, us10y_5d_bps, us10y_20d_bps = us10y_obj.get("value"), us10y_obj.get("change_5d_bps"), us10y_obj.get("change_20d_bps")
    dxy_obj = macro.get("dxy") or {}
    dxy_val, dxy_5d = dxy_obj.get("value"), dxy_obj.get("change_5d_pct")
    jpy_5d = (macro.get("usdjpy") or {}).get("change_5d_pct")
    hyg_ief_5d = (macro.get("hyg_ief_ratio") or {}).get("change_5d_pct")
    hy_spread, hy_20d_bps, real_y = macro.get("hy_spread_pct"), macro.get("hy_spread_20d_bps"), macro.get("real_yield_10y")

    if all(v is None for v in (us10y, dxy_val, hy_spread, hyg_ief_5d)):
        pillars["macro"] = "UNKNOWN"
    else:
        macro_risk = 0
        if (us10y is not None and us10y >= 4.75) or (us10y_5d_bps is not None and us10y_5d_bps >= 25.0) or (us10y_20d_bps is not None and us10y_20d_bps >= 45.0):
            macro_risk += 2
            flags.append(f"US10Y cao nguy hiểm ({us10y:.3f}%)" if (us10y is not None and us10y >= 4.75) else f"Sốc lợi suất US10Y ({us10y_5d_bps:+.0f}bps 5D)")
        elif (us10y is not None and us10y >= 4.40) or (us10y_5d_bps is not None and us10y_5d_bps >= 15.0):
            macro_risk += 1
        if (dxy_val is not None and dxy_val >= 106.0) or (dxy_5d is not None and dxy_5d >= 1.5):
            macro_risk += 1
            flags.append(f"DXY tăng mạnh ({dxy_val})")
        if (hy_spread is not None and hy_spread >= 4.5) or (hy_20d_bps is not None and hy_20d_bps >= 60.0) or (hyg_ief_5d is not None and hyg_ief_5d <= -1.5):
            macro_risk += 2
            flags.append("Rủi ro tín dụng (HY Spread giãn mạnh)")
        if real_y is not None and real_y >= 2.25:
            macro_risk += 1
        if jpy_5d is not None and jpy_5d <= -3.0:
            macro_risk += 1
            flags.append(f"USD/JPY giảm sốc ({jpy_5d:+.1f}% 5D)")
        pillars["macro"] = "RED" if macro_risk >= 2 else ("YELLOW" if macro_risk == 1 else "GREEN")

    # 5. Equities, VIX & Relative Divergence
    spx_5d = (macro.get("spx") or {}).get("change_5d_pct")
    vix = (macro.get("vix") or {}).get("value")
    if all(v is None for v in (qqq_1d, qqq_5d, spx_5d, vix)):
        pillars["equities"] = "UNKNOWN"
    elif (qqq_1d is not None and qqq_1d <= -2.5) or (qqq_5d is not None and qqq_5d <= -5.0) or (spx_5d is not None and spx_5d <= -4.0) or (vix is not None and vix >= 30.0):
        pillars["equities"] = "RED"
        flags.append(f"VIX hoảng loạn ({vix:.1f})" if (vix is not None and vix >= 30.0) else f"QQQ bán tháo (1D {qqq_1d:+.2f}%)")
    else:
        neg_div = (qqq_1d is not None and chg_24h is not None and qqq_1d >= 1.5 and chg_24h <= -0.5) or (qqq_5d is not None and rel_5d is not None and qqq_5d >= 2.0 and rel_5d <= -6.0)
        if (qqq_1d is not None and qqq_1d <= -1.2) or (qqq_5d is not None and qqq_5d <= -2.5) or (vix is not None and vix >= 22.0) or neg_div:
            pillars["equities"] = "YELLOW"
            if vix is not None and vix >= 25.0:
                flags.append(f"VIX tăng cao ({vix:.1f})")
            if neg_div:
                flags.append(f"{symbol} phân kỳ yếu vs QQQ (QQQ {qqq_1d:+.2f}%, {symbol} {chg_24h:+.2f}%)" if (qqq_1d is not None and chg_24h is not None) else f"{symbol} phân kỳ yếu vs QQQ")
        else:
            pillars["equities"] = "GREEN"

    # 6. Spot Flow & US Institutional Bid
    cvd_red = -150e6 if is_eth else -300e6
    cvd_yel = -100e6 if is_eth else -250e6
    sustained_us_dump = (cb_prem_24h is not None and cb_prem_24h <= -0.10 and cb_prem_7d is not None and cb_prem_7d <= -0.08)
    if all(v is None for v in (cb_prem_24h, spot_cvd_7d, vol_ratio, taker_ratio_24h)):
        pillars["spot_flow"] = "UNKNOWN"
    elif (vol_ratio is not None and vol_ratio >= 1.8 and (chg_24h or 0) <= -5.0) or (cb_prem_24h is not None and cb_prem_24h <= -0.08 and (spot_cvd_7d or 0) <= cvd_red and (chg_7d or 0) < -3.0) or sustained_us_dump:
        pillars["spot_flow"] = "RED"
        if sustained_us_dump:
            flags.append(f"Coinbase Prem âm sâu ({cb_prem_24h:+.3f}%, 7D {cb_prem_7d:+.3f}%) — Mỹ xả Spot")
        elif cb_prem_24h is not None and cb_prem_24h <= -0.08:
            flags.append(f"Coinbase Prem âm sâu ({cb_prem_24h:+.3f}%) - Mỹ xả Spot")
        else:
            flags.append(f"Bán tháo Spot mạnh (Vol {vol_ratio}x)")
    elif (cb_prem_24h is not None and cb_prem_24h <= -0.05) or (taker_ratio_24h is not None and taker_ratio_24h <= 0.46) or (spot_cvd_7d is not None and spot_cvd_7d <= cvd_yel):
        pillars["spot_flow"] = "YELLOW"
        if cb_prem_24h is not None and cb_prem_24h <= -0.05:
            flags.append(f"Cầu Spot Mỹ yếu (CB Prem {cb_prem_24h:+.3f}%)")
    else:
        pillars["spot_flow"] = "GREEN"

    # 7. On-Chain Valuation & Fundamentals
    if is_eth:
        if all(v is None for v in (mvrv, tvl_30d)):
            pillars["onchain"] = "UNKNOWN"
        elif (mvrv is not None and mvrv >= 2.6) or (tvl_30d is not None and tvl_30d <= -15.0):
            pillars["onchain"] = "RED"
            flags.append(f"ETH TVL rút mạnh 30D ({tvl_30d:+.1f}%)" if (tvl_30d is not None and tvl_30d <= -15.0) else f"ETH MVRV quá nóng ({mvrv:.2f})")
        elif (tvl_30d is not None and tvl_30d <= -7.0) or (mvrv is not None and (mvrv < 0.95 or mvrv >= 2.1)):
            pillars["onchain"] = "YELLOW"
            if mvrv is not None and mvrv < 0.95:
                flags.append(f"ETH MVRV dưới giá vốn mạng ({mvrv:.2f})")
        else:
            pillars["onchain"] = "GREEN"
    else:
        if all(v is None for v in (mvrv, sth_mvrv, sopr, hr_state)):
            pillars["onchain"] = "UNKNOWN"
        elif (sth_mvrv is not None and sth_mvrv < 0.85 and (sopr is None or sopr < 1.0)) or (mvrv is not None and mvrv >= 3.0) or (nupl is not None and nupl >= 0.70):
            pillars["onchain"] = "RED"
            flags.append(f"On-chain quá nóng (MVRV {mvrv:.2f})" if (mvrv is not None and mvrv >= 3.0) else f"STH lỗ nặng (STH-MVRV {sth_mvrv:.2f}, SOPR {sopr})")
        elif (sth_mvrv is not None and sth_mvrv < 1.0) or hr_state == "CAPITULATION" or (mvrv is not None and mvrv >= 2.3):
            pillars["onchain"] = "YELLOW"
            if hr_state == "CAPITULATION":
                flags.append("Hash Ribbons: Thợ đào đang đầu hàng")
        else:
            pillars["onchain"] = "GREEN"

    pillars["sentiment"] = pillars["spot_flow"]

    core_keys = ("cycle", "derivatives", "liquidity", "macro", "equities", "spot_flow", "onchain")
    red_count = sum(1 for k in core_keys if pillars[k] == "RED")
    yellow_count = sum(1 for k in core_keys if pillars[k] == "YELLOW")
    if price is None:
        overall = "UNKNOWN"
    elif red_count >= 2 or (pillars["cycle"] == "RED" and (red_count + yellow_count) >= 3):
        overall = "RED"
    elif red_count == 1 or yellow_count >= 3:
        overall = "YELLOW"
    else:
        overall = "GREEN"

    sq_thr = 22.0 if is_eth else 18.0
    if overall == "RED" and bb_width is not None and bb_width < sq_thr:
        flags.append(f"Nén biến động mạnh (BB Width {bb_width:.1f}%) giữa dòng tiền âm — rủi ro gãy nền")

    # Axis 2: Stretch / Reversal Meter (-100 .. +100)
    rev_score = 0
    rev_signals: list[str] = []
    fng_val = fng.get("value")
    if fng_val is not None:
        if fng_val <= 15:
            rev_score -= 25
            rev_signals.append(f"F&G cực sợ ({fng_val})")
        elif fng_val <= 25:
            rev_score -= 15
        elif fng_val >= 82:
            rev_score += 25
            rev_signals.append(f"F&G cực tham ({fng_val})")
        elif fng_val >= 72:
            rev_score += 15

    if rsi14d is not None:
        if rsi14d <= 25:
            rev_score -= 20
            rev_signals.append(f"RSI(14)D quá bán sâu ({rsi14d})")
        elif rsi14d <= 32:
            rev_score -= 10
        elif rsi14d >= 78:
            rev_score += 20
            rev_signals.append(f"RSI(14)D quá mua ({rsi14d})")
        elif rsi14d >= 70:
            rev_score += 10

    if rsi14w is not None:
        if rsi14w <= 38:
            rev_score -= 15
            rev_signals.append(f"RSI(14)W vùng đáy ({rsi14w})")
        elif rsi14w >= 78:
            rev_score += 15
            rev_signals.append(f"RSI(14)W vùng đỉnh ({rsi14w})")

    if mvrv is not None:
        mv_low = 0.90 if is_eth else 1.00
        mv_cheap = 1.10 if is_eth else 1.20
        mv_high = 2.40 if is_eth else 2.80
        if mvrv <= mv_low:
            rev_score -= 20
            rev_signals.append(f"MVRV vùng giá trị đáy ({mvrv:.2f})")
        elif mvrv <= mv_cheap:
            rev_score -= 10
            rev_signals.append(f"MVRV thấp ({mvrv:.2f})")
        elif mvrv >= mv_high:
            rev_score += 20
            rev_signals.append(f"MVRV vùng phân phối ({mvrv:.2f})")

    if sth_mvrv is not None and sth_mvrv <= 0.85:
        rev_score -= 15
        rev_signals.append(f"STH lỗ sâu ({(sth_mvrv - 1.0) * 100:.0f}%)")
    if mayer is not None and mayer >= 2.2:
        rev_score += 15
        rev_signals.append(f"Mayer Multiple cao ({mayer:.2f})")
    if pi_ratio is not None and pi_ratio >= 0.95:
        rev_score += 15
        rev_signals.append(f"Pi Cycle gần giao cắt ({pi_ratio:.3f})")

    if funding is not None:
        if funding <= -0.01:
            rev_score -= 15
            rev_signals.append(f"Short đông (Fund {funding:+.4f}%)")
        elif funding >= 0.04:
            rev_score += 15
            rev_signals.append(f"Long quá đông (Fund {funding:+.4f}%)")
    if q_basis is not None and q_basis >= 20.0:
        rev_score += 10
    if opt_skew is not None:
        if opt_skew <= -6.0:
            rev_score -= 10
            rev_signals.append(f"Options Put Skew cao ({opt_skew:+.1f}%)")
        elif opt_skew >= 6.0:
            rev_score += 10
            rev_signals.append(f"Options Call FOMO ({opt_skew:+.1f}%)")
    if hr_state == "RECOVERY":
        rev_score -= 10
        rev_signals.append("Hash Ribbons xác nhận hồi phục")
    if cb_prem_24h is not None and cb_prem_24h >= 0.03 and (dd_90d or 0) <= -20.0:
        rev_score -= 10
        rev_signals.append(f"Mỹ hấp thụ vùng đáy (CB {cb_prem_24h:+.3f}%)")

    rev_score = max(-100, min(100, rev_score))
    if price is None:
        rev_zone = "UNKNOWN"
    elif rev_score <= -55:
        rev_zone = "CAPITULATION"
    elif rev_score <= -25:
        rev_zone = "OVERSOLD"
    elif rev_score >= 55:
        rev_zone = "EUPHORIA"
    elif rev_score >= 25:
        rev_zone = "OVERHEATED"
    else:
        rev_zone = "NEUTRAL"

    return {
        "symbol": symbol,
        "status": overall,
        "reversal": {"score": rev_score, "zone": rev_zone, "signals": rev_signals},
        "pillars": pillars,
        "flags": flags,
        "rel_qqq_1d_pct": rel_1d,
        "rel_qqq_5d_pct": rel_5d,
    }


def compute_spot_suggestion(symbol: str, asset: dict[str, Any], shared: dict[str, Any]) -> dict[str, Any]:
    """Deterministic bilingual Spot action guidance (DCA Buy / Heavy Accumulate / Wait / Thin Rally / DCA Sell / Take Profit)."""
    is_eth = symbol == "ETH"
    status = asset.get("status", "UNKNOWN")
    rev = asset.get("reversal") or {}
    rev_zone = rev.get("zone", "UNKNOWN")
    rev_score = rev.get("score", 0)
    spot = asset.get("spot") or {}
    fut = asset.get("futures") or {}
    etf = asset.get("etf") or {}
    onchain = asset.get("onchain") or {}
    fng_val = (shared.get("fear_greed") or {}).get("value")

    chg_24h = spot.get("change_24h_pct") or 0.0
    chg_7d = spot.get("change_7d_pct") or 0.0
    cb_24h = spot.get("coinbase_premium_24h_pct")
    cvd_24h = spot.get("spot_cvd_24h_usd")
    cvd_7d = spot.get("spot_cvd_7d_usd")
    vol_ratio = spot.get("spot_vol_ratio")
    rsi14d = spot.get("rsi14d")
    mayer = spot.get("mayer_multiple")
    mvrv = onchain.get("mvrv")
    hr_state = onchain.get("hash_ribbons_state")
    etf_1d = etf.get("flow_1d_usd")
    etf_5d = etf.get("flow_5d_usd")
    fund = fut.get("agg_funding_8h_pct")
    if fund is None:
        fund = fut.get("funding_rate_8h_pct")

    etf_dump_thr = -150e6 if is_eth else -500e6
    mvrv_hot = 2.4 if is_eth else 2.8
    mvrv_cheap = 0.95 if is_eth else 1.05

    # 1. Peak Euphoria -> Strong Take Profit
    if rev_zone == "EUPHORIA" or (mvrv is not None and mvrv >= mvrv_hot) or (mayer is not None and mayer >= 2.2) or (fng_val is not None and fng_val >= 82):
        return {
            "action_code": "TAKE_PROFIT_EUPHORIA",
            "tone": "sell",
            "label_vi": "Chốt lời mạnh / Tránh FOMO",
            "label_en": "Take Profit / Avoid FOMO",
            "allocation_vi": "Bán chốt lời dần 30–50% vị thế Spot, tuyệt đối không mua đuổi vùng đỉnh hưng phấn.",
            "allocation_en": "Scale out 30–50% of Spot exposure; avoid chasing euphoric breakouts.",
            "rationale_vi": f"Thị trường {symbol} ở trạng thái quá hưng phấn (Stretch {rev_score:+d}, MVRV {mvrv}, F&G {fng_val}). Rủi ro phân phối đỉnh và quét đòn bẩy Long rất cao.",
            "rationale_en": f"{symbol} is in extreme euphoria (Stretch {rev_score:+d}, MVRV {mvrv}, F&G {fng_val}). High distribution and long-flush risk.",
            "watch_vi": "Chỉ cân nhắc mua lại sau khi Funding hạ nhiệt <0.01% và giá chiết khấu >15–20%.",
            "watch_en": "Wait for funding reset <0.01% and a 15–20% pullback before re-entering.",
        }

    # 2. Overheated -> Gradual DCA Sell
    if rev_zone == "OVERHEATED" or (fund is not None and fund >= 0.035) or (rsi14d is not None and rsi14d >= 73):
        return {
            "action_code": "DCA_SELL",
            "tone": "caution",
            "label_vi": "Bắt đầu chốt lời bán từ từ",
            "label_en": "Gradual DCA Take-Profit",
            "allocation_vi": "Chia nhỏ bán 10–20% theo các nhịp kéo xanh, nâng điểm chặn lãi, hạn chế mở mua mới.",
            "allocation_en": "Trim 10–20% into rallies, tighten trailing stops, and avoid new FOMO buys.",
            "rationale_vi": f"{symbol} đang nóng (Stretch {rev_score:+d}, RSI14D {rsi14d}, Funding {fund}%). Tỷ lệ lợi nhuận/rủi ro ngắn hạn không còn hấp dẫn để mua mới.",
            "rationale_en": f"{symbol} is stretched (Stretch {rev_score:+d}, RSI14D {rsi14d}, Funding {fund}%). Risk/reward favors trimming over adding.",
            "watch_vi": "Nếu Coinbase Premium chuyển âm kèm ETF chậm lại, tăng tốc chốt lời.",
            "watch_en": "Accelerate profit-taking if Coinbase Premium flips negative alongside slowing ETF inflows.",
        }

    # 3. Thin / Weak Spot Rally Warning (Price up, but Spot/US/ETF bid is negative or thin!)
    price_rallying = chg_7d >= 3.0 or chg_24h >= 2.5
    thin_spot = (
        (cb_24h is not None and cb_24h <= -0.02)
        or (cvd_7d is not None and cvd_7d < -50e6)
        or (etf_5d is not None and etf_5d < 0)
        or (vol_ratio is not None and vol_ratio < 0.85)
    )
    if price_rallying and thin_spot and status != "GREEN":
        return {
            "action_code": "WAIT_THIN_RALLY",
            "tone": "caution",
            "label_vi": "Không mua đuổi — Lực mua Spot mỏng",
            "label_en": "Do Not Chase — Thin Spot Rally",
            "allocation_vi": "Đứng ngoài giữ tiền mặt, không FOMO nhịp tăng hiện tại vì dễ đảo chiều sập ngược.",
            "allocation_en": "Stay sidelined in cash; rally lacks Spot/ETF conviction and risks a sharp reversal.",
            "rationale_vi": f"Giá {symbol} đang hồi ({chg_24h:+.1f}% 24h, {chg_7d:+.1f}% 7D) nhưng cầu thật yếu (CB Prem {cb_24h}%, ETF 5D rút ròng / Vol {vol_ratio}x) — dấu hiệu kéo bằng đòn bẩy.",
            "rationale_en": f"{symbol} is bouncing ({chg_24h:+.1f}% 24h, {chg_7d:+.1f}% 7D) on weak spot demand (CB Prem {cb_24h}%, weak ETF/volume {vol_ratio}x) — high bull-trap risk.",
            "watch_vi": "Chỉ mua khi Spot Vol >1.2x, Spot CVD dương và Coinbase Premium quay lại dương.",
            "watch_en": "Wait for Spot Vol >1.2x, positive Spot CVD, and sustained positive Coinbase Premium.",
        }

    # 4. Confirmed Bottom -> Heavy Accumulation
    bottom_zone = rev_zone in ("CAPITULATION", "OVERSOLD") or (mvrv is not None and mvrv <= mvrv_cheap)
    us_absorbing = (cb_24h is not None and cb_24h >= 0.02) and (cvd_24h is None or cvd_24h > 0)
    flow_confirm = (etf_1d is not None and etf_1d >= 0) or (etf_5d is not None and etf_5d >= 0) or hr_state == "RECOVERY"
    if bottom_zone and us_absorbing and flow_confirm:
        return {
            "action_code": "HEAVY_ACCUMULATE",
            "tone": "strong_buy",
            "label_vi": "Vùng đáy xác nhận — Có thể gom mạnh",
            "label_en": "Confirmed Bottom — Heavy Accumulate",
            "allocation_vi": "Có thể giải ngân mạnh 25–40% lượng tiền mặt dự phòng cho vị thế Spot trung-dài hạn.",
            "allocation_en": "Deploy 25–40% of dry powder into core medium/long-term Spot holdings.",
            "rationale_vi": f"{symbol} ở vùng quá bán/giá trị sâu (Stretch {rev_score:+d}, MVRV {mvrv}) ĐỒNG THỜI dòng tiền thật đang hấp thụ (CB Prem {cb_24h:+.3f}%, ETF/Hash Ribbons tích cực).",
            "rationale_en": f"{symbol} is deeply oversold (Stretch {rev_score:+d}, MVRV {mvrv}) WITH confirmed institutional absorption (CB Prem {cb_24h:+.3f}%, improving ETF/on-chain).",
            "watch_vi": "Giữ phần tiền còn lại phòng quét râu retest đáy lần 2.",
            "watch_en": "Keep remaining cash reserve for a potential secondary retest.",
        }

    # 5. Oversold / Capitulation BUT heavy US/ETF selling still active -> Wait / Tiny DCA only
    heavy_us_dump = (cb_24h is not None and cb_24h <= -0.06) or (etf_5d is not None and etf_5d <= etf_dump_thr)
    if bottom_zone and status == "RED" and heavy_us_dump:
        return {
            "action_code": "WAIT_CAPITULATION",
            "tone": "wait",
            "label_vi": "Chưa gom mạnh — Đang đầu hàng nhưng Mỹ vẫn xả",
            "label_en": "Hold Fire — Capitulation but Active US Selling",
            "allocation_vi": "Không bán tháo ở vùng quá bán sâu, nhưng CHƯA all-in; giữ tiền mặt chờ cạn cung (tối đa DCA siêu nhỏ 5–10% nếu ôm dài hạn).",
            "allocation_en": "Do not panic-sell into deep oversold levels, but hold dry powder until US/ETF selling eases (tiny 5–10% DCA max).",
            "rationale_vi": f"{symbol} đã nén quá bán cực độ (Stretch {rev_score:+d}, MVRV {mvrv}), nhưng Coinbase Prem ({cb_24h:+.3f}%) và Spot ETF 5D vẫn xả mạnh — dao rơi chưa có xác nhận tạo đáy.",
            "rationale_en": f"{symbol} is heavily oversold (Stretch {rev_score:+d}, MVRV {mvrv}), yet Coinbase Premium ({cb_24h:+.3f}%) and 5D ETF outflows confirm active US distribution.",
            "watch_vi": "Tín hiệu nâng lên DCA/Gom mạnh: Coinbase Prem vượt >0%, ETF ngừng chuỗi rút ròng, Spot CVD 24h–7D chuyển xanh.",
            "watch_en": "Upgrade trigger: Coinbase Premium flips >0%, ETF outflow streak breaks, and Spot CVD turns positive.",
        }

    # 6. Oversold with easing pressure OR healthy bull dip -> Gradual DCA Buy
    if bottom_zone or (status == "GREEN" and rsi14d is not None and rsi14d <= 50 and (cb_24h is None or cb_24h >= -0.01)):
        return {
            "action_code": "DCA_BUY",
            "tone": "buy",
            "label_vi": "Bắt đầu DCA mua từ từ",
            "label_en": "Start Gradual DCA Buying",
            "allocation_vi": "Chia nhỏ 10–15% vốn mua dần Spot theo từng nhịp chỉnh, duy trì kỷ luật không dùng đòn bẩy.",
            "allocation_en": "Scale in 10–15% Spot tranches on dips; stay unlevered and disciplined.",
            "rationale_vi": f"Áp lực bán trên {symbol} đã dịu bớt tại vùng giá chiết khấu (Stretch {rev_score:+d}, RSI14D {rsi14d}, MVRV {mvrv}) — phù hợp gom dần từng phần.",
            "rationale_en": f"Selling pressure on {symbol} is easing at discounted valuation (Stretch {rev_score:+d}, RSI14D {rsi14d}, MVRV {mvrv}) — favorable for staged DCA.",
            "watch_vi": "Tăng tốc gom nếu giá lấy lại MA200D/EMA50W kèm dòng tiền ETF dương.",
            "watch_en": "Increase size once price reclaims MA200D/EMA50W with positive ETF flows.",
        }

    # 6b. Breakdown / Long-Squeeze Defense: Macro & flows RED while market is NOT oversold yet
    if status == "RED" and rev_zone == "NEUTRAL":
        r_ls = fut.get("retail_ls_ratio")
        bb_w = spot.get("bb_width_20d_pct")
        extra_vi = []
        extra_en = []
        if r_ls is not None and r_ls >= 2.2:
            extra_vi.append(f"Retail L/S {r_ls} quá dày")
            extra_en.append(f"crowded retail L/S {r_ls}")
        if bb_w is not None and bb_w < (22.0 if is_eth else 18.0):
            extra_vi.append(f"BB Width nén {bb_w:.1f}%")
            extra_en.append(f"compressed BB Width {bb_w:.1f}%")
        tail_vi = f" ({', '.join(extra_vi)})" if extra_vi else ""
        tail_en = f" ({', '.join(extra_en)})" if extra_en else ""
        return {
            "action_code": "DEFENSIVE_TRIM",
            "tone": "caution",
            "label_vi": "Phòng thủ gãy nền — Hạ tỷ trọng / Giữ tiền mặt",
            "label_en": "Breakdown Defense — Trim Risk / Raise Cash",
            "allocation_vi": "Ngừng mua mới (0%), hạ 15–25% vị thế ngắn hạn yếu để giữ tiền mặt phòng nhịp rũ thanh lý về hỗ trợ sâu hơn.",
            "allocation_en": "Pause new buys (0%); trim 15–25% of tactical exposure to raise cash against a support breakdown / long flush.",
            "rationale_vi": f"Xu hướng & dòng tiền {symbol} đã chuyển ĐỎ (CB Prem {cb_24h}%, ETF/Macro yếu) trong khi Stretch ({rev_score:+d}) chưa quá bán{tail_vi} — dư địa giảm và quét Long vẫn còn rộng.",
            "rationale_en": f"{symbol} trend & institutional flows turned RED (CB Prem {cb_24h}%, weak ETF/Macro) while Stretch ({rev_score:+d}) is NOT oversold{tail_en} — breakdown and long-flush risk remains elevated.",
            "watch_vi": "Chỉ gom lại khi giá chiết khấu vào vùng OVERSOLD/CAPITULATION, hoặc lấy lại MA200D/EMA50W kèm Coinbase Prem > 0%.",
            "watch_en": "Wait for a deeper OVERSOLD/CAPITULATION discount, or a reclaim of MA200D/EMA50W with Coinbase Premium > 0%.",
        }

    # 7. Default -> Hold / Observe
    return {
        "action_code": "HOLD_TREND",
        "tone": "hold",
        "label_vi": "Giữ hàng Spot / Quan sát",
        "label_en": "Hold Spot / Stay Patient",
        "allocation_vi": "Giữ nguyên vị thế hiện có; chưa có tín hiệu quá bán để gom mạnh hay quá nóng để xả.",
        "allocation_en": "Maintain core Spot holdings; neither oversold enough to load aggressively nor overheated to sell.",
        "rationale_vi": f"Thị trường {symbol} ở trạng thái {status} | {rev_zone} ({rev_score:+d}). Nên kiên nhẫn chờ điểm lệch rõ ràng hơn.",
        "rationale_en": f"{symbol} sits in {status} | {rev_zone} ({rev_score:+d}). Wait for a clearer asymmetric entry or exit.",
        "watch_vi": "Canh mua thêm khi về vùng OVERSOLD + CB Prem dương, hoặc chốt dần khi lên OVERHEATED.",
        "watch_en": "Add on OVERSOLD dips with positive CB Premium, or trim into OVERHEATED rallies.",
    }


def detect_triggers(
    btc_scored: dict[str, Any],
    eth_scored: dict[str, Any],
    btc_spot: dict[str, Any],
    eth_spot: dict[str, Any],
    btc_fut: dict[str, Any],
    macro: dict[str, Any],
    prev: dict[str, Any] | None,
    last_ai: dict[str, Any] | None,
    now_utc: datetime,
) -> dict[str, Any]:
    deep_reasons: list[str] = []
    notify_reasons: list[str] = []
    overall = btc_scored["status"]

    if prev is None:
        deep_reasons.append("initial_snapshot")
        notify_reasons.append("initial_snapshot")
    else:
        for sym, cur_sc, cur_sp, prev_asset in (
            ("BTC", btc_scored, btc_spot, (prev.get("assets") or {}).get("BTC") or prev),
            ("ETH", eth_scored, eth_spot, (prev.get("assets") or {}).get("ETH") or {}),
        ):
            p_st = prev_asset.get("status")
            if p_st and p_st != cur_sc["status"]:
                msg = f"{sym} đổi trạng thái {p_st} → {cur_sc['status']}"
                deep_reasons.append(msg)
                notify_reasons.append(msg)

            p_zone = (prev_asset.get("reversal") or {}).get("zone")
            c_zone = cur_sc["reversal"]["zone"]
            if p_zone and p_zone != c_zone and c_zone in ("CAPITULATION", "EUPHORIA"):
                msg = f"{sym} đảo chiều cực đoan: {p_zone} → {c_zone} ({cur_sc['reversal']['score']:+d})"
                deep_reasons.append(msg)
                notify_reasons.append(msg)

            p_px = (prev_asset.get("spot") or {}).get("price")
            c_px = cur_sp.get("price")
            move_1h = pct_change(c_px, p_px)
            move_thr = 2.5 if sym == "ETH" else 2.0
            if move_1h is not None and abs(move_1h) >= move_thr:
                msg = f"{sym} biến động 1h mạnh ({move_1h:+.2f}%)"
                deep_reasons.append(msg)
                notify_reasons.append(msg)

            for ma_key, label in (("ma200d", "MA200D"), ("ma200w", "MA200W"), ("ema50w", "EMA50W")):
                c_ma = cur_sp.get(ma_key)
                p_ma = (prev_asset.get("spot") or {}).get(ma_key)
                if None not in (c_px, c_ma, p_px, p_ma) and c_ma > 0:
                    if (p_px >= p_ma) != (c_px >= c_ma) and abs(c_px / c_ma - 1.0) >= 0.003:
                        direction = "vượt lên" if c_px >= c_ma else "thủng"
                        msg = f"{sym} {direction} {label} (${c_ma:,.0f})"
                        deep_reasons.append(msg)
                        notify_reasons.append(msg)

        us10y = (macro.get("us10y") or {}).get("value")
        prev_us10y = ((prev.get("macro") or {}).get("us10y") or {}).get("value")
        if us10y is not None and prev_us10y is not None:
            for lvl in (4.5, 5.0):
                if (prev_us10y < lvl) != (us10y < lvl):
                    msg = f"US10Y cắt mốc {lvl:.1f}% ({us10y:.3f}%)"
                    deep_reasons.append(msg)
                    notify_reasons.append(msg)

        funding = btc_fut.get("agg_funding_8h_pct")
        if funding is None:
            funding = btc_fut.get("funding_rate_8h_pct")
        prev_f = (prev.get("futures") or {}).get("agg_funding_8h_pct")
        if prev_f is None:
            prev_f = (prev.get("futures") or {}).get("funding_rate_8h_pct")
        if funding is not None and prev_f is not None:
            if (prev_f >= 0) != (funding >= 0) and abs(funding - prev_f) >= 0.005:
                deep_reasons.append(f"BTC Funding đảo dấu ({prev_f:+.4f}% → {funding:+.4f}%)")

    if last_ai and last_ai.get("analyzed_at_utc"):
        try:
            last_ai_dt = datetime.fromisoformat(last_ai["analyzed_at_utc"].replace("Z", "+00:00"))
            if (now_utc - last_ai_dt) >= timedelta(hours=4):
                deep_reasons.append("cadence_4h")
        except ValueError:
            deep_reasons.append("cadence_4h")
    else:
        deep_reasons.append("no_ai_yet")

    qqq_1d = (macro.get("qqq") or {}).get("change_1d_pct")
    if qqq_1d is not None and qqq_1d <= -2.0 and "QQQ" not in " ".join(deep_reasons):
        deep_reasons.append(f"QQQ giảm mạnh ({qqq_1d:+.2f}%)")

    deep_reasons = list(dict.fromkeys(deep_reasons))
    notify_reasons = list(dict.fromkeys(notify_reasons))
    if overall == "UNKNOWN":
        deep_reasons = []
        notify_reasons = []

    return {
        "needs_deep_analysis": len(deep_reasons) > 0,
        "deep_reasons": deep_reasons,
        "should_notify": len(notify_reasons) > 0,
        "notify_reasons": notify_reasons,
    }


def collect_snapshot(force_refresh: bool = False) -> dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    now_vn = now_utc.astimezone(TZ_VN)
    now_ts = time.time()
    errors: list[str] = []
    cache = load_json_if_exists(SLOW_CACHE_PATH) or {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        f_btc_spot = ex.submit(fetch_asset_spot_flows, "BTC", errors)
        f_eth_spot = ex.submit(fetch_asset_spot_flows, "ETH", errors)
        f_btc_deriv = ex.submit(fetch_asset_derivatives, "BTC", now_utc, errors)
        f_eth_deriv = ex.submit(fetch_asset_derivatives, "ETH", now_utc, errors)
        f_internals = ex.submit(fetch_crypto_internals, errors)
        f_stbl = ex.submit(fetch_stablecoins, errors)
        f_fng = ex.submit(fetch_fear_greed, errors)
        f_yahoo = ex.submit(fetch_yahoo_macro, errors)
        f_btc_etf = ex.submit(fetch_cached, cache, "etf_btc", 3.0, fetch_btc_etf_flows, errors, now_ts, force_refresh)
        f_eth_etf = ex.submit(fetch_cached, cache, "etf_eth", 3.0, fetch_eth_etf_flows, errors, now_ts, force_refresh)
        f_btc_oc = ex.submit(fetch_cached, cache, "onchain_btc", 6.0, fetch_btc_onchain_raw, errors, now_ts, force_refresh)
        f_eth_oc = ex.submit(fetch_cached, cache, "onchain_eth", 6.0, fetch_eth_onchain_raw, errors, now_ts, force_refresh)
        f_fred = ex.submit(fetch_cached, cache, "fred", 12.0, fetch_fred_macro_raw, errors, now_ts, force_refresh)

        btc_spot = f_btc_spot.result()
        eth_spot = f_eth_spot.result()
        btc_fut = f_btc_deriv.result()
        eth_fut = f_eth_deriv.result()
        internals = f_internals.result()
        stablecoins = f_stbl.result()
        fng = f_fng.result()
        macro = f_yahoo.result()
        btc_etf = f_btc_etf.result()
        eth_etf = f_eth_etf.result()
        btc_oc = f_btc_oc.result()
        eth_oc = f_eth_oc.result()
        fred = f_fred.result()

    if fred:
        macro.update(fred)

    # Share internals onto both assets
    for k in ("ethbtc", "ethbtc_7d_pct", "ethbtc_30d_pct", "btc_dominance_pct"):
        if k in internals:
            btc_spot[k] = internals[k]
    for k in ("ethbtc", "ethbtc_7d_pct", "ethbtc_30d_pct", "eth_dominance_pct"):
        if k in internals:
            eth_spot[k] = internals[k]

    # Live BTC MVRV & STH-MVRV from spot price / realized bases
    if btc_spot.get("price"):
        if btc_oc.get("realized_price"):
            btc_oc["mvrv"] = rnd(btc_spot["price"] / btc_oc["realized_price"], 3)
        elif btc_oc.get("mvrv_cm") is not None:
            btc_oc["mvrv"] = btc_oc["mvrv_cm"]
        if btc_oc.get("sth_realized_price"):
            btc_oc["sth_mvrv"] = rnd(btc_spot["price"] / btc_oc["sth_realized_price"], 3)

    btc_scored = score_asset("BTC", btc_spot, btc_fut, stablecoins, fng, macro, btc_etf, btc_oc)
    eth_scored = score_asset("ETH", eth_spot, eth_fut, stablecoins, fng, macro, eth_etf, eth_oc)

    # Attach BTC relative strength onto macro for legacy readers
    macro["btc_qqq_rel_1d_pct"] = btc_scored["rel_qqq_1d_pct"]
    macro["btc_qqq_rel_5d_pct"] = btc_scored["rel_qqq_5d_pct"]

    shared = {"stablecoins": stablecoins, "fear_greed": fng, "macro": macro}
    btc_bundle = {**btc_scored, "spot": btc_spot, "futures": btc_fut, "etf": btc_etf, "onchain": btc_oc}
    eth_bundle = {**eth_scored, "spot": eth_spot, "futures": eth_fut, "etf": eth_etf, "onchain": eth_oc}

    # Multi-horizon 6-timeframe forecasts & self-learning ledger
    weights = load_weights()
    ledger = load_ledger()
    btc_acc = summarize_accuracy(ledger, "BTC")
    eth_acc = summarize_accuracy(ledger, "ETH")
    btc_fc = generate_forecasts("BTC", btc_bundle, shared, weights, btc_acc, now_utc)
    eth_fc = generate_forecasts("ETH", eth_bundle, shared, weights, eth_acc, now_utc)

    added_btc = record_forecasts_if_due(ledger, "BTC", btc_fc, now_utc)
    added_eth = record_forecasts_if_due(ledger, "ETH", eth_fc, now_utc)
    if added_btc or added_eth:
        save_ledger(ledger)
        btc_acc = summarize_accuracy(ledger, "BTC")
        eth_acc = summarize_accuracy(ledger, "ETH")

    btc_bundle["forecasts"] = btc_fc
    btc_bundle["accuracy"] = btc_acc
    btc_bundle["spot_suggestion"] = compute_spot_suggestion("BTC", btc_bundle, shared)
    eth_bundle["forecasts"] = eth_fc
    eth_bundle["accuracy"] = eth_acc
    eth_bundle["spot_suggestion"] = compute_spot_suggestion("ETH", eth_bundle, shared)

    learning_log = load_json_if_exists(LEARNING_LOG_PATH) or {"calibrations": [], "postmortems": []}
    learning_summary = {
        "model_version": weights.get("model_version", "v3.1"),
        "total_weight_updates": weights.get("total_updates", 0),
        "last_calibrated_utc": weights.get("updated_at_utc"),
        "recent_postmortems": (learning_log.get("postmortems") or [])[-5:][::-1],
    }

    prev = load_json_if_exists(LATEST_SNAPSHOT_PATH)
    last_ai = load_json_if_exists(LATEST_AI_PATH)
    triggers = detect_triggers(btc_scored, eth_scored, btc_spot, eth_spot, btc_fut, macro, prev, last_ai, now_utc)

    snapshot: dict[str, Any] = {
        "schema_version": 3,
        "id": now_utc.strftime("%Y%m%dT%H%M%SZ"),
        "timestamp_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "timestamp_vn": now_vn.strftime("%Y-%m-%d %H:%M GMT+7"),
        # Backwards-compatible top-level BTC fields
        "status": btc_scored["status"],
        "reversal": btc_scored["reversal"],
        "pillars": btc_scored["pillars"],
        "flags": btc_scored["flags"],
        **triggers,
        "spot": btc_spot,
        "futures": btc_fut,
        "stablecoins": stablecoins,
        "etf": btc_etf,
        "onchain": btc_oc,
        "fear_greed": fng,
        "macro": macro,
        "forecasts": btc_fc,
        "accuracy": btc_acc,
        "learning": learning_summary,
        "assets": {
            "BTC": btc_bundle,
            "ETH": eth_bundle,
        },
        "ai": last_ai,
        "errors": errors,
    }

    STATE_DIR.mkdir(parents=True, exist_ok=True)
    SLOW_CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
    if snapshot["status"] != "UNKNOWN":
        LATEST_SNAPSHOT_PATH.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
    return snapshot


def run_self_test() -> None:
    assert wilder_rsi([float(100 + i) for i in range(30)], 14) == 100.0
    assert wilder_rsi([float(200 - i) for i in range(30)], 14) == 0.0
    assert abs((sma([10.0, 20.0, 30.0], 3) or 0.0) - 20.0) < 1e-9

    # BTC & ETH Farside table parsing (ETH has empty first header cell)
    eth_html = """
    <table>
      <tr><th></th><th>ETHA</th><th>FETH</th><th>Total</th></tr>
      <tr><td>20 Nov 2026</td><td>(60.8)</td><td>(15.9)</td><td>(97.3)</td></tr>
      <tr><td>23 Nov 2026</td><td>(90.5)</td><td>5.6</td><td>(84.9)</td></tr>
    </table>
    """
    eth_etf = parse_farside_etf_html(eth_html, "ETHA")
    assert eth_etf["flow_1d_usd"] == -84900000.0
    assert eth_etf["flagship_1d_usd"] == -90500000.0
    assert eth_etf["streak_days"] == -2

    # FRED Net Liquidity units
    nl = compute_us_net_liquidity_billions([("2026-11-18", 7000000.0)], [("2026-11-18", 800000.0)], [("2026-11-18", 200.0)])
    assert nl["us_net_liq_b"] == 6000.0

    # Dual-axis BTC + ETH scoring + 6-horizon forecasts
    now = datetime(2026, 11, 24, 6, 0, tzinfo=timezone.utc)
    empty = score_asset("BTC", {}, {}, {}, {}, {}, {}, {})
    assert empty["status"] == "UNKNOWN" and empty["reversal"]["zone"] == "UNKNOWN"

    eth_sc = score_asset(
        "ETH",
        spot={"price": 1700.0, "change_24h_pct": -2.0, "change_7d_pct": -9.0, "ma200d": 2400.0, "ma200w": 2200.0, "ema50w": 2350.0, "rsi14d": 23.0, "rsi14w": 34.0, "coinbase_premium_24h_pct": -0.10, "spot_cvd_7d_usd": -180e6, "rv30d_ann_pct": 68.0},
        futures={"agg_funding_8h_pct": -0.015, "retail_ls_ratio": 2.8, "retail_long_pct": 74.0, "ls_divergence": 1.1, "options_skew_30d_pct": -9.0, "dvol": 70.0},
        stablecoins={"change_30d_usd": -15e9},
        fng={"value": 12},
        macro={"us10y": {"value": 4.9, "change_5d_bps": 5.0}, "qqq": {"change_1d_pct": 5.0, "change_5d_pct": 1.0}, "vix": {"value": 26.0}},
        etf={"flow_5d_usd": -320e6, "flow_20d_usd": -900e6},
        onchain={"mvrv": 0.85, "tvl_30d_pct": -16.0},
    )
    assert eth_sc["status"] == "RED" and eth_sc["reversal"]["zone"] == "CAPITULATION"
    assert eth_sc["pillars"]["equities"] == "YELLOW"
    assert eth_sc["pillars"]["onchain"] == "RED"

    w = load_weights(Path("__nonexistent_test_weights.json"))
    fc = generate_forecasts(
        "ETH",
        {**eth_sc, "spot": {"price": 1700.0, "ma200d": 2400.0, "coinbase_premium_24h_pct": -0.1, "rv30d_ann_pct": 68.0}, "futures": {"dvol": 70.0}, "etf": {"flow_5d_usd": -320e6}, "onchain": {"mvrv": 0.85}},
        {"stablecoins": {"change_30d_usd": -15e9}, "macro": {"us10y": {"value": 4.9}, "qqq": {"change_5d_pct": 1.0}}},
        w,
        None,
        now,
    )
    assert set(fc["horizons"].keys()) == {"12h", "1d", "3d", "1w", "1m", "1q"}
    for h, hd in fc["horizons"].items():
        assert hd["low_price"] < hd["target_price"] < hd["high_price"], f"Invalid band for {h}: {hd}"

    # Spot suggestion tests: thin rally trap + confirmed bottom + euphoria
    s_thin = compute_spot_suggestion(
        "BTC",
        {"status": "YELLOW", "reversal": {"zone": "NEUTRAL", "score": 0}, "spot": {"change_7d_pct": 5.5, "coinbase_premium_24h_pct": -0.05, "spot_vol_ratio": 0.75}, "etf": {"flow_5d_usd": -200e6}},
        {"fear_greed": {"value": 45}},
    )
    assert s_thin["action_code"] == "WAIT_THIN_RALLY"
    s_bot = compute_spot_suggestion(
        "BTC",
        {"status": "YELLOW", "reversal": {"zone": "CAPITULATION", "score": -70}, "spot": {"coinbase_premium_24h_pct": 0.04, "spot_cvd_24h_usd": 120e6}, "etf": {"flow_1d_usd": 200e6}, "onchain": {"mvrv": 0.98}},
        {"fear_greed": {"value": 14}},
    )
    assert s_bot["action_code"] == "HEAVY_ACCUMULATE"
    s_top = compute_spot_suggestion(
        "BTC",
        {"status": "RED", "reversal": {"zone": "EUPHORIA", "score": 75}, "spot": {"mayer_multiple": 2.3}, "onchain": {"mvrv": 3.1}},
        {"fear_greed": {"value": 86}},
    )
    assert s_top["action_code"] == "TAKE_PROFIT_EUPHORIA"

    # Nov 9, 2026 Breakdown Backtest: squeezed volatility + US distribution + crowded retail L/S before crash ($75,368 -> $64,883)
    nov9_spot = {
        "price": 75368.41,
        "ma50d": 81705.0,
        "ma200d": 73209.0,
        "ma200w": 67983.0,
        "ema50w": 77916.0,
        "bb_width_20d_pct": 12.68,
        "rv30d_ann_pct": 35.4,
        "change_24h_pct": 0.69,
        "change_7d_pct": -1.88,
        "rsi14d": 41.5,
        "rsi14w": 46.0,
        "mayer_multiple": 1.03,
        "coinbase_premium_24h_pct": -0.1375,
        "coinbase_premium_7d_pct": -0.1415,
        "spot_cvd_7d_usd": 100e6,
        "spot_taker_buy_ratio_24h": 0.553,
    }
    nov9_fut = {
        "agg_funding_8h_pct": 0.01,
        "retail_ls_ratio": 2.81,
        "retail_long_pct": 73.7,
        "ls_divergence": 0.81,
        "options_skew_30d_pct": -2.5,
        "dvol": 39.87,
    }
    nov9_shared = {
        "stablecoins": {"change_30d_usd": -12.59e9},
        "fear_greed": {"value": 29},
        "macro": {"us10y": {"value": 4.864, "change_5d_bps": 10.0}, "real_yield_10y": 2.66, "qqq": {"change_1d_pct": 3.54, "change_5d_pct": 2.0}, "vix": {"value": 19.92}},
    }
    nov9_etf = {"flow_5d_usd": -1.084e9}
    nov9_oc = {"mvrv": 1.394, "sth_mvrv": 0.994}
    nov9_sc = score_asset("BTC", nov9_spot, nov9_fut, nov9_shared["stablecoins"], nov9_shared["fear_greed"], nov9_shared["macro"], nov9_etf, nov9_oc)
    assert nov9_sc["status"] == "RED" and nov9_sc["reversal"]["zone"] == "NEUTRAL", nov9_sc
    assert nov9_sc["pillars"]["derivatives"] == "RED" and nov9_sc["pillars"]["spot_flow"] == "RED", nov9_sc["pillars"]
    nov9_bundle = {**nov9_sc, "spot": nov9_spot, "futures": nov9_fut, "etf": nov9_etf, "onchain": nov9_oc}
    s_nov9 = compute_spot_suggestion("BTC", nov9_bundle, nov9_shared)
    assert s_nov9["action_code"] == "DEFENSIVE_TRIM", s_nov9
    fc_nov9 = generate_forecasts("BTC", nov9_bundle, nov9_shared, w, None, now)
    assert fc_nov9["model_version"] == "v3.1"
    assert fc_nov9["horizons"]["1w"]["direction"] == "DOWN", fc_nov9["horizons"]["1w"]
    assert fc_nov9["horizons"]["1w"]["low_price"] <= 65500.0, fc_nov9["horizons"]["1w"]

    print("fetch_metrics.py v3.1 self-test PASSED")


def main() -> int:
    parser = argparse.ArgumentParser(description="Collect deterministic BTC & ETH v3 radar + 6-horizon forecasts.")
    parser.add_argument("--self-test", action="store_true", help="Run offline unit checks.")
    parser.add_argument("--refresh-cache", action="store_true", help="Force refresh daily/weekly cached endpoints.")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return 0

    snapshot = collect_snapshot(force_refresh=args.refresh_cache)
    print(json.dumps(snapshot, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
