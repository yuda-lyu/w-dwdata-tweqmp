import fs from 'fs'
import get from 'lodash-es/get.js'
import isestr from 'wsemi/src/isestr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isp0int from 'wsemi/src/isp0int.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import cdbl from 'wsemi/src/cdbl.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsDeleteFolder from 'wsemi/src/fsDeleteFolder.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import WDwdataFtp from 'w-dwdata-ftp/src/WDwdataFtp.mjs'
import parseData from './parseData.mjs'


//callFs, 呼叫可能拋錯之函數(Node之fs、wsemi之判定函數), 拋錯者轉為{ error }, 供chkFsResult統一轉為固定訊息
let callFs = (fn) => {
    try {
        return { success: fn() }
    }
    catch (err) {
        return { error: err }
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
 * 預設之funRemove、funAdd、funModify要求主鍵值id為單一名稱(字串化後非空、非'.'與'..'、不含'/'、反斜線與NUL；Windows上亦不可含冒號、'<'、'>'、'"'、'|'、'?'、'*'與控制字元U+0001至U+001F)，且`fdResult/<id>`須嚴格位於fdResult內，不符者該項列為失敗且不碰任何檔案
 *
 * 預設之funRemove、funAdd、funModify，其檔案操作失敗時拋出固定訊息之錯誤(不帶路徑、主鍵值與原錯誤訊息，原錯誤帶系統錯誤碼者另設於code)，該項列為失敗、下輪重試；
 * 讀取下載檔失敗時該項同樣列為失敗(錯誤為Node原生錯誤)
 *
 * 預設之funAdd與funModify以parseData解析下載檔，內容殘缺(傳輸中斷之殘檔等)時parseData拋出checkData之固定詞彙訊息(不含內容)，該項列為失敗(其餘項照常處理)：
 * 不寫出任何結果、不動既有結果、不進fdDwCurrent、不搬入fdDwStorage，下輪重試；遠端檔案長期殘缺者每輪回報失敗。
 * 自訂funAdd與funModify若呼叫parseData，遇殘缺內容時亦同；要略過殘缺檔案而不列為失敗者，須自行try-catch或先以checkData檢測
 *
 * 任務紀錄資料夾(fdTaskCpSrc、fdTaskCpActualSrc)無法建立或使用時(如該位置為檔案、其紀錄檔fpHash.json位置為資料夾)，本函數回傳之Promise於建構時即reject固定訊息'invalid fdTaskCpSrc: can not be created or used as a folder'(或fdTaskCpActualSrc之同形訊息，不帶路徑)，不進行任何下載與處理(w-data-scheduler 1.0.80起)
 *
 * @param {String} st 輸入設定FTP連線資訊物件
 * @param {String} [st.transportation='FTP'] 輸入傳輸協定字串，可選'FTP'、'SFTP'，預設'FTP'
 * @param {String} [st.hostname=''] 輸入hostname字串，預設''
 * @param {Integer} [st.port=21|22] 輸入port正整數，當transportation='FTP'預設21，當transportation='SFTP'預設22
 * @param {String} [st.username=''] 輸入帳號字串，預設''
 * @param {String} [st.password=''] 輸入密碼字串，預設''
 * @param {String} [st.fdIni='./'] 輸入同步資料夾字串，預設'./'
 * @param {Object} [opt={}] 輸入設定物件，預設{}；未列於下方之鍵(含已移除之fdResultTemp)忽略，不建立亦不清空其指向之資料夾
 * @param {String} [opt.fdTagRemove='./_tagRemove'] 輸入暫存標記為刪除數據資料夾字串，預設'./_tagRemove'
 * @param {String} [opt.fdDwStorageTemp='./_dwStorageTemp'] 輸入最新下載檔案存放資料夾字串，預設'./_dwStorageTemp'
 * @param {String} [opt.fdDwStorage='./_dwStorage'] 輸入合併儲存檔案資料夾字串，預設'./_dwStorage'
 * @param {String} [opt.fdDwAttime='./_dwAttime'] 輸入當前下載供比對hash用之數據資料夾字串，預設'./_dwAttime'
 * @param {String} [opt.fdDwCurrent='./_dwCurrent'] 輸入已下載供比對hash用之數據資料夾字串，預設'./_dwCurrent'
 * @param {String} [opt.fdResult='./_result'] 輸入已下載數據所連動生成數據資料夾字串，預設'./_result'
 * @param {String} [opt.fdTaskCpActualSrc='./_taskCpActualSrc'] 輸入任務狀態之來源端完整資料夾字串，預設'./_taskCpActualSrc'
 * @param {String} [opt.fdTaskCpSrc='./_taskCpSrc'] 輸入任務狀態之來源端資料夾字串，預設'./_taskCpSrc'
 * @param {Function} [opt.funDownload=null] 輸入當前下載數據hash之函數，回傳資料陣列，未給予時使用w-dwdata-ftp之預設下載函數，預設null
 * @param {Function} [opt.funGetCurrent=null] 輸入已下載數據hash之函數，回傳資料陣列，未給予時使用w-dwdata-ftp之預設函數，預設null
 * @param {Function} [opt.funAdd=null] 輸入當有新資料時，需要連動處理之函數，須可重複執行，未給予時解析fdDwStorageTemp內之下載檔，以原子方式寫出`<解析後id>.json`至`fdResult/<id>`後移除該資料夾內之其他項目，預設null
 * @param {Function} [opt.funModify=null] 輸入當有資料需更新時，需要連動處理之函數，須可重複執行，未給予時同funAdd之預設處理(寫入失敗時既有結果保留)，預設null
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，未給予時刪除`fdResult/<id>`資料夾(不存在視為已刪除，存在而非實體資料夾者列為失敗)，預設null
 * @param {Number} [opt.timeToleranceRemove=0] 輸入刪除任務之防抖時長，單位ms，預設0，代表不使用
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

    //fdTagRemove, 暫存標記為刪除數據資料夾
    let fdTagRemove = get(opt, 'fdTagRemove')
    if (!isestr(fdTagRemove)) {
        fdTagRemove = `./_tagRemove`
    }

    //fdDwStorageTemp, 最新下載檔案存放資料夾
    let fdDwStorageTemp = get(opt, 'fdDwStorageTemp')
    if (!isestr(fdDwStorageTemp)) {
        fdDwStorageTemp = `./_dwStorageTemp`
    }
    if (!fsIsFolder(fdDwStorageTemp)) {
        fsCreateFolder(fdDwStorageTemp)
    }

    //fdDwStorage, 合併儲存檔案資料夾
    let fdDwStorage = get(opt, 'fdDwStorage')
    if (!isestr(fdDwStorage)) {
        fdDwStorage = `./_dwStorage`
    }
    if (!fsIsFolder(fdDwStorage)) {
        fsCreateFolder(fdDwStorage)
    }

    //fdDwAttime
    let fdDwAttime = get(opt, 'fdDwAttime')
    if (!isestr(fdDwAttime)) {
        fdDwAttime = `./_dwAttime`
    }
    if (!fsIsFolder(fdDwAttime)) {
        fsCreateFolder(fdDwAttime)
    }

    //fdDwCurrent
    let fdDwCurrent = get(opt, 'fdDwCurrent')
    if (!isestr(fdDwCurrent)) {
        fdDwCurrent = `./_dwCurrent`
    }
    if (!fsIsFolder(fdDwCurrent)) {
        fsCreateFolder(fdDwCurrent)
    }

    //fdResult
    let fdResult = get(opt, 'fdResult')
    if (!isestr(fdResult)) {
        fdResult = './_result'
    }
    if (!fsIsFolder(fdResult)) {
        fsCreateFolder(fdResult)
    }

    //fdTaskCpActualSrc, 儲存完整任務狀態資料夾
    let fdTaskCpActualSrc = get(opt, 'fdTaskCpActualSrc')
    if (!isestr(fdTaskCpActualSrc)) {
        fdTaskCpActualSrc = `./_taskCpActualSrc`
    }
    if (!fsIsFolder(fdTaskCpActualSrc)) {
        fsCreateFolder(fdTaskCpActualSrc)
    }

    //fdTaskCpSrc
    let fdTaskCpSrc = get(opt, 'fdTaskCpSrc')
    if (!isestr(fdTaskCpSrc)) {
        fdTaskCpSrc = './_taskCpSrc'
    }
    if (!fsIsFolder(fdTaskCpSrc)) {
        fsCreateFolder(fdTaskCpSrc)
    }

    //srLog
    let srLog = get(opt, 'srLog', null)

    //useShowLog
    let useShowLog = get(opt, 'useShowLog')
    if (!isbol(useShowLog)) {
        useShowLog = true
    }

    //funDownload
    let funDownload = get(opt, 'funDownload')

    //funGetCurrent
    let funGetCurrent = get(opt, 'funGetCurrent')

    //funAdd
    let funAdd = get(opt, 'funAdd')

    //funModify
    let funModify = get(opt, 'funModify')

    //funRemove
    let funRemove = get(opt, 'funRemove')

    //timeToleranceRemove
    let timeToleranceRemove = get(opt, 'timeToleranceRemove')
    if (!isp0int(timeToleranceRemove)) {
        timeToleranceRemove = 0
    }
    timeToleranceRemove = cdbl(timeToleranceRemove)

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

    //removeOthers, 移除資料夾fd內名稱不為nameKeep之全部項目: 實體資料夾(wsemi之fsIsFolder)遞迴刪除, 檔案與連結只移除本身(不跟隨連結), 任一失敗即拋出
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

            if (chkFsResult(callFs(() => fsIsFolder(fp)), msg)) {
                chkFsResult(fsDeleteFolder(fp), msg)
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

        //fsCreateFolder, fd為連結或檔案時回傳error, 不寫入連結目標
        if (!fsIsFolder(fd)) {
            chkFsResult(fsCreateFolder(fd), 'failed to create result folder')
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

        //lstatSync, 取目標本身(不跟隨連結)判定是否存在: 不存在視為已刪除; 取不到狀態者判為刪除失敗(不以wsemi之fsExists判定: 其取不到狀態時回false)
        try {
            fs.lstatSync(fd)
        }
        catch (err) {
            if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
                return
            }
            chkFsResult({ error: err }, msg)
        }

        //check, 存在而非實體資料夾(檔案、符號連結、目錄連結含目標不存在者、掛載點型目錄連結)時不刪除亦不跟隨連結, 該項判為失敗
        if (!chkFsResult(callFs(() => fsIsFolder(fd)), msg)) {
            throw new Error(msg)
        }

        chkFsResult(fsDeleteFolder(fd), msg)

    }
    if (!isfun(funRemove)) {
        funRemove = funRemoveDef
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
