# Crypto Radar: đánh giá cách nhận định và đề xuất cải tiến

Ngày 25/12/2026. Đây là đánh giá phương pháp của app dựa trên dữ liệu lịch sử, không phải lời khuyên đầu tư.

## Tình trạng (cập nhật 25/12/2026)

Các mục bên dưới mô tả app **trước** khi sửa.

- **Đã sửa trong code:** câu chữ ở mục 6; giới hạn tiền mua; ETF "-"; on-chain trễ (lấy MVRV từ Coin Metrics, hiện ngày dữ liệu, bỏ SOPR cũ); ngưỡng Coinbase Premium; khi RED thì không còn gợi ý mua; DCA_SELL không còn khuyên bán.
- **Đã thay:** dự báo giá và tự học cũ được bỏ, thay bằng đèn cảnh báo và sổ tự chấm điểm.
- **Đã thử, không đưa vào đèn:** open interest và Long/Short (kho Binance, BTC từ 09/2020, ETH từ 12/2021). 14 dấu hiệu được chốt trước, chọn trên dữ liệu tới 2023, chấm trên 2024-2026. Chỉ Long/Short nhỏ lẻ từ 2,45 qua vòng đầu; vòng sau BTC 10/22 (bình thường 25%), ETH 27/63 (bình thường 43%), không đạt. Ghép vào làm đèn đỏ kém đi (BTC 7/12 còn 7/19, ETH 8/12 còn 18/39).
- **Chưa làm:** prompt mới (mục 8).

### Đèn đang dùng (khác bản thiết kế ở mục 7)

**Thành tích app đang dùng.** Chạy lại đúng code của app từ 09/2019 đến 12/2026, kiểm tra 2 giờ một lần như thật, chấm bằng giá thấp nhất từng giờ. Mỗi lần chấm là một khoảng 14 ngày không chồng nhau:

| | BTC | ETH |
|---|---|---|
| *Thời điểm bất kỳ* | *29%* | *41%* |
| **Đèn đỏ: từ 2 dấu hiệu cùng bật, giữ 7 ngày** | **14/23 (61%)** | **18/28 (64%)** |

**So sánh các cách bật đèn** (đo nhanh, mỗi ngày một lần):

| Cách bật đèn đỏ | BTC | ETH |
|---|---|---|
| *Ngày thường* | *29%* | *42%* |
| Từ 2 dấu hiệu cùng bật, giữ 7 ngày | 15/23 (65%) | 15/22 (68%) |
| Thiết kế mục 7 (thêm bán tháo và "đầu hàng") | 21/58 (36%) | 28/52 (54%) |

- **Vì sao bỏ thiết kế mục 7:** thêm hai điều kiện đó làm đèn đỏ sáng nhiều hơn nhưng kém đúng hẳn.
- **Đèn vàng** không báo trước tốt hơn ngày thường (BTC 38/149, ETH 63/150). Chỉ là lời nhắc kỷ luật.
- **Đèn đỏ bỏ sót đa số:** chỉ 3 trong 42 giai đoạn giảm mạnh của BTC và 4 trong 32 của ETH có đèn đỏ trong vòng 7 ngày quanh lúc bắt đầu.
- **Tự học không làm app đoán giỏi hơn.** Khi thử để app tự chọn dấu hiệu theo thành tích quá khứ, kết quả không tốt hơn. Vì vậy sổ điểm chỉ dùng để hạ đèn đỏ khi nó sai nhiều, và để bạn thấy thành tích thật.
- Quy tắc được chọn khi đã xem dữ liệu này, nên kết quả thật có thể kém hơn.

## 1. Kết luận

App hiện **chưa** đủ tốt để tin vào nhận định mua/bán. Nên đổi vai trò của app:

- **Từ:** đoán giá và khuyên mua/bán.
- **Sang:** cái phanh. Báo khi rủi ro cao hơn bình thường, giữ kỷ luật số tiền mua, và tự chấm điểm công khai.

Hai giới hạn phải chấp nhận:

- **Phần lớn đợt giảm mạnh không có báo trước.** Không bộ chỉ số nào trong app thấy trước được đa số.
- **Chưa có tín hiệu báo tăng nào đáng tin.** App không nên có đèn xanh "mua đi".

## 2. Cách kiểm tra

- Dựng lại dữ liệu từng ngày 2017-2026 cho BTC và ETH, chỉ dùng thứ đã biết vào ngày đó.
- Cho chính code của app chấm lại lịch sử.
- "Trúng" = giá có lúc giảm từ 10% trở lên trong 14 ngày sau cảnh báo.
- Đếm theo **đợt** cảnh báo, không đếm theo ngày. Một đợt kéo dài 20 ngày chỉ tính một lần.
- So với **mức bình thường**: chọn một ngày bất kỳ thì khả năng giảm 10% trong 14 ngày là bao nhiêu.

Hạn chế:

- Không có lịch sử dài cho tỷ lệ Long/Short, open interest, options skew, quarterly basis, hash ribbons. Các chỉ số này **chưa được kiểm chứng**.
- Đã thử hàng trăm phép so sánh trên cùng dữ liệu, nên vài kết quả đẹp có thể do may mắn.
- Bản chấm lại dùng on-chain trễ 1 ngày, còn app thật đang trễ 7 ngày.

## 3. App hiện tại đúng tới đâu

### Lời khuyên của app (2024-2026, đếm theo đợt)

| App nói | BTC: số đợt giảm từ 10% | ETH: số đợt giảm từ 10% | Nhận xét |
|---|---|---|---|
| *Mức bình thường* | *26%* | *43%* | |
| WAIT_CAPITULATION (đầu hàng, Mỹ vẫn xả) | 5/8 | 7/10 | Có ích, mẫu còn ít |
| DEFENSIVE_TRIM (hạ tỷ trọng) | 5/16 | 5/15 | Không khác bình thường |
| DCA_BUY (mua từ từ) | 6/25 | 11/20 | Không phải lúc an toàn hơn |
| DCA_SELL (bắt đầu bán) | 1/12 | 1/7 | **Ngược**: 30 ngày sau giá tăng trung bình 10-12% |

### Đoán giá và tự học (2022-2026)

- Đúng hướng khoảng 50%, ngang tung đồng xu.
- Sai số bằng hoặc lớn hơn cách đoán "giá đứng yên".
- Bản tự học không tốt hơn bản giữ nguyên trọng số.
- Bài học AI viết ra chỉ để hiển thị. Không có code nào đọc lại.

## 4. Từng chỉ số: giữ, sửa hay bỏ

| Chỉ số | Kết quả | Đề xuất |
|---|---|---|
| Bán tháo: volume từ 1,8 lần và giảm từ 5% trong 24h | BTC 17/32 đợt trúng (53%, bình thường 29%). ETH 15/31, không khác | **Giữ cho BTC**. Báo lúc giá đã giảm, không phải báo trước |
| ETF rút mạnh 5 ngày | BTC 4/12, ETH 6/12 | Giữ làm dấu hiệu phụ |
| Stablecoin giảm từ 2 tỷ USD trong 7 ngày | BTC 6/13, ETH 9/13 | **Nâng lên** thành dấu hiệu chính thức, đang theo dõi |
| Funding từ 0,035% | BTC 3/13, ETH 4/12 | Dấu hiệu phụ: "sắp biến động mạnh", không phải lệnh bán |
| Mayer từ 2,2 hoặc MVRV từ 3 | Đúng ở đỉnh cũ, từ 2022 chưa bật lần nào | Giữ làm báo động đỉnh chu kỳ |
| RSI ngày từ 73, Fear & Greed cao | Với BTC từ 2022, giá thường tăng tiếp. Trước đó lúc đúng lúc sai | **Bỏ** khỏi lệnh bán |
| US10Y từ 4,75, DXY từ 106, lợi suất thực từ 2,25 | Không báo trước; trụ Vĩ mô từng RED liền 169 ngày | **Bỏ** khỏi RED, chỉ để tham khảo |
| Giá dưới MA200D / EMA50W | Không tăng khả năng giảm 14 ngày | Chỉ mô tả bối cảnh |
| Coinbase Premium | Sau khi sửa lỗi USDT, ngưỡng cũ gần như không bao giờ chạm | Đặt lại ngưỡng, tạm thời chỉ tham khảo |
| CVD, taker, BB Width | Không báo trước ổn định | Chỉ tham khảo |
| Số trụ RED | Không xếp hạng được rủi ro BTC: 24/23/30/25% cho 0/1/2/3+ trụ | **Bỏ cách đếm trụ**. Nhiều trụ thực ra cùng đo một thứ |

### Ghép các dấu hiệu lại

Năm dấu hiệu: bán tháo, ETF rút, stablecoin rút, funding nóng, đỉnh chu kỳ.

| Cách báo động | BTC từ 2019 | BTC từ 2022 | ETH từ 2019 | ETH từ 2022 |
|---|---|---|---|---|
| *Mức bình thường* | *29%* | *26%* | *42%* | *41%* |
| 1 dấu hiệu bất kỳ | 9/38 (24%) | 7/28 (25%) | 15/36 (42%) | 12/25 (48%) |
| **2 dấu hiệu trở lên cùng lúc** | **7/11 (64%)** | **6/8 (75%)** | **7/11 (64%)** | **6/7 (86%)** |

- Báo khi có 1 dấu hiệu thì không hơn đoán mò.
- Báo khi có 2 dấu hiệu trở lên thì khác biệt rõ, nhưng chỉ khoảng 1-2 lần mỗi năm và bỏ sót đa số đợt giảm.
- Quy tắc này được chọn sau khi đã xem dữ liệu. Phải theo dõi thật mới biết có đứng vững không.

## 5. Lỗi dữ liệu cần sửa

1. **ETF chưa công bố bị tính là 0.** Bảng Farside hiện dấu "-" cho ngày chưa có số, app đọc thành 0 USD. Ngày 24/12, ETF BTC 5 ngày hiện -261 triệu, đúng ra là -351 triệu. Số 0 giả còn có thể thỏa điều kiện "dòng tiền xác nhận" của lệnh gom mạnh.
2. **On-chain trễ 7 ngày mà không báo.** Gói miễn phí của bitcoin-data.com trễ 7 ngày và cho 15 lượt/ngày, app cần 16. Nên lấy MVRV từ Coin Metrics, ghi ngày dữ liệu, bỏ SOPR khỏi phần chấm khi cũ hơn 2 ngày.
3. **Ngưỡng Coinbase Premium phải đặt lại.** Đây là hệ quả của bản sửa USDT: ngưỡng gom mạnh (+0,02%) chỉ đạt 2,6% số ngày với BTC.
4. **Nên bắt đầu lưu hằng ngày:** Long/Short, open interest, options skew, hash ribbons. Binance có kho lịch sử miễn phí từ 09/2020 cho open interest và Long/Short, có thể tải về để kiểm chứng.
5. **Thêm sau, chỉ để ghi nhận:** dòng tiền vào/ra sàn (Coin Metrics), lịch CPI và FOMC, ngày đáo hạn options.

## 6. Câu chữ dễ làm bạn mua nhầm

| Đang hiện | Vấn đề | Nên đổi thành |
|---|---|---|
| "CÓ — Dòng tiền & Mỹ đang gom" | Code không hề kiểm tra người Mỹ có gom không. Đang hiện cho ETH dù premium gần 0 | "CHƯA — Chưa an toàn để gom mạnh. Giá rẻ hơn trước nhưng có thể còn rẻ nữa." |
| "CHỌN LỌC — Mua nhỏ theo nhịp" | Hiện cả khi không có tín hiệu mua | "KHÔNG CÓ TÍN HIỆU — Hôm nay không cần làm gì." |
| "KHÔNG — Đang vùng quá bán sâu" | Dễ hiểu là đã tới đáy | "Đừng bán vì hoảng. Đây KHÔNG phải tín hiệu mua." |
| "GIỮ VỊ THẾ — Vùng cân bằng" | Hiện cả khi trạng thái RED (24% số ngày BTC, 47% ETH) | Khi RED: "RỦI RO CAO — Đừng mua thêm vì thấy giá rẻ." |
| "Vùng đáy xác nhận — Có thể gom mạnh" | Không ai xác nhận được đáy | Bỏ, và bỏ luôn "25–40% tiền mặt" |

**Phần chia vốn không nhớ lần mua trước.** Mỗi ngày DCA_BUY đều gợi ý 10% số tiền còn lại. Làm theo 16 ngày như vậy là hết khoảng 80% tiền. Cần nhịp mua (ví dụ tối đa 1 lần mỗi tuần) và trần tổng.

## 7. Thiết kế mới

### Đèn do code quyết định, không phải AI

| Đèn | Khi nào | App nói |
|---|---|---|
| ĐỎ | Từ 2 dấu hiệu cùng bật; hoặc bán tháo ở BTC trong 14 ngày qua; hoặc WAIT_CAPITULATION | "Đừng mua thêm." |
| VÀNG | 1 dấu hiệu bật, hoặc giá vừa tăng từ 8% trong 7 ngày | "Đừng mua đuổi. Chỉ mua đúng số tiền theo lịch." |
| XÁM | Còn lại | "Không có tín hiệu. Mua theo lịch đã định hoặc không làm gì." |
| THIẾU DỮ LIỆU | Nguồn chính lỗi | "Chưa kết luận." |

Đèn VÀNG là quy tắc kỷ luật, không phải dự báo. Riêng một dấu hiệu chưa chứng tỏ được là có ích, và mua sau tuần tăng mạnh cũng không chắc lỗ hơn mua đều.

Mỗi cảnh báo luôn kèm thành tích, ví dụ: *"Kiểu cảnh báo này: 7 trên 11 lần giá giảm thêm từ 10% trong 14 ngày. Bình thường: khoảng 3 trên 10."*

### Cách app tự cải thiện

1. Mỗi lần đèn bật, ghi lại: ngày, giá, dấu hiệu nào bật.
2. Sau 14 ngày, code tự chấm trúng hay trượt.
3. Cập nhật tỷ lệ trúng của từng dấu hiệu, lấy lịch sử làm điểm xuất phát nhưng chỉ tính một nửa:

   `tỷ lệ = (0,5 × trúng_lịch_sử + trúng_thật + 2 × mức_bình_thường) / (0,5 × đợt_lịch_sử + đợt_thật + 2)`

4. Tỷ lệ tụt về gần mức bình thường thì dấu hiệu tự xuống hạng "chỉ tham khảo".
5. Dấu hiệu mới hoặc ý tưởng của AI chạy thử trong im lặng. Chỉ được lên đèn khi thắng mức bình thường trên cả lịch sử lẫn thực tế.
6. Bỏ cách cũ: chỉnh 48 trọng số sau từng dự báo giá.

**Tốc độ học sẽ chậm.** Mỗi dấu hiệu chỉ bật khoảng 1-4 lần mỗi năm. Để chắc chắn một dấu hiệu đúng khoảng 50% thay vì 30%, cần chừng 35 lần báo.

## 8. Prompt AI

Vấn đề chính của 3 prompt hiện tại:

- Lời nhận định mẫu dài 419 từ và 191 con số. Người không chuyên không đọc nổi.
- AI phải đưa khuyến nghị cụ thể, không được phép nói "không rõ".
- Không bắt nêu lý do ngược lại, không cần link nguồn.
- AI giải thích sau khi đã biết kết quả, nên lúc nào cũng có lý do nghe hợp lý.
- AI tự sửa file lịch sử. File hỏng thì lần chạy sau có thể xóa sạch bài học.
- Chữ do AI viết được chèn thẳng vào trang web, có thể bị lợi dụng.

Bản thay thế: [`PROMPTS-MOI.md`](PROMPTS-MOI.md). Vai trò mới của AI: diễn giải dễ hiểu, tìm tin có nguồn, nêu cả hai phía, đề xuất giả thuyết. AI không chọn đèn và không sửa số.

## 9. Thứ tự nên làm

1. **Chống hiểu nhầm:** sửa câu chữ ở mục 6, bỏ DCA_SELL theo RSI/funding/F&G, ẩn dự báo giá, đặt trần số tiền mua.
2. **Sửa dữ liệu:** ETF "-", on-chain trễ, ghi ngày dữ liệu.
3. **Đèn mới và sổ chấm điểm** (mục 7), kèm prompt mới và chặn chèn HTML.
4. **Mở rộng:** tải lịch sử open interest và Long/Short, kiểm chứng rồi mới cho lên đèn.
