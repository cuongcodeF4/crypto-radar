# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individual Spot crypto investors tracking Bitcoin (BTC) and Ethereum (ETH) on desktop or one-handed on mobile, seeking clear daily/hourly regime context without panic-selling bottoms or FOMO-buying tops.

## Product Purpose

A risk light for a lay Spot buyer: RED when at least two of five tested danger signs are on, YELLOW as a reminder not to chase, GREY when there is no warning. Every light is logged and scored after 14 days, and a buy limit slows impulsive buying. The app does not predict prices.

## Positioning

One verdict per coin with its own measured track record, shown next to how often the same fall happens on an ordinary day.

## Operating Context

- Runs hourly data collection (`collector/fetch_metrics.py`) and pushes snapshots to Firebase Firestore + FCM Web Push (`collector/push_firebase.py`).
- Static PWA hosted on Firebase Hosting (`$0` Spark Plan), restricted by Google Auth & Firestore owner rules.
- Bilingual interface (`vi` default + `en` toggle), supporting both fast 10-second check-ins (Simple mode) and deep multi-pillar analysis (Quant mode).

## Capabilities and Constraints

- **Assets**: Parallel monitoring of `BTC` and `ETH` with asset-specific 7 pillars, risk light, scorecard, and Spot suggestions.
- **Themes**: Streamlined to **4 curated themes (2 Dark · 2 Light)** (`obsidian-radar`, `emerald-terminal`, `arctic-wealth`, `swiss-editorial`) for peak contrast and visual polish.
- **Confirmed UX & Utility Features**:
  - Plain-language glossary tooltips/popovers explaining technical metrics (`MVRV`, `STH Cost Basis`, `SOPR`, `Coinbase Premium`, `Spot CVD`, `Options 30D Skew`, `DVOL`, `Retail L/S`, `US10Y`, `HY Spread`, `Stretch`).
  - **Risk light card** with the five danger signs and the record of the red light.
  - **Scorecard** of logged warnings, scored 14 days later.
  - **Simple vs. Quant Mode Toggle** + **Mobile Bottom Navigation Bar** (`>=44px` touch targets for one-handed thumb navigation).
  - **Interactive Spot / DCA Capital Sizer** translating live Radar signals and user capital into immediate tranche USD vs. cash reserve and strategy flip triggers.
- **Technical Constraint**: Pure static HTML/CSS/ES-module JS under `public/` with zero build step required for Firebase Hosting deployment.

## Brand Commitments

- Name: **Crypto Radar** (BTC & ETH Early-Warning Radar).
- Bilingual clarity (`VI` / `EN`), dark/light adaptability across 4 high-contrast themes.

## Evidence on Hand

- Live snapshot schema & values: `state/latest_snapshot.json`
- AI macro/ETF commentary: `state/latest_ai.json`
- Warning log and scores: `state/alerts.json`
- Existing PWA frontend: `public/index.html`, `public/styles.css`, `public/app.js`

## Product Principles

1. **Action before raw numbers**: Surface clear Spot posture and risk verdict before exposing 30+ quantitative indicators.
2. **Clarity over terminal cosplay**: Explain technical metrics in plain language via progressive tooltips without diluting data accuracy.
3. **Progressive disclosure**: Default to fast Simple scanability; unlock full 7-pillar Quant depth on demand.
4. **Honest uncertainty**: Show how often each warning was right, what an ordinary day looks like, and that red misses most big falls.
