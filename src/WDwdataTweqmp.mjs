import fs from 'fs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import fsGetEntryKind from 'wsemi/src/fsGetEntryKind.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsDeleteFolder from 'wsemi/src/fsDeleteFolder.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import fsGetAbsPath from 'wsemi/src/fsGetAbsPath.mjs'
import WDwdataFtp from 'w-dwdata-ftp/src/WDwdataFtp.mjs'
import parseData from './parseData.mjs'


//callFs, 呼叫可能拋錯之Node fs函數, 拋錯者轉為{ error }, 供chkFsResult統一轉為固定訊息
let callFs = (fn) => {
    try {
        return { success: fn() }
    }
    catch (err) {
        return { error: err }
    }
}


//getKind, 取路徑本身(不跟隨連結)目前之種類: 'none'(不存在, 含上層不是資料夾)、'file'、'folder'(實體資料夾)、'link'(含掛載點型目錄連結)、'other';
//判定交wsemi之fsGetEntryKind: 取狀態、核對資料夾之實際位置、列舉其上層任一步讀不到(無權限、被占用等)皆為{ error }而不歸入任何種類, 於此轉為拋出固定訊息msg(帶該次之錯誤碼)
//(不以wsemi之fsExists、fsIsFolder判定: 其於讀不到時回false, 與不存在、不是資料夾無從區分)
let getKind = (fp, msg) => {
    return chkFsResult(fsGetEntryKind(fp), msg)
}


//delFolder, 以wsemi之fsDeleteFolder刪除實體資料夾並確認已無項目, 不符者拋出msg: 刪後無法判定者帶該次之錯誤碼;
//fsDeleteFolder讀不到狀態即回error(wsemi 1.9.128以前於lstat與stat皆遭拒時回「不存在」之成功而未刪除), 其回成功而仍有項目者亦為失敗
let delFolder = (fp, msg) => {
    let r = fsDeleteFolder(fp)
    let kind = getKind(fp, msg)
    chkFsResult(r, msg)
    if (kind !== 'none') {
        throw new Error(msg)
    }
}


//isIdName, 主鍵值(字串)可否作為路徑之一段: 判定交wsemi之isFileName, 平台固定為win32並採嚴格模式(dspec輸入參數之檢測機制S4), 故各平台同一規則、不隨執行環境改變;
//除分隔符、'.'、'..'與NUL外, 另拒冒號、Windows檔名不允許之字元、控制字元、以點或空白結尾者與保留裝置名(含加副檔名者, 如'nul.txt'): 此類名稱於Windows上會寫到別的名稱或裝置, 或建立後無法以一般方式刪除
let isIdName = (id) => {
    return isFileName(id, { platform: 'win32', win32Strict: true })
}


/**
 * 基於檔案之下載台灣氣象署FTP地震數據與任務建構器
 *
 * 下載之新檔案暫放於fdDwStorageTemp，最新hash數據放置於fdDwAttime；結束前只把本輪處理成功之下載檔累積儲存至fdDwStorage(增量模式，不刪除既有檔案)，
 * 並只把處理成功之項更新至fdDwCurrent(全部成功時為完全同步；處理失敗或未處理之項維持前次內容、下輪重試；本輪取消時兩者皆不更新)，見w-dwdata-ftp與w-dwdata-builder
 *
 * 自給opt.funDownload時，其下載檔不搬入fdDwStorage，fdDwStorageTemp與fdDwAttime亦不由本套件清空；預設funGetCurrent讀取fdDwStorage，故無既有數據可比對而每輪皆視為全部新增，
 * 比對基準須由自給之opt.funGetCurrent提供：funDownload清空並寫入fdDwStorageTemp(數據檔)與fdDwAttime(各檔之{ id, hash }存為`<id>.json`)後回傳現有全部檔之清單，funGetCurrent讀取fdDwCurrent內之各`<id>.json`，範例見README〈用法〉
 *
 * 連動生成數據放置於fdResult，每一項一個資料夾`fdResult/<id>`。預設funAdd與funModify先以原子方式(先寫暫存檔再改名)寫出新結果，成功後才移除該資料夾內之其他項目，
 * 寫入失敗時既有結果完整保留
 *
 * 預設之funRemove、funAdd、funModify要求主鍵值id為單一名稱(字串化後非空、非'.'與'..'、不含'/'、反斜線、NUL、冒號、'<'、'>'、'"'、'|'、'?'、'*'與控制字元U+0001至U+001F、不以點或空白結尾、不為Windows之保留裝置名〔如'CON'，含加副檔名者如'nul.txt'〕；各平台同一規則)，且`fdResult/<id>`須嚴格位於fdResult內，不符者該項列為失敗且不碰任何檔案；例外：主鍵值不是非空字串或有限數字(如''、null、undefined、NaN)者，於比對階段取消該輪，不列入failed(w-data-scheduler之行為，msgCancel為'error at proc-compare'；下載清單或既有清單含此項皆然)：不呼叫funAdd、funModify與funRemove，不更新fdDwCurrent與fdDwStorage。
 * 舊版所留而名稱不符上述規則之結果資料夾不寫入亦不刪除，須自行刪除。
 * 新增與變更項之主鍵值另由w-dwdata-builder先行判定(同上列規則，另不得使`<id>.json`逾255字元，亦不得與下載清單較前之項僅大小寫不同)，不符者該項列為失敗'invalid primary key value: must be a single file or folder name'，自給之funAdd與funModify亦不呼叫；刪除項不經該判定
 *
 * 預設之funRemove、funAdd、funModify，其檔案操作失敗時拋出固定訊息之錯誤(不帶路徑、主鍵值與原錯誤訊息，原錯誤帶系統錯誤碼者另設於code)，該項列為失敗、下輪重試；
 * 讀取下載檔失敗時該項同樣列為失敗(錯誤為Node原生錯誤)
 *
 * 預設之funRemove、funAdd、funModify無法判定路徑之種類時(取狀態、取資料夾之實際位置或列舉其上層遭拒等)，不視為不存在、亦不視為非資料夾：該項列為失敗(code為該次之錯誤碼)，
 * 不據以刪除或寫入；刪除資料夾後另確認該路徑已無項目，仍有項目或無法判定者同樣列為失敗
 *
 * 使用預設funDownload時(opt.funDownload未給予或非函數)，被判為刪除之項若其數據檔仍在fdDwStorage(預設下載清單必含該處之檔，故表示本輪清單讀取不完整)，
 * 不呼叫funRemove(預設與自訂者皆同)，該項列為失敗'can not remove an item whose data file is still in fdDwStorage'；
 * 無法判定數據檔是否仍在者列為失敗'failed to check the data file in fdDwStorage'(帶code)。自訂funDownload者不做此核對，以其清單為準
 *
 * 預設之funAdd與funModify以parseData解析下載檔，內容殘缺(傳輸中斷之殘檔等)時parseData拋出checkData之固定詞彙訊息(不含內容)，該項列為失敗(其餘項照常處理)：
 * 不寫出任何結果、不動既有結果、不進fdDwCurrent、不搬入fdDwStorage，下輪重試；遠端檔案長期殘缺者每輪回報失敗。
 * 自訂funAdd與funModify若呼叫parseData，遇殘缺內容時亦同；要略過殘缺檔案而不列為失敗者，須自行try-catch或先以checkData檢測
 *
 * 任務紀錄資料夾(fdTaskCpSrc、fdTaskCpActualSrc)無法建立或使用時(如該位置為檔案、其紀錄檔fpHash.json位置為資料夾)，本函數回傳之Promise於建構時即reject固定訊息'invalid fdTaskCpSrc: can not be created or used as a folder'(或fdTaskCpActualSrc之同形訊息，不帶路徑)，不進行任何下載與處理(w-data-scheduler 1.0.80起)
 *
 * 寫入、清空或刪除目標之資料夾鍵(fdTagRemove、fdDwStorageTemp、fdDwStorage、fdDwAttime、fdDwCurrent、fdResult、fdTaskCpActualSrc、fdTaskCpSrc)與影響刪除任務之timeToleranceRemove，給了而無效(資料夾鍵為非字串、空字串、純空白、路徑中有一段為純空白、含NUL、讀取拋錯；timeToleranceRemove為非0至Number.MAX_SAFE_INTEGER之整數或其數字字串、讀取拋錯)時，
 * 本函數回傳之Promise即reject固定訊息(如'invalid opt.fdResult: must be a non-empty string'、'invalid opt.fdResult: must be a non-blank string'(純空白)、'invalid opt.fdResult: must not contain a blank path segment'(路徑中有一段為純空白，如'a/ /b')、'invalid opt.fdResult: must not contain a NUL character'、'invalid opt.timeToleranceRemove: must be a non-negative safe integer'，不含輸入值與原錯誤)，不改用預設，先於任何建立資料夾、清空、下載與寫檔；undefined與null視為未給，用預設。
 * 資料夾鍵於Windows之路徑中有一段為不能建立之名稱者同樣reject：保留裝置名(如'con')或以點、空白結尾者為'invalid opt.fdResult: must not contain a name that is reserved on Windows or ends with a dot or space'，含控制字元或<>:"|?*者為'invalid opt.fdResult: must not contain a name with control characters or <>:"|?*'(該段為上層資料夾時為'... must not contain a parent folder name with ...')。
 * 資料夾鍵之相對路徑(含預設)於呼叫當下轉為絕對路徑，其後使用端改變工作目錄(process.chdir)時，下載、比對、寫出結果與刪除仍只操作呼叫當下所指之資料夾；取不到工作目錄者不轉換。
 * opt給了而非一般物件(陣列、函數、字串、類別實例、已撤銷之Proxy等)亦reject'invalid opt: must be a readable object'；opt只讀一般物件之自有屬性、每鍵只取一次。本函數不自行建立資料夾，各資料夾由w-dwdata-ftp於全部檢測通過後建立。
 * 其餘鍵(srLog、useShowLog、funDownload、funGetCurrent、funAdd、funModify、funRemove)之處置不變：非預期之輸入視為未給(改用預設)。st(含st.fdDownloadTemp，預設下載函數之下載暫存資料夾)由w-dwdata-ftp檢測，無效同樣reject且先於任何建立資料夾；自給opt.funDownload時不使用亦不檢測
 *
 * @param {Object} st 輸入設定FTP連線資訊物件，使用預設下載函數時須為一般物件，無效即於建立任一資料夾前reject固定訊息(如'invalid st: must be a readable object'、'invalid st.hostname: must be a non-empty string')；自給opt.funDownload時不使用亦不檢測
 * @param {String} [st.transportation='FTP'] 輸入傳輸協定字串，可選'FTP'、'SFTP'，預設'FTP'
 * @param {String} [st.hostname=''] 輸入hostname字串，使用預設下載函數時必給且須為非空字串，預設''
 * @param {Integer} [st.port=21|22] 輸入port正整數，當transportation='FTP'預設21，當transportation='SFTP'預設22
 * @param {String} [st.username=''] 輸入帳號字串，使用預設下載函數時必給且須為非空字串，預設''
 * @param {String} [st.password=''] 輸入密碼字串，使用預設下載函數時必給且須為非空字串，預設''
 * @param {String} [st.fdIni='./'] 輸入同步資料夾字串，預設'./'
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件(給了而非一般物件即reject)，預設{}；未列於下方之鍵(含已移除之fdResultTemp)忽略，不建立亦不清空其指向之資料夾
 * @param {String} [opt.fdTagRemove='./_tagRemove'] 輸入暫存標記為刪除數據資料夾字串(寫入與刪除目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_tagRemove'
 * @param {String} [opt.fdDwStorageTemp='./_dwStorageTemp'] 輸入最新下載檔案存放資料夾字串(清空與寫入目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_dwStorageTemp'
 * @param {String} [opt.fdDwStorage='./_dwStorage'] 輸入合併儲存檔案資料夾字串(寫入目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_dwStorage'
 * @param {String} [opt.fdDwAttime='./_dwAttime'] 輸入當前下載供比對hash用之數據資料夾字串(清空與寫入目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_dwAttime'
 * @param {String} [opt.fdDwCurrent='./_dwCurrent'] 輸入已下載供比對hash用之數據資料夾字串(寫入與刪除目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_dwCurrent'
 * @param {String} [opt.fdResult='./_result'] 輸入已下載數據所連動生成數據資料夾字串(寫入與刪除目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_result'
 * @param {String} [opt.fdTaskCpActualSrc='./_taskCpActualSrc'] 輸入任務狀態之來源端完整資料夾字串(寫入目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_taskCpActualSrc'
 * @param {String} [opt.fdTaskCpSrc='./_taskCpSrc'] 輸入任務狀態之來源端資料夾字串(寫入目標)，須為非空白且不含NUL之字串，給了而無效即reject，預設'./_taskCpSrc'
 * @param {Function} [opt.funDownload=null] 輸入當前下載數據hash之函數，回傳現有全部檔之資料陣列(各項為{ id, hash }；清單內沒有者視為已刪除)，可為async函數或回傳有then函數之物件，等待其完成；自給時須自行清空並寫入fdDwStorageTemp與fdDwAttime，並一併自給funGetCurrent(見上方說明)，未給予時使用w-dwdata-ftp之預設下載函數，預設null
 * @param {Function} [opt.funGetCurrent=null] 輸入已下載數據hash之函數，回傳資料陣列，作為比對基準，可為async函數或回傳有then函數之物件，等待其完成；未給予時使用w-dwdata-ftp之預設函數(取fdDwStorage第1層之檔案hash)，自給funDownload時該資料夾無檔故須一併自給，預設null
 * @param {Function} [opt.funAdd=null] 輸入當有新資料時，需要連動處理之函數，須可重複執行，未給予時解析fdDwStorageTemp內之下載檔，以原子方式寫出`<解析後id>.json`至`fdResult/<id>`後移除該資料夾內之其他項目，預設null
 * @param {Function} [opt.funModify=null] 輸入當有資料需更新時，需要連動處理之函數，須可重複執行，未給予時同funAdd之預設處理(寫入失敗時既有結果保留)，預設null
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，未給予時刪除`fdResult/<id>`資料夾(不存在視為已刪除，存在而非實體資料夾或無法判定者列為失敗)；使用預設funDownload時，數據檔仍在fdDwStorage之項不呼叫本函數而列為失敗，預設null
 * @param {Integer} [opt.timeToleranceRemove=0] 輸入刪除任務之防抖時長，單位ms，須為0至Number.MAX_SAFE_INTEGER之整數(亦收數字字串，檢測通過即轉為數值)，0代表不使用；只延後移除排程器之觸發任務紀錄(fdTaskCpSrc)，不延後刪除本身：判為刪除之當輪即呼叫funRemove(預設者刪除`fdResult/<id>`)，自訂funDownload之清單短暫缺漏某項時其結果仍會被刪，刪除須延後確認者不適用(見w-data-scheduler之README〈不適用〉)；給了而無效(Infinity、超出安全整數、十六進位字串、負數、小數、非數字、讀取拋錯等)即reject固定訊息'invalid opt.timeToleranceRemove: must be a non-negative safe integer'(不含輸入值，不改用預設)，undefined與null視為未給，預設0
 * @param {Object} [opt.srLog=null] 輸入事件紀錄物件，需提供函數info、warn與error，各接收一紀錄物件，供下載FTP檔案與偵測數據變更時紀錄各階段事件，未提供時不進行紀錄，warn用於逐項處理有失敗之彙總(fail-items-stage-main)與更新fdDwCurrent時未套用之項(move-data-to-current)，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否於偵測數據變更過程將錯誤與取消訊息輸出至console布林值，下載FTP檔案階段本身不輸出至console，惟其錯誤往上拋出後仍受此設定影響，預設true
 * @returns {Object} 回傳事件物件，可呼叫函數on監聽change事件與end事件，end事件之監聽函數接收本輪結果物件{ success: { add, modify, remove }, failed, msgCancel, compare }：success各陣列為處理成功之id，failed各項為{ id, mode, event, msg }，msgCancel為本輪取消訊息(未取消為空字串，無差異為'no difference')，compare為比對所得之筆數{ numRemove, numAdd, numModify, numSame }(未完成比對者為null)
 * @example
 *
 * import w from 'wsemi'
 * import WDwdataTweqmp from './src/WDwdataTweqmp.mjs'
 *
 * let st = {
 *     'transportation': 'FTP',
 *     'hostname': '{hostname}',
 *     'port': 21,
 *     'username': '{username}',
 *     'password': '{password}',
 *     'fdIni': './'
 * }
 *
 * //fdTagRemove
 * let fdTagRemove = `./_tagRemove`
 * w.fsCleanFolder(fdTagRemove)
 *
 * //fdDwStorageTemp
 * let fdDwStorageTemp = `./_dwStorageTemp`
 * w.fsCleanFolder(fdDwStorageTemp)
 *
 * //fdDwStorage
 * let fdDwStorage = `./_dwStorage`
 * w.fsCleanFolder(fdDwStorage)
 *
 * //fdDwAttime
 * let fdDwAttime = `./_dwAttime`
 * w.fsCleanFolder(fdDwAttime)
 *
 * //fdDwCurrent
 * let fdDwCurrent = `./_dwCurrent`
 * w.fsCleanFolder(fdDwCurrent)
 *
 * //fdResult
 * let fdResult = './_result'
 * w.fsCleanFolder(fdResult)
 *
 * //fdTaskCpActualSrc
 * let fdTaskCpActualSrc = `./_taskCpActualSrc`
 * w.fsCleanFolder(fdTaskCpActualSrc)
 *
 * //fdTaskCpSrc
 * let fdTaskCpSrc = `./_taskCpSrc`
 * w.fsCleanFolder(fdTaskCpSrc)
 *
 * let opt = {
 *     fdTagRemove,
 *     fdDwStorageTemp,
 *     fdDwStorage,
 *     fdDwAttime,
 *     fdDwCurrent,
 *     fdResult,
 *     fdTaskCpActualSrc,
 *     fdTaskCpSrc,
 *     // srLog,
 *     // useShowLog,
 *     // funDownload,
 *     // funGetCurrent,
 *     // funRemove,
 *     // funAdd,
 *     // funModify,
 * }
 * let ev = await WDwdataTweqmp(st, opt)
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * ev.on('change', (msg) => {
 *     delete msg.type
 *     console.log('change', msg)
 * })
 * // change { event: 'start', msg: 'running...' }
 * // change { event: 'proc-callfun-afterStart', msg: 'start...' }
 * // change { event: 'proc-callfun-afterStart', msg: 'done' }
 * // change { event: 'proc-callfun-download', msg: 'start...' }
 * // change { event: 'proc-callfun-download', num: 2, msg: 'done' }
 * // change { event: 'proc-callfun-getCurrent', msg: 'start...' }
 * // change { event: 'proc-callfun-getCurrent', num: 0, msg: 'done' }
 * // change { event: 'proc-compare', msg: 'start...' }
 * // change { event: 'proc-compare', numRemove: 0, numAdd: 2, numModify: 0, numSame: 0, msg: 'done' }
 * // change { event: 'proc-add-callfun-add', id: '100000-townshipInt-All.txt', msg: 'start...' }
 * // change { event: 'proc-add-callfun-add', id: '100000-townshipInt-All.txt', msg: 'done' }
 * // change { event: 'proc-add-callfun-add', id: '100001-townshipInt-All.txt', msg: 'start...' }
 * // change { event: 'proc-add-callfun-add', id: '100001-townshipInt-All.txt', msg: 'done' }
 * // ...
 *
 */
let WDwdataTweqmp = async(st, opt = {}) => {

    // //useExpandOnOldFiles
    // let useExpandOnOldFiles = get(opt, 'useExpandOnOldFiles')
    // if (!isbol(useExpandOnOldFiles)) {
    //     useExpandOnOldFiles = false
    // }

    //rd, opt一律經wsemi getOptReader讀取(取值之單一擁有者: 只讀一般物件之自有屬性、每鍵只取一次, dspec輸入參數之檢測機制V4)
    //本函數讀嚴格鍵(8個資料夾鍵經rd.strictPath、timeToleranceRemove經rd.strictInt), 故opt給了而非一般物件(陣列、函數、字串、類別實例、已撤銷之Proxy等)即拋'invalid opt: must be a readable object'
    let rd = getOptReader('w-dwdata-tweqmp WDwdataTweqmp', opt)

    //rdFd, 資料夾鍵一律為寫入、清空或刪除之目標(dspec輸入參數之檢測機制K3「寫入或刪除目標之路徑opt比照」): 未給(undefined、null)取預設,
    //給了而無效(非原始字串、空字串、純空白、路徑中有一段為純空白、含NUL、讀取拋錯)即拋固定訊息(V19, 不回顯值, 不改用預設); 判定交wsemi之rd.strictPath, 與chkPath同一實作;
    //須帶nonBlank, 純空白者經路徑解析為工作目錄下名稱為空白之資料夾, 不拒即被建立、寫入或清空; 帶winName, 名稱不能建立者(判定同wsemi之建立資料夾函數)一併拒絕; 讀法同w-dwdata-ftp之rdFd;
    //8個資料夾鍵與timeToleranceRemove須全數讀取檢測完成後才進入下載流程, 本函數不自行建立資料夾(建立由w-dwdata-ftp於其全部檢測通過後進行);
    //檢測後轉為呼叫當下之絕對路徑(R-WT-06): 預設之funRemove、funAdd、funModify與刪除前之核對皆於等待之後才被呼叫, 只用該值即與w-dwdata-ftp之下載、比對恆在同一處, 不受工作目錄之改變影響
    let rdFd = (key, def) => {
        return fsGetAbsPath(rd.strictPath(key, def, { nonBlank: true, winName: true }))
    }

    //fdTagRemove, 暫存標記為刪除數據資料夾(w-data-scheduler寫入與刪除標記檔)
    let fdTagRemove = rdFd('fdTagRemove', `./_tagRemove`)

    //fdDwStorageTemp, 最新下載檔案存放資料夾(下載前與結束後清空)
    let fdDwStorageTemp = rdFd('fdDwStorageTemp', `./_dwStorageTemp`)

    //fdDwStorage, 合併儲存檔案資料夾(搬入檔案)
    let fdDwStorage = rdFd('fdDwStorage', `./_dwStorage`)

    //fdDwAttime(清空並寫入hash檔)
    let fdDwAttime = rdFd('fdDwAttime', `./_dwAttime`)

    //fdDwCurrent(w-dwdata-builder同步與寫刪hash檔)
    let fdDwCurrent = rdFd('fdDwCurrent', `./_dwCurrent`)

    //fdResult(預設funAdd與funModify寫入、預設funRemove刪除fdResult/<id>)
    let fdResult = rdFd('fdResult', './_result')

    //fdTaskCpActualSrc, 儲存完整任務狀態資料夾(w-data-scheduler寫入任務狀態)
    let fdTaskCpActualSrc = rdFd('fdTaskCpActualSrc', `./_taskCpActualSrc`)

    //fdTaskCpSrc(w-data-scheduler寫入任務狀態)
    let fdTaskCpSrc = rdFd('fdTaskCpSrc', './_taskCpSrc')

    //timeToleranceRemove, 刪除任務之防抖時長, 只延後移除排程器之觸發任務紀錄(fdTaskCpSrc), funRemove仍於判為刪除之當輪呼叫; 影響刪除任務, 屬K3例外: 給了而無效即拋固定訊息(V19, 不回顯值, 不改用預設), 先於下載與任何檔案系統動作;
    //無效值若視為未給(0)即靜默關閉防抖; undefined、null視為未給取0(不使用防抖); 判定與轉為數值皆交wsemi之rd.strictInt(0至Number.MAX_SAFE_INTEGER之整數或其數字字串, -0為0), 範圍同w-dwdata-ftp;
    //不用rd.int: 其遇無效取預設而不拋錯
    let timeToleranceRemove = rd.strictInt('timeToleranceRemove', 0, { use: 'safe', min: 0 }, 'a non-negative safe integer')

    //srLog, 讀取拋錯(存取器)視為未給; 未給為null
    let srLog = rd.read('srLog')
    if (srLog === undefined) {
        srLog = null
    }

    //useShowLog, 非布林視為未給(true)
    let useShowLog = rd.read('useShowLog')
    if (!isbol(useShowLog)) {
        useShowLog = true
    }

    //funDownload, 轉傳w-dwdata-ftp(非函數者其改用預設)
    let funDownload = rd.read('funDownload')

    //funGetCurrent, 轉傳w-dwdata-ftp(非函數者其改用預設)
    let funGetCurrent = rd.read('funGetCurrent')

    //funAdd
    let funAdd = rd.read('funAdd')

    //funModify
    let funModify = rd.read('funModify')

    //funRemove
    let funRemove = rd.read('funRemove')

    //getFdItem, 以主鍵值組出該項之結果資料夾路徑fdResult/<id>, 預設之funRemove、funAdd與funModify皆須先經此取得, 且先於任何檔案操作
    //主鍵值字串化後須通過isIdName(單一名稱, 各平台同一規則), 組出之路徑另須通過wsemi之isPathInside(嚴格位於fdResult內, 不比字串前綴); 不符者拋固定訊息(不回顯主鍵值)
    let getFdItem = (v) => {

        //id
        let id = String(v.id)

        //check
        if (!isIdName(id)) {
            throw new Error('invalid id: must be a single file or folder name')
        }

        //fd
        let fd = `${fdResult}/${id}`

        //check, 名稱檢查之外再核對組出之路徑: fdResult已於呼叫當下轉為絕對路徑, 惟取不到工作目錄者為原字串, 其為磁碟機相對路徑'C:'時組出之路徑落在磁碟根目錄
        if (!isPathInside(fdResult, fd)) {
            throw new Error('invalid id: result folder must be inside fdResult')
        }

        return fd
    }

    //removeOthers, 移除資料夾fd內名稱不為nameKeep之全部項目: 實體資料夾遞迴刪除, 檔案與連結只移除本身(不跟隨連結), 任一失敗(含無法判定項目之型別)即拋出
    let removeOthers = (fd, nameKeep) => {
        let msg = 'failed to remove old result files'

        //names
        let rNames = callFs(() => fs.readdirSync(fd))
        chkFsResult(rNames, msg)

        for (let name of rNames.success) {

            //check
            if (name === nameKeep) {
                continue
            }

            //lstatSync, 取得項目本身之狀態(不跟隨連結), 取不到者判為移除失敗
            let fp = `${fd}/${name}`
            let st = chkFsResult(callFs(() => fs.lstatSync(fp)), msg)

            if (getKind(fp, msg) === 'folder') {
                delFolder(fp, msg)
            }
            else if (st.isDirectory()) { //lstat回報為資料夾而非實體資料夾者(掛載點型目錄連結), unlinkSync不能移除, 以不遞迴之rmdirSync只移除連結本身
                chkFsResult(callFs(() => fs.rmdirSync(fp)), msg)
            }
            else {
                chkFsResult(callFs(() => fs.unlinkSync(fp)), msg)
            }

        }

    }

    //saveResult, 預設funAdd與funModify之處理: 解析新下載檔並寫出結果; 先原子寫入新結果, 成功後才移除結果資料夾內之其他項目, 寫入失敗時既有結果完整保留
    let saveResult = (v) => {

        //fd, 主鍵值須先於任何檔案操作檢查
        let fd = getFdItem(v)

        //readFileSync
        let fpSrc = `${fdDwStorageTemp}/${v.id}` //新下載檔案存放於fdDwStorageTemp, v.id為數據檔名
        let c = fs.readFileSync(fpSrc, 'utf8')

        //parseData, 傳輸中斷之殘檔等內容殘缺者拋出checkData之固定詞彙訊息, 該項判為失敗, 不動結果資料夾
        let eq = parseData(c)

        //fsCreateFolder, 僅於確認沒有項目時建立; 有項目而非實體資料夾(檔案、連結)或無法判定者該項判為失敗, 不寫入(不經連結寫入目標)
        let msgFd = 'failed to create result folder'
        let kind = getKind(fd, msgFd)
        if (kind === 'none') {
            chkFsResult(fsCreateFolder(fd), msgFd)
        }
        else if (kind !== 'folder') {
            throw new Error(msgFd)
        }

        //fsWriteTextAtomic
        let fn = `${eq.id}.json` //使用eq.id做為檔名
        chkFsResult(fsWriteTextAtomic(`${fd}/${fn}`, JSON.stringify(eq)), 'failed to write result file')

        //removeOthers
        removeOthers(fd, fn)

    }

    //funRemoveDef
    let funRemoveDef = async(v) => {

        let fd = getFdItem(v)

        let msg = 'failed to delete result folder'

        //getKind, 取目標本身(不跟隨連結)之種類: 不存在視為已刪除; 無法判定者判為刪除失敗
        let kind = getKind(fd, msg)
        if (kind === 'none') {
            return
        }

        //check, 存在而非實體資料夾(檔案、符號連結、目錄連結含目標不存在者、掛載點型目錄連結)時不刪除亦不跟隨連結, 該項判為失敗
        if (kind !== 'folder') {
            throw new Error(msg)
        }

        delFolder(fd, msg)

    }
    if (!isfun(funRemove)) {
        funRemove = funRemoveDef
    }

    //chkNotStored, 預設funDownload之下載清單為「本輪下載之檔」併「fdDwStorage內之全部檔」(增量模式), 故數據檔仍在fdDwStorage之項並未被刪除;
    //其被判為刪除表示該輪之清單讀取不完整(較舊之wsemi於列舉中途取不到資料夾狀態時, fsTreeFolder回空清單而不拋錯), 數據檔仍在或無法判定者拋出固定訊息
    let chkNotStored = (v) => {
        let msg = 'failed to check the data file in fdDwStorage'

        //id
        let id = String(v.id)

        //stored, 通過isIdName者取該路徑之種類; 不通過者不以其組路徑(可能指向他處), 改以fdDwStorage第1層之名稱比對:
        //此類名稱之檔仍可能存在於fdDwStorage(如他平台所寫入之'a:b', 或Windows上以點、空白結尾者), 不得因名稱不符即視為不在
        let stored
        if (isIdName(id)) {
            stored = getKind(`${fdDwStorage}/${id}`, msg) !== 'none'
        }
        else {
            stored = chkFsResult(callFs(() => fs.readdirSync(fdDwStorage)), msg).includes(id)
        }

        if (stored) {
            throw new Error('can not remove an item whose data file is still in fdDwStorage')
        }

    }

    //funRemove, 使用預設funDownload時, 呼叫funRemove(預設或自訂)之前先經chkNotStored, 不通過者該項列為失敗、不呼叫funRemove
    if (!isfun(funDownload)) {
        let funRemoveSrc = funRemove
        funRemove = async(v) => {
            chkNotStored(v)
            return funRemoveSrc(v)
        }
    }

    //funAddDef
    let funAddDef = async(v) => {

        saveResult(v)

    }
    if (!isfun(funAdd)) {
        funAdd = funAddDef
    }

    //funModifyDef
    let funModifyDef = async(v) => {

        saveResult(v)

    }
    if (!isfun(funModify)) {
        funModify = funModifyDef
    }

    let optFtp = {
        useExpandOnOldFiles: true, //為增量檔案
        fdTagRemove,
        fdDwStorageTemp,
        fdDwStorage,
        fdDwAttime,
        fdDwCurrent,
        fdResult, //funAdd、funModify與funRemove皆已於此覆寫，故WDwdataFtp內不使用fdResult，惟其未給予時仍會創建預設資料夾，故仍須給予
        fdTaskCpActualSrc,
        fdTaskCpSrc,
        funDownload,
        funGetCurrent,
        funRemove,
        funAdd,
        funModify,
        timeToleranceRemove,
        srLog,
        useShowLog,
    }
    let ev = await WDwdataFtp(st, optFtp)

    return ev
}


export default WDwdataTweqmp
