import path from 'path'
import { mock } from 'node:test'
import assert from 'assert'
import { registerHooks } from 'module'


//與w-dwdata-ftp之接縫(規則R-WT-01~03、R-WT-06): 以模組解析掛鉤把本套件(獨立模組實例)匯入之WDwdataFtp換成記錄用替身, 直接比對本套件轉傳之(st, opt),
//驗證:①檢測不通過時完全不呼叫WDwdataFtp(本套件自己之檢測, 不倚賴其依賴之同形檢測); ②有效輸入與預設值之轉傳值(路徑為呼叫當下之絕對路徑、timeToleranceRemove為數值、預設值、未列鍵之處置不變);
//③檢查之值即使用之值(opt每鍵只讀一次, 存取器其後回傳另值者以第一次所讀為準)
//替身只作用於以查詢字串區別之獨立模組實例, 不影響其他測試檔載入之真實WDwdataTweqmp
describe('passThrough', function() {

    let keysFd = ['fdTagRemove', 'fdDwStorageTemp', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']
    let defsFd = { fdTagRemove: './_tagRemove', fdDwStorageTemp: './_dwStorageTemp', fdDwStorage: './_dwStorage', fdDwAttime: './_dwAttime', fdDwCurrent: './_dwCurrent', fdResult: './_result', fdTaskCpActualSrc: './_taskCpActualSrc', fdTaskCpSrc: './_taskCpSrc' }
    let urlStub = new URL('./lib/stubWDwdataFtp.mjs', import.meta.url).href
    let WDwdataTweqmp = null
    let hook = null

    //absOf, 相對路徑f於呼叫當下所指之絕對路徑(R-WT-06): Windows為path.resolve之結果, 其他平台只接上工作目錄而不改其後之寫法
    let absOf = (f) => (process.platform === 'win32' ? path.resolve(f) : `${process.cwd()}/${f}`)

    //msgs, 固定訊息(V19, 不含輸入值)
    let msgEmpty = (name) => `invalid ${name}: must be a non-empty string`
    let msgBlank = (name) => `invalid ${name}: must be a non-blank string`
    let msgSeg = (name) => `invalid ${name}: must not contain a blank path segment`
    let msgNul = (name) => `invalid ${name}: must not contain a NUL character`
    let msgOdd = (name) => `invalid ${name}: must not contain a name that is reserved on Windows or ends with a dot or space`
    let msgChar = (name) => `invalid ${name}: must not contain a name with control characters or <>:"|?*`
    let msgCharUp = (name) => `invalid ${name}: must not contain a parent folder name with control characters or <>:"|?*`
    let msgOpt = 'invalid opt: must be a readable object'
    let msgTol = 'invalid opt.timeToleranceRemove: must be a non-negative safe integer'

    before(async function() {
        globalThis.__tweqmpStubCalls = []
        hook = registerHooks({
            resolve: (specifier, context, nextResolve) => {
                if (specifier === 'w-dwdata-ftp/src/WDwdataFtp.mjs' && typeof context.parentURL === 'string' && context.parentURL.includes('?stubFtp')) {
                    return { url: urlStub, shortCircuit: true }
                }
                return nextResolve(specifier, context)
            },
        })
        let mod = await import(`../src/WDwdataTweqmp.mjs?stubFtp=${Date.now()}`)
        WDwdataTweqmp = mod.default
    })

    after(function() {
        hook.deregister()
        delete globalThis.__tweqmpStubCalls
    })

    beforeEach(function() {
        globalThis.__tweqmpStubCalls.length = 0
    })

    //call, 呼叫本套件, 回傳{ msg, calls }: msg為reject之訊息(未reject為'resolved'), calls為替身被呼叫之紀錄(拷貝)
    let call = async(st, opt) => {
        globalThis.__tweqmpStubCalls.length = 0 //每次呼叫前清空紀錄(同一案內連續呼叫時不累積)
        let msg = 'resolved'
        try {
            await WDwdataTweqmp(st, opt)
        }
        catch (err) {
            msg = err instanceof Error ? err.message : 'not an Error'
        }
        return { msg, calls: globalThis.__tweqmpStubCalls.slice() }
    }

    it('替身確實取代WDwdataFtp: 合法呼叫時替身被呼叫恰1次, 且收到原樣之st', async function() {
        let st = { hostname: 'h' }
        let r = await call(st, {})
        assert.ok(r.msg === 'resolved' && r.calls.length === 1 && r.calls[0].st === st, '前提: 替身須被呼叫恰1次並收到原樣之st(否則本檔其餘案無鑑別力)')
    })

    //本套件自己之檢測: 不倚賴WDwdataFtp之同形檢測, 拒絕時WDwdataFtp完全不被呼叫
    for (let key of keysFd) {
        it(`opt.${key}給了而無效(空字串、非字串、純空白、路徑中有一段為純空白、含NUL、包裝String物件、存取器拋錯)即拒絕且不呼叫WDwdataFtp`, async function() {
            let outs = []
            for (let [title, bad] of [['空字串', ''], ['數字', 123], ['包裝String物件', Object('./x')], ['半形空格', '  '], ['定位字元', '\t'], ['全形空格', '\u{3000}'], ['空白之路徑段', './a/ /b'], ['含NUL', 'a\u0000b']]) {
                let r = await call({}, { [key]: bad })
                outs.push({ title, msg: r.msg, n: r.calls.length })
            }
            let optG = {}
            Object.defineProperty(optG, key, {
                enumerable: true,
                configurable: true,
                get: () => {
                    throw new Error('getter error')
                },
            })
            let rg = await call({}, optG)
            outs.push({ title: '存取器拋錯', msg: rg.msg, n: rg.calls.length })
            assert.strict.deepEqual(outs, [
                { title: '空字串', msg: msgEmpty(`opt.${key}`), n: 0 },
                { title: '數字', msg: msgEmpty(`opt.${key}`), n: 0 },
                { title: '包裝String物件', msg: msgEmpty(`opt.${key}`), n: 0 },
                { title: '半形空格', msg: msgBlank(`opt.${key}`), n: 0 },
                { title: '定位字元', msg: msgBlank(`opt.${key}`), n: 0 },
                { title: '全形空格', msg: msgBlank(`opt.${key}`), n: 0 },
                { title: '空白之路徑段', msg: msgSeg(`opt.${key}`), n: 0 },
                { title: '含NUL', msg: msgNul(`opt.${key}`), n: 0 },
                { title: '存取器拋錯', msg: msgEmpty(`opt.${key}`), n: 0 },
            ])
        })

        it(`opt.${key}之路徑中有一段為不能建立之名稱(以點或空白結尾、保留裝置名、含控制字元或<>:"|?*)即拒絕且不呼叫WDwdataFtp(僅Windows)`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //此類名稱於其他平台可建立
            }
            let outs = []
            for (let bad of ['./a.', './a ', './a./b', 'con', './a|b', './a\u0001', './a<b/c']) {
                let r = await call({}, { [key]: bad })
                outs.push([r.msg, r.calls.length])
            }
            let want = [msgOdd, msgOdd, msgOdd, msgOdd, msgChar, msgChar, msgCharUp].map((fn) => [fn(`opt.${key}`), 0])
            assert.strict.deepEqual(outs, want)
        })
    }

    it('timeToleranceRemove給了而無效即拒絕且不呼叫WDwdataFtp; opt非一般物件(陣列、類別實例、函數、字串、已撤銷之Proxy)即拒絕且不呼叫WDwdataFtp', async function() {
        let outs = []
        for (let bad of [Infinity, 'Infinity', 9007199254740992, '0x10', '1.0000000000000001', -1, 1.5, 'abc', '', NaN, true, {}, [5], Object(5)]) {
            let r = await call({}, { timeToleranceRemove: bad })
            outs.push([r.msg, r.calls.length])
        }
        let rp = Proxy.revocable({}, {})
        rp.revoke()
        for (let bad of [[], new (class A {})(), () => {}, 'x', 123, true, rp.proxy]) {
            let r = await call({}, bad)
            outs.push([r.msg, r.calls.length])
        }
        assert.strict.deepEqual(outs, [...Array(14).fill([msgTol, 0]), ...Array(7).fill([msgOpt, 0])])
    })

    it('有效輸入之轉傳值: 8個資料夾之絕對路徑原樣、相對路徑轉為呼叫當下之絕對路徑, timeToleranceRemove轉為數值(-0為0), 其餘鍵原樣, useExpandOnOldFiles為true, st原樣', async function() {
        let st = { hostname: 'h', port: 21 }
        let srLog = { info: () => {}, warn: () => {}, error: () => {} }
        let funs = { funDownload: async() => [], funGetCurrent: async() => [], funAdd: async() => {}, funModify: async() => {}, funRemove: async() => {} }
        let fds = {}
        let wants = {}
        let root = path.resolve('/').split(path.sep).join('/') //此平台之根(如'C:/'、'/'), 以'/'分隔: 若經path.resolve即改變寫法
        keysFd.forEach((k, i) => {
            fds[k] = i % 2 === 0 ? ` d d/./${k}` : `${root}x/../y/${k}` //名稱含空白而非純空白者(含首尾帶空白者)為有效路徑, 不修剪
            wants[k] = i % 2 === 0 ? absOf(fds[k]) : fds[k]
        })
        let outs = []
        for (let v of [60000, '60000', ' 60000 ', 2 ** 31, Number.MAX_SAFE_INTEGER, '9007199254740991', 0, -0, '0', '-0']) {
            let r = await call(st, { ...fds, ...funs, srLog, useShowLog: false, timeToleranceRemove: v })
            let o = r.calls[0].opt
            outs.push({
                msg: r.msg,
                n: r.calls.length,
                st: r.calls[0].st === st,
                fds: keysFd.map((k) => o[k]),
                tol: o.timeToleranceRemove,
                tolIsZero: Object.is(o.timeToleranceRemove, 0),
                same: ['funDownload', 'funGetCurrent', 'funAdd', 'funModify', 'funRemove', 'srLog'].map((k) => o[k] === (funs[k] || srLog)),
                useShowLog: o.useShowLog,
                expand: o.useExpandOnOldFiles,
            })
        }
        let want = (tol) => ({ msg: 'resolved', n: 1, st: true, fds: keysFd.map((k) => wants[k]), tol, tolIsZero: tol === 0, same: [true, true, true, true, true, true], useShowLog: false, expand: true })
        assert.strict.deepEqual(outs, [60000, 60000, 60000, 2 ** 31, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 0, 0, 0, 0].map(want))
    })

    it('未給與預設值之轉傳: 8個資料夾為預設路徑於呼叫當下之絕對路徑, timeToleranceRemove為0(非-0), srLog為null, useShowLog為true, 三個預設處理函數為函數, funDownload與funGetCurrent為undefined', async function() {
        let outs = []
        for (let opt of [undefined, null, {}, Object.fromEntries(keysFd.map((k) => [k, k.length % 2 === 0 ? null : undefined])), { timeToleranceRemove: null, srLog: undefined, useShowLog: undefined }]) {
            let r = await call({}, opt)
            let o = r.calls[0].opt
            outs.push({
                msg: r.msg,
                fds: Object.fromEntries(keysFd.map((k) => [k, o[k]])),
                tolIsZero: Object.is(o.timeToleranceRemove, 0),
                srLog: o.srLog,
                useShowLog: o.useShowLog,
                funs: [o.funAdd, o.funModify, o.funRemove].map((f) => typeof f),
                dl: [o.funDownload, o.funGetCurrent],
            })
        }
        let want = { msg: 'resolved', fds: Object.fromEntries(keysFd.map((k) => [k, absOf(defsFd[k])])), tolIsZero: true, srLog: null, useShowLog: true, funs: ['function', 'function', 'function'], dl: [undefined, undefined] }
        assert.strict.deepEqual(outs, Array(5).fill(want))
    })

    //本輪未列之opt鍵之處置不變: 非預期之輸入視為未給(funAdd、funModify、funRemove改用本套件之預設函數; useShowLog為true; srLog原值轉傳), funDownload與funGetCurrent原值轉傳(由w-dwdata-ftp判定)
    it('未列之opt鍵之處置不變: 非函數之funAdd、funModify、funRemove改用預設函數, 非布林之useShowLog為true, srLog、funDownload、funGetCurrent原值轉傳', async function() {
        let outs = []
        for (let bad of [123, 'x', {}, null, true]) {
            let r = await call({}, { funAdd: bad, funModify: bad, funRemove: bad, useShowLog: bad === true ? 'x' : bad, srLog: bad, funDownload: bad, funGetCurrent: bad })
            let o = r.calls[0].opt
            outs.push({
                funs: [o.funAdd, o.funModify, o.funRemove].map((f) => typeof f),
                useShowLog: o.useShowLog,
                srLog: o.srLog,
                dl: [o.funDownload, o.funGetCurrent],
            })
        }
        let want = (bad) => ({ funs: ['function', 'function', 'function'], useShowLog: true, srLog: bad, dl: [bad, bad] })
        assert.strict.deepEqual(outs, [123, 'x', {}, null, true].map(want))
    })

    //檢查之值即使用之值(V4丙: 每鍵只取一次): 存取器第一次回傳合格之值、其後回傳另值者, 轉傳之值為第一次所讀, 且每鍵恰讀1次
    it('opt每鍵只讀1次, 轉傳之值為檢測當下所讀(存取器其後回傳另值亦不採用); 本套件不讀opt上其他鍵', async function() {
        let nReads = {}
        let opt = {}
        let first = {}
        let allKeys = [...keysFd, 'timeToleranceRemove', 'srLog', 'useShowLog', 'funDownload', 'funGetCurrent', 'funAdd', 'funModify', 'funRemove']
        let fnA = async() => {}
        for (let k of allKeys) {
            nReads[k] = 0
            let vA = keysFd.includes(k) ? `./A/${k}` : (k === 'timeToleranceRemove' ? 1000 : (k === 'useShowLog' ? false : (k === 'srLog' ? { info: () => {} } : fnA)))
            let vB = keysFd.includes(k) ? `./B/${k}` : (k === 'timeToleranceRemove' ? 2000 : (k === 'useShowLog' ? true : (k === 'srLog' ? null : async() => {})))
            first[k] = vA
            Object.defineProperty(opt, k, {
                enumerable: true,
                configurable: true,
                get: () => {
                    nReads[k]++
                    return nReads[k] === 1 ? vA : vB
                },
            })
        }
        let r = await call({}, opt)
        let o = r.calls[0].opt
        assert.strict.deepEqual({
            msg: r.msg,
            reads: allKeys.map((k) => nReads[k]),
            fds: keysFd.map((k) => o[k] === absOf(first[k])),
            tol: o.timeToleranceRemove,
            useShowLog: o.useShowLog,
            srLog: o.srLog === first.srLog,
            funs: ['funDownload', 'funGetCurrent', 'funAdd', 'funModify', 'funRemove'].map((k) => o[k] === first[k]),
        }, {
            msg: 'resolved',
            reads: allKeys.map(() => 1),
            fds: keysFd.map(() => true),
            tol: 1000,
            useShowLog: false,
            srLog: true,
            funs: [true, true, true, true, true],
        })
    })

    //callDefs, 直接呼叫預設之三個處理函數(替身所收到者), 回傳各函數之錯誤訊息(未拋錯為'resolved')
    let callDefs = async(r, id) => {
        let outs = []
        for (let k of ['funRemove', 'funAdd', 'funModify']) {
            outs.push(await r.calls[0].opt[k]({ id }).then(() => 'resolved', (err) => err.message))
        }
        return outs
    }

    //R-ID-01: 新增與變更項由w-dwdata-builder先行擋下, 故預設funAdd與funModify自己之主鍵值判定於此直接呼叫驗證
    it('預設之funRemove、funAdd與funModify各自判定主鍵值為單一名稱, 不符者拋固定訊息(不回顯主鍵值)', async function() {
        let r = await call({}, { fdResult: './test/_tmp/passThrough/result', funDownload: async() => [] })
        let msg = 'invalid id: must be a single file or folder name'
        for (let id of ['', '.', '..', '../x', 'a\\b', 'x:y', 'e?5', 'CON', 'nul.txt', 'x.', 'y ', 'a\u0000b']) {
            assert.strict.deepEqual([id, await callDefs(r, id)], [id, [msg, msg, msg]])
        }
    })

    //R-ID-01: 組出之路徑須嚴格位於fdResult內; fdResult於呼叫當下定案, 惟取不到工作目錄者為原字串(R-WT-06), 其為磁碟機相對路徑者組出之路徑落在磁碟根目錄
    it('取不到工作目錄而fdResult仍為磁碟機相對路徑時, 預設之funRemove、funAdd與funModify皆拋固定訊息而不碰磁碟根目錄(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //磁碟機相對路徑僅Windows有
        }
        let drive = path.resolve('/').slice(0, 2) //如'C:'

        //path.resolve拋錯只涵蓋同步執行之部分: 本套件於呼叫WDwdataFtp(此處為替身)之前無等待
        let m = mock.method(path, 'resolve', () => {
            throw new Error('mock cwd')
        })
        let p = null
        try {
            p = call({}, { fdResult: drive, funDownload: async() => [] })
        }
        finally {
            m.mock.restore()
        }
        let r = await p
        assert.strict.deepEqual([r.msg, r.calls.length, r.calls[0].opt.fdResult], ['resolved', 1, drive]) //前提: 未能定案而交回原字串

        let msg = 'invalid id: result folder must be inside fdResult'
        assert.strict.deepEqual(await callDefs(r, `tweqmp-passThrough-${process.pid}`), [msg, msg, msg])
    })

})
