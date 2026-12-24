#!/usr/bin/env python3
"""Retired. The price forecast and its weight learning are gone: replayed on 2022-2026 they were right about 50% of the time.

Alerts are now scored by fetch_metrics.py itself (see risk_light.py). This file only keeps old automations from failing
and clears the last report, so they do not write a postmortem about it again and again.
"""

import json
from pathlib import Path

REPORT_PATH = Path(__file__).resolve().parent.parent / "state" / "eval_report.json"

if __name__ == "__main__":
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps({"evaluated_now_count": 0, "needs_postmortem": False, "significant_misses": [], "retired": True}), encoding="utf-8")
    print("Đã ngừng: app không còn dự báo giá. Cảnh báo được tự chấm trong fetch_metrics.py. Hãy tắt automation này.")
