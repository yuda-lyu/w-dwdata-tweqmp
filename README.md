# w-dwdata-tweqmp
A downloader for earthquake PGA data from Taiwan CWA.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-tweqmp.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![license](https://img.shields.io/npm/l/w-dwdata-tweqmp.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-tweqmp.svg)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-tweqmp.svg)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-tweqmp.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-tweqmp)

## 定位
下載臺灣中央氣象署FTP之地震測站震度與PGA資料並解析

## 何時用 / 不適用
- 適用:自 FTP 或 SFTP 下載氣象署地震 PGA 數據檔(`*-townshipInt-All.txt`),每檔解析為一份 JSON(觀測時間、各測站代碼、經緯度、震度與三向 PGA)
- 適用:增量累積各次地震之結果(遠端移除舊檔不會刪除既有結果)
- 適用:手上已有數據檔、不需下載時,以 `checkData` 檢測內容、`parseData` 解析
- 不適用:地震規模、深度、震央位置等地震目錄欄位(解析結果不含),請用 w-dwdata-tweq 或 w-dwdata-tweqod
- 不適用:遠端資料夾混有其他格式之檔案(第 1 層之檔全部下載、不依檔名過濾,非此格式者列為失敗)
- 不適用:地震波形(miniSEED)資料之解析,請用 w-data-mseed

## API 一覽
<!-- wpt:api:start files=WDwdataTweqmp.mjs,checkData.mjs,parseData.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WDwdataTweqmp | st, [st.transportation], [st.hostname], [st.port], [st.username], [st.password], [st.fdIni], [opt], [opt.fdTagRemove], [opt.fdDwStorageTemp], [opt.fdDwStorage], [opt.fdDwAttime], [opt.fdDwCurrent], [opt.fdResult], [opt.fdTaskCpActualSrc], [opt.fdTaskCpSrc], [opt.funDownload], [opt.funGetCurrent], [opt.funAdd], [opt.funModify], [opt.funRemove], [opt.timeToleranceRemove], [opt.srLog], [opt.useShowLog] | 基於檔案之下載台灣氣象署FTP地震數據與任務建構器 |
| checkData | c | 檢測台灣氣象署地震PGA數據檔(*-townshipInt-All.txt)內容是否完整可解析，不拋錯 |
| parseData | c | 解析台灣氣象署地震PGA數據檔(*-townshipInt-All.txt)內容 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-dwdata-tweqmp
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-dwdata-tweqmp/blob/master/g.mjs)]
```alias
import w from 'wsemi'
import WDwdataTweqmp from './src/WDwdataTweqmp.mjs'

let st = {
    'transportation': 'FTP',
    'hostname': '{hostname}',
    'port': 21,
    'username': '{username}',
    'password': '{password}',
    'fdIni': './'
}

//fdTagRemove
let fdTagRemove = `./_tagRemove`
w.fsCleanFolder(fdTagRemove)

//fdDwStorageTemp
let fdDwStorageTemp = `./_dwStorageTemp`
w.fsCleanFolder(fdDwStorageTemp)

//fdDwStorage
let fdDwStorage = `./_dwStorage`
w.fsCleanFolder(fdDwStorage)

//fdDwAttime
let fdDwAttime = `./_dwAttime`
w.fsCleanFolder(fdDwAttime)

//fdDwCurrent
let fdDwCurrent = `./_dwCurrent`
w.fsCleanFolder(fdDwCurrent)

//fdResult
let fdResult = './_result'
w.fsCleanFolder(fdResult)

//fdTaskCpActualSrc
let fdTaskCpActualSrc = `./_taskCpActualSrc`
w.fsCleanFolder(fdTaskCpActualSrc)

//fdTaskCpSrc
let fdTaskCpSrc = `./_taskCpSrc`
w.fsCleanFolder(fdTaskCpSrc)

let opt = {
    fdTagRemove,
    fdDwStorageTemp,
    fdDwStorage,
    fdDwAttime,
    fdDwCurrent,
    fdResult,
    fdTaskCpActualSrc,
    fdTaskCpSrc,
    // srLog,
    // useShowLog,
    // funDownload,
    // funGetCurrent,
    // funRemove,
    // funAdd,
    // funModify,
}
let ev = await WDwdataTweqmp(st, opt)
    .catch((err) => {
        console.log(err)
    })
ev.on('change', (msg) => {
    delete msg.type
    console.log('change', msg)
})
// change { event: 'start', msg: 'running...' }
// change { event: 'proc-callfun-afterStart', msg: 'start...' }
// change { event: 'proc-callfun-afterStart', msg: 'done' }
// change { event: 'proc-callfun-download', msg: 'start...' }
// change { event: 'proc-callfun-download', num: 2, msg: 'done' }
// change { event: 'proc-callfun-getCurrent', msg: 'start...' }
// change { event: 'proc-callfun-getCurrent', num: 0, msg: 'done' }
// change { event: 'proc-compare', msg: 'start...' }
// change { event: 'proc-compare', numRemove: 0, numAdd: 2, numModify: 0, numSame: 0, msg: 'done' }
// change { event: 'proc-add-callfun-add', id: '100000-townshipInt-All.txt', msg: 'start...' }
// change { event: 'proc-add-callfun-add', id: '100000-townshipInt-All.txt', msg: 'done' }
// change { event: 'proc-add-callfun-add', id: '100001-townshipInt-All.txt', msg: 'start...' }
// change { event: 'proc-add-callfun-add', id: '100001-townshipInt-All.txt', msg: 'done' }
// ...
```

#### Incomplete data files (e.g. truncated by an interrupted transfer)
**Behavior change:** `parseData(c)` now throws synchronously when the content is incomplete or unexpected (not a string, containing NUL or U+FFFD characters, no or more than one observation time line, a malformed or non-existent observation time, an incomplete station record, no station record, or not ending with a line break). It no longer returns an object whose `id` is `'Invalid Date'`, a wrong time, or a result with missing stations. The error message is a fixed phrase that never echoes the content. There is no option to keep the old behavior.

Use `checkData(c)` to validate without throwing. It returns `{ ok, msg }`, where `msg` is `''` when the content is valid, and `parseData` throws exactly the same `msg`:
```alias
import checkData from 'w-dwdata-tweqmp/src/checkData.mjs'
import parseData from 'w-dwdata-tweqmp/src/parseData.mjs'

let r = checkData(c)
if (r.ok) {
    let eq = parseData(c)
}
else {
    console.log(r.msg) // 'invalid c: must end with a line break', etc.
}
```
The default `funAdd` and `funModify` of `WDwdataTweqmp` parse the file before touching the result folder, so an incomplete file makes them throw the same message as `parseData`: the item is listed in `failed` (with an `error` event of `proc-add-callfun-add` or `proc-diff-callfun-modify`), nothing is written, the existing result is kept, the file is not copied into the storage folder, `fdDwCurrent` is not updated, and the other files of the same run are still processed. It is processed again in the next round; while the remote file stays incomplete, every round reports the failure.

Your own `funAdd` or `funModify` that calls `parseData` behaves the same way. If you want to skip an incomplete file instead of failing it, catch the error yourself or call `checkData` first.

Limitation: a file truncated exactly at a line break after at least one station record has the same structure as a complete file with fewer stations, so it cannot be detected from the content. Verify the file size (or the station count the data source is expected to provide) in the download layer or in your application.

#### Time fields of the parse result
The observation time in the data file is UTC+0. `parseData` returns it as Taiwan time (a fixed offset of UTC+8, without historical daylight saving time), and the result does not depend on the time zone of the host. `id` and `timeTag` are `YYYYMMDDHHmmss`, `time` is `YYYY-MM-DDTHH:mm:ss+08:00`, and `timeRec` is `YYYY-MM-DD HH-mm:ss`. The observation time must be written as `YYYY-MM-DD HH:mm:ss` (a single space between the date and the time), be a real date and time of the years `0000` to `9999`, and still have a four-digit year after adding 8 hours.

#### Stations of the parse result
`county` is the name on the nearest county line (`<county> >>`) before the station, and `town` is the county followed by the station name. The fixed header line of the files, `全國>> 震度顯示>>`, is not a county line: a station with no county line before it has `county` `''`, and its `town` is only the station name.

`code` and the station name are kept as the text in the file (only white space at both ends is removed), so `'007'` and `'7'` stay different codes. Only the numeric fields (`lng`, `lat`, `intensity` and the PGA fields) are converted to numbers.

#### Result folders and item ids
The default functions keep one folder `fdResult/<id>` per item. The default `funAdd` and `funModify` write the new result atomically (a temporary file renamed into place) and remove the other entries of that folder only after the write succeeds, so the existing result is kept when writing fails.

The default `funAdd`, `funModify` and `funRemove` require the item id to be a single name: converted to a string it must not be empty, `'.'` or `'..'`, must not contain `/`, a backslash, a NUL character, a colon (`:`), any of `<` `>` `"` `|` `?` `*` or a control character (U+0001 to U+001F), must not end with a dot or a space, must not be a reserved device name of Windows (such as `CON`, also with an extension such as `nul.txt`), and `fdResult/<id>` must lie inside `fdResult`. These rules are the same on every platform. Otherwise the item is listed in `failed` and no file is touched; the other items of the round are processed as usual. For new and changed items `w-dwdata-builder` checks the id first (`invalid primary key value: must be a single file or folder name`), so your own `funAdd` and `funModify` are not called for such an item either; it also rejects an id for which `<id>.json` is longer than 255 characters, and an id that differs from an earlier one in the download list only in letter case. Removed items are not checked by it, and the message of the default `funRemove` is `invalid id: must be a single file or folder name`. The exception is an id that is not a non-empty string or a finite number (such as `''`, `null`, `undefined` or `NaN`): when the download list or the current list holds such an item, the round is cancelled in the comparison step of `w-data-scheduler` (`msgCancel` is `error at proc-compare`) and the item is not listed in `failed`, so `funAdd`, `funModify` and `funRemove` are not called for any item. Data file names downloaded by the default `funDownload` satisfy this.

#### Folder options, `timeToleranceRemove` and `opt`
The folders that are written, emptied or deleted are never replaced by a default when the given value is invalid. These are the folder options `fdTagRemove`, `fdDwStorageTemp`, `fdDwStorage`, `fdDwAttime`, `fdDwCurrent`, `fdResult`, `fdTaskCpActualSrc` and `fdTaskCpSrc` (this package has no folder option that is only read). A value that is given but invalid (not a string, an empty string, a string made only of white space, a path with a part made only of white space such as `a/ /b`, a string containing NUL, or a getter that throws) makes the returned promise reject with a fixed message that does not contain the value, `invalid opt.<key>: must be a non-empty string`, `invalid opt.<key>: must be a non-blank string` (only white space), `invalid opt.<key>: must not contain a blank path segment` (a part of the path is only white space) or `invalid opt.<key>: must not contain a NUL character`, before anything is created, emptied, downloaded or written. `undefined` and `null` count as not given and the default is used. The folders are created by `w-dwdata-ftp` only after every option has been checked.

On Windows a folder option is also rejected, in the same way, when a part of its path is a name that cannot be created: `invalid opt.<key>: must not contain a name that is reserved on Windows or ends with a dot or space` (such as `con` or `a.`) or `invalid opt.<key>: must not contain a name with control characters or <>:"|?*` (`... must not contain a parent folder name with ...` when it is not the last part).

A relative folder, also a default one, is the folder under the working directory at the time of the call. Changing the working directory of the process later (`process.chdir`) does not change where a round downloads, compares, writes results or deletes.

`timeToleranceRemove` (milliseconds; `0`, the default, turns the debounce of deletions off) only delays removing the trigger task record of a deletion (in `fdTaskCpSrc`). It does not delay the deletion: `funRemove` is called in the same round in which an item is judged as removed, so the default one deletes `fdResult/<id>` even when the item is missing from the list of a custom `funDownload` only for a short time (see 〈不適用〉, *not suitable for*, in the README of `w-data-scheduler`). It affects deletion tasks, so it is never replaced by a default either: it must be an integer from `0` to `Number.MAX_SAFE_INTEGER`, as a number or a decimal string. Any other given value (for example `Infinity`, `'0x10'`, a negative number, a fraction, a non-numeric value, or a getter that throws) rejects with `invalid opt.timeToleranceRemove: must be a non-negative safe integer`, before anything is created. `undefined` and `null` count as not given.

`opt` must be a plain object (its prototype is `Object.prototype` or `null`); only its own properties are read, each once. Any other `opt` (an array, a function, a class instance, a string, a revoked proxy) rejects with `invalid opt: must be a readable object`, because it might hold these options. The other options (`srLog`, `useShowLog`, `funDownload`, `funGetCurrent`, `funAdd`, `funModify`, `funRemove`) are handled as before: an unexpected value counts as not given. When the default `funDownload` is used, `st` is checked by `w-dwdata-ftp` before any folder is created too: it must be a plain object with valid connection settings (`invalid st: must be a readable object`, `invalid st.hostname: must be a non-empty string`), and `st.fdDownloadTemp` (the temp folder of `w-ftp`) is checked in the same way as the folder options. `st` is not used or checked when you give your own `funDownload`.

#### Your own `funDownload` and `funGetCurrent`
When you give your own `funDownload`, this package neither copies the downloaded files into `fdDwStorage` nor empties `fdDwStorageTemp` and `fdDwAttime`. The default `funGetCurrent` reads `fdDwStorage`, so it finds nothing to compare with, and every item is processed again as new in every round. Therefore give both functions (see the example in 〈用法〉, *usage*):

- `funDownload` empties `fdDwStorageTemp` and `fdDwAttime`, writes the data files to `fdDwStorageTemp` (the default `funAdd` and `funModify` read them there) and one record `{ id, hash }` per file to `fdDwAttime/<id>.json`, and returns the records of all files that exist now. An item that is not in this list is judged as removed, and its result is deleted.
- `funGetCurrent` returns the records in `fdDwCurrent`. At the end of each round they are updated from `fdDwAttime` for the items that were processed successfully, so a failed item is processed again in the next round.

#### Result of a round
The listener of the `end` event receives `{ success: { add, modify, remove }, failed, msgCancel, compare }`: the ids processed successfully, the failed items (`{ id, mode, event, msg }`), the reason why the round was cancelled (`''` when it was not, `'no difference'` when there was nothing to process) and the numbers found by the comparison, `{ numRemove, numAdd, numModify, numSame }`. `compare` is `null` when the round ended before the comparison was complete.

## 用法
以寫入 1 個測站樣本之 `funDownload` 取代 FTP 下載(不連線),由預設之 `funAdd` 解析並寫出 `_result/<檔名>/<地震時間>.json`,並連跑兩輪:第二輪之資料未變,故不再處理.請於空資料夾執行:

```alias
import fs from 'fs'
import w from 'wsemi'
import WDwdataTweqmp from 'w-dwdata-tweqmp/src/WDwdataTweqmp.mjs'

//c, 樣本數據檔內容(觀測時間為UTC+0, 須以換行結束)
let c = [
    '觀測時間：2021-12-31 16:00:00',
    '觀測長度(秒)：50',
    '臺北市 >>',
    'Staname=  北投區,Stacode=A002,Stalon=121.467,Stalat=25.126,震度0級,PGA(V)= 313.0,PGA(NS)= 313.6,PGA(EW)= 313.6',
    '',
].join('\n')
let id = '100000-townshipInt-All.txt'

//st, FTP連線資訊(自給funDownload時不使用)
let st = {}

let opt = {

    //funDownload, 自給時須自行清空並寫入兩個資料夾: 數據檔放入fdDwStorageTemp, 各檔之{ id: 檔名, hash }存為fdDwAttime/<id>.json; 回傳現有全部檔之清單(清單內沒有者視為已刪除)
    funDownload: async() => {
        w.fsCleanFolder('./_dwStorageTemp')
        w.fsCleanFolder('./_dwAttime')
        let items = [{ id, hash: 'v1' }] //hash須隨檔案內容改變, 例如檔案內容之md5
        fs.writeFileSync(`./_dwStorageTemp/${id}`, c, 'utf8')
        for (let item of items) {
            fs.writeFileSync(`./_dwAttime/${item.id}.json`, JSON.stringify(item), 'utf8')
        }
        return items
    },

    //funGetCurrent, 比對基準: 讀取前面各輪處理成功之項(每輪結束時由fdDwAttime更新至fdDwCurrent)
    funGetCurrent: async() => {
        return fs.readdirSync('./_dwCurrent')
            .filter((name) => name.endsWith('.json'))
            .map((name) => JSON.parse(fs.readFileSync(`./_dwCurrent/${name}`, 'utf8')))
    },

}

//run, 執行1輪並取得本輪結果
let run = async() => {
    let ev = await WDwdataTweqmp(st, opt)
    return new Promise((resolve) => ev.on('end', resolve))
}

console.log(JSON.stringify(await run()))
// => {"success":{"add":["100000-townshipInt-All.txt"],"modify":[],"remove":[]},"failed":[],"msgCancel":"","compare":{"numRemove":0,"numAdd":1,"numModify":0,"numSame":0}}

let eq = JSON.parse(fs.readFileSync(`./_result/${id}/20220101000000.json`, 'utf8'))
console.log(eq.time, eq.data[0].town, eq.data[0].PGA)
// => 2022-01-01T00:00:00+08:00 臺北市北投區 313.6

console.log(JSON.stringify(await run()))
// => {"success":{"add":[],"modify":[],"remove":[]},"failed":[],"msgCancel":"no difference","compare":{"numRemove":0,"numAdd":0,"numModify":0,"numSame":1}}
```

## Breaking changes

### Relative folders are fixed when the function is called
Applies to the release after 1.1.92.

- **Before**: a relative folder option, also a default one, was resolved each time it was used. When the program changed its working directory (`process.chdir`) after the call, the default `funAdd`, `funModify` and `funRemove` read, wrote and deleted under the new working directory: files of the same names there were replaced or deleted, and the results in the original folder were not updated.
- **After**: each folder option is turned into an absolute path at the time of the call, and the whole round works there. Absolute paths are used as given. On Windows a path such as `C:` or `C:a` is the working directory of that drive at the time of the call, so `fdResult: 'C:'` no longer makes every item fail with `invalid id: result folder must be inside fdResult`.
- **Migration**: none if the working directory does not change. If your program changed it on purpose to move the output, give the folders of each call instead.

### Folder names that Windows cannot create are rejected, and other changes that come with `w-dwdata-ftp` 1.1.97
Applies to the release after 1.1.92.

- **Names that Windows cannot create** (only on Windows). Before: a folder option such as `con`, `a.` or `a|b` passed the check of this package. After: the returned promise rejects with one of the messages in 〈Folder options, `timeToleranceRemove` and `opt`〉 before anything is created. Migration: use names that Windows can create.
- **`fdDwAttime` and `fdDwCurrent` must not be links.** Before: a symbolic link or a junction was accepted, or the round was cancelled. After: the returned promise rejects with `invalid fdDwAttime: must not be a symbolic link or junction` (or the same message for `fdDwCurrent`) before anything is created. A link in a parent folder is still accepted. Migration: give the real folder.
- **The ids of new and changed items are checked before `funAdd` and `funModify` are called**, also when they are your own functions. Before: only the default functions checked the id, with the message `invalid id: must be a single file or folder name`. After: the item is listed in `failed` with the `error` event message `invalid primary key value: must be a single file or folder name`; the rules are in 〈Result folders and item ids〉. Migration: let your own `funDownload` give ids that follow the rules.

### Station codes and names are kept as text, and the header line is not a county
Applies to the release after 1.1.91.

- **Before**: `parseData` converted a station code or a station name that looks like a number to a number, so the codes `007` and `7` both became `7`. The fixed header line `全國>> 震度顯示>>` was read as a county line, so a station with no county line before it had `county` `'全國 震度顯示>>'` and a `town` that started with this text.
- **After**: `code` and the station name are always the text in the file (`'007'`), and a station with no county line before it has `county` `''` and a `town` that is only the station name. Files whose codes and names do not look like numbers and whose stations all follow a county line give the same result as before.
- **Migration**: compare `code` as a string. Results written earlier are not changed by upgrading; if they contain such codes or counties, process the files again.

### Item ids must be valid Windows file names on every platform
Applies to the release after 1.1.91.

- **Before**: the check of the default `funAdd`, `funModify` and `funRemove` depended on the platform. A colon, `<` `>` `"` `|` `?` `*` and control characters were rejected only on Windows. Names ending with a dot or a space and reserved device names passed the check everywhere: on Windows `funAdd` and `funModify` then failed with `failed to create result folder` (or `failed to write result file`) while `funRemove` deleted the folder, and reserved names with an extension (such as `con.a`) were processed.
- **After**: on every platform all these ids are listed in `failed` with `invalid id: must be a single file or folder name` (after 1.1.92 new and changed items have another message, see above), and no file is touched. For such ids `w-dwdata-builder` does not write a record to `fdDwCurrent` on any platform either. The other items of the round are processed as usual. The names of the data files of the Taiwan CWA satisfy the rules.
- **Migration**: let your own `funDownload` and `funGetCurrent` give ids that follow the rules in 〈Result folders and item ids〉. Delete a folder `fdResult/<id>` that an earlier version left under such a name by hand, for example with `fsDeleteFolder` of `wsemi`.

### Every failure to read the kind of a path makes the item fail
Applies to the release after 1.1.91.

- **Before**: only a failure to read the state of a path (`lstat`) was reported. When the state could be read but the real location of a folder, or the list of its parent folder, could not, the folder was taken as "not a folder": the default `funAdd`, `funModify` and `funRemove` failed without a `code` or with the `code` of a wrong follow-up operation (such as `ENOTEMPTY`), and an empty old sub-folder in `fdResult/<id>` was removed.
- **After**: the item is listed in `failed` with the fixed message of the step and the `code` of that failure (such as `EPERM`), and nothing is deleted or written on the basis of it. It is processed again in the next round.
- **Migration**: none in normal operation; allow these values of `code`.

### Changes that come with `w-dwdata-ftp` 1.1.94
Applies to the release after 1.1.91.

- **An invalid `st` is rejected first** (only with the default `funDownload`). Before: the folders were created and the round was cancelled. After: the returned promise rejects before any folder is created, with `invalid st: must be a readable object` or a message that names the key, such as `invalid st.hostname: must be a non-empty string`. Migration: handle the rejection of `WDwdataTweqmp`, and pass a class instance as `{ ...st }`.
- **Two rounds in one process can no longer use the same `fdDwStorageTemp` at the same time** (only with the default `funDownload`). Before: they emptied and overwrote the files of each other. After: the later round is cancelled (`msgCancel` is `error at proc-callfun-download`), and the earlier one is not affected. Migration: give each its own folders, or start the next round after the `end` event of the previous one.
- **The result of a round has the additional field `compare`** (see 〈Result of a round〉). Before: the numbers were only in the `proc-compare` event. Migration: allow the extra field if you compare whole result objects.
- **An object with a `then` function is awaited** when your own `funDownload`, `funGetCurrent`, `funAdd`, `funModify` or `funRemove` returns it. Before: only a native promise was awaited; for another object the item was reported as successful at once and its failure was lost. After: it is handled like a promise, also when it rejects. The same holds for `funAfterStart` and `funBeforeEnd` of `w-dwdata-ftp`, which this package does not offer. Migration: do not return a query object that must not be run.
- **`srLog` is read once**, when `WDwdataTweqmp` is called. Before: its functions were read again for each record, and a getter that threw made the call reject. After: replacing a function later has no effect on a running round, and a function that cannot be read counts as not given. Migration: let the function itself decide where to write.
- **Sub-folders in `fdDwStorage` are ignored.** Before: they were counted as unchanged files (`numSame`). After: only files are counted. Migration: none.
- **Each data source needs its own `fdTagRemove`** (only with `timeToleranceRemove` greater than `0`). Before: sources that shared the folder could delete the tags of each other. After: a tag records its source, and a tag of another source is not used. Migration: give each source its own folder, and allow the extra field `idSrc` if your code reads the tag files.

### More failures carry a `code`, and names that Windows does not keep as written fail
Applies to the release after 1.1.89 (requires `wsemi` 1.9.128 or later). Except where stated below, the messages are unchanged.

- **`code`**: failures that are not reported by the operating system itself now carry a `code` too. The returned promise that rejects with `invalid fdTaskCpSrc: can not be created or used as a folder` (or `invalid fdTaskCpActualSrc: …`) has the `code` `ENOTDIR` when a file is at that path and `EISDIR` when a folder is at the path of its record file. Before: these errors had no `code`.
- **Working folders that cannot be read** (`lstat` refused, for example `EACCES`): for `fdTaskCpSrc` and `fdTaskCpActualSrc` the returned promise rejects with the messages above and that `code`; for `fdDwCurrent` an `error` event with `operation failed (code <code>)` is sent at the end of the round, `fdDwCurrent` keeps its content, and the items are processed again in the next round. Before: the round went on as if the folder could be used. This can also be a refusal that lasts only a moment: call `WDwdataTweqmp` again.
- **Item ids that Windows does not keep as written** (reserved device names such as `CON` or `NUL`, and names ending with a dot or a space): the default `funAdd` and `funModify` report the item as failed with `failed to create result folder`, or with `failed to write result file` when a result folder of that name exists already (it stays as it is), in every round. The default `funRemove` still deletes such a folder, and the other items are processed as usual (after 1.1.91 all three list the item as failed, see 〈Item ids must be valid Windows file names on every platform〉). Before: the result was written to a folder that most programs cannot open or delete.
- **Migration**: handle the rejection of `WDwdataTweqmp` and try again later; code that treats a missing `code` as a special case has to accept the codes above; on Windows, use item ids that are not reserved names and do not end with a dot or a space.

### Folder options made only of white space are rejected
Applies to the release after 1.1.86.

- **Before**: a folder option made only of white space (for example `'  '` or a full-width space) was used as given only for `fdDwStorageTemp`, `fdDwStorage` and `fdResult`. It meant a folder with a blank name under the working directory: the folder was created, and as `fdDwStorageTemp` it was emptied in every round while the default `funDownload` was used. The other five folder options (`fdTagRemove`, `fdDwAttime`, `fdDwCurrent`, `fdTaskCpActualSrc`, `fdTaskCpSrc`) were already rejected by `w-dwdata-builder` with the same message, but only after other working folders had been created.
- **After**: the returned promise rejects with `invalid opt.<key>: must be a non-blank string`, before any folder is created, emptied or written and before anything is downloaded. A path with a part that is made only of white space (such as `a/ /b`) is rejected too, with `invalid opt.<key>: must not contain a blank path segment` (`wsemi` 1.9.126 or later). A name that has other characters besides the spaces (such as `my data`) is still valid. `st.fdDownloadTemp` is checked by `w-dwdata-ftp`, whose releases after 1.1.87 reject such a value in the same way.
- **Migration**: give a real folder path, or `undefined`/`null` (or leave the key out) to use the default. If you did use such a folder, rename it and give the new name.

### A path whose state cannot be read makes the item fail, and results of files still in storage are not removed
Applies to the release after 1.1.69 (`wsemi` 1.9.106 or later).

- **Before** (up to 1.1.69 installed with `wsemi` 1.9.105 or later, where `fsIsFolder` returns `false` instead of throwing when the state of a path cannot be read):
  - The default `funRemove`, `funAdd` and `funModify` could treat such a folder as "not a folder": the error of the failed item had no `code`, or the `code` of a wrong follow-up operation (for example `ENOTEMPTY`) instead of the reason (such as `EPERM`).
  - When neither `lstat` nor `stat` could read the path, the default `funRemove` could report the item as removed although the folder was still there, and the default `funAdd` and `funModify` could write through a junction at `fdResult/<id>`.
  - With the default `funDownload`, a transient error while the storage folder was listed could give an incomplete list: items whose data files were still in `fdDwStorage` were judged as removed, their results were deleted, reported as success and not created again.
- **After**:
  - A state that cannot be read (any `lstat` error other than `ENOENT` and `ENOTDIR`) is neither "missing" nor "not a folder": the item is listed in `failed` with the fixed message of the step and the `code` of that error, and nothing is deleted or written on the basis of it.
  - After deleting a folder the default functions check that nothing is left at the path; otherwise the item is listed in `failed`.
  - With the default `funDownload`, `funRemove` (the default one or yours) is not called for an item whose data file is still in `fdDwStorage`; the item is listed in `failed` with `can not remove an item whose data file is still in fdDwStorage`, or with `failed to check the data file in fdDwStorage` (with `code`) when that cannot be determined. A custom `funDownload` is not affected.
- **Migration**: none in normal operation. While the storage folder can be read, the default download list contains every file of `fdDwStorage`, so an item whose data file is still there is not judged as removed in the first place. The exception is a custom `funGetCurrent` whose ids differ from the stored file names only in letter case (on Windows they point to the same file): such an item is now listed in `failed` instead of removing the result, so return the stored file names.

### Invalid folder options, `timeToleranceRemove` and `opt` are rejected
Applies to the release after 1.1.59 (`wsemi` 1.9.93 or later, `w-dwdata-ftp` 1.1.63 or later).

- **Before**: a folder option that was not a non-empty string (an empty string, a number, an object) was silently replaced by its default folder under the working directory (such as `./_dwStorageTemp`, which is emptied in every round); a string containing NUL was used as given. `timeToleranceRemove` was replaced by `0` (no debounce) unless it was a non-negative integer or a numeric string, and `Infinity` was passed on as a huge number. An `opt` that was not a plain object but carried the options as properties (an array, a function, a class instance) was read like a plain object. The folders were created one by one while the options were read.
- **After**: the returned promise rejects with the fixed messages above, before any folder is created, emptied or written and before anything is downloaded (the folders are created by `w-dwdata-ftp` after all options have passed). An invalid `timeToleranceRemove` rejects with `invalid opt.timeToleranceRemove: must be a non-negative safe integer`, an `opt` that is not a plain object with `invalid opt: must be a readable object`. With the default `funDownload`, an invalid `st.fdDownloadTemp` also rejects before any folder is created (`invalid st.fdDownloadTemp: …`, from `w-dwdata-ftp`). `undefined` and `null` still mean "not given".
- **Migration**:
  - Give a non-empty string without NUL, or `undefined`/`null` (or leave the key out), for each folder option; handle the rejection of `WDwdataTweqmp`.
  - For a debounce that practically never ends use `Number.MAX_SAFE_INTEGER` instead of `Infinity`; to turn it off give `0` or leave the option out.
  - Copy options that come from a class instance or `Object.create(defaults)` into a plain object, for example `{ ...defaults, ...own }`.

### The default processing functions report file operation errors instead of treating them as success
Applies to the release after 1.1.49.

- **Before**: the default `funAdd`, `funModify` and `funRemove` ignored the `{ error }` returned by the `wsemi` file functions. A failed delete or clean (for example a locked file) was reported as success: the item was recorded as processed in `fdDwCurrent` and was never processed again. The default `funRemove` reported success without deleting anything when the result item path was a file, a symbolic link or a junction.
- **After**: a failure throws an `Error` with a fixed message that contains no path and no original error text. `code` is set when the original error has a system error code such as `EPERM`.
  - `funRemove`, `funAdd`, `funModify`: the item emits an `error` event, is listed in `failed` and in the `warn` event `fail-items-stage-main`, is not applied to `fdDwCurrent`, and is processed again in the next round.
- Messages: `failed to create result folder`, `failed to write result file`, `failed to remove old result files`, `failed to delete result folder`. Errors of reading a downloaded file are the native errors of Node.js, as before.
- The default `funRemove` treats a missing result folder as already removed. If the result item path exists but is not a real folder (a file, a symbolic link or a junction), the item is reported as failed and nothing is deleted; links are not followed.
- **Migration**:
  - If a result item folder `fdResult/<id>` is a symbolic link or a junction, the default `funAdd` and `funModify` now report that item as failed instead of writing into the link target.
  - If the result item path is a file, a symbolic link or a junction, the default `funRemove` now reports that item as failed (before: reported as success with nothing deleted). Remove it by hand.

### The default funAdd and funModify write the new result before removing old files
Applies to the release after 1.1.49.

- **Before**: the default `funModify` copied the old result folder to `fdResultTemp`, then both default functions cleaned the result folder and wrote the new file. If the backup or the write failed, the old result could be lost.
- **After**: the new result is written atomically (a temporary file renamed into place) and only after that the other entries of `fdResult/<id>` are removed (links are removed without following them). If writing fails, the existing result is kept byte for byte. If removing old entries fails, the new result has been written, old entries may remain, and the item is listed in `failed` and processed again.
- The default `funModify` no longer copies the old result anywhere (the option `fdResultTemp` has been removed, see below).
- **Migration**:
  - If you read the previous result from `fdResultTemp` during a round, use your own `funModify` that keeps a copy.
  - On Windows, an existing result file with the same name that is read-only now makes the item fail.

### The option fdResultTemp has been removed
Applies to the release after 1.1.49.

- **Before**: the folder `opt.fdResultTemp` (default `'./_resultTemp'`) was created at start-up and cleaned at the start and the end of each round; it held the copy of the old result made by the default `funModify`.
- **After**: `fdResultTemp` is no longer an option. Like any other unknown option it is ignored: the folder is neither created nor cleaned, and its existing contents are left as they are.
- **Migration**: remove `fdResultTemp` from your options and delete a leftover folder yourself if you do not need it. If your own functions used it as a temporary folder, create and clean it yourself.

### Incomplete data files make the item fail
Applies to the release after 1.1.49.

- **Before**: the default `funAdd` and `funModify` skipped an incomplete file. The item was recorded as processed (`fdDwCurrent`, the task list `fdTaskCpSrc` and the storage folder), and the skip was reported by an `error` event `proc-add-check-data` or `proc-diff-check-data`.
- **After**: the item is listed in `failed` with the fixed message of `checkData`, reported by the `error` event `proc-add-callfun-add` or `proc-diff-callfun-modify` (and `srLog.error`, and the console when `useShowLog` is true). It is not recorded as processed and is processed again in the next round, so a remote file that stays incomplete is reported as failed in every round.
- **Migration**: the events `proc-add-check-data` and `proc-diff-check-data` no longer exist; use the `error` events above or the `failed` list.

### Item ids must be a single name
Applies to the release after 1.1.49.

- **After**: the default `funAdd`, `funModify` and `funRemove` list an item as failed, without touching any file, when its id is not a single name, or on Windows contains a colon (`:`) (`invalid id: must be a single file or folder name`), or when `fdResult/<id>` is not inside `fdResult` (`invalid id: result folder must be inside fdResult`, for example when `fdResult` is a drive-relative path such as `C:`; after 1.1.92 such a path is the working directory of that drive at the time of the call).
- **Migration**: a custom `funDownload` or `funGetCurrent` used with the default functions must give such ids.

### Item ids with characters that Windows does not allow are rejected
Applies to the release after 1.1.51.

- **Before**: on Windows, an id containing `<` `>` `"` `|` `?` `*` or a control character (U+0001 to U+001F) passed the id check. The default `funAdd` and `funModify` then failed the item with the native error of Node.js, and the default `funRemove` reported the item as removed.
- **After**: on Windows the default `funAdd`, `funModify` and `funRemove` list such an item as failed with `invalid id: must be a single file or folder name`, without touching any file; the other items of the round are processed as usual. Other platforms are unchanged (after 1.1.91 the rules are the same on every platform). The checks use `isFileName` and `isPathInside` of `wsemi` (1.9.86 or later); `invalid id: result folder must be inside fdResult` is now also the message when `fdResult` contains a NUL character (before: `failed to create result folder` or `failed to delete result folder`).
- **Migration**: a custom `funDownload` or `funGetCurrent` used with the default functions must give ids without these characters.

### Windows junctions that point to a volume path are treated as links
Applies to the release after 1.1.51 (`wsemi` 1.9.86 or later).

- **Before**: a junction whose target is written as a volume GUID path (`\\?\Volume{...}`) was treated as a real folder. When `fdResult/<id>` was such a junction, the default `funAdd` and `funModify` worked inside the folder it points to, and the default `funRemove` removed the junction and reported success.
- **After**: such a junction that points outside its parent folder is treated like any other link (one that points to another entry of the same parent folder was not detected by the `wsemi` of that release; with `wsemi` 1.9.106 it is treated as a link too).
  - When `fdResult/<id>` is such a junction, the default `funAdd`, `funModify` and `funRemove` list the item as failed and leave both the junction and its target unchanged.
  - When such a junction is an entry inside `fdResult/<id>`, the default `funAdd` and `funModify` remove only the junction itself, as before.
  - When `fdDwStorageTemp`, `fdDwStorage` or `fdDwAttime` is such a junction, a round with the default `funDownload` is cancelled (`msgCancel` is `error at proc-callfun-download`; after 1.1.92 `fdDwAttime` is rejected when the function is called).
- **Migration**: replace such junctions with real folders.

### Unusable task state folders or records are no longer ignored
Applies to the release after 1.1.51 (`wsemi` 1.9.86 or later, `w-data-scheduler` 1.0.80 or later).

- **Before**: when `fdTaskCpSrc` or `fdTaskCpActualSrc` could not be used (for example the path is a file), or a task record in them could not be read or written, the round continued and reported the items as successful although the task state was not saved.
- **After**:
  - When a task record folder cannot be used (it cannot be created or used as a folder, or a folder is at the path of its record file), building `WDwdataTweqmp` fails (since `w-data-scheduler` 1.0.80): the returned promise rejects with `invalid fdTaskCpActualSrc: can not be created or used as a folder` or `invalid fdTaskCpSrc: can not be created or used as a folder`, and nothing is downloaded or processed.
  - When a task record cannot be read or written later, or does not hold a JSON object, the item is listed in `failed` (`failed to update task state`) and is processed again in the next round.
- **Migration**: free the folder paths, handle the rejection of `WDwdataTweqmp`, and repair or remove a damaged record file (`fpHash.json`) in them.

### Parsed times no longer depend on the time zone of the host
Applies to the release after 1.1.63 (`wsemi` 1.9.97 or later).

- **Before**: `parseData` read the UTC+0 observation time as local time of the host before adding 8 hours. The result was correct only on a host in UTC+8. On other hosts `time` carried the offset of the host (for example `+00:00`), which denotes a different instant, and around daylight saving time changes or skipped days of the host `id`, `timeTag`, `timeRec` and `time` were off by the size of the change (usually one hour) or by one day. On a host in `Asia/Taipei`, observation times in the periods of historical daylight saving time got the offset `+09:00`, and for observation times before 1896 `id`, `timeTag` and `timeRec` were 6 minutes later than `time` (local mean time). Observation times of the years `0000` to `0099` were rejected as invalid.
- **After**: the results are the same on every host and `time` always ends with `+08:00`. For present-day observation times the results are the same as before on a host in `Asia/Taipei`. Observation times of the years `0000` to `0099` that are real dates are accepted.
- **Migration**: results written earlier are not changed by upgrading. If they were produced on a host that is not in UTC+8, or are of historical observation times processed on a host in `Asia/Taipei`, check `id`, `timeTag`, `timeRec` and `time` and regenerate the affected ones.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-tweqmp/global.html).
