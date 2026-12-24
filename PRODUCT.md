# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individual Spot crypto investors tracking Bitcoin (BTC) and Ethereum (ETH) on desktop or one-handed on mobile, seeking clear daily/hourly regime context without panic-selling bottoms or FOMO-buying tops.

## Product Purpose

Hourly early-warning market radar separating structural **Trend / Risk** (`GREEN`/`YELLOW`/`RED` across 7 quantitative pillars) from contrarian **Stretch / Reversal** (`-100 CAPITULATION` to `+100 EUPHORIA`), paired with volatility-calibrated 6-horizon price forecasts (`12h` to `1q`), actionable Spot allocation guidance, and self-auditing weekly accuracy postmortems.

## Positioning

Dual-axis separation of active institutional/macro flow risk vs. contrarian valuation stretch, backed by transparent self-scoring forecast ledgers and automated root-cause postmortems (`state/eval_report.json`, `state/weekly_reports.json`).

## Operating Context

- Runs hourly data collection (`collector/fetch_metrics.py`) and pushes snapshots to Firebase Firestore + FCM Web Push (`collector/push_firebase.py`).
- Static PWA hosted on Firebase Hosting (`$0` Spark Plan), restricted by Google Auth & Firestore owner rules.
- Bilingual interface (`vi` default + `en` toggle), supporting both fast 10-second check-ins (Simple mode) and deep multi-pillar analysis (Quant mode).

## Capabilities and Constraints

- **Assets**: Parallel monitoring of `BTC` and `ETH` with asset-specific 7 pillars, 6-horizon forecasts, and Spot suggestions.
- **Themes**: Streamlined to **4 curated themes (2 Dark · 2 Light)** (`obsidian-radar`, `emerald-terminal`, `arctic-wealth`, `swiss-editorial`) for peak contrast and visual polish.
- **Confirmed UX & Utility Features**:
  - Plain-language glossary tooltips/popovers explaining technical metrics (`MVRV`, `STH Cost Basis`, `SOPR`, `Coinbase Premium`, `Spot CVD`, `Options 30D Skew`, `DVOL`, `Retail L/S`, `US10Y`, `HY Spread`, `Stretch`).
  - Visual SVG **6-Horizon Forecast Trajectory Cone (`12h` → `1q`)** and **Key Price Support/Resistance Ladder** (`Realized Price`, `MA200W`, `MA200D`, `STH Cost Basis`, `EMA50W`, `90D High`).
  - **Simple vs. Quant Mode Toggle** + **Mobile Bottom Navigation Bar** (`>=44px` touch targets for one-handed thumb navigation).
  - **Interactive Spot / DCA Capital Sizer** translating live Radar signals and user capital into immediate tranche USD vs. cash reserve and strategy flip triggers.
- **Technical Constraint**: Pure static HTML/CSS/ES-module JS under `public/` with zero build step required for Firebase Hosting deployment.

## Brand Commitments

- Name: **Crypto Radar** (BTC & ETH Early-Warning Radar).
- Bilingual clarity (`VI` / `EN`), dark/light adaptability across 4 high-contrast themes.

## Evidence on Hand

- Live snapshot schema & values: `state/latest_snapshot.json`
- AI macro/ETF commentary: `state/latest_ai.json`
- Forecast evaluation & weekly audit ledgers: `state/eval_report.json`, `state/weekly_reports.json`
- Existing PWA frontend: `public/index.html`, `public/styles.css`, `public/app.js`

## Product Principles

1. **Action before raw numbers**: Surface clear Spot posture and risk verdict before exposing 30+ quantitative indicators.
2. **Clarity over terminal cosplay**: Explain technical metrics in plain language via progressive tooltips without diluting data accuracy.
3. **Progressive disclosure**: Default to fast Simple scanability; unlock full 7-pillar Quant depth on demand.
4. **Honest uncertainty**: Visualize confidence cones, invalidation levels, and forecast postmortem accuracy transparently.
