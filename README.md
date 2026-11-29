# w-dwdata-tweqmp
A downloader for earthquake PGA data from Taiwan CWA.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-tweqmp.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![license](https://img.shields.io/npm/l/w-dwdata-tweqmp.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-tweqmp.svg)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-tweqmp.svg)](https://npmjs.org/package/w-dwdata-tweqmp) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-tweqmp.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-tweqmp)

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-tweqmp/global.html).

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

#### Result folders and item ids
The default functions keep one folder `fdResult/<id>` per item. The default `funAdd` and `funModify` write the new result atomically (a temporary file renamed into place) and remove the other entries of that folder only after the write succeeds, so the existing result is kept when writing fails.

The default `funAdd`, `funModify` and `funRemove` require the item id to be a single name: converted to a string it must not be empty, `'.'` or `'..'`, must not contain `/`, a backslash or a NUL character, on Windows it also must not contain a colon (`:`), any of `<` `>` `"` `|` `?` `*` or a control character (U+0001 to U+001F), and `fdResult/<id>` must lie inside `fdResult`. Otherwise the item is listed in `failed` and no file is touched; the other items of the round are processed as usual. Data file names downloaded by the default `funDownload` satisfy this.

## Breaking changes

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

- **After**: the default `funAdd`, `funModify` and `funRemove` list an item as failed, without touching any file, when its id is not a single name, or on Windows contains a colon (`:`) (`invalid id: must be a single file or folder name`), or when `fdResult/<id>` is not inside `fdResult` (`invalid id: result folder must be inside fdResult`, for example when `fdResult` is a drive-relative path such as `C:`).
- **Migration**: a custom `funDownload` or `funGetCurrent` used with the default functions must give such ids.

### Item ids with characters that Windows does not allow are rejected
Applies to the release after 1.1.51.

- **Before**: on Windows, an id containing `<` `>` `"` `|` `?` `*` or a control character (U+0001 to U+001F) passed the id check. The default `funAdd` and `funModify` then failed the item with the native error of Node.js, and the default `funRemove` reported the item as removed.
- **After**: on Windows the default `funAdd`, `funModify` and `funRemove` list such an item as failed with `invalid id: must be a single file or folder name`, without touching any file; the other items of the round are processed as usual. Other platforms are unchanged. The checks use `isFileName` and `isPathInside` of `wsemi` (1.9.86 or later); `invalid id: result folder must be inside fdResult` is now also the message when `fdResult` contains a NUL character (before: `failed to create result folder` or `failed to delete result folder`).
- **Migration**: a custom `funDownload` or `funGetCurrent` used with the default functions must give ids without these characters.

### Windows junctions that point to a volume path are treated as links
Applies to the release after 1.1.51 (`wsemi` 1.9.86 or later).

- **Before**: a junction whose target is written as a volume GUID path (`\\?\Volume{...}`) was treated as a real folder. When `fdResult/<id>` was such a junction, the default `funAdd` and `funModify` worked inside the folder it points to, and the default `funRemove` removed the junction and reported success.
- **After**: such a junction that points outside its parent folder is treated like any other link (one that points to another entry of the same parent folder is not detected by `wsemi` and is still treated as a folder).
  - When `fdResult/<id>` is such a junction, the default `funAdd`, `funModify` and `funRemove` list the item as failed and leave both the junction and its target unchanged.
  - When such a junction is an entry inside `fdResult/<id>`, the default `funAdd` and `funModify` remove only the junction itself, as before.
  - When `fdDwStorageTemp`, `fdDwStorage` or `fdDwAttime` is such a junction, a round with the default `funDownload` is cancelled (`msgCancel` is `error at proc-callfun-download`).
- **Migration**: replace such junctions with real folders.

### Unusable task state folders or records are no longer ignored
Applies to the release after 1.1.51 (`wsemi` 1.9.86 or later, `w-data-scheduler` 1.0.80 or later).

- **Before**: when `fdTaskCpSrc` or `fdTaskCpActualSrc` could not be used (for example the path is a file), or a task record in them could not be read or written, the round continued and reported the items as successful although the task state was not saved.
- **After**:
  - When a task record folder cannot be used (it cannot be created or used as a folder, or a folder is at the path of its record file), building `WDwdataTweqmp` fails (since `w-data-scheduler` 1.0.80): the returned promise rejects with `invalid fdTaskCpActualSrc: can not be created or used as a folder` or `invalid fdTaskCpSrc: can not be created or used as a folder`, and nothing is downloaded or processed.
  - When a task record cannot be read or written later, or does not hold a JSON object, the item is listed in `failed` (`failed to update task state`) and is processed again in the next round.
- **Migration**: free the folder paths, handle the rejection of `WDwdataTweqmp`, and repair or remove a damaged record file (`fpHash.json`) in them.
