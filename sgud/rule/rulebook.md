# w-dwdata-tweqmp 規則帳本(藍圖)

本檔為套件之規則帳本,記程式碼須長成什麼樣、盤點指令與對應測試;現況與已知缺口見 `sgud/state/state.md`.規則列為「未做/部分」者是預期功能,不是死碼.

套件定位:基於檔案下載台灣氣象署 FTP 地震 PGA 數據(`*-townshipInt-All.txt`)並解析為 JSON 之任務建構器(`WDwdataTweqmp`),及其解析函數 `parseData` 與內容檢測函數 `checkData`.

## R-CHECK 內容檢測(`src/checkData.mjs`)

| 規則 | 內容 | 狀態 | 測試 |
|---|---|---|---|
| R-CHECK-01 | `checkData(c)` 不拋錯,回傳 `{ ok, msg }`;有效時 `msg` 為 `''`,無效時為固定詞彙(V19 格式 `invalid <名稱>: must …`,英文小寫,V20 不回顯內容,只帶位置如 `c.line[n]`) | 已做 | `test/unit-checkData.test.mjs` |
| R-CHECK-02 | 有效內容須同時符合:①為字串且不含 NUL 與 U+FFFD;②恰 1 行「觀測時間：」,其值嚴格為 `YYYY-MM-DD HH:mm:ss`(以空白分隔)且為真實存在之日期時間(年份 0000~9999,格里曆;依 R-TIME-02 判定),加 8 小時後須仍為 4 位數年份,使 id 為 14 位數字;③每一以 `Staname=` 起始之測站列(逐行 trim 後,依 `parseData` 同序分類:觀測時間行、觀測長度行、以 `>>` 結尾之行〔固定表頭與縣市行,皆非測站列,R-PARSE-03〕、測站列)須為 8 欄(Staname、Stacode、Stalon、Stalat、震度、PGA(V)、PGA(NS)、PGA(EW))或 11 欄(另加 PGV 三向),鍵名與順序固定,各欄值非空,不限數值格式;④至少 1 筆測站列;⑤內容去除尾端空格、tab、CR 後以換行結束 | 已做 | 同上 |
| R-CHECK-03 | 判準只取使用端提供之真實檔語料(3693 檔,Gitea #213)之共同結構;**不**檢查測站數、縣市、末站、表頭文字、觀測長度(氣象署設定面之值,日後變更會誤拒完整檔);**不**提供放寬或保留舊行為之 opt | 已做 | `test/unit-checkData.test.mjs`(各軸逐項) |
| R-CHECK-04 | 內容層之已知界線:截於換行之後且已含至少 1 筆測站列者與完整檔結構相同,無法偵測(約 0.63% 之隨機截斷位置),須於下載層以遠端檔案大小核對,或由使用端以氣象署設定面之知識判定;此界線以測試明載,不以放寬判準掩蓋 | 已做(界線明載) | `test/unit-checkData.test.mjs` 之全位置掃描、`test/unit-parseData.test.mjs` |
| R-CHECK-05 | 對長空白串、長逗號串、長無逗號串之畸形內容不得有二次方回溯(尾端換行以逐字元自尾端檢查,測站列正規式各欄以互斥字元類界定) | 已做 | `test/unit-checkData.test.mjs` 之超長內容案 |

盤點:`git grep -n "checkData" -- src test`.

## R-PARSE 解析(`src/parseData.mjs`)

| 規則 | 內容 | 狀態 | 測試 |
|---|---|---|---|
| R-PARSE-01 | `parseData(c)` 於解析前先 `checkData(c)`,無效即同步 `throw new Error(r.msg)`(先於任何解析),與 `checkData` 之判定與訊息一致;不回傳 `id` 為 `'Invalid Date'`、錯誤時間或缺站之物件 | 已做 | `test/unit-parseData.test.mjs`、`test/unit-checkData.test.mjs`(判定一致案) |
| R-PARSE-02 | 完整內容之輸出與舊版逐位相同(含 8 欄、CRLF、無數據占位字樣之內容;時間欄位另依 R-TIME-01——近代年份之觀測時間與舊版在 `Asia/Taipei` 主機之輸出相同);`timeRec` 之格式(`'YYYY-MM-DD HH-mm:ss'`,時與分之間為連字號)本規則範圍內**不改**.例外為 R-PARSE-03(沒有縣市行者)與 R-PARSE-04(代碼或站名像數字者) | 已做 | `test/unit-parseData.test.mjs` |
| R-PARSE-03 | **固定表頭不是縣市行**.真實檔以 `>>` 結尾之列只有兩種:第 1 行之固定表頭 `全國>> 震度顯示>>`(1 列),與各縣市行 `<縣市名> >>`(22 列).判準:去頭尾空白後與固定表頭**完全相同**者略過(不改變目前之縣市,不論出現在何處),其餘以 `>>` 結尾者照舊為縣市行(不以樣式或縣市名單判定:氣象署設定面之值,見 R-CHECK-03).測站之前沒有縣市行者 `county` 為 `''`、`town` 只含站名;有縣市行者結果不變 | 已做 | 同上〈固定表頭與保留原字串之欄位〉 |
| R-PARSE-04 | **測站代碼與站名一律為檔內原字串**(`getVal`;只去頭尾空白):轉為數字會使不同代碼(`007`、`7`)成為同一值.只有數值欄位(經緯度、PGA 三向;震度另行換算)經 `pv` 轉為數字 | 已做 | 同上 |

## R-TIME 觀測時間之轉換(`src/getTwTime.mjs`;使用者 2026-12-03 裁示:日期處理優先用 wsemi)

| 規則 | 內容 | 狀態 | 測試 |
|---|---|---|---|
| R-TIME-01 | 檔內觀測時間為 UTC+0;解析結果一律為台灣時間(固定 UTC+8,不採歷史夏令時間),不經執行主機之本機時間與時區:`id` 與 `timeTag` 為 `YYYYMMDDHHmmss`,`time` 為 `YYYY-MM-DDTHH:mm:ss+08:00`,`timeRec` 為 `YYYY-MM-DD HH-mm:ss`.轉換只實作於 `getTwTime`,`checkData` 與 `parseData` 共用(兩者判定一致) | 已做 | `test/unit-timeZone.test.mjs`(子行程以 `TZ` 指定 9 個主機時區:夏令時間空窗與重複時刻、整日跳過之日、歷史夏令時間、半小時時差、跨日跨月跨年、閏年、年份 0000 與 9999)、`test/unit-parseData.test.mjs` |
| R-TIME-02 | UTC+0 轉台灣時間交 wsemi `timeTZ2offset(t, '+08:00')`(1.9.98 起;`t` 為觀測時間之空白換為 `T` 後接 `Z`):日期時間是否真實存在(年份 0000~9999)、跨日進位與超出 9999 年回 `''` 皆由其處理,本套件不自寫時分進位或曆法運算.`timeTZ2offset` 另收毫秒與 `T` 分隔,故 `getTwTime` 先以格式檢查限定 `YYYY-MM-DD HH:mm:ss`.`getTwTime` 回傳 `YYYY-MM-DDTHH:mm:ss+08:00` 或 `''`,`parseData` 之 `time` 即其回傳值,`id`、`timeTag`、`timeRec` 自其切出;台灣位移字面值只出現於 `getTwTime`.`src` 不直接 `import dayjs`、`package.json` 不宣告 dayjs(dspec〈自有套件之共用依賴宣告〉二) | 已做 | 同上、`test/unit-checkData.test.mjs`(年份 0000~0099 案、加 8 小時後超出 4 位數年份案)、`test/unit-timeZone.test.mjs`〈時區換算之接線〉 |

盤點:`git grep -nE "dayjs|new Date|Date\.|getTimezoneOffset|getTwTime|timeTZ2offset" -- src`(只應有 `getTwTime` 之定義、其內之 `timeTZ2offset`,與 `checkData`、`parseData` 之呼叫).

## R-DEF 預設 funAdd／funModify(`src/WDwdataTweqmp.mjs`)

| 規則 | 內容 | 狀態 | 測試 |
|---|---|---|---|
| R-DEF-01 | 預設 funAdd／funModify 先檢查主鍵值(R-ID-01)、讀下載檔、`parseData`(內含 `checkData`)通過才動結果資料夾(檢測先於副作用,dspec〈輸入參數之檢測機制〉V17):不通過時不建立、不清空任何資料夾,不寫出任何檔 | 已做 | `test/unit-badFile.test.mjs` |
| R-DEF-02 | 內容殘缺時 `parseData` 拋出 `checkData` 之固定詞彙訊息(不含內容),**該項列 `failed`**:不寫出結果、不動既有結果、不進 `fdDwCurrent`、不搬入 `fdDwStorage`,同輪其餘項照常,下輪重試;遠端檔長期殘缺者每輪回報失敗.理由:現行依賴之單項失敗只使該項失敗(R-FSE-02),略過列成功會把殘缺檔記為已處理(主控 2026-11-29 裁定,取代 Gitea #213 當時之「略過」) | 已做 | 同上 |
| R-DEF-03 | (2026-11-29 廢止)原「略過之三通道通知」隨 R-DEF-02 改為列失敗而取消:失敗由排程器之逐項失敗通道通知(`proc-add-callfun-add`／`proc-diff-callfun-modify` 之 error 事件、`srLog.error`、console),本套件不另發 `proc-add-check-data`、`proc-diff-check-data` | 廢止 | 同上 |
| R-DEF-04 | 自訂 funAdd／funModify 呼叫 `parseData` 遇殘缺內容同預設:該項列 `failed`、下輪重試;要略過而不列失敗者須自行 try-catch 或先 `checkData`;README 與 JSDoc 明載;不提供保留舊行為之 opt(自有套件不做向後相容) | 已做(文件) | — |
| R-DEF-05 | **自給 `funDownload` 者**:下載檔不搬入 `fdDwStorage`,`fdDwStorageTemp`、`fdDwAttime` 不由本套件清空(行為由 w-dwdata-ftp 提供,主控裁定維持);預設 `funGetCurrent` 讀 `fdDwStorage`,故無既有數據可比對而每輪皆為全部新增,比對基準須由自給之 `funGetCurrent` 提供(`funDownload` 寫 `fdDwAttime/<id>.json`,`funGetCurrent` 讀 `fdDwCurrent`).JSDoc 與 README 須寫明;README〈用法〉之範例須可照抄連跑兩輪且第二輪為 `no difference` | 已做(文件) | `test/unit-rounds.test.mjs`(直接抽出 README 之範例執行並逐行比對其輸出註解;未給 `funGetCurrent` 之兩輪;新增、無差異、更新、刪除四輪) |
| R-DEF-06 | 由依賴提供而於 README 載明之行為:自給之 `funDownload`、`funGetCurrent`、`funAdd`、`funModify`、`funRemove` 回傳有 `then` 函數之物件者等待其完成(w-data-scheduler 1.0.108);使用預設下載函數時 `st` 無效即於建立任何資料夾前 reject、同一行程內兩輪同時使用同一 `fdDwStorageTemp` 者後到之輪取消(w-dwdata-ftp 1.1.94);本輪結果含 `compare`(未完成比對者為 `null`);`srLog` 只讀一次,讀取拋錯之函數視為未給(w-dwdata-ftp 1.1.94) | 已做(依賴行為) | `test/unit-rounds.test.mjs`、`test/unit-srLog.test.mjs`(`info`、`warn`、`error` 各拋錯) |

盤點:`git grep -n "saveResult\|parseData" -- src`;預設值見 `WDwdataTweqmp` 之 `funAddDef`、`funModifyDef`(共用 `saveResult`).

## R-ID 主鍵值(`src/WDwdataTweqmp.mjs`)

| 規則 | 內容 | 狀態 | 測試 |
|---|---|---|---|
| R-ID-01 | 預設 `funRemove`、`funAdd`、`funModify` 以主鍵值組本機路徑一律經 `getFdItem`,且先於任何檔案操作:主鍵值字串化(`String`)後須通過 `isIdName`(wsemi 之 `isFileName(id, { platform: 'win32', win32Strict: true })`,dspec〈輸入參數之檢測機制〉S4):單一名稱——非空、非 `.`、非 `..`、不含 `/`、反斜線、NUL、冒號、`<` `>` `"` `\|` `?` `*` 與控制字元 U+0001~U+001F、不以點或空白結尾、不為保留裝置名(含加副檔名者,如 `nul.txt`).**各平台同一規則**,不隨執行環境改變(晚於 1.1.91;主控 2026-12-30 裁定,取代 2026-11-29「不另拒尾端之點或空白與保留裝置名」);舊版以此類名稱所留之結果夾不寫入亦不刪除,由使用端自行刪除.另組出之路徑須通過 wsemi 之 `isPathInside`(嚴格位於 `fdResult` 內;以路徑段判定,點起首之一般名稱照常;`fdResult` 已於呼叫當下轉為絕對路徑〔R-WT-06〕,此核對只擋取不到工作目錄而未能轉換之磁碟機相對路徑,如 `C:`);不符者拋固定訊息(`invalid id: …`,不回顯主鍵值),該項列 `failed`,不碰任何檔案、不取消本輪(其他項照常).**例外**:主鍵值不是非空字串或有限數字(如 `''`、`null`、`undefined`、`NaN`)者,於比對階段取消該輪,不列入 `failed`(w-data-scheduler 之行為,`msgCancel` 為 `error at proc-compare`;下載清單或既有清單含此項皆然),JSDoc 與 README 須寫明此例外,不得列為「該項失敗、本輪不取消」.新增與變更項由 w-dwdata-builder(1.1.79 起)先以其 `isIdName` 判定(同規則,另限 `<id>.json` 不逾 255 字元、不與清單較前之項僅大小寫不同),不符者列 `failed`(`invalid primary key value: must be a single file or folder name`)而不呼叫 `funAdd`、`funModify`(自給者亦同);刪除項不經該判定.本套件之 `isIdName` **刻意不改為匯入 w-dwdata-builder 者**:251 字元以上之主鍵值兩者結果不同(逐值對拍),改用後預設 `funRemove` 會拒絕此類舊項,而此類資料夾(名稱至 255 字元)可存在.本套件不自寫同類判定 | 已做 | `test/unit-passThrough.test.mjs`(直接呼叫預設之三個函數:名稱不符者、`fdResult` 未能轉為絕對路徑者)、`test/unit-itemId.test.mjs`(例外之 `''`、`null`、`undefined`、`NaN` 於本次下載清單與既有清單各 1 案,另有限數字 `0`、`1.5` 照常處理 1 案;含冒號、Windows 禁用字元、保留裝置名與尾端點或空白之案各平台皆執行;另以改寫 `process.platform` 驗證規則不隨平台改變) |

盤點:`git grep -nE "getFdItem|isIdName|isFileName|isPathInside" -- src`(`isFileName` 只於 `isIdName` 內呼叫 1 處,`isIdName` 之呼叫為 `getFdItem` 與 `chkNotStored` 各 1 處;三個預設函數皆經 `getFdItem`,`saveResult` 涵蓋 `funAdd`、`funModify`,其讀下載檔之路徑於 `getFdItem` 通過後才組;結果檔名取自 `parseData` 之 id,由 R-CHECK-02 保證為 14 位數字).

## R-FSE 預設處理函數之檔案操作錯誤(`src/WDwdataTweqmp.mjs`)

| 規則 | 內容 | 狀態 | 測試 |
|---|---|---|---|
| R-FSE-01 | 預設處理函數呼叫 wsemi 之檔案函數(`fsCreateFolder`、`fsDeleteFolder`、`fsWriteTextAtomic`,失敗時回 `{ error }` 而不拋錯)一律經 wsemi 之 `chkFsResult` 檢查(本套件不留本地複本);Node `fs` 呼叫(可拋錯)經 `callFs` 轉為同形後檢查;路徑之種類一律經 `getKind`(wsemi `fsGetEntryKind` 加 `chkFsResult`).有 error 即拋固定詞彙(`failed to create result folder`、`failed to write result file`、`failed to remove old result files`、`failed to delete result folder`、`failed to check the data file in fdDwStorage`),不帶路徑、id 與原錯誤訊息、不附 `cause`;原錯誤帶系統錯誤碼者設於 `code`(wsemi 1.9.128 起以「狀態不合」回報者亦有 `code`,只有引數無效之說明字串沒有).讀下載檔(`fs.readFileSync`)失敗照原生錯誤拋出 | 已做 | `test/unit-fsError.test.mjs` |
| R-FSE-02 | 逐項函數(`funRemove`、`funAdd`、`funModify`)失敗:該項列 `failed`、不進 `fdDwCurrent`、不搬入 `fdDwStorage`(下輪重試),同輪其餘項照常;本套件不提供階段函數(`funAfterStart`、`funBeforeEnd`) | 已做 | 同上 |
| R-FSE-03 | 預設 `funAdd`、`funModify` **先寫成功、再移除舊項目**:以 `fsWriteTextAtomic`(暫存檔再改名)寫出新結果,成功後才移除結果資料夾內新結果以外之全部項目(`removeOthers`:是否實體資料夾以 `getKind`(R-FSE-07)判定,實體資料夾經 `delFolder` 遞迴刪除;其餘只移除本身——檔案、符號連結、一般目錄連結用 `unlinkSync`,`lstat` 回報為資料夾而非實體資料夾者(Windows 掛載點型目錄連結)用不遞迴之 `rmdirSync`);寫入失敗(含寫到一半)時舊結果逐位元組不變、不留暫存檔;移除失敗者該項列 `failed`(新結果已寫入、舊項目可能仍在,下輪重試).不另存舊結果副本(主控 2026-11-29 裁定) | 已做 | 同上 |
| R-FSE-05 | 選項 `fdResultTemp` 已移除(主控 2026-11-29 裁定):不建立、不清空任何暫存結果資料夾;使用端傳入時與其他未知選項同樣忽略(其指向之資料夾、檔案或連結不受影響) | 已做 | 同上(「傳入已移除之選項」案) |
| R-FSE-04 | 預設 `funRemove` 以 `getKind`(不跟隨連結)判定目標本身之種類:`none`(不存在,含上層不是資料夾)視為已刪除;非 `folder`(檔、符號連結、目錄連結含目標不存在者、掛載點型目錄連結)或無法判定者拋 `failed to delete result folder` 且不刪、不跟隨連結;實體資料夾才經 `delFolder` 刪除 | 已做 | 同上(掛載點型案僅 Windows) |
| R-FSE-07 | **路徑種類之判定:不存在／實體資料夾／其他種類／無法判定**.預設處理函數不得把「無法判定」當成不存在或非資料夾:該項拋當步之固定詞彙、`code` 為該次錯誤碼,不據以刪除或寫入.無法判定含三處之讀取失敗:取狀態(`lstat`)、取資料夾之實際位置(`realpath`)、列舉其上層(`readdir`;只於名稱與實際位置之末段不同時發生).作法:一律用 `getKind`(wsemi `fsGetEntryKind`,單一實作;不自寫,不用 `fsExists`、`fsIsFolder` 及其 Core:讀不到時回 false,與不存在、不是資料夾無從區分);刪資料夾一律經 `delFolder`:`fsDeleteFolder` 之後另以 `getKind` 確認已為 `none`,仍有項目或無法判定即失敗(wsemi 1.9.136 之 `fsDeleteFolder` 於刪除呼叫返回後即回成功而不再確認,其取狀態得 `ENOENT` 者亦回成功,故此確認不可省).`saveResult` 僅於種類為 `none` 時呼叫 `fsCreateFolder`,有項目而非實體資料夾者不寫入(不經連結寫入目標) | 已做 | `test/unit-fsError.test.mjs`(取狀態遭拒之 `lstat` 單拒與 `lstat`＋`stat` 雙拒、實際位置遭拒〔`funRemove`、`funAdd`、`funModify`、移除舊子資料夾〕、列舉上層遭拒〔僅 Windows〕、刪除空轉、刪除後讀不到、連結＋遭拒、`ENOTDIR`、判定當下消失) |
| R-FSE-08 | **數據檔仍在 `fdDwStorage` 之項不刪**.使用預設 `funDownload`(`opt.funDownload` 未給或非函數)時,下載清單=本輪下載∪`fdDwStorage` 全部檔(增量模式),故數據檔仍在者被判為刪除即表示清單讀取不完整(較舊之 wsemi 於列舉中途取不到資料夾狀態時,`fsTreeFolder` 回空清單而不拋錯):呼叫 `funRemove`(預設或自訂)之前先經 `chkNotStored`,數據檔仍在拋 `can not remove an item whose data file is still in fdDwStorage`,無法判定拋 `failed to check the data file in fdDwStorage`(帶 `code`),兩者皆不呼叫 `funRemove`、該項列 `failed`.主鍵值不通過 `isIdName` 者不組路徑,改以 `fdDwStorage` 第 1 層之名稱比對(此類名稱之檔仍可能存在:他平台寫入之含冒號者、Windows 上以點或空白結尾者;列舉失敗為無法判定),不在其中者照常交 `funRemove`;自訂 `funDownload` 者不核對(其清單為準) | 已做 | 同上(含逐一對 `fdDwStorage` 之第 k 次 `lstat` 遭拒之掃描案) |
| R-FSE-06 | 任務紀錄資料夾(`fdTaskCpSrc`、`fdTaskCpActualSrc`)無法建立或使用時(含紀錄檔位置為資料夾),`WDwdataTweqmp` 回傳之 Promise 於建構時 reject 固定訊息(`invalid fdTaskCpSrc: can not be created or used as a folder`、`fdTaskCpActualSrc` 同形;不帶路徑;`code`:位置為檔案 `ENOTDIR`、紀錄檔位置為資料夾 `EISDIR`、讀不到狀態為該次系統錯誤碼),不建立事件流程、不呼叫 `funDownload`、不改動 `fdDwCurrent`;本套件不包裝、不轉成事件.其後紀錄讀寫失敗或內容異常者該項列 `failed`.下載階段之工作資料夾(`fdDwStorageTemp`、`fdDwStorage`)為指向其上層以外之掛載點型目錄連結時,預設下載之本輪取消;`fdDwAttime`、`fdDwCurrent` 本身為連結(符號連結、junction,含掛載點型)者於建構時 reject `invalid <鍵名>: must not be a symbolic link or junction`(w-dwdata-ftp 1.1.96 起;1.1.97 起先於建立任何資料夾).以上行為由 w-data-scheduler(1.0.80 起)、w-dwdata-ftp 與 wsemi(1.9.86 起)提供,README〈Breaking changes〉與 JSDoc 載明 | 已做(依賴行為) | `test/unit-fsError.test.mjs`(任務紀錄資料夾 4 案、工作資料夾為掛載點型目錄連結案) |

站點全集(`src/WDwdataTweqmp.mjs` 之檔案操作呼叫;盤點指令 `git grep -nE "fs(IsFolder|IsFolderCore|Exists|GetEntryKind|CreateFolder|DeleteFolder)\(|fsWriteTextAtomic\(|(callFs|getKind|delFolder|chkNotStored)\(|fs\.[a-zA-Z]+Sync\b" -- src`;命中 18 列,`fsIsFolder`、`fsIsFolderCore`、`fsExists` 須為 0):

| 位置 | 呼叫 | 檢查 |
|---|---|---|
| 建構期 | (無:2026-12-02 起本套件不自行建立資料夾,7 個資料夾由 w-dwdata-ftp 於其全部檢測通過後建立,見 R-WT-04;原 `fsIsFolder`、`fsCreateFolder` ×7 已移除) | — |
| `funRemoveDef` | `getKind`、`delFolder` | `chkFsResult`(於 `getKind`、`delFolder` 內;另有 `getFdItem` 守衛) |
| `saveResult`(`funAdd`、`funModify`) | `readFileSync`、`getKind`、`fsCreateFolder`、`fsWriteTextAtomic` | 除 `readFileSync` 外經 `chkFsResult` |
| `removeOthers` | `readdirSync`、`lstatSync`、`rmdirSync`、`unlinkSync`(皆經 `callFs`)、`getKind`、`delFolder` | `chkFsResult` |
| `delFolder` | `fsDeleteFolder`、`getKind`(刪後確認) | `chkFsResult` |
| `chkNotStored`(預設 `funDownload` 時於任何 `funRemove` 之前) | `getKind`,或 `readdirSync`(經 `callFs`;主鍵值不通過 `isIdName` 者) | `chkFsResult` |

預設 `funDownload`、`funGetCurrent` 由 w-dwdata-ftp 提供,其檔案操作不在本套件(其列舉不完整之後果於刪除端由 R-FSE-08 擋下;被誤判為新增之項照常列 `failed` 或重做).

## R-WT 寫入目標之路徑、刪除任務之防抖時長與 opt 讀取(`src/WDwdataTweqmp.mjs`;比照 w-dwdata-ftp)

依據 dspec〈輸入參數之檢測機制〉§4 K3 例外(決定資料口徑、寫入目標、影響刪除者給了而無效即拒)與〈寫入或刪除目標之路徑 opt 比照〉、V4 丙(opt 以 wsemi `getOptReader` 讀,只讀一般物件之自有屬性、每鍵只取一次;有嚴格鍵之入口對非一般物件之 opt 拒收).

| 規則 | 內容 | 狀態 | 測試 |
|---|---|---|---|
| R-WT-01 | 8 個資料夾鍵(`fdTagRemove`、`fdDwStorageTemp`、`fdDwStorage`、`fdDwAttime`、`fdDwCurrent`、`fdResult`、`fdTaskCpActualSrc`、`fdTaskCpSrc`)皆為寫入、清空或刪除目標:給了而無效(非原始字串〔含包裝 String 物件〕、空字串、純空白〔去頭尾空白後為空,含全形空格等〕、路徑中有一段為純空白〔如 `a/ /b`〕、含 NUL、讀取拋錯)即拋固定訊息(V19,不回顯值與原錯誤,不改用預設):`invalid opt.<key>: must be a non-empty string`、`invalid opt.<key>: must be a non-blank string`(純空白)、`invalid opt.<key>: must not contain a blank path segment`(有一段為純空白;wsemi 1.9.126 起)或 `invalid opt.<key>: must not contain a NUL character`(`rdFd` 以 wsemi `rd.strictPath(key, def, { nonBlank: true, winName: true })` 讀取,判定同 `chkPath`,與 w-dwdata-ftp 之 `rdFd` 同形).`winName` 另於 Windows 拒路徑中有一段不能建立之名稱者:保留裝置名、以點或空白結尾為 `… must not contain a name that is reserved on Windows or ends with a dot or space`,含控制字元或 `<>:"\|?*` 為 `… must not contain a name with control characters or <>:"\|?*`(該段為上層者為 `… a parent folder name with …`);其他平台可建立,照收.純空白之路徑經解析為工作目錄下名稱為空白之資料夾,不拒即被建立,作 `fdDwStorageTemp` 者於使用預設 `funDownload` 時每輪被清空(改前照值使用者只有 `fdDwStorageTemp`、`fdDwStorage`、`fdResult`;其餘 5 鍵原已被 w-dwdata-builder 以同一訊息拒絕,但拒絕前已建立其他資料夾,現 8 鍵一律先於任何建夾拒絕);名稱於空白之外另有其他字元者(如 `my data`)有效且不修剪;`undefined`、`null` 視為未給取預設.本函數為 async,故為回傳之 Promise reject;先於任何建夾、清空、下載與寫檔(8 鍵與 `timeToleranceRemove` 全數檢測完成才進入 `WDwdataFtp`) | 已做 | `test/unit-writeTarget.test.mjs`(8 鍵各 8 種無效值〔Windows 另 3 種不能建立之名稱〕、工作目錄下已有同名空白資料夾時 8 鍵皆不清空亦不改動〔半形、全形各 1 案〕、存取器拋錯 8 鍵、`null`／`undefined` 取預設)、`test/unit-optReader.test.mjs`(各鍵經 `rdFd` 恰 1 處)、`test/unit-passThrough.test.mjs`(拒絕時 WDwdataFtp 完全不被呼叫〔含半形空格、定位字元、全形空格;Windows 另 7 種不能建立之名稱〕、有效與預設時之轉傳值〔名稱帶空白者不修剪〕) |
| R-WT-02 | `timeToleranceRemove` 影響刪除任務,屬 K3 例外.其作用以 w-data-scheduler 為準:只延後移除觸發任務紀錄(`fdTaskCpSrc`),`funRemove` 仍於判為刪除之當輪呼叫(預設者刪除 `fdResult/<id>`),不能用來避免清單短暫缺漏時之刪除(其 README〈不適用〉);JSDoc 與 README 須寫明,不得寫成「決定刪除時機」:給了而無效即拋固定訊息 `invalid opt.timeToleranceRemove: must be a non-negative safe integer`(V19、不回顯、不警告、不改用預設);判定與轉為數值皆交 wsemi `rd.strictInt`,範圍 `{ use: 'safe', min: 0 }`(0 至 `Number.MAX_SAFE_INTEGER` 之整數或其十進位數字字串,`-0` 為 `0`;不取用途 `'timer'` 之上限,防抖時長於排程器只作時間差比較);`undefined`、`null` 為 0(不防抖).不用 `rd.int`:遇無效取預設而不拋錯;不自行以 `iseint`、`cint` 判定或轉換.舊讀法(`isp0int` 加 `cdbl`)已移除:`Infinity`、`'Infinity'`、超出安全整數、`'0x10'`、有損之數字字串、負數、小數、非數字、讀取拋錯等原靜默改 0 或轉成大數交下游,現即拒 | 已做 | `test/unit-writeTarget.test.mjs`(有效 9 值〔含大於計時器上限〕、無效 20 值、存取器拋錯、未給 3 種;以排程器於防抖啟用時寫刪除標記檔之成敗觀察是否啟用)、`test/unit-passThrough.test.mjs`(無效值不呼叫 WDwdataFtp;轉傳值為數值、`-0` 為 `0`) |
| R-WT-03 | `opt` 一律經 wsemi `getOptReader('w-dwdata-tweqmp WDwdataTweqmp', opt)` 讀取(單一擁有者;本套件不再用 lodash `get`、`isestr`、`isp0int`、`cdbl` 讀 opt):只讀一般物件之自有屬性、每鍵只取一次.本函數讀嚴格鍵,故 `opt` 給了而非一般物件(陣列、函數、字串、數字、布林、類別實例、已撤銷之 Proxy 等)即拋 `invalid opt: must be a readable object`(其可能含上列鍵,視為未給將靜默退回預設夾);`undefined`、`null` 為未給.其餘鍵(`srLog`、`useShowLog`、`funDownload`、`funGetCurrent`、`funAdd`、`funModify`、`funRemove`)之處置不變(非預期之輸入視為未給改用預設),以 `rd.read` 取原值後沿用原檢查,不輸出 `opt.debug` 警告(本套件不文件化 `debug`);讀取拋錯(存取器)者視為未給 | 已做 | `test/unit-writeTarget.test.mjs`(opt 非一般物件 7 種、`opt` 未給 3 種、未列鍵 2 案)、`test/unit-optReader.test.mjs`、`test/unit-passThrough.test.mjs`(opt 非一般物件不呼叫 WDwdataFtp;每鍵恰讀 1 次、轉傳之值為檢測當下所讀;未列鍵之轉傳值) |
| R-WT-04 | 本套件不自行建立資料夾(2026-12-02 移除建構期 7 處 `fsIsFolder`／`fsCreateFolder`):w-dwdata-ftp(1.1.63 起)於其全部檢測(8 鍵、`timeToleranceRemove`、預設下載函數時之 `st.fdDownloadTemp`)通過後才建立同一組 7 個資料夾,故本套件之檢測與其檢測皆先於任何建夾;`st.fdDownloadTemp`(w-ftp 下載暫存區,寫入目標)給了而無效且使用預設下載函數時,由 w-dwdata-ftp 拒絕(`invalid st.fdDownloadTemp: …`;1.1.94 起 `st` 之其餘鍵亦同,如 `invalid st.hostname: …`),本套件不讀 `st`、僅原樣轉傳;自給 `funDownload` 者不檢測 `st`.建夾之實際狀況(位置被檔案占用等)之處置見 R-FSE-06 | 已做 | `test/unit-writeTarget.test.mjs`(`st.fdDownloadTemp` 4 種無效值後無任何建夾)、`test/unit-rounds.test.mjs`(`st` 無效 5 種)、`test/unit-optReader.test.mjs`(`fsCreateFolder` 僅出現於 `saveResult`) |
| R-WT-05 | 接線:`getOptReader` 於 `WDwdataTweqmp` 內只呼叫 1 處、各資料夾鍵經 `rdFd`(`rd.strictPath` 帶 `nonBlank`、`winName`,其回傳值交 wsemi `fsGetAbsPath`)恰 1 處且不以 `rd`／`rd.read` 讀取、`timeToleranceRemove` 經 `rd.strictInt` 恰 1 處(不得有 `iseint`、`cint`)、其餘七鍵各經 `rd.read` 恰 1 處;8 鍵與 `timeToleranceRemove` 之讀取位置先於 `await WDwdataFtp(`;匯出維持只有預設匯出 `WDwdataTweqmp` | 已做 | `test/unit-optReader.test.mjs`(含掃描器盲點自測) |
| R-WT-06 | **資料夾鍵於呼叫當下定案**:8 個資料夾鍵(含未給而取預設者)檢測通過後、第一次等待之前以 wsemi `fsGetAbsPath` 轉為絕對路徑,其後本套件自有之處理函數(`funAdd`、`funModify`、`funRemove` 之預設者與 `chkNotStored`)與轉傳 w-dwdata-ftp 者同用該值,故使用端於呼叫後改變工作目錄(`process.chdir`)時,下載、比對、寫出與刪除仍只操作呼叫當下所指之資料夾(w-dwdata-ftp 自 1.1.97 起已自行定案,本套件若仍用相對路徑,下載在原處而寫出與刪除在新工作目錄).轉換規則為 wsemi `fsGetAbsPath` 之規則,本套件不自寫:Windows 之完整路徑(磁碟代號加分隔字元,或以兩個分隔字元起首)原樣,其餘(含 `C:`、`C:a`、`/a`)以字面解析並保留結尾之分隔字元;其他平台之相對路徑只接上工作目錄而**不消去 `..`**(其前為連結者系統由連結之目標往上);取不到工作目錄者交回原字串.先檢測再轉,訊息依使用端所給之字串判定且不帶路徑;不用 `rd.strictPath` 之 `abs`(未給而取預設者不轉,且其他平台以字面消去 `..`).**站點全集**:收本機路徑之對外入口只有 `WDwdataTweqmp`(`checkData`、`parseData` 收檔案內容,本套件無命令列工具),其 8 鍵皆經 `rdFd`;刻意不套者為 `st.fdDownloadTemp`(本套件不讀,w-dwdata-ftp 於呼叫當下定案)與 `st.fdIni`(遠端路徑) | 已做(晚於 1.1.92) | `test/unit-cwd.test.mjs`(以子行程於甲夾呼叫後立即切換到有同名資料夾與同名項目之乙夾:相對、預設、絕對 × 自給、預設 `funDownload`,乙夾不變而結果在甲夾)、`test/unit-passThrough.test.mjs`(轉傳值)、`test/unit-itemId.test.mjs`(`fdResult` 為 `C:`)、`test/unit-optReader.test.mjs`(接線) |

**路徑類 opt 分類表**(每個鍵之寫入、清空、刪除處與處置;本套件無「只供讀取之本機路徑 opt」,故無依 K3 改預設者):

| 參數 | 用途(寫入、清空、刪除處) | 讀取處 | 處置 | 理由 |
|---|---|---|---|---|
| `opt.fdTagRemove` | 刪除防抖之標記檔,w-data-scheduler 寫入與刪除 | `src/WDwdataTweqmp.mjs` 之 `rdFd('fdTagRemove', …)` | 即拒 | 寫入、刪除目標 |
| `opt.fdDwStorageTemp` | 下載目標;下載前、取消之輪、搬移後由 w-dwdata-ftp 清空;本套件預設 `funAdd`／`funModify` 自其讀下載檔 | 同上 | 即拒 | 清空、寫入目標 |
| `opt.fdDwStorage` | 搬入檔案(增量模式累積) | 同上 | 即拒 | 寫入目標 |
| `opt.fdDwAttime` | 每輪清空並寫 hash 檔 | 同上 | 即拒 | 清空、寫入目標 |
| `opt.fdDwCurrent` | w-dwdata-builder 寫入與刪除 hash 檔 | 同上 | 即拒 | 寫入、刪除目標 |
| `opt.fdResult` | 預設 `funAdd`／`funModify` 寫入、預設 `funRemove` 刪除 `fdResult/<id>` | 同上 | 即拒 | 寫入、刪除目標 |
| `opt.fdTaskCpActualSrc` | w-data-scheduler 寫任務狀態 | 同上 | 即拒 | 寫入目標 |
| `opt.fdTaskCpSrc` | w-data-scheduler 寫任務狀態 | 同上 | 即拒 | 寫入目標 |
| `st.fdDownloadTemp`(經轉傳) | w-ftp 寫 `.part` 暫存檔、不存在時建立(使用預設下載函數時) | 本套件不讀;w-dwdata-ftp 之 `readDownloadTemp` | 即拒(由 w-dwdata-ftp) | 寫入目標(會寫入之快取夾) |
| `st.fdIni` | 遠端來源資料夾,只列舉與下載 | 本套件不讀(轉傳) | 維持 K3(w-dwdata-ftp 之處置) | 只供讀取,非本機路徑 |

盤點指令:`git grep -nE "rdFd\(|rd\.(strict|strictInt|strictPath|read)\(|getOptReader\(|chkPath\(" -- src`(8 個 `rdFd`、`rdFd` 內 1 個帶 `nonBlank: true, winName: true` 之 `rd.strictPath`、1 個 `rd.strictInt` 之 `timeToleranceRemove`〔另有其上之註解 1 列〕、0 個 `rd.strict`、7 個 `rd.read`、1 個 `getOptReader`、0 個 `chkPath`);`git grep -n "fsGetAbsPath(" -- src`(只有 `rdFd` 內 1 列;R-WT-06).

## R-DOC 文件

| 規則 | 內容 | 狀態 |
|---|---|---|
| R-DOC-01 | 行為變更(`parseData` 改為拋錯、新增 `checkData`、預設流程之失敗與主鍵值限制)須於 README 與 JSDoc 明載;公開庫之程式、測試、`sgud/`、README、註解不得寫使用端專案名與本機路徑,需求出處寫「使用端」與 Gitea 編號 | 已做 |
