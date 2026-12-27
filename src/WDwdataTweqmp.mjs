import fs from 'fs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import cint from 'wsemi/src/cint.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import fsIsFolderCore from 'wsemi/src/fsIsFolderCore.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsDeleteFolder from 'wsemi/src/fsDeleteFolder.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import WDwdataFtp from 'w-dwdata-ftp/src/WDwdataFtp.mjs'
import parseData from './parseData.mjs'


//callFs, 呼叫可能拋錯之函數(Node之fs、本檔之判定函數), 拋錯者轉為{ error }, 供chkFsResult統一轉為固定訊息
let callFs = (fn) => {
    try {
        return { success: fn() }
    }
    catch (err) {
        return { error: err }
    }
}


//isNoEntry, 取狀態之錯誤是否代表沒有項目(不存在或上層不是資料夾); 其他錯誤(無權限等)為無法判定
let isNoEntry = (err) => {
    return err.code === 'ENOENT' || err.code === 'ENOTDIR'
}


//getEntry, 以lstat取路徑本身之狀態(不跟隨連結): 有項目回{ success: 狀態 }, 沒有項目回{ success: null }, 無法判定回{ error }
//(不以wsemi之fsExists判定: 其於lstat與stat皆遭拒時回false, 與不存在無從區分)
let getEntry = (fp) => {
    let r = callFs(() => fs.lstatSync(fp))
    if (r.error && isNoEntry(r.error)) {
        return { success: null }
    }
    return r
}


//isRealFolder, 路徑本身是否為實體資料夾(判定同wsemi之fsIsFolder, 含掛載點型目錄連結), 惟無法取得狀態時拋出原錯誤:
//fsIsFolder(1.9.105起)於lstat遭拒時回false, 與「不是資料夾」無從區分, 故以其Core版注入fs而記下lstat之錯誤
let isRealFolder = (fp) => {
    let errState = null
    let b = fsIsFolderCore(fp, {
        fs: {
            statSync: fs.statSync,
            lstatSync: (...args) => {
                try {
                    return fs.lstatSync(...args)
                }
                catch (err) {
                    errState = err
                    throw err
                }
            },
            realpathSync: fs.realpathSync,
            readdirSync: fs.readdirSync,
        },
    })
    if (errState !== null && !isNoEntry(errState)) {
        throw errState
    }
    return b
}


//delFolder, 以wsemi之fsDeleteFolder刪除實體資料夾並確認已無項目, 不符者拋出msg: 刪後無法判定者帶取狀態之錯誤碼;
//fsDeleteFolder讀不到狀態即回error(wsemi 1.9.128以前於lstat與stat皆遭拒時回「不存在」之成功而未刪除), 其回成功而仍有項目者亦為失敗
let delFolder = (fp, msg) => {
    let r = fsDeleteFolder(fp)
    let entry = chkFsResult(getEntry(fp), msg)
    chkFsResult(r, msg)
    if (entry !== null) {
        throw new Error(msg)
    }
}


/**
 * 基於檔案之下載台灣氣象署FTP地震數據與任務建構器
 *
 * 下載之新檔案暫放於fdDwStorageTemp，最新hash數據放置於fdDwAttime；結束前只把本輪處理成功之下載檔累積儲存至fdDwStorage(增量模式，不刪除既有檔案)，
 * 並只把處理成功之項更新至fdDwCurrent(全部成功時為完全同步；處理失敗或未處理之項維持前次內容、下輪重試；本輪取消時兩者皆不更新)，見w-dwdata-ftp與w-dwdata-builder
 *
 * 連動生成數據放置於fdResult，每一項一個資料夾`fdResult/<id>`。預設funAdd與funModify先以原子方式(先寫暫存檔再改名)寫出新結果，成功後才移除該資料夾內之其他項目，
 * 寫入失敗時既有結果完整保留
 *
 * 預設之funRemove、funAdd、funModify要求主鍵值id為單一名稱(字串化後非空、非'.'與'..'、不含'/'、反斜線與NUL；Windows上亦不可含冒號、'<'、'>'、'"'、'|'、'?'、'*'與控制字元U+0001至U+001F)，且`fdResult/<id>`須嚴格位於fdResult內，不符者該項列為失敗且不碰任何檔案；例外：主鍵值不是非空字串或有限數字(如''、null、undefined、NaN)者，於比對階段取消該輪，不列入failed(w-data-scheduler之行為，msgCancel為'error at proc-compare'；下載清單或既有清單含此項皆然)：不呼叫funAdd、funModify與funRemove，不更新fdDwCurrent與fdDwStorage；
 * Windows之保留裝置名(如'CON'、'NUL')與以點或空白結尾者不由名稱檢查拒收，但wsemi自1.9.128起不建立此類名稱之資料夾，故預設funAdd、funModify對其列為失敗('failed to create result folder'，既有同名結果資料夾者為'failed to write result file'，舊結果不變)，預設funRemove仍可刪除既有之結果資料夾
 *
 * 預設之funRemove、funAdd、funModify，其檔案操作失敗時拋出固定訊息之錯誤(不帶路徑、主鍵值與原錯誤訊息，原錯誤帶系統錯誤碼者另設於code)，該項列為失敗、下輪重試；
 * 讀取下載檔失敗時該項同樣列為失敗(錯誤為Node原生錯誤)
 *
 * 預設之funRemove、funAdd、funModify無法取得路徑之狀態時(無權限等，ENOENT與ENOTDIR以外之錯誤)，不視為不存在、亦不視為非資料夾：該項列為失敗(code為該次取狀態之錯誤碼)，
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
 * 寫入、清空或刪除目標之資料夾鍵(fdTagRemove、fdDwStorageTemp、fdDwStorage、fdDwAttime、fdDwCurrent、fdResult、fdTaskCpActualSrc、fdTaskCpSrc)與影響刪除任務之timeToleranceRemove，給了而無效(資料夾鍵為非字串、空字串、純空白、含NUL、讀取拋錯；timeToleranceRemove為非0至Number.MAX_SAFE_INTEGER之整數或其數字字串、讀取拋錯)時，
 * 本函數回傳之Promise即reject固定訊息(如'invalid opt.fdResult: must be a non-empty string'、'invalid opt.fdResult: must be a non-blank string'(純空白)、'invalid opt.fdResult: must not contain a NUL character'、'invalid opt.timeToleranceRemove: must be a non-negative safe integer'，不含輸入值與原錯誤)，不改用預設，先於任何建立資料夾、清空、下載與寫檔；undefined與null視為未給，用預設。
 * opt給了而非一般物件(陣列、函數、字串、類別實例、已撤銷之Proxy等)亦reject'invalid opt: must be a readable object'；opt只讀一般物件之自有屬性、每鍵只取一次。本函數不自行建立資料夾，各資料夾由w-dwdata-ftp於全部檢測通過後建立。
 * 其餘鍵(srLog、useShowLog、funDownload、funGetCurrent、funAdd、funModify、funRemove)之處置不變：非預期之輸入視為未給(改用預設)。st.fdDownloadTemp(預設下載函數之下載暫存資料夾)由w-dwdata-ftp檢測，給了而無效同樣reject且先於任何建立資料夾
 *
 * @param {String} st 輸入設定FTP連線資訊物件
 * @param {String} [st.transportation='FTP'] 輸入傳輸協定字串，可選'FTP'、'SFTP'，預設'FTP'
 * @param {String} [st.hostname=''] 輸入hostname字串，預設''
 * @param {Integer} [st.port=21|22] 輸入port正整數，當transportation='FTP'預設21，當transportation='SFTP'預設22
 * @param {String} [st.username=''] 輸入帳號字串，預設''
 * @param {String} [st.password=''] 輸入密碼字串，預設''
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
 * @param {Function} [opt.funDownload=null] 輸入當前下載數據hash之函數，回傳資料陣列，未給予時使用w-dwdata-ftp之預設下載函數，預設null
 * @param {Function} [opt.funGetCurrent=null] 輸入已下載數據hash之函數，回傳資料陣列，未給予時使用w-dwdata-ftp之預設函數，預設null
 * @param {Function} [opt.funAdd=null] 輸入當有新資料時，需要連動處理之函數，須可重複執行，未給予時解析fdDwStorageTemp內之下載檔，以原子方式寫出`<解析後id>.json`至`fdResult/<id>`後移除該資料夾內之其他項目，預設null
 * @param {Function} [opt.funModify=null] 輸入當有資料需更新時，需要連動處理之函數，須可重複執行，未給予時同funAdd之預設處理(寫入失敗時既有結果保留)，預設null
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，未給予時刪除`fdResult/<id>`資料夾(不存在視為已刪除，存在而非實體資料夾或無法判定者列為失敗)；使用預設funDownload時，數據檔仍在fdDwStorage之項不呼叫本函數而列為失敗，預設null
 * @param {Integer} [opt.timeToleranceRemove=0] 輸入刪除任務之防抖時長，單位ms，須為0至Number.MAX_SAFE_INTEGER之整數(亦收數字字串，檢測通過即轉為數值)，0代表不使用；只延後移除排程器之觸發任務紀錄(fdTaskCpSrc)，不延後刪除本身：判為刪除之當輪即呼叫funRemove(預設者刪除`fdResult/<id>`)，自訂funDownload之清單短暫缺漏某項時其結果仍會被刪，刪除須延後確認者不適用(見w-data-scheduler之README〈不適用〉)；給了而無效(Infinity、超出安全整數、十六進位字串、負數、小數、非數字、讀取拋錯等)即reject固定訊息'invalid opt.timeToleranceRemove: must be a non-negative safe integer'(不含輸入值，不改用預設)，undefined與null視為未給，預設0
 * @param {Object} [opt.srLog=null] 輸入事件紀錄物件，需提供函數info、warn與error，各接收一紀錄物件，供下載FTP檔案與偵測數據變更時紀錄各階段事件，未提供時不進行紀錄，warn用於逐項處理有失敗之彙總(fail-items-stage-main)與更新fdDwCurrent時未套用之項(move-data-to-current)，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否於偵測數據變更過程將錯誤與取消訊息輸出至console布林值，下載FTP檔案階段本身不輸出至console，惟其錯誤往上拋出後仍受此設定影響，預設true
 * @returns {Object} 回傳事件物件，可呼叫函數on監聽change事件與end事件，end事件之監聽函數接收本輪結果物件{ success, failed, msgCancel }(格式見w-dwdata-builder)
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
    //本函數讀嚴格鍵(8個資料夾鍵經rd.strictPath、timeToleranceRemove經rd.strict), 故opt給了而非一般物件(陣列、函數、字串、類別實例、已撤銷之Proxy等)即拋'invalid opt: must be a readable object'
    let rd = getOptReader('w-dwdata-tweqmp WDwdataTweqmp', opt)

    //rdFd, 資料夾鍵一律為寫入、清空或刪除之目標(dspec輸入參數之檢測機制K3「寫入或刪除目標之路徑opt比照」): 未給(undefined、null)取預設,
    //給了而無效(非原始字串、空字串、純空白、含NUL、讀取拋錯)即拋固定訊息(V19, 不回顯值, 不改用預設); 判定交wsemi之rd.strictPath, 與chkPath同一實作;
    //須帶nonBlank, 純空白者經路徑解析為工作目錄下名稱為空白之資料夾, 不拒即被建立、寫入或清空;
    //8個資料夾鍵與timeToleranceRemove須全數讀取檢測完成後才進入下載流程, 本函數不自行建立資料夾(建立由w-dwdata-ftp於其全部檢測通過後進行)
    let rdFd = (key, def) => {
        return rd.strictPath(key, def, { nonBlank: true })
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
    //無效值若視為未給(0)即靜默關閉防抖; undefined、null視為未給取0(不使用防抖); 判準同w-dwdata-ftp(1.1.63起)之iseint之{ use: 'safe', min: 0 }(0至Number.MAX_SAFE_INTEGER之整數或其數字字串), 檢測通過即以cint轉為數值(-0為0);
    //wsemi之rd.int遇無效取預設而不拋錯, 故以rd.strict配iseint判定
    let timeToleranceRemove = rd.strict('timeToleranceRemove', 0, (v) => iseint(v, { use: 'safe', min: 0 }), 'a non-negative safe integer')
    timeToleranceRemove = cint(timeToleranceRemove) + 0 //+0使-0為0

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
    //主鍵值字串化後須通過wsemi之isFileName(單一名稱; 平台依執行環境, Windows另拒冒號、'<'、'>'、'"'、'|'、'?'、'*'與控制字元), 組出之路徑另須通過wsemi之isPathInside(嚴格位於fdResult內, 不比字串前綴); 不符者拋固定訊息(不回顯主鍵值)
    let getFdItem = (v) => {

        //id
        let id = String(v.id)

        //check
        if (!isFileName(id)) {
            throw new Error('invalid id: must be a single file or folder name')
        }

        //fd
        let fd = `${fdResult}/${id}`

        //check, 名稱檢查之外再核對組出之路徑(如fdResult為磁碟機相對路徑'C:'時, 組出之路徑落在磁碟根目錄)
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

            if (chkFsResult(callFs(() => isRealFolder(fp)), msg)) {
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
        if (chkFsResult(getEntry(fd), msgFd) === null) {
            chkFsResult(fsCreateFolder(fd), msgFd)
        }
        else if (!chkFsResult(callFs(() => isRealFolder(fd)), msgFd)) {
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

        //getEntry, 取目標本身(不跟隨連結)判定是否存在: 不存在視為已刪除; 取不到狀態者判為刪除失敗
        if (chkFsResult(getEntry(fd), msg) === null) {
            return
        }

        //check, 存在而非實體資料夾(檔案、符號連結、目錄連結含目標不存在者、掛載點型目錄連結)或無法判定時不刪除亦不跟隨連結, 該項判為失敗
        if (!chkFsResult(callFs(() => isRealFolder(fd)), msg)) {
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

        //id, 非單一名稱者不是fdDwStorage第1層之檔, 不以其組路徑
        let id = String(v.id)
        if (!isFileName(id)) {
            return
        }

        if (chkFsResult(getEntry(`${fdDwStorage}/${id}`), 'failed to check the data file in fdDwStorage') !== null) {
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
