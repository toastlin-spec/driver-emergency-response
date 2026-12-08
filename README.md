# 緊急應變 App（山隆通運 台中廠 油運／貨櫃司機）

打開就能找到：**事故應變步驟、SDS、緊急電話、證件**。PWA 網頁 App，可加到手機主畫面，**沒有網路也能用**。

## 司機安裝方式

1. 用手機開啟網址（Netlify 上線後的網址），輸入通行碼。
2. 第一次選「所屬單位」（油運 → 調度蔡尚璁；貨櫃 → 調度馮令竹）和姓名。
3. 加到主畫面：
   - **Android（Chrome）**：右上「⋮」→「加到主畫面」或「安裝應用程式」
   - **iPhone（Safari）**：下方「分享」→「加入主畫面」
4. 第一次開啟需要網路（會下載約 7 MB），之後在山區、隧道沒訊號也能看。
5. 有新資料時，App 上方會出現藍色「資料已更新 → 重新載入」。

## 功能（最多三層）

| 首頁 | 第 2 層 | 第 3 層 |
|---|---|---|
| 今日車次（車號＋油品） | 選車號、油品 | |
| 🚨 事故應變 | 7 種事故 ＋ 共通原則 ＋ 夜間原則 | 步驟卡（每步可直接撥號、開 SDS） |
| 🧪 SDS | 4 種油品清單 | 重點卡 → 原始 SDS 全頁 |
| ☎️ 緊急電話 | 通報順序、外部單位、縣市分類 | 依縣市的醫院／消防／環保／吊車／堆高機／除污／職安／爆胎（撥號＋導航）；🛣️ 國道特約拖救（依區段、只看可拖大型車） |
| 🪪 證件 | 運送證／桶槽證（依到期日排序）＋「📷 上傳照片」 | 全螢幕出示（可旋轉、螢幕不休眠）；自己上傳的可修改、傳給管理員、刪除 |
| 🆘 緊急求救（首頁按住 2 秒） | 自動定位 → 國道幾 K／方向 → 簡訊給調度、撥調度、119、110 | |
| 📣 通報小幫手 | 勾選狀況＋GPS（國道自動換算幾 K）→ 撥號／簡訊／複製到 LINE | |

每一頁底部固定：**119／110／調度**一鍵撥號。到期提醒：60 天內黃色、已過期紅色。

### 司機自己上傳證件（只存在自己手機）

換新證後，公司資料還沒更新前，司機可以先自己上傳：

1. 證件 → 選「運送證」或「桶槽證」分頁 → **📷 上傳照片** → 拍照或從相簿選（可旋轉）。
2. 姓名（運送證預設帶自己的名字）或車號（桶槽證可直接點車號）。
3. **有效日期一律自己看證件輸入**（民國 年／月／日），App 不會自動辨識。
4. 儲存後，證件清單會多出「我上傳的」一區；同一個人或同一台車，到期提醒會以**日期較新的那張**為準，公司那張下面會註明「手機上有較新的證件」。
5. 打開上傳的證件，可以 **✎ 修改**、**📤 傳給管理員**（手機分享選單，選 LINE 傳給管理員；不支援分享的手機會改成下載照片並複製說明文字）、**🗑 刪除**。

注意：

- 照片和日期**只存在那支手機的瀏覽器裡**，不會上傳到網路，其他司機看不到。
- **換手機、清除瀏覽器資料、刪除 App 都會一起消失**，所以要請司機「傳給管理員」，由維護人員依「證件換新」流程（遮蔽個資後）更新到公司資料。
- 管理員收到照片後，原始照片請放在 app 資料夾的上一層，**不要放進 site 或 Git**。

## 資料夾結構

```
app/
├─ site/                 ← 上線的網站（Netlify 發佈這個資料夾）
│  ├─ index.html, app.js, app.css, sw.js, manifest.webmanifest
│  ├─ data/
│  │  ├─ app.json        通報對象（調度、主管、安保）、外部電話、通行碼雜湊
│  │  ├─ contacts.json   電話表（由 Excel 自動產生，不要手改）
│  │  ├─ procedures.json 事故應變步驟
│  │  ├─ sds.json        SDS 重點
│  │  ├─ fleet.json      司機運送證、桶槽證（日期、序號）
│  │  └─ build.json      版本號（自動產生）
│  ├─ files/certs/       證件圖（已遮蔽個資）
│  ├─ files/sds/         SDS 原始 PDF 與每頁圖片
│  └─ icons/
└─ tools/                ← 維護用 PowerShell 腳本（Windows 內建即可執行）
```

**原始檔（含身分證、出生日期、住址）放在 app 資料夾的上一層，不會進 Git。** `.gitignore` 也擋掉了 Word／Excel／jfif 檔。

## 更新資料（維護人員）

所有指令都在 `app` 資料夾中、用 PowerShell 執行：

| 要更新什麼 | 怎麼做 |
|---|---|
| 緊急電話一覽表 | 新版 Q3M00701 Excel 放到上一層（檔名含 `Q3M00701`）→ `tools\build.ps1 -Contacts` |
| 調度／主管／安保電話 | 修改 `site\data\app.json` |
| 國道特約拖救廠商 | 新版「國道特約拖救廠商清單-YYYY-MM-DD.csv」放到上一層 → `tools\build-tow.ps1`（區段起迄寫在這支腳本裡，高公局改區段時一併修改） |
| 國道里程換算 | `tools\build-fwy.ps1`（需要網路，自動下載高公局「路段」「路段線型」開放資料 → `site\data\fwy.json`）；國道改線、新增交流道後重跑 |
| 隔離距離 | 修改 `site\data\sds.json` 的 `erg`（目前依 ERG 2024 指南 128）；要顯示在哪些事故，看 `procedures.json` 各事故的 `erg` 欄位（fire／spill／all） |
| 證件換新 | 新證影像放到上一層 → 修改 `tools\process-images.ps1` 裡的檔名（必要時調整遮蔽／裁切座標）→ 執行它 → 修改 `site\data\fleet.json` 的日期 → **用眼睛檢查輸出圖片確實遮住個資** |
| SDS 改版 | 新 PDF 放到上一層、檔名對應 `tools\build-sds.ps1` → 執行它 → 對照新版內容修改 `site\data\sds.json` 的重點與頁數 |
| 應變步驟 | 修改 `site\data\procedures.json` |

**每次改完都要執行**：

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

它會檢查 JSON 格式、重新產生離線快取清單與版本號。接著 `git commit`、`git push`，Netlify 約 1 分鐘自動上線，司機手機會出現「資料已更新」。

## 通行碼

- 目前的通行碼由維護人員保管，**不寫在本檔或任何程式裡**（app.json 只存雜湊值）
- 更換：`powershell -ExecutionPolicy Bypass -File tools\set-pin.ps1 -Pin 新的數字`，再執行 `tools\build.ps1`
- 取消：`tools\set-pin.ps1 -Off`
- 注意：通行碼只是**防止路人誤用**，不是真正的資安保護。知道網址的人仍可能直接讀到資料檔，所以**網站上絕不放未遮蔽的個資**。網站已設定不讓搜尋引擎收錄。

## 本機測試

```powershell
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```

瀏覽器開 http://localhost:8080 。（Chrome 開發者工具 → 切換手機尺寸，可模擬手機畫面）

加上 `-NoPin -Port 8081` 可在本機略過通行碼（只影響本機預覽，不會改檔案或線上網站）。

## 部署：GitHub 私有庫 ＋ Netlify（只需做一次）

1. **GitHub**：登入 → 右上「＋」→ New repository → 名稱例如 `eapp-taichung` → 選 **Private** → 不要勾選任何初始檔案 → Create。
2. **推送程式**（在 `app` 資料夾）：
   ```powershell
   git remote add origin https://github.com/你的帳號/eapp-taichung.git
   git push -u origin main
   ```
3. **Netlify**：登入（可用 GitHub 帳號）→ Add new site → Import an existing project → GitHub → 授權並選 `eapp-taichung` → Build command 留空、Publish directory 填 `site`（`netlify.toml` 已設定好）→ Deploy。
4. Site configuration → Change site name，改成好記的名稱（例如 `xxx.netlify.app`）。
5. 用手機開網址測試一次，再把網址和通行碼給司機。

之後只要 `git push`，Netlify 就會自動更新。

## 待確認事項

- 事故應變步驟順序是依 Q3M007 流程圖整理，**請駐區安保確認**後再正式使用。
- HBA-3260／3276／3287 的桶槽證沒有標示油品，選車次時四種油品都可選。
- 醫院資料來源較舊，部分名稱或電話可能已異動。
- 隔離距離（50／300／800 公尺）引用美國 ERG 2024 指南 128，請駐區安保確認是否與公司規定一致。
- 國道里程是 GPS 推算（誤差約 0.1～0.3 公里）；停車時通常無法判斷行車方向，App 會請司機自己點選。
- 國道特約拖救清單中有多筆「⚠ 待核對」（同址同電話不同名稱、各表地址或電話不一致）；第 7 區段（國道5號）只有 110 年舊資料；翔方汽車市話 04-2407111 少一碼，請向高公局或廠商確認。
