# w-dwdata-tweqmp 狀態(現況)

> 只記現況,不寫過程(過程見 `sgud/exp/experience.md`).本檔於 2026-11-26 建立(本套件原無 `sgud/`),目前只記錄已盤點之項目.

## 數據檔內容檢測與解析(`checkData`、`parseData`)

- **現況**:`src/checkData.mjs`(預設匯出,不拋錯,回 `{ ok, msg }`)為單一判準;`src/parseData.mjs` 於解析前呼叫之,無效即同步拋 `Error(msg)`,不再回傳 `id` 為 `'Invalid Date'`、錯誤時間或缺站之物件.判準與訊息詞彙見規則帳本 R-CHECK、R-PARSE.
- **對應規則**:R-CHECK-01~05、R-PARSE-01~02.
- **測試**:`test/unit-checkData.test.mjs`(各判準軸逐項、全位置截斷掃描、判定一致、畸形長內容)、`test/unit-parseData.test.mjs`(殘缺內容拋錯、套件自帶真實夾具之截斷掃描);合成內容產生器 `test/lib/genEqContent.mjs`(各欄逐站相異).
- **已知缺口(設計界線,不修)**:
  - 截於換行之後且已含至少 1 筆測站列之殘檔,內容層無法偵測,須下載層(w-ftp、w-dwdata-ftp,另案)以遠端檔案大小核對,或使用端以測站數等氣象署設定面知識判定.
  - 測站列之欄值只要求非空、不含逗號;欄值含 `=`(如 `Stalat==`)時 `checkData` 判有效,而 `parseData` 之 `pv` 以 `=` 切割後取第 2 段(得空值或截斷值).傳輸截斷不會產生此形;不收嚴之理由:無法對真實檔語料全量驗證不誤殺,誤拒完整檔之代價(該檔被略過)高於此形之風險.
- **未改(待裁示)**:`timeRec` 之格式字串 `'YYYY-MM-DD HH-mm:ss'`(時與分之間為連字號)疑為筆誤,主控裁定本輪不改.

## 預設 funAdd／funModify 之殘缺檔處理(`WDwdataTweqmp`)

- **現況**:下載檔內容殘缺時 `parseData` 拋出 `checkData` 之固定詞彙訊息,該項列 `failed`(不寫出、不動既有結果、不進 `fdDwCurrent`、不搬入儲存區),下輪重試;遠端檔長期殘缺者每輪回報失敗.
- **對應規則**:R-DEF-01、02、04(R-DEF-03 廢止).
- **測試**:`test/unit-badFile.test.mjs`(經本機假 FTP 伺服器 `test/lib/fakeFtpServer.mjs`,port 給 0,不連外部服務).

## 預設處理函數之檔案操作與主鍵值(`WDwdataTweqmp`,2026-11-29)

- **現況**:預設 `funRemove`、`funAdd`、`funModify` 檢查檔案操作之錯誤,失敗拋固定詞彙(帶系統錯誤碼);失敗項列 `failed`、下輪重試.預設 `funAdd`、`funModify` 原子寫入新結果、成功後才移除舊項目,不另存副本;預設 `funRemove` 不跟隨連結,非實體資料夾列 `failed`;主鍵值須為單一名稱(Windows 另不含冒號,判定於 `src/isItemName.mjs`,與 w-dwdata-ftp 之同名判定各一份,所依賴之 1.1.51 未提供)且結果路徑位於 `fdResult` 內.選項 `fdResultTemp` 已移除(傳入時忽略),本套件不提供 `funAfterStart`、`funBeforeEnd`.行為改變載於 README〈Breaking changes〉.
- **對應規則**:R-FSE-01~05、R-ID-01.
- **測試**:`test/unit-fsError.test.mjs`(本機假 FTP 伺服器;真實檔案系統狀況與 `fs` 替身製造失敗)、`test/unit-itemId.test.mjs`.Windows 無建立符號連結權限時,檔案符號連結之 1 案略過(目錄連結與懸空連結案以 junction 涵蓋).
- **已知缺口(未修)**:
  - 建構期 7 處 `fsCreateFolder` 不看回傳.各資料夾位置被檔案占用時:`fdDwStorageTemp`、`fdDwStorage`、`fdDwAttime` 於下載階段取消本輪;`fdDwCurrent` 於結束階段記 error、項目每輪重做;`fdResult` 逐項列 `failed`;`fdTagRemove` 僅刪除防抖啟用時使用(未啟用者無作用);**`fdTaskCpActualSrc`、`fdTaskCpSrc` 全程無任何錯誤、各項照列成功**(任務狀態寫入失敗被 wsemi `fsTaskCp` 吞掉,屬 wsemi／排程器,另案).
  - `srLog.error` 回傳被 reject 之 Promise 時,逐項失敗之紀錄成為未處理之 reject(w-data-scheduler 之行為,見 `sgud/feedback/feedback.md`).

## 最近一次驗證

- 2026-11-29:基準版本 1.1.49(`package.json` 未改);依賴 w-dwdata-ftp 1.1.51、w-data-scheduler 1.0.78、wsemi 1.9.84;Node 24、Windows;全套 94 案:93 通過、1 略過(檔案符號連結案)、0 失敗;非 Windows 實機未跑(冒號於非 Windows 之判定以參數注入測);詳見該日各輪修正報告.
- 2026-11-26:基準版本 1.1.39;依賴 w-dwdata-ftp 1.1.40、wsemi 1.9.78;全套 61 案通過(既有 21、新增 40);詳見該輪修正報告.
