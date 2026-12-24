#!/usr/bin/env python3
"""Push BTC Radar snapshot to Firestore + send FCM HTTP v1 push notifications (Spark Plan $0)."""

from __future__ import annotations

import argparse
import html
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_SA_PATH = ROOT_DIR / "config" / "service-account.json"
DEFAULT_TG_PATH = ROOT_DIR / "config" / "telegram.json"
DEFAULT_SNAPSHOT_PATH = ROOT_DIR / "state" / "latest_snapshot.json"
DEFAULT_AI_PATH = ROOT_DIR / "state" / "latest_ai.json"
DEFAULT_LEARNING_PATH = ROOT_DIR / "state" / "learning_log.json"
DEFAULT_EVAL_PATH = ROOT_DIR / "state" / "eval_report.json"
DEFAULT_WEEKLY_PATH = ROOT_DIR / "state" / "weekly_reports.json"

SCOPES = [
    "https://www.googleapis.com/auth/datastore",
    "https://www.googleapis.com/auth/firebase.messaging",
]


def to_firestore_value(val: Any) -> dict[str, Any]:
    if val is None:
        return {"nullValue": None}
    if isinstance(val, bool):
        return {"booleanValue": val}
    if isinstance(val, int):
        return {"integerValue": str(val)}
    if isinstance(val, float):
        return {"doubleValue": val}
    if isinstance(val, str):
        return {"stringValue": val}
    if isinstance(val, list):
        return {"arrayValue": {"values": [to_firestore_value(v) for v in val]}}
    if isinstance(val, dict):
        return {"mapValue": {"fields": {str(k): to_firestore_value(v) for k, v in val.items()}}}
    return {"stringValue": str(val)}


def from_firestore_fields(fields: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in fields.items():
        if "stringValue" in v:
            out[k] = v["stringValue"]
        elif "booleanValue" in v:
            out[k] = v["booleanValue"]
        elif "integerValue" in v:
            out[k] = int(v["integerValue"])
        elif "doubleValue" in v:
            out[k] = float(v["doubleValue"])
        elif "nullValue" in v:
            out[k] = None
    return out


def get_access_token(sa_path: Path) -> tuple[str, str]:
    try:
        from google.auth.transport.requests import Request
        from google.oauth2 import service_account
    except ImportError as exc:
        raise RuntimeError(
            "Thiếu thư viện google-auth. Cài nhanh bằng: pip install -r requirements.txt"
        ) from exc

    sa_data = json.loads(sa_path.read_text(encoding="utf-8"))
    project_id = sa_data.get("project_id")
    if not project_id:
        raise RuntimeError(f"service-account.json thiếu project_id: {sa_path}")

    creds = service_account.Credentials.from_service_account_info(sa_data, scopes=SCOPES)
    creds.refresh(Request())
    return creds.token, project_id


def api_request(method: str, url: str, token: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else {}


def write_firestore_doc(project_id: str, token: str, doc_path: str, payload: dict[str, Any]) -> None:
    url = f"https://firestore.googleapis.com/v1/projects/{project_id}/databases/(default)/documents/{doc_path}"
    body = {"fields": {k: to_firestore_value(v) for k, v in payload.items()}}
    api_request("PATCH", url, token, body)


def list_fcm_tokens(project_id: str, token: str) -> list[tuple[str, str]]:
    """Return [(doc_name, fcm_token)] from fcm_tokens collection."""
    url = f"https://firestore.googleapis.com/v1/projects/{project_id}/databases/(default)/documents/fcm_tokens?pageSize=50"
    try:
        res = api_request("GET", url, token)
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return []
        raise
    tokens: list[tuple[str, str]] = []
    for doc in res.get("documents", []):
        fields = from_firestore_fields(doc.get("fields", {}))
        tok = fields.get("token")
        if isinstance(tok, str) and tok:
            tokens.append((doc["name"], tok))
    return tokens


def delete_firestore_doc_by_name(full_name: str, token: str) -> None:
    url = f"https://firestore.googleapis.com/v1/{full_name}"
    try:
        api_request("DELETE", url, token)
    except Exception:
        pass


def send_fcm_alerts(project_id: str, token: str, snapshot: dict[str, Any]) -> dict[str, int]:
    tokens = list_fcm_tokens(project_id, token)
    if not tokens:
        return {"sent": 0, "pruned": 0, "failed": 0}

    status = snapshot.get("status", "UNKNOWN")
    rev = snapshot.get("reversal") or {}
    rev_zone = rev.get("zone")
    rev_tag = f" | {rev_zone}" if rev_zone and rev_zone not in ("NEUTRAL", "UNKNOWN") else ""
    price = (snapshot.get("spot") or {}).get("price")
    chg24 = (snapshot.get("spot") or {}).get("change_24h_pct")
    price_str = f"${price:,.0f}" if isinstance(price, (int, float)) else "N/A"
    chg_str = f"{chg24:+.2f}%" if isinstance(chg24, (int, float)) else ""

    reasons = snapshot.get("notify_reasons") or snapshot.get("flags") or []
    ai_headline = (snapshot.get("ai") or {}).get("headline")
    body_text = ai_headline or " • ".join(reasons[:2]) or "Có tín hiệu thay đổi trên BTC Radar."

    emoji = {"GREEN": "🟢", "YELLOW": "🟡", "RED": "🔴"}.get(status, "⚪")
    title = f"{emoji} BTC Radar [{status}{rev_tag}] {price_str} ({chg_str})"

    sent = pruned = failed = 0
    fcm_url = f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"
    for doc_name, fcm_token in tokens:
        msg = {
            "message": {
                "token": fcm_token,
                "notification": {"title": title, "body": body_text[:180]},
                "webpush": {
                    "headers": {
                        "Urgency": "high",
                        "TTL": "3600",
                    },
                    "notification": {
                        "title": title,
                        "body": body_text[:180],
                        "icon": "/icon-192.png",
                        "badge": "/icon-192.png",
                        "tag": f"btc-radar-{status}",
                        "renotify": True,
                    },
                    "fcm_options": {
                        "link": f"https://{project_id}.web.app/",
                    },
                },
                "data": {
                    "status": str(status),
                    "price": str(price or ""),
                    "snapshot_id": str(snapshot.get("id", "")),
                },
            }
        }
        try:
            api_request("POST", fcm_url, token, msg)
            sent += 1
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            if exc.code == 404 or "UNREGISTERED" in err_body:
                delete_firestore_doc_by_name(doc_name, token)
                pruned += 1
            else:
                failed += 1
                print(f"FCM error ({exc.code}): {err_body}", file=sys.stderr)
    return {"sent": sent, "pruned": pruned, "failed": failed}


def format_telegram_html(snapshot: dict[str, Any], project_id: str | None = None) -> str:
    status = snapshot.get("status", "UNKNOWN")
    emoji = {"GREEN": "🟢", "YELLOW": "🟡", "RED": "🔴"}.get(status, "⚪")
    rev = snapshot.get("reversal") or {}
    rev_zone = rev.get("zone")
    rev_score = rev.get("score")
    rev_tag = f" | {rev_zone} ({rev_score:+d})" if rev_zone and rev_zone != "UNKNOWN" and isinstance(rev_score, (int, float)) else ""

    btc_spot = snapshot.get("spot") or {}
    eth_asset = (snapshot.get("assets") or {}).get("ETH") or {}
    eth_spot = eth_asset.get("spot") or {}
    fut = snapshot.get("futures") or {}
    etf = snapshot.get("etf") or {}
    onchain = snapshot.get("onchain") or {}
    macro = snapshot.get("macro") or {}
    fng = snapshot.get("fear_greed") or {}

    price = btc_spot.get("price")
    chg24 = btc_spot.get("change_24h_pct")
    price_str = f"${price:,.0f}" if isinstance(price, (int, float)) else "N/A"
    chg_str = f"{chg24:+.2f}%" if isinstance(chg24, (int, float)) else ""

    lines = [f"<b>{emoji} Crypto Radar [{html.escape(str(status) + rev_tag)}] BTC {price_str} ({chg_str})</b>"]
    if isinstance(eth_spot.get("price"), (int, float)):
        eth_st = eth_asset.get("status", "UNKNOWN")
        eth_chg = eth_spot.get("change_24h_pct")
        eth_chg_s = f"{eth_chg:+.2f}%" if isinstance(eth_chg, (int, float)) else ""
        lines.append(f"ETH [{html.escape(str(eth_st))}]: ${eth_spot['price']:,.0f} ({eth_chg_s})")

    metrics = []
    if btc_spot.get("rsi14d") is not None:
        metrics.append(f"RSI14: {btc_spot['rsi14d']}")
    fund = fut.get("agg_funding_8h_pct")
    if fund is None:
        fund = fut.get("funding_rate_8h_pct")
    if fund is not None:
        metrics.append(f"Fund: {fund:+.4f}%")
    if btc_spot.get("coinbase_premium_24h_pct") is not None:
        metrics.append(f"CB: {btc_spot['coinbase_premium_24h_pct']:+.3f}%")
    if etf.get("flow_5d_usd") is not None:
        metrics.append(f"ETF 5D: {etf['flow_5d_usd'] / 1e6:+.0f}M")
    if onchain.get("mvrv") is not None:
        metrics.append(f"MVRV: {onchain['mvrv']:.2f}")
    us10y = (macro.get("us10y") or {}).get("value")
    if us10y is not None:
        metrics.append(f"US10Y: {us10y}%")
    if fng.get("value") is not None:
        metrics.append(f"F&amp;G: {fng['value']}")
    if metrics:
        lines.append(" · ".join(metrics))

    fc_h = ((snapshot.get("forecasts") or {}).get("horizons") or {})
    fc_parts = []
    for hk in ("12h", "1d", "1w"):
        if hk in fc_h and isinstance(fc_h[hk].get("target_price"), (int, float)):
            fc_parts.append(f"{hk}: ${fc_h[hk]['target_price']:,.0f} ({fc_h[hk]['expected_return_pct']:+.1f}%)")
    if fc_parts:
        lines.append("Dự đoán BTC: " + " · ".join(fc_parts))

    reasons = snapshot.get("notify_reasons") or snapshot.get("flags") or []
    if reasons:
        lines.append("• " + html.escape(" | ".join(str(r) for r in reasons[:3])))

    headline = (snapshot.get("ai") or {}).get("headline")
    if headline:
        lines.append(f"AI: {html.escape(str(headline))}")

    if project_id:
        lines.append(f"https://{project_id}.web.app")
    return "\n".join(lines)


def send_telegram_alert(tg_path: Path, snapshot: dict[str, Any], project_id: str | None = None) -> dict[str, Any]:
    bot_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if (not bot_token or not chat_id) and tg_path.exists():
        try:
            cfg = json.loads(tg_path.read_text(encoding="utf-8"))
            bot_token = bot_token or str(cfg.get("bot_token", "")).strip()
            chat_id = chat_id or str(cfg.get("chat_id", "")).strip()
        except Exception as exc:
            return {"sent": False, "error": f"bad config: {exc}"}

    if not bot_token or not chat_id or bot_token.startswith("YOUR_") or chat_id.startswith("YOUR_"):
        return {"sent": False, "skipped": True}

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": format_telegram_html(snapshot, project_id),
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return {"sent": bool(data.get("ok"))}
    except Exception as exc:
        safe_err = str(exc).replace(bot_token, "***")
        print(f"Telegram error: {safe_err}", file=sys.stderr)
        return {"sent": False, "error": safe_err}


def run_self_test() -> None:
    enc = to_firestore_value({"a": 1, "b": 2.5, "c": True, "d": None, "e": ["x", 3]})
    assert enc["mapValue"]["fields"]["a"] == {"integerValue": "1"}
    assert enc["mapValue"]["fields"]["b"] == {"doubleValue": 2.5}
    assert enc["mapValue"]["fields"]["c"] == {"booleanValue": True}
    assert enc["mapValue"]["fields"]["d"] == {"nullValue": None}
    assert enc["mapValue"]["fields"]["e"]["arrayValue"]["values"][0] == {"stringValue": "x"}
    msg = format_telegram_html(
        {
            "status": "RED",
            "reversal": {"zone": "CAPITULATION", "score": -65},
            "spot": {"price": 60000, "change_24h_pct": -3.2, "rsi14d": 22.1, "coinbase_premium_24h_pct": -0.05},
            "etf": {"flow_5d_usd": -1200000000},
            "onchain": {"mvrv": 1.13},
            "notify_reasons": ["A < B & C"],
        },
        "btc-radar-personal",
    )
    assert "A &lt; B &amp; C" in msg and "https://btc-radar-personal.web.app" in msg
    assert "CAPITULATION (-65)" in msg and "ETF 5D: -1200M" in msg and "MVRV: 1.13" in msg
    print("push_firebase.py self-test PASSED")


def main() -> int:
    parser = argparse.ArgumentParser(description="Upload BTC Radar snapshot to Firestore + FCM.")
    parser.add_argument("--snapshot", type=Path, default=DEFAULT_SNAPSHOT_PATH)
    parser.add_argument("--ai", type=Path, default=DEFAULT_AI_PATH)
    parser.add_argument(
        "--service-account",
        type=Path,
        default=Path(os.environ.get("FIREBASE_SERVICE_ACCOUNT", str(DEFAULT_SA_PATH))),
    )
    parser.add_argument("--telegram-config", type=Path, default=DEFAULT_TG_PATH)
    parser.add_argument("--force-notify", action="store_true", help="Send FCM & Telegram push even if should_notify is False.")
    parser.add_argument("--learning-only", action="store_true", help="Push only radar/learning (eval report + postmortem log).")
    parser.add_argument("--self-test", action="store_true", help="Run offline unit checks.")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return 0

    if not args.service_account.exists():
        print(
            f"SKIPPED Firebase push: chưa có file {args.service_account}. "
            "Xem README.md để tải Service Account JSON từ Firebase Console.",
            file=sys.stderr,
        )
        return 0

    if args.learning_only:
        token, project_id = get_access_token(args.service_account)
        learning_payload: dict[str, Any] = {}
        if DEFAULT_EVAL_PATH.exists():
            learning_payload["eval_report"] = json.loads(DEFAULT_EVAL_PATH.read_text(encoding="utf-8"))
        if DEFAULT_LEARNING_PATH.exists():
            learning_payload["learning_log"] = json.loads(DEFAULT_LEARNING_PATH.read_text(encoding="utf-8"))
        if DEFAULT_WEEKLY_PATH.exists():
            learning_payload["weekly_reports"] = json.loads(DEFAULT_WEEKLY_PATH.read_text(encoding="utf-8"))
        if learning_payload:
            write_firestore_doc(project_id, token, "radar/learning", learning_payload)
        print(json.dumps({"ok": True, "project_id": project_id, "pushed": "radar/learning"}, ensure_ascii=False))
        return 0

    if not args.snapshot.exists():
        print(f"Snapshot not found: {args.snapshot}", file=sys.stderr)
        return 1

    snapshot = json.loads(args.snapshot.read_text(encoding="utf-8"))
    if args.ai.exists():
        try:
            ai_data = json.loads(args.ai.read_text(encoding="utf-8"))
            snapshot["ai"] = ai_data
            if ai_data.get("urgent_alert") and not snapshot.get("should_notify"):
                snapshot["should_notify"] = True
                snapshot.setdefault("notify_reasons", []).append("AI urgent alert")
            # Persist merged snapshot locally
            args.snapshot.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception as exc:
            print(f"Warning: could not merge AI file {args.ai}: {exc}", file=sys.stderr)

    token, project_id = get_access_token(args.service_account)
    write_firestore_doc(project_id, token, "radar/latest", snapshot)
    write_firestore_doc(project_id, token, f"snapshots/{snapshot['id']}", snapshot)
    if DEFAULT_LEARNING_PATH.exists() or DEFAULT_EVAL_PATH.exists() or DEFAULT_WEEKLY_PATH.exists():
        learning_payload = {}
        for key, path in (
            ("eval_report", DEFAULT_EVAL_PATH),
            ("learning_log", DEFAULT_LEARNING_PATH),
            ("weekly_reports", DEFAULT_WEEKLY_PATH),
        ):
            if path.exists():
                try:
                    learning_payload[key] = json.loads(path.read_text(encoding="utf-8"))
                except Exception:
                    pass
        if learning_payload:
            write_firestore_doc(project_id, token, "radar/learning", learning_payload)

    fcm_stats = {"sent": 0, "pruned": 0, "failed": 0}
    tg_stats: dict[str, Any] = {"sent": False, "skipped": True}
    if snapshot.get("should_notify") or args.force_notify:
        fcm_stats = send_fcm_alerts(project_id, token, snapshot)
        tg_stats = send_telegram_alert(args.telegram_config, snapshot, project_id)

    print(
        json.dumps(
            {
                "ok": True,
                "project_id": project_id,
                "snapshot_id": snapshot["id"],
                "status": snapshot.get("status"),
                "notified": bool(snapshot.get("should_notify") or args.force_notify),
                "fcm": fcm_stats,
                "telegram": tg_stats,
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
