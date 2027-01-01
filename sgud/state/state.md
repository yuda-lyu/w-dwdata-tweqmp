# w-dwdata-tweqmp 狀態(現況)

> 只記現況,不寫過程(過程見 `sgud/exp/experience.md`).本檔於 2026-11-26 建立(本套件原無 `sgud/`),目前只記錄已盤點之項目.

## 數據檔內容檢測與解析(`checkData`、`parseData`)

- **現況**:`src/checkData.mjs`(預設匯出,不拋錯,回 `{ ok, msg }`)為單一判準;`src/parseData.mjs` 於解析前呼叫之,無效即同步拋 `Error(msg)`,不再回傳 `id` 為 `'Invalid Date'`、錯誤時間或缺站之物件.固定表頭 `全國>> 震度顯示>>` 不當縣市行,沒有縣市行者 `county` 為 `''`、`town` 只含站名;測站代碼與站名保留原字串,只有數值欄位轉為數字(晚於 1.1.91).判準與訊息詞彙見規則帳本 R-CHECK、R-PARSE.
- **對應規則**:R-CHECK-01~05、R-PARSE-01~04.
- **測試**:`test/unit-checkData.test.mjs`(各判準軸逐項、全位置截斷掃描、判定一致、畸形長內容)、`test/unit-parseData.test.mjs`(殘缺內容拋錯、套件自帶真實夾具之截斷掃描);合成內容產生器 `test/lib/genEqContent.mjs`(各欄逐站相異).
- **已知缺口(設計界線,不修)**:
  - 截於換行之後且已含至少 1 筆測站列之殘檔,內容層無法偵測,須下載層(w-ftp、w-dwdata-ftp,另案)以遠端檔案大小核對,或使用端以測站數等氣象署設定面知識判定.
  - 測站列之欄值只要求非空、不含逗號;欄值含 `=`(如 `Stalat==`)時 `checkData` 判有效,而 `parseData` 以 `=` 切割後取第 2 段(得空字串或截斷值).傳輸截斷不會產生此形;不收嚴之理由:無法對真實檔語料全量驗證不誤殺,誤拒完整檔之代價(該檔被略過)高於此形之風險.
- **依裁定維持**:`timeRec` 之格式字串 `'YYYY-MM-DD HH-mm:ss'`(時與分之間為連字號)與 `time` 不同寫法,係沿用既有輸出(帳本 R-PARSE-02);要標準格式者用 `time`.

## 觀測時間之轉換(2026-12-03;2026-12-04 改用 wsemi `timeTZ2offset`)

- **現況**:觀測時間(UTC+0)轉台灣時間(固定 UTC+8)由 `src/getTwTime.mjs` 單一實作(`checkData`、`parseData` 共用),不經主機時區:`time` 恆為 `…+08:00`,`id`、`timeTag`、`timeRec` 為台灣時間.格式限 `YYYY-MM-DD HH:mm:ss`,日期時間之存在性與位移換算交 wsemi `timeTZ2offset`(1.9.98);`src` 不直接 `import dayjs`,套件無自寫之時區或曆法運算.年份 0000~0099 之真實日期有效.行為改變(2026-12-03)載於 README〈Breaking changes〉;2026-12-04 之改寫不改公開行為.
- **對應規則**:R-TIME-01~02、R-CHECK-02、R-PARSE-02.
- **測試**:`test/unit-timeZone.test.mjs`(子行程執行器 `test/lib/runInTz.mjs`;含接線守門案)、`test/unit-parseData.test.mjs`、`test/unit-checkData.test.mjs`.
- **本套件無 e2e 測試**;改動範圍之測試選取即上列單元測試加全套(約 15 秒).
- **已知缺口(未修,改前即同)**:觀測時間行以「該行含 `觀測時間：`」辨識、移除第 1 個標籤後取值,故標籤出現在值之中間或尾端時仍判有效;測站列欄值內含同一字樣時該列被計為觀測時間行(判「須恰有 1 行」而拒絕).收嚴須先以真實檔語料核對.

## 預設 funAdd／funModify 之殘缺檔處理(`WDwdataTweqmp`)

- **現況**:下載檔內容殘缺時 `parseData` 拋出 `checkData` 之固定詞彙訊息,該項列 `failed`(不寫出、不動既有結果、不進 `fdDwCurrent`、不搬入儲存區),下輪重試;遠端檔長期殘缺者每輪回報失敗.
- **對應規則**:R-DEF-01、02、04(R-DEF-03 廢止).
- **自給 `funDownload` 者**:下載檔不搬入 `fdDwStorage`、`fdDwStorageTemp` 不清空(維持),比對基準須由自給之 `funGetCurrent` 提供;JSDoc 與 README 已載明,README〈用法〉之範例可連跑兩輪且第二輪為 `no difference`(R-DEF-05).由依賴提供之行為(thenable 會等待、`st` 先檢測、同一暫存夾同時使用者後到之輪取消、結果含 `compare`、`srLog` 只讀一次)見 R-DEF-06;測試 `test/unit-rounds.test.mjs`.
- **測試**:`test/unit-badFile.test.mjs`(經本機假 FTP 伺服器 `test/lib/fakeFtpServer.mjs`,port 給 0,不連外部服務).

## 預設處理函數之檔案操作與主鍵值(`WDwdataTweqmp`,2026-11-29;取狀態判定 2026-12-07)

- **現況**:預設 `funRemove`、`funAdd`、`funModify` 檢查檔案操作之錯誤,失敗拋固定詞彙(帶系統錯誤碼);失敗項列 `failed`、下輪重試.預設 `funAdd`、`funModify` 原子寫入新結果、成功後才移除舊項目,不另存副本;預設 `funRemove` 不跟隨連結,非實體資料夾(含 Windows 掛載點型目錄連結)列 `failed`;主鍵值須為可作 Windows 檔名之單一名稱(各平台同一規則,含尾端點或空白與保留裝置名;晚於 1.1.91)且結果路徑位於 `fdResult` 內,不符者該項列 `failed`;新增與變更項由 w-dwdata-builder(1.1.79 起)先行判定(另限 `<id>.json` 不逾 255 字元、不與清單較前之項僅大小寫不同),不符者自給之 `funAdd`、`funModify` 亦不呼叫;例外:主鍵值不是非空字串或有限數字(如 `''`、`null`、`undefined`、`NaN`)者,於比對階段取消該輪,不列入 `failed`(w-data-scheduler 之行為).無法判定路徑之種類時(取狀態、取實際位置、列舉上層任一遭拒)一律列 `failed`(帶該次錯誤碼),不當成不存在或非資料夾、不據以刪寫;刪資料夾後確認已無項目.使用預設 `funDownload` 時,數據檔仍在 `fdDwStorage` 之項不呼叫任何 `funRemove`、列 `failed`.判定用 wsemi 之 `isFileName`(固定 Windows 規則、嚴格)、`isPathInside`、`chkFsResult`、`fsGetEntryKind`.選項 `fdResultTemp` 已移除(傳入時忽略),本套件不提供 `funAfterStart`、`funBeforeEnd`.任務紀錄資料夾無法建立或使用時建構即 reject 固定訊息(依賴 w-data-scheduler 1.0.80).行為改變載於 README〈Breaking changes〉.
- **對應規則**:R-FSE-01~08、R-ID-01.
- **測試**:`test/unit-fsError.test.mjs`(本機假 FTP 伺服器;真實檔案系統狀況與 `fs` 替身製造失敗;掛載點型目錄連結案僅 Windows,建立方法 `test/lib/mountLink.mjs`)、`test/unit-itemId.test.mjs`(經整輪流程)、`test/unit-passThrough.test.mjs`(直接呼叫預設之三個函數).Windows 無建立符號連結權限時,檔案符號連結之 1 案略過(目錄連結與懸空連結案以 junction 涵蓋).測試期望已隨 w-data-scheduler 新版更新:晚於 1.0.104 之版本其 `error` 事件帶原錯誤之 `code`,期望值依造成該失敗之系統錯誤碼寫明(無代碼者不得有此欄);以 1.0.104 執行時 `unit-fsError` 16 案為紅.
- **已知缺口(未修)**:
  - 建構期之 7 處 `fsCreateFolder` 不看回傳(2026-12-02 起由 w-dwdata-ftp 執行,本套件原有之同形建立已移除,見 R-WT-04).各資料夾位置被檔案占用時:`fdDwStorageTemp`、`fdDwStorage` 於下載階段取消本輪;`fdResult` 逐項列 `failed`;`fdTagRemove` 僅刪除防抖啟用時使用(未啟用者無作用);`fdDwAttime`、`fdDwCurrent`、`fdTaskCpActualSrc`、`fdTaskCpSrc` 於建構時 reject `invalid <鍵名>: can not be created or used as a folder`(R-FSE-06;依賴 w-dwdata-builder 1.1.80 實測).
  - wsemi 1.9.106 之 `fsTreeFolder` 於列舉中途取不到資料夾狀態時回空清單而不拋錯(現行依賴版已改為拋錯,1.9.128 起帶系統錯誤碼;R-FSE-08 留作防護),w-dwdata-ftp 之預設下載與取現況皆用之:列舉 `fdDwStorage` 時之一次性失敗,於刪除端由 R-FSE-08 擋下(該項列 `failed`);取現況端讀成空時,未下載到之舊項被視為新增而因下載暫存區無檔列 `failed`(下輪起因「無差異」不再處理,舊結果不受影響).根治須改上游.
  - 預設 `funDownload`(w-dwdata-ftp 1.1.55):遠端檔名不合名稱檢查者(含 Windows 建不出之字元)不下載,只記 `srLog.error`;有其他檔成功時該類檔不列入本輪結果之 `failed`,全部被拒時本輪取消(屬 w-dwdata-ftp 之設計).

## 寫入目標之路徑、刪除任務之防抖時長與 opt 讀取(`WDwdataTweqmp`)

- **現況**:8 個資料夾鍵(皆為寫入、清空或刪除目標;本套件無只供讀取之本機路徑 opt)與 `timeToleranceRemove`(影響刪除任務,K3 例外;只延後移除觸發任務紀錄,不延後 `funRemove`)給了而無效即 reject 固定訊息(`invalid opt.<key>: must be a non-empty string`、`… must be a non-blank string`〔純空白;晚於 1.1.86〕、`… must not contain a blank path segment`〔路徑中有一段為純空白〕、`… must not contain a NUL character`、Windows 之不能建立之名稱〔晚於 1.1.92〕、`invalid opt.timeToleranceRemove: must be a non-negative safe integer`,不回顯值),先於任何建夾、清空、下載與寫檔;`undefined`、`null` 為未給(用預設,`timeToleranceRemove` 為 0).8 個資料夾鍵(含預設)於呼叫當下轉為絕對路徑(wsemi `fsGetAbsPath`;晚於 1.1.92),其後改變工作目錄時,下載、比對、寫出與刪除仍在原處.`opt` 一律經 wsemi `getOptReader` 讀(只讀一般物件之自有屬性、每鍵一次),`opt` 給了而非一般物件即 reject `invalid opt: must be a readable object`;`srLog`、`useShowLog`、`funDownload`、`funGetCurrent`、`funAdd`、`funModify`、`funRemove` 之處置不變(非預期之輸入視為未給).本套件不自行建立資料夾(由 w-dwdata-ftp 1.1.63 於其全部檢測通過後建立),故使用預設下載函數而 `st.fdDownloadTemp` 無效時亦無任何建夾.判定用 wsemi 之 `getOptReader`(資料夾鍵經 `rd.strictPath`,`timeToleranceRemove` 經 `rd.strictInt`);行為改變載於 README〈Breaking changes〉.
- **對應規則**:R-WT-01~06(含路徑類 opt 分類表).
- **測試**:`test/unit-cwd.test.mjs`(呼叫後改變工作目錄;子行程 `test/lib/cwdChild.mjs`)、`test/unit-writeTarget.test.mjs`(行為:各鍵無效值、存取器、未給、非一般物件之 opt、`st.fdDownloadTemp`、有效與未給之 `timeToleranceRemove`、未列鍵之處置不變)、`test/unit-optReader.test.mjs`(接線)、`test/unit-passThrough.test.mjs`(與 w-dwdata-ftp 之接縫:以模組解析掛鉤〔`module.registerHooks`,只作用於以查詢字串區別之獨立模組實例〕換成記錄用替身 `test/lib/stubWDwdataFtp.mjs`,比對轉傳之 `(st, opt)`、拒絕時不呼叫、每鍵只讀一次).
- **依賴之版本關係**:`st`(含 `st.fdDownloadTemp`)之檢測在 w-dwdata-ftp(1.1.94 起於建立任何資料夾前拒絕),本套件不檢測 `st`.
- **已知缺口(未修)**:Windows 以外,下載檔讀取失敗時之 Node 原生錯誤訊息所含路徑,由使用端所給之相對路徑變為絕對路徑(Windows 之訊息原即為絕對路徑,不變;非 Windows 未實測).`opt.debug` 不被本套件文件化,未列鍵(`srLog` 等)非預期之輸入不輸出警告(沿用既有處置,以 `rd.read` 取值).

## 最近一次驗證

- pm2096 2027-01-01(資料夾鍵於呼叫當下定案,Windows 不能建立之名稱即拒):晚於 1.1.92;依賴 wsemi 1.9.137、w-dwdata-ftp 1.1.97、w-dwdata-builder 1.1.80、w-data-scheduler 1.0.110、w-ftp 1.0.125;Node 26、Windows.以獨立腳本驗證:呼叫後切換工作目錄之 6 種情形(相對、預設、絕對 × 自給、預設下載),改前 4 種動到切換後之資料夾、改後 6 種皆不動且結果正確;主鍵值、資料夾名稱、連結、占用等其餘輸入改前改後逐列相同(只有 `fdResult` 為 `C:` 者依 R-WT-06 改變).依賴升版使 `unit-itemId` 之新增、變更案與 `unit-fsError` 之 `fdDwAttime` 掛載點案之期望過時,已改.`npm test` 全套(2027-01-02;路徑之轉換改用 wsemi `fsGetAbsPath` 之後):232 passing、1 pending、0 failing;改動行之機械變異 20 項全殺;非 Windows 實機未跑.
- 2026-12-30(tm1797,外審發現之修正):晚於 1.1.91;依賴 wsemi 1.9.132、w-dwdata-ftp 1.1.94、w-dwdata-builder 1.1.78、w-data-scheduler 1.0.108、w-ftp 1.0.123;Windows;全套 216 通過、1 略過(檔案符號連結案)、0 失敗;改動行機械變異 86 項:81 項被殺(其中 5 項以較短之單案時限重跑),4 項為等價(到不了之預設值);改前改後對拍 1193 組(含兩個真實檔、README 與示範之寫法),除刻意修正者外 0 處不同;非 Windows 實機未跑.
- 2026-12-26(配合 wsemi 1.9.128 之錯誤代碼):晚於 1.1.89;`src` 只改註解與 JSDoc;任務紀錄資料夾 4 案之期望加 `code`(`ENOTDIR`、`EISDIR`),新增保留裝置名與尾端點／空白主鍵 1 案(僅 Windows);wsemi 1.9.128 之下全套 192 案:191 通過、1 略過(檔案符號連結案)、0 失敗;較舊之 wsemi 下此 5 案為紅;非 Windows 實機未跑.
- 2026-12-24(純空白之資料夾路徑即拒;主鍵值例外與防抖之文件更正):基準版本 1.1.86;依賴 wsemi 1.9.125、w-dwdata-ftp 1.1.87、w-dwdata-builder 1.1.73、w-data-scheduler 1.0.104;Windows;只跑受影響之測試檔(未跑全套):`unit-writeTarget` 24、`unit-optReader` 8、`unit-passThrough` 14、`unit-itemId` 17,皆 0 失敗;四檔對改前之 `src` 為 44 通過、19 失敗(純空白 18 案、接線 1 案);單點改回:修剪資料夾路徑,`unit-passThrough`「有效輸入之轉傳值」轉紅;非 Windows 實機未跑.
- 2026-12-07(取狀態失敗之判定,配合 wsemi 1.9.105 起 `fsIsFolder` 不再拋錯):基準版本 1.1.69(`package.json` 未改);依賴 wsemi 1.9.106、w-dwdata-ftp 1.1.70、w-dwdata-builder 1.1.60、w-data-scheduler 1.0.91;Node 24、Windows;全套 186 案:185 通過、1 略過(檔案符號連結案)、0 失敗(連跑 3 次與另一工作目錄之複本 1 次皆同;改前 171 案:168／1／2;新增 15 案,其中 9 案改前紅、6 案為行為保持案);單點變異 103 項:殺 102(其中 1 項於補案後)、1 項行為等價(取狀態包裝不重拋時 wsemi 之判定同樣回 false);非 Windows 實機未跑;詳見該輪修正報告.
- 2026-12-04(時區換算改用 `timeTZ2offset`):基準版本 1.1.64(`package.json` 僅 wsemi 升版);依賴 wsemi 1.9.98、w-dwdata-ftp 1.1.66;Node 24、Windows;全套 171 案:170 通過、1 略過(檔案符號連結案)、0 失敗(改前 169 案:168／1／0;新增接線案 2);舊版(wsemi 1.9.97+改前 `src`)對新版於 5 個主機時區,轉換 614921 筆輸入與 24007 份完整內容之 `checkData`／`parseData` 輸出 0 處不同;單點變異 18 項全殺(其中 5 項只有接線案能抓);發布包(另於副本建 dist)裝於乾淨資料夾,4 個主機時區匯出與全流程通過;非 Windows 實機與瀏覽器未跑(本套件為 Node 端下載工具);詳見該輪修正報告.
- 2026-12-03(日期處理改用 wsemi):基準版本 1.1.63(`package.json` 僅 wsemi 升版);依賴 wsemi 1.9.97、w-dwdata-ftp 1.1.66;Node 24、Windows;全套 169 案:168 通過、1 略過(檔案符號連結案)、0 失敗(改前 154 案:153／1／0;新增 15 案;全套連跑 5 次全同,受影響三檔連跑 20 次皆 59／0;另一工作目錄之複本同為 168／1／0);單點變異 17 項全殺;舊版(`Asia/Taipei`)對新版(5 個主機時區)72608 筆完整輸出 0 處不同、30000 筆判定 0 處不同(年份 0100~9999);非 Windows 實機未跑;詳見該輪修正報告.
- 2026-12-02(寫入目標之路徑、刪除時機與 opt 讀取):基準版本 1.1.59(`package.json` 未改);依賴 w-dwdata-ftp 1.1.63、w-dwdata-builder 1.1.55、w-data-scheduler 1.0.86、w-ftp 1.0.92、wsemi 1.9.93;Node 24、Windows;全套 154 案:153 通過、1 略過(檔案符號連結案)、0 失敗(新增 44 案;連跑 5 次全同,新增三檔連跑 20 次皆 44／0);另於另一工作目錄之複本跑全套同為 153／1／0;單點變異 35 項:34 殺、1 項行為等價(`cint` 已將 `-0` 轉為 `0`,本套件之 `+ 0` 為冗餘保險);非 Windows 實機未跑(本輪無平台分支之改動);詳見該輪修正報告.
- 2026-11-29(配合排程器建構期拋錯):基準版本 1.1.51(`package.json` 僅依賴升版);依賴 w-dwdata-ftp 1.1.55、w-dwdata-builder 1.1.49、w-data-scheduler 1.0.80、w-ftp 1.0.85、wsemi 1.9.86;Node 24、Windows;全套 110 案:109 通過、1 略過(檔案符號連結案)、0 失敗;非 Windows 實機未跑;詳見該輪修正報告.
- 2026-11-29(判定改用 wsemi):基準版本 1.1.51(`package.json` 僅 wsemi 升版);依賴 wsemi 1.9.86、w-dwdata-ftp 1.1.54、w-data-scheduler 1.0.79、w-dwdata-builder 1.1.48、w-ftp 1.0.84;Node 24、Windows;全套 107 案:106 通過、1 略過(檔案符號連結案)、0 失敗;非 Windows 實機未跑(平台以參數與改寫 `process.platform` 注入);詳見該輪修正報告.
- 2026-11-29:基準版本 1.1.49(`package.json` 未改);依賴 w-dwdata-ftp 1.1.51、w-data-scheduler 1.0.78、wsemi 1.9.84;Node 24、Windows;全套 94 案:93 通過、1 略過(檔案符號連結案)、0 失敗;非 Windows 實機未跑(冒號於非 Windows 之判定以參數注入測);詳見該日各輪修正報告.
- 2026-11-26:基準版本 1.1.39;依賴 w-dwdata-ftp 1.1.40、wsemi 1.9.78;全套 61 案通過(既有 21、新增 40);詳見該輪修正報告.
