# BTC Early-Warning Radar

Radar theo dõi thị trường Bitcoin mỗi **1 giờ** theo **2 trục độc lập** (Trend/Risk `GREEN/YELLOW/RED` trên **7 trụ cột**: Cycle, Multi-Ex Derivatives & Options, ETF & Liquidity, US Macro & Credit, Equities & Divergence, Spot Flow, On-Chain & Miners + trục **Stretch/Reversal** `CAPITULATION ↔ EUPHORIA`), chạy bằng **Antigravity Scheduled Automation**, lưu lịch sử trên **Firebase Firestore**, bắn **FCM/Telegram Alert** miễn phí (Spark Plan $0), và hiển thị qua **Firebase Hosting PWA**.

## Cấu trúc thư mục

- `collector/fetch_metrics.py` — Script Python thuần (0 thư viện ngoài) lấy dữ liệu Binance Spot/Futures, Coinbase Premium, Bybit/OKX, Deribit Options/Futures, Farside Spot ETF, DeFiLlama (USDT/USDC), CoinMetrics/BGeometrics On-chain, Blockchain.info Hashrate, Alternative.me, Yahoo Finance & FRED (kèm `state/slow_cache.json` cho nguồn chậm); chấm điểm 2 trục và cờ kích hoạt AI / thông báo.
- `collector/push_firebase.py` — Đẩy snapshot lên Firestore (`radar/latest`, `snapshots/{id}`) và gọi thẳng FCM HTTP v1 API bằng Service Account JSON (không cần Cloud Functions / Blaze plan).
- `public/` — Giao diện Mobile-first PWA (`index.html`, `app.js`, `styles.css`, `manifest.json`, `sw.js`, `firebase-messaging-sw.js`).
- `firestore.rules` — Chặn mọi truy cập ngoài tài khoản Gmail chủ sở hữu.

## Thiết lập nhanh (5 phút, Spark Plan $0)

### 1. Cài 1 thư viện Python duy nhất (dùng đúng Windows Python 3.12)
```powershell
C:\Users\cuong\AppData\Local\Programs\Python\Python312\python.exe -m pip install -r d:\Code\btc-radar\requirements.txt
```
*(Lưu ý: không dùng MSYS2 Python ở `C:\msys64\ucrt64\bin\python.exe` vì thiếu CA certificates SSL.)*

### 2. Tạo Firebase Project mới
1. Vào [Firebase Console](https://console.firebase.google.com/) → **Add project** (ví dụ `btc-radar-personal`).
2. **Authentication** → bật **Google** sign-in.
3. **Firestore Database** → Create database (Production mode, region `asia-southeast1`).
4. **Project Settings → General → Your apps → Web (`</>`)** → copy config dán vào `public/firebase-config.js`.
5. **Project Settings → Cloud Messaging → Web configuration → Web Push certificates** → Generate key pair → dán vào `BTC_RADAR_VAPID_KEY` trong `public/firebase-config.js`.
6. **Project Settings → Service accounts → Generate new private key** → lưu file về:
   ```
   d:\Code\btc-radar\config\service-account.json
   ```
   *(File này đã có trong `.gitignore`, tuyệt đối không commit.)*

### 3. Cập nhật chủ sở hữu & Deploy PWA
1. Sửa `YOUR_EMAIL@gmail.com` trong `firestore.rules` thành Gmail của bạn.
2. Copy `.firebaserc.example` thành `.firebaserc` và điền `projectId` của bạn.
3. Deploy:
   ```powershell
   cd d:\Code\btc-radar
   firebase.cmd login
   firebase.cmd deploy --only hosting,firestore
   ```
4. Mở URL `https://<project-id>.web.app` trên điện thoại → **Add to Home Screen** → Đăng nhập Google → bấm **Bật Push Alert**.

### 4. Chạy thử thủ công & Bật Automation 1h
```powershell
C:\Users\cuong\AppData\Local\Programs\Python\Python312\python.exe d:\Code\btc-radar\collector\fetch_metrics.py
C:\Users\cuong\AppData\Local\Programs\Python\Python312\python.exe d:\Code\btc-radar\collector\push_firebase.py --force-notify
```
Sau đó mở **Automations Dashboard** trong Antigravity để bật **`BTC Radar Hourly Monitor`**.

Xem đầy đủ prompt của 3 task automation và ví dụ kết quả trả ra tại [`docs/AUTOMATIONS.md`](docs/AUTOMATIONS.md).
