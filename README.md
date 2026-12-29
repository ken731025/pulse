# PULSE

致敬經典 BM98 的影片同步下落式音樂節奏遊戲。支援 5K+轉盤、4K、YouTube MV 同步與 BMS 曲包。

網頁版：<https://ken731025.github.io/pulse/>

## 更換掉落音符

在選歌大廳、遊戲設定或暫停選單點「音符皮膚」。除了原版街機，還有霓虹、晶石、像素、機甲、糖果、極簡六個系列，每系列 6 款。選擇造型或按「隨機試穿」，可切換 4K／5K+S 預覽，也可以暫停預覽比對細節。

按「套用皮膚」後，這台裝置的瀏覽器會記住選擇。按「原版」再套用就能還原。雙人共用一款皮膚，換膚不影響譜面、判定或分數。

## 更換打擊特效

在選歌大廳、遊戲設定或暫停選單點「打擊特效」。光能、星際、自然、像素、派對、節奏各有 6 款，另可選街機火花或關閉特效。可以按「隨機試打」，再按 D、F、J 或點預覽軌道試打。想看清密集音符時，可把強度調成「輕柔」。

按「套用特效」後，瀏覽器會分別記住特效、強度與音符皮膚。雙人共用同一款特效，命中時各自在自己的軌道顯示。特效不影響判定或分數。

## 在 iPhone 上玩

### 方法 A：Safari 加入主畫面（最快）

1. 用 iPhone 的 Safari 打開 <https://ken731025.github.io/pulse/>
2. 點分享按鈕
3. 選「加入主畫面」
4. 從主畫面圖示開啟，即可全螢幕遊玩

### 方法 B：安裝原生 iOS App

這個 repo 已包含 Capacitor iOS 專案。實機安裝需要一台 Mac、Xcode，以及你自己的 Apple ID。

```bash
npm install
npm run ios:sync
npm run ios:open
```

接著在 Xcode：

1. 打開 `ios/App/App.xcodeproj`（或執行 `npm run ios:open`）
2. 選取 App target → Signing & Capabilities
3. 勾選 Automatically manage signing，Team 選你的 Apple ID
4. 用傳輸線接上 iPhone，上方裝置選你的手機
5. 按 Run

第一次安裝後，若系統提示「未受信任的開發者」，到  
設定 → 一般 → VPN 與裝置管理  
信任你的開發者憑證。

開發用模擬器：

```bash
npm run ios:run
```

## 本機開發

```bash
npm install
npm run dev
npm test
npm run build
```

## iOS 專案說明

- Bundle ID：`com.pulse.bm98`
- 顯示名稱：PULSE
- 內建曲目（J219、合成示範曲）可離線遊玩
- YouTube MV 曲目需要網路
- 遊玩時會使用觸控寬鍵；甩機搓盤需要動作感測權限
