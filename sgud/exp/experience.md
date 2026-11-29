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

## 測試

- 以 `node:test` 之 `mock.method(fs, ...)` 對指定路徑製造系統錯誤時,測試自身之讀取(走訪資料夾之 `lstatSync` 等)也會命中替身;對讀取類函數以呼叫次數上限(只擋第 1 次)限定.
- 建立目錄連結之測試用 `fs.symlinkSync(target, path, 'junction')`(Windows 免權限);清除資料夾前先逐一 `unlinkSync` 其下之連結,不遞迴穿過.
- 測試之臨時資料夾放 `test/_tmp/<案名>/`(已 gitignore),測完由測試自己刪除;假 FTP 伺服器 port 給 0.
- 驗證「未處理之 Promise reject」以在測試內暫掛 `process.on('unhandledRejection')` 計數,讓出一次 `setImmediate` 後再移除,不依賴固定延時.
- 各 `src/` 檔依 `.editorconfig` 為 CRLF;以編輯工具改檔後須以 `file` 與 `git diff --stat` 確認行尾未被改變.
