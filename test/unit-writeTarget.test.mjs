import fs from 'fs'
import path from 'path'
import assert from 'assert'
import WDwdataTweqmp from '../src/WDwdataTweqmp.mjs'
import fakeFtpServer from './lib/fakeFtpServer.mjs'
import genEqContent from './lib/genEqContent.mjs'


//寫入、清空或刪除目標之路徑opt與刪除任務之防抖時長(規則R-WT; dspec輸入參數之檢測機制 §4 K3「寫入或刪除目標之路徑opt比照」):
//決定寫入、清空或刪除之目標夾之路徑鍵給了而無效(非字串、空字串、純空白、含NUL、讀取拋錯, Windows另含不能建立之名稱)即拒絕(固定訊息、V19、不回顯, 先於任何建夾、清空或寫檔), null與undefined視為未給而用預設;
//timeToleranceRemove影響刪除任務, 亦為K3例外: 給了而無效即拒, 未給為0; opt本身給了而非一般物件(陣列、函數、字串、類別實例、已撤銷之Proxy等)即拒(V4, 本函數讀嚴格鍵)
//本檔將行程之工作目錄切到沙盒內之cwd夾(預設資料夾落於其內, 結束時還原並刪除), 以其目錄樹之前後比對驗證「未動任何預設夾」
describe('writeTarget', function() {

    let root = path.resolve('test/_tmp/writeTarget').split(path.sep).join('/')
    let dirCwd = `${root}/cwd`
    let cwdOri = process.cwd()

    //WDwdataFtp之預設資料夾與w-ftp之預設下載暫存區(皆相對於cwd)
    let namesDef = ['_tagRemove', '_dwStorageTemp', '_dwStorage', '_dwAttime', '_dwCurrent', '_result', '_taskCpActualSrc', '_taskCpSrc', '_wftpDownloadTemp']

    //keysFd, 本套件之8個資料夾opt鍵, 皆為寫入(含清空、刪除)目標
    let keysFd = ['fdTagRemove', 'fdDwStorageTemp', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']

    //msgs, 固定訊息(V19, 不含輸入值), 同wsemi之路徑檢查
    let msgEmpty = (name) => `invalid ${name}: must be a non-empty string`
    let msgBlank = (name) => `invalid ${name}: must be a non-blank string`
    let msgSeg = (name) => `invalid ${name}: must not contain a blank path segment`
    let msgNul = (name) => `invalid ${name}: must not contain a NUL character`
    let msgOdd = (name) => `invalid ${name}: must not contain a name that is reserved on Windows or ends with a dot or space`
    let msgChar = (name) => `invalid ${name}: must not contain a name with control characters or <>:"|?*`
    let msgOpt = 'invalid opt: must be a readable object'
    let msgTol = 'invalid opt.timeToleranceRemove: must be a non-negative safe integer'

    //badValues, 給了而無效之代表值: [標題, 值, 訊息函數]
    let badValues = [
        ['空字串', '', msgEmpty],
        ['非字串(數字)', 123, msgEmpty],
        ['非字串(包裝String物件)', Object('./x'), msgEmpty], //Object(字串)即包裝String物件
        ['純空白(半形空格)', '  ', msgBlank], //經路徑解析為工作目錄下名稱為空白之資料夾
        ['純空白(全形空格)', '\u{3000}', msgBlank],
        ['路徑中有一段為純空白(半形空格)', 'a/ /b', msgSeg], //整串非空白而其中一段(上層資料夾之名稱)為空白
        ['路徑末段為純空白(全形空格)', 'a/\u{3000}', msgSeg],
        ['含NUL之字串', 'a\u0000b', msgNul],
    ]
    if (process.platform === 'win32') { //不能建立之名稱僅Windows拒(其他平台可建立)
        badValues.push(['保留裝置名', 'con', msgOdd], ['上層以點結尾', './a./b', msgOdd], ['末段含|', './a|b', msgChar])
    }

    //keeper, 兩清單皆有且相同之項, 使本次下載清單非空且該項不處理
    let keeper = { id: 'keeper', hash: 'k' }

    //emptyCwd, 清空cwd夾之內容(不刪夾本身, 其為行程之工作目錄)
    let emptyCwd = () => {
        for (let name of fs.readdirSync(dirCwd)) {
            fs.rmSync(`${dirCwd}/${name}`, { recursive: true, force: true })
        }
    }

    //seedCwd, 於cwd夾內放置各預設資料夾(各含一哨兵檔): 若有任何階段退回預設夾而清空、同步或寫入, 其目錄樹之比對即不同
    let seedCwd = () => {
        for (let name of namesDef) {
            fs.mkdirSync(`${dirCwd}/${name}`, { recursive: true })
            fs.writeFileSync(`${dirCwd}/${name}/keep.txt`, `keep-${name}`, 'utf8')
        }
    }

    //treeOf, 資料夾內全部項目(資料夾以尾端/標示)與檔案內容之排序清單
    let treeOf = (fd) => {
        return fs.readdirSync(fd, { recursive: true })
            .map((v) => v.split(path.sep).join('/'))
            .sort()
            .map((rel) => {
                let st = fs.statSync(`${fd}/${rel}`)
                return st.isFile() ? [rel, fs.readFileSync(`${fd}/${rel}`, 'utf8')] : [`${rel}/`, null]
            })
    }

    //same, 兩快照是否逐項相同
    let same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

    //getMsg, 取Error之訊息
    let getMsg = (err) => {
        return err instanceof Error ? err.message : 'not an Error'
    }

    //mkCalls, 本輪之下載函數(自給funDownload與funGetCurrent, 不連任何服務)與其被呼叫次數(拒絕時須為0)
    let mkCalls = () => {
        let calls = { dl: 0, cur: 0 }
        let funs = {
            useShowLog: false,
            funDownload: async() => {
                calls.dl++
                return [{ ...keeper }]
            },
            funGetCurrent: async() => {
                calls.cur++
                return [{ ...keeper }]
            },
        }
        return { calls, funs }
    }

    //optNxOf, 各資料夾鍵指向不存在之夾nx/<鍵>: 若於拒絕前已建夾, nx會存在
    let optNxOf = (nx) => {
        let o = {}
        for (let k of keysFd) {
            o[k] = `${nx}/${k}`
        }
        return o
    }

    //tryRun, 建構(WDwdataTweqmp為async函數)並等本輪結束; 建構被reject者回其訊息, 建構成功者等'end'(至多msWait)
    let tryRun = async(st, opt, msWait = 20000) => {
        let msg = 'resolved'
        let res = null
        try {
            let ev = await WDwdataTweqmp(st, opt)
            res = await new Promise((resolve) => {
                ev.on('end', resolve)
                setTimeout(() => resolve('timeout'), msWait).unref()
            })
        }
        catch (err) {
            msg = getMsg(err)
        }
        return { msg, res }
    }

    //stClosed, 指向關閉之埠: 預設下載函數連線被拒(數十毫秒內結束本輪), 供不自給funDownload之案使用
    let stClosed = { transportation: 'FTP', hostname: '127.0.0.1', port: 1, username: 'u', password: 'p', fdIni: '.' }

    before(function() {
        fs.mkdirSync(dirCwd, { recursive: true })
        process.chdir(dirCwd)
    })

    beforeEach(function() {
        emptyCwd()
    })

    after(function() {
        process.chdir(cwdOri)
        fs.rmSync(root, { recursive: true, force: true })
    })

    //規格(dspec §4 K3): 寫入或刪除目標之路徑opt給了而無效即拒(固定訊息、V19、不回顯, 先於任何寫入或清除)
    for (let key of keysFd) {

        it(`opt.${key}給了而無效(空字串、非字串、純空白、路徑中有一段為純空白、含NUL, Windows另含不能建立之名稱)即拒絕(固定訊息、不回顯), 先於任何建夾、清空、下載與寫檔, 未退回預設夾亦未建立名稱為空白之資料夾`, async function() {
            seedCwd()
            let nx = `${root}/${key}_nx`
            try {
                let optNx = optNxOf(nx)
                let snapCwd = treeOf(dirCwd)
                let outs = []
                for (let [title, bad] of badValues) {
                    let { calls, funs } = mkCalls()
                    let r = await tryRun({}, { ...optNx, ...funs, [key]: bad })
                    outs.push({
                        title,
                        msg: r.msg,
                        dl: calls.dl, //拒絕時不得進入下載
                        nxCreated: fs.existsSync(nx), //拒絕前不得建任何夾
                        cwdSame: same(treeOf(dirCwd), snapCwd), //預設夾與哨兵檔不動
                    })
                    emptyCwd()
                    seedCwd()
                    snapCwd = treeOf(dirCwd)
                    fs.rmSync(nx, { recursive: true, force: true })
                }
                assert.strict.deepEqual(outs, badValues.map(([title, bad, fn]) => ({
                    title,
                    msg: fn(`opt.${key}`),
                    dl: 0,
                    nxCreated: false,
                    cwdSame: true,
                })))
            }
            finally {
                fs.rmSync(nx, { recursive: true, force: true })
            }
        })

    }

    //規格(sgud/rule/rulebook.md之R-WT-01): 純空白之資料夾路徑屬給了而無效, 不建立亦不清空任何資料夾; 未拒時指向工作目錄下名稱為空白之資料夾, 作fdDwStorageTemp者於使用預設funDownload時每輪被清空
    //改前照值使用者只有fdDwStorageTemp、fdDwStorage、fdResult; 其餘5鍵原已由w-dwdata-builder以同一訊息拒絕, 但拒絕前已建立其他資料夾, 故各鍵另驗拒絕先於任何建夾(見上)
    for (let [title, blank] of [['半形空格', '  '], ['全形空格', '\u{3000}']]) {

        it(`純空白(${title})而工作目錄下已有同名之空白資料夾: 8個資料夾鍵皆拒絕, 不進入下載, 該夾之既有檔案不被清空或改動`, async function() {
            let nx = `${root}/blank_nx`
            try {
                let seedBlank = () => {
                    emptyCwd()
                    fs.mkdirSync(`${dirCwd}/${blank}`)
                    fs.writeFileSync(`${dirCwd}/${blank}/keep.txt`, 'keep-blank', 'utf8')
                }
                let want = [[`${blank}/`, null], [`${blank}/keep.txt`, 'keep-blank']]
                let outs = []
                for (let key of keysFd) {
                    seedBlank()
                    assert.strict.deepEqual(treeOf(dirCwd), want, '前提: 沙盒內須確有名稱為空白之資料夾')
                    let { calls, funs } = mkCalls()
                    let r = await tryRun({}, { ...optNxOf(nx), ...funs, [key]: blank })
                    outs.push({ key, msg: r.msg, dl: calls.dl, nxCreated: fs.existsSync(nx), tree: treeOf(dirCwd) })
                    fs.rmSync(nx, { recursive: true, force: true })
                }
                assert.strict.deepEqual(outs, keysFd.map((key) => ({ key, msg: msgBlank(`opt.${key}`), dl: 0, nxCreated: false, tree: want })))
            }
            finally {
                fs.rmSync(nx, { recursive: true, force: true })
            }
        })

    }

    it('資料夾鍵讀取拋錯(存取器)即拒絕(固定訊息、不含原錯誤), 先於任何建夾; 8鍵皆然', async function() {
        let nx = `${root}/getter_nx`
        try {
            let outs = []
            for (let key of keysFd) {
                let { calls, funs } = mkCalls()
                let opt = { ...optNxOf(nx), ...funs } //展開不觸發存取器(下一行才定義)
                Object.defineProperty(opt, key, {
                    enumerable: true,
                    configurable: true,
                    get: () => {
                        throw new Error('getter error')
                    },
                })
                let r = await tryRun({}, opt)
                outs.push({ key, msg: r.msg, dl: calls.dl, nxCreated: fs.existsSync(nx) })
                fs.rmSync(nx, { recursive: true, force: true })
            }
            assert.strict.deepEqual(outs, keysFd.map((key) => ({ key, msg: msgEmpty(`opt.${key}`), dl: 0, nxCreated: false })))
        }
        finally {
            fs.rmSync(nx, { recursive: true, force: true })
        }
    })

    it('資料夾鍵為null或undefined視為未給而用預設夾(其餘有效時照常運作, 預設夾落於cwd)', async function() {
        let opt = {}
        keysFd.forEach((k, i) => {
            opt[k] = i % 2 === 0 ? null : undefined //偶數位為null、奇數位為明示之undefined
        })
        let id = '310001-townshipInt-All.txt'
        let c = genEqContent({ time: '2022-01-01 16:00:00', base: 7 })
        let r = await tryRun({}, {
            ...opt,
            useShowLog: false,
            timeToleranceRemove: 60000, //防抖啟用: 刪除時於預設fdTagRemove寫標記檔, 使其預設位置可被觀察
            funDownload: async() => {
                fs.mkdirSync(`${dirCwd}/_dwStorageTemp`, { recursive: true })
                fs.writeFileSync(`${dirCwd}/_dwStorageTemp/${id}`, c, 'utf8')
                return [{ id, hash: 'h1' }]
            },
            funGetCurrent: async() => [{ id: 'ghost', hash: 'g' }], //ghost僅存於既有清單: 判定刪除
        })
        assert.strict.deepEqual({
            msg: r.msg,
            res: r.res,
            result: fs.readdirSync(`${dirCwd}/_result/${id}`),
            tag: fs.readdirSync(`${dirCwd}/_tagRemove`),
            dirs: fs.readdirSync(dirCwd).sort(), //8個資料夾鍵之預設位置皆落於cwd
        }, {
            msg: 'resolved',
            res: { success: { add: [id], modify: [], remove: ['ghost'] }, failed: [], msgCancel: '', compare: { numRemove: 1, numAdd: 1, numModify: 0, numSame: 0 } },
            result: ['20220102000000.json'],
            tag: ['ghost'],
            dirs: ['_dwAttime', '_dwCurrent', '_dwStorage', '_dwStorageTemp', '_result', '_tagRemove', '_taskCpActualSrc', '_taskCpSrc'],
        })
    })

    //opt本身(V4): 本函數讀嚴格鍵, 故opt給了而非一般物件即拒(其可能含這些鍵, 視為未給將靜默退回預設夾); 帶funDownload與funGetCurrent之載體使舊行為之案亦快速結束
    it('opt本身給了而非一般物件(陣列、類別實例、函數、字串、數字、布林)或不可讀(已撤銷之Proxy)即拒絕(固定訊息), 不改用預設夾、不下載', async function() {
        seedCwd()
        let rp = Proxy.revocable({}, {})
        rp.revoke()
        let { calls, funs } = mkCalls()
        let carry = (o) => Object.assign(o, funs) //載體帶自給之下載函數, 使舊行為(視為未給)之案亦不連線
        let bads = [
            ['陣列', carry([])],
            ['類別實例', carry(new (class A {})())],
            ['函數', carry(() => {})],
            ['字串', 'x'],
            ['數字', 123],
            ['布林', true],
            ['已撤銷之Proxy', rp.proxy],
        ]
        let snapCwd = treeOf(dirCwd)
        let outs = []
        for (let [title, bad] of bads) {
            calls.dl = 0
            let r = await tryRun(stClosed, bad, 8000)
            outs.push({ title, msg: r.msg, dl: calls.dl, cwdSame: same(treeOf(dirCwd), snapCwd) })
            emptyCwd()
            seedCwd()
            snapCwd = treeOf(dirCwd)
        }
        assert.strict.deepEqual(outs, bads.map(([title]) => ({ title, msg: msgOpt, dl: 0, cwdSame: true })))
    })

    it('opt未給(省略、undefined、null)視為未給: 建構不拒絕, 用預設夾(預設下載函數連線失敗而本輪取消)', async function() {
        let consoleLogOri = console.log
        console.log = () => {} //預設useShowLog為true, 本案不需其輸出
        try {
            let outs = []
            for (let args of [[stClosed], [stClosed, undefined], [stClosed, null]]) {
                let r = await tryRun(...args)
                outs.push({ msg: r.msg, msgCancel: r.res && r.res.msgCancel })
            }
            assert.strict.deepEqual(outs, [0, 1, 2].map(() => ({ msg: 'resolved', msgCancel: 'error at proc-callfun-download' })))
        }
        finally {
            console.log = consoleLogOri
        }
    })

    //st.fdDownloadTemp為w-ftp寫入下載暫存檔之資料夾(寫入目標), 由w-dwdata-ftp於入口檢測; 本套件不讀st, 但不得於其拒絕前先建夾
    //純空白、純空白之路徑段與不能建立之名稱是否拒收由w-dwdata-ftp之版本決定(其自身測試驗之), 不列入本套件之案
    for (let [title, bad, fn] of badValues.filter((v) => v[2] === msgEmpty || v[2] === msgNul)) {

        it(`st.fdDownloadTemp為${title}(使用預設下載函數)即拒絕, 先於本套件與其依賴之任何建夾與寫檔`, async function() {
            seedCwd()
            let nx = `${root}/dlTemp_nx_${badValues.findIndex((v) => v[0] === title)}`
            try {
                let snapCwd = treeOf(dirCwd)
                let r = await tryRun({ ...stClosed, fdDownloadTemp: bad }, { ...optNxOf(nx), useShowLog: false })
                assert.strict.deepEqual({
                    msg: r.msg,
                    nxCreated: fs.existsSync(nx),
                    cwdSame: same(treeOf(dirCwd), snapCwd),
                }, {
                    msg: fn('st.fdDownloadTemp'),
                    nxCreated: false,
                    cwdSame: true,
                })
            }
            finally {
                fs.rmSync(nx, { recursive: true, force: true })
            }
        })

    }

    //timeToleranceRemove: 影響刪除任務之K3例外, 給了而無效即拒(固定訊息、V19、不回顯, 先於任何檔案系統動作), 未給(undefined、null)為0, 有效值行為不變
    //觀察法(有效與未給): 防抖啟用時排程器於funRemove成功後寫刪除標記檔fdTagRemove/<id>, 該路徑為資料夾時寫入失敗, 該項列failed; 未啟用則不寫標記檔而成功
    let probeDebounce = async(tag, optExtra) => {
        let base = `${root}/tt_${tag}`
        let fds = {}
        for (let k of keysFd) {
            fds[k] = `${base}/${k}`
            fs.mkdirSync(fds[k], { recursive: true })
        }
        fs.mkdirSync(`${fds.fdTagRemove}/ghost`, { recursive: true }) //標記檔路徑被資料夾占用
        let ghost = { id: 'ghost', hash: 'g' }
        let r = await tryRun({}, {
            ...fds,
            useShowLog: false,
            funDownload: async() => [{ ...keeper }],
            funGetCurrent: async() => [{ ...keeper }, { ...ghost }], //ghost僅存於既有清單: 判定刪除
            ...optExtra,
        })
        fs.rmSync(base, { recursive: true, force: true })
        return { msg: r.msg, failed: r.res.failed.map((v) => `${v.mode}:${v.id}:${v.msg}`), success: r.res.success }
    }

    let okActive = { msg: 'resolved', failed: ['remove:ghost:failed to update task state'], success: { add: [], modify: [], remove: [] } } //防抖啟用: 標記檔路徑被資料夾占用, 任務狀態更新失敗
    let okOff = { msg: 'resolved', failed: [], success: { add: [], modify: [], remove: ['ghost'] } } //不防抖: 即時刪除成功

    //有效範圍為0至Number.MAX_SAFE_INTEGER(既有之非負整數範圍): 大於計時器上限(2147483647, 約24.8天)者仍有效, 不得因取用途'timer'而被拒或改為不防抖; 數字字串轉為數值; -0同0
    it('timeToleranceRemove: 有效(整數、數字字串、大於計時器上限之整數、安全整數上限)則啟用防抖, 0與-0則不防抖, 皆不拒絕', async function() {
        let goods = [[60000, okActive], ['60000', okActive], [' 60000 ', okActive], [2 ** 31, okActive], [30 * 86400 * 1000, okActive], [Number.MAX_SAFE_INTEGER, okActive], ['9007199254740991', okActive], [0, okOff], [-0, okOff]]
        let outs = []
        for (let [i, [v]] of goods.entries()) {
            outs.push(await probeDebounce(`ok${i}`, { timeToleranceRemove: v }))
        }
        assert.strict.deepEqual(outs, goods.map(([, r]) => r))
    })

    //給了而無效即拒: 含舊讀法(isp0int加cdbl)曾收而轉傳之Infinity、超出安全整數、十六進位與二進位字串、有損之數字字串(舊版等同永不到期或另值)
    it('timeToleranceRemove: 給了而無效(Infinity、超出安全整數、十六進位字串、有損之數字字串、負數、小數、非數字字串、空字串、NaN、布林、物件、陣列、包裝Number物件)即拒絕(固定訊息、不回顯), 先於任何建夾、下載與寫檔', async function() {
        seedCwd()
        let nx = `${root}/ttBad_nx` //各資料夾鍵指向不存在之夾: 若於拒絕前已建夾, 此夾會存在
        try {
            let bads = [
                ['Infinity', Infinity],
                ['字串Infinity', 'Infinity'],
                ['-Infinity', -Infinity],
                ['安全整數上限加1', 9007199254740992],
                ['2的60次方', 2 ** 60],
                ['1e21', 1e21],
                ['字串超出安全整數', '9007199254740993'],
                ['十六進位字串', '0x10'],
                ['二進位字串', '0b11'],
                ['有損之數字字串', '1.0000000000000001'],
                ['負數', -1],
                ['負數字串', '-1'],
                ['小數', 1.5],
                ['非數字字串', 'abc'],
                ['空字串', ''],
                ['NaN', NaN],
                ['布林', true],
                ['物件', {}],
                ['陣列', [5]],
                ['包裝Number物件', Object(5)], //Object(數字)即包裝Number物件
            ]
            let optNx = optNxOf(nx)
            let snapCwd = treeOf(dirCwd)
            let outs = []
            for (let [title, bad] of bads) {
                let { calls, funs } = mkCalls()
                let r = await tryRun({}, { ...optNx, ...funs, timeToleranceRemove: bad })
                outs.push({
                    title,
                    msg: r.msg,
                    dl: calls.dl,
                    nxCreated: fs.existsSync(nx),
                    cwdSame: same(treeOf(dirCwd), snapCwd), //預設夾與哨兵檔不動
                })
                fs.rmSync(nx, { recursive: true, force: true })
            }
            assert.strict.deepEqual(outs, bads.map(([title]) => ({ title, msg: msgTol, dl: 0, nxCreated: false, cwdSame: true })))
        }
        finally {
            fs.rmSync(nx, { recursive: true, force: true })
        }
    })

    //讀取拋錯(存取器)亦屬給了而無效; 須直接傳入帶存取器之opt(展開會先觸發存取器)
    it('timeToleranceRemove: 讀取拋錯(存取器)即拒絕(固定訊息、不含原錯誤), 先於任何建夾', async function() {
        let nx = `${root}/ttGetter_nx`
        try {
            let { calls, funs } = mkCalls()
            let opt = { ...optNxOf(nx), ...funs }
            Object.defineProperty(opt, 'timeToleranceRemove', {
                enumerable: true,
                configurable: true,
                get: () => {
                    throw new Error('getter error')
                },
            })
            let r = await tryRun({}, opt)
            assert.strict.deepEqual({ msg: r.msg, dl: calls.dl, nxCreated: fs.existsSync(nx) }, { msg: msgTol, dl: 0, nxCreated: false })
        }
        finally {
            fs.rmSync(nx, { recursive: true, force: true })
        }
    })

    it('timeToleranceRemove: 未給(省略、undefined、null)為0(不防抖)且不拒絕', async function() {
        let outs = []
        for (let [i, o] of [{}, { timeToleranceRemove: undefined }, { timeToleranceRemove: null }].entries()) {
            outs.push(await probeDebounce(`un${i}`, o))
        }
        assert.strict.deepEqual(outs, [okOff, okOff, okOff])
    })

    //本輪未列之opt鍵之處置不變(回歸守門): 讀取改經getOptReader後, 非函數之funDownload、funGetCurrent、funAdd、funModify、funRemove仍改用預設, 非布林之useShowLog仍為true, srLog未給仍照常
    it('未列之opt鍵之處置不變: 非函數之funDownload、funGetCurrent、funAdd、funModify、funRemove改用預設函數, 非布林之useShowLog視為true, srLog為undefined照常', async function() {
        let fdBase = `${root}/guard`
        let fds = {}
        for (let k of keysFd) {
            fds[k] = `${fdBase}/${k}`
        }
        let fn1 = '310001-townshipInt-All.txt'
        let fn2 = '310002-townshipInt-All.txt'
        let c1 = genEqContent({ time: '2021-12-31 16:00:00', base: 0 }) //id 20220101000000
        let c2 = genEqContent({ time: '2022-01-01 16:00:00', base: 10 }) //id 20220102000000
        let c2cut = c2.slice(0, c2.lastIndexOf(',PGV(EW)')) //傳輸中斷之殘檔: 預設funAdd以parseData拋錯, 該項列failed, 經useShowLog(預設true)輸出至console
        let fdSrv = `${fdBase}/srv`
        fs.mkdirSync(fdSrv, { recursive: true })
        fs.writeFileSync(`${fdSrv}/${fn1}`, c1, 'utf8')
        fs.writeFileSync(`${fdSrv}/${fn2}`, c2cut, 'utf8')
        let srv = await fakeFtpServer({ fdRoot: fdSrv })
        let msConsole = []
        let consoleLogOri = console.log
        console.log = (...args) => {
            msConsole.push(args)
        }
        try {
            let st = { transportation: 'FTP', hostname: '127.0.0.1', port: srv.port, username: 'u1', password: 'p1', fdIni: '.' }
            let r = await tryRun(st, { ...fds, funDownload: 123, funGetCurrent: 'x', funAdd: {}, funModify: 0, funRemove: true, srLog: undefined, useShowLog: 'x' })
            assert.strict.deepEqual({
                msg: r.msg,
                success: r.res.success,
                failed: r.res.failed.map((v) => `${v.mode}:${v.id}`),
                result: fs.readdirSync(`${fds.fdResult}/${fn1}`),
                shown: msConsole.length > 0, //useShowLog非布林視為預設true: 失敗項輸出至console
            }, {
                msg: 'resolved',
                success: { add: [fn1], modify: [], remove: [] },
                failed: [`add:${fn2}`],
                result: ['20220101000000.json'],
                shown: true,
            })
        }
        finally {
            console.log = consoleLogOri
            await srv.close()
            fs.rmSync(fdBase, { recursive: true, force: true })
        }
    })

    //funModify與funRemove之預設函數(非函數值改用預設)另以自給之下載清單驗: 既有項更新、僅存於既有清單之項刪除
    it('未列之opt鍵之處置不變: 非函數之funModify、funRemove改用預設函數(更新既有項、刪除僅存於既有清單之項)', async function() {
        let fdBase = `${root}/guard2`
        let fds = {}
        for (let k of keysFd) {
            fds[k] = `${fdBase}/${k}`
            fs.mkdirSync(fds[k], { recursive: true })
        }
        let idM = '310001-townshipInt-All.txt'
        let cOld = genEqContent({ time: '2021-12-31 16:00:00', base: 0 })
        let cNew = genEqContent({ time: '2022-01-01 16:00:00', base: 10 })
        fs.mkdirSync(`${fds.fdResult}/${idM}`, { recursive: true })
        fs.writeFileSync(`${fds.fdResult}/${idM}/old.json`, 'old', 'utf8')
        fs.mkdirSync(`${fds.fdResult}/ghost`, { recursive: true })
        fs.writeFileSync(`${fds.fdResult}/ghost/old.json`, 'old', 'utf8')
        try {
            let r = await tryRun({}, {
                ...fds,
                useShowLog: false,
                funModify: 'x',
                funRemove: 123,
                funDownload: async() => {
                    fs.writeFileSync(`${fds.fdDwStorageTemp}/${idM}`, cNew, 'utf8')
                    return [{ id: idM, hash: 'new' }]
                },
                funGetCurrent: async() => [{ id: idM, hash: 'old' }, { id: 'ghost', hash: 'g' }],
            })
            assert.strict.deepEqual({
                msg: r.msg,
                success: r.res.success,
                failed: r.res.failed,
                modified: fs.readdirSync(`${fds.fdResult}/${idM}`),
                ghostGone: !fs.existsSync(`${fds.fdResult}/ghost`),
            }, {
                msg: 'resolved',
                success: { add: [], modify: [idM], remove: ['ghost'] },
                failed: [],
                modified: ['20220102000000.json'],
                ghostGone: true,
            })
            assert.ok(cOld !== cNew, '前提: 新舊內容相異')
        }
        finally {
            fs.rmSync(fdBase, { recursive: true, force: true })
        }
    })

})
