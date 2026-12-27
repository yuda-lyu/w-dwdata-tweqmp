import fs from 'fs'
import path from 'path'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert'
import isFileName from 'wsemi/src/isFileName.mjs'
import WDwdataTweqmp from '../src/WDwdataTweqmp.mjs'
import parseData from '../src/parseData.mjs'
import genEqContent from './lib/genEqContent.mjs'


//規格(sgud/rule/rulebook.md之R-ID): 預設funRemove、funAdd、funModify以主鍵值組結果路徑前, 要求主鍵值字串化後為單一名稱(非空、非'.'與'..'、不含'/'、反斜線與NUL; Windows上亦不含冒號、< > " | ? * 與控制字元U+0001至U+001F; 判定為wsemi之isFileName, 平台依執行環境), 且組出之路徑嚴格位於fdResult內(wsemi之isPathInside);
//不符者該項列failed(固定訊息, 不回顯主鍵值)、不碰任何檔案、不取消本輪(其他項照常處理); 符合者照常處理
//例外: 主鍵值不是非空字串或有限數字(如''、null、undefined、NaN)者, 於比對階段取消該輪(w-data-scheduler之行為), 不列入failed, 三個處理函數皆不被呼叫
//以自訂funDownload與funGetCurrent指定主鍵值, 不連任何服務; 結果資料夾置於深層, 其周圍放置旁檔, 比對整棵夾具快照
describe('itemId', function() {

    //fdRoot, 本檔測試資料夾
    let fdRoot = './test/_tmp/itemId'

    let msgName = 'invalid id: must be a single file or folder name'
    let msgInside = 'invalid id: result folder must be inside fdResult'

    //idsBad, 不符主鍵值限制者
    let idsBad = ['.', '..', '../x', '..\\x', 'a/b', 'a\\b', 'x\0y']

    //idsOk, 符合限制者(含以'.'或'..'起首之一般名稱)
    let idsOk = ['..x', '.x', 'n 1', '310001-townshipInt-All.txt']

    //idsColon, 含冒號者(含磁碟代號與NTFS資料流寫法), 僅Windows不符限制
    let idsColon = ['x:y', 'keep::$INDEX_ALLOCATION', 'keep:$I30:$INDEX_ALLOCATION', 'keep:s', 's3.txt::$DATA', '..::$INDEX_ALLOCATION', 'C:']

    //idsWinChar, 含Windows檔名不允許之字元者(各字元1筆, 控制字元取兩端與中間值), 僅Windows不符限制; 各筆相異且不含冒號
    let idsWinChar = ['a<1', 'b>2', 'c"3', 'd|4', 'e?5', 'f*6', 'g\u00017', 'h\t8', 'i\n9', 'j\u001f0']

    //cOf, 各主鍵值各版本之下載檔內容(觀測時間與測站值相異)
    let cOf = (i, ver) => {
        return genEqContent({ time: `2022-0${ver}-1${i} 16:00:00`, base: ver * 100 + i * 10 })
    }

    //snap, 不跟隨連結地擷取資料夾之整棵快照(含空資料夾)
    let snap = (fd, rel = '', r = {}) => {
        for (let name of fs.readdirSync(`${fd}${rel}`).sort()) {
            let relSub = `${rel}/${name}`
            let st = fs.lstatSync(`${fd}${relSub}`)
            if (st.isSymbolicLink()) {
                r[relSub.slice(1)] = '<link>'
            }
            else if (st.isDirectory()) {
                r[relSub.slice(1)] = '<dir>'
                snap(fd, relSub, r)
            }
            else {
                r[relSub.slice(1)] = fs.readFileSync(`${fd}${relSub}`, 'utf8')
            }
        }
        return r
    }

    //initEnv, 結果資料夾置於fdOuter/L2/result, 各層放旁檔; 其餘工作資料夾置於fdOuter之外
    let initEnv = (tag) => {
        let base = `${fdRoot}/${tag}`
        fs.rmSync(base, { recursive: true, force: true })
        let fdOuter = `${base}/L1`
        let fds = {}
        _.each(['fdTagRemove', 'fdDwStorageTemp', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => {
            fds[k] = `${base}/${k}`
            fs.mkdirSync(fds[k], { recursive: true })
        })
        fds.fdResult = `${fdOuter}/L2/result`
        fs.mkdirSync(`${fds.fdResult}/keep`, { recursive: true })
        fs.mkdirSync(`${fdOuter}/L2/other`, { recursive: true })
        fs.writeFileSync(`${fdOuter}/s1.txt`, 's1', 'utf8')
        fs.writeFileSync(`${fdOuter}/L2/s2.txt`, 's2', 'utf8')
        fs.writeFileSync(`${fdOuter}/L2/other/o.txt`, 'o', 'utf8')
        fs.writeFileSync(`${fds.fdResult}/s3.txt`, 's3', 'utf8')
        fs.writeFileSync(`${fds.fdResult}/keep/k.txt`, 'k', 'utf8')
        return { base, fdOuter, fds }
    }

    //writeSrc, 於fdDwStorageTemp寫入主鍵值對應之下載檔(僅限能解析為一般檔案之主鍵值), 使檢查若晚於讀檔或缺少時可被觀察
    let writeSrc = (env, id, c) => {
        try {
            let fp = path.join(env.fds.fdDwStorageTemp, id)
            fs.mkdirSync(path.dirname(fp), { recursive: true })
            fs.writeFileSync(fp, c, 'utf8')
        }
        catch (err) {
            //指向資料夾或含NUL者無法寫入
        }
    }

    //run, 執行一輪: cur為既有數據清單, att為本次下載清單, srcs為本次下載檔(主鍵值對內容)
    let run = async(env, { cur, att, srcs = [], opt = {} }) => {
        let funDownload = async() => {
            _.each(srcs, ([id, c]) => {
                writeSrc(env, id, c)
            })
            return att.map((v) => ({ ...v }))
        }
        let funGetCurrent = async() => {
            return cur.map((v) => ({ ...v }))
        }
        let pm = w.genPm()
        let evs = []
        let ev = await WDwdataTweqmp({}, {
            ...env.fds,
            useShowLog: false,
            funDownload,
            funGetCurrent,
            ...opt,
        })
        ev.on('change', (msg) => {
            if (msg.type !== 'info' || msg.event.startsWith('cancel-stage')) {
                evs.push({ ...msg })
            }
        })
        ev.on('end', (res) => {
            pm.resolve({ res, evs })
        })
        return pm
    }

    let evNames = {
        add: { event: 'proc-add-callfun-add', msgFail: 'funAdd failed' },
        modify: { event: 'proc-diff-callfun-modify', msgFail: 'funModify failed' },
        remove: { event: 'proc-remove-callfun-remove', msgFail: 'funRemove failed' },
    }

    //keeper, 兩清單皆有且相同之項, 使本次下載清單非空且該項不處理
    let keeper = { id: 'keeper', hash: 'k' }

    let toItems = (ids, hash) => {
        return ids.map((id) => ({ id, hash }))
    }

    //chkAllFail, 本輪mode模式之各主鍵值皆列failed, 錯誤訊息為固定詞彙msg, 且fdOuter快照不變
    let chkAllFail = (r, mode, ids, msg) => {
        let sortById = (vs) => _.sortBy(vs, 'id')
        assert.strict.deepEqual(r.res.success, { add: [], modify: [], remove: [] })
        assert.strict.deepEqual(r.res.msgCancel, '')
        assert.strict.deepEqual(sortById(r.res.failed), sortById(ids.map((id) => ({ id, mode, event: evNames[mode].event, msg: evNames[mode].msgFail }))))
        let errs = r.evs.filter((v) => v.type === 'error')
        assert.strict.deepEqual(sortById(errs), sortById(ids.map((id) => ({ type: 'error', event: evNames[mode].event, id, msg }))))
    }

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    it('test itemId: 預設funAdd遇不符限制之主鍵值時, 各項列failed(固定訊息, 不回顯主鍵值)且不碰任何檔案', async function() {
        let env = initEnv('add')
        let before = snap(env.fdOuter)
        let r = await run(env, {
            cur: [keeper],
            att: [keeper, ...toItems(idsBad, 'new')],
            srcs: idsBad.map((id, i) => [id, cOf(i, 1)]),
        })
        chkAllFail(r, 'add', idsBad, msgName)
        assert.strict.deepEqual(snap(env.fdOuter), before)
    })

    it('test itemId: 預設funModify遇不符限制之主鍵值時, 各項列failed且不碰任何檔案', async function() {
        let env = initEnv('modify')
        let before = snap(env.fdOuter)
        let r = await run(env, {
            cur: [keeper, ...toItems(idsBad, 'old')],
            att: [keeper, ...toItems(idsBad, 'new')],
            srcs: idsBad.map((id, i) => [id, cOf(i, 2)]),
        })
        chkAllFail(r, 'modify', idsBad, msgName)
        assert.strict.deepEqual(snap(env.fdOuter), before)
    })

    it('test itemId: 預設funRemove遇不符限制之主鍵值時, 各項列failed且不碰任何檔案', async function() {
        let env = initEnv('remove')
        let before = snap(env.fdOuter)
        let r = await run(env, {
            cur: [keeper, ...toItems(idsBad, 'old')],
            att: [keeper],
        })
        chkAllFail(r, 'remove', idsBad, msgName)
        assert.strict.deepEqual(snap(env.fdOuter), before)
    })

    //非空字串或有限數字以外之主鍵值不進入逐項處理: 任一清單含此項即取消該輪, 同輪之一般項亦不處理(JSDoc與README所載之例外)
    for (let [title, get] of [
        ['本次下載清單', (id) => ({ cur: [keeper], att: [keeper, { id, hash: 'new' }, { id: 'n1', hash: 'new' }] })],
        ['既有清單', (id) => ({ cur: [keeper, { id, hash: 'old' }], att: [keeper, { id: 'n1', hash: 'new' }] })],
    ]) {
        it(`test itemId: ${title}含主鍵值不是非空字串或有限數字(空字串、null、undefined、NaN)之項時, 於比對階段取消該輪, 不列failed、不處理同輪之一般項、不碰任何檔案`, async function() {
            let outs = []
            let wants = []
            for (let [name, id] of [['空字串', ''], ['null', null], ['undefined', undefined], ['NaN', NaN]]) {
                let env = initEnv(`invalid_${title === '本次下載清單' ? 'att' : 'cur'}`)
                let before = snap(env.fdOuter)
                let r = await run(env, { ...get(id), srcs: [['n1', cOf(1, 1)]] })
                outs.push({
                    name,
                    res: r.res,
                    files: snap(env.fdOuter),
                    current: fs.readdirSync(env.fds.fdDwCurrent),
                    storage: fs.readdirSync(env.fds.fdDwStorage),
                })
                wants.push({
                    name,
                    res: {
                        success: { add: [], modify: [], remove: [] },
                        failed: [],
                        msgCancel: 'error at proc-compare', //proc-compare即比對階段
                    },
                    files: before,
                    current: [], //不更新
                    storage: [], //不更新
                })
            }
            assert.strict.deepEqual(outs, wants)
        })
    }

    //R-ID-01: 保留裝置名與以點、空白結尾者不由名稱檢查拒收; 其結果資料夾由wsemi 1.9.128起之建立類函數拒絕(無code), 舊版所留者仍可由預設funRemove刪除
    it('test itemId: Windows上主鍵值為保留裝置名或以點、空白結尾時, 預設funAdd與funModify使該項列failed而既有結果不變, 預設funRemove仍可刪除舊有之結果資料夾, 他項照常', async function() {
        if (process.platform !== 'win32') {
            this.skip() //其他平台為一般名稱
        }
        let ids = ['CON', 'x.', 'y ']
        let env = initEnv('oddName')
        let idsAll = [...ids, 'con.a']
        let att = (hash) => [keeper, ...toItems(idsAll, hash)]
        let run2 = async(cur, ver) => {
            let r = await run(env, { cur, att: att(`v${ver}`), srcs: idsAll.map((id, i) => [id, cOf(i, ver)]) })
            return {
                success: r.res.success,
                msgCancel: r.res.msgCancel,
                failed: _.map(_.sortBy(r.res.failed, 'id'), (v) => [v.mode, v.id]),
                errs: _.map(_.sortBy(r.evs.filter((v) => v.type === 'error'), 'id'), (v) => _.omit(v, ['type', 'event'])),
            }
        }
        let fdResult = env.fds.fdResult

        let r1 = await run2([keeper], 1)
        assert.strict.deepEqual(r1, {
            success: { add: ['con.a'], modify: [], remove: [] },
            msgCancel: '',
            failed: ids.map((id) => ['add', id]),
            errs: ids.map((id) => ({ id, msg: 'failed to create result folder' })),
        })
        assert.strict.deepEqual(fs.readdirSync(fdResult).sort(), ['con.a', 'keep', 's3.txt'])

        //舊版所產生之結果
        ids.forEach((id, i) => {
            fs.mkdirSync(`${fdResult}/${id}`)
            fs.writeFileSync(`${fdResult}/${id}/old.json`, `old ${i}`, 'utf8')
        })
        let r2 = await run2(att('v1'), 2)
        assert.strict.deepEqual(r2, {
            success: { add: [], modify: ['con.a'], remove: [] },
            msgCancel: '',
            failed: ids.map((id) => ['modify', id]),
            errs: ids.map((id) => ({ id, msg: 'failed to write result file' })),
        })
        ids.forEach((id, i) => {
            assert.strict.deepEqual(fs.readdirSync(`${fdResult}/${id}`), ['old.json'])
            assert.strict.deepEqual(fs.readFileSync(`${fdResult}/${id}/old.json`, 'utf8'), `old ${i}`)
        })

        let r3 = await run(env, { cur: att('v2'), att: [keeper] })
        assert.strict.deepEqual([_.sortBy(r3.res.success.remove), r3.res.failed], [_.sortBy(idsAll), []])
        assert.strict.deepEqual(fs.readdirSync(fdResult).sort(), ['keep', 's3.txt'])
    })

    //對照: 有限數字不屬例外, 以其字串為名稱照常處理
    it('test itemId: 主鍵值為有限數字(0、1.5)之項不取消該輪, 以其字串為名稱照常新增', async function() {
        let env = initEnv('number')
        let before = snap(env.fds.fdResult)
        let r = await run(env, {
            cur: [keeper],
            att: [keeper, ...toItems([0, 1.5], 'new')],
            srcs: [['0', cOf(1, 1)], ['1.5', cOf(2, 1)]],
        })
        assert.strict.deepEqual({ ...r.res, success: { ...r.res.success, add: _.sortBy(r.res.success.add) } }, {
            success: { add: [0, 1.5], modify: [], remove: [] },
            failed: [],
            msgCancel: '',
        })
        let after = { ...before }
        for (let [id, i] of [['0', 1], ['1.5', 2]]) {
            let eq = parseData(cOf(i, 1))
            after[id] = '<dir>'
            after[`${id}/${eq.id}.json`] = JSON.stringify(eq)
        }
        assert.strict.deepEqual(snap(env.fds.fdResult), after)
    })

    //含冒號之主鍵值於三種模式各自一案, 使任一模式之缺陷各自可見
    let argsColon = {
        add: () => ({ cur: [keeper], att: [keeper, ...toItems(idsColon, 'new')], srcs: idsColon.map((id, i) => [id, cOf(i, 3)]) }),
        modify: () => ({ cur: [keeper, ...toItems(idsColon, 'old')], att: [keeper, ...toItems(idsColon, 'new')], srcs: idsColon.map((id, i) => [id, cOf(i, 4)]) }),
        remove: () => ({ cur: [keeper, ...toItems(idsColon, 'old')], att: [keeper] }),
    }
    _.each({ add: 'funAdd', modify: 'funModify', remove: 'funRemove' }, (nameFun, mode) => {
        it(`test itemId: 預設${nameFun}遇含冒號之主鍵值時, 各項列failed且結果夾內其他項目與上層不變(僅Windows)`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //非Windows上冒號為合法檔名字元, 由isFileName之平台參數案驗證
            }
            let env = initEnv(`colon-${mode}`)
            let before = snap(env.fdOuter)
            let r = await run(env, argsColon[mode]())
            assert.strict.deepEqual(snap(env.fdOuter), before)
            chkAllFail(r, mode, idsColon, msgName)
        })
    })

    //idGood, 與不符限制之項同輪處理之一般項
    let idGood = '310009-townshipInt-All.txt'

    //resFolderOf, fdResult內某項處理後之預期快照內容
    let resFolderOf = (id, c) => {
        let eq = parseData(c)
        return { [id]: '<dir>', [`${id}/${eq.id}.json`]: JSON.stringify(eq) }
    }

    _.each({ add: 'funAdd', modify: 'funModify', remove: 'funRemove' }, (nameFun, mode) => {
        it(`test itemId: 預設${nameFun}遇含Windows禁用字元之主鍵值時, 各項列failed(固定訊息)且不碰任何檔案, 不取消本輪, 同輪一般項照常(僅Windows)`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //非Windows上此類字元為合法檔名字元, 由平台參數案與平台注入案驗證
            }
            let env = initEnv(`winchar-${mode}`)
            let cNew = cOf(0, 6)
            if (mode !== 'add') {
                fs.mkdirSync(`${env.fds.fdResult}/${idGood}`)
                fs.writeFileSync(`${env.fds.fdResult}/${idGood}/old.json`, 'old', 'utf8')
            }
            let before = snap(env.fds.fdResult)
            let beforeOuter = snap(env.fdOuter)

            //一般項排在不符限制之項之後, 使任一項之失敗中止本輪時可被觀察
            let ids = [...idsWinChar, idGood]
            let args = {
                add: { cur: [keeper], att: [keeper, ...toItems(ids, 'new')], srcs: [[idGood, cNew]] },
                modify: { cur: [keeper, ...toItems(ids, 'old')], att: [keeper, ...toItems(ids, 'new')], srcs: [[idGood, cNew]] },
                remove: { cur: [keeper, ...toItems(ids, 'old')], att: [keeper] },
            }[mode]
            let r = await run(env, args)

            assert.strict.deepEqual(r.res.msgCancel, '')
            assert.strict.deepEqual(r.res.success, { add: [], modify: [], remove: [], [mode]: [idGood] })
            let sortById = (vs) => _.sortBy(vs, 'id')
            assert.strict.deepEqual(sortById(r.res.failed), sortById(idsWinChar.map((id) => ({ id, mode, event: evNames[mode].event, msg: evNames[mode].msgFail }))))
            assert.strict.deepEqual(sortById(r.evs.filter((v) => v.type === 'error')), sortById(idsWinChar.map((id) => ({ type: 'error', event: evNames[mode].event, id, msg: msgName }))))

            let expected = mode === 'remove' ? _.omit(before, [idGood, `${idGood}/old.json`]) : { ..._.omit(before, [`${idGood}/old.json`]), ...resFolderOf(idGood, cNew) }
            assert.strict.deepEqual(snap(env.fds.fdResult), expected)
            //結果資料夾以外之周圍項目不變
            let outside = (s) => _.omitBy(s, (v, k) => k === 'L2/result' || k.startsWith('L2/result/'))
            assert.strict.deepEqual(outside(snap(env.fdOuter)), outside(beforeOuter))
        })
    })

    //withPlatform, 於fn執行期間將process.platform改為p(本套件之主鍵值檢查依process.platform取平台), 結束後還原
    let withPlatform = async(p, fn) => {
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        Object.defineProperty(process, 'platform', { ...desc, value: p })
        try {
            return await fn()
        }
        finally {
            Object.defineProperty(process, 'platform', desc)
        }
    }

    it('test itemId: 主鍵值檢查之平台依process.platform: 注入linux時含Windows禁用字元與冒號者通過檢查(預設funRemove視不存在為已刪除), 注入win32時列failed', async function() {
        let ids = ['a<1', 'e?5', 'x:y']
        let real = process.platform

        let env = initEnv('platform')
        let before = snap(env.fdOuter)
        let args = { cur: [keeper, ...toItems(ids, 'old')], att: [keeper] }

        let rPosix = await withPlatform('linux', () => run(env, args))
        assert.strict.deepEqual([...rPosix.res.success.remove].sort(), [...ids].sort())
        assert.strict.deepEqual(rPosix.res.failed, [])
        assert.strict.deepEqual(snap(env.fdOuter), before)

        let rWin = await withPlatform('win32', () => run(env, args))
        chkAllFail(rWin, 'remove', ids, msgName)
        assert.strict.deepEqual(snap(env.fdOuter), before)

        assert.strict.deepEqual(process.platform, real)
    })

    it('test itemId: 尾端之點或空白與保留裝置名之主鍵值於Windows亦不另拒(僅以預設funRemove之不存在項驗判定, 不建立此類名稱)', async function() {
        let ids = ['x.', 'x ', 'CON', 'nul.txt']
        let env = initEnv('notStrict')
        let before = snap(env.fdOuter)

        let r = await withPlatform('win32', () => run(env, { cur: [keeper, ...toItems(ids, 'old')], att: [keeper] }))
        assert.strict.deepEqual([...r.res.success.remove].sort(), [...ids].sort())
        assert.strict.deepEqual(r.res.failed, [])
        assert.strict.deepEqual(snap(env.fdOuter), before)
    })

    it('test isFileName: 冒號與Windows禁用字元僅Windows拒收, 非Windows照舊可用; 其餘限制各平台一致(平台以參數注入, 預設為執行平台)', function() {
        let pick = (id) => [id, isFileName(id, { platform: 'linux' }), isFileName(id, { platform: 'darwin' }), isFileName(id, { platform: 'win32' })]
        for (let id of [...idsColon, 'a:', ':', ...idsWinChar, '<', '>', '"', '|', '?', '*', '\u0001', '\u001f']) {
            assert.strict.deepEqual(pick(id), [id, true, true, false])
        }
        for (let id of idsOk) {
            assert.strict.deepEqual(pick(id), [id, true, true, true])
        }
        //禁用範圍之外之相鄰字元各平台皆可用(U+0020空白、U+007F、U+0080, 及其他標點)
        for (let id of ['a b', 'a\u007fb', 'a\u0080b', 'a\'b', 'a;b', 'a=b', 'a(b)', 'a#%&{}$!@+`~b']) {
            assert.strict.deepEqual(pick(id), [id, true, true, true])
        }
        //尾端之點或空白與保留裝置名不另拒(僅驗判定, 不於磁碟建立此類名稱)
        for (let id of ['x.', 'x ', 'CON', 'nul.txt']) {
            assert.strict.deepEqual(pick(id), [id, true, true, true])
        }
        for (let id of ['', ...idsBad]) {
            assert.strict.deepEqual(pick(id), [id, false, false, false])
        }
        assert.strict.deepEqual(isFileName('x:y'), process.platform !== 'win32')
        assert.strict.deepEqual(isFileName('a?b'), process.platform !== 'win32')
    })

    it('test itemId: 符合限制之主鍵值(含以點起首者)照常新增、變更與刪除', async function() {
        let env = initEnv('ok')
        let before = snap(env.fds.fdResult)
        let resOf = (ver) => {
            let r = {}
            _.each(idsOk, (id, i) => {
                let eq = parseData(cOf(i, ver))
                r[id] = '<dir>'
                r[`${id}/${eq.id}.json`] = JSON.stringify(eq)
            })
            return r
        }

        let r1 = await run(env, { cur: [keeper], att: [keeper, ...toItems(idsOk, 'v1')], srcs: idsOk.map((id, i) => [id, cOf(i, 1)]) })
        assert.strict.deepEqual([...r1.res.success.add].sort(), [...idsOk].sort())
        assert.strict.deepEqual(r1.res.failed, [])
        assert.strict.deepEqual(snap(env.fds.fdResult), { ...before, ...resOf(1) })

        let r2 = await run(env, { cur: [keeper, ...toItems(idsOk, 'v1')], att: [keeper, ...toItems(idsOk, 'v2')], srcs: idsOk.map((id, i) => [id, cOf(i, 2)]) })
        assert.strict.deepEqual([...r2.res.success.modify].sort(), [...idsOk].sort())
        assert.strict.deepEqual(snap(env.fds.fdResult), { ...before, ...resOf(2) })

        let r3 = await run(env, { cur: [keeper, ...toItems(idsOk, 'v2')], att: [keeper] })
        assert.strict.deepEqual([...r3.res.success.remove].sort(), [...idsOk].sort())
        assert.strict.deepEqual(snap(env.fds.fdResult), before)
    })

    it('test itemId: fdResult為磁碟機相對路徑時組出之路徑不在fdResult內, 該項列failed(僅Windows)', async function() {
        if (process.platform !== 'win32') {
            this.skip() //磁碟機相對路徑僅Windows有
        }
        let env = initEnv('inside')
        let drive = path.parse(path.resolve('.')).root.slice(0, 2) //如'C:'
        let idGhost = `tweqmp-itemId-${process.pid}-${Date.now().toString(36)}`
        assert.ok(!fs.existsSync(`${drive}/${idGhost}`), '磁碟根目錄不得已有同名項目')

        //'C:'指該磁碟之目前工作目錄: 八個工作資料夾互相包含者由w-dwdata-ftp於建構時拒絕, 故執行期間切至不含其他工作資料夾之空資料夾, 其他工作資料夾改給絕對路徑
        let fdCwd = path.resolve(`${env.base}/cwd`)
        fs.mkdirSync(fdCwd, { recursive: true })
        env.fds = _.mapValues(env.fds, (fd) => path.resolve(fd))
        let cwdOri = process.cwd()
        process.chdir(fdCwd)
        try {

            //僅刪除項(不新增與變更), 使任何情形下皆不寫入磁碟根目錄
            let r = await run(env, {
                cur: [keeper, { id: idGhost, hash: 'old' }],
                att: [keeper],
                opt: { fdResult: drive },
            })
            chkAllFail(r, 'remove', [idGhost], msgInside)
            assert.deepStrictEqual(fs.readdirSync(fdCwd), [], '磁碟機相對路徑所指之資料夾不得有寫入')
        }
        finally {
            process.chdir(cwdOri)
        }
    })

})
