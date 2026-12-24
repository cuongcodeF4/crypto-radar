import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { collection, doc, getDoc, getFirestore, initializeFirestore, limit, onSnapshot, orderBy, persistentLocalCache, persistentMultipleTabManager, query, setDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { getMessaging, getToken, isSupported, onMessage } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging.js";

import { BUY_LIMITS, buyAllowance } from "./buy-guard.js";

const $ = (id) => document.getElementById(id);


const I18N = {
  vi: {
    login: "Đăng nhập",
    loginGoogle: "Đăng nhập bằng Google",
    logout: "Đăng xuất",
    authDesc: "Đèn cảnh báo rủi ro cho BTC & ETH, giới hạn tiền mua và sổ tự chấm điểm cảnh báo.",
    authHint: "Chỉ tài khoản Gmail chủ sở hữu trong Firestore Rules mới được phép truy cập.",
    menuLang: "Ngôn ngữ",
    menuTour: "Hướng dẫn nhanh",
    navOverview: "Hôm nay",
    navBuy: "Tiền mua",
    navScore: "Sổ điểm",
    navHistory: "Lịch sử",
    drawerRisk: "Cảnh báo rủi ro (Trend / Flow)",
    drawerRev: "Tín hiệu căng cực đoan",
    showAll: (n) => `Xem tất cả tín hiệu (${n})`,
    collapse: "Thu gọn tín hiệu",
    noSignals: "Chưa có cờ rủi ro hay nén cực đoan.",
    noRisk: "Không có cảnh báo rủi ro.",
    noRev: "Chưa chạm vùng quá bán/quá mua.",
    pillarsHeading: (s) => `Số liệu chi tiết · ${s}`,
    pillarsSub: "Dành cho ai muốn xem kỹ. Đây không phải đèn cảnh báo.",
    detailBack: "Quay lại",
    detailOpen: "Xem số liệu chi tiết",
    scoreHow: "Cách chấm điểm",
    histHeading: (s) => `Lịch sử · ${s}`,
    histSub: "24 lần cập nhật gần nhất",
  },
  en: {
    login: "Sign in",
    loginGoogle: "Sign in with Google",
    logout: "Sign out",
    authDesc: "A risk light for BTC & ETH, a buy limit, and a scorecard of past warnings.",
    authHint: "Access is restricted to the owner Gmail configured in Firestore Rules.",
    menuLang: "Language",
    menuTour: "Quick Tour",
    navOverview: "Today",
    navBuy: "Buy limit",
    navScore: "Scorecard",
    navHistory: "History",
    drawerRisk: "Risk Warnings (Trend / Flow)",
    drawerRev: "Contrarian Tension",
    showAll: (n) => `Show all signals (${n})`,
    collapse: "Collapse signals",
    noSignals: "No active risk flags or extreme signals.",
    noRisk: "No active risk flags.",
    noRev: "Not in extreme oversold/overheated zone.",
    pillarsHeading: (s) => `Detailed readings · ${s}`,
    pillarsSub: "For a closer look. This is not the risk light.",
    detailBack: "Back",
    detailOpen: "See detailed readings",
    scoreHow: "How scoring works",
    histHeading: (s) => `History · ${s}`,
    histSub: "The last 24 updates",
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
    defVi: "Mức biến động mà thị trường quyền chọn Deribit đang chờ đợi trong 30 ngày. Không cho biết giá đi lên hay xuống.",
    defEn: "How much movement the Deribit options market expects over 30 days. It does not say which way.",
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

const TOUR_DONE_KEY = "crypto_radar_tour_done_v14";

const TOUR_STEPS = [
  {
    view: "overview",
    selector: ".asset-pill",
    titleVi: "Chuyển nhanh BTC & ETH",
    descVi: "Mỗi đồng có đèn cảnh báo, số liệu và sổ chấm điểm riêng.",
    titleEn: "Switch Between BTC & ETH",
    descEn: "Each coin has its own light, readings and scorecard.",
  },
  {
    view: "overview",
    selector: "#light-card",
    titleVi: "Đèn cảnh báo",
    descVi: "Đỏ: từ 2 dấu hiệu nguy hiểm cùng bật trong 7 ngày qua, đừng mua thêm. Vàng: đừng mua đuổi. Xám: không có cảnh báo, nhưng không có nghĩa là an toàn. App không đoán giá.",
    titleEn: "The Risk Light",
    descEn: "Red: two or more danger signs together within the last 7 days, do not add. Yellow: do not chase. Grey: no warning, which does not mean safe. The app does not predict prices.",
  },
  {
    view: "buy",
    selector: "#dca-section",
    titleVi: "Giới hạn tiền mua",
    descVi: "Nhập tổng vốn và ghi lại mỗi lần mua. App giới hạn mỗi lần 10% vốn, cách nhau 7 ngày, không quá 30% trong 30 ngày.",
    titleEn: "Buy Limit",
    descEn: "Enter your capital and log each buy. The limit is 10% per buy, 7 days apart, and 30% in 30 days.",
  },
  {
    view: "score",
    selector: "#score-summary",
    titleVi: "App tự chấm điểm",
    descVi: "Mỗi cảnh báo được ghi lại và chấm đúng hay sai sau 14 ngày. Nếu đèn đỏ không còn đúng hơn ngày thường đủ rõ, app tự hạ nó xuống vàng.",
    titleEn: "The App Scores Itself",
    descEn: "Every warning is logged and scored after 14 days. If red is no longer clearly better than an ordinary day, the app lowers it to yellow.",
  },
];

const state = {
  asset: "BTC",
  view: "overview",
  lang: localStorage.getItem("crypto_radar_lang") || "vi",
  buyDraft: "",
  capital: Math.max(100, Number(localStorage.getItem("crypto_radar_capital")) || 5000),
  activeOrb: "spot_flow",
  signalsExpanded: false,
  dangerOpen: false,
  tourActive: false,
  tourStep: 0,
  snapshot: null,
  history: [],
};

const t = () => I18N[state.lang] || I18N.vi;
const fmtUsd = (v, digits = 0) => (typeof v === "number" ? `$${v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })}` : "--");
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

// "14:00 hôm nay", or "14:00 25/12" when it is not today
function clockTime(when) {
  const d = new Date(when);
  if (Number.isNaN(d.getTime())) return "--";
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() !== new Date().toDateString()) return `${time} ${day(d)}`;
  return `${time} ${state.lang === "en" ? "today" : "hôm nay"}`;
}

// 25/12 in both languages
const day = (when) => new Date(when).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit" });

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
  $("lbl-nav-buy").textContent = tr.navBuy;
  $("lbl-nav-score").textContent = tr.navScore;
  $("lbl-nav-history").textContent = tr.navHistory;
  $("lbl-detail-open").textContent = tr.detailOpen;
  $("lbl-detail-back").textContent = tr.detailBack;
  $("score-how-title").textContent = tr.scoreHow;
}

function setActiveView(view) {
  state.view = view;
  document.querySelectorAll(".nav-tab").forEach((b) => {
    const on = b.dataset.view === (view === "pillars" ? "overview" : view);
    b.classList.toggle("active", on);
  });
  ["overview", "pillars", "buy", "score", "history"].forEach((v) => {
    $(`view-${v}`).classList.toggle("hidden", v !== view);
  });
  const nav = $("bottom-nav");
  if (nav) {
    const isLightFooter = view === "overview" || view === "pillars" || view === "score";
    nav.classList.toggle("is-light-surface", isLightFooter);
  }
  closeGlossary();
  closeMenuPopover();
  window.scrollTo(0, 0);
}

const LIGHT_LEVELS = {
  RED: { cls: "light-red", vi: "ĐÈN ĐỎ", en: "RED LIGHT", shortVi: "ĐỎ", shortEn: "RED", halo: "halo-coral" },
  YELLOW: { cls: "light-yellow", vi: "ĐÈN VÀNG", en: "YELLOW LIGHT", shortVi: "VÀNG", shortEn: "YLW", halo: "halo-amber" },
  GREY: { cls: "light-grey", vi: "ĐÈN XÁM", en: "GREY LIGHT", shortVi: "XÁM", shortEn: "GREY", halo: "halo-cyan" },
  UNKNOWN: { cls: "light-unknown", vi: "THIẾU DỮ LIỆU", en: "NO DATA", shortVi: "--", shortEn: "--", halo: "halo-cyan" },
};

const SIGNAL_LABELS = {
  selling_shock: ["Bán tháo mạnh trong 24h", "Heavy selling in 24h"],
  etf_outflow: ["Tiền rút mạnh khỏi ETF", "Large ETF outflow"],
  stablecoin_outflow: ["Stablecoin bị rút trong 7 ngày", "Stablecoins shrinking over 7 days"],
  funding_hot: ["Đòn bẩy Long quá nóng", "Overheated Long leverage"],
  cycle_top: ["Giá ở vùng đỉnh chu kỳ", "Price at cycle-top valuation"],
};

const MAX_SNAPSHOT_AGE_H = 6; // the collector runs every 2 hours
// Yesterday's light must never look like today's
const isOldSnapshot = (snap) => !((Date.now() - Date.parse(snap?.timestamp_utc)) / 3600000 <= MAX_SNAPSHOT_AGE_H);

const signalName = (key) => (SIGNAL_LABELS[key] || [key, key])[state.lang === "en" ? 1 : 0];
const lightOf = (asset) => LIGHT_LEVELS[asset?.light?.level] || LIGHT_LEVELS.UNKNOWN;

// One instruction and one plain reason, without market jargon
function lightMessage(asset) {
  const light = asset.light;
  const sug = asset.spot_suggestion || {};
  const code = sug.action_code;
  const up7 = asset.spot?.change_7d_pct;
  const on = Object.keys(light.signals || {}).filter((k) => light.signals[k]).map(signalName).map((x) => x[0].toLowerCase() + x.slice(1));
  const pick = (vi, en) => (state.lang === "en" ? en : vi);

  if (light.level === "UNKNOWN") {
    return [pick("Chưa kết luận", "No call yet"), pick("Một số nguồn dữ liệu đang lỗi. Chờ lần cập nhật sau.", "Some sources are down. Wait for the next update.")];
  }
  if (light.level === "RED") {
    return [pick("Đừng mua thêm", "Do not add"), light.held_from_utc
      ? pick(`Hai dấu hiệu nguy hiểm cùng bật lần cuối ngày ${day(light.held_from_utc)}. Đèn đỏ được giữ thêm 7 ngày.`, `Two danger signs were last on together on ${day(light.held_from_utc)}. Red stays on for 7 more days.`)
      : pick(`Nhiều dấu hiệu nguy hiểm cùng bật: ${on.join(", ")}.`, `Several danger signs are on together: ${on.join(", ")}.`)];
  }
  if (light.level === "GREY") {
    return [pick("Không có cảnh báo", "No warning"), pick("Chưa thấy dấu hiệu nguy hiểm. Không có nghĩa là an toàn để mua mạnh.", "No danger sign seen. That does not mean it is safe to buy big.")];
  }
  // YELLOW
  if (light.demoted) {
    return [pick("Chưa nên mua thêm", "Better not to add"), pick("Có từ 2 dấu hiệu nguy hiểm, nhưng gần đây kiểu cảnh báo này hay sai nên app hạ từ đỏ xuống vàng.", "Two or more danger signs, but this warning has often been wrong lately, so red was lowered to yellow.")];
  }
  if (code === "WAIT_THIN_RALLY") {
    // The collector's sentence lists what is weak after "nhưng" / "but"
    const weak = (pick(sug.rationale_vi, sug.rationale_en) || "").split(pick(" nhưng ", " but "))[1] || pick("lực mua yếu.", "buying is weak.");
    const day1 = asset.spot?.change_24h_pct;
    const rise = up7 >= 3 ? pick(`Giá tăng ${up7.toFixed(0)}% trong 7 ngày`, `Price rose ${up7.toFixed(0)}% in 7 days`) : pick(`Giá tăng ${day1?.toFixed(0)}% trong 24 giờ`, `Price rose ${day1?.toFixed(0)}% in 24 hours`);
    return [pick("Đừng mua đuổi", "Do not chase"), `${rise} ${pick("nhưng", "but")} ${weak}`];
  }
  if (code === "WAIT_CAPITULATION") return [pick("Chưa nên mua thêm", "Better not to add"), pick("Giá đã giảm sâu mà bên bán vẫn còn mạnh.", "Price has fallen a lot and sellers are still strong.")];
  if (code === "TAKE_PROFIT_EUPHORIA" || code === "DCA_SELL") return [pick("Đừng mua đuổi", "Do not chase"), pick("Thị trường đang nóng hơn bình thường.", "The market is hotter than usual.")];
  if (on.length) return [pick("Chưa nên mua thêm", "Better not to add"), pick(`Có 1 dấu hiệu nguy hiểm: ${on[0]}.`, `One danger sign is on: ${on[0]}.`)];
  if (up7 >= 8) return [pick("Đừng mua đuổi", "Do not chase"), pick(`Giá vừa tăng ${up7.toFixed(0)}% trong 7 ngày.`, `Price just rose ${up7.toFixed(0)}% in 7 days.`)];
  return [pick("Chưa nên mua thêm", "Better not to add"), pick("Xu hướng chung đang xấu.", "The overall trend is bad.")];
}

function renderLightCard(asset, snap) {
  const isEn = state.lang === "en";
  const card = $("light-card");
  const frame = (look, headline, body, extra = "") => {
    card.className = `light-card ${look.cls}`;
    card.innerHTML = `
      <div class="light-title"><span class="light-dot" aria-hidden="true"></span>${escapeHtml(isEn ? look.en : look.vi)}</div>
      <div class="light-headline">${escapeHtml(headline)}</div>
      <div class="light-advice">${escapeHtml(body)}</div>
      ${extra}
      <div class="light-time">${isEn ? "Updated" : "Cập nhật"} ${escapeHtml(clockTime(snap.timestamp_utc))}</div>`;
  };
  const noCall = isEn ? "No call yet" : "Chưa kết luận";
  if (!asset.light) {
    frame(LIGHT_LEVELS.UNKNOWN, noCall, isEn ? "Waiting for data from the new version." : "Chờ dữ liệu từ bản mới.");
    return;
  }
  if (isOldSnapshot(snap)) {
    const last = lightOf(asset);
    frame(LIGHT_LEVELS.UNKNOWN, noCall, isEn
      ? `The data is old and says nothing about now. Last light: ${last.shortEn}.`
      : `Dữ liệu đã cũ, không nói được gì về hiện tại. Đèn lần cuối: ${last.shortVi}.`);
    return;
  }

  const { level, signals = {}, record: rec } = asset.light;
  const [headline, reason] = lightMessage(asset);
  let note = "";
  if (level === "RED" && rec) {
    note = isEn
      ? `Such cases were followed by a fall of 10% or more within 14 days ${rec.history_hits} times out of ${rec.history_alerts}. On an ordinary day: about ${rec.base_pct}%. This is not a sell order.`
      : `Trước đây ${rec.history_hits} trên ${rec.history_alerts} lần như vậy giá giảm từ 10% trong 14 ngày. Ngày thường: khoảng ${rec.base_pct}%. Đây không phải lệnh bán.`;
  } else if (level === "YELLOW") {
    note = isEn ? "A reminder, not a prediction that price will fall." : "Đây là lời nhắc, không phải dự báo giá sẽ giảm.";
  } else if (level === "GREY" && rec) {
    note = isEn
      ? `On an ordinary day there is still about a ${rec.base_pct}% chance of a 10% fall within 14 days.`
      : `Ngày thường vẫn có khoảng ${rec.base_pct}% khả năng giá giảm từ 10% trong 14 ngày.`;
  }
  const keys = Object.keys(signals);
  const onCount = keys.filter((k) => signals[k] === true).length;
  const missing = keys.filter((k) => signals[k] == null).length;
  const missingText = missing ? (isEn ? ` (${missing} without data)` : ` (${missing} chưa có số liệu)`) : "";
  const items = keys.map((key) => {
    const on = signals[key];
    const mark = on === true ? (isEn ? "ON" : "ĐANG BẬT") : on === false ? (isEn ? "off" : "không") : (isEn ? "no data" : "thiếu số liệu");
    return `<li class="${on === true ? "sig-on" : on === false ? "" : "sig-none"}"><span>${escapeHtml(signalName(key))}</span><span>${mark}</span></li>`;
  }).join("");
  frame(lightOf(asset), headline, reason, `
    ${note ? `<div class="light-note">${escapeHtml(note)}</div>` : ""}
    <details class="light-danger" id="light-danger" ${state.dangerOpen ? "open" : ""}>
      <summary>${isEn ? "Danger signs on now" : "Dấu hiệu nguy hiểm đang bật"}: <strong>${onCount}/${keys.length}</strong>${missingText}</summary>
      <ul class="light-signals">${items}</ul>
    </details>`);
  // Stays open across data refreshes
  $("light-danger").addEventListener("toggle", (e) => { state.dangerOpen = e.target.open; });
}

// Only when it matters: an extreme mood, where people tend to act on fear or greed
function renderMoodCard(asset, snap) {
  const isEn = state.lang === "en";
  const score = asset.reversal?.score;
  const known = !isOldSnapshot(snap) && asset.reversal?.zone !== "UNKNOWN" && typeof score === "number";
  const card = $("mood-card");
  card.classList.toggle("hidden", !known || Math.abs(score) < 55);
  if (!known || Math.abs(score) < 55) return;
  const [title, body] = score < 0
    ? (isEn
        ? ["Do not sell out of panic", "Price has fallen a lot and many people are scared. This is not a buy signal either: price can still go lower."]
        : ["Đừng bán vì hoảng", "Giá đã giảm sâu và nhiều người đang sợ. Đây cũng không phải tín hiệu mua: giá vẫn có thể giảm tiếp."])
    : (isEn
        ? ["Do not decide in a rush", "Many people are excited. If you already have a profit-taking plan, follow it."]
        : ["Đừng quyết định vội", "Nhiều người đang hưng phấn. Nếu đã có kế hoạch chốt lời thì làm đúng kế hoạch."]);
  card.innerHTML = `<div class="home-title">${escapeHtml(title)}</div><div class="home-text">${escapeHtml(body)}</div>`;
}

// The AI text is shown here only when it comes from the plain-language prompt (it sets prompt_version)
function renderAiCard(snap) {
  const isEn = state.lang === "en";
  const ai = snap.ai || {};
  const ageH = (Date.now() - Date.parse(ai.analyzed_at_utc)) / 3600000;
  const show = Boolean(ai.prompt_version && ai.headline) && ageH <= 24 && !isOldSnapshot(snap);
  const card = $("ai-card");
  card.classList.toggle("hidden", !show);
  if (show) {
    card.innerHTML = `
      <div class="home-title">${isEn ? "AI summary" : "AI tóm tắt"}</div>
      <div class="home-text">${escapeHtml(ai.headline)}</div>
      <div class="light-time">${escapeHtml(clockTime(ai.analyzed_at_utc))}</div>`;
  }
}

function renderOverview(sym, asset, snap) {
  const isEn = state.lang === "en";
  const spot = asset.spot || {};
  renderLightCard(asset, snap);
  renderBuyLine(asset, snap);
  renderMoodCard(asset, snap);
  renderAiCard(snap);
  $("asset-price").textContent = fmtPrice(spot.price, sym);
  const chgEl = $("asset-chg24");
  chgEl.textContent = `${fmtPct(spot.change_24h_pct, 1)} ${isEn ? "in 24h" : "trong 24h"}`;
  chgEl.className = `ov-delta ${(spot.change_24h_pct || 0) >= 0 ? "is-pos" : ""}`;
}

// Background numbers and raw flags, on the details page
function renderReadings(asset, snap) {
  const tr = t();
  const isEn = state.lang === "en";
  const spot = asset.spot || {};
  const rev = asset.reversal || {};
  const fng = snap.fear_greed || {};
  const revScore = typeof rev.score === "number" ? rev.score : 0;
  $("asset-deltas").innerHTML =
    `<span>${isEn ? "Trend" : "Xu hướng"}: ${statusText(asset.status)}</span>` +
    `<span>Stretch ${rev.zone === "UNKNOWN" || typeof rev.score !== "number" ? "--" : `${revScore >= 0 ? "+" : ""}${revScore}`}</span>` +
    `<span>7D ${fmtPct(spot.change_7d_pct)}</span>` +
    `<span>30D ${fmtPct(spot.change_30d_pct)}</span>` +
    (fng.value != null ? `<span>Fear &amp; Greed ${escapeHtml(fng.value)}</span>` : "") +
    (spot.ethbtc ? `<span>ETH/BTC ${escapeHtml(spot.ethbtc)}</span>` : "");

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

const statusText = (st) => ({ GREEN: ["tốt", "good"], YELLOW: ["lẫn lộn", "mixed"], RED: ["xấu", "bad"] }[st] || ["chưa rõ", "unknown"])[state.lang === "en" ? 1 : 0];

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
  renderReadings(asset, snap);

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
        { lbl: escapeHtml(ai.headline || (isEn ? "Awaiting AI run" : "Chờ phiên AI tiếp theo")), sub: escapeHtml(ai.analyzed_at_vn || "--"), val: "AI" },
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
        { lbl: isEn ? `${otherSym} light` : `Đèn ${otherSym}`, sub: otherAsset.spot_suggestion ? (isEn ? otherAsset.spot_suggestion.label_en : otherAsset.spot_suggestion.label_vi) : "--", val: isOldSnapshot(snap) ? "--" : isEn ? lightOf(otherAsset).shortEn : lightOf(otherAsset).shortVi },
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
    const active = o.key === state.activeOrb;
    return `
      <button type="button" class="orb-cell ${active ? "active" : ""}" data-orb="${o.key}">
        <span class="glass-orb orb-st-blue"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${o.icon}</svg></span>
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
  $("sheet-title").textContent = sel.title;
  const badge = $("sheet-badge");
  badge.textContent = sel.st === "BLUE" ? (isEn ? "info" : "thông tin") : statusText(sel.st);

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

const BUYS_KEY = "crypto_radar_buys";

function loadBuys() {
  try {
    const list = JSON.parse(localStorage.getItem(BUYS_KEY) || "[]");
    return Array.isArray(list) ? list.filter((b) => Number.isFinite(b?.at) && b?.usd > 0) : [];
  } catch (_) {
    return [];
  }
}

// How much may be bought now, given what the user already logged as bought
function allowanceNow(asset, snap) {
  const isEn = state.lang === "en";
  const sug = asset.spot_suggestion || {};
  const cap = Math.max(100, Number(state.capital) || 5000);
  const buys = loadBuys();
  const isOld = isOldSnapshot(snap);
  const wantsBuy = asset.light?.level === "GREY" && (sug.tone === "buy" || sug.tone === "strong_buy");
  const a = buyAllowance(cap, buys, Date.now(), !isOld && wantsBuy);
  const why = {
    signal: isOld
      ? (isEn ? `Data is over ${MAX_SNAPSHOT_AGE_H} hours old. Wait for an update` : `Dữ liệu cũ hơn ${MAX_SNAPSHOT_AGE_H} giờ, chờ cập nhật`)
      : {
          RED: isEn ? "Red light: do not add" : "Đèn đỏ: đừng mua thêm",
          YELLOW: isEn ? "Yellow light: nothing beyond your schedule" : "Đèn vàng: đừng mua ngoài lịch định kỳ",
          GREY: isEn ? "No signal. Only your own schedule, if you have one" : "Không có tín hiệu. Chỉ mua theo lịch riêng, nếu có",
        }[asset.light?.level] || (isEn ? "Not enough data yet" : "Chưa đủ dữ liệu"),
    gap: isEn ? `Bought recently. Next buy from ${day(a.nextAt)}` : `Vừa mua gần đây. Lần tiếp theo từ ${day(a.nextAt)}`,
    cap: isEn ? `30-day cap reached. Opens again ${day(a.nextAt)}` : `Đã chạm trần 30 ngày. Mở lại từ ${day(a.nextAt)}`,
  }[a.reason] || (isEn ? "Optional, not a recommendation to buy" : "Mức tối đa, không phải lời khuyên nên mua");
  return { a, why, cap, buys };
}

function renderBuyLine(asset, snap) {
  const isEn = state.lang === "en";
  const { a, why } = allowanceNow(asset, snap);
  $("buy-line").innerHTML = `
    <div class="home-row"><span class="home-title">${isEn ? "Most you may buy today" : "Hôm nay được mua tối đa"}</span><strong class="home-amount">${fmtUsd(a.usd)}</strong></div>
    <div class="home-text">${escapeHtml(why)}</div>`;
}

function renderBuyGuard(sym, asset, snap) {
  const isEn = state.lang === "en";
  const { a, why, cap, buys } = allowanceNow(asset, snap);
  const pct = (x) => Math.round(x * 100);
  renderBuyLine(asset, snap);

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

// Scorecard: what the light said, and what price really did in the 14 days after
function renderScoreView(sym, asset, snap) {
  const isEn = state.lang === "en";
  const light = asset.light || {};
  const rec = light.record;
  $("score-heading").textContent = isEn ? `Scorecard · ${sym}` : `Sổ điểm · ${sym}`;
  $("score-sub").textContent = isEn ? "Every warning is scored after 14 days" : "Mỗi cảnh báo được chấm sau 14 ngày";
  $("score-sheet-title").textContent = isEn ? "Logged warnings" : "Các lần đã ghi";
  if (!rec) {
    $("score-summary").innerHTML = "";
    $("score-how").classList.add("hidden");
    $("score-rows").innerHTML = `<div class="sheet-note-card">${isEn ? "Waiting for data from the new version." : "Chờ dữ liệu từ bản mới."}</div>`;
    return;
  }
  $("score-how").classList.remove("hidden");
  const live = rec.live_alerts
    ? (isEn ? `Since going live: right ${rec.live_hits} of ${rec.live_alerts}.` : `Từ khi chạy thật: đúng ${rec.live_hits} trên ${rec.live_alerts} lần.`)
    : (isEn ? "Since going live: none scored yet." : "Từ khi chạy thật: chưa có lần nào được chấm.");
  $("score-summary").innerHTML = `
    <div class="score-big">${isEn ? `Red was right ${rec.history_hits} times out of ${rec.history_alerts}` : `Đèn đỏ đúng ${rec.history_hits} trên ${rec.history_alerts} lần`}</div>
    <div class="score-text">${isEn
      ? `Right means price fell 10% or more within 14 days (2019–2026 data). On an ordinary day that happens about ${rec.base_pct}% of the time.`
      : `Đúng nghĩa là giá giảm từ 10% trong 14 ngày (dữ liệu 2019–2026). Ngày thường, chuyện đó xảy ra khoảng ${rec.base_pct}%.`}</div>
    <div class="score-text">${live}${rec.trusted ? "" : ` ${isEn ? "Red is now lowered to yellow." : "Đèn đỏ đang bị hạ xuống vàng."}`}</div>`;

  const rows = (snap.alert_log || []).filter((e) => e.symbol === sym).reverse();
  $("score-rows").innerHTML = rows.length
    ? rows.map((e) => {
        const look = LIGHT_LEVELS[e.level] || LIGHT_LEVELS.UNKNOWN;
        const fell = `${e.worst_pct}%`;
        let pill = "yellow", verdict = isEn ? `Scored ${day(e.due_utc)}` : `Chấm ngày ${day(e.due_utc)}`;
        if (e.result && e.level === "RED") {
          pill = e.result === "hit" ? "green" : "red";
          verdict = e.result === "hit" ? (isEn ? "RIGHT" : "ĐÚNG") : (isEn ? "WRONG" : "SAI");
        } else if (e.result) {
          pill = "";
          verdict = e.result === "hit" ? (isEn ? "Fell 10%+" : "Có giảm mạnh") : (isEn ? "No big fall" : "Không giảm mạnh");
        }
        const why = (e.signals || []).map(signalName).join(", ");
        return `
          <div class="pearl-row">
            <span class="light-dot ${look.cls}" aria-hidden="true"></span>
            <div class="pearl-row-text">
              <div class="pearl-row-title">${escapeHtml(isEn ? look.shortEn : look.shortVi)} · ${day(e.at_utc)} · ${fmtPrice(e.price, sym)}</div>
              <div class="pearl-row-sub">${escapeHtml(e.result ? (isEn ? `Lowest after: ${fell}` : `Thấp nhất sau đó: ${fell}`) : why || (isEn ? "No danger sign" : "Không có dấu hiệu nguy hiểm"))}</div>
            </div>
            <div class="pearl-row-right"><span class="sheet-pill-btn ${pill}">${escapeHtml(verdict)}</span></div>
          </div>`;
      }).join("")
    : `<div class="sheet-note-card">${isEn ? "Nothing logged yet." : "Chưa có lần nào được ghi."}</div>`;

  const [yh, yn] = light.live?.YELLOW || [0, 0];
  const [gh, gn] = light.live?.GREY || [0, 0];
  $("score-note").innerHTML = (isEn
    ? [
        "Each light is logged at most once every 14 days and scored 14 days later.",
        "The red rule was chosen after seeing 2019–2026 data, so that history counts half.",
        `Current estimate for red: ${rec.estimate_pct}%. If it drops below 1.3 times an ordinary day, red is lowered to yellow.`,
        `For comparison, big falls after yellow: ${yh}/${yn}, after grey: ${gh}/${gn}.`,
        "Red misses most big falls and lights only a few times a year, so results come slowly.",
      ]
    : [
        "Mỗi màu đèn được ghi tối đa 14 ngày một lần, rồi 14 ngày sau mới chấm.",
        "Quy tắc đèn đỏ được chọn khi đã xem dữ liệu 2019–2026, nên phần lịch sử chỉ tính một nửa.",
        `Ước tính hiện nay của đèn đỏ: ${rec.estimate_pct}%. Nếu thấp hơn 1,3 lần ngày thường, đèn đỏ bị hạ xuống vàng.`,
        `Để so sánh, số lần giảm mạnh sau đèn vàng: ${yh}/${yn}, sau đèn xám: ${gh}/${gn}.`,
        "Đèn đỏ bỏ sót phần lớn đợt giảm mạnh và mỗi năm chỉ sáng vài lần, nên kết quả đến chậm.",
      ]
  ).map((x) => `<li>${escapeHtml(x)}</li>`).join("");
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
        const look = lightOf(a);
        const signs = a?.light?.signals || {};
        const on = Object.keys(signs).filter((k) => signs[k]).map(signalName);
        const what = on.length ? on.join(", ") : a?.light ? (state.lang === "en" ? "No danger sign" : "Không có dấu hiệu nguy hiểm") : (state.lang === "en" ? "Older version, no light" : "Bản cũ, chưa có đèn");
        return `
          <div class="glass-card-row">
            <div class="halo-orb ${look.halo}">${state.lang === "en" ? look.shortEn : look.shortVi}</div>
            <div class="g-row-mid">
              <div class="g-row-title">${escapeHtml(clockTime(s.timestamp_utc))} · ${fmtPrice(sp.price, sym)}</div>
              <div class="g-row-sub">${escapeHtml(what)}</div>
            </div>
            <div class="g-row-right">
              <div class="${clsSign(sp.change_24h_pct)}">${fmtPct(sp.change_24h_pct)}</div>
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
  renderBuyGuard(sym, asset, s);
  renderScoreView(sym, asset, s);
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
      document.querySelectorAll(".asset-pill-btn").forEach((b) => {
        const on = b.dataset.asset === state.asset;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", String(on));
      });
      closeGlossary();
      renderAll();
    });
  });

  document.querySelectorAll("button[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => setActiveView(btn.dataset.view));
  });

  $("btn-toggle-signals").addEventListener("click", () => {
    state.signalsExpanded = !state.signalsExpanded;
    const asset = getAssetData(state.snapshot, state.asset);
    if (asset) renderReadings(asset, state.snapshot);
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
      const latestSnap = await getDoc(doc(db, "radar", "latest"));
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

    if (!user) {
      activeUser = null;
      state.snapshot = null;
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
