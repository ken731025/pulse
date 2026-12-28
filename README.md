# PULSE

致敬經典 BM98 的影片同步下落式音樂節奏遊戲。支援 5K+轉盤、4K、YouTube MV 同步與 BMS 曲包。

網頁版：<https://ken731025.github.io/pulse/>

## 在 iPhone 上玩

### 方法 A：Safari 加入主畫面（最快）

1. 用 iPhone 的 Safari 打開 <https://ken731025.github.io/pulse/>
2. 點分享按鈕
3. 選「加入主畫面」
4. 從主畫面圖示開啟，即可全螢幕遊玩

### 方法 B：安裝原生 iOS App

這個 repo 已包含 Capacitor iOS 專案。Windows 可用 GitHub 建置出的 IPA，再用 Sideloadly 安裝。Mac 則可直接用 Xcode。

#### Windows + Sideloadly

1. 到 GitHub Actions 下載 `PULSE-ipa` 產物，解壓得到 `PULSE.ipa`
2. 安裝 Apple 的 iTunes / Apple Devices，以及 [Sideloadly](https://sideloadly.io/)
3. 用傳輸線接上 iPhone，解鎖並點「信任」
4. 打開 Sideloadly，選取 `PULSE.ipa`，輸入你的 Apple ID，按 Start
5. 到 iPhone 的「設定 → 一般 → VPN 與裝置管理」信任開發者
6. 若系統要求，到「設定 → 隱私權與安全性 → 開發者模式」打開開發者模式

免費 Apple ID 簽出的 App 約 7 天需要重簽一次。

#### Mac + Xcode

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
