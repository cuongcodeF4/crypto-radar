import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { collection, doc, getDoc, getFirestore, initializeFirestore, limit, onSnapshot, orderBy, persistentLocalCache, persistentMultipleTabManager, query, setDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { getMessaging, getToken, isSupported, onMessage } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging.js";

import { BUY_LIMITS, buyAllowance } from "./buy-guard.js";

const $ = (id) => document.getElementById(id);

const HORIZON_ORDER = ["12h", "1d", "3d", "1w", "1m", "1q"];
const PILLAR_KEYS = ["spot_flow", "liquidity", "cycle", "derivatives", "macro", "equities", "onchain"];

const I18N = {
  vi: {
    login: "Đăng nhập",
    loginGoogle: "Đăng nhập bằng Google",
    logout: "Đăng xuất",
    authDesc: "Theo dõi 7 trụ cột định lượng, kế hoạch vốn Spot, phễu dự đoán 6 khung thời gian và hiệu suất AI hàng tuần cho BTC & ETH.",
    authHint: "Chỉ tài khoản Gmail chủ sở hữu trong Firestore Rules mới được phép truy cập.",
    menuLang: "Ngôn ngữ",
    menuTour: "Hướng dẫn nhanh",
    navOverview: "Tổng quan",
    navPillars: "7 Trụ",
    navForecast: "Dự phóng",
    navWeekly: "Tuần",
    navHistory: "Lịch sử",
    drawerRisk: "Cảnh báo rủi ro (Trend / Flow)",
    drawerRev: "Tín hiệu căng cực đoan",
    showAll: (n) => `Xem tất cả tín hiệu (${n})`,
    collapse: "Thu gọn tín hiệu",
    noSignals: "Chưa có cờ rủi ro hay nén cực đoan.",
    noRisk: "Không có cảnh báo rủi ro.",
    noRev: "Chưa chạm vùng quá bán/quá mua.",
    pillarsHeading: (s) => `7 Trụ Radar · ${s}`,
    pillarsSub: "Chạm từng quả cầu để xem chỉ số & hào quang cảnh báo",
    duePrefix: "Đáo hạn",
    bandLbl: "Biên",
    confLbl: "Tin cậy",
    driverLbl: "Động lực",
    sugWatchLbl: "Điều kiện nâng tỷ trọng",
    sugAiNoteLbl: "AI mới nhất",
    weeklyHeading: (s) => `Tuần & AI Score · ${s}`,
    weeklyMeta: (wk, rng) => `Tuần ${wk} (${rng})`,
    weeklyEmpty: "Chưa có dự đoán đáo hạn trong tuần này.",
    weeklyLessonsNone: "Chưa có bài học postmortem mới trong tuần này.",
    missedPrefix: "Bỏ sót:",
    histHeading: (s) => `Lịch sử 24 Nhịp · ${s}`,
    histSub: "Đồng bộ Firestore thời gian thực theo tài sản chọn",
    kpiEvalPending: "Chấm / Chờ",
    kpiMae: "MAE TB",
    kpiDirHit: "Đúng hướng",
    kpiInRange: "Trong biên",
    waitingDue: "Chờ hạn",
    bigMiss: "LỆCH",
    hitDir: "ĐÚNG",
    wrongDir: "SAI",
    allHorizons: "Tất cả",
    showDetail: "Chi tiết",
    hideDetail: "Thu gọn",
    showAllReports: (n) => `Xem tất cả (${n}) báo cáo`,
    collapseReports: (n) => `Thu gọn còn ${n} gần nhất`,
    expandAllDetails: "Mở chi tiết tất cả",
    collapseAllDetails: "Đóng tất cả chi tiết",
    showAllPm: (n) => `Xem tất cả bài học (${n})`,
    collapsePm: "Thu gọn bài học",
    wkSetShort: "Lập",
    wkEvalShort: "Chốt",
    errLbl: "Sai số",
    wkDetailLabels: {
      created: "Lập dự báo",
      evaluated: "Chốt đối chiếu",
      base: "Giá gốc lúc lập",
      target: "Mục tiêu dự báo",
      actual: "Giá thực tế lúc chốt",
      diff: "Chênh lệch thực tế",
      outcome: "Kết quả khung",
      drivers: "Động lực:",
      inRange: "Trong biên",
      outRange: "Ngoài biên",
      dirHit: "Đúng hướng",
      dirMiss: "Sai hướng",
    },
    horizons: { "12h": "12h", "1d": "1D", "3d": "3D", "1w": "1W", "1m": "1M", "1q": "1Q" },
    horizonNames: { "12h": "12 Giờ", "1d": "1 Ngày", "3d": "3 Ngày", "1w": "1 Tuần", "1m": "1 Tháng", "1q": "1 Quý" },
    factors: {
      trend_cycle: "Cấu trúc MA / STH",
      spot_flow: "Cầu Spot Mỹ / CVD",
      etf_liquidity: "ETF & Thanh khoản",
      derivatives: "Phái sinh (L/S · Skew)",
      macro_risk: "Vĩ mô (US10Y / HY)",
      equities_rel: "Phân kỳ QQQ / VIX",
      mean_reversion: "Lực hồi Stretch",
      onchain_value: "On-chain (MVRV)",
    },
  },
  en: {
    login: "Sign in",
    loginGoogle: "Sign in with Google",
    logout: "Sign out",
    authDesc: "Track 7 quantitative pillars, buy limits, 6-horizon price cones, and weekly AI accuracy for BTC & ETH.",
    authHint: "Access is restricted to the owner Gmail configured in Firestore Rules.",
    menuLang: "Language",
    menuTour: "Quick Tour",
    navOverview: "Overview",
    navPillars: "7 Pillars",
    navForecast: "Forecast",
    navWeekly: "Weekly",
    navHistory: "History",
    drawerRisk: "Risk Warnings (Trend / Flow)",
    drawerRev: "Contrarian Tension",
    showAll: (n) => `Show all signals (${n})`,
    collapse: "Collapse signals",
    noSignals: "No active risk flags or extreme signals.",
    noRisk: "No active risk flags.",
    noRev: "Not in extreme oversold/overheated zone.",
    pillarsHeading: (s) => `7 Radar Pillars · ${s}`,
    pillarsSub: "Tap any orb to inspect live readings & halo state",
    duePrefix: "Due",
    bandLbl: "Band",
    confLbl: "Conf",
    driverLbl: "Top driver",
    sugWatchLbl: "Next Flip Trigger",
    sugAiNoteLbl: "Latest AI View",
    weeklyHeading: (s) => `Weekly & AI Score · ${s}`,
    weeklyMeta: (wk, rng) => `Week ${wk} (${rng})`,
    weeklyEmpty: "No matured forecasts this week yet.",
    weeklyLessonsNone: "No postmortem lessons logged this week yet.",
    missedPrefix: "Missed catalyst:",
    histHeading: (s) => `History (24 Runs) · ${s}`,
    histSub: "Real-time Firestore history for active asset",
    kpiEvalPending: "Eval / Wait",
    kpiMae: "MAE",
    kpiDirHit: "Dir Hit",
    kpiInRange: "In Range",
    waitingDue: "Pending",
    bigMiss: "MISS",
    hitDir: "HIT",
    wrongDir: "MISS",
    allHorizons: "All",
    showDetail: "Details",
    hideDetail: "Hide",
    showAllReports: (n) => `Show all (${n}) reports`,
    collapseReports: (n) => `Show latest ${n}`,
    expandAllDetails: "Expand all details",
    collapseAllDetails: "Collapse all details",
    showAllPm: (n) => `Show all lessons (${n})`,
    collapsePm: "Collapse lessons",
    wkSetShort: "Set",
    wkEvalShort: "Eval",
    errLbl: "Err",
    wkDetailLabels: {
      created: "Forecasted At",
      evaluated: "Evaluated At",
      base: "Base Price",
      target: "Target Price",
      actual: "Actual Price",
      diff: "Price Diff",
      outcome: "Outcome",
      drivers: "Drivers:",
      inRange: "In Range",
      outRange: "Out of Range",
      dirHit: "Dir Hit",
      dirMiss: "Dir Miss",
    },
    horizons: { "12h": "12h", "1d": "1D", "3d": "3D", "1w": "1W", "1m": "1M", "1q": "1Q" },
    horizonNames: { "12h": "12h", "1d": "1 Day", "3d": "3 Days", "1w": "1 Week", "1m": "1 Month", "1q": "1 Quarter" },
    factors: {
      trend_cycle: "Trend (MA / STH)",
      spot_flow: "US Spot / CVD",
      etf_liquidity: "ETF & Liquidity",
      derivatives: "Derivatives",
      macro_risk: "Macro (US10Y / HY)",
      equities_rel: "QQQ Divergence",
      mean_reversion: "Stretch Reversal",
      onchain_value: "On-chain (MVRV)",
    },
  },
};

const GLOSSARY = {
  stretch: {
    titleVi: "Stretch / Đảo chiều (-100 đến +100)",
    titleEn: "Stretch / Reversal (-100 to +100)",
    defVi: "Đo độ lệch tâm lý & định giá ngắn hạn. Âm sâu (≤ -55) là quá bán hoảng loạn (Capitulation); dương cao (≥ +55) là FOMO hưng phấn (Euphoria).",
    defEn: "Measures short-term sentiment and valuation stretch. Deep negative (≤ -55) marks panic Capitulation; high positive (≥ +55) warns of Euphoria.",
    nowVi: (_s, a) => `Hiện tại ${a.reversal?.score ?? "--"} (${a.reversal?.zone || "UNKNOWN"}): ${(a.reversal?.score || 0) <= -55 ? "nhiều người đang hoảng — đừng bán vì hoảng, nhưng đây cũng không phải tín hiệu mua." : (a.reversal?.score || 0) >= 55 ? "đang rất nóng — đừng mua đuổi." : "đang ở vùng cân bằng."}`,
    nowEn: (_s, a) => `Currently ${a.reversal?.score ?? "--"} (${a.reversal?.zone || "UNKNOWN"}): ${(a.reversal?.score || 0) <= -55 ? "extreme fear — do not panic-sell, but this is not a buy signal either." : (a.reversal?.score || 0) >= 55 ? "very hot — do not chase." : "balanced territory."}`,
  },
  mvrv: {
    titleVi: "MVRV Ratio (Giá thị trường / Giá vốn mạng)",
    titleEn: "MVRV Ratio (Market Value / Realized Value)",
    defVi: "So sánh giá hiện tại với giá vốn trung bình toàn mạng lưới. Dưới 1.0–1.2 là vùng giá trị rẻ; trên 2.8–3.2 thường là vùng quá nóng chu kỳ.",
    defEn: "Compares market price against average on-chain cost basis. Below 1.0–1.2 signals deep value; above 2.8–3.2 signals cycle euphoria.",
    nowVi: (_s, a) => `MVRV hiện ở ${a.onchain?.mvrv ?? "--"}: ${(a.onchain?.mvrv ?? 2) <= 1.2 ? "giá đang gần hoặc dưới giá vốn trung bình của cả mạng. Rẻ hơn trước, nhưng không có nghĩa là đã hết giảm." : "đang có biên lãi dương trên toàn mạng."}`,
    nowEn: (_s, a) => `Current MVRV is ${a.onchain?.mvrv ?? "--"}: ${(a.onchain?.mvrv ?? 2) <= 1.2 ? "price is near or below the network cost basis. Cheaper than before, but not proof the fall is over." : "network sits comfortably in profit."}`,
  },
  sth_cost: {
    titleVi: "STH Cost Basis (Giá vốn người mua ngắn hạn)",
    titleEn: "STH Cost Basis (Short-Term Holder Cost)",
    defVi: "Giá mua trung bình của các ví giữ dưới 155 ngày. Khi giá thấp hơn mốc này, nhóm tay ngắn hạn đang gồng lỗ và hay bán hòa vốn khi giá hồi lên.",
    defEn: "Average entry of coins held <155 days. Below this level, recent buyers sit underwater and often sell into rallies.",
    nowVi: (s, a) => `Giá vốn STH đang ở ${fmtPrice(a.onchain?.sth_realized_price, s)} (tỷ lệ STH-MVRV ${a.onchain?.sth_mvrv ?? "--"}).`,
    nowEn: (s, a) => `STH Cost Basis sits at ${fmtPrice(a.onchain?.sth_realized_price, s)} (STH-MVRV ${a.onchain?.sth_mvrv ?? "--"}).`,
  },
  realized_price: {
    titleVi: "Realized Price (Giá vốn toàn mạng)",
    titleEn: "Realized Price (Network Cost Basis)",
    defVi: "Giá vốn trung bình tính từ lần di chuyển cuối cùng của toàn bộ coin. Giá BTC từng xuống dưới mốc này nhiều tháng, nên đây không phải đáy chắc chắn.",
    defEn: "Average on-chain acquisition price across all coins. BTC has traded below it for months at a time, so it is not a guaranteed floor.",
    nowVi: (s, a) => `Realized Price hiện ở ${fmtPrice(a.onchain?.realized_price, s)}.`,
    nowEn: (s, a) => `Realized Price sits at ${fmtPrice(a.onchain?.realized_price, s)}.`,
  },
  cb_prem: {
    titleVi: "Coinbase Premium (Dòng tiền Spot Mỹ)",
    titleEn: "Coinbase Premium (US Spot Bid)",
    defVi: "Chênh lệch giá giữa Coinbase (USD) và Binance (USDT). Đã trừ chênh lệch giá USDT. Dương: giá ở Mỹ cao hơn một chút; âm: thấp hơn. Bình thường chỉ dao động khoảng ±0,02%. Chỉ để tham khảo, chưa chứng minh được là báo trước giá.",
    defEn: "Spread between Coinbase USD and Binance USDT spot prices. Adjusted for the USDT price. Positive: slightly dearer in the US; negative: cheaper. It normally stays within about ±0.02%. Context only, not a proven early signal.",
    nowVi: (_s, a) => `24h ở ${fmtPct(a.spot?.coinbase_premium_24h_pct, 3)} / 7D ở ${fmtPct(a.spot?.coinbase_premium_7d_pct, 3)}.`,
    nowEn: (_s, a) => `24h at ${fmtPct(a.spot?.coinbase_premium_24h_pct, 3)} / 7D at ${fmtPct(a.spot?.coinbase_premium_7d_pct, 3)}.`,
  },
  spot_cvd: {
    titleVi: "Spot CVD (Chênh lệch khối lượng mua/bán chủ động)",
    titleEn: "Spot CVD (Cumulative Volume Delta)",
    defVi: "Tổng giá trị lệnh mua khớp trực tiếp trừ đi lệnh bán khớp trực tiếp trên thị trường Spot.",
    defEn: "Net market buy volume minus market sell volume on Spot exchanges.",
    nowVi: (_s, a) => `Spot CVD 24h: ${fmtM(a.spot?.spot_cvd_24h_usd)} · 7D: ${fmtM(a.spot?.spot_cvd_7d_usd)}.`,
    nowEn: (_s, a) => `Spot CVD 24h: ${fmtM(a.spot?.spot_cvd_24h_usd)} · 7D: ${fmtM(a.spot?.spot_cvd_7d_usd)}.`,
  },
  retail_ls: {
    titleVi: "Retail vs Top L/S Ratio (Tỷ lệ Long/Short)",
    titleEn: "Retail vs Top Trader Long/Short Ratio",
    defVi: "So sánh tỷ lệ tài khoản nhỏ lẻ đang Long với nhóm Top Trader. Khi Retail L/S > 2.2 lúc giá giảm, thị trường dễ bị quét thanh lý Long.",
    defEn: "Compares retail Long/Short crowding against top traders. Retail L/S > 2.2 in downtrends invites long-liquidation sweeps.",
    nowVi: (_s, a) => `Retail L/S = ${a.futures?.retail_ls_ratio ?? "--"} (${a.futures?.retail_long_pct ?? "--"}% Long) vs Top = ${a.futures?.top_ls_ratio ?? "--"}.`,
    nowEn: (_s, a) => `Retail L/S = ${a.futures?.retail_ls_ratio ?? "--"} (${a.futures?.retail_long_pct ?? "--"}% Long) vs Top = ${a.futures?.top_ls_ratio ?? "--"}.`,
  },
  dvol: {
    titleVi: "DVOL (Biến động kỳ vọng 30D)",
    titleEn: "DVOL (30-Day Implied Volatility)",
    defVi: "Chỉ số biến động kỳ vọng của thị trường quyền chọn Deribit, quyết định độ rộng dải xác suất dự phóng.",
    defEn: "Deribit 30D implied volatility gauge that calibrates forecast range width.",
    nowVi: (_s, a) => `DVOL hiện ở ${a.futures?.dvol ?? "--"} (24h: ${a.futures?.dvol_24h_chg ?? "--"}).`,
    nowEn: (_s, a) => `DVOL is ${a.futures?.dvol ?? "--"} (24h: ${a.futures?.dvol_24h_chg ?? "--"}).`,
  },
  opt_skew: {
    titleVi: "Options 30D Skew (Chênh lệch Put/Call)",
    titleEn: "Options 30D Skew (Put vs Call Premium)",
    defVi: "Đo nhu cầu mua bảo hiểm giảm giá (Put) so với kỳ vọng tăng (Call). Âm sâu (< -8%) thường gặp gần vùng sợ hãi cực độ.",
    defEn: "Measures downside Put demand relative to upside Calls.",
    nowVi: (_s, a) => `Skew 30D hiện ở ${fmtPct(a.futures?.options_skew_30d_pct, 1)}.`,
    nowEn: (_s, a) => `30D Skew sits at ${fmtPct(a.futures?.options_skew_30d_pct, 1)}.`,
  },
  us10y: {
    titleVi: "US10Y (Lợi suất trái phiếu Mỹ 10 năm)",
    titleEn: "US 10-Year Treasury Yield",
    defVi: "Thước đo chi phí vốn toàn cầu. Vượt > 4.6%–4.8% thường hút tiền khỏi Crypto và Tech.",
    defEn: "Global cost-of-capital benchmark. Yields above 4.6%–4.8% tighten financial conditions.",
    nowVi: (_s, _a, s) => `US10Y đang ở ${s.macro?.us10y?.value ?? "--"}% (Real Yield ${s.macro?.real_yield_10y ?? "--"}%).`,
    nowEn: (_s, _a, s) => `US10Y sits at ${s.macro?.us10y?.value ?? "--"}% (Real Yield ${s.macro?.real_yield_10y ?? "--"}%).`,
  },
  hy_spread: {
    titleVi: "HY Spread (Rủi ro tín dụng)",
    titleEn: "High-Yield Credit Spread",
    defVi: "Phản ánh rủi ro nợ doanh nghiệp Mỹ. Giãn rộng mạnh thường kéo tổ chức rút về tiền mặt.",
    defEn: "Measures corporate credit stress.",
    nowVi: (_s, _a, s) => `HY Spread hiện ở ${s.macro?.hy_spread_pct ?? "--"}%.`,
    nowEn: (_s, _a, s) => `Current HY Spread is ${s.macro?.hy_spread_pct ?? "--"}%.`,
  },
  mayer: {
    titleVi: "Mayer Multiple (Giá / MA200D)",
    titleEn: "Mayer Multiple (Price / MA200D)",
    defVi: "Tỷ lệ giá Spot chia cho MA200D. Dưới 0.85 là chiết khấu sâu lịch sử; trên 2.4 là vùng quá nóng.",
    defEn: "Spot price divided by 200-day MA.",
    nowVi: (_s, a) => `Mayer Multiple = ${a.spot?.mayer_multiple != null ? `${a.spot.mayer_multiple}x` : "--"}.`,
    nowEn: (_s, a) => `Mayer Multiple = ${a.spot?.mayer_multiple != null ? `${a.spot.mayer_multiple}x` : "--"}.`,
  },
};

const TOUR_DONE_KEY = "crypto_radar_tour_done_v12";

const TOUR_STEPS = [
  {
    view: "overview",
    selector: ".asset-pill",
    titleVi: "Chuyển nhanh BTC & ETH",
    descVi: "Theo dõi song song Bitcoin và Ethereum theo thời gian thực với bộ 7 trụ, phễu dự đoán 6 khung và gợi ý Spot riêng.",
    titleEn: "Switch Instantly Between BTC & ETH",
    descEn: "Monitor Bitcoin and Ethereum side by side with separate 7-pillar scores, forecast cones, and Spot guidance.",
    legendVi: [],
    legendEn: [],
  },
  {
    view: "overview",
    selector: "#ov-decision-rows",
    titleVi: "Ba câu hỏi trước khi mua hoặc bán",
    descVi: "Ba câu trả lời ngắn: Có nên bán vì hoảng? Đã an toàn để mua mạnh chưa? Và nên làm gì lúc này. App chỉ cảnh báo rủi ro, không xác nhận được đáy hay đỉnh.",
    titleEn: "Three Questions Before You Act",
    descEn: "Three short answers about risk. The app warns; it cannot confirm a bottom or a top.",
    legendVi: [],
    legendEn: [],
  },
  {
    view: "pillars",
    selector: "#pillar-orb-grid",
    titleVi: "12 Quả cầu 7 Trụ (Hào quang cảnh báo)",
    descVi: "Mỗi quả cầu phát sáng hào quang theo trạng thái (Đỏ = Xấu, Vàng = Cảnh giác, Xanh = Tốt). Chạm vào từng quả cầu để đọc chi tiết phía dưới.",
    titleEn: "12-Orb Radar Matrix with Status Halos",
    descEn: "Each orb radiates its live status halo (Red = Risk, Amber = Caution, Green = Healthy). Tap any orb to inspect its readings below.",
    legendVi: [],
    legendEn: [],
  },
  {
    view: "forecast",
    selector: "#forecast-section",
    titleVi: "Phễu dự phóng 6 khung (12h → 1Q)",
    descVi: "Bấm từng mốc thời gian hoặc chạm chấm trên phễu để xem mục tiêu, biên xác suất và động lực chính.",
    titleEn: "6-Horizon Forecast Cone",
    descEn: "Tap any horizon pill or SVG node to inspect target price, probability band, and top driver.",
    legendVi: [],
    legendEn: [],
  },
  {
    view: "forecast",
    selector: "#dca-section",
    titleVi: "Giới hạn tiền mua",
    descVi: "Nhập tổng vốn và ghi lại mỗi lần mua. App giới hạn mỗi lần 10% vốn, cách nhau 7 ngày, không quá 30% trong 30 ngày.",
    titleEn: "Buy Limit",
    descEn: "Enter your capital and log each buy. The limit is 10% per buy, 7 days apart, and 30% in 30 days.",
    legendVi: [],
    legendEn: [],
  },
  {
    view: "weekly",
    selector: "#accuracy-kpis",
    titleVi: "Tuần & Tự hiệu chỉnh AI",
    descVi: "Tự động chấm sai số mỗi 6h, cân chỉnh trọng số 8 nhân tố và ghi nhật ký Postmortem.",
    titleEn: "Weekly Audit & Self-Calibration",
    descEn: "Evaluates matured forecasts every 6h and adjusts factor weights automatically.",
    legendVi: [],
    legendEn: [],
  },
];

const state = {
  asset: "BTC",
  view: "overview",
  lang: localStorage.getItem("crypto_radar_lang") || "vi",
  buyDraft: "",
  capital: Math.max(100, Number(localStorage.getItem("crypto_radar_capital")) || 5000),
  activeHorizon: "1w",
  activeOrb: "spot_flow",
  selectedWeek: null,
  weeklyHorizonFilter: "ALL",
  weeklyShowAll: false,
  weeklyExpandedIds: {},
  weeklyShowAllPm: false,
  signalsExpanded: false,
  tourActive: false,
  tourStep: 0,
  snapshot: null,
  history: [],
  learningDoc: null,
};

const t = () => I18N[state.lang] || I18N.vi;
const fmtUsd = (v, digits = 0) => (typeof v === "number" ? `$${v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })}` : "--");
const fmtSignedUsd = (v, digits = 0) => (typeof v === "number" ? `${v >= 0 ? "+" : "-"}$${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })}` : "--");
const fmtPrice = (v, sym) => {
  if (typeof v !== "number") return "--";
  const d = sym === "ETH" || v < 5000 ? 2 : 0;
  return fmtUsd(v, d);
};
const fmtB = (v) => (typeof v === "number" ? `${v >= 0 ? "+" : ""}${(v / 1e9).toFixed(2)}B` : "--");
const fmtM = (v) => (typeof v === "number" ? `${v >= 0 ? "+" : ""}${(v / 1e6).toFixed(0)}M` : "--");
const fmtBps = (v) => (typeof v === "number" ? `${v >= 0 ? "+" : ""}${v.toFixed(0)}bps` : "--");
const fmtPct = (v, digits = 2) => (typeof v === "number" ? `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%` : "--");
const clsSign = (v) => (typeof v !== "number" ? "" : v > 0 ? "pos" : v < 0 ? "neg" : "");

function fmtShortVnTime(ts) {
  if (!ts) return "--";
  const m = String(ts).match(/^\d{4}-(\d{2})-(\d{2})\s+(\d{2}:\d{2})/);
  return m ? `${m[2]}/${m[1]} ${m[3]}` : String(ts).replace(" GMT+7", "");
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function termHtml(termKey, labelHtml) {
  return `<button type="button" class="term-btn" data-term="${termKey}">${labelHtml}<span class="term-q" aria-hidden="true">?</span></button>`;
}

function showBanner(msg) {
  const el = $("setup-banner");
  el.textContent = msg;
  el.classList.remove("hidden");
}

function hideBanner() {
  $("setup-banner").classList.add("hidden");
}

const CACHE_LATEST_KEY = "btc_radar_cache_latest_v1";
const CACHE_LEARNING_KEY = "btc_radar_cache_learning_v1";

function readCachedDoc(key, uid) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.uid === uid && parsed?.data ? parsed.data : null;
  } catch (_) {
    return null;
  }
}

function writeCachedDoc(key, uid, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ uid, data }));
  } catch (_) {}
}

function clearUserCache() {
  try {
    localStorage.removeItem(CACHE_LATEST_KEY);
    localStorage.removeItem(CACHE_LEARNING_KEY);
  } catch (_) {}
}

function setBootStatus(msg, showRetry = false) {
  const statusEl = $("boot-status");
  const retryEl = $("btn-boot-retry");
  if (statusEl && msg) statusEl.textContent = msg;
  if (retryEl) retryEl.classList.toggle("hidden", !showRetry);
}

function hideBootLoader() {
  window.__RADAR_READY = true;
  const loader = $("boot-loader");
  if (loader) loader.classList.add("hidden");
}

function safeRenderAll() {
  try {
    renderAll();
  } catch (err) {
    hideBootLoader();
    $("dashboard").classList.remove("hidden");
    showBanner(`Render error: ${err.message}`);
  }
}

function closeMenuPopover() {
  const pop = $("menu-popover");
  const btn = $("btn-menu");
  if (pop) pop.classList.add("hidden");
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function closeGlossary() {
  const pop = $("glossary-pop");
  if (pop) pop.classList.add("hidden");
}

function openGlossary(termKey, triggerEl) {
  const g = GLOSSARY[termKey];
  if (!g || !state.snapshot) return;
  const sym = state.asset;
  const asset = getAssetData(state.snapshot, sym) || {};
  const isEn = state.lang === "en";
  $("gl-title").textContent = isEn ? g.titleEn : g.titleVi;
  $("gl-def").textContent = isEn ? g.defEn : g.defVi;
  $("gl-now").textContent = isEn ? g.nowEn(sym, asset, state.snapshot) : g.nowVi(sym, asset, state.snapshot);

  const pop = $("glossary-pop");
  pop.classList.remove("hidden");
  const r = triggerEl.getBoundingClientRect();
  const pw = Math.min(350, window.innerWidth - 24);
  const ph = pop.offsetHeight || 190;
  const left = Math.max(12, Math.min(window.innerWidth - pw - 12, r.left));
  const top = (window.innerHeight - r.bottom > ph + 16) ? r.bottom + 8 : Math.max(12, r.top - ph - 8);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function getAssetData(snap, sym) {
  if (!snap) return null;
  if (snap.assets && snap.assets[sym]) return snap.assets[sym];
  if (sym === "BTC") {
    return {
      symbol: "BTC",
      status: snap.status,
      reversal: snap.reversal,
      pillars: snap.pillars,
      flags: snap.flags,
      spot: snap.spot,
      futures: snap.futures,
      etf: snap.etf,
      onchain: snap.onchain,
      forecasts: snap.forecasts,
      accuracy: snap.accuracy,
      spot_suggestion: snap.spot_suggestion,
      rel_qqq_1d_pct: snap.macro?.btc_qqq_rel_1d_pct,
      rel_qqq_5d_pct: snap.macro?.btc_qqq_rel_5d_pct,
    };
  }
  return null;
}

function applyLangStatic() {
  const tr = t();
  document.documentElement.lang = state.lang;
  $("menu-val-lang").textContent = state.lang.toUpperCase();
  $("menu-lbl-lang").textContent = tr.menuLang;
  $("menu-lbl-tour").textContent = tr.menuTour;
  const isSignedOut = $("dashboard").classList.contains("hidden");
  $("menu-lbl-auth").textContent = isSignedOut ? tr.login : tr.logout;
  $("auth-desc").textContent = tr.authDesc;
  $("auth-hint").textContent = tr.authHint;
  $("btn-auth-gate").textContent = tr.loginGoogle;
  $("lbl-drawer-risk").textContent = tr.drawerRisk;
  $("lbl-drawer-rev").textContent = tr.drawerRev;
  $("lbl-nav-overview").textContent = tr.navOverview;
  $("lbl-nav-pillars").textContent = tr.navPillars;
  $("lbl-nav-forecast").textContent = tr.navForecast;
  $("lbl-nav-weekly").textContent = tr.navWeekly;
  $("lbl-nav-history").textContent = tr.navHistory;
}

function setActiveView(view) {
  state.view = view;
  document.querySelectorAll(".nav-tab").forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle("active", on);
  });
  ["overview", "pillars", "forecast", "weekly", "history"].forEach((v) => {
    $(`view-${v}`).classList.toggle("hidden", v !== view);
  });
  const nav = $("bottom-nav");
  if (nav) {
    const isLightFooter = view === "overview" || view === "pillars" || view === "weekly";
    nav.classList.toggle("is-light-surface", isLightFooter);
  }
  closeGlossary();
  closeMenuPopover();
}

function renderOverview(sym, asset, snap) {
  const tr = t();
  const isEn = state.lang === "en";
  const spot = asset.spot || {};
  const rev = asset.reversal || {};
  const onchain = asset.onchain || {};
  const fng = snap.fear_greed || {};
  const sug = asset.spot_suggestion || {};
  const status = asset.status || "UNKNOWN";
  const revScore = typeof rev.score === "number" ? rev.score : 0;
  const revZone = rev.zone || "NEUTRAL";
  const tone = sug.tone || "wait";

  $("asset-price").textContent = fmtPrice(spot.price, sym);
  const chgEl = $("asset-chg24");
  chgEl.textContent = fmtPct(spot.change_24h_pct, 2);
  chgEl.className = `ov-delta mono ${(spot.change_24h_pct || 0) >= 0 ? "is-pos" : ""}`;

  $("ov-subtag").textContent = `${status} · ${revZone} ${revScore >= 0 ? "+" : ""}${revScore}`;
  $("asset-deltas").innerHTML =
    `<span>7D ${fmtPct(spot.change_7d_pct)}</span>` +
    `<span>30D ${fmtPct(spot.change_30d_pct)}</span>` +
    (fng.value != null ? `<span>F&amp;G ${fng.value}</span>` : "") +
    (spot.ethbtc ? `<span>ETH/BTC ${spot.ethbtc}</span>` : "");

  // 3 Q&A Decision Cards (Screen 1 Pearl Surface — direct answers without toggle switches)
  const mvrv = onchain.mvrv;
  const etf5d = asset.etf?.flow_5d_usd;

  let q1Ans, q1Tone, q1Why;
  if (revScore <= -55) {
    q1Ans = isEn ? "Do not sell out of panic" : "Đừng bán vì hoảng";
    q1Tone = "qa-tone-cold";
    q1Why = isEn
      ? `Price has fallen a lot and many people are panicking (Stretch ${revScore}). This is NOT a buy signal: price can still go lower.`
      : `Giá đã giảm sâu và nhiều người đang hoảng (Stretch ${revScore}). Đây KHÔNG phải tín hiệu mua: giá vẫn có thể giảm tiếp.`;
  } else if (revScore >= 55) {
    q1Ans = isEn ? "Very hot — do not add" : "Đang rất nóng — Đừng mua thêm";
    q1Tone = "qa-tone-amber";
    q1Why = isEn
      ? `Stretch is +${revScore}. If you already have a profit-taking plan, follow it; do not decide in a rush.`
      : `Stretch +${revScore}. Nếu đã có kế hoạch chốt lời từ trước thì làm đúng kế hoạch, không quyết định vội.`;
  } else if (status === "RED") {
    q1Ans = isEn ? "HIGH RISK — Do not add because it looks cheap" : "RỦI RO CAO — Đừng mua thêm vì thấy giá rẻ";
    q1Tone = "qa-tone-red";
    q1Why = isEn
      ? "The overall status is RED. This is a warning, not a sell order."
      : "Trạng thái chung đang RED. Đây là cảnh báo, không phải lệnh bán.";
  } else if (status === "UNKNOWN") {
    q1Ans = isEn ? "NO CALL — Incomplete Data" : "CHƯA RÕ — Thiếu dữ liệu";
    q1Tone = "qa-tone-amber";
    q1Why = isEn ? "Some data sources are down; wait for the next complete update." : "Một số nguồn dữ liệu đang lỗi; chờ lần cập nhật đủ dữ liệu.";
  } else {
    q1Ans = isEn ? "No reason to rush" : "Không có lý do để vội";
    q1Tone = "qa-tone-neutral";
    q1Why = isEn
      ? `Stretch (${revScore}) is not at an extreme.`
      : `Stretch (${revScore}) chưa tới mức cực đoan.`;
  }

  let q2Ans, q2Tone, q2Why;
  if (tone === "strong_buy" || tone === "buy") {
    q2Ans = isEn ? "NO — If you buy, keep it small" : "CHƯA — Nếu mua, chỉ mua phần nhỏ";
    q2Tone = "qa-tone-amber";
    q2Why = isEn
      ? "No signal here is strong enough for a big buy. A low price can still go lower."
      : "Không có tín hiệu nào đủ chắc để mua mạnh. Giá thấp vẫn có thể giảm tiếp.";
  } else if (status === "UNKNOWN") {
    q2Ans = isEn ? "NO CALL — Incomplete Data" : "CHƯA RÕ — Thiếu dữ liệu";
    q2Tone = "qa-tone-amber";
    q2Why = isEn
      ? "Some data sources are down, so Trend/Risk is unknown; wait for the next complete update."
      : "Một số nguồn dữ liệu đang lỗi nên chưa xác định được Trend/Risk; chờ lần cập nhật đủ dữ liệu.";
  } else if (status === "RED") {
    q2Ans = isEn ? "NO — Risk is high" : "CHƯA — Rủi ro đang cao";
    q2Tone = "qa-tone-red";
    q2Why = isEn
      ? `Trend/Risk is RED${etf5d != null ? `, 5-day ETF flow ${fmtM(etf5d)}` : ""}. Do not add just because price has fallen or is bouncing.`
      : `Trend/Risk đang RED${etf5d != null ? `, dòng tiền ETF 5 ngày ${fmtM(etf5d)}` : ""}. Đừng mua thêm chỉ vì giá đã giảm hay đang hồi.`;
  } else if (tone === "wait" || tone === "caution" || tone === "sell") {
    q2Ans = isEn ? "NO — Do not add now" : "CHƯA — Đừng mua thêm lúc này";
    q2Tone = "qa-tone-amber";
    q2Why = isEn ? "See what to do in card 3." : "Xem việc nên làm ở thẻ 3.";
  } else {
    q2Ans = isEn ? "NO SIGNAL — Nothing to do today" : "KHÔNG CÓ TÍN HIỆU — Hôm nay không cần làm gì";
    q2Tone = "qa-tone-neutral";
    q2Why = isEn
      ? "No signal does not mean it is safe. If you buy on a schedule, keep to the planned amount."
      : "Không có tín hiệu không có nghĩa là an toàn. Nếu bạn mua định kỳ thì giữ đúng số tiền đã định.";
  }

  const q3Ans = (isEn ? sug.label_en : sug.label_vi) || (isEn ? "Follow Discipline" : "Giữ kỷ luật vốn");
  const q3Tone = tone === "wait" || tone === "caution" || tone === "sell" ? "qa-tone-amber" : "qa-tone-cold";
  const q3Why = (isEn ? sug.allocation_en : sug.allocation_vi) || (isEn ? sug.rationale_en : sug.rationale_vi) || "--";

  const qaCards = [
    {
      q: isEn ? `1. Should I panic-sell ${sym}?` : `1. Có nên bán tháo ${sym} lúc này?`,
      a: q1Ans,
      tone: q1Tone,
      why: q1Why,
      orb: "orb-cobalt",
      icon: '<path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3Z"/><path d="M9 12l2 2 4-4"/>',
    },
    {
      q: isEn ? "2. Safe to buy aggressively?" : "2. Đã an toàn để gom mạnh chưa?",
      a: q2Ans,
      tone: q2Tone,
      why: q2Why,
      orb: "orb-periwinkle",
      icon: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>',
    },
    {
      q: isEn ? "3. What to do now?" : "3. Nên làm gì lúc này?",
      a: q3Ans,
      tone: q3Tone,
      why: q3Why,
      orb: "orb-indigo",
      icon: '<path d="M4 17l5-5 4 3 7-8"/><path d="M15 7h5v5"/>',
    },
  ];

  $("ov-decision-rows").innerHTML = qaCards.map((c) => `
    <article class="qa-pearl-card">
      <div class="qa-card-head">
        <div class="qa-orb-sm ${c.orb}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${c.icon}</svg></div>
        <div class="qa-q">${escapeHtml(c.q)}</div>
      </div>
      <div class="qa-a ${c.tone}">${escapeHtml(c.a)}</div>
      <div class="qa-why">${escapeHtml(c.why)}</div>
    </article>`).join("");

  // Signals & Flags Preview
  const fArr = Array.isArray(asset.flags) ? asset.flags : [];
  const rArr = Array.isArray(rev.signals) ? rev.signals : [];
  const total = fArr.length + rArr.length;
  const revCls = revScore <= 0 ? "chip-cold" : "chip-hot";
  const previewChips = [
    ...fArr.slice(0, 2).map((f) => `<span class="chip chip-risk">${escapeHtml(f)}</span>`),
    ...rArr.slice(0, 2).map((r) => `<span class="chip ${revCls}">${escapeHtml(r)}</span>`),
  ];
  $("signals-preview").innerHTML = previewChips.length ? previewChips.join("") : `<span class="muted">${tr.noSignals}</span>`;

  const toggleBtn = $("btn-toggle-signals");
  const drawer = $("signals-drawer");
  if (total > previewChips.length) {
    toggleBtn.classList.remove("hidden");
    $("signals-toggle-label").textContent = state.signalsExpanded ? tr.collapse : tr.showAll(total);
    toggleBtn.setAttribute("aria-expanded", String(state.signalsExpanded));
    drawer.classList.toggle("hidden", !state.signalsExpanded);
  } else {
    toggleBtn.classList.add("hidden");
    drawer.classList.add("hidden");
  }
  $("flags-list").innerHTML = fArr.length ? fArr.map((f) => `<li>${escapeHtml(f)}</li>`).join("") : `<li class="muted">${tr.noRisk}</li>`;
  $("reversal-list").innerHTML = rArr.length ? rArr.map((r) => `<li>${escapeHtml(r)}</li>`).join("") : `<li class="muted">${tr.noRev}</li>`;
}

function statusToOrbClasses(st) {
  if (st === "RED") return { orb: "orb-st-red", dot: "dot-red", pill: "red" };
  if (st === "YELLOW") return { orb: "orb-st-yellow", dot: "dot-yellow", pill: "yellow" };
  if (st === "GREEN") return { orb: "orb-st-green", dot: "dot-green", pill: "green" };
  return { orb: "orb-st-blue", dot: "dot-blue", pill: "" };
}

function renderPillarsView(sym, asset, snap) {
  const tr = t();
  const isEn = state.lang === "en";
  const spot = asset.spot || {};
  const fut = asset.futures || {};
  const etf = asset.etf || {};
  const onchain = asset.onchain || {};
  const pillars = asset.pillars || {};
  const macro = snap.macro || {};
  const stbl = snap.stablecoins || {};
  const fng = snap.fear_greed || {};
  const ai = snap.ai || {};
  const otherSym = sym === "BTC" ? "ETH" : "BTC";
  const otherAsset = getAssetData(snap, otherSym) || {};
  const px = spot.price;
  const lateDays = onchain.onchain_age_days;
  const lateNote = escapeHtml(onchain.onchain_date || "--") + (lateDays > 2 ? (isEn ? ` (${lateDays} days old)` : ` (cũ ${lateDays} ngày)`) : "");

  $("pillars-heading").textContent = tr.pillarsHeading(sym);
  $("pillars-sub").textContent = tr.pillarsSub;

  const coreStatuses = PILLAR_KEYS.map((k) => (k === "spot_flow" ? (pillars.spot_flow || pillars.sentiment) : pillars[k]));
  const redCount = coreStatuses.filter((x) => x === "RED").length;
  $("pillars-red-count").textContent = redCount > 0 ? `${redCount}${isEn ? "R" : "Đ"}` : "OK";

  const spotSt = pillars.spot_flow || pillars.sentiment || "UNKNOWN";
  const rel1d = asset.rel_qqq_1d_pct ?? macro.btc_qqq_rel_1d_pct;
  const rel5d = asset.rel_qqq_5d_pct ?? macro.btc_qqq_rel_5d_pct;
  const aggFund = fut.agg_funding_8h_pct ?? fut.funding_rate_8h_pct;
  const aggOi7d = fut.agg_oi_btc_7d_pct ?? fut.oi_btc_7d_pct;

  const orbs = [
    {
      key: "spot_flow",
      label: isEn ? "US Spot" : "Spot Mỹ",
      st: spotSt,
      icon: '<path d="M5 17l5-5 4 4 5-8"/><path d="M15 8h4v4"/>',
      title: isEn ? "6. Spot Flow & US Bid" : "6. Dòng tiền Spot Mỹ",
      rows: [
        { lbl: termHtml("cb_prem", "CB Prem 24h / 7D"), sub: isEn ? "Coinbase vs Binance price gap" : "Chênh giá Coinbase so với Binance", val: `${fmtPct(spot.coinbase_premium_24h_pct, 3)} / ${fmtPct(spot.coinbase_premium_7d_pct, 3)}` },
        { lbl: termHtml("spot_cvd", "Spot CVD 24h / 7D"), sub: isEn ? "Net aggressive spot volume delta" : "Chênh lệch mua/bán chủ động Spot", val: `${fmtM(spot.spot_cvd_24h_usd)} / ${fmtM(spot.spot_cvd_7d_usd)}` },
        { lbl: isEn ? "Vol Ratio / F&G" : "Vol 24h / F&G", sub: `Taker ${spot.spot_taker_buy_ratio_24h != null ? `${(spot.spot_taker_buy_ratio_24h * 100).toFixed(1)}%` : "--"} · BTC.D ${spot.btc_dominance_pct ?? "--"}%`, val: `${spot.spot_vol_ratio ?? "--"}x · ${fng.value ?? "--"}` },
      ],
    },
    {
      key: "liquidity",
      label: isEn ? "ETF & Flow" : "ETF & Tiền",
      st: pillars.liquidity || "UNKNOWN",
      icon: '<path d="M12 3s6 6.4 6 10.5a6 6 0 1 1-12 0C6 9.4 12 3 12 3Z"/>',
      title: isEn ? "3. ETF & Fresh Liquidity" : "3. ETF & Thanh khoản",
      rows: [
        { lbl: `${sym} ETF 5D / 20D`, sub: isEn ? `1D (${etf.last_date || "--"}): ${fmtM(etf.flow_1d_usd)}` : `Phiên cuối (${etf.last_date || "--"}): ${fmtM(etf.flow_1d_usd)}`, val: `${fmtM(etf.flow_5d_usd)} / ${sym === "ETH" ? fmtM(etf.flow_20d_usd) : fmtB(etf.flow_20d_usd)}` },
        { lbl: "Stablecoin 7D / 30D", sub: `USDT ${fmtB(stbl.usdt_change_30d_usd)} · USDC ${fmtB(stbl.usdc_change_30d_usd)}`, val: `${fmtB(stbl.change_7d_usd)} / ${fmtB(stbl.change_30d_usd)}` },
        { lbl: "US Net Liq (4W)", sub: isEn ? "Fed balance sheet minus TGA & RRP" : "Thanh khoản ròng hệ thống Mỹ", val: macro.us_net_liq_4w_b != null ? `${macro.us_net_liq_4w_b >= 0 ? "+" : ""}${macro.us_net_liq_4w_b}B` : "--" },
      ],
    },
    {
      key: "cycle",
      label: isEn ? "MA Cycle" : "Chu kỳ MA",
      st: pillars.cycle || "UNKNOWN",
      icon: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
      title: isEn ? "1. Cycle Structure" : "1. Cấu trúc xu hướng",
      rows: [
        { lbl: "MA200W / MA200D", sub: `EMA50W ${fmtPrice(spot.ema50w, sym)} · MA50D ${fmtPrice(spot.ma50d, sym)}`, val: `${fmtPrice(spot.ma200w, sym)} / ${fmtPrice(spot.ma200d, sym)}` },
        { lbl: "RSI(14) D / W", sub: isEn ? "Momentum stretch on Daily & Weekly" : "Độ nén RSI khung Ngày & Tuần", val: `${spot.rsi14d ?? "--"} / ${spot.rsi14w ?? "--"}` },
        { lbl: termHtml("mayer", "Mayer / BB Width"), sub: `Pi Ratio ${spot.pi_cycle_ratio ?? "--"} · RV30D ${spot.rv30d_ann_pct ?? "--"}%`, val: `${spot.mayer_multiple != null ? `${spot.mayer_multiple}x` : "--"} / ${spot.bb_width_20d_pct ?? "--"}%` },
      ],
    },
    {
      key: "derivatives",
      label: isEn ? "Derivatives" : "Phái sinh",
      st: pillars.derivatives || "UNKNOWN",
      icon: '<rect x="4" y="6" width="16" height="12" rx="3"/><path d="M8 14v-3M12 14V9M16 14v-2"/>',
      title: isEn ? "2. Derivatives & Options" : "2. Phái sinh & Options",
      rows: [
        { lbl: termHtml("retail_ls", "Retail vs Top L/S"), sub: `${fut.retail_long_pct ?? "--"}% Retail Long · OI 7D ${fmtPct(aggOi7d)}`, val: `${fut.retail_ls_ratio ?? "--"} vs ${fut.top_ls_ratio ?? "--"}` },
        { lbl: termHtml("opt_skew", "Options 30D Skew"), sub: `P/C OI Ratio ${fut.options_pc_oi_ratio ?? "--"}`, val: fmtPct(fut.options_skew_30d_pct, 1) },
        { lbl: termHtml("dvol", "Agg Funding / DVOL"), sub: `Q-Basis ${fmtPct(fut.quarterly_basis_ann_pct, 1)}`, val: `${fmtPct(aggFund, 4)} / ${fut.dvol ?? "--"}` },
      ],
    },
    {
      key: "macro",
      label: isEn ? "US Macro" : "Vĩ mô Mỹ",
      st: pillars.macro || "UNKNOWN",
      icon: '<path d="M4 19h16M6 19V9l6-4 6 4v10M10 14h4"/>',
      title: isEn ? "4. US Macro & Credit" : "4. Vĩ mô Mỹ & Tín dụng",
      rows: [
        { lbl: termHtml("us10y", "US10Y / Real Yield"), sub: `5D ${fmtBps(macro.us10y?.change_5d_bps)} · 20D ${fmtBps(macro.us10y?.change_20d_bps)}`, val: `${macro.us10y?.value ?? "--"}% / ${macro.real_yield_10y ?? "--"}%` },
        { lbl: "DXY / USDJPY (5D)", sub: isEn ? "USD strength & carry pressure" : "Sức mạnh USD & áp lực tỷ giá", val: `${macro.dxy?.value ?? "--"} (${fmtPct(macro.dxy?.change_5d_pct)})` },
        { lbl: termHtml("hy_spread", "HY Credit Spread"), sub: `HYG/IEF 5D ${fmtPct(macro.hyg_ief_ratio?.change_5d_pct)}`, val: `${macro.hy_spread_pct ?? "--"}%` },
      ],
    },
    {
      key: "equities",
      label: "QQQ / VIX",
      st: pillars.equities || "UNKNOWN",
      icon: '<rect x="3" y="5" width="18" height="13" rx="2"/><path d="M7 13l3-3 3 2 4-4"/>',
      title: isEn ? "5. Equities & Divergence" : "5. Chứng khoán & Phân kỳ",
      rows: [
        { lbl: "QQQ (1D / 5D)", sub: `SPX 1D ${fmtPct(macro.spx?.change_1d_pct)} · Gold ${fmtUsd(macro.gold?.value)}`, val: `${fmtPct(macro.qqq?.change_1d_pct)} / ${fmtPct(macro.qqq?.change_5d_pct)}` },
        { lbl: `${sym} vs QQQ (1D / 5D)`, sub: isEn ? "Relative crypto performance vs Nasdaq" : "Sức mạnh tương đối so với Nasdaq", val: `${fmtPct(rel1d)} / ${fmtPct(rel5d)}` },
        { lbl: "VIX Volatility", sub: isEn ? "Equity fear index" : "Chỉ số biến động chứng khoán Mỹ", val: macro.vix ? `${macro.vix.value}` : "--" },
      ],
    },
    {
      key: "onchain",
      label: "On-chain",
      st: pillars.onchain || "UNKNOWN",
      icon: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/><path d="M10 7h4v10h0"/>',
      title: sym === "ETH" ? (isEn ? "7. On-Chain & ETH TVL" : "7. On-Chain & TVL") : (isEn ? "7. On-Chain & Miners" : "7. Định giá On-chain"),
      rows: sym === "ETH"
        ? [
            { lbl: termHtml("mvrv", "ETH MVRV"), sub: isEn ? "Market / Network cost basis" : "Giá thị trường / giá vốn mạng", val: `${onchain.mvrv ?? "--"}` },
            { lbl: "Ethereum TVL", sub: `7D ${fmtPct(onchain.tvl_7d_pct)} · 30D ${fmtPct(onchain.tvl_30d_pct)}`, val: onchain.tvl_usd ? `$${(onchain.tvl_usd / 1e9).toFixed(2)}B` : "--" },
            { lbl: "ETH/BTC 30D", sub: `ETH.D ${spot.eth_dominance_pct ?? "--"}%`, val: fmtPct(spot.ethbtc_30d_pct) },
          ]
        : [
            { lbl: termHtml("mvrv", "MVRV / Realized"), sub: `${termHtml("realized_price", isEn ? "Network cost" : "Giá vốn toàn mạng")} · ${escapeHtml(onchain.mvrv_cm_date || "--")}`, val: `${onchain.mvrv ?? "--"} / ${fmtUsd(onchain.realized_price)}` },
            { lbl: termHtml("sth_cost", "STH Cost / Ratio"), sub: `${isEn ? "Holders &lt;155 days" : "Giá vốn người mua ngắn hạn"} · ${lateNote}`, val: `${fmtUsd(onchain.sth_realized_price)} / ${onchain.sth_mvrv ?? "--"}` },
            { lbl: "SOPR / Hash Ribbons", sub: `SOPR ${lateNote} · 30D ${onchain.hashrate_30d_ehs ?? "--"} vs 60D ${onchain.hashrate_60d_ehs ?? "--"}`, val: `${onchain.sopr ?? "--"} · ${onchain.hash_ribbons_state || "--"}` },
          ],
    },
    {
      key: "levels",
      label: isEn ? "Key Levels" : "Mốc giá",
      st: (typeof px === "number" && onchain.realized_price && px > onchain.realized_price) ? "GREEN" : "BLUE",
      icon: '<path d="M7 5v14M12 5h7M12 10h5M12 15h7"/>',
      title: isEn ? `Key Price Levels · ${sym}` : `Thang mốc giá · ${sym}`,
      rows: [
        { lbl: "MA200D / EMA50W", sub: px ? `${fmtPct(((spot.ma200d || px) / px - 1) * 100, 1)} vs Spot` : "--", val: `${fmtPrice(spot.ma200d, sym)} / ${fmtPrice(spot.ema50w, sym)}` },
        { lbl: "MA200W", sub: px && spot.ma200w ? `${fmtPct((spot.ma200w / px - 1) * 100, 1)} vs Spot` : "--", val: fmtPrice(spot.ma200w, sym) },
        { lbl: sym === "BTC" ? termHtml("realized_price", "Realized Price") : "MA50D / MA20D", sub: sym === "BTC" ? `STH Cost ${fmtPrice(onchain.sth_realized_price, sym)}` : "Short/Medium trend lines", val: sym === "BTC" ? fmtUsd(onchain.realized_price) : `${fmtPrice(spot.ma50d, sym)} / ${fmtPrice(spot.ma20d, sym)}` },
      ],
    },
    {
      key: "flags",
      label: isEn ? "Risk Flags" : "Cờ rủi ro",
      st: (asset.flags || []).length >= 3 ? "RED" : (asset.flags || []).length >= 1 ? "YELLOW" : "GREEN",
      icon: '<path d="M12 4L3 19h18L12 4Z"/><path d="M12 10v4"/>',
      title: isEn ? `Active Risk Flags (${(asset.flags || []).length})` : `Cờ cảnh báo đang bật (${(asset.flags || []).length})`,
      rows: (asset.flags || []).slice(0, 3).map((fl, i) => ({
        lbl: fl,
        sub: isEn ? "Deterministic risk detector" : "Cờ cảnh báo tự động",
        val: `#${i + 1}`,
      })).concat((asset.flags || []).length === 0 ? [{ lbl: tr.noRisk, sub: "--", val: "OK" }] : []),
    },
    {
      key: "ai",
      label: isEn ? "AI Brief" : "Chẩn đoán AI",
      st: "BLUE",
      icon: '<path d="M12 3l2.2 5.3L19.5 10l-5.3 2.2L12 17.5l-2.2-5.3L4.5 10l5.3-2.2L12 3Z"/>',
      title: isEn ? "AI Diagnosis & Catalysts" : "Chẩn đoán AI & Xúc tác",
      rows: [
        { lbl: ai.headline || (isEn ? "Awaiting AI run" : "Chờ phiên AI tiếp theo"), sub: ai.analyzed_at_vn || "--", val: "AI" },
      ],
      extraHtml: ai.verdict
        ? `<div class="sheet-note-card"><strong>${isEn ? "AI Verdict" : "Nhận định tổng hợp"}</strong>${escapeHtml(ai.verdict.split("\n")[0])}</div>` +
          (ai.invalidation ? `<div class="sheet-note-card"><strong>${isEn ? "Invalidation Trigger" : "Mốc vô hiệu hóa kịch bản"}</strong>${escapeHtml(ai.invalidation)}</div>` : "")
        : "",
    },
    {
      key: "eth",
      label: isEn ? `vs ${otherSym}` : `So ${otherSym}`,
      st: otherAsset.status || "BLUE",
      icon: '<path d="M12 3l6 9-6 3.5L6 12l6-9Z"/><path d="M6 14l6 7 6-7"/>',
      title: `${otherSym} Cross-Check`,
      rows: [
        { lbl: `${otherSym} Spot`, sub: `Stretch ${otherAsset.reversal?.score ?? "--"} (${otherAsset.reversal?.zone || "--"})`, val: `${fmtPrice(otherAsset.spot?.price, otherSym)} (${fmtPct(otherAsset.spot?.change_24h_pct)})` },
        { lbl: `${otherSym} 1W Forecast`, sub: otherAsset.spot_suggestion ? (isEn ? otherAsset.spot_suggestion.label_en : otherAsset.spot_suggestion.label_vi) : "--", val: fmtPrice(otherAsset.forecasts?.horizons?.["1w"]?.target_price, otherSym) },
        { lbl: "ETH/BTC (7D / 30D)", sub: isEn ? "Relative ETH vs BTC rotation" : "Tỷ giá tương đối ETH/BTC", val: `${spot.ethbtc ?? "--"} (${fmtPct(spot.ethbtc_7d_pct, 1)})` },
      ],
    },
    {
      key: "glossary",
      label: isEn ? "Glossary ?" : "Giải thích ?",
      st: "BLUE",
      icon: '<circle cx="12" cy="12" r="8"/><path d="M9.8 9.5a2.3 2.3 0 0 1 4.4.8c0 1.4-2.2 1.8-2.2 3.2"/><circle cx="12" cy="16.8" r="0.6" fill="currentColor"/>',
      title: isEn ? "Tap '?' Terms to Explain" : "Bấm vào dấu '?' để xem giải thích",
      rows: [
        { lbl: termHtml("stretch", "Stretch (-100 .. +100)"), sub: isEn ? "Tap for plain-English guide" : "Bấm '?' để đọc định nghĩa dễ hiểu", val: `${asset.reversal?.score ?? "--"}` },
        { lbl: termHtml("cb_prem", "Coinbase Premium"), sub: isEn ? "Coinbase vs Binance price gap" : "Chênh giá Coinbase so với Binance", val: fmtPct(spot.coinbase_premium_24h_pct, 3) },
        { lbl: termHtml("realized_price", "MVRV & Realized Price"), sub: isEn ? "Average network cost" : "Giá vốn trung bình toàn mạng lưới", val: `${onchain.mvrv ?? "--"}` },
      ],
    },
  ];

  $("pillar-orb-grid").innerHTML = orbs.map((o) => {
    const cls = statusToOrbClasses(o.st);
    const active = o.key === state.activeOrb;
    const dotHtml = o.key === "glossary" ? "" : `<span class="orb-status-dot ${cls.dot}"></span>`;
    return `
      <button type="button" class="orb-cell ${active ? "active" : ""}" data-orb="${o.key}">
        <span class="glass-orb ${cls.orb}">${dotHtml}<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${o.icon}</svg></span>
        <span class="orb-lbl">${escapeHtml(o.label)}</span>
      </button>`;
  }).join("");

  $("pillar-orb-grid").querySelectorAll("[data-orb]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeOrb = btn.dataset.orb;
      renderPillarsView(sym, asset, snap);
    });
  });

  const sel = orbs.find((o) => o.key === state.activeOrb) || orbs[0];
  const selCls = statusToOrbClasses(sel.st);
  $("sheet-title").textContent = sel.title;
  const badge = $("sheet-badge");
  badge.textContent = sel.st === "BLUE" ? "INFO" : sel.st;
  badge.className = `sheet-pill-btn ${selCls.pill}`;

  const orbTones = ["orb-indigo", "orb-cobalt", "orb-periwinkle"];
  $("sheet-rows").innerHTML = sel.rows.map((r, i) => `
    ${i > 0 ? '<div class="lilac-bar"></div>' : ""}
    <div class="pearl-row">
      <div class="pearl-orb ${orbTones[i % 3]}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">${sel.icon}</svg>
      </div>
      <div class="pearl-row-text">
        <div class="pearl-row-title">${r.lbl}</div>
        <div class="pearl-row-sub">${r.sub}</div>
      </div>
      <div class="pearl-row-right">
        <span class="sheet-pill-btn">${escapeHtml(String(r.val))}</span>
      </div>
    </div>`).join("");
  $("sheet-extra").innerHTML = sel.extraHtml || "";
}

function buildForecastConeSvg(sym, asset) {
  const fc = asset?.forecasts;
  if (!fc || !fc.horizons) return "";
  const tr = t();
  const basePx = fc.base_price || asset.spot?.price || 0;
  const pts = [
    { k: "Spot", xLbl: state.lang === "en" ? "Now" : "Hiện", target: basePx, low: basePx, high: basePx },
    ...HORIZON_ORDER.map((k) => {
      const h = fc.horizons[k];
      return h ? { k, xLbl: tr.horizons[k] || k, target: h.target_price, low: h.low_price, high: h.high_price } : null;
    }).filter(Boolean),
  ];
  if (pts.length < 2) return "";

  const W = 420, H = 148, padL = 48, padR = 16, padT = 14, padB = 26;
  const allY = pts.flatMap((p) => [p.low, p.high]);
  if (asset.spot?.ma200w && asset.spot.ma200w < Math.max(...allY) * 1.15) allY.push(asset.spot.ma200w);
  if (asset.onchain?.realized_price && asset.onchain.realized_price > Math.min(...allY) * 0.85) allY.push(asset.onchain.realized_price);

  const minY = Math.min(...allY) * 0.985;
  const maxY = Math.max(...allY) * 1.015;
  const xOf = (i) => padL + (i / (pts.length - 1)) * (W - padL - padR);
  const yOf = (v) => padT + (1 - (v - minY) / (maxY - minY || 1)) * (H - padT - padB);

  const upper = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.high).toFixed(1)}`);
  const lower = [...pts].reverse().map((p, ri) => `${xOf(pts.length - 1 - ri).toFixed(1)},${yOf(p.low).toFixed(1)}`);
  const poly = [...upper, ...lower].join(" ");
  const line = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.target).toFixed(1)}`).join(" ");

  const yTicks = [maxY, (maxY + minY) / 2, minY].map((v) => {
    const y = yOf(v);
    const lbl = sym === "BTC" ? `$${(v / 1000).toFixed(0)}k` : `$${v.toFixed(0)}`;
    return `<text x="${padL - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="rgba(202,218,248,0.72)">${lbl}</text>`;
  }).join("");

  const nodes = pts.map((p, i) => {
    const cx = xOf(i), cy = yOf(p.target);
    const isAct = p.k === state.activeHorizon;
    const fill = i === 0 ? "#ffffff" : isAct ? "#38e8ff" : "#64b5ff";
    return `
      <g class="cone-node" data-h="${p.k}" style="cursor:${i > 0 ? "pointer" : "default"}">
        <line x1="${cx.toFixed(1)}" y1="${padT}" x2="${cx.toFixed(1)}" y2="${H - padB}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
        <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="12" font-weight="${isAct ? "700" : "500"}" fill="${isAct ? "#7ce8ff" : "rgba(202,218,248,0.72)"}">${escapeHtml(p.xLbl)}</text>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isAct ? 6 : 4}" fill="${fill}" stroke="#16223b" stroke-width="2"/>
      </g>`;
  }).join("");

  return `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="6-Horizon Price Forecast Cone">
      <defs>
        <linearGradient id="coneSky" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#38e8ff" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#60a5fa" stop-opacity="0.12"/>
        </linearGradient>
      </defs>
      ${yTicks}
      <polygon points="${poly}" fill="url(#coneSky)"/>
      <polyline points="${line}" fill="none" stroke="#68e6ff" stroke-width="2.2" stroke-dasharray="5 4"/>
      ${nodes}
    </svg>`;
}

function renderForecastView(sym, asset, snap) {
  const tr = t();
  const isEn = state.lang === "en";
  const fc = asset?.forecasts;
  if (!fc || !fc.horizons) {
    $("fc-px").textContent = "--";
    $("fc-meta").textContent = "--";
    $("fc-band").textContent = "--";
    $("forecast-scrubber").innerHTML = "";
    $("forecast-cone-wrap").innerHTML = "";
    $("fc-driver-line").textContent = "--";
  } else {
    $("fc-model-pill").textContent = fc.model_version || "v3.1";
    if (!fc.horizons[state.activeHorizon]) state.activeHorizon = HORIZON_ORDER.find((k) => fc.horizons[k]) || "1w";
    const activeH = fc.horizons[state.activeHorizon];
    $("fc-px").textContent = fmtPrice(activeH?.target_price, sym);
    $("fc-meta").textContent = `${tr.horizonNames[state.activeHorizon] || state.activeHorizon} (${fmtPct(activeH?.expected_return_pct, 2)}) · ${tr.confLbl} ${activeH?.confidence_pct ?? "--"}%`;
    $("fc-band").textContent = `${tr.bandLbl}: ${fmtPrice(activeH?.low_price, sym)} – ${fmtPrice(activeH?.high_price, sym)}`;

    $("forecast-scrubber").innerHTML = HORIZON_ORDER.map((hk) => {
      const h = fc.horizons[hk];
      if (!h) return "";
      const retCls = h.direction === "UP" ? "pos" : h.direction === "DOWN" ? "neg" : "muted";
      return `
        <button type="button" class="fc-scrub-pill ${state.activeHorizon === hk ? "active" : ""}" data-scrub="${hk}">
          <span>${escapeHtml(tr.horizons[hk] || hk)}</span>
          <span class="mono ${retCls}">${fmtPct(h.expected_return_pct, 1)}</span>
        </button>`;
    }).join("");

    $("forecast-cone-wrap").innerHTML = buildForecastConeSvg(sym, asset);
    const driversText = (activeH?.drivers || []).join(" · ") || "--";
    $("fc-driver-line").innerHTML = `<strong>${tr.driverLbl}:</strong> ${escapeHtml(driversText)}`;

    $("forecast-scrubber").querySelectorAll("[data-scrub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeHorizon = btn.dataset.scrub;
        renderForecastView(sym, asset, snap);
      });
    });
    $("forecast-cone-wrap").querySelectorAll(".cone-node[data-h]").forEach((node) => {
      const hk = node.dataset.h;
      if (hk === "Spot") return;
      node.addEventListener("click", () => {
        state.activeHorizon = hk;
        renderForecastView(sym, asset, snap);
      });
    });
  }

  renderBuyGuard(sym, asset, snap);
}

const BUYS_KEY = "crypto_radar_buys";
const MAX_SNAPSHOT_AGE_H = 6; // the collector runs every 2 hours

function loadBuys() {
  try {
    const list = JSON.parse(localStorage.getItem(BUYS_KEY) || "[]");
    return Array.isArray(list) ? list.filter((b) => Number.isFinite(b?.at) && b?.usd > 0) : [];
  } catch (_) {
    return [];
  }
}

// How much may be bought now, given what the user already logged as bought
function renderBuyGuard(sym, asset, snap) {
  const isEn = state.lang === "en";
  const sug = asset.spot_suggestion || {};
  const cap = Math.max(100, Number(state.capital) || 5000);
  const buys = loadBuys();
  const ageH = (Date.now() - Date.parse(snap?.timestamp_utc)) / 3600000;
  const isOld = !(ageH <= MAX_SNAPSHOT_AGE_H);
  const a = buyAllowance(cap, buys, Date.now(), !isOld && (sug.tone === "buy" || sug.tone === "strong_buy"));
  const day = (ms) => new Date(ms).toLocaleDateString(isEn ? "en-GB" : "vi-VN", { day: "2-digit", month: "2-digit" });
  const why = {
    signal: isOld
      ? (isEn ? `Data is over ${MAX_SNAPSHOT_AGE_H} hours old. Wait for an update` : `Dữ liệu cũ hơn ${MAX_SNAPSHOT_AGE_H} giờ, chờ cập nhật`)
      : (isEn ? "The app advises not to add right now" : "App đang khuyên chưa mua thêm"),
    gap: isEn ? `Bought recently. Next buy from ${day(a.nextAt)}` : `Vừa mua gần đây. Lần tiếp theo từ ${day(a.nextAt)}`,
    cap: isEn ? `30-day cap reached. Opens again ${day(a.nextAt)}` : `Đã chạm trần 30 ngày. Mở lại từ ${day(a.nextAt)}`,
  }[a.reason] || (isEn ? "Optional, not a recommendation to buy" : "Mức tối đa, không phải lời khuyên nên mua");
  const pct = (x) => Math.round(x * 100);

  const box = $("dca-sizer-container");
  box.innerHTML = `
    <div class="dca-glass-panel">
      <div class="dca-cap-row">
        <label for="cap-input" style="font-size:0.8rem;font-weight:700;color:#dbe7ff">${isEn ? "Total capital ($):" : "Tổng vốn ($):"}</label>
        <input id="cap-input" class="cap-input" type="number" min="100" step="100" value="${cap}" />
        ${[1000, 5000, 10000, 25000].map((v) => `
          <button type="button" class="preset-btn ${cap === v ? "active" : ""}" data-cap="${v}">$${v / 1000}k</button>
        `).join("")}
      </div>

      <div class="glass-card-row">
        <div class="halo-orb halo-amber">${pct(a.usd / cap)}%</div>
        <div class="g-row-mid">
          <div class="g-row-title">${isEn ? "Most you may buy now" : "Được mua tối đa lúc này"}</div>
          <div class="g-row-sub" id="buy-why">${escapeHtml(why)}</div>
        </div>
        <div class="g-row-right" id="buy-max">${fmtUsd(a.usd)}</div>
      </div>

      <div class="glass-card-row">
        <div class="halo-orb halo-cyan">30D</div>
        <div class="g-row-mid">
          <div class="g-row-title">${isEn ? "Bought in the last 30 days" : "Đã mua trong 30 ngày qua"}</div>
          <div class="g-row-sub">${isEn ? "Cap" : "Trần"} ${fmtUsd(a.capUsd)} (${pct(BUY_LIMITS.windowCap)}% ${isEn ? "of capital, BTC + ETH" : "vốn, tính chung BTC và ETH"})</div>
        </div>
        <div class="g-row-right" id="buy-spent">${fmtUsd(a.spent)}</div>
      </div>

      <div class="dca-cap-row">
        <label for="buy-input" style="font-size:0.8rem;font-weight:700;color:#dbe7ff">${isEn ? "I just bought ($):" : "Tôi vừa mua ($):"}</label>
        <input id="buy-input" class="cap-input" type="number" min="1" step="any" value="${escapeHtml(state.buyDraft)}" />
        <button type="button" class="preset-btn" id="btn-buy-log">${isEn ? "Log it" : "Ghi lại"}</button>
        ${buys.length ? `<button type="button" class="preset-btn" id="btn-buy-undo">${isEn ? "Undo last" : "Xóa lần ghi cuối"}</button>` : ""}
      </div>
      <div class="g-row-sub">${isEn
        ? `Rule: at most ${pct(BUY_LIMITS.perBuy)}% per buy, ${BUY_LIMITS.gapDays} days apart. Log every buy, including buys the app did not suggest. Saved on this device only; the app never buys for you.`
        : `Quy tắc: mỗi lần tối đa ${pct(BUY_LIMITS.perBuy)}% vốn, cách nhau ${BUY_LIMITS.gapDays} ngày. Hãy ghi mọi lần mua, kể cả khi app không gợi ý. Chỉ lưu trên máy này; app không tự mua.`}</div>
    </div>`;

  const setCapital = (val) => {
    if (!(val >= 100)) return;
    state.capital = val;
    localStorage.setItem("crypto_radar_capital", String(val));
    renderBuyGuard(sym, asset, snap);
  };
  const saveBuys = (list) => {
    state.buyDraft = "";
    localStorage.setItem(BUYS_KEY, JSON.stringify(list));
    renderBuyGuard(sym, asset, snap);
  };
  box.querySelectorAll("[data-cap]").forEach((b) => b.addEventListener("click", () => setCapital(Number(b.dataset.cap))));
  $("cap-input").addEventListener("change", (e) => setCapital(Number(e.target.value)));
  // Kept in state so a data refresh does not wipe the amount being typed
  $("buy-input").addEventListener("input", (e) => { state.buyDraft = e.target.value; });
  // Read the log again on click: another tab may have added a buy
  $("btn-buy-log").addEventListener("click", () => {
    const usd = Number($("buy-input").value);
    if (usd > 0) saveBuys([...loadBuys(), { at: Date.now(), usd, sym }]);
  });
  $("btn-buy-undo")?.addEventListener("click", () => saveBuys(loadBuys().slice(0, -1)));
}

function renderWeeklyView(sym, asset, snap) {
  const tr = t();
  $("weekly-heading").textContent = tr.weeklyHeading(sym);
  const weeklyDoc = state.learningDoc?.weekly_reports;
  const weeks = weeklyDoc?.weeks || [];
  const evalAcc = state.learningDoc?.eval_report?.accuracy?.[sym] || asset?.accuracy || { evaluated_total: 0, pending_total: 0, recent: [] };
  const learning = snap?.learning || {};
  const modelVer = state.learningDoc?.eval_report?.model_version || learning.model_version || asset?.forecasts?.model_version || "v3.1";

  $("weekly-cal-count").textContent = String(learning.total_weight_updates ?? 0);
  $("weekly-model-badge").textContent = modelVer;

  let activeWk = null;
  if (weeks.length) {
    if (!state.selectedWeek || !weeks.some((w) => w.week_id === state.selectedWeek)) {
      state.selectedWeek = weeks[0].week_id;
    }
    activeWk = weeks.find((w) => w.week_id === state.selectedWeek) || weeks[0];
    $("weekly-meta").textContent = tr.weeklyMeta(activeWk.week_id, activeWk.week_range);
    $("week-selector").innerHTML = weeks.slice(0, 5).map((w) => `
      <button type="button" class="week-pill ${w.week_id === activeWk.week_id ? "active" : ""}" data-week="${escapeHtml(w.week_id)}">${escapeHtml(w.week_id)}</button>
    `).join("");
    $("week-selector").querySelectorAll(".week-pill").forEach((b) => {
      b.addEventListener("click", () => {
        state.selectedWeek = b.dataset.week;
        state.weeklyHorizonFilter = "ALL";
        state.weeklyShowAll = false;
        renderWeeklyView(sym, asset, snap);
      });
    });
  } else {
    $("weekly-meta").textContent = tr.weeklyEmpty;
    $("week-selector").innerHTML = "";
  }

  const aData = activeWk?.assets?.[sym] || {};
  const evCnt = aData.evaluated_count ?? evalAcc.evaluated_total ?? 0;
  const pendCnt = aData.pending_count ?? evalAcc.pending_total ?? 0;
  const maeVal = aData.mae_pct ?? evalAcc.mae_pct;
  const hitVal = aData.direction_hit_pct ?? evalAcc.direction_hit_pct;
  const rngVal = aData.in_range_pct ?? evalAcc.in_range_pct;

  $("accuracy-kpis").innerHTML = [
    { val: `${evCnt}/${pendCnt}`, lbl: tr.kpiEvalPending, color: "#f4f7ff" },
    { val: maeVal != null ? `${maeVal}%` : "--", lbl: tr.kpiMae, color: "#f4f7ff" },
    { val: hitVal != null ? `${hitVal}%` : tr.waitingDue, lbl: tr.kpiDirHit, color: hitVal >= 55 ? "#6ef7c0" : "#ffd180" },
    { val: rngVal != null ? `${rngVal}%` : "--", lbl: tr.kpiInRange, color: rngVal >= 60 ? "#6ef7c0" : "#f4f7ff" },
  ].map((k) => `
    <div class="kpi-orb-cell">
      <div class="kpi-circle" style="color:${k.color}">${escapeHtml(k.val)}</div>
      <span class="kpi-circle-lbl">${escapeHtml(k.lbl)}</span>
    </div>`).join("");

  const feats = asset?.forecasts?.features || {};
  $("factors-grid").innerHTML = Object.entries(tr.factors).map(([k, label]) => {
    const v = typeof feats[k] === "number" ? feats[k] : 0;
    const pct = Math.min(50, Math.abs(v) * 50);
    const fillHtml = v >= 0
      ? `<div class="f-fill-pos" style="width:${pct}%"></div>`
      : `<div class="f-fill-neg" style="width:${pct}%"></div>`;
    const color = v > 0.05 ? "#6ef7c0" : v < -0.05 ? "#ff9aa8" : "#cbd5e1";
    return `
      <div class="f-row">
        <span class="f-name">${escapeHtml(label)}</span>
        <div class="f-track">${fillHtml}</div>
        <span class="f-val" style="color:${color}">${v >= 0 ? "+" : ""}${v.toFixed(2)}</span>
      </div>`;
  }).join("");

  const items = aData.items || evalAcc.recent || [];
  const dDigits = sym === "ETH" ? 2 : 0;
  const horizonCounts = {};
  items.forEach((r) => {
    const hk = r.horizon || "other";
    horizonCounts[hk] = (horizonCounts[hk] || 0) + 1;
  });
  const presentHorizons = HORIZON_ORDER.filter((hk) => horizonCounts[hk]);
  if (state.weeklyHorizonFilter !== "ALL" && !horizonCounts[state.weeklyHorizonFilter]) {
    state.weeklyHorizonFilter = "ALL";
  }

  $("weekly-horizon-filters").innerHTML = items.length
    ? [
        `<button type="button" class="wk-filter-pill ${state.weeklyHorizonFilter === "ALL" ? "active" : ""}" data-wk-filter="ALL">${escapeHtml(tr.allHorizons)} (${items.length})</button>`,
        ...presentHorizons.map((hk) => `
          <button type="button" class="wk-filter-pill ${state.weeklyHorizonFilter === hk ? "active" : ""}" data-wk-filter="${hk}">${escapeHtml(tr.horizons[hk] || hk)} (${horizonCounts[hk]})</button>
        `),
      ].join("")
    : "";

  $("weekly-horizon-filters").querySelectorAll("[data-wk-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.weeklyHorizonFilter = btn.dataset.wkFilter;
      state.weeklyShowAll = false;
      renderWeeklyView(sym, asset, snap);
    });
  });

  const filtered = state.weeklyHorizonFilter === "ALL"
    ? items
    : items.filter((r) => r.horizon === state.weeklyHorizonFilter);
  const DEFAULT_SHOW = 6;
  const visible = state.weeklyShowAll ? filtered : filtered.slice(0, DEFAULT_SHOW);
  const getKey = (r, i) => String(r.id || `${r.horizon || "h"}-${r.evaluated_at_vn || r.created_at_vn || i}`);
  const orbTones = ["orb-indigo", "orb-cobalt", "orb-periwinkle"];
  const dl = tr.wkDetailLabels;

  $("weekly-eval-rows").innerHTML = visible.length
    ? visible.map((r, i) => {
        const key = getKey(r, i);
        const isOpen = !!state.weeklyExpandedIds[key];
        const pillCls = r.significant_miss ? "red" : r.direction_hit ? "green" : "yellow";
        const pillTxt = r.significant_miss ? tr.bigMiss : r.direction_hit ? tr.hitDir : tr.wrongDir;
        const diffTxt = typeof r.price_diff_usd === "number" ? fmtSignedUsd(r.price_diff_usd, dDigits) : "--";
        const errTxt = r.error_pct != null ? `${Math.abs(r.error_pct).toFixed(2)}%` : "--";
        const timeRange = (r.created_at_vn && r.evaluated_at_vn)
          ? `${tr.wkSetShort} ${fmtShortVnTime(r.created_at_vn)} → ${tr.wkEvalShort} ${fmtShortVnTime(r.evaluated_at_vn)}`
          : fmtShortVnTime(r.evaluated_at_vn || r.created_at_vn || "--");
        const driversHtml = Array.isArray(r.drivers) && r.drivers.length
          ? `<div class="wk-drivers-wrap"><span class="wk-kv-lbl">${escapeHtml(dl.drivers)}</span>${r.drivers.map((d) => `<span class="wk-driver-tag">${escapeHtml(d)}</span>`).join("")}</div>`
          : "";
        return `
          <div class="wk-report-item">
            <div class="wk-report-main">
              <div class="pearl-orb ${orbTones[i % 3]}"><span class="mono" style="font-size:0.75rem;font-weight:700">${escapeHtml(tr.horizons[r.horizon] || r.horizon || "--")}</span></div>
              <div class="pearl-row-text">
                <div class="wk-time-line">${escapeHtml(timeRange)}</div>
                <div class="pearl-row-title">${fmtPrice(r.target_price, sym)} (${fmtPct(r.predicted_return_pct, 1)}) → ${fmtPrice(r.actual_price, sym)} (${fmtPct(r.actual_return_pct, 1)})</div>
                <div class="pearl-row-sub">${diffTxt} · ${tr.errLbl} ${errTxt}</div>
              </div>
              <div class="wk-report-actions">
                <span class="sheet-pill-btn ${pillCls}">${pillTxt}</span>
                <button type="button" class="wk-detail-btn" data-wk-key="${escapeHtml(key)}" aria-expanded="${isOpen}">${isOpen ? tr.hideDetail : tr.showDetail}</button>
              </div>
            </div>
            ${isOpen ? `
              <div class="wk-detail-drawer">
                <div class="wk-detail-grid">
                  <div class="wk-detail-kv"><span class="wk-kv-lbl">${escapeHtml(dl.created)}</span><span class="wk-kv-val">${escapeHtml(r.created_at_vn || "--")}</span></div>
                  <div class="wk-detail-kv"><span class="wk-kv-lbl">${escapeHtml(dl.evaluated)}</span><span class="wk-kv-val">${escapeHtml(r.evaluated_at_vn || "--")}</span></div>
                  <div class="wk-detail-kv"><span class="wk-kv-lbl">${escapeHtml(dl.base)}</span><span class="wk-kv-val">${fmtPrice(r.base_price, sym)}</span></div>
                  <div class="wk-detail-kv"><span class="wk-kv-lbl">${escapeHtml(dl.target)}</span><span class="wk-kv-val">${fmtPrice(r.target_price, sym)} (${fmtPct(r.predicted_return_pct, 2)})</span></div>
                  <div class="wk-detail-kv"><span class="wk-kv-lbl">${escapeHtml(dl.actual)}</span><span class="wk-kv-val">${fmtPrice(r.actual_price, sym)} (${fmtPct(r.actual_return_pct, 2)})</span></div>
                  <div class="wk-detail-kv"><span class="wk-kv-lbl">${escapeHtml(dl.diff)}</span><span class="wk-kv-val">${diffTxt} (${errTxt})</span></div>
                  <div class="wk-detail-kv"><span class="wk-kv-lbl">${escapeHtml(dl.outcome)}</span><span class="wk-kv-val">${escapeHtml(r.direction_hit ? dl.dirHit : dl.dirMiss)} · ${escapeHtml(r.in_range ? dl.inRange : dl.outRange)}</span></div>
                </div>
                ${driversHtml}
              </div>` : ""}
          </div>`;
      }).join("")
    : `<div class="sheet-note-card">${escapeHtml(tr.weeklyEmpty)}</div>`;

  $("weekly-eval-rows").querySelectorAll("[data-wk-key]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.wkKey;
      state.weeklyExpandedIds[k] = !state.weeklyExpandedIds[k];
      renderWeeklyView(sym, asset, snap);
    });
  });

  const allVisOpen = visible.length > 0 && visible.every((r, i) => state.weeklyExpandedIds[getKey(r, i)]);
  const actionParts = [];
  if (filtered.length > DEFAULT_SHOW) {
    actionParts.push(`<button type="button" class="pearl-toggle-btn" id="btn-wk-show-all">${escapeHtml(state.weeklyShowAll ? tr.collapseReports(DEFAULT_SHOW) : tr.showAllReports(filtered.length))}</button>`);
  }
  if (visible.length > 0) {
    actionParts.push(`<button type="button" class="wk-actions-subbtn" id="btn-wk-expand-all">${escapeHtml(allVisOpen ? tr.collapseAllDetails : tr.expandAllDetails)}</button>`);
  }
  $("weekly-eval-actions").innerHTML = actionParts.join("");
  const btnShowAll = $("btn-wk-show-all");
  if (btnShowAll) {
    btnShowAll.addEventListener("click", () => {
      state.weeklyShowAll = !state.weeklyShowAll;
      renderWeeklyView(sym, asset, snap);
    });
  }
  const btnExpandAll = $("btn-wk-expand-all");
  if (btnExpandAll) {
    btnExpandAll.addEventListener("click", () => {
      visible.forEach((r, i) => {
        state.weeklyExpandedIds[getKey(r, i)] = !allVisOpen;
      });
      renderWeeklyView(sym, asset, snap);
    });
  }

  const pms = activeWk?.postmortems?.length
    ? activeWk.postmortems
    : (state.learningDoc?.learning_log?.postmortems?.slice(-3).reverse() || learning.recent_postmortems || []);
  const visPms = state.weeklyShowAllPm ? pms : pms.slice(0, 2);
  $("weekly-postmortem-list").innerHTML = pms.length
    ? visPms.map((pm) => `
        <div class="sheet-note-card">
          <strong>${escapeHtml(pm.title || `${pm.symbol || ""} ${pm.horizon || ""} Audit`)} · ${escapeHtml(pm.timestamp_vn || "")}</strong>
          ${pm.missed_catalyst ? `<div class="pm-missed">${tr.missedPrefix} ${escapeHtml(pm.missed_catalyst)}</div>` : ""}
          <div>${escapeHtml(pm.lesson || pm.summary || "")}</div>
        </div>`).join("") +
      (pms.length > 2 ? `<button type="button" class="wk-actions-subbtn" id="btn-wk-pm-all">${escapeHtml(state.weeklyShowAllPm ? tr.collapsePm : tr.showAllPm(pms.length))}</button>` : "")
    : `<div class="sheet-note-card">${escapeHtml(tr.weeklyLessonsNone)}</div>`;

  const btnPmAll = $("btn-wk-pm-all");
  if (btnPmAll) {
    btnPmAll.addEventListener("click", () => {
      state.weeklyShowAllPm = !state.weeklyShowAllPm;
      renderWeeklyView(sym, asset, snap);
    });
  }
}

function renderHistoryView() {
  const tr = t();
  const sym = state.asset;
  $("hist-heading").textContent = tr.histHeading(sym);
  $("hist-sub").textContent = tr.histSub;

  const items = state.history || [];
  $("history-list").innerHTML = items.length
    ? items.map((s) => {
        const a = getAssetData(s, sym);
        const sp = a?.spot || {};
        const st = a?.status || "UNKNOWN";
        const revScore = a?.reversal?.score;
        const us10y = s.macro?.us10y?.value;
        const orbCls = st === "RED" ? "halo-coral" : st === "YELLOW" ? "halo-amber" : st === "GREEN" ? "halo-mint" : "halo-cyan";
        const shortSt = st === "YELLOW" ? "YLW" : st === "GREEN" ? "GRN" : st === "UNKNOWN" ? "--" : st;
        const stretchPct = typeof revScore === "number" ? Math.min(100, Math.abs(revScore)) : 0;
        const barColor = st === "GREEN" ? "#34d399" : st === "YELLOW" ? "#fbbf24" : "#fb7185";
        return `
          <div class="glass-card-row">
            <div class="halo-orb ${orbCls}">${shortSt}</div>
            <div class="g-row-mid">
              <div class="g-row-title">${escapeHtml((s.timestamp_vn || s.id || "--").replace(" GMT+7", ""))} · ${fmtPrice(sp.price, sym)}</div>
              <div class="g-row-sub">Stretch ${revScore != null ? `${revScore >= 0 ? "+" : ""}${revScore}` : "--"} · RSI ${sp.rsi14d ?? "--"} · CB ${fmtPct(sp.coinbase_premium_24h_pct, 2)}</div>
              <div class="g-mini-bar"><div class="g-mini-fill" style="width:${stretchPct}%;background:${barColor}"></div></div>
            </div>
            <div class="g-row-right">
              <div class="${clsSign(sp.change_24h_pct)}">${fmtPct(sp.change_24h_pct)}</div>
              <div style="font-size:0.75rem;color:#9ab0d6">${us10y != null ? `10Y ${us10y}%` : "--"}</div>
            </div>
          </div>`;
      }).join("")
    : `<div class="glass-card-row"><div class="g-row-mid"><div class="g-row-title">Chưa có lịch sử</div></div></div>`;
}

function renderAll() {
  applyLangStatic();
  const s = state.snapshot;
  if (!s) return;
  hideBootLoader();
  $("auth-gate").classList.add("hidden");
  $("dashboard").classList.remove("hidden");

  if (!state.tourActive && !localStorage.getItem(TOUR_DONE_KEY)) {
    setTimeout(() => {
      if (!localStorage.getItem(TOUR_DONE_KEY) && !state.tourActive) startTour(0);
    }, 550);
  }

  const btcA = getAssetData(s, "BTC");
  const ethA = getAssetData(s, "ETH");
  $("mini-px-btc").textContent = fmtPrice(btcA?.spot?.price, "BTC");
  $("mini-px-eth").textContent = fmtPrice(ethA?.spot?.price, "ETH");
  $("updated-at").textContent = s.timestamp_vn || s.timestamp_utc || "--";

  const sym = state.asset;
  const asset = getAssetData(s, sym) || btcA;
  if (!asset) return;

  renderOverview(sym, asset, s);
  renderPillarsView(sym, asset, s);
  renderForecastView(sym, asset, s);
  renderWeeklyView(sym, asset, s);
  renderHistoryView();
}

function startTour(stepIdx = 0) {
  if ($("dashboard").classList.contains("hidden")) return;
  state.tourActive = true;
  state.tourStep = Math.max(0, Math.min(TOUR_STEPS.length - 1, stepIdx));
  $("onboarding-tour").classList.remove("hidden");
  renderTourStep();
}

function stepTour(delta) {
  if (!state.tourActive) return;
  const next = state.tourStep + delta;
  if (next < 0) return;
  if (next >= TOUR_STEPS.length) {
    endTour();
    return;
  }
  state.tourStep = next;
  renderTourStep();
}

function endTour() {
  state.tourActive = false;
  $("onboarding-tour").classList.add("hidden");
  try { localStorage.setItem(TOUR_DONE_KEY, "true"); } catch (_) {}
  setActiveView("overview");
}

function renderTourStep() {
  if (!state.tourActive) return;
  const step = TOUR_STEPS[state.tourStep];
  if (!step) return;
  if (state.view !== step.view) setActiveView(step.view);

  const isEn = state.lang === "en";
  $("tour-step-badge").textContent = `${state.tourStep + 1} / ${TOUR_STEPS.length}`;
  $("tour-title").textContent = isEn ? step.titleEn : step.titleVi;
  $("tour-desc").textContent = isEn ? step.descEn : step.descVi;
  $("tour-skip-btn").textContent = isEn ? "Skip" : "Bỏ qua";
  $("tour-legend").innerHTML = "";

  $("tour-dots").innerHTML = TOUR_STEPS.map((_, i) =>
    `<button type="button" class="tour-dot ${i === state.tourStep ? "active" : ""}" data-tour-idx="${i}" aria-label="Step ${i + 1}"></button>`
  ).join("");
  document.querySelectorAll(".tour-dot").forEach((d) => {
    d.addEventListener("click", () => {
      state.tourStep = Number(d.dataset.tourIdx);
      renderTourStep();
    });
  });

  const prevBtn = $("tour-prev-btn");
  const nextBtn = $("tour-next-btn");
  prevBtn.style.visibility = state.tourStep === 0 ? "hidden" : "visible";
  prevBtn.textContent = isEn ? "Back" : "Trước";
  nextBtn.textContent = state.tourStep === TOUR_STEPS.length - 1
    ? (isEn ? "Done" : "Hoàn tất")
    : (isEn ? "Next" : "Tiếp");

  requestAnimationFrame(() => {
    const target = document.querySelector(step.selector);
    if (target) {
      try { target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" }); } catch (_) {}
    }
    positionTour();
    setTimeout(positionTour, 240);
  });
}

function positionTour() {
  if (!state.tourActive) return;
  const step = TOUR_STEPS[state.tourStep];
  const spot = $("tour-spotlight");
  const card = $("tour-card");
  if (!step || !spot || !card) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const target = document.querySelector(step.selector);

  let sTop = vh / 2 - 40, sLeft = vw / 2 - 120, sW = 240, sH = 80;
  if (target) {
    const r = target.getBoundingClientRect();
    const pad = 6;
    sW = Math.min(vw - 16, Math.max(48, Math.round(r.width + pad * 2)));
    sH = Math.min(Math.round(vh * 0.44), Math.max(38, Math.round(r.height + pad * 2)));
    sLeft = Math.max(8, Math.min(vw - sW - 8, Math.round(r.left - pad)));
    sTop = Math.max(8, Math.min(vh - sH - 8, Math.round(r.top - pad)));
  }

  spot.style.top = `${sTop}px`;
  spot.style.left = `${sLeft}px`;
  spot.style.width = `${sW}px`;
  spot.style.height = `${sH}px`;

  const cRect = card.getBoundingClientRect();
  const cW = cRect.width || Math.min(390, vw - 24);
  const cH = cRect.height || 200;
  const spaceBelow = vh - (sTop + sH);
  const cTop = (spaceBelow >= cH + 18 || spaceBelow >= sTop)
    ? Math.min(vh - cH - 12, sTop + sH + 14)
    : Math.max(12, sTop - cH - 14);
  const cLeft = Math.max(12, Math.min(vw - cW - 12, Math.round(sLeft + sW / 2 - cW / 2)));

  card.style.top = `${Math.round(cTop)}px`;
  card.style.left = `${Math.round(cLeft)}px`;
}

function wireControls() {
  applyLangStatic();

  $("btn-menu").addEventListener("click", (e) => {
    e.stopPropagation();
    closeGlossary();
    const pop = $("menu-popover");
    const open = pop.classList.toggle("hidden") === false;
    $("btn-menu").setAttribute("aria-expanded", String(open));
  });

  document.addEventListener("click", (e) => {
    const pop = $("menu-popover");
    if (pop && !pop.classList.contains("hidden") && !e.target.closest(".menu-wrap")) closeMenuPopover();
    const gl = $("glossary-pop");
    if (gl && !gl.classList.contains("hidden") && !e.target.closest("#glossary-pop") && !e.target.closest("[data-term]")) closeGlossary();
    const termBtn = e.target.closest("[data-term]");
    if (termBtn) {
      e.stopPropagation();
      openGlossary(termBtn.dataset.term, termBtn);
    }
  });

  $("gl-close").addEventListener("click", closeGlossary);

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeMenuPopover();
      closeGlossary();
      if (state.tourActive) endTour();
    } else if (state.tourActive && e.key === "ArrowRight") {
      stepTour(1);
    } else if (state.tourActive && e.key === "ArrowLeft") {
      stepTour(-1);
    }
  });

  $("menu-btn-lang").addEventListener("click", () => {
    state.lang = state.lang === "vi" ? "en" : "vi";
    localStorage.setItem("crypto_radar_lang", state.lang);
    closeGlossary();
    closeMenuPopover();
    renderAll();
    if (state.tourActive) renderTourStep();
  });

  $("menu-btn-tour").addEventListener("click", () => {
    closeMenuPopover();
    startTour(0);
  });
  $("tour-skip-btn").addEventListener("click", endTour);
  $("tour-prev-btn").addEventListener("click", () => stepTour(-1));
  $("tour-next-btn").addEventListener("click", () => stepTour(1));
  $("onboarding-tour").addEventListener("click", (e) => {
    if (e.target === $("onboarding-tour")) endTour();
  });
  window.addEventListener("resize", () => { if (state.tourActive) positionTour(); });
  window.addEventListener("scroll", () => {
    if (state.tourActive) positionTour();
    closeGlossary();
  }, { passive: true });

  document.querySelectorAll(".asset-pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.asset = btn.dataset.asset;
      state.weeklyHorizonFilter = "ALL";
      state.weeklyShowAll = false;
      document.querySelectorAll(".asset-pill-btn").forEach((b) => {
        const on = b.dataset.asset === state.asset;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", String(on));
      });
      closeGlossary();
      renderAll();
    });
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => setActiveView(btn.dataset.view));
  });

  $("btn-toggle-signals").addEventListener("click", () => {
    state.signalsExpanded = !state.signalsExpanded;
    const asset = getAssetData(state.snapshot, state.asset);
    if (asset) renderOverview(state.asset, asset, state.snapshot);
  });
}

let swRegPromise = null;
function getServiceWorkerReg() {
  if (!("serviceWorker" in navigator)) return Promise.resolve(null);
  if (!swRegPromise) {
    swRegPromise = navigator.serviceWorker.register("/firebase-messaging-sw.js").catch(() => null);
  }
  return swRegPromise;
}

async function enablePushNotifications(app, db, user) {
  const btn = $("btn-notify");
  if (!self.BTC_RADAR_VAPID_KEY || self.BTC_RADAR_VAPID_KEY === "YOUR_WEB_PUSH_VAPID_KEY") {
    showBanner("Chưa điền BTC_RADAR_VAPID_KEY trong public/firebase-config.js.");
    return;
  }
  if (!(await isSupported())) {
    showBanner("Trình duyệt không hỗ trợ Web Push (trên iOS cần Add to Home Screen bằng Safari trước).");
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    showBanner("Bạn chưa cấp quyền thông báo cho trình duyệt.");
    return;
  }
  btn.disabled = true;
  try {
    const swReg = await getServiceWorkerReg();
    if (!swReg) throw new Error("Service Worker chưa sẵn sàng.");
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: self.BTC_RADAR_VAPID_KEY,
      serviceWorkerRegistration: swReg,
    });
    if (!token) throw new Error("Không lấy được FCM token.");

    const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const docId = Array.from(new Uint8Array(hashBuf)).slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
    await setDoc(doc(db, "fcm_tokens", docId), {
      token,
      uid: user.uid,
      ua: navigator.userAgent.slice(0, 120),
      updated_at: new Date().toISOString(),
    });
    btn.classList.add("is-active");
    hideBanner();

    onMessage(messaging, (payload) => {
      const title = payload.notification?.title || "Crypto Radar";
      const body = payload.notification?.body || "";
      showBanner(`${title}: ${body}`);
      if (Notification.permission === "granted" && swReg) {
        swReg.showNotification(title, {
          body,
          icon: "/icon-192.png?v=12",
          badge: "/icon-192.png?v=12",
          tag: payload.data?.status ? `btc-radar-${payload.data.status}` : "btc-radar",
          renotify: true,
        }).catch(() => {});
      }
    });
  } catch (err) {
    showBanner(`Push error: ${err.message}`);
    btn.classList.remove("is-active");
  } finally {
    btn.disabled = false;
  }
}

function boot() {
  wireControls();
  getServiceWorkerReg();

  const cfg = self.BTC_RADAR_FIREBASE;
  if (!cfg || cfg.apiKey === "YOUR_API_KEY") {
    hideBootLoader();
    showBanner("Chưa cấu hình Firebase trong public/firebase-config.js.");
    return;
  }

  const app = initializeApp(cfg);
  const auth = getAuth(app);
  let db;
  try {
    db = initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch (_) {
    try {
      db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
    } catch (__) {
      db = getFirestore(app);
    }
  }
  const provider = new GoogleAuthProvider();

  let unsubLatest = null;
  let unsubHistory = null;
  let unsubLearning = null;
  let activeUser = null;
  let lastSyncAt = 0;
  let dataWatchdog = null;
  const clearWatchdog = () => {
    if (dataWatchdog) {
      clearTimeout(dataWatchdog);
      dataWatchdog = null;
    }
  };

  async function refreshLatestOnce(uid) {
    try {
      const [latestSnap, learningSnap] = await Promise.all([
        getDoc(doc(db, "radar", "latest")),
        getDoc(doc(db, "radar", "learning")).catch(() => null),
      ]);
      if (learningSnap && learningSnap.exists()) {
        state.learningDoc = learningSnap.data();
        writeCachedDoc(CACHE_LEARNING_KEY, uid, state.learningDoc);
      }
      if (latestSnap.exists()) {
        lastSyncAt = Date.now();
        clearWatchdog();
        hideBanner();
        state.snapshot = latestSnap.data();
        writeCachedDoc(CACHE_LATEST_KEY, uid, state.snapshot);
        safeRenderAll();
      }
    } catch (err) {
      if (!state.snapshot) {
        setBootStatus(`Không thể tải dữ liệu (${err.message}). Bấm Tải lại để thử lại.`, true);
      }
    }
  }

  const btnAuthGate = $("btn-auth-gate");
  const menuBtnAuth = $("menu-btn-auth");
  const menuLblAuth = $("menu-lbl-auth");
  const btnNotify = $("btn-notify");

  const triggerLogin = () => {
    closeMenuPopover();
    signInWithPopup(auth, provider).catch((e) => showBanner(`Login error: ${e.message}`));
  };
  const triggerLogout = () => {
    closeMenuPopover();
    signOut(auth);
  };

  onAuthStateChanged(auth, (user) => {
    clearWatchdog();
    if (unsubLatest) { unsubLatest(); unsubLatest = null; }
    if (unsubHistory) { unsubHistory(); unsubHistory = null; }
    if (unsubLearning) { unsubLearning(); unsubLearning = null; }

    if (!user) {
      activeUser = null;
      state.snapshot = null;
      state.learningDoc = null;
      clearUserCache();
      hideBootLoader();
      $("dashboard").classList.add("hidden");
      $("auth-gate").classList.remove("hidden");
      btnNotify.classList.remove("is-active");
      menuLblAuth.textContent = t().login;
      menuBtnAuth.onclick = triggerLogin;
      btnAuthGate.onclick = triggerLogin;
      hideBanner();
      return;
    }

    activeUser = user;
    hideBanner();
    $("auth-gate").classList.add("hidden");
    menuLblAuth.textContent = t().logout;
    menuBtnAuth.onclick = triggerLogout;
    btnNotify.onclick = () => enablePushNotifications(app, db, user);
    if (Notification?.permission === "granted") btnNotify.classList.add("is-active");
    setActiveView(state.view);

    const cachedLearning = readCachedDoc(CACHE_LEARNING_KEY, user.uid);
    if (cachedLearning) state.learningDoc = cachedLearning;
    const cachedLatest = readCachedDoc(CACHE_LATEST_KEY, user.uid);
    if (cachedLatest) {
      state.snapshot = cachedLatest;
      safeRenderAll();
    } else {
      setBootStatus("Đang tải dữ liệu từ Firestore...", false);
      dataWatchdog = setTimeout(() => {
        if (!state.snapshot) {
          setBootStatus("Mạng chậm, đang chờ dữ liệu Firestore...", true);
          refreshLatestOnce(user.uid);
        }
      }, 8000);
    }

    refreshLatestOnce(user.uid);

    unsubLatest = onSnapshot(
      doc(db, "radar", "latest"),
      (snap) => {
        clearWatchdog();
        if (!snap.exists()) {
          hideBootLoader();
          showBanner("Firestore chưa có snapshot nào. Chạy push_firebase.py lần đầu trên máy.");
          return;
        }
        lastSyncAt = Date.now();
        hideBanner();
        state.snapshot = snap.data();
        writeCachedDoc(CACHE_LATEST_KEY, user.uid, state.snapshot);
        safeRenderAll();
      },
      (err) => {
        clearWatchdog();
        if (!state.snapshot) setBootStatus(`Lỗi Firestore: ${err.message}`, true);
        showBanner(`Firestore error: ${err.message}`);
      }
    );

    unsubLearning = onSnapshot(
      doc(db, "radar", "learning"),
      (snap) => {
        if (snap.exists()) {
          state.learningDoc = snap.data();
          writeCachedDoc(CACHE_LEARNING_KEY, user.uid, state.learningDoc);
          safeRenderAll();
        }
      },
      () => {}
    );

    const q = query(collection(db, "snapshots"), orderBy("id", "desc"), limit(24));
    unsubHistory = onSnapshot(
      q,
      (snap) => {
        state.history = snap.docs.map((d) => d.data());
        renderHistoryView();
      },
      () => {}
    );
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && activeUser && Date.now() - lastSyncAt > 30000) {
      refreshLatestOnce(activeUser.uid);
    }
  });
  window.addEventListener("online", () => {
    if (activeUser) refreshLatestOnce(activeUser.uid);
  });
}

boot();
