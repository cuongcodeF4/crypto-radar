#!/usr/bin/env python3
"""Self-calibrating multi-horizon price forecast engine (12h, 1d, 3d, 1w, 1m, 1q) for BTC & ETH."""

from __future__ import annotations

import copy
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

TZ_VN = timezone(timedelta(hours=7))
ROOT_DIR = Path(__file__).resolve().parent.parent
STATE_DIR = ROOT_DIR / "state"
WEIGHTS_PATH = STATE_DIR / "model_weights.json"
LEDGER_PATH = STATE_DIR / "forecasts_ledger.json"
LEARNING_LOG_PATH = STATE_DIR / "learning_log.json"

FEATURE_NAMES = (
    "trend_cycle",
    "spot_flow",
    "etf_liquidity",
    "derivatives",
    "macro_risk",
    "equities_rel",
    "mean_reversion",
    "onchain_value",
)

HORIZON_SPECS: dict[str, dict[str, Any]] = {
    "12h": {
        "label": "12 Giờ",
        "hours": 12,
        "days": 0.5,
        "log_interval_hours": 6.0,
        "drift_scale": 0.55,
        "max_ret_pct": 6.0,
        "miss_threshold_pct": 3.0,
    },
    "1d": {
        "label": "1 Ngày",
        "hours": 24,
        "days": 1.0,
        "log_interval_hours": 6.0,
        "drift_scale": 0.65,
        "max_ret_pct": 10.0,
        "miss_threshold_pct": 5.0,
    },
    "3d": {
        "label": "3 Ngày",
        "hours": 72,
        "days": 3.0,
        "log_interval_hours": 12.0,
        "drift_scale": 0.72,
        "max_ret_pct": 18.0,
        "miss_threshold_pct": 8.0,
    },
    "1w": {
        "label": "1 Tuần",
        "hours": 168,
        "days": 7.0,
        "log_interval_hours": 24.0,
        "drift_scale": 0.78,
        "max_ret_pct": 28.0,
        "miss_threshold_pct": 12.0,
    },
    "1m": {
        "label": "1 Tháng",
        "hours": 720,
        "days": 30.0,
        "log_interval_hours": 72.0,
        "drift_scale": 0.82,
        "max_ret_pct": 45.0,
        "miss_threshold_pct": 20.0,
    },
    "1q": {
        "label": "1 Quý",
        "hours": 2160,
        "days": 90.0,
        "log_interval_hours": 168.0,
        "drift_scale": 0.85,
        "max_ret_pct": 75.0,
        "miss_threshold_pct": 30.0,
    },
}

HORIZON_ORDER = ("12h", "1d", "3d", "1w", "1m", "1q")

# USDT-adjusted Coinbase premium (24h average, %): about the 2.5th / 10th / 90th percentile of 2024-2026.
# These mark an unusual reading, not a proven signal: on that history the premium gave no early drop warning.
CB_PREMIUM: dict[str, dict[str, float]] = {
    "BTC": {"strong_sell": -0.018, "sell": -0.008, "buy": 0.012},
    "ETH": {"strong_sell": -0.013, "sell": -0.006, "buy": 0.009},
}

# Domain-grounded prior weights per horizon (short horizons favor flows/positioning; long horizons favor liquidity/valuation)
PRIOR_WEIGHTS: dict[str, dict[str, float]] = {
    "12h": {
        "trend_cycle": 0.08,
        "spot_flow": 0.30,
        "etf_liquidity": 0.12,
        "derivatives": 0.24,
        "macro_risk": 0.06,
        "equities_rel": 0.10,
        "mean_reversion": 0.10,
        "onchain_value": 0.00,
    },
    "1d": {
        "trend_cycle": 0.10,
        "spot_flow": 0.28,
        "etf_liquidity": 0.16,
        "derivatives": 0.20,
        "macro_risk": 0.08,
        "equities_rel": 0.08,
        "mean_reversion": 0.10,
        "onchain_value": 0.00,
    },
    "3d": {
        "trend_cycle": 0.14,
        "spot_flow": 0.22,
        "etf_liquidity": 0.20,
        "derivatives": 0.16,
        "macro_risk": 0.10,
        "equities_rel": 0.06,
        "mean_reversion": 0.10,
        "onchain_value": 0.02,
    },
    "1w": {
        "trend_cycle": 0.18,
        "spot_flow": 0.14,
        "etf_liquidity": 0.24,
        "derivatives": 0.12,
        "macro_risk": 0.14,
        "equities_rel": 0.04,
        "mean_reversion": 0.10,
        "onchain_value": 0.04,
    },
    "1m": {
        "trend_cycle": 0.20,
        "spot_flow": 0.06,
        "etf_liquidity": 0.26,
        "derivatives": 0.06,
        "macro_risk": 0.18,
        "equities_rel": 0.02,
        "mean_reversion": 0.10,
        "onchain_value": 0.12,
    },
    "1q": {
        "trend_cycle": 0.18,
        "spot_flow": 0.03,
        "etf_liquidity": 0.28,
        "derivatives": 0.03,
        "macro_risk": 0.18,
        "equities_rel": 0.00,
        "mean_reversion": 0.12,
        "onchain_value": 0.18,
    },
}


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def default_weights_store() -> dict[str, Any]:
    assets: dict[str, Any] = {}
    for sym in ("BTC", "ETH"):
        assets[sym] = {
            h: {
                "weights": copy.deepcopy(PRIOR_WEIGHTS[h]),
                "bias": 0.0,
                "vol_mult": 1.0,
                "updates": 0,
            }
            for h in HORIZON_ORDER
        }
    return {
        "version": 1,
        "model_version": "v3.1",
        "updated_at_utc": None,
        "total_updates": 0,
        "assets": assets,
    }


def load_weights(path: Path = WEIGHTS_PATH) -> dict[str, Any]:
    base = default_weights_store()
    if not path.exists():
        return base
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        # Merge defaults in case new assets or horizons were added
        if raw.get("model_version") in (None, "v3.0"):
            raw["model_version"] = "v3.1"
        for sym in ("BTC", "ETH"):
            raw.setdefault("assets", {}).setdefault(sym, {})
            for h in HORIZON_ORDER:
                if h not in raw["assets"][sym]:
                    raw["assets"][sym][h] = base["assets"][sym][h]
                else:
                    w = raw["assets"][sym][h].setdefault("weights", {})
                    for fn in FEATURE_NAMES:
                        w.setdefault(fn, PRIOR_WEIGHTS[h][fn])
                    raw["assets"][sym][h].setdefault("bias", 0.0)
                    raw["assets"][sym][h].setdefault("vol_mult", 1.0)
                    raw["assets"][sym][h].setdefault("updates", 0)
        return raw
    except Exception:
        return base


def save_weights(weights: dict[str, Any], path: Path = WEIGHTS_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(weights, ensure_ascii=False, indent=2), encoding="utf-8")


def load_ledger(path: Path = LEDGER_PATH) -> dict[str, Any]:
    if not path.exists():
        return {"version": 1, "entries": []}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("entries"), list):
            return data
    except Exception:
        pass
    return {"version": 1, "entries": []}


def save_ledger(ledger: dict[str, Any], path: Path = LEDGER_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # Keep at most 400 recent evaluated entries plus all pending entries
    entries = ledger.get("entries", [])
    pending = [e for e in entries if e.get("status") == "pending"]
    evaluated = [e for e in entries if e.get("status") != "pending"]
    if len(evaluated) > 400:
        evaluated = evaluated[-400:]
    ledger["entries"] = evaluated + pending
    path.write_text(json.dumps(ledger, ensure_ascii=False, indent=2), encoding="utf-8")


def extract_features(symbol: str, asset: dict[str, Any], shared: dict[str, Any]) -> tuple[dict[str, float], dict[str, str]]:
    """Map raw asset & macro metrics to 8 orthogonal normalized signals in [-1, +1] with Vietnamese labels."""
    spot = asset.get("spot") or {}
    fut = asset.get("futures") or {}
    etf = asset.get("etf") or {}
    onchain = asset.get("onchain") or {}
    rev = asset.get("reversal") or {}
    stbl = shared.get("stablecoins") or {}
    macro = shared.get("macro") or {}

    price = spot.get("price")
    is_eth = symbol == "ETH"
    notes: dict[str, str] = {}

    # 1. Trend & Cycle Structure
    t_parts: list[float] = []
    if price and spot.get("ma50d"):
        t_parts.append(clamp((price / spot["ma50d"] - 1.0) / 0.15, -1.0, 1.0))
    if price and spot.get("ma200d"):
        t_parts.append(clamp((price / spot["ma200d"] - 1.0) / 0.25, -1.0, 1.0))
    if price and spot.get("ma200w"):
        t_parts.append(clamp((price / spot["ma200w"] - 1.0) / 0.20, -1.0, 1.0))
    if price and spot.get("ema50w"):
        t_parts.append(clamp((price / spot["ema50w"] - 1.0) / 0.20, -1.0, 1.0))
    if onchain.get("sth_mvrv") is not None:
        t_parts.append(clamp((onchain["sth_mvrv"] - 1.0) / 0.20, -1.0, 1.0))
    trend_cycle = sum(t_parts) / len(t_parts) if t_parts else 0.0
    notes["trend_cycle"] = "Cấu trúc xu hướng tăng trên MA lớn" if trend_cycle > 0.15 else ("Xu hướng yếu dưới MA50D/200D/EMA50W" if trend_cycle < -0.15 else "Xu hướng trung tính")

    # 2. Spot Flow & US Institutional Bid (weight institutional CB Premium higher than retail Binance taker noise)
    sf_weighted: list[tuple[float, float]] = []
    cb_strong = -CB_PREMIUM[symbol]["strong_sell"]
    cb24 = spot.get("coinbase_premium_24h_pct")
    cb7 = spot.get("coinbase_premium_7d_pct")
    if cb24 is not None:
        sf_weighted.append((0.50, clamp(float(cb24) / cb_strong, -1.0, 1.0)))
    if cb7 is not None:
        sf_weighted.append((0.25, clamp(float(cb7) / cb_strong, -1.0, 1.0)))
    cvd7 = spot.get("spot_cvd_7d_usd")
    if cvd7 is not None:
        cvd_scale = 200e6 if is_eth else 400e6
        cvd_sig = clamp(float(cvd7) / cvd_scale, -1.0, 1.0)
        if cb24 is not None and cb24 <= -cb_strong:
            cvd_sig = min(cvd_sig, 0.0)
        elif cb24 is not None and cb24 >= cb_strong:
            cvd_sig = max(cvd_sig, 0.0)
        sf_weighted.append((0.15, cvd_sig))
    taker = spot.get("spot_taker_buy_ratio_24h")
    if taker is not None:
        taker_sig = clamp((float(taker) - 0.50) / 0.05, -1.0, 1.0)
        if cb24 is not None and cb24 <= -cb_strong:
            taker_sig = min(taker_sig, 0.0)
        elif cb24 is not None and cb24 >= cb_strong:
            taker_sig = max(taker_sig, 0.0)
        sf_weighted.append((0.10, taker_sig))
    spot_flow = (sum(w * s for w, s in sf_weighted) / sum(w for w, _ in sf_weighted)) if sf_weighted else 0.0
    notes["spot_flow"] = "Cầu Spot Mỹ & Taker mua chủ động" if spot_flow > 0.15 else ("Coinbase Prem âm / xả Spot chủ động" if spot_flow < -0.15 else "Dòng tiền Spot cân bằng")

    # 3. ETF & Fresh Liquidity
    liq_parts: list[float] = []
    etf5 = etf.get("flow_5d_usd")
    if etf5 is not None:
        etf_scale = 300e6 if is_eth else 1.5e9
        liq_parts.append(clamp(etf5 / etf_scale, -1.0, 1.0))
    etf20 = etf.get("flow_20d_usd")
    if etf20 is not None:
        etf20_scale = 800e6 if is_eth else 4.0e9
        liq_parts.append(clamp(etf20 / etf20_scale, -1.0, 1.0))
    st30 = stbl.get("change_30d_usd")
    if st30 is not None:
        liq_parts.append(clamp(st30 / 12e9, -1.0, 1.0))
    net4w = macro.get("us_net_liq_4w_b")
    if net4w is not None:
        liq_parts.append(clamp(net4w / 200.0, -1.0, 1.0))
    etf_liquidity = sum(liq_parts) / len(liq_parts) if liq_parts else 0.0
    notes["etf_liquidity"] = "ETF & Stablecoin hút ròng" if etf_liquidity > 0.15 else ("ETF & Stablecoin rút ròng mạnh" if etf_liquidity < -0.15 else "Thanh khoản đi ngang")

    # 4. Derivatives Positioning (contrarian against crowded retail/funding)
    d_parts: list[float] = []
    retail_ls = fut.get("retail_ls_ratio")
    if retail_ls is not None:
        d_parts.append(clamp((1.4 - float(retail_ls)) / 1.2, -1.0, 0.6))
    ls_div = fut.get("ls_divergence")
    if ls_div is not None:
        # Retail way more long than top traders -> bearish contrarian risk
        d_parts.append(clamp(-ls_div / 1.5, -1.0, 1.0))
    fund = fut.get("agg_funding_8h_pct")
    if fund is None:
        fund = fut.get("funding_rate_8h_pct")
    if fund is not None:
        if fund >= 0.03:
            d_parts.append(clamp(-(fund - 0.02) / 0.05, -1.0, 0.0))
        elif fund <= -0.01:
            d_parts.append(clamp(-fund / 0.03, 0.0, 1.0))
        else:
            d_parts.append(0.0)
    skew = fut.get("options_skew_30d_pct")
    if skew is not None:
        # Moderate negative skew = hedging pressure; extreme negative skew handled in mean_reversion
        d_parts.append(clamp(skew / 12.0, -1.0, 1.0))
    derivatives = sum(d_parts) / len(d_parts) if d_parts else 0.0
    notes["derivatives"] = "Vị thế phái sinh thông thoáng / ép Short" if derivatives > 0.15 else ("Retail Long dày / Options phòng thủ giảm" if derivatives < -0.15 else "Phái sinh trung tính")

    # 5. Macro & Credit Risk
    m_parts: list[float] = []
    us10y = (macro.get("us10y") or {}).get("value")
    if us10y is not None:
        m_parts.append(clamp((4.30 - us10y) / 0.70, -1.0, 1.0))
    ry = macro.get("real_yield_10y")
    if ry is not None:
        m_parts.append(clamp((1.90 - ry) / 0.90, -1.0, 1.0))
    dxy5 = (macro.get("dxy") or {}).get("change_5d_pct")
    if dxy5 is not None:
        m_parts.append(clamp(-dxy5 / 2.0, -1.0, 1.0))
    hy_ratio5 = (macro.get("hyg_ief_ratio") or {}).get("change_5d_pct")
    if hy_ratio5 is not None:
        m_parts.append(clamp(hy_ratio5 / 2.0, -1.0, 1.0))
    vix = (macro.get("vix") or {}).get("value")
    if vix is not None:
        m_parts.append(clamp((20.0 - vix) / 12.0, -1.0, 1.0))
    macro_risk = sum(m_parts) / len(m_parts) if m_parts else 0.0
    notes["macro_risk"] = "Vĩ mô & tín dụng hỗ trợ risk-on" if macro_risk > 0.15 else ("Lợi suất thực/US10Y & tín dụng siết chặt" if macro_risk < -0.15 else "Vĩ mô trung tính")

    # 6. Equities & Relative Strength
    eq_parts: list[float] = []
    qqq5 = (macro.get("qqq") or {}).get("change_5d_pct")
    if qqq5 is not None:
        eq_parts.append(clamp(qqq5 / 5.0, -1.0, 1.0))
    rel1 = asset.get("rel_qqq_1d_pct")
    if rel1 is not None:
        eq_parts.append(clamp(rel1 / 6.0, -1.0, 1.0))
    equities_rel = sum(eq_parts) / len(eq_parts) if eq_parts else 0.0
    notes["equities_rel"] = "Hòa nhịp tăng cùng QQQ/SPX" if equities_rel > 0.15 else ("Phân kỳ yếu so với chứng khoán Mỹ" if equities_rel < -0.15 else "Tương quan chứng khoán bình thường")

    # 7. Contrarian Mean Reversion (positive when deeply oversold/CAPITULATION, negative in EUPHORIA)
    rev_score = rev.get("score")
    mean_reversion = clamp(-(float(rev_score) / 100.0), -1.0, 1.0) if isinstance(rev_score, (int, float)) else 0.0
    notes["mean_reversion"] = "Giá đã giảm nhiều (không phải tín hiệu đáy)" if mean_reversion > 0.25 else ("Quá nóng hưng phấn (lực kéo điều chỉnh)" if mean_reversion < -0.25 else "Chưa quá mua/quá bán")

    # 8. On-Chain Valuation & Fundamentals
    oc_parts: list[float] = []
    mvrv = onchain.get("mvrv")
    if mvrv is not None:
        # Neutral around 1.65 (BTC) / 1.35 (ETH); cheap below -> bullish long-term pull; expensive above -> bearish
        mid = 1.35 if is_eth else 1.65
        oc_parts.append(clamp((mid - mvrv) / 1.1, -1.0, 1.0))
    if is_eth and onchain.get("tvl_30d_pct") is not None:
        oc_parts.append(clamp(onchain["tvl_30d_pct"] / 20.0, -1.0, 1.0))
    elif not is_eth and onchain.get("hash_ribbons_state") == "RECOVERY":
        oc_parts.append(0.75)
    elif not is_eth and onchain.get("hash_ribbons_state") == "CAPITULATION":
        oc_parts.append(-0.4)
    onchain_value = sum(oc_parts) / len(oc_parts) if oc_parts else 0.0
    notes["onchain_value"] = "Giá thấp so với giá vốn mạng (vẫn có thể giảm tiếp)" if onchain_value > 0.15 else ("Định giá On-chain cao / dòng vốn yếu" if onchain_value < -0.15 else "Định giá On-chain hợp lý")

    feats = {
        "trend_cycle": round(trend_cycle, 4),
        "spot_flow": round(spot_flow, 4),
        "etf_liquidity": round(etf_liquidity, 4),
        "derivatives": round(derivatives, 4),
        "macro_risk": round(macro_risk, 4),
        "equities_rel": round(equities_rel, 4),
        "mean_reversion": round(mean_reversion, 4),
        "onchain_value": round(onchain_value, 4),
    }
    return feats, notes


def squeeze_vol_multiplier(symbol: str, asset: dict[str, Any]) -> float:
    """Expand forecast vol when 20D Bollinger Band width is tightly compressed before breakout/breakdown."""
    bb_w = (asset.get("spot") or {}).get("bb_width_20d_pct")
    sq_thr = 22.0 if symbol == "ETH" else 18.0
    if isinstance(bb_w, (int, float)) and bb_w > 0 and bb_w < sq_thr:
        return clamp(1.0 + ((sq_thr - float(bb_w)) / sq_thr) * 1.25, 1.0, 1.45)
    return 1.0


def effective_annual_vol_pct(symbol: str, asset: dict[str, Any]) -> float:
    dvol = (asset.get("futures") or {}).get("dvol")
    rv30 = (asset.get("spot") or {}).get("rv30d_ann_pct")
    if isinstance(dvol, (int, float)) and isinstance(rv30, (int, float)):
        base_vol = clamp(0.6 * float(dvol) + 0.4 * float(rv30), 25.0, 140.0)
    elif isinstance(dvol, (int, float)):
        base_vol = clamp(float(dvol), 25.0, 140.0)
    elif isinstance(rv30, (int, float)):
        base_vol = clamp(float(rv30), 25.0, 140.0)
    else:
        base_vol = 70.0 if symbol == "ETH" else 55.0
    return clamp(base_vol * squeeze_vol_multiplier(symbol, asset), 25.0, 140.0)


def generate_forecasts(
    symbol: str,
    asset: dict[str, Any],
    shared: dict[str, Any],
    weights_store: dict[str, Any],
    accuracy_summary: dict[str, Any] | None,
    now_utc: datetime,
) -> dict[str, Any]:
    price = (asset.get("spot") or {}).get("price")
    if not price or price <= 0:
        return {}

    feats, notes = extract_features(symbol, asset, shared)
    ann_vol = effective_annual_vol_pct(symbol, asset) / 100.0
    sq_mult = squeeze_vol_multiplier(symbol, asset)
    rev_score = float((asset.get("reversal") or {}).get("score") or 0.0)
    retail_ls = (asset.get("futures") or {}).get("retail_ls_ratio")
    asset_w = (weights_store.get("assets") or {}).get(symbol) or {}
    model_ver = weights_store.get("model_version", "v3.1")
    acc_by_h = (accuracy_summary or {}).get("by_horizon") or {}

    out: dict[str, Any] = {
        "generated_at_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "base_price": round(float(price), 2),
        "model_version": model_ver,
        "eff_ann_vol_pct": round(ann_vol * 100.0, 1),
        "squeeze_mult": round(sq_mult, 2),
        "features": feats,
        "horizons": {},
    }

    for h in HORIZON_ORDER:
        spec = HORIZON_SPECS[h]
        hw_cfg = asset_w.get(h) or {"weights": PRIOR_WEIGHTS[h], "bias": 0.0, "vol_mult": 1.0}
        w_map = hw_cfg.get("weights") or PRIOR_WEIGHTS[h]
        bias = float(hw_cfg.get("bias") or 0.0)
        vol_mult = clamp(float(hw_cfg.get("vol_mult") or 1.0), 0.65, 1.8)

        contribs: list[tuple[str, float]] = []
        raw_score = bias
        w_abs_sum = 0.0
        for fn in FEATURE_NAMES:
            w = float(w_map.get(fn, 0.0))
            c = w * feats[fn]
            raw_score += c
            w_abs_sum += abs(w)
            contribs.append((fn, c))

        norm_score = clamp(raw_score / max(w_abs_sum, 0.5), -1.0, 1.0)
        sigma_h = ann_vol * math.sqrt(spec["days"] / 365.0)

        # Asymmetric long-squeeze / squeeze-breakdown risk when flow is bearish and market is NOT oversold yet
        down_drift_mult = 1.0
        down_tail_mult = 1.0
        if norm_score <= -0.22 and rev_score > -35.0 and h in ("12h", "1d", "3d", "1w", "1m"):
            unexhausted = clamp((rev_score + 35.0) / 35.0, 0.0, 1.0)
            crowd = clamp((float(retail_ls) - 2.0) / 0.8, 0.0, 1.0) if isinstance(retail_ls, (int, float)) else 0.0
            sq_boost = clamp((sq_mult - 1.0) / 0.35, 0.0, 1.0)
            down_drift_mult = 1.0 + unexhausted * (0.50 * crowd + 0.30 * sq_boost)
            down_tail_mult = 1.0 + unexhausted * (0.35 * crowd + 0.20 * sq_boost)

        exp_ret = clamp(norm_score * spec["drift_scale"] * down_drift_mult * sigma_h, -spec["max_ret_pct"] / 100.0, spec["max_ret_pct"] / 100.0)
        band = clamp(vol_mult * sigma_h, 0.012, spec["max_ret_pct"] / 100.0 * 1.15)
        down_band = clamp(band * down_tail_mult, 0.012, spec["max_ret_pct"] / 100.0 * 1.35)

        target_px = price * (1.0 + exp_ret)
        low_px = max(price * 0.15, price * (1.0 + exp_ret - down_band))
        high_px = price * (1.0 + exp_ret + band)

        # Direction threshold scales with horizon noise floor
        flat_thresh = 0.004 if h == "12h" else (0.008 if h == "1d" else 0.015)
        direction = "UP" if exp_ret > flat_thresh else ("DOWN" if exp_ret < -flat_thresh else "FLAT")

        # Confidence combines factor agreement + historical hit rate when available
        pos_mass = sum(max(c, 0.0) for _, c in contribs)
        neg_mass = sum(max(-c, 0.0) for _, c in contribs)
        agreement = abs(pos_mass - neg_mass) / max(pos_mass + neg_mass, 1e-6)
        hist_hit = (acc_by_h.get(h) or {}).get("direction_hit_pct")
        if isinstance(hist_hit, (int, float)) and (acc_by_h.get(h) or {}).get("evaluated", 0) >= 5:
            conf = 0.55 * (42.0 + 38.0 * agreement) + 0.45 * float(hist_hit)
        else:
            conf = 45.0 + 35.0 * agreement
        conf = clamp(conf, 35.0, 86.0)

        # Top 2 drivers by absolute contribution (+ squeeze cascade flag when active)
        contribs.sort(key=lambda x: abs(x[1]), reverse=True)
        drivers = [notes[fn] for fn, c in contribs[:2] if abs(c) >= 0.015]
        cascade_note = "Rủi ro rũ đòn bẩy / bung nén biến động"
        if down_drift_mult >= 1.25 and len(drivers) < 3 and cascade_note not in drivers:
            drivers.append(cascade_note)

        due_utc = now_utc + timedelta(hours=spec["hours"])
        due_vn = due_utc.astimezone(TZ_VN)

        out["horizons"][h] = {
            "label": spec["label"],
            "hours": spec["hours"],
            "due_at_utc": due_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "due_at_vn": due_vn.strftime("%m-%d %H:%M"),
            "direction": direction,
            "expected_return_pct": round(exp_ret * 100.0, 2),
            "target_price": round(target_px, 2),
            "low_price": round(low_px, 2),
            "high_price": round(high_px, 2),
            "confidence_pct": round(conf, 0),
            "score": round(norm_score, 3),
            "drivers": drivers,
        }

    return out


def record_forecasts_if_due(
    ledger: dict[str, Any],
    symbol: str,
    forecasts: dict[str, Any],
    now_utc: datetime,
) -> int:
    """Append fresh forecast records per horizon without spamming the ledger."""
    if not forecasts or not forecasts.get("horizons"):
        return 0
    entries = ledger.setdefault("entries", [])
    added = 0
    base_price = forecasts["base_price"]
    feats = forecasts.get("features") or {}
    model_ver = forecasts.get("model_version", "v3.1")

    for h in HORIZON_ORDER:
        h_data = forecasts["horizons"].get(h)
        if not h_data:
            continue
        min_gap = timedelta(hours=HORIZON_SPECS[h]["log_interval_hours"])
        latest_ts: datetime | None = None
        for e in reversed(entries):
            if e.get("symbol") == symbol and e.get("horizon") == h:
                try:
                    latest_ts = datetime.fromisoformat(e["created_at_utc"].replace("Z", "+00:00"))
                    break
                except Exception:
                    pass
        if latest_ts is not None and (now_utc - latest_ts) < min_gap:
            continue

        entry_id = f"{symbol}_{h}_{now_utc.strftime('%Y%m%dT%H%M%SZ')}"
        entries.append(
            {
                "id": entry_id,
                "symbol": symbol,
                "horizon": h,
                "created_at_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "created_at_vn": now_utc.astimezone(TZ_VN).strftime("%Y-%m-%d %H:%M"),
                "due_at_utc": h_data["due_at_utc"],
                "base_price": base_price,
                "target_price": h_data["target_price"],
                "low_price": h_data["low_price"],
                "high_price": h_data["high_price"],
                "predicted_return_pct": h_data["expected_return_pct"],
                "direction": h_data["direction"],
                "confidence_pct": h_data["confidence_pct"],
                "model_version": model_ver,
                "features": feats,
                "drivers": h_data.get("drivers") or [],
                "status": "pending",
            }
        )
        added += 1
    return added


def summarize_accuracy(ledger: dict[str, Any], symbol: str) -> dict[str, Any]:
    entries = [e for e in ledger.get("entries", []) if e.get("symbol") == symbol]
    evaluated = [e for e in entries if e.get("status") == "evaluated"]
    pending = [e for e in entries if e.get("status") == "pending"]

    by_horizon: dict[str, Any] = {}
    for h in HORIZON_ORDER:
        he = [e for e in evaluated if e.get("horizon") == h]
        hp = [e for e in pending if e.get("horizon") == h]
        if he:
            mae = sum(abs(float(e.get("error_pct", 0.0))) for e in he) / len(he)
            bias = sum(float(e.get("error_pct", 0.0)) for e in he) / len(he)
            hit = sum(1 for e in he if e.get("direction_hit")) / len(he) * 100.0
            in_rng = sum(1 for e in he if e.get("in_range")) / len(he) * 100.0
            by_horizon[h] = {
                "evaluated": len(he),
                "pending": len(hp),
                "mae_pct": round(mae, 2),
                "bias_pct": round(bias, 2),
                "direction_hit_pct": round(hit, 1),
                "in_range_pct": round(in_rng, 1),
            }
        else:
            by_horizon[h] = {
                "evaluated": 0,
                "pending": len(hp),
                "mae_pct": None,
                "bias_pct": None,
                "direction_hit_pct": None,
                "in_range_pct": None,
            }

    overall_mae = round(sum(abs(float(e.get("error_pct", 0.0))) for e in evaluated) / len(evaluated), 2) if evaluated else None
    overall_hit = round(sum(1 for e in evaluated if e.get("direction_hit")) / len(evaluated) * 100.0, 1) if evaluated else None
    overall_rng = round(sum(1 for e in evaluated if e.get("in_range")) / len(evaluated) * 100.0, 1) if evaluated else None

    recent = [
        {
            "id": e.get("id"),
            "horizon": e.get("horizon"),
            "created_at_vn": e.get("created_at_vn"),
            "evaluated_at_vn": e.get("evaluated_at_vn"),
            "base_price": e.get("base_price"),
            "target_price": e.get("target_price"),
            "actual_price": e.get("actual_price"),
            "predicted_return_pct": e.get("predicted_return_pct"),
            "actual_return_pct": e.get("actual_return_pct"),
            "error_pct": e.get("error_pct"),
            "direction_hit": e.get("direction_hit"),
            "in_range": e.get("in_range"),
            "significant_miss": e.get("significant_miss"),
        }
        for e in evaluated[-10:]
    ]
    recent.reverse()

    return {
        "evaluated_total": len(evaluated),
        "pending_total": len(pending),
        "mae_pct": overall_mae,
        "direction_hit_pct": overall_hit,
        "in_range_pct": overall_rng,
        "by_horizon": by_horizon,
        "recent": recent,
    }
