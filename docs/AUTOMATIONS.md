# Antigravity Scheduled Automations

Tài liệu lưu lại prompt của các task **Antigravity Scheduled Automation** vận hành **Crypto Radar (BTC & ETH)** cùng ví dụ kết quả thực tế (JSON chẩn đoán AI + tóm tắt 3 dòng trả về ở cuối phiên).

> Lưu ý: Bản gốc cấu hình chạy cục bộ nằm ngoài repo (trong sidecar config của Antigravity). Các đường dẫn `python.exe` và `d:/Code/btc-radar` bên dưới nên thay theo máy của bạn khi thiết lập lại.

> **Từ bản đèn cảnh báo (12/2026):** chỉ cần giữ task 1. Hai task ở mục 3 (`crypto-radar-forecast-eval`, `crypto-radar-weekly-audit`) đã ngừng vì app không còn dự báo giá, hãy tắt chúng. App tự chấm cảnh báo mỗi lần chạy `fetch_metrics.py`. Các ví dụ bên dưới là của bản cũ.

---

## 1. `BTC Radar Hourly Monitor` (`btc-radar-hourly`)

- **Schedule:** `CRON_TZ=Asia/Ho_Chi_Minh 0 */2 * * *` *(cron thực tế hiện chạy mỗi 2 giờ; mô tả gốc ghi 1 giờ)*
- **Model:** `gemini-pro-orchestrator-neon`
- **Mô tả:** Thu thập 7 trụ cột + dự đoán 6 khung + khuyến nghị Spot cho BTC & ETH, chạy chẩn đoán AI khi chạm ngưỡng hoặc đến kỳ phân tích sâu, và đẩy lên Firebase.

### Prompt

```text
Thực hiện nhịp giám sát Crypto Radar (BTC & ETH) 1 giờ theo đúng quy trình sau:
1. Chạy lệnh: <PYTHON_312_EXE> <REPO_DIR>/collector/fetch_metrics.py
2. Đọc <REPO_DIR>/state/latest_snapshot.json. Tuyệt đối KHÔNG tự bịa hay sửa bất kỳ con số định lượng nào từ script.
3. Nếu needs_deep_analysis là true (hoặc chưa có <REPO_DIR>/state/latest_ai.json):
   - Tìm web ngắn gọn tin vĩ mô nóng (Fed/FOMC, CPI/PCE, địa chính trị, hack/sự kiện lớn BTC & ETH) và xác nhận dòng tiền ETF BTC/ETH mới nhất (Farside Investors).
   - Đọc thêm light (đèn, các dấu hiệu, thành tích), spot_suggestion và 2 trục Trend/Risk, Stretch/Reversal cho cả BTC & ETH trong latest_snapshot.json. KHÔNG dự đoán giá. Lời khuyên không được mạnh tay hơn đèn.
   - Ghi JSON chẩn đoán ngắn gọn vào <REPO_DIR>/state/latest_ai.json với đúng các trường: analyzed_at_utc (ISO8601 Z), analyzed_at_vn (YYYY-MM-DD HH:MM GMT+7), headline (<=120 ký tự), verdict (3-5 dòng súc tích về chế độ thị trường & rủi ro), suggestion_vi (2-3 câu khuyến nghị hành động cụ thể cho nhà đầu tư SPOT: nên DCA mua từ từ, gom mạnh vì đã xác nhận đáy, đứng ngoài chờ xác nhận, cảnh báo lực mua mỏng dễ sập nếu giá đang tăng ảo, hay bán chốt lời dần/tránh FOMO), suggestion_en (bản tiếng Anh tương ứng của suggestion_vi), eth_summary (1-2 dòng riêng về ETH ETF/TVL/ETHBTC), etf_summary (1-2 dòng BTC+ETH ETF), macro_catalysts (1-2 dòng), invalidation (các mốc giá/chỉ báo đảo chiều quan trọng), urgent_alert (boolean, chỉ true nếu có sự kiện khẩn cấp thực sự).
4. Chạy lệnh đẩy Firestore & FCM/Telegram: <PYTHON_312_EXE> <REPO_DIR>/collector/push_firebase.py --snapshot <REPO_DIR>/state/latest_snapshot.json --ai <REPO_DIR>/state/latest_ai.json
5. Trả về tóm tắt 3 dòng tiếng Việt: đèn của BTC & ETH kèm lý do, việc nên làm, và kết quả đẩy Firebase.
```

---

## 2. Ví dụ kết quả trả ra (`BTC Radar Hourly Monitor`)

### A. Ví dụ JSON ghi vào `state/latest_ai.json`

*(Trích từ một lần chạy thực tế lúc `2026-12-24 22:52 GMT+7`)*

```json
{
  "analyzed_at_utc": "2026-12-24T15:52:00Z",
  "analyzed_at_vn": "2026-12-24 22:52 GMT+7",
  "headline": "RED CAPITULATION (-85/-60): BTC $49,226 (+5.88%), ETH $1,574 (+5.25%); Vol mỏng, CB Prem âm, Retail Long 71.4%",
  "verdict": "Trend/Risk giữ RED cả BTC (7 ĐỎ: Cycle/Derivatives/Liquidity/Macro/Spot Flow/Onchain/Sentiment, 1 XANH: Equities) và ETH (4 ĐỎ: Cycle/Macro/Spot Flow/Sentiment, 2 VÀNG: Liquidity/Onchain, 2 XANH: Derivatives/Equities); Stretch/Reversal ở CAPITULATION (-85 BTC / -60 ETH) với F&G 13 (Extreme Fear). Equities XANH (QQQ +0.78% 1D / +2.27% 5D, SPX +0.72% 1D / +3.27% 5D, VIX 15.08) hỗ trợ crypto hồi tương đối (BTC/QQQ +5.1% 1D / +7.5% 5D; ETH/QQQ +4.47% 1D / +7.24% 5D), nhưng lực hồi vẫn thiếu xác nhận Spot bền vững.\nBTC $49,226.0 (+5.88% 24h / +9.77% 7D / -17.73% 30D; drawdown 90D -43.56%), trên đóng ngày $47,067.71, đóng tuần $46,442.97 & MA20D ($46,568.53) nhưng dưới Realized Price ($49,859.52), MA50D ($57,196.89), MA200D ($68,568.78) & MA200W ($68,842.83); BB Width 20D nén 14.73%, RSI14D 47.35, RSI14W 31.24, MVRV 0.987 (CM 0.951), STH-MVRV 0.843, SOPR 0.8723, NUPL -0.1108. ETH $1,574.45 (+5.25% 24h / +9.51% 7D / -6.29% 30D; drawdown 90D -43.31%), vượt đóng ngày $1,526.26, đóng tuần $1,541.58 & MA20D ($1,464.57) nhưng dưới MA50D ($1,677.85), MA200D ($2,037.4) & MA200W ($2,557.72); BB Width 20D 18.32%, RSI14D 51.97, RSI14W 35.15, MVRV 0.803 & TVL $33.12B.\nThanh khoản Spot dưới trung bình dù CVD 24h đã đảo dương: BTC Vol 0.65x ($1.18B), Spot CVD 24h +$37.27M / 7D -$2.63M (taker 0.5161), CB Prem tức thời -0.051% (24h -0.1153%, 7D -0.1058%); ETH Vol 0.84x ($600.90M), Spot CVD 24h +$16.84M / 7D -$14.46M (taker 0.5141), CB Prem tức thời +0.0972% (24h -0.1169%, 7D -0.1017%). Stablecoin tiếp tục co hẹp: tổng $280.17B (1D -$235.67M, 7D -$1.64B, 30D -$4.16B; USDT 30D -$5.19B, USDC 30D -$705.66M) trong bối cảnh US10Y 5.028% (+5.7 bps 5D, real yield 2.86%) & DXY 106.05 (USD/JPY 161.96).\nPhái sinh tiềm ẩn rủi ro quét thanh lý hai chiều khi Retail Long dày sát đáo hạn quyền chọn Deribit ngày 25/12: BTC Retail L/S 2.5 (71.4% Long; Top L/S 2.27), agg OI 220,643.1 BTC ($10.86B, -1.8% 7D), agg Funding +0.01% (+10.95% ann), Perp Basis +0.0002%, Put Skew 30D -8.74% (P/C OI 0.692); ETH Retail L/S 2.06 (67.3% Long; Top L/S 2.04), agg OI 4,395,732.6 ETH ($6.92B, +0.23% 7D), agg Funding +0.0096% (+10.52% ann), Perp Basis -0.0105%, Put Skew 30D -4.93% (P/C OI 0.58).\nDự báo v3.482: BTC 12h FLAT $49,397.07 (+0.35%) → 1d UP $49,749.06 (+1.06%) → 3d FLAT $49,267.12 (+0.08%) → 1w DOWN $48,003.94 (-2.48%) → 1m DOWN $46,073.43 (-6.4%) → 1q DOWN $45,572.58 (-7.42%); ETH 12h FLAT $1,575.42 (+0.06%) → 1d FLAT $1,577.8 (+0.21%) → 3d FLAT $1,590.52 (+1.02%) → 1w UP $1,619.45 (+2.86%) → 1m DOWN $1,499.82 (-4.74%) → 1q DOWN $1,467.36 (-6.8%).",
  "suggestion_vi": "Khuyến nghị Spot hiện tại: đứng ngoài giữ tiền mặt, KHÔNG mua đuổi/FOMO nhịp hồi 24h/7D (+5.88%/+9.77% BTC; +5.25%/+9.51% ETH) vì cả hai mang nhãn WAIT_THIN_RALLY — dù Spot CVD 24h tạm đảo dương (+$37.27M BTC / +$16.84M ETH), lực mua vẫn mỏng (Vol 0.65x BTC / 0.84x ETH), CVD 7D còn âm (-$2.63M / -$14.46M) và CB Prem 24h âm sâu (-0.1153% / -0.1169%) khi giá còn dưới Realized Price ($49,859.52 BTC) cùng MA50D/200D. Rủi ro quét thanh lý cao do BTC Retail Long dày (71.4%, L/S 2.5) sát kỳ đáo hạn quyền chọn Deribit 25/12 trong thanh khoản lễ Giáng sinh, trong khi ETF 5D/20D BTC vẫn rút ròng (-$261.5M / -$2.79B) và dự báo v3.482 nghiêng DOWN ở BTC (1w/1m/1q) & ETH (1m/1q). Chỉ cân nhắc giải ngân dần khi Spot Vol >1.2x, Spot CVD dương bền vững cả 24h/7D, CB Prem >0% ổn định và đà rút ETF/Stablecoin hạ nhiệt.",
  "suggestion_en": "Current Spot guidance: stay sidelined in cash and do NOT chase/FOMO the 24h/7D bounce (+5.88%/+9.77% BTC; +5.25%/+9.51% ETH), as both carry WAIT_THIN_RALLY — although 24h Spot CVD turned positive (+$37.27M BTC / +$16.84M ETH), demand remains thin (Vol 0.65x BTC / 0.84x ETH), 7D CVD stays negative (-$2.63M / -$14.46M), and 24h CB Prem is deeply negative (-0.1153% / -0.1169%) below BTC Realized Price ($49,859.52) and MA50D/200D. Shakeout risk is elevated with crowded BTC Retail Longs (71.4%, L/S 2.5) ahead of the Dec 25 Deribit options expiry in thin Christmas holiday liquidity, while BTC ETF flows remain negative over 5D/20D (-$261.5M / -$2.79B) and v3.482 forecasts lean DOWN on BTC (1w/1m/1q) and ETH (1m/1q). Only scale in once Spot Vol >1.2x, Spot CVD holds positive across 24h/7D, CB Prem sustains >0%, and ETF/stablecoin outflows ease.",
  "eth_summary": "Spot ETH ETF (Farside 23 Dec 2026): -$13.7M (toàn bộ từ ETHA -$13.7M; 24 Dec nghỉ lễ ghi nhận $0.0M); snapshot 5D +$23.4M (ETHA +$6.3M), 20D -$427.7M.\nTVL Ethereum $33.12B (+8.44% 7D / -8.7% 30D), ETH/BTC 0.03199 (-0.22% 7D / +13.97% 30D); ETH $1,574.45 (+5.25% 24h), Vol 0.84x ($600.90M), Spot CVD +$16.84M 24h / -$14.46M 7D, CB Prem tức thời +0.0972% (24h -0.1169%, 7D -0.1017%).",
  "etf_summary": "Spot BTC ETF (Farside 23 Dec 2026): đảo dương +$19.8M (IBIT +$58.7M, BTC Mini +$5.2M, FBTC +$5.1M, BITB +$3.3M vs GBTC -$39.2M, ARKB -$8.6M, BTCO -$4.7M; 24 Dec nghỉ lễ ghi nhận $0.0M); snapshot 5D -$261.5M (IBIT -$16.4M), 20D -$2.79B.\nSpot ETH ETF (Farside 23 Dec 2026): -$13.7M (ETHA -$13.7M; 24 Dec $0.0M); snapshot 5D +$23.4M (ETHA +$6.3M), 20D -$427.7M.",
  "macro_catalysts": "Vĩ mô: Sau đợt Fed tăng lãi suất 25 bps lên 4.00%–4.25% đầu tháng 12, thị trường tiếp tục tiêu hóa dữ liệu PCE & lợi suất cao (US10Y 5.028%, real yield 2.86%, DXY 106.05); chứng khoán Mỹ đóng cửa sớm dịp Giáng sinh (24/12), thanh khoản mỏng trước kỳ đáo hạn quyền chọn Deribit lớn ngày 25/12.\nĐịa chính trị & bảo mật: Căng thẳng tuyến năng lượng Trung Đông duy trì rủi ro lạm phát; không ghi nhận hack giao thức lõi BTC/ETH mới trong 24h (báo cáo cuối năm ghi nhận >$9.5B bị đánh cắp năm 2026, chủ yếu do vụ Binance tháng 10 và phishing/social engineering).",
  "invalidation": "Mốc vô hiệu hóa & xác nhận đảo chiều: (1) BTC giữ đóng tuần $46,442.97 & MA20D ($46,568.53), vượt Realized Price ($49,859.52) hướng tới MA50D ($57,196.89), STH Realized ($58,413.81), MA200D ($68,568.78) & MA200W ($68,842.83); ETH giữ đóng tuần $1,541.58 & MA20D ($1,464.57), vượt MA50D ($1,677.85) & MA200D ($2,037.4); (2) Spot Vol >1.2x, Spot CVD 7D (-$2.63M BTC / -$14.46M ETH) & CB Prem 24h (-0.1153% / -0.1169%) đảo dương bền vững; (3) BTC Retail L/S (2.5 / 71.4% Long) hạ nhiệt và Put Skew 30D (-8.74% BTC / -4.93% ETH) thu hẹp; (4) BTC ETF 5D (-$261.5M) đảo dương, Stablecoin 30D (-$4.16B) mở rộng lại và US10Y (5.028%) / DXY (106.05) suy yếu.",
  "urgent_alert": false
}
```

### B. Ví dụ tóm tắt 3 dòng trả về ở cuối phiên (bước 5)

*(Mẫu minh họa theo đúng yêu cầu bước 5 dựa trên JSON trên; không phải log raw)*

```text
1. Trạng thái BTC & ETH: BTC $49,226.0 (+5.88% 24h) | RED | CAPITULATION (-85); ETH $1,574.45 (+5.25% 24h) | RED | CAPITULATION (-60) (F&G 13).
2. Khuyến nghị Spot: WAIT_THIN_RALLY — đứng ngoài giữ tiền mặt, không FOMO nhịp hồi do Vol mỏng (0.65x/0.84x), CVD 7D âm (-$2.63M/-$14.46M), CB Prem 24h âm (-0.1153%/-0.1169%) và Retail Long BTC dày (71.4%) sát đáo hạn Deribit 25/12.
3. Đẩy Firebase: thành công (cập nhật `radar/latest`, `snapshots/{id}` + AI JSON `2026-12-24 22:52 GMT+7`; `urgent_alert: false`).
```

---

## 3. Hai automation đã ngừng (lưu lại để tham khảo)

### `Crypto Radar Forecast Evaluator` (`crypto-radar-forecast-eval`)

- **Schedule:** `CRON_TZ=Asia/Ho_Chi_Minh 15 */6 * * *`
- **Model:** `gemini-pro-orchestrator-neon`

```text
Thực hiện phiên đánh giá sai số dự đoán & tự học cho BTC & ETH (kiểm tra mọi dự đoán 12h/1d/3d/1w/1m/1q vừa đáo hạn):
1. Chạy lệnh: <PYTHON_312_EXE> <REPO_DIR>/collector/evaluate_forecasts.py
2. Đọc <REPO_DIR>/state/eval_report.json. Tuyệt đối KHÔNG tự bịa số liệu.
3. Nếu evaluated_now_count == 0: không cần làm gì thêm, trả về 1 dòng báo số dự đoán đang chờ đáo hạn cho BTC & ETH.
4. Nếu needs_postmortem == true (có ít nhất 1 dự đoán lệch vượt ngưỡng hoặc sai hướng lớn trong significant_misses):
   - Tìm web các tin tức/chất xúc tác xảy ra giữa created_at_utc và due_at_utc (FOMC/Fed, CPI/PCE, dòng tiền ETF đột biến, thanh lý lớn, tin riêng BTC/ETH).
   - Đối chiếu với các nhân tố trong features và weight_updates để xác định mô hình đã bỏ sót thông tin gì hoặc đặt trọng số sai ở trụ nào.
   - Đọc <REPO_DIR>/state/learning_log.json và thêm 1 bản ghi postmortem mới vào mảng postmortems (giữ nguyên dữ liệu cũ, tối đa 30 phần tử) với các trường: timestamp_utc, timestamp_vn, symbol, horizon, title (<=100 ký tự), missed_catalyst, lesson (2-4 câu súc tích về nguyên nhân lệch và cách mô hình vừa hiệu chỉnh trọng số / đề xuất cải thiện).
5. Chạy lệnh đẩy báo cáo độ chính xác & bài học lên Firestore: <PYTHON_312_EXE> <REPO_DIR>/collector/push_firebase.py --learning-only
6. Trả về tóm tắt 3 dòng tiếng Việt: số dự đoán vừa chấm, MAE / tỷ lệ đúng hướng hiện tại của BTC & ETH, phiên bản model_version mới và bài học postmortem (nếu có).
```

#### Ví dụ bản ghi postmortem ghi vào `state/learning_log.json` (`postmortems[]`)

*(Trích từ phiên chạy thực tế lúc `2026-12-24 18:17 GMT+7`)*

```json
{
  "timestamp_utc": "2026-12-24T11:17:06Z",
  "timestamp_vn": "2026-12-24 18:17",
  "symbol": "BTC/ETH",
  "horizon": "12h/1w",
  "title": "ETH 1w +11.0% & BTC/ETH 12h +2.7%/+3.0% ngược dự báo nhờ Anthropic lượng tử & ép Short lễ",
  "missed_catalyst": "Trong 10 lệnh đáo hạn chấm lúc 24/12 11:17 UTC (chốt BTC $48,231.17 / ETH $1,563.93, nâng v3.472 -> v3.482), 3 lệnh lệch vượt ngưỡng: ETH 1w (tạo 17/12 07:51 UTC dưới v3.362, đáo hạn 24/12 07:51 UTC) dự báo DOWN -3.63% ($1,408.94 -> $1,357.77, biên $1,234.27–$1,481.27) nhưng bật +11.0% (lệch -14.63%, thủng biên trên); BTC 12h (tạo 23/12 21:49 UTC dưới v3.464, đáo hạn 24/12 09:49 UTC) dự báo FLAT +0.19% ($46,950.88 -> $47,040.73, biên $45,249.91–$48,831.54) nhưng tăng +2.73% (lệch -2.54%, lọt biên); ETH 12h (v3.464) dự báo FLAT -0.34% ($1,518.13 -> $1,512.94, biên $1,456.07–$1,569.81) nhưng tăng +3.02% (lệch -3.36%, lọt biên). Đáng chú ý, cặp 1m đầu tiên (tạo 24/11 07:06 UTC ở v3.0) đều đúng hướng giảm: BTC 1m -20.32% vs -4.98% (ngoài biên dưới $48,763.03), ETH 1m -8.03% vs -8.17% (sát mục tiêu $1,561.62, lọt biên); ngoài ra ETH 3d (+2.67% vs +2.95%) và BTC 1d (+1.89% vs -0.06% FLAT) đúng hướng, còn BTC 1w (+6.49% vs -5.38%, vượt biên trên $47,927.64), BTC 3d (+4.87% vs -0.20%) và ETH 1d (+2.45% vs -0.71%) dưới ngưỡng miss. Ba cụm xúc tác giai đoạn 17/12–24/12: (1) Đà hồi riêng ETH nhờ tin hậu lượng tử Anthropic (22/12) xoa dịu FUD, BitMine đạt mốc 5% cung (~6.11M+ ETH) và lập liên minh hậu lượng tử cùng Coinbase/Kraken/BNY (22/12), tiến triển testnet Hoodi nâng cấp Glamsterdam (TVL $32.64B, +6.88% 7D) cùng chứng khoán Mỹ risk-on hậu gia hạn đình chiến Mỹ–Trung 6 tháng (tới 10/07/2027; QQQ +1.21% 1D / +6.0% 5D, SPX +0.82% 1D / +5.8% 5D, VIX 15.61); (2) Farside ghi nhận phiên 23/12 Spot BTC ETF đảo dương +$19.8M (chấm dứt chuỗi rút ròng, IBIT +$58.7M, BTC Mini +$5.2M, FBTC +$5.1M vs GBTC -$39.2M; 5D -$350.9M, 20D -$3.25B), trong khi Spot ETH ETF rút -$13.7M (ETHA -$13.7M, chuỗi -2 phiên; 5D vẫn +$72.6M, 20D -$496.2M); (3) Thanh khoản lễ Giáng sinh mỏng (Spot Vol Ratio 0.55x BTC / 0.68x ETH, Spot CVD 24h -$33.39M BTC / -$16.08M ETH, CB Prem 24h -0.1234% / -0.1302%) khuếch đại short squeeze trên CoinGlass (~$300M–$611M thanh lý 24h, ~64%–69% phe Short quanh nhịp vượt $48K; ETH gần $70M Short) khi thị trường định vị trước đáo hạn quyền chọn Deribit 25/12 (~$10.6B tổng, ~44% OI; BTC ~$9.26B / ~195K hợp đồng, ETH ~$1.26B, max pain BTC ~$60K–$61K) bất chấp US10Y neo 5.028% và DXY 106.34.",
  "lesson": "Cả 3 lệnh lệch đều bị kéo về DOWN/FLAT vì 5–7/8 trụ đầu vào âm sâu (trend_cycle -0.9236 đến -1.0, spot_flow -0.7065 đến -0.8052, etf_liquidity -0.0737 đến -0.3547, derivatives -0.084 đến -0.335, macro_risk -0.213 đến -0.5952), cộng thêm trọng số âm trước chấm (trend_cycle BTC 12h -0.0082, equities_rel ETH 1w -0.0026 và ETH 12h -0.0067) gây đảo dấu và thiếu biến phản ánh tin hậu lượng tử Anthropic, liên minh BitMine hay short squeeze dịp lễ trước đáo hạn Deribit 25/12. Đợt tự học v3.472 -> v3.482 vừa nâng bias (ETH 1w 0.0885 -> 0.1108, BTC 12h 0.0558 -> 0.0742, ETH 12h 0.0398 -> 0.0648), nới vol_mult ETH 1w (0.955 -> 0.985; BTC/ETH 12h hạ nhẹ về 1.045), tăng mean_reversion (+0.0217 đến +0.0233) & equities_rel 12h (+0.0117/+0.0172), đồng thời cắt trend_cycle (-0.0275 đến -0.0344), spot_flow (-0.0213 đến -0.0286) và macro_risk (-0.0052 đến -0.0198). Tuy nhiên việc cắt trend_cycle lại đẩy BTC 12h (-0.0357) và ETH 12h (-0.025) trượt sâu vào vùng âm (toàn mô hình còn 12 trọng số âm, sâu nhất ETH 3d equities_rel -0.0829 và ETH 1d equities_rel -0.0495) trong khi vol_mult ETH 1w vẫn dưới 1.0; cần đặt sàn trọng số >= 0 trong apply_online_update, nâng sàn vol_mult ETH 1w >= 1.0 và bổ sung cờ thanh khoản lễ mỏng / short-squeeze trước kỳ đáo hạn quyền chọn lớn."
}
```

#### Ví dụ tóm tắt 3 dòng trả về ở cuối phiên (bước 6)

*(Mẫu minh họa theo đúng định dạng bước 6 từ `eval_report.json` và `learning_log.json`; không phải log raw)*

```text
1. Vừa chấm: 10 dự đoán đáo hạn (3 miss vượt ngưỡng: ETH 1w -14.63%, BTC 12h -2.54%, ETH 12h -3.36%); đang chờ 29 BTC / 29 ETH.
2. Độ chính xác tích lũy (205 lệnh/tài sản): BTC MAE 4.87% | đúng hướng 47.3% | lọt biên 62.4%; ETH MAE 4.56% | đúng hướng 43.4% | lọt biên 64.4%.
3. Mô hình & Postmortem: nâng lên v3.482; đã thêm bài học về cú bật nhờ tin hậu lượng tử Anthropic, liên minh BitMine và short squeeze thanh khoản lễ mỏng trước đáo hạn Deribit 25/12 (đã đẩy `--learning-only`).
```

### `Crypto Radar Weekly Model Audit` (`crypto-radar-weekly-audit`)

- **Schedule:** `CRON_TZ=Asia/Ho_Chi_Minh 30 8 * * 1`
- **Model:** `gemini-pro-orchestrator-neon`

```text
Thực hiện báo cáo kiểm toán dự đoán tuần (Weekly Report) cho BTC & ETH:
1. Chạy lệnh: <PYTHON_312_EXE> <REPO_DIR>/collector/evaluate_forecasts.py --weekly-report
2. Đọc <REPO_DIR>/state/weekly_reports.json, <REPO_DIR>/state/model_weights.json và <REPO_DIR>/state/learning_log.json.
3. Phân tích mức chênh lệch giữa giá dự đoán và giá thực tế trong tuần qua cho cả BTC và ETH (theo từng khung 12h, 1d, 3d, 1w, 1m, 1q): MAE %, lệch trung bình USD, độ lệch bias hệ thống và các dự đoán lệch mạnh.
4. Nếu tuần qua có dự đoán lệch lớn, tìm web nhanh tin vĩ mô/ETF/on-chain trong tuần để chỉ ra rõ thông tin nào bị bỏ sót (missed_catalyst).
5. Ghi 1 bản báo cáo tuần vào mảng postmortems trong <REPO_DIR>/state/learning_log.json (giữ nguyên các mục cũ) với các trường: timestamp_utc, timestamp_vn, symbol ('BTC/ETH'), horizon ('WEEKLY'), title (bắt đầu bằng '[Weekly Audit]'), missed_catalyst (liệt kê thông tin/biến số bị sót trong tuần), lesson (tóm tắt chênh lệch dự đoán vs thực tế, trọng số nào đã tự điều chỉnh, và đề xuất cải thiện độ chính xác cho tuần tới).
6. Chạy lại lệnh để đóng gói bản weekly_reports.json mới nhất: <PYTHON_312_EXE> <REPO_DIR>/collector/evaluate_forecasts.py --weekly-report
7. Đẩy lên Firestore để hiển thị trên tab Báo cáo tuần: <PYTHON_312_EXE> <REPO_DIR>/collector/push_firebase.py --learning-only
8. Trả về tóm tắt tiếng Việt ngắn gọn gồm bảng sai số tuần qua, thông tin bị sót và bài học đã cập nhật.
```

#### Ví dụ kết quả trả về cuối phiên (bước 8)

*(Tổng hợp từ bản kiểm toán thực tế `2026-W51` lúc `2026-12-21 08:33 GMT+7` trong `weekly_reports.json` & `learning_log.json`; phần tóm tắt là mẫu minh họa theo định dạng bước 8)*

**Bảng sai số tuần `2026-W51` (`14/12 – 20/12/2026`, 110 lệnh đã chấm)**

| Tài sản | Số lệnh | MAE % | Lệch TB (USD) | Đúng hướng % | Lọt biên % | Miss mạnh |
|---|---:|---:|---:|---:|---:|---:|
| **BTC** | 55 | 3.58% | $1,648.90 | 43.6% | 74.5% | 22 |
| **ETH** | 55 | 5.47% | $77.42 | 30.9% | 56.4% | 25 |

- **Thông tin bị sót (`missed_catalyst`, tóm tắt):** 2 pha ngược chiều lớn — (1) xả sâu đầu–giữa tuần do FOMC diều hâu, Core PPI Mỹ nóng (+0.4% m/m), ETF BTC rút chuỗi 6 phiên (-$1.15B) và sự cố riêng ETH (Etherscan, thanh lý cá voi Aave, hàng đợi rút staking); (2) đảo chiều chữ V cuối tuần nhờ tuyên bố nhân viên SEC về DeFi, Coinbase ra mắt token BlackRock iShares trên mạng Base, chứng khoán Mỹ bùng nổ và BOJ tăng lãi suất theo kiểu sell-the-fact.
- **Bài học & đề xuất cập nhật (`learning_log.json`):** Đặt sàn trọng số `>= 0.0` (chặn 13 trọng số âm xuất hiện trên 5 khung), gỡ khóa kẹp Spot CVD/taker dương khi CB Prem 24h `<= -0.08%`, ưu tiên xung Spot ETF `1D–3D` thay vì `20D` trễ, thêm cờ short-squeeze và nâng sàn `vol_mult` ETH `1w >= 1.0`.
