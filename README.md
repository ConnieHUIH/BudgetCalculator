# Exchange Budgeting Tools

BudgetCalculator 是個可以幫助你整理複雜交換預算與記帳的小工具。<br>
輸入你的財力證明門檻、預算，以及實際支出金額，就能幫你掌握你的開支情形，並可匯出 csv 或 excel 留存你的紀錄。

![BudgetCalculator 介面截圖](./docs/screenshot.png)
![BudgetCalculator 介面截圖1](./docs/screenshot1.png)

### 功能

- **總覽對照**：頂端總覽區對照預算門檻與實際支出。
- **三層預算**：分類 → 群組 → 項目，可用滑桿或直接輸入金額，支援鎖定、拖曳排序、左滑刪除。
- **多幣別**：預設 US$ 與 NT$，可從「⋯ 更多」→「設定幣別」加入其他幣別。
- **記帳追蹤**：記錄本次付款與已付款項目的支出，顯示各項目的餘額／超支狀態。
- **每月／每週預算**：統計該期間的淨開支與剩餘額度。
- **匯入／匯出**：支援 CSV 與 Excel。
由於本工具沒有連接資料庫，所以不需要擔心資料被記錄；若需要，可以自行下載至電腦於本地端運行，或者串接偏好的雲端資料庫。

### 資料儲存與備份

在 GitHub Pages 上，輸入的資料只會存在**當下使用的瀏覽器**（localStorage），不會上傳到伺服器，所以不用擔心會被其他人看到。
- 換手機、換瀏覽器，或在電腦與手機之間切換時，資料**不會自動同步**。
- 清除瀏覽器資料或網站資料，會一併清掉預算與記帳紀錄。
- 在 iPhone 上，「加入主畫面」的捷徑與 Safari 分頁可能使用各自獨立的儲存空間，資料不一定互通。
- 建議定期使用「匯出 CSV」備份；換裝置時再用「匯入 CSV」還原。

## 如何加到手機主畫面開始使用

> **Note:** BudgetCalculator is designed for desktop browsers, but you can still use it on your phone. (BudgetCalculator 主要為電腦瀏覽器設計，不過手機也可以使用。)
1. 用手機瀏覽器開啟網站（`https://conniehuih.github.io/BudgetCalculator/`）。
2. iPhone：Safari 分享 → 加入主畫面；Android：Chrome 選單 → 加到主畫面。
3. 之後從主畫面開啟，資料會保留在該裝置上。



*程式碼與 GenAI (Gemini, ChatGPT, Claude) 協作而成。