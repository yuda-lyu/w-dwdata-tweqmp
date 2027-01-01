import fs from 'fs'
import path from 'path'
import util from 'util'
import crypto from 'crypto'
import { mock } from 'node:test'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert'
import WDwdataTweqmp from '../src/WDwdataTweqmp.mjs'
import parseData from '../src/parseData.mjs'
import fakeFtpServer from './lib/fakeFtpServer.mjs'
import genEqContent from './lib/genEqContent.mjs'
import { mkMountLink, isMountLink } from './lib/mountLink.mjs'


//規格(sgud/rule/rulebook.md之R-FSE): wsemi之檔案函數(fsCleanFolder、fsWriteTextAtomic等)失敗時回傳{ error }而不拋錯, 預設處理函數須檢查回傳, 有error即拋出固定訊息之錯誤(不帶路徑與原錯誤訊息, 原錯誤帶系統錯誤碼者帶出):
//1. 逐項函數(預設funRemove、funAdd、funModify)拋錯: 該項列failed、不進fdDwCurrent、不搬入fdDwStorage, 下輪重試, 排除原因後成功, 同輪其餘項照常處理
//2. 預設funAdd與funModify先原子寫入新結果, 成功後才移除結果資料夾內之其他項目; 寫入失敗(含寫到一半)時舊結果逐位元組不變; 寫成功後資料夾內只剩新結果
//3. 預設funRemove: 目標不存在視為已刪除; 實體資料夾則刪除; 存在而非實體資料夾(檔、符號連結、目錄連結含目標不存在者、掛載點型目錄連結)列failed且不跟隨連結刪除
//4. 選項fdResultTemp已移除: 傳入時忽略, 不建立亦不清空其指向之資料夾
//5. 掛載點型目錄連結(lstat為資料夾而實際位於他處, 僅Windows)依連結處理: 作為結果資料夾本身時列failed, 作為其內之項目時只移除連結本身
//6. 任務紀錄資料夾(fdTaskCpSrc、fdTaskCpActualSrc)無法建立或使用時(位置為檔案、紀錄檔位置為資料夾), 本套件之建構以固定訊息reject, 不建立事件流程(w-data-scheduler 1.0.80起於建構期拋出)
//7. 路徑之狀態無法判定(取狀態遭拒, 僅lstat或lstat與stat皆拒; 或lstat為資料夾而核對其實際位置所需之realpath、上層列舉遭拒)時, 該項列failed、帶code, 不刪除、不建立、不寫入; 刪除後須確認已無項目才算成功
//8. 使用預設funDownload時, 數據檔仍在fdDwStorage(或無法判定)之項不是被刪除之項: 不呼叫funRemove(預設與自訂皆同), 該項列failed; 清單讀取不完整亦不得刪掉舊項之結果
//各失敗原因以真實檔案系統狀況製造(目的位置被檔案或目錄連結占用); 難以決定性製造者(建立、刪除、寫入、改名被拒)以fs之替身對指定路徑拋出系統錯誤
//經本機假FTP伺服器走預設funDownload, port給0由系統指派; 不連外部服務
describe('fsError', function() {

    //fdRoot, 本檔測試資料夾
    let fdRoot = './test/_tmp/fsError'

    let fnA = '310001-townshipInt-All.txt'
    let fnB = '310002-townshipInt-All.txt'

    //各檔內容, 觀測時間(UTC+0)與解析後id(加8小時)相異, base使各檔測站值相異
    let cA1 = genEqContent({ time: '2021-12-31 16:00:00', base: 0 }) //id 20220101000000
    let cA2 = genEqContent({ time: '2022-01-05 16:00:00', base: 40 }) //id 20220106000000
    let cB1 = genEqContent({ time: '2022-01-01 16:00:00', base: 10 }) //id 20220102000000
    let cB2 = genEqContent({ time: '2022-01-06 16:00:00', base: 50 }) //id 20220107000000
    let cA1same = genEqContent({ time: '2021-12-31 16:00:00', base: 60 }) //與cA1同觀測時間(結果檔名相同)而內容相異

    //idGhost, 預設funRemove測試之刪除項目主鍵值(僅存於fdDwCurrent, 本次下載與fdDwStorage皆無)
    let idGhost = '300000-townshipInt-All.txt'

    //md5, 下載階段以檔案內容之md5作為hash
    let md5 = (c) => {
        return crypto.createHash('md5').update(c).digest('hex')
    }

    //getCur, fdDwCurrent內預期之hash數據(主鍵值對hash)
    let getCur = (kpc) => {
        return _.mapValues(kpc, (c) => md5(c))
    }

    //getRes, fdResult內預期之內容(相對路徑對檔案文字), kpc為數據檔名對數據檔內容
    let getRes = (kpc) => {
        let r = {}
        _.each(kpc, (c, fn) => {
            let eq = parseData(c)
            r[`${fn}/${eq.id}.json`] = JSON.stringify(eq)
        })
        return r
    }

    //walk, 不跟隨連結地走訪資料夾, 回傳相對路徑對檔案文字, 連結以'<link>'表示, 掛載點型目錄連結以'<mount>'表示
    let walk = (fd, rel = '', r = {}) => {
        for (let name of fs.readdirSync(`${fd}${rel}`).sort()) {
            let relSub = `${rel}/${name}`
            let st = fs.lstatSync(`${fd}${relSub}`)
            if (st.isSymbolicLink()) {
                r[relSub.slice(1)] = '<link>'
            }
            else if (st.isDirectory() && isMountLink(`${fd}${relSub}`)) {
                r[relSub.slice(1)] = '<mount>'
            }
            else if (st.isDirectory()) {
                walk(fd, relSub, r)
            }
            else {
                r[relSub.slice(1)] = fs.readFileSync(`${fd}${relSub}`, 'utf8')
            }
        }
        return r
    }

    //readCurrent, 讀取fdDwCurrent內各hash數據檔, 回傳主鍵值對hash
    let readCurrent = (fd) => {
        let r = {}
        _.each(walk(fd), (j) => {
            let o = JSON.parse(j)
            r[o.id] = o.hash
        })
        return r
    }

    //unlinkLinks, 逐一拆除資料夾內之連結(只移除連結本身), 清除資料夾前須先拆除以免穿過連結刪到目標
    let unlinkLinks = (fd) => {
        for (let name of fs.readdirSync(fd)) {
            let fp = `${fd}/${name}`
            let st = fs.lstatSync(fp)
            if (st.isSymbolicLink()) {
                fs.unlinkSync(fp)
            }
            else if (st.isDirectory() && isMountLink(fp)) {
                fs.rmdirSync(fp) //掛載點型目錄連結unlinkSync不能移除, 不遞迴之rmdirSync只移除連結本身
            }
            else if (st.isDirectory()) {
                unlinkLinks(fp)
            }
        }
    }

    let removeTree = (fd) => {
        if (fs.existsSync(fd)) {
            unlinkLinks(fd)
            fs.rmSync(fd, { recursive: true, force: true })
        }
    }

    //mkJunction, 建立目錄連結(Windows之junction不需權限; 其他平台為符號連結)
    let mkJunction = (target, fp) => {
        fs.symlinkSync(path.resolve(target), fp, 'junction')
    }

    //mkTarget, 建立連結目標資料夾, 內含1個須保持不變之檔案
    let mkTarget = (fd) => {
        fs.mkdirSync(fd, { recursive: true })
        fs.writeFileSync(`${fd}/keep.txt`, 'keep', 'utf8')
    }

    //mocks, servers, 本測試建立之fs替身與假FTP伺服器, 各測試結束後還原與關閉
    let mocks = []
    let servers = []

    //mockFail, 令fs[name](給obj時為obj[name])於第iArg個引數為路徑fp(或fp為函數時回傳true者)時拋出代碼code之錯誤(訊息帶路徑, 同Node原生錯誤), 其餘委託原函數; times為拋錯次數上限, skip為拋錯前先放行之符合次數, onHit(args, ori)於拋錯前呼叫
    let mockFail = (name, iArg, fp, code, opt = {}) => {
        let times = _.get(opt, 'times', Infinity)
        let skip = _.get(opt, 'skip', 0)
        let onHit = _.get(opt, 'onHit', () => {})
        let isTarget = _.isFunction(fp) ? fp : (a) => path.resolve(a) === path.resolve(fp)
        let obj = _.get(opt, 'obj', fs)
        let ori = obj[name]
        let hit = 0
        let m = mock.method(obj, name, function(...args) {
            if (hit < times && typeof args[iArg] === 'string' && isTarget(args[iArg])) {
                if (skip > 0) {
                    skip--
                    return ori.apply(this, args)
                }
                hit++
                onHit(args, ori)
                let err = new Error(`${code}: mock failure, ${name} '${args[iArg]}'`)
                err.code = code
                throw err
            }
            return ori.apply(this, args)
        })
        let o = {
            restore: () => m.mock.restore(),
            hit: () => hit,
        }
        mocks.push(o)
        return o
    }

    //isTmpOf, fsWriteTextAtomic寫入fpTar時之暫存檔路徑判定(與目標同資料夾, 名稱為'<目標檔名>.<後綴>.tmp')
    let isTmpOf = (fpTar) => {
        return (a) => path.resolve(a).startsWith(`${path.resolve(fpTar)}.`) && a.endsWith('.tmp')
    }

    //mockWriteHalf, 令寫入fpTar之暫存檔寫到一半後拋出代碼code之錯誤
    let mockWriteHalf = (fpTar, code) => {
        return mockFail('writeFileSync', 0, isTmpOf(fpTar), code, {
            onHit: (args, ori) => {
                let c = String(args[1])
                ori.call(fs, args[0], c.slice(0, Math.floor(c.length / 2)), 'utf8')
            },
        })
    }

    //relOf, 數據檔內容經預設處理寫出之結果相對路徑
    let relOf = (fn, c) => {
        return Object.keys(getRes({ [fn]: c }))[0]
    }

    //initEnv, 各測試使用獨立資料夾與假FTP伺服器
    let initEnv = async(tag) => {
        let base = `${fdRoot}/${tag}`
        removeTree(base)
        let fdSrv = `${base}/srv`
        fs.mkdirSync(fdSrv, { recursive: true })
        let fds = {}
        _.each(['fdTagRemove', 'fdDwStorageTemp', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => {
            fds[k] = `${base}/${k}`
            fs.mkdirSync(fds[k], { recursive: true })
        })
        let srv = await fakeFtpServer({ fdRoot: fdSrv })
        servers.push(srv)
        let st = {
            transportation: 'FTP',
            hostname: '127.0.0.1',
            port: srv.port,
            username: 'u1',
            password: 'p1',
            fdIni: '.',
        }
        return { base, fdSrv, fds, st }
    }

    //setSrv, 設定假FTP伺服器上待下載之檔案(檔名對內容)
    let setSrv = (env, kpc) => {
        fs.rmSync(env.fdSrv, { recursive: true, force: true })
        fs.mkdirSync(env.fdSrv, { recursive: true })
        _.each(kpc, (c, fn) => {
            fs.writeFileSync(`${env.fdSrv}/${fn}`, c, 'utf8')
        })
    }

    //run, 執行一輪偵測, 回傳本輪結果、非info之紀錄與取消紀錄、結束後之fdDwCurrent、fdResult與fdDwStorage內容
    let run = async(env, opt = {}, onChange = () => {}) => {
        let pm = w.genPm()
        let evs = []
        let ev = await WDwdataTweqmp(env.st, {
            ...env.fds,
            useShowLog: false,
            ...opt,
        })
        ev.on('change', (msg) => {
            onChange(msg)
            if (msg.type !== 'info' || msg.event.startsWith('cancel-stage')) {
                evs.push({ ...msg })
            }
        })
        ev.on('end', (res) => {
            pm.resolve({
                res,
                evs,
                current: readCurrent(env.fds.fdDwCurrent),
                result: walk(env.fds.fdResult),
                storage: walk(env.fds.fdDwStorage),
            })
        })
        return pm
    }

    //onStart, 於指定事件之指定項目開始處理時(對應之預設函數呼叫前)呼叫fn
    let onStart = (event, id, fn) => {
        return (msg) => {
            if (msg.event === event && msg.id === id && msg.msg === 'start...') {
                fn()
            }
        }
    }

    //runCapture, 以useShowLog為true執行一輪, 另回傳排程器輸出至console之錯誤物件
    let runCapture = async(env, opt = {}, onChange = () => {}) => {
        let ms = []
        let consoleLogOri = console.log
        console.log = (...args) => {
            ms.push(args[0])
        }
        try {
            let r = await run(env, { ...opt, useShowLog: true }, onChange)
            r.errs = ms.filter((v) => v instanceof Error)
            return r
        }
        finally {
            console.log = consoleLogOri
        }
    }

    //pickErr, 取錯誤物件之訊息、代碼、cause(不得附原錯誤)與可列舉之自有屬性名
    let pickErr = (err) => {
        return { msg: err.message, code: err.code, cause: err.cause, keys: Object.keys(err) }
    }

    //evNames, 各逐項模式之事件名與排程器固定詞彙
    let evNames = {
        add: { event: 'proc-add-callfun-add', msgFail: 'funAdd failed' },
        modify: { event: 'proc-diff-callfun-modify', msgFail: 'funModify failed' },
        remove: { event: 'proc-remove-callfun-remove', msgFail: 'funRemove failed' },
    }

    //failedOf, 本輪結果之failed預期內容
    let failedOf = (mode, id) => {
        return [{ id, mode, event: evNames[mode].event, msg: evNames[mode].msgFail }]
    }

    //evsItemFail, 單項失敗時預期之紀錄: 該項之error紀錄(訊息為固定詞彙; code為造成該失敗之系統錯誤碼, 未給即原錯誤無代碼而紀錄不得有code欄位)與1筆warn彙總紀錄(不帶code)
    let evsItemFail = (mode, id, msg, code) => {
        return [
            { type: 'error', event: evNames[mode].event, id, ...(code === undefined ? {} : { code }), msg },
            { type: 'warn', event: 'fail-items-stage-main', numFail: 1, items: failedOf(mode, id), msg: 'some items failed' },
        ]
    }

    //resOf, 本輪結果預期內容; compare為比對所得之筆數: 新增、變更、刪除各為本案所列成功與失敗項之合計, same為未變更之筆數(由各案明給), 未完成比對而取消之輪為null
    let resOf = ({ add = [], modify = [], remove = [], failed = [], msgCancel = '', same = 0 } = {}) => {
        let num = (mode, ids) => ids.length + failed.filter((v) => v.mode === mode).length
        let compare = msgCancel === '' ? { numRemove: num('remove', remove), numAdd: num('add', add), numModify: num('modify', modify), numSame: same } : null
        return { success: { add, modify, remove }, failed, msgCancel, compare }
    }

    afterEach(async function() {
        _.each(mocks.splice(0), (m) => {
            m.restore()
        })
        for (let srv of servers.splice(0)) {
            await srv.close()
        }
    })

    after(function() {
        removeTree(fdRoot)
    })

    //funAdd

    it('test fsError: 預設funAdd之結果資料夾位置被檔案占用時, 該項列failed且不進fdDwCurrent, 同輪其餘項照常, 排除後下輪成功', async function() {
        let env = await initEnv('addFile')
        setSrv(env, { [fnA]: cA1, [fnB]: cB1 })
        fs.writeFileSync(`${env.fds.fdResult}/${fnB}`, 'occupied', 'utf8')

        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA], failed: failedOf('add', fnB) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnB, 'failed to create result folder'))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.result, { ...getRes({ [fnA]: cA1 }), [fnB]: 'occupied' })
        assert.strict.deepEqual(r1.storage, { [fnA]: cA1 })

        fs.rmSync(`${env.fds.fdResult}/${fnB}`)
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnB], same: 1 }))
        assert.strict.deepEqual(r2.evs, [])
        assert.strict.deepEqual(r2.current, getCur({ [fnA]: cA1, [fnB]: cB1 }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1, [fnB]: cB1 }))
    })

    it('test fsError: 預設funAdd之結果資料夾位置為目錄連結時, 該項列failed且不經連結寫入目標, 排除後下輪成功', async function() {
        let env = await initEnv('addLink')
        setSrv(env, { [fnA]: cA1 })
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        mkJunction(fdTgt, `${env.fds.fdResult}/${fnA}`)

        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to create result folder'))
        assert.strict.deepEqual(r1.current, {})
        assert.strict.deepEqual(r1.result, { [fnA]: '<link>' })
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })

        fs.unlinkSync(`${env.fds.fdResult}/${fnA}`)
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1 }))
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
    })

    it('test fsError: 預設funAdd僅建立結果資料夾失敗(一次性EPERM)時, 該項列failed, 錯誤帶code而不帶路徑與原訊息', async function() {
        let env = await initEnv('addCreate')
        setSrv(env, { [fnA]: cA1 })
        let m = mockFail('mkdirSync', 0, `${env.fds.fdResult}/${fnA}`, 'EPERM', { times: 1 })

        let r1 = await runCapture(env)
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to create result folder', 'EPERM'))
        assert.strict.deepEqual(r1.current, {})
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to create result folder', code: 'EPERM', cause: undefined, keys: ['code'] }])
        let s = util.inspect(r1.errs[0])
        assert.ok(!s.includes('mock failure') && !s.includes('_tmp') && !s.includes(fnA), '錯誤物件不得帶原錯誤訊息、路徑或主鍵值')

        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1 }))
    })

    it('test fsError: 預設funAdd寫成功而移除殘留舊檔失敗時, 該項列failed, 排除後下輪成功且只剩新結果', async function() {
        let env = await initEnv('addRemoveOld')
        setSrv(env, { [fnA]: cA1 })
        fs.mkdirSync(`${env.fds.fdResult}/${fnA}`)
        fs.writeFileSync(`${env.fds.fdResult}/${fnA}/stale.json`, 'stale', 'utf8')
        let m = mockFail('unlinkSync', 0, `${env.fds.fdResult}/${fnA}/stale.json`, 'EPERM')

        let r1 = await runCapture(env)
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to remove old result files', 'EPERM'))
        assert.strict.deepEqual(r1.current, {})
        //新結果已寫入(先寫後清), 殘留檔仍在
        assert.strict.deepEqual(r1.result, { [`${fnA}/stale.json`]: 'stale', ...getRes({ [fnA]: cA1 }) })
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to remove old result files', code: 'EPERM', cause: undefined, keys: ['code'] }])

        m.restore()
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1 }))
    })

    it('test fsError: 預設funAdd移除舊項目之各步驟(列舉、取得型別、刪除子資料夾)失敗時, 該項列failed, 排除後下輪成功', async function() {
        let cases = [
            { tag: 'removeList', name: 'readdirSync', rel: '' },
            { tag: 'removeType', name: 'lstatSync', rel: '/sub' },
            { tag: 'removeSub', name: 'rmSync', rel: '/sub' },
        ]
        for (let c of cases) {
            let env = await initEnv(c.tag)
            setSrv(env, { [fnA]: cA1 })
            let fd = `${env.fds.fdResult}/${fnA}`
            fs.mkdirSync(`${fd}/sub`, { recursive: true })
            fs.writeFileSync(`${fd}/sub/x.txt`, 'x', 'utf8')
            //僅第1次呼叫拋錯, 其後測試讀取結果資料夾之呼叫照常
            let m = mockFail(c.name, 0, `${fd}${c.rel}`, 'EPERM', { times: 1 })

            let r1 = await runCapture(env)
            assert.strict.deepEqual([c.tag, m.hit()], [c.tag, 1])
            assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
            assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to remove old result files', 'EPERM'))
            assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to remove old result files', code: 'EPERM', cause: undefined, keys: ['code'] }])
            m.restore()

            let r2 = await run(env)
            assert.strict.deepEqual(r2.res, resOf({ add: [fnA] }))
            assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1 }))
        }
    })

    it('test fsError: 預設funAdd寫入結果失敗(寫到一半)時, 該項列failed, 不留半份檔與暫存檔, 下輪成功', async function() {
        let env = await initEnv('addWrite')
        setSrv(env, { [fnA]: cA1 })
        fs.mkdirSync(`${env.fds.fdResult}/${fnA}`)
        fs.writeFileSync(`${env.fds.fdResult}/${fnA}/19990101000000.json`, 'old', 'utf8')
        let m = mockWriteHalf(`${env.fds.fdResult}/${relOf(fnA, cA1)}`, 'ENOSPC')

        let r1 = await runCapture(env)
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to write result file', 'ENOSPC'))
        assert.strict.deepEqual(r1.current, {})
        assert.strict.deepEqual(r1.storage, {})
        assert.strict.deepEqual(r1.result, { [`${fnA}/19990101000000.json`]: 'old' })
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to write result file', code: 'ENOSPC', cause: undefined, keys: ['code'] }])

        m.restore()
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1 }))
    })

    it('test fsError: 預設funAdd寫成功後, 結果資料夾內只剩新結果(舊檔、殘留暫存檔、子資料夾與目錄連結皆移除, 連結目標不變)', async function() {
        let env = await initEnv('addResidue')
        setSrv(env, { [fnA]: cA1 })
        let fd = `${env.fds.fdResult}/${fnA}`
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(`${fd}/sub/x.txt`, 'x', 'utf8')
        fs.writeFileSync(`${fd}/19990101000000.json`, 'old', 'utf8')
        fs.writeFileSync(`${fd}/20220101000000.json.1-abc-wxyz.tmp`, 'half', 'utf8')
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        mkJunction(fdTgt, `${fd}/lnk`)

        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1 }))
        assert.strict.deepEqual(fs.readdirSync(fd), [path.basename(relOf(fnA, cA1))])
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
    })

    it('test fsError: 預設funAdd之來源檔(fdDwStorageTemp內新下載檔)不存在時, 該項列failed且不寫出結果, 下輪成功', async function() {
        let env = await initEnv('addSrc')
        setSrv(env, { [fnA]: cA1, [fnB]: cB1 })

        let r1 = await run(env, {}, onStart('proc-add-callfun-add', fnB, () => {
            fs.rmSync(`${env.fds.fdDwStorageTemp}/${fnB}`)
        }))
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA], failed: failedOf('add', fnB) }))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.storage, { [fnA]: cA1 })

        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnB], same: 1 }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1, [fnB]: cB1 }))
    })

    //funModify

    it('test fsError: 預設funModify寫入新結果失敗(寫到一半)時, 該項列failed且舊結果逐位元組不變, 同輪其餘項照常, 下輪成功且只剩新結果', async function() {
        let env = await initEnv('modifyWrite')
        setSrv(env, { [fnA]: cA1, [fnB]: cB1 })
        await run(env)
        let fpOld = `${env.fds.fdResult}/${relOf(fnA, cA1)}`
        let bufOld = fs.readFileSync(fpOld)

        setSrv(env, { [fnA]: cA2, [fnB]: cB2 })
        let m = mockWriteHalf(`${env.fds.fdResult}/${relOf(fnA, cA2)}`, 'ENOSPC')
        let r1 = await runCapture(env)
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ modify: [fnB], failed: failedOf('modify', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', fnA, 'failed to write result file', 'ENOSPC'))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1, [fnB]: cB2 }))
        assert.strict.deepEqual(r1.storage, { [fnA]: cA1, [fnB]: cB2 })
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1, [fnB]: cB2 })) //不留半份檔與暫存檔
        assert.ok(fs.readFileSync(fpOld).equals(bufOld), '舊結果須逐位元組不變')
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to write result file', code: 'ENOSPC', cause: undefined, keys: ['code'] }])

        m.restore()
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA], same: 1 }))
        assert.strict.deepEqual(r2.current, getCur({ [fnA]: cA2, [fnB]: cB2 }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2, [fnB]: cB2 }))
    })

    it('test fsError: 預設funModify之新結果與舊結果同檔名而寫入失敗時, 舊結果逐位元組不變, 下輪成功取代', async function() {
        let env = await initEnv('modifyWriteSame')
        setSrv(env, { [fnA]: cA1 })
        await run(env)
        let rel = relOf(fnA, cA1)
        assert.strict.deepEqual(relOf(fnA, cA1same), rel)
        let fpOld = `${env.fds.fdResult}/${rel}`
        let bufOld = fs.readFileSync(fpOld)

        setSrv(env, { [fnA]: cA1same })
        let m = mockWriteHalf(fpOld, 'ENOSPC')
        let r1 = await run(env)
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', fnA) }))
        assert.ok(fs.readFileSync(fpOld).equals(bufOld), '舊結果須逐位元組不變')
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))

        m.restore()
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1same }))
    })

    it('test fsError: 預設funModify改名取代目標失敗(持續EBUSY)時, 該項列failed且舊結果保留, 不留暫存檔, 下輪成功', async function() {
        let env = await initEnv('modifyRename')
        setSrv(env, { [fnA]: cA1 })
        await run(env)

        setSrv(env, { [fnA]: cA2 })
        let m = mockFail('renameSync', 1, `${env.fds.fdResult}/${relOf(fnA, cA2)}`, 'EBUSY')
        let r1 = await runCapture(env)
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', fnA, 'failed to write result file', 'EBUSY'))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to write result file', code: 'EBUSY', cause: undefined, keys: ['code'] }])

        m.restore()
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2 }))
    })

    it('test fsError: 預設funModify成功時只剩新結果', async function() {
        let env = await initEnv('modifyReplace')
        setSrv(env, { [fnA]: cA1 })
        await run(env)

        setSrv(env, { [fnA]: cA2 })
        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA2 }))
    })

    it('test fsError: 預設funModify於舊結果資料夾不存在時照常處理成功', async function() {
        let env = await initEnv('modifyNoOld')
        setSrv(env, { [fnA]: cA1 })
        await run(env)
        fs.rmSync(`${env.fds.fdResult}/${fnA}`, { recursive: true })

        setSrv(env, { [fnA]: cA2 })
        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA2 }))
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA2 }))
    })

    it('test fsError: 預設funModify僅建立結果資料夾失敗時, 該項列failed, 下輪成功', async function() {
        let env = await initEnv('modifyCreate')
        setSrv(env, { [fnA]: cA1 })
        await run(env)
        fs.rmSync(`${env.fds.fdResult}/${fnA}`, { recursive: true })

        setSrv(env, { [fnA]: cA2 })
        let m = mockFail('mkdirSync', 0, `${env.fds.fdResult}/${fnA}`, 'EPERM', { times: 1 })
        let r1 = await run(env)
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', fnA, 'failed to create result folder', 'EPERM'))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))

        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2 }))
    })

    it('test fsError: 預設funModify寫成功而移除舊結果失敗時, 該項列failed且新舊並存, 排除後下輪成功且只剩新結果', async function() {
        let env = await initEnv('modifyRemoveOld')
        setSrv(env, { [fnA]: cA1 })
        await run(env)

        setSrv(env, { [fnA]: cA2 })
        let m = mockFail('unlinkSync', 0, `${env.fds.fdResult}/${relOf(fnA, cA1)}`, 'EBUSY')
        let r1 = await runCapture(env)
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', fnA, 'failed to remove old result files', 'EBUSY'))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.result, { ...getRes({ [fnA]: cA1 }), ...getRes({ [fnA]: cA2 }) })
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to remove old result files', code: 'EBUSY', cause: undefined, keys: ['code'] }])

        m.restore()
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2 }))
    })

    it('test fsError: 預設funModify之結果資料夾位置為目錄連結時, 該項列failed且不經連結改動目標, 排除後下輪成功', async function() {
        let env = await initEnv('modifyLink')
        setSrv(env, { [fnA]: cA1 })
        await run(env)
        fs.rmSync(`${env.fds.fdResult}/${fnA}`, { recursive: true })
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        mkJunction(fdTgt, `${env.fds.fdResult}/${fnA}`)

        setSrv(env, { [fnA]: cA2 })
        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', fnA, 'failed to create result folder'))
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))
        assert.strict.deepEqual(r1.result, { [fnA]: '<link>' })
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })

        fs.unlinkSync(`${env.fds.fdResult}/${fnA}`)
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2 }))
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
    })

    //funRemove

    //initRemove, 預設funRemove之測試環境: fdDwCurrent內預置idGhost之hash數據(本次下載與fdDwStorage皆無此項, 故判定刪除), funGetCurrent回傳fdDwCurrent內容
    let initRemove = async(tag) => {
        let env = await initEnv(tag)
        setSrv(env, { [fnA]: cA1 })
        fs.writeFileSync(`${env.fds.fdDwCurrent}/${idGhost}.json`, JSON.stringify({ id: idGhost, hash: 'ghost' }), 'utf8')
        let funGetCurrent = async() => {
            return Object.values(walk(env.fds.fdDwCurrent)).map((j) => JSON.parse(j))
        }
        return { env, opt: { funGetCurrent }, fp: `${env.fds.fdResult}/${idGhost}` }
    }

    let curGhost = () => {
        return { [idGhost]: 'ghost', ...getCur({ [fnA]: cA1 }) }
    }

    //chkRemoveFail, 預設funRemove失敗之一輪: 該項列failed且不自fdDwCurrent移除; code同evsItemFail
    let chkRemoveFail = (r, code) => {
        assert.strict.deepEqual(r.res, resOf({ add: [fnA], failed: failedOf('remove', idGhost) }))
        assert.strict.deepEqual(r.evs, evsItemFail('remove', idGhost, 'failed to delete result folder', code))
        assert.strict.deepEqual(r.current, curGhost())
    }

    //chkRemoveOk, 排除原因後之下一輪: 刪除成功, 自fdDwCurrent移除
    let chkRemoveOk = (r) => {
        assert.strict.deepEqual(r.res, resOf({ remove: [idGhost], same: 1 }))
        assert.strict.deepEqual(r.evs, [])
        assert.strict.deepEqual(r.current, getCur({ [fnA]: cA1 }))
    }

    it('test fsError: 預設funRemove刪除結果資料夾失敗時, 該項列failed且不自fdDwCurrent移除, 排除後下輪成功', async function() {
        let { env, opt, fp } = await initRemove('removeFail')
        mkTarget(fp)
        let m = mockFail('rmSync', 0, fp, 'EPERM')

        let r1 = await runCapture(env, opt)
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        chkRemoveFail(r1, 'EPERM')
        assert.strict.deepEqual(walk(fp), { 'keep.txt': 'keep' })
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: 'EPERM', cause: undefined, keys: ['code'] }])

        m.restore()
        chkRemoveOk(await run(env, opt))
        assert.ok(!fs.existsSync(fp), '結果資料夾須已刪除')
    })

    it('test fsError: 預設funRemove於結果資料夾不存在時視為已刪除', async function() {
        let { env, opt } = await initRemove('removeMissing')

        let r1 = await run(env, opt)
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA], remove: [idGhost] }))
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(r1.current, getCur({ [fnA]: cA1 }))
    })

    it('test fsError: 預設funRemove之目標為檔案時, 該項列failed且檔案保留, 排除後下輪成功', async function() {
        let { env, opt, fp } = await initRemove('removeFile')
        fs.writeFileSync(fp, 'occupied', 'utf8')

        chkRemoveFail(await run(env, opt))
        assert.strict.deepEqual(fs.readFileSync(fp, 'utf8'), 'occupied')

        fs.rmSync(fp)
        chkRemoveOk(await run(env, opt))
    })

    it('test fsError: 預設funRemove之目標為目錄連結時, 該項列failed, 連結與連結目標內容皆保留', async function() {
        let { env, opt, fp } = await initRemove('removeLink')
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        mkJunction(fdTgt, fp)

        chkRemoveFail(await run(env, opt))
        assert.ok(fs.lstatSync(fp).isSymbolicLink(), '連結須保留')
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })

        fs.unlinkSync(fp)
        chkRemoveOk(await run(env, opt))
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
    })

    it('test fsError: 預設funRemove之目標為目標不存在之目錄連結時, 該項列failed且連結保留', async function() {
        let { env, opt, fp } = await initRemove('removeDangling')
        mkJunction(`${env.base}/noSuchTarget`, fp)

        chkRemoveFail(await run(env, opt))
        assert.ok(fs.lstatSync(fp).isSymbolicLink(), '連結須保留')
        assert.ok(!fs.existsSync(`${env.base}/noSuchTarget`), '不得建立連結目標')

        fs.unlinkSync(fp)
        chkRemoveOk(await run(env, opt))
    })

    it('test fsError: 預設funRemove之目標為檔案符號連結時, 該項列failed且連結目標保留(無建立符號連結權限之環境略過)', async function() {
        let { env, opt, fp } = await initRemove('removeSymlink')
        let fpTgt = `${env.base}/linkTarget.txt`
        fs.writeFileSync(fpTgt, 'keep', 'utf8')
        try {
            fs.symlinkSync(path.resolve(fpTgt), fp, 'file')
        }
        catch (err) {
            if (err.code === 'EPERM') {
                this.skip() //Windows未開啟開發人員模式或非系統管理員時無法建立符號連結; 目錄連結與懸空連結之案另以junction涵蓋
            }
            throw err
        }

        chkRemoveFail(await run(env, opt))
        assert.ok(fs.lstatSync(fp).isSymbolicLink(), '連結須保留')
        assert.strict.deepEqual(fs.readFileSync(fpTgt, 'utf8'), 'keep')
    })

    it('test fsError: 預設funRemove無法取得目標狀態時(EPERM), 該項列failed而不視為不存在, 錯誤帶code而不帶路徑與原訊息', async function() {
        let { env, opt, fp } = await initRemove('removeStat')
        mkTarget(fp)
        //僅第1次呼叫(預設funRemove判定目標狀態)拋錯, 其後讀取結果資料夾之呼叫照常
        let m = mockFail('lstatSync', 0, fp, 'EPERM', { times: 1 })

        let r1 = await runCapture(env, opt)
        assert.strict.deepEqual(m.hit(), 1)
        chkRemoveFail(r1, 'EPERM')
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: 'EPERM', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(walk(fp), { 'keep.txt': 'keep' })
    })

    //資料夾判定(取目標型別時之錯誤)

    it('test fsError: 預設funAdd移除舊項目時判定是否為資料夾失敗(取狀態被拒)時, 該項列failed, 錯誤為固定訊息而不帶路徑', async function() {
        let env = await initEnv('removeKind')
        setSrv(env, { [fnA]: cA1 })
        let fd = `${env.fds.fdResult}/${fnA}`
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(`${fd}/sub/x.txt`, 'x', 'utf8')
        //第1次(取項目本身狀態)放行, 第2次(資料夾判定)拋錯
        let m = mockFail('lstatSync', 0, `${fd}/sub`, 'EPERM', { skip: 1, times: 1 })

        let r1 = await runCapture(env)
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to remove old result files', 'EPERM'))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to remove old result files', code: 'EPERM', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(fs.readFileSync(`${fd}/sub/x.txt`, 'utf8'), 'x')
        m.restore()

        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1 }))
    })

    it('test fsError: 預設funRemove判定目標後於刪除階段再取狀態被拒時, 該項列failed且不刪除, 錯誤為固定訊息而不帶路徑', async function() {
        let { env, opt, fp } = await initRemove('removeKindSelf')
        mkTarget(fp)
        //第1次(判定種類)放行, 第2次(刪除函數取狀態)拋錯
        let m = mockFail('lstatSync', 0, fp, 'EPERM', { skip: 1, times: 1 })

        let r1 = await runCapture(env, opt)
        assert.strict.deepEqual(m.hit(), 1)
        chkRemoveFail(r1, 'EPERM')
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: 'EPERM', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(walk(fp), { 'keep.txt': 'keep' })
        m.restore()

        chkRemoveOk(await run(env, opt))
    })

    //狀態無法判定(取狀態遭拒)

    //denyModes, 拒讀之兩種方式: lstat與stat皆拒, 或僅lstat拒(stat可取得)
    let denyModes = ['both', 'lstat']

    //denyAt, 自指定之逐項事件開始起(至其結束止)令fp之取狀態呼叫拋出code之錯誤; mode為'both'(lstat與stat)或'lstat'; skip為放行之lstat次數; times為lstat拋錯次數上限
    let denyAt = (event, id, fp, mode, opt = {}) => {
        let skip = _.get(opt, 'skip', 0)
        let times = _.get(opt, 'times', Infinity)
        let code = _.get(opt, 'code', 'EPERM')
        let ms = []
        let hit = 0
        let onChange = (msg) => {
            if (msg.event !== event || msg.id !== id) {
                return
            }
            if (msg.msg === 'start...') {
                ms.push(mockFail('lstatSync', 0, fp, code, { skip, times, onHit: () => hit++ }))
                if (mode === 'both') {
                    ms.push(mockFail('statSync', 0, fp, code))
                }
                return
            }
            _.each(ms.splice(0), (m) => m.restore())
        }
        return { onChange, hit: () => hit }
    }

    let evRemove = 'proc-remove-callfun-remove'
    let evAdd = 'proc-add-callfun-add'
    let evModify = 'proc-diff-callfun-modify'

    //errOf, 排程器輸出之錯誤物件預期內容(固定訊息、帶系統錯誤碼)
    let errOf = (msg, code = 'EPERM') => {
        return [{ msg, code, cause: undefined, keys: ['code'] }]
    }

    it('test fsError: 預設funRemove於判定種類、刪除各階段讀不到目標狀態(lstat與stat皆拒、僅lstat拒)時, 該項列failed、帶code且結果保留, 排除後下輪成功', async function() {
        for (let mode of denyModes) {
            for (let skip of [0, 1]) {
                let tag = `rmDeny-${mode}-${skip}`
                let { env, opt, fp } = await initRemove(tag)
                mkTarget(fp)
                let d = denyAt(evRemove, idGhost, fp, mode, { skip })

                let r1 = await runCapture(env, opt, d.onChange)
                assert.ok(d.hit() >= 1, `[${tag}] 替身須實際被呼叫`)
                chkRemoveFail(r1, 'EPERM')
                assert.strict.deepEqual([tag, r1.errs.map(pickErr)], [tag, errOf('failed to delete result folder')])
                assert.strict.deepEqual([tag, walk(fp)], [tag, { 'keep.txt': 'keep' }])

                chkRemoveOk(await run(env, opt))
                assert.ok(!fs.existsSync(fp), `[${tag}] 結果資料夾須已刪除`)
            }
        }
    })

    it('test fsError: 預設funRemove取目標狀態得ENOTDIR(上層不是資料夾)時視為不存在, 列為成功', async function() {
        let { env, opt, fp } = await initRemove('rmNotDir')
        let d = denyAt(evRemove, idGhost, fp, 'lstat', { code: 'ENOTDIR' })

        let r1 = await run(env, opt, d.onChange)
        assert.ok(d.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA], remove: [idGhost] }))
        assert.strict.deepEqual(r1.evs, [])
    })

    it('test fsError: 預設funRemove於刪除階段取狀態得ENOENT、ENOTDIR而目標仍在者列failed且不帶code(非無法判定), 不刪除', async function() {
        for (let code of ['ENOENT', 'ENOTDIR']) {
            let { env, opt, fp } = await initRemove(`rmVanish-${code}`)
            mkTarget(fp)
            let d = denyAt(evRemove, idGhost, fp, 'lstat', { skip: 1, times: 1, code })

            let r1 = await runCapture(env, opt, d.onChange)
            assert.strict.deepEqual([code, d.hit()], [code, 1])
            chkRemoveFail(r1)
            assert.strict.deepEqual([code, r1.errs.map(pickErr)], [code, [{ msg: 'failed to delete result folder', code: undefined, cause: undefined, keys: [] }]])
            assert.strict.deepEqual([code, walk(fp)], [code, { 'keep.txt': 'keep' }])
        }
    })

    it('test fsError: 預設funRemove刪除後目標仍在(刪除未作用)時, 該項列failed而不列成功', async function() {
        let { env, opt, fp } = await initRemove('rmNoop')
        mkTarget(fp)
        let ori = fs.rmSync
        let n = 0
        let m = mock.method(fs, 'rmSync', function(...args) {
            if (typeof args[0] === 'string' && path.resolve(args[0]) === path.resolve(fp)) {
                n++
                return undefined //不刪除亦不拋錯
            }
            return ori.apply(this, args)
        })
        mocks.push({ restore: () => m.mock.restore() })

        let r1 = await runCapture(env, opt)
        assert.strict.deepEqual(n, 1)
        chkRemoveFail(r1)
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: undefined, cause: undefined, keys: [] }])
        assert.strict.deepEqual(walk(fp), { 'keep.txt': 'keep' })
    })

    it('test fsError: 預設funAdd之結果資料夾位置讀不到狀態(新項目, 位置尚無項目)時, 該項列failed、帶code且不建立不寫入, 排除後下輪成功', async function() {
        for (let mode of denyModes) {
            let tag = `addDeny-${mode}`
            let env = await initEnv(tag)
            setSrv(env, { [fnA]: cA1 })
            let fd = `${env.fds.fdResult}/${fnA}`
            let d = denyAt(evAdd, fnA, fd, mode)

            let r1 = await runCapture(env, {}, d.onChange)
            assert.ok(d.hit() >= 1, `[${tag}] 替身須實際被呼叫`)
            assert.strict.deepEqual([tag, r1.res], [tag, resOf({ failed: failedOf('add', fnA) })])
            assert.strict.deepEqual([tag, r1.evs], [tag, evsItemFail('add', fnA, 'failed to create result folder', 'EPERM')])
            assert.strict.deepEqual([tag, r1.errs.map(pickErr)], [tag, errOf('failed to create result folder')])
            assert.strict.deepEqual([tag, r1.result, r1.current], [tag, {}, {}])

            let r2 = await run(env)
            assert.strict.deepEqual([tag, r2.res, r2.result], [tag, resOf({ add: [fnA] }), getRes({ [fnA]: cA1 })])
        }
    })

    //prepKeep, 既有結果資料夾之兩種情境: add為尚未處理過而結果資料夾已有舊檔(如前次中斷), modify為前輪已處理而本輪內容變更; 回傳該項之事件名、結果資料夾與處理前之內容
    let prepKeep = async(tag, kind) => {
        let env = await initEnv(tag)
        let fd = `${env.fds.fdResult}/${fnA}`
        setSrv(env, { [fnA]: cA1 })
        if (kind === 'add') {
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(`${fd}/19990101000000.json`, 'old', 'utf8')
        }
        else {
            await run(env)
            setSrv(env, { [fnA]: cA2 })
        }
        return { env, fd, event: kind === 'add' ? evAdd : evModify, old: walk(env.fds.fdResult) }
    }

    //chkKeep, 本輪該項列failed、帶code且舊結果逐位元組不變, 排除後下輪成功
    let chkKeep = async(tag, kind, env, old, r1, code) => {
        assert.strict.deepEqual([tag, r1.res], [tag, resOf({ failed: failedOf(kind, fnA) })])
        assert.strict.deepEqual([tag, r1.errs.map(pickErr)], [tag, errOf('failed to create result folder', code)])
        assert.strict.deepEqual([tag, r1.result], [tag, old])

        let r2 = await run(env)
        assert.strict.deepEqual([tag, r2.res.success[kind], r2.result], [tag, [fnA], getRes({ [fnA]: kind === 'add' ? cA1 : cA2 })])
    }

    it('test fsError: 預設funAdd與funModify之既有結果資料夾讀不到狀態時, 該項列failed、帶code且舊結果逐位元組不變, 排除後下輪成功', async function() {
        for (let mode of denyModes) {
            for (let kind of ['add', 'modify']) {
                let tag = `keepDeny-${mode}-${kind}`
                let { env, fd, event, old } = await prepKeep(tag, kind)
                let d = denyAt(event, fnA, fd, mode)

                let r1 = await runCapture(env, {}, d.onChange)
                assert.ok(d.hit() >= 1, `[${tag}] 替身須實際被呼叫`)
                await chkKeep(tag, kind, env, old, r1, 'EPERM')
            }
        }
    })

    it('test fsError: 預設funAdd之結果資料夾位置為目錄連結且讀不到其狀態時, 該項列failed且不經連結寫入目標', async function() {
        let env = await initEnv('addLinkDeny')
        setSrv(env, { [fnA]: cA1 })
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        let fd = `${env.fds.fdResult}/${fnA}`
        mkJunction(fdTgt, fd)
        let d = denyAt(evAdd, fnA, fd, 'both')

        let r1 = await runCapture(env, {}, d.onChange)
        assert.ok(d.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.errs.map(pickErr), errOf('failed to create result folder'))
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
        assert.strict.deepEqual(r1.result, { [fnA]: '<link>' })
    })

    it('test fsError: 預設funAdd移除舊子資料夾時於刪除階段讀不到其狀態(lstat與stat皆拒、僅lstat拒)時, 該項列failed、帶code而不列成功, 排除後下輪成功', async function() {
        for (let mode of denyModes) {
            let tag = `subDeny-${mode}`
            let env = await initEnv(tag)
            setSrv(env, { [fnA]: cA1 })
            let fd = `${env.fds.fdResult}/${fnA}`
            fs.mkdirSync(`${fd}/sub`, { recursive: true })
            fs.writeFileSync(`${fd}/sub/x.txt`, 'x', 'utf8')
            //第1次(取項目本身狀態)、第2次(資料夾判定)放行, 其後(刪除函數與刪後確認)拒讀
            let d = denyAt(evAdd, fnA, `${fd}/sub`, mode, { skip: 2 })

            let r1 = await runCapture(env, {}, d.onChange)
            assert.ok(d.hit() >= 1, `[${tag}] 替身須實際被呼叫`)
            assert.strict.deepEqual([tag, r1.res], [tag, resOf({ failed: failedOf('add', fnA) })])
            assert.strict.deepEqual([tag, r1.errs.map(pickErr)], [tag, errOf('failed to remove old result files')])
            assert.strict.deepEqual([tag, fs.readFileSync(`${fd}/sub/x.txt`, 'utf8')], [tag, 'x'])

            let r2 = await run(env)
            assert.strict.deepEqual([tag, r2.res, r2.result], [tag, resOf({ add: [fnA] }), getRes({ [fnA]: cA1 })])
        }
    })

    it('test fsError: 預設funRemove刪除後讀不到目標狀態時, 該項列failed、帶code而不列成功, 排除後下輪成功', async function() {
        let { env, opt, fp } = await initRemove('rmDenyAfter')
        mkTarget(fp)
        let ori = fs.rmSync
        let deny = null
        let m = mock.method(fs, 'rmSync', function(...args) {
            let r = ori.apply(this, args)
            if (typeof args[0] === 'string' && path.resolve(args[0]) === path.resolve(fp)) {
                deny = mockFail('lstatSync', 0, fp, 'EACCES') //刪除動作已完成, 其後取狀態遭拒
            }
            return r
        })
        mocks.push({ restore: () => m.mock.restore() })

        let r1 = await runCapture(env, opt)
        assert.ok(deny !== null && deny.hit() >= 1, '替身須實際被呼叫')
        chkRemoveFail(r1, 'EACCES')
        assert.strict.deepEqual(r1.errs.map(pickErr), errOf('failed to delete result folder', 'EACCES'))

        deny.restore()
        m.mock.restore()
        chkRemoveOk(await run(env, opt))
    })

    //核對實際位置所需之讀取遭拒(lstat取得到而為資料夾): 判不出是否為指向他處之連結, 同為無法判定

    //denyCall, 自指定之逐項事件開始起(至其結束止)令obj[name]對路徑fp之呼叫拋出code之錯誤; skip為先放行之次數
    let denyCall = (event, id, { obj = fs, name, fp, code, skip = 0 }) => {
        let m = null
        let hit = 0
        let onChange = (msg) => {
            if (msg.event !== event || msg.id !== id) {
                return
            }
            if (msg.msg === 'start...') {
                m = mockFail(name, 0, fp, code, { obj, skip, onHit: () => hit++ })
                return
            }
            m.restore()
        }
        return { onChange, hit: () => hit }
    }

    //denyReal, 令取路徑fp之實際路徑遭拒
    let denyReal = (event, id, fp, code) => denyCall(event, id, { obj: fs.realpathSync, name: 'native', fp, code })

    it('test fsError: 預設funRemove取不到目標資料夾之實際位置時, 該項列failed、帶code且結果保留, 排除後下輪成功', async function() {
        let { env, opt, fp } = await initRemove('rmReal')
        mkTarget(fp)
        let d = denyReal(evRemove, idGhost, fp, 'EACCES')

        let r1 = await runCapture(env, opt, d.onChange)
        assert.ok(d.hit() >= 1, '替身須實際被呼叫')
        chkRemoveFail(r1, 'EACCES')
        assert.strict.deepEqual(r1.errs.map(pickErr), errOf('failed to delete result folder', 'EACCES'))
        assert.strict.deepEqual(walk(fp), { 'keep.txt': 'keep' })

        chkRemoveOk(await run(env, opt))
        assert.ok(!fs.existsSync(fp), '結果資料夾須已刪除')
    })

    for (let kind of ['add', 'modify']) {
        it(`test fsError: 預設${kind === 'add' ? 'funAdd' : 'funModify'}取不到既有結果資料夾之實際位置時, 該項列failed、帶code且舊結果逐位元組不變, 排除後下輪成功`, async function() {
            let tag = `keepReal-${kind}`
            let { env, fd, event, old } = await prepKeep(tag, kind)
            let d = denyReal(event, fnA, fd, 'EACCES')

            let r1 = await runCapture(env, {}, d.onChange)
            assert.ok(d.hit() >= 1, '替身須實際被呼叫')
            await chkKeep(tag, kind, env, old, r1, 'EACCES')
        })
    }

    it('test fsError: 預設funAdd移除舊子資料夾(有內容者、空者)而取不到其實際位置時, 該項列failed、帶該次之code, 子資料夾保留, 排除後下輪成功', async function() {
        for (let kind of ['filled', 'empty']) {
            let env = await initEnv(`subReal-${kind}`)
            setSrv(env, { [fnA]: cA1 })
            let fd = `${env.fds.fdResult}/${fnA}`
            fs.mkdirSync(`${fd}/sub`, { recursive: true })
            if (kind === 'filled') {
                fs.writeFileSync(`${fd}/sub/x.txt`, 'x', 'utf8')
            }
            let d = denyReal(evAdd, fnA, `${fd}/sub`, 'EACCES')

            let r1 = await runCapture(env, {}, d.onChange)
            assert.ok(d.hit() >= 1, `[${kind}] 替身須實際被呼叫`)
            assert.strict.deepEqual([kind, r1.res], [kind, resOf({ failed: failedOf('add', fnA) })])
            assert.strict.deepEqual([kind, r1.errs.map(pickErr)], [kind, errOf('failed to remove old result files', 'EACCES')])
            assert.strict.deepEqual([kind, fs.readdirSync(`${fd}/sub`)], [kind, kind === 'filled' ? ['x.txt'] : []])

            let r2 = await run(env)
            assert.strict.deepEqual([kind, r2.res, fs.readdirSync(fd)], [kind, resOf({ add: [fnA] }), [path.basename(relOf(fnA, cA1))]])
        }
    })

    it('test fsError: 指向同層他項之掛載點型目錄連結而列舉其上層遭拒時, 預設funRemove與預設funAdd之移除舊項目皆使該項列failed、帶code, 連結與其指向之項目保留(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }

        //funRemove
        let { env, opt, fp } = await initRemove('listMountRemove')
        let fdSib = `${env.fds.fdResult}/other`
        mkTarget(fdSib)
        mkMountLink(fdSib, fp)
        let d = denyCall(evRemove, idGhost, { name: 'readdirSync', fp: env.fds.fdResult, code: 'EACCES' })
        let r1 = await runCapture(env, opt, d.onChange)
        assert.ok(d.hit() >= 1, '替身須實際被呼叫')
        chkRemoveFail(r1, 'EACCES')
        assert.ok(isMountLink(fp), '連結須保留')
        assert.strict.deepEqual(walk(fdSib), { 'keep.txt': 'keep' })
        fs.rmdirSync(fp)

        //funAdd, 第1次列舉(取結果資料夾內之項目)放行, 其後(核對連結)遭拒
        let envA = await initEnv('listMountAdd')
        setSrv(envA, { [fnA]: cA1 })
        let fd = `${envA.fds.fdResult}/${fnA}`
        mkTarget(`${fd}/zsib`)
        mkMountLink(`${fd}/zsib`, `${fd}/asib`)
        let dA = denyCall(evAdd, fnA, { name: 'readdirSync', fp: fd, code: 'EACCES', skip: 1 })
        let r2 = await runCapture(envA, {}, dA.onChange)
        assert.ok(dA.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r2.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r2.errs.map(pickErr), errOf('failed to remove old result files', 'EACCES'))
        assert.ok(isMountLink(`${fd}/asib`), '連結須保留')
        assert.strict.deepEqual(walk(`${fd}/zsib`), { 'keep.txt': 'keep' })
        let r3 = await run(envA)
        assert.strict.deepEqual([r3.res, r3.result], [resOf({ add: [fnA] }), getRes({ [fnA]: cA1 })])
    })

    //清單讀取不完整(使用預設funDownload時, 數據檔仍在fdDwStorage之項被判為刪除)

    let msgStored = 'can not remove an item whose data file is still in fdDwStorage'

    //onGetCurrent, 於預設funDownload列舉完畢、funGetCurrent列舉前執行fn(模擬前者之清單漏掉後者列得之檔)
    let onGetCurrent = (fn) => {
        return (msg) => {
            if (msg.event === 'proc-callfun-getCurrent' && msg.msg === 'start...') {
                fn()
            }
        }
    }

    it('test fsError: 使用預設funDownload時, 數據檔仍在fdDwStorage之項被判為刪除者列failed, 預設與自訂之funRemove皆不執行, 結果保留', async function() {
        for (let kind of ['def', 'custom']) {
            let env = await initEnv(`stored-${kind}`)
            setSrv(env, { [fnA]: cA1 })
            let fp = `${env.fds.fdResult}/${idGhost}`
            mkTarget(fp)
            let calls = []
            let opt = kind === 'custom' ? { funRemove: async(v) => calls.push(v.id) } : {}

            let r1 = await run(env, opt, onGetCurrent(() => {
                fs.writeFileSync(`${env.fds.fdDwStorage}/${idGhost}`, cB1, 'utf8')
            }))
            assert.strict.deepEqual([kind, r1.res], [kind, resOf({ add: [fnA], failed: failedOf('remove', idGhost) })])
            assert.strict.deepEqual([kind, r1.evs], [kind, evsItemFail('remove', idGhost, msgStored)])
            assert.strict.deepEqual([kind, calls], [kind, []])
            assert.strict.deepEqual([kind, walk(fp)], [kind, { 'keep.txt': 'keep' }])
            assert.strict.deepEqual([kind, r1.storage], [kind, { [fnA]: cA1, [idGhost]: cB1 }])
        }
    })

    it('test fsError: 使用預設funDownload時, 無法判定數據檔是否仍在fdDwStorage者該項列failed、帶code, funRemove不執行, 排除後下輪成功', async function() {
        let { env, opt, fp } = await initRemove('storedDeny')
        mkTarget(fp)
        let d = denyAt(evRemove, idGhost, `${env.fds.fdDwStorage}/${idGhost}`, 'lstat')

        let r1 = await runCapture(env, opt, d.onChange)
        assert.ok(d.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA], failed: failedOf('remove', idGhost) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('remove', idGhost, 'failed to check the data file in fdDwStorage', 'EPERM'))
        assert.strict.deepEqual(r1.errs.map(pickErr), errOf('failed to check the data file in fdDwStorage'))
        assert.strict.deepEqual(walk(fp), { 'keep.txt': 'keep' })

        chkRemoveOk(await run(env, opt))
        assert.ok(!fs.existsSync(fp), '結果資料夾須已刪除')
    })

    it('test fsError: 自訂funDownload時其清單即為準: 被判為刪除之項照常刪除, 不因fdDwStorage內有同名檔而擋下', async function() {
        let { env, fp } = await initRemove('storedCustomDw')
        mkTarget(fp)
        fs.writeFileSync(`${env.fds.fdDwStorage}/${idGhost}`, cB1, 'utf8')
        let opt = {
            funDownload: async() => [{ id: 'x', hash: 'h1' }],
            funGetCurrent: async() => [{ id: idGhost, hash: 'g' }],
            funAdd: async() => {},
        }

        let r1 = await run(env, opt)
        assert.strict.deepEqual(r1.res.success.remove, [idGhost])
        assert.strict.deepEqual(r1.res.failed, [])
        assert.ok(!fs.existsSync(fp), '結果資料夾須已刪除')
    })

    it('test fsError: 主鍵值非單一名稱之項不以其組fdDwStorage內之路徑, 原樣交自訂funRemove', async function() {
        let env = await initEnv('storedNotName')
        setSrv(env, { [fnA]: cA1 })
        let id = '../x'
        fs.writeFileSync(`${env.base}/x`, 'x', 'utf8') //即fdDwStorage/../x
        let calls = []
        let opt = {
            funGetCurrent: async() => [{ id, hash: 'g' }],
            funRemove: async(v) => calls.push(v.id),
        }

        let r1 = await run(env, opt)
        assert.strict.deepEqual(calls, [id])
        assert.strict.deepEqual(r1.res.success.remove, [id])
    })

    //idsOdd, 不能作為單一檔名而既有檔可能以之存在於fdDwStorage者(舊版所留或自行放入): 尾端為點、保留裝置名; 非Windows另含冒號
    let idsOdd = ['x.', 'nul.txt', ...(process.platform === 'win32' ? [] : ['a:b'])]

    it('test fsError: 使用預設funDownload時, 主鍵值不能作為單一檔名(尾端為點、保留裝置名)而該名稱之檔仍在fdDwStorage者, 同樣列failed且不呼叫自訂funRemove', async function() {
        for (let id of idsOdd) {
            let env = await initEnv(`storedOdd-${idsOdd.indexOf(id)}`)
            setSrv(env, { [fnA]: cA1 })
            let fp = `${env.fds.fdDwStorage}/${id}`
            let calls = []
            try {
                let r1 = await run(env, { funRemove: async(v) => calls.push(v.id) }, onGetCurrent(() => {
                    fs.writeFileSync(fp, cB1, 'utf8')
                }))
                assert.strict.deepEqual([id, fs.readdirSync(env.fds.fdDwStorage).includes(id)], [id, true]) //前提: 該檔確實以此名稱存在
                assert.strict.deepEqual([id, r1.res], [id, resOf({ add: [fnA], failed: failedOf('remove', id) })])
                assert.strict.deepEqual([id, r1.evs], [id, evsItemFail('remove', id, msgStored)])
                assert.strict.deepEqual([id, calls], [id, []])
            }
            finally {
                fs.unlinkSync(fp) //以完整路徑單獨刪除, 遞迴刪除對此類名稱不保證有效
            }
        }
    })

    it('test fsError: 使用預設funDownload時, 主鍵值不能作為單一檔名而fdDwStorage內無該名稱之檔者, 照常交自訂funRemove', async function() {
        let env = await initEnv('storedOddNone')
        setSrv(env, { [fnA]: cA1 })
        let ids = ['x.', 'nul.txt', 'a:b', 'a<1']
        let calls = []
        let r1 = await run(env, {
            funGetCurrent: async() => ids.map((id) => ({ id, hash: 'g' })),
            funRemove: async(v) => calls.push(v.id),
        })
        assert.strict.deepEqual(calls, ids)
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA], remove: ids }))
    })

    it('test fsError: 使用預設funDownload時, 主鍵值不能作為單一檔名而列舉fdDwStorage遭拒者, 該項列failed、帶code, funRemove不執行', async function() {
        let env = await initEnv('storedOddDeny')
        setSrv(env, { [fnA]: cA1 })
        let id = 'x.'
        let calls = []
        let d = denyCall(evRemove, id, { name: 'readdirSync', fp: env.fds.fdDwStorage, code: 'EACCES' })
        let r1 = await runCapture(env, {
            funGetCurrent: async() => [{ id, hash: 'g' }],
            funRemove: async(v) => calls.push(v.id),
        }, d.onChange)
        assert.ok(d.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA], failed: failedOf('remove', id) }))
        assert.strict.deepEqual(r1.errs.map(pickErr), errOf('failed to check the data file in fdDwStorage', 'EACCES'))
        assert.strict.deepEqual(calls, [])
    })

    it('test fsError: 預設funDownload列舉fdDwStorage時任一次讀不到其狀態, 本輪未下載到之舊項結果皆不被刪除, 其後各輪照常', async function() {
        //countLstat, 計算一輪中fdDwStorage本身被lstat之次數
        let countLstat = (fd) => {
            let n = 0
            let ori = fs.lstatSync
            let m = mock.method(fs, 'lstatSync', function(...args) {
                if (typeof args[0] === 'string' && path.resolve(args[0]) === path.resolve(fd)) {
                    n++
                }
                return ori.apply(this, args)
            })
            let o = { restore: () => m.mock.restore(), num: () => n }
            mocks.push(o)
            return o
        }

        //prep, 第1輪下載A、B成功, 其後伺服器只剩A(B為舊項)
        let prep = async(tag) => {
            let env = await initEnv(tag)
            setSrv(env, { [fnA]: cA1, [fnB]: cB1 })
            await run(env)
            setSrv(env, { [fnA]: cA2 })
            return env
        }

        let env0 = await prep('listCount')
        let c = countLstat(env0.fds.fdDwStorage)
        await run(env0)
        c.restore()
        let num = c.num()
        assert.ok(num >= 4, `預設流程須有對fdDwStorage取狀態之呼叫(實際${num})`)

        let relB = relOf(fnB, cB1)
        for (let k = 1; k <= num; k++) {
            let env = await prep(`listDeny-${k}`)
            let m = mockFail('lstatSync', 0, env.fds.fdDwStorage, 'EACCES', { skip: k - 1, times: 1 })
            let r1 = await run(env)
            assert.strict.deepEqual([k, m.hit()], [k, 1])
            m.restore()
            assert.ok(!r1.res.success.remove.includes(fnB), `[k=${k}] 舊項不得列為刪除成功`)
            assert.strict.deepEqual([k, r1.result[relB]], [k, JSON.stringify(parseData(cB1))])
            let r2 = await run(env)
            assert.strict.deepEqual([k, r2.result[relB], r2.result[relOf(fnA, cA2)]], [k, JSON.stringify(parseData(cB1)), JSON.stringify(parseData(cA2))])
        }
    })

    //掛載點型目錄連結(lstat回報為資料夾而實際位於他處, 僅Windows)

    it('test fsError: 預設funRemove之目標為指向同一上層內他項之掛載點型目錄連結時, 該項列failed, 連結與其指向之他項結果皆保留(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }
        let { env, opt, fp } = await initRemove('removeMountSibling')
        let fdSib = `${env.fds.fdResult}/other`
        mkTarget(fdSib)
        mkMountLink(fdSib, fp)

        chkRemoveFail(await run(env, opt))
        assert.ok(isMountLink(fp), '連結須保留')
        assert.strict.deepEqual(walk(fdSib), { 'keep.txt': 'keep' })

        fs.rmdirSync(fp)
    })

    it('test fsError: 預設funAdd之結果資料夾位置為掛載點型目錄連結時, 該項列failed且不經連結改動目標(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }
        let env = await initEnv('addMount')
        setSrv(env, { [fnA]: cA1, [fnB]: cB1 })
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        mkMountLink(fdTgt, `${env.fds.fdResult}/${fnA}`)

        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ add: [fnB], failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to create result folder'))
        assert.strict.deepEqual(r1.result, { [fnA]: '<mount>', ...getRes({ [fnB]: cB1 }) })
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })

        fs.rmdirSync(`${env.fds.fdResult}/${fnA}`)
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnA], same: 1 }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1, [fnB]: cB1 }))
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
    })

    it('test fsError: 預設funRemove之目標為掛載點型目錄連結時, 該項列failed, 連結與連結目標內容皆保留(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }
        let { env, opt, fp } = await initRemove('removeMount')
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        mkMountLink(fdTgt, fp)

        chkRemoveFail(await run(env, opt))
        assert.ok(isMountLink(fp), '連結須保留')
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })

        fs.rmdirSync(fp)
        chkRemoveOk(await run(env, opt))
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
    })

    it('test fsError: 預設funAdd與funModify寫成功後, 結果資料夾內之掛載點型目錄連結只移除連結本身, 連結目標不變(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }
        let env = await initEnv('residueMount')
        setSrv(env, { [fnA]: cA1 })
        let fd = `${env.fds.fdResult}/${fnA}`
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(`${fd}/sub/x.txt`, 'x', 'utf8')
        fs.writeFileSync(`${fd}/19990101000000.json`, 'old', 'utf8')
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        let fdTgtSub = `${env.base}/linkTargetSub`
        mkTarget(fdTgtSub)
        mkMountLink(fdTgt, `${fd}/mnt`)
        mkMountLink(fdTgtSub, `${fd}/sub/mnt`) //實體子資料夾內者隨子資料夾移除

        let chk = (r) => {
            assert.strict.deepEqual(r.evs, [])
            assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
            assert.strict.deepEqual(walk(fdTgtSub), { 'keep.txt': 'keep' })
        }

        //funAdd
        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1 }))
        chk(r1)

        //funModify
        mkMountLink(fdTgt, `${fd}/mnt`)
        setSrv(env, { [fnA]: cA2 })
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2 }))
        chk(r2)
    })

    it('test fsError: 預設funAdd與funModify寫成功後, 結果資料夾內指向同層他項之掛載點型目錄連結只移除連結本身, 該項列成功(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }
        let env = await initEnv('residueMountSibling')
        setSrv(env, { [fnA]: cA1 })
        let fd = `${env.fds.fdResult}/${fnA}`
        let mk = () => {
            mkTarget(`${fd}/zsib`)
            mkMountLink(`${fd}/zsib`, `${fd}/asib`)
            let names = fs.readdirSync(fd)
            assert.ok(names.indexOf('asib') < names.indexOf('zsib'), '前提: 連結須於其目標仍在時先被處理')
        }

        //funAdd
        fs.mkdirSync(fd, { recursive: true })
        mk()
        let r1 = await run(env)
        assert.strict.deepEqual(r1.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1 }))

        //funModify
        mk()
        setSrv(env, { [fnA]: cA2 })
        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ modify: [fnA] }))
        assert.strict.deepEqual(r2.evs, [])
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2 }))
    })

    it('test fsError: 預設funAdd移除結果資料夾內之掛載點型目錄連結失敗時, 該項列failed, 排除後下輪成功(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }
        let env = await initEnv('residueMountFail')
        setSrv(env, { [fnA]: cA1 })
        let fd = `${env.fds.fdResult}/${fnA}`
        fs.mkdirSync(fd, { recursive: true })
        let fdTgt = `${env.base}/linkTarget`
        mkTarget(fdTgt)
        mkMountLink(fdTgt, `${fd}/mnt`)
        let m = mockFail('rmdirSync', 0, `${fd}/mnt`, 'EPERM', { times: 1 })

        let r1 = await runCapture(env)
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', fnA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', fnA, 'failed to remove old result files', 'EPERM'))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to remove old result files', code: 'EPERM', cause: undefined, keys: ['code'] }])
        assert.ok(isMountLink(`${fd}/mnt`), '連結須保留')
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
        m.restore()

        let r2 = await run(env)
        assert.strict.deepEqual(r2.res, resOf({ add: [fnA] }))
        assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA1 }))
        assert.strict.deepEqual(walk(fdTgt), { 'keep.txt': 'keep' })
    })

    //R-FSE-06: fdDwStorageTemp、fdDwStorage於下載階段失敗而取消該輪; fdDwAttime、fdDwCurrent本身為連結者由w-dwdata-ftp(1.1.96起)於建構時拒絕
    it('test fsError: 工作資料夾為掛載點型目錄連結時, fdDwStorageTemp、fdDwStorage者本輪取消, fdDwAttime、fdDwCurrent者於建構時以固定訊息reject, 皆不改動連結目標, 換回實體資料夾後下輪成功(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結僅Windows有
        }
        for (let k of ['fdDwStorageTemp', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent']) {
            let env = await initEnv(`base-${k}`)
            setSrv(env, { [fnA]: cA1 })
            fs.rmSync(env.fds[k], { recursive: true })
            let fdTgt = `${env.base}/other/linkTarget` //須不在工作資料夾之同一上層內
            mkTarget(fdTgt)
            mkMountLink(fdTgt, env.fds[k])

            if (k === 'fdDwAttime' || k === 'fdDwCurrent') {
                let msg = await run(env).then(() => 'resolved', (err) => err.message)
                assert.strict.deepEqual([k, msg], [k, `invalid ${k}: must not be a symbolic link or junction`])
            }
            else {
                let r1 = await run(env)
                assert.strict.deepEqual([k, r1.res], [k, resOf({ msgCancel: 'error at proc-callfun-download' })])
            }
            assert.strict.deepEqual([k, walk(env.fds.fdResult)], [k, {}])
            assert.ok(isMountLink(env.fds[k]), '連結須保留')
            assert.strict.deepEqual([k, walk(fdTgt)], [k, { 'keep.txt': 'keep' }])

            fs.rmdirSync(env.fds[k])
            fs.mkdirSync(env.fds[k])
            let r2 = await run(env)
            assert.strict.deepEqual([k, r2.res], [k, resOf({ add: [fnA] })])
            assert.strict.deepEqual([k, r2.result], [k, getRes({ [fnA]: cA1 })])
        }
    })

    //任務狀態資料夾

    //占用任務紀錄資料夾之兩種樣式: 資料夾位置為檔案, 或其紀錄檔fpHash.json位置為資料夾
    let byFile = {
        desc: '位置被檔案占用',
        code: 'ENOTDIR',
        occupy: (fd) => {
            fs.rmSync(fd, { recursive: true })
            fs.writeFileSync(fd, 'occupied', 'utf8')
        },
        chkOccupant: (fd) => {
            assert.strict.deepEqual(fs.readFileSync(fd, 'utf8'), 'occupied')
        },
        release: (fd) => {
            fs.rmSync(fd)
        },
    }
    let byRecord = {
        desc: '紀錄檔位置為資料夾',
        code: 'EISDIR',
        occupy: (fd) => {
            fs.rmSync(`${fd}/fpHash.json`)
            fs.mkdirSync(`${fd}/fpHash.json`)
        },
        chkOccupant: (fd) => {
            assert.ok(fs.lstatSync(`${fd}/fpHash.json`).isDirectory(), '占用之資料夾須保留')
        },
        release: (fd) => {
            fs.rmdirSync(`${fd}/fpHash.json`)
        },
    }
    let casesTask = [
        { tag: 'taskSrcFile', k: 'fdTaskCpSrc', ...byFile },
        { tag: 'taskActualFile', k: 'fdTaskCpActualSrc', ...byFile },
        { tag: 'taskSrcRecord', k: 'fdTaskCpSrc', ...byRecord },
        { tag: 'taskActualRecord', k: 'fdTaskCpActualSrc', ...byRecord },
    ]
    _.each(casesTask, (c) => {
        it(`test fsError: 任務紀錄資料夾${c.k}之${c.desc}時, 本套件之建構以固定訊息reject, 不建立事件流程、不呼叫funDownload亦不改動fdDwCurrent, 排除後下輪成功`, async function() {
            let env = await initEnv(c.tag)
            //第1輪成功, 建立fdDwCurrent等之既有內容
            setSrv(env, { [fnA]: cA1 })
            let r0 = await run(env)
            assert.strict.deepEqual([r0.res, r0.current], [resOf({ add: [fnA] }), getCur({ [fnA]: cA1 })])
            c.occupy(env.fds[c.k])
            setSrv(env, { [fnA]: cA2, [fnB]: cB1 }) //有待處理之變更與新增

            let numDownload = 0
            let funDownload = async() => {
                numDownload++
                return []
            }
            let logs = []
            let push = (o) => logs.push([o.event, o.msg])
            let srLog = { info: push, warn: push, error: push }

            //建構, 須回傳Promise(非同步拋錯)且reject; 若未reject則等該輪結束後判失敗
            let p = null
            assert.doesNotThrow(() => {
                p = WDwdataTweqmp(env.st, { ...env.fds, useShowLog: false, srLog, funDownload })
            })
            assert.ok(p instanceof Promise, '建構須回傳Promise')
            let r1 = await p.then(async(ev) => {
                await new Promise((resolve) => ev.on('end', resolve))
                return 'resolved'
            }, pickErr)
            //訊息為固定字樣(不含路徑), 代碼為wsemi所給之狀態不合代碼, 錯誤物件無cause與其他自有屬性
            assert.strict.deepEqual(r1, { msg: `invalid ${c.k}: can not be created or used as a folder`, code: c.code, cause: undefined, keys: ['code'] })

            //未建立事件流程: 偵測流程若已建立, 會於回傳後約1ms起紀錄與下載, 此處以短觀察窗確認皆未發生
            await w.delay(200)
            assert.strict.deepEqual([numDownload, logs], [0, []])
            assert.strict.deepEqual(readCurrent(env.fds.fdDwCurrent), getCur({ [fnA]: cA1 }))
            assert.strict.deepEqual(walk(env.fds.fdResult), getRes({ [fnA]: cA1 }))
            assert.strict.deepEqual(walk(env.fds.fdDwStorage), { [fnA]: cA1 })
            c.chkOccupant(env.fds[c.k])

            //排除後下輪成功
            c.release(env.fds[c.k])
            let r2 = await run(env)
            assert.strict.deepEqual(r2.res, resOf({ add: [fnB], modify: [fnA] }))
            assert.strict.deepEqual(r2.result, getRes({ [fnA]: cA2, [fnB]: cB1 }))
        })
    })

    //已移除之選項

    it('test fsError: 傳入已移除之選項fdResultTemp時忽略, 不建立亦不清空, 指向檔案或目錄連結亦不影響本輪', async function() {
        let cases = [
            {
                tag: 'oldOptMissing',
                prepare: () => {},
                chk: (p) => {
                    assert.ok(!fs.existsSync(p), '不得建立該資料夾')
                },
            },
            {
                tag: 'oldOptFolder',
                prepare: (p) => {
                    mkTarget(p)
                },
                chk: (p) => {
                    assert.strict.deepEqual(walk(p), { 'keep.txt': 'keep' })
                },
            },
            {
                tag: 'oldOptFile',
                prepare: (p) => {
                    fs.writeFileSync(p, 'occupied', 'utf8')
                },
                chk: (p) => {
                    assert.strict.deepEqual(fs.readFileSync(p, 'utf8'), 'occupied')
                },
            },
            {
                tag: 'oldOptLink',
                prepare: (p, env) => {
                    mkTarget(`${env.base}/linkTarget`)
                    mkJunction(`${env.base}/linkTarget`, p)
                },
                chk: (p, env) => {
                    assert.ok(fs.lstatSync(p).isSymbolicLink(), '連結須保留')
                    assert.strict.deepEqual(walk(`${env.base}/linkTarget`), { 'keep.txt': 'keep' })
                },
            },
        ]
        for (let c of cases) {
            let env = await initEnv(c.tag)
            setSrv(env, { [fnA]: cA1 })
            let fdOld = `${env.base}/oldResultTemp`
            c.prepare(fdOld, env)

            let r1 = await run(env, { fdResultTemp: fdOld })
            assert.strict.deepEqual([c.tag, r1.res], [c.tag, resOf({ add: [fnA] })])
            assert.strict.deepEqual(r1.evs, [])
            assert.strict.deepEqual(r1.result, getRes({ [fnA]: cA1 }))
            c.chk(fdOld, env)
        }
    })

})
