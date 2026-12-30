# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由 agent 自行編列、擴充與維護.過長時抽出舊者為 `experience_<年月日>.md`,並於本檔註明何時抽出至哪檔.

## 解析與檢測(2026-11-26,Gitea #213)

- `parseData` 之 `ot(t, 'YYYY-MM-DD HH:mm:ss')` 因專案未載入 dayjs 之 `customParseFormat` 外掛,格式字串實際被忽略,以預設之寬鬆解析,殘缺字串會被補成錯誤之有效時間(如 `2021-12-3` 被補成 2021-12-03);故觀測時間須自行以正規式與日曆往返先檢,不可信任 dayjs 之成敗.
- 氣象署數據檔以 `utf8` 讀取殘檔時,截於多位元組字元中間會產生 U+FFFD;NUL 填充與 0 位元組亦為傳輸中斷之徵象.檢測以「須以換行結束」擋下絕大多數隨機位置截斷,剩下之約 0.63% 為截於換行處者,內容層無法分辨,不要以放寬或加碼判準(如寫死 356 站)硬補,應由下載層核對檔案大小.
- 判準只取真實檔語料之共同結構:測站列之值形式有數值與無數據占位字樣(如 `震度-級,PGA(V)=---.---`)兩大類,故各欄「值非空」即可,不限數值格式;測站列有 8 欄(無 PGV)與 11 欄兩種,皆須有效;行尾有 LF 與 CRLF.
- `parseData` 將 UTC+0 之觀測時間加 8 小時後,以 dayjs 重新解析並格式化為 id;`9999-12-31 16:00:00` 起加後年份為 5 位數,dayjs 回 `'Invalid Date'`,故 `checkData` 之日期檢測須含「加 8 小時後年份仍為 4 位數」(年份 0100~0999 之 id 仍為 14 位數字,不必拒絕).
- `checkData` 與 `parseData` 對各行之分類須同序(觀測時間行、觀測長度行、縣市行〔結尾 `>>`〕、測站列),否則兩者對同一行之認定分歧,「判定一致」之保證即失效.

## 預設流程(2026-11-26,Gitea #213)

- (當時之依賴行為,2026-11-29 起不再適用)預設 funAdd 若對殘檔拋錯,w-data-scheduler 設 `msgExit` 並取消其後之項目,而 w-dwdata-ftp 於結束前仍把本輪全部新下載檔移入儲存區;當時故以略過處理.現行依賴之逐項失敗不中止本輪、失敗項不搬入儲存區,已改為拋錯列 `failed`(R-DEF-02).依賴行為改變後,依其理由訂立之規則要重新檢視.
- 改走排程器之逐項失敗通道後,通道隔離由排程器負責:`srLog.error` 同步拋錯與監聽函數拋錯不影響其餘項;回傳被 reject 之 Promise 則成為未處理之 reject(本機假 FTP 探測).

## 檔案操作之錯誤與連結(2026-11-29)

- wsemi 之 `fsDeleteFolder`、`fsExists` 系以 `statSync`(跟隨連結)判定存在:對目標不存在之目錄連結、指向檔案之目錄連結,`fsDeleteFolder` 回傳成功而連結仍在;須分辨「不存在」與「是連結」時,以 `fs.lstatSync` 判定.`fsIsFolder` 對連結回 false,故預設 funAdd／funModify 遇連結於 `fsCreateFolder` 即回 error,不寫入連結目標.
- `fsCopyFolder` 之目的位置為目錄連結時會經連結寫入(本套件現已不使用該函數).
- `fsWriteTextAtomic`(暫存檔再改名):目的為僅大小寫不同之舊檔時以新名取代;目的為資料夾、目錄連結或唯讀檔時回 `EPERM`(重試後)而原物不動,失敗時自行移除暫存檔;上層資料夾不存在時自動建立(含經由連結),故結果資料夾仍須先以 `fsIsFolder`／`fsCreateFolder` 判定.
- 「先清空再寫入」會在寫入失敗時遺失舊內容;原子寫入後才移除其他項目,寫入失敗之情形不需備份.
- Windows 上 `lstat` 父層為檔案之路徑回 `ENOENT`,他平台回 `ENOTDIR`,兩者皆為「不存在」.
- Windows(NTFS)上含冒號之名稱未必是同名之新項目(磁碟代號、資料流寫法),只擋分隔字元與 `..` 之名稱檢查不足,以名稱組本機路徑前須另拒冒號;非 Windows 之冒號為一般字元,判定以平台參數注入即可在單一平台測兩種行為.Node 24 之 `fs` 對尾端之點或空白與保留裝置名照原名處理.
- 增量模式(`useExpandOnOldFiles`)下,預設 `funGetCurrent` 讀 `fdDwStorage`,新清單含儲存區既有檔,故預設流程不會觸發 `funRemove`;測 `funRemove` 須自訂 `funGetCurrent`(例如讀 `fdDwCurrent`)使目標僅存於既有清單.排程器於新清單為空時直接取消(`no data`),自訂 `funDownload` 回空陣列無法測刪除.

## 判定改用 wsemi(2026-11-29,wsemi 1.9.86)

- `isFileName`(預設平台)比舊本地判定多拒 Windows 之 `<` `>` `"` `|` `?` `*` 與控制字元;舊版之預設 `funRemove` 對這類主鍵值因 `lstat` 回不存在而記為已刪除.主鍵值先 `String` 轉字串再傳入(`isFileName` 對非字串、非有限數字回 false,不轉字串會改變行為).
- Windows 掛載點型目錄連結(junction 指向磁碟區 GUID 路徑):`lstat` 回報為資料夾,`fsIsFolder` 回 false,`fsDeleteFolder` 拒絕,`unlinkSync` 回 `EPERM`,不遞迴之 `rmdirSync` 只移除連結本身.改以 `fsIsFolder` 判定後,「非資料夾即 `unlinkSync`」之分支要另處理此型,否則該項每輪失敗.
- `fsDeleteFolder` 本身已拒非實體資料夾,`funRemove` 之前置判定與之互為備援:改回舊判定之變異在行為上等價,只能以「只把 `fsDeleteFolder` 導向舊版」之組合證明前置判定獨立有效.
- 升級共用之 wsemi 會改到依賴套件之行為(任務狀態紀錄改為失敗即拋,排程器因而取消整輪或列逐項失敗);只比對本套件改動看不到,須以舊版依賴跑同一組情境對照:`module.registerHooks` 把 `wsemi/src/` 之匯入導向 `npm pack` 解開之舊版,不必複製 `node_modules`.
- 建立掛載點型目錄連結之測試方法見 `test/lib/mountLink.mjs`;清除資料夾前以不遞迴之 `rmdirSync` 逐一拆除.
- 以改寫 `process.platform`(`Object.defineProperty`,`finally` 還原)可在單一平台驗兩種主鍵值行為;只驗到判定層,真實檔案系統仍是執行平台者,故該案只用預設 `funRemove` 之不存在項.

## 依賴建構期拋錯(2026-11-29,w-data-scheduler 1.0.80)

- 任務紀錄資料夾不可用時,拋錯由排程器建構期經 w-dwdata-builder、w-dwdata-ftp 原樣傳到本套件工廠函數(async),對外為 reject 之 Promise;本套件不包裝.測此形:先斷言呼叫不同步拋錯且回傳 Promise,再比對錯誤之訊息、`code`、`cause` 與自有鍵;「未建立事件流程」以 `funDownload`、`srLog` 之呼叫數於短觀察窗後為 0 判定.
- 依賴改版使舊契約之案必紅時,以 `module.registerHooks` 把該依賴之匯入導向 `npm pack` 解開之舊版,即可驗改寫後之案對舊依賴為紅.
- `srLog` 回傳被 reject 之 Promise 於 w-data-scheduler 1.0.79 起已接住(本機實測無未處理之 reject),先前所記之缺口已不適用.

## 寫入目標之路徑與 opt 讀取(2026-12-02,w-dwdata-ftp 1.1.63、wsemi 1.9.93)

- w-dwdata-ftp 1.1.63 對 8 個資料夾鍵與 `timeToleranceRemove` 自己再檢測一次(同判準同訊息),故本套件之檢測移除或放寬時,只看最終結果之行為測試仍全綠(本輪實測單點變異中,拿掉 `chkPath`、拿掉 `min: 0`、不轉值各被行為測試放過,只被接線測試攔下).要驗「本套件自己先拒」「轉傳值為數值」「檢查之值即使用之值」,須在與 w-dwdata-ftp 之接縫比對:`test/unit-passThrough.test.mjs` 以 `module.registerHooks` 之 `resolve` 掛鉤,對以查詢字串區別之獨立模組實例(動態匯入 `../src/WDwdataTweqmp.mjs?stubFtp=…`,掛鉤只在 `context.parentURL` 含該查詢字串時換)把 `w-dwdata-ftp/src/WDwdataFtp.mjs` 換成記錄用替身(`test/lib/stubWDwdataFtp.mjs`,記錄存於 `globalThis`),不影響同行程中其他測試檔載入之真實模組;`after` 須 `deregister`.
- 修前版對「有效輸入」之轉傳值可直接以同一測試檔對修前 `src` 之鏡像根比對(鏡像根置於本套件 `tmp/` 之下可向上解析本套件之 `node_modules`,不複製、不建連結),作有效輸入行為不變之接縫對拍.
- `rd.strict` 遇非一般物件之 `opt` 一律拋,故只要有一個嚴格鍵,`opt` 非一般物件即被拒;驗此行為之案須讓全部嚴格讀取(8 鍵與 `timeToleranceRemove`)改寬鬆之變異才轉紅,單一鍵之變異殺不到它.
- 純空白之路徑不等於空字串:Node 於 Windows 能真的建出名稱為空白之資料夾(實跑),只測空字串看不出;以沙盒工作目錄預置同名空白夾與哨兵檔,才驗得到「沒有清空」.`st.fdDownloadTemp` 之純空白由 w-dwdata-ftp 判定,故本套件之案不含此值,免得案之紅綠取決於所裝之依賴版本.
- 本套件原於建構期自建與 w-dwdata-ftp 同一組之 7 個資料夾(逐鍵讀取後即建),於是 `st.fdDownloadTemp` 無效而由 w-dwdata-ftp 拒絕時,本套件已先建夾;建立交由 w-dwdata-ftp(其全部檢測通過後才建)後,「拒絕先於任何建夾」才對全部輸入成立.
- 增量模式下自給 `funDownload` 時,w-dwdata-ftp 不把下載檔搬入 `fdDwStorage`(其 README 同語),測試不以 `fdDwStorage` 之內容判定自給下載之結果.
- 以預設下載函數而 `st` 指向關閉之埠(如 `127.0.0.1:1`)可在數十毫秒內得到連線被拒之本輪取消(`msgCancel` 為 `error at proc-callfun-download`),供「不自給 `funDownload`」之案快速結束,不需起假伺服器.

## 觀測時間之時區(2026-12-03,wsemi 1.9.97)

- 舊寫法 `ot(t).add(8, 'hour').format(…Z)` 把 UTC+0 之值當主機本機時間解析,只在 UTC+8 主機正確:他時區之位移錯(時刻差數小時),夏令時間邊界與整日跳過之時區連 `id` 都錯 1 小時或 1 天.只在台北時區之開發機跑測試看不出來;原測試以「去掉位移再比對」放過了位移.時間輸出之斷言須逐字含位移,並以子行程設環境變數 `TZ` 跑多個主機時區(Windows 上 Git Bash 之 `TZ=… node` 前綴不可靠,須由 node 以 `env.TZ` 起子行程並印出 `getTimezoneOffset` 核對).
- wsemi 之 `timeTZ2day` 等只取字串內之欄位,不做時區換算;固定位移之換算用 `istime` 判真偽、`addDay` 進位即可,年份 0000~9999 皆正確,dayjs 之 `utc` 模式對年份 0000~0099 不正確.
- 守門測試(R-WT-05,`test/unit-optReader.test.mjs`)禁止 `src` 匯入以 `_` 起首之模組,本套件之新內部模組不以 `_` 命名.
- 「改回以主機本機日曆求次日」之變異曾轉紅而被記為殺死,實際轉紅者全是超出 9999 年之案(該寫法順帶失去超界回空),當時薩摩亞之案例沒有一個走到跨日分支,保留超界行為之同一寫法可通過全部測試(外審指出).測主機時區無關,案例須在該時區之特殊日上走到被測分支;變異應只改要驗的那一個性質,並看紅的是哪些案.

## 時區換算改用 wsemi(2026-12-04,wsemi 1.9.98)

- wsemi `timeTZ2offset(t, offset)` 收秒時間與毫秒時間、以 `T` 分隔,回傳帶所給偏移之字串(無效或超出 9999 年回 `''`),不需 `istime`、`addDay` 另做;但本套件之觀測時間格式較嚴(空白分隔、無毫秒),換算前之格式檢查不可省,測試須含毫秒、`Z`、`+08:00` 尾綴之拒收案.
- 掃描 CRLF 原始碼以去除行尾註解者,須以 `/\r?\n/` 切行:以 `\n` 切行後各行尾留 `\r`,`/\/\/.*$/` 配不到(`.` 不含 `\r`、`$` 無 m 旗標只在字串尾),註解未被去除;自測案只用 LF 字串時看不出來.
- 接線守門案只數「呼叫字樣」不足:檔內自寫同名函數仍通過,須一併斷言匯入來源;整行以 `/*` 起首即濾除者,會漏掉 `/* 註 */` 之後之程式碼,應先去除同行區塊註解再濾整行(外審指出).
- 新舊對拍之舊側以 `npm pack wsemi@<舊版>` 解到 `tmp/<案>/old/node_modules/wsemi`、改前 `src` 放同一夾之下,即由模組解析取得舊依賴,不需掛鉤或連結.

## 取狀態失敗之判定(2026-12-07,wsemi 1.9.106)

- wsemi 1.9.105 起 `fsIsFile`、`fsIsFolder` 於 `lstat` 遭拒時回 false 而不拋錯;以其拋錯代表「無法判定」之站點與測試會同時失效.要保留四態(不存在／是／否／無法判定)又不自寫連結判定:以 `wsemi/src/fsIsFolderCore.mjs` 之 `opt.fs` 注入記錄 `lstat` 錯誤之函數.注入物件須含 `statSync`、`lstatSync`、`realpathSync`、`readdirSync` 四者,缺 `realpathSync`、`readdirSync` 時掛載點型目錄連結之判定失效.
- 只換掉第一個判定不夠:其後之 wsemi 寫刪函數各自再取一次狀態,雙拒(`lstat`＋`stat`)時 `fsDeleteFolder` 回假成功、`fsCreateFolder` 走 `mkdir` 而經連結寫入.故刪後以 `lstat` 確認、建夾前先確認沒有項目.遭拒案須分「第 1、2、3 次取狀態」與「只拒 `lstat`／兩者皆拒」各測,只測第一次會漏.
- 盤點不能只看本套件呼叫之函數名:依賴之列舉函數於讀取失敗時可能回空清單而不拋錯,「讀不到」即被當成「沒有」而據以刪除,且回報成功.找法:對依賴會讀之工作資料夾逐次注入取狀態失敗而掃過全部時點,看最終結果與下一輪,不猜哪一次要緊(`test/unit-fsError.test.mjs` 之掃描案).
- 依賴之清單可能不完整時,刪除端用該清單之不變式自我核對(增量模式:清單含儲存區全部檔 ⇒ 數據檔仍在者不得刪),不必改依賴.
- 掛載點型目錄連結指向同一上層內他項者,wsemi 1.9.106 已能判出(先前所記之缺口不適用);測試之 `isMountLink` 須同時比對末段名稱,只比上層資料夾會判不出此型.

## 測試

- 讓全部項目失敗之變異(如判定引數對調)會使各案等到逾時;變異批次須給短的單案逾時與行程逾時,否則記為未判定.
- 以 `node:test` 之 `mock.method(fs, ...)` 對指定路徑製造系統錯誤時,測試自身之讀取(走訪資料夾之 `lstatSync` 等)也會命中替身;對讀取類函數以呼叫次數上限(只擋第 1 次)限定.
- 建立目錄連結之測試用 `fs.symlinkSync(target, path, 'junction')`(Windows 免權限);清除資料夾前先逐一 `unlinkSync` 其下之連結,不遞迴穿過.
- 測試之臨時資料夾放 `test/_tmp/<案名>/`(已 gitignore),測完由測試自己刪除;假 FTP 伺服器 port 給 0.
- 驗證「未處理之 Promise reject」以在測試內暫掛 `process.on('unhandledRejection')` 計數,讓出一次 `setImmediate` 後再移除,不依賴固定延時.
- 各 `src/` 檔依 `.editorconfig` 為 CRLF;以編輯工具改檔後須以 `file` 與 `git diff --stat` 確認行尾未被改變.

## 路徑種類、主鍵值與依賴升版(2026-12-30)

- 只記下 `lstat` 之錯誤不足以分辨「無法判定」:wsemi 之資料夾判定於 `lstat` 之後另取實際位置、必要時列舉上層,這兩步遭拒時同樣回 false.改用 `fsGetEntryKind`(讀不到一律為 `{ error }`)後不必再注入 `fs`.測試以替身製造實際位置遭拒時,須替換 `fs.realpathSync.native`,替換 `fs.realpathSync` 無效.
- 改嚴名稱檢查時,逐一看該判定用在何處:`chkNotStored` 原以「不是單一名稱者不會在儲存區」為由放行,名稱規則收嚴後,原本擋得下之名稱(以點或空白結尾、保留裝置名)反而被放行而呼叫 `funRemove`.故不通過者改以列舉之名稱比對,不組路徑.
- 任務書或上游所述「Windows 上之結果不變」須實測:底層於 Windows 已拒之名稱與本套件原本之處置並不一致(`nul.txt` 類原可處理,預設 `funRemove` 原可刪除舊夾),故列為破壞性變更.
- 依賴之結果物件多一個欄位(`compare`)即使 53 案轉紅:期望值依各案情境補實際數值,不改成只比部分欄位;實際數值亦能抓出比對階段之改變.
- 自給 `funDownload` 之範例只跑一輪時看不出缺少比對基準;文件範例以測試直接抽出執行並比對輸出註解,範例與程式不符即轉紅.
