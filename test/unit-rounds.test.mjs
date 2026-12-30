import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import assert from 'assert/strict'
import WDwdataTweqmp from '../src/WDwdataTweqmp.mjs'
import parseData from '../src/parseData.mjs'
import fakeFtpServer from './lib/fakeFtpServer.mjs'
import genEqContent from './lib/genEqContent.mjs'


//自給funDownload者之工作資料夾與比對基準、回傳thenable者之等待、連線資訊之檢測與同時執行之兩輪(README〈Your own funDownload and funGetCurrent〉〈Result of a round〉〈用法〉〈Breaking changes〉與JSDoc所載)
describe('rounds', function() {

    //fdRoot, 本檔測試資料夾
    let fdRoot = path.resolve('test/_tmp/rounds').split(path.sep).join('/')

    //keysFd, 本套件之8個資料夾opt鍵
    let keysFd = ['fdTagRemove', 'fdDwStorageTemp', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']

    //initFds, 各案之工作資料夾(未建立, 由建構時建立)
    let initFds = (tag) => {
        fs.rmSync(`${fdRoot}/${tag}`, { recursive: true, force: true })
        return Object.fromEntries(keysFd.map((k) => [k, `${fdRoot}/${tag}/${k}`]))
    }

    //run, 執行1輪並取得本輪結果
    let run = async(st, opt) => {
        let ev = await WDwdataTweqmp(st, { useShowLog: false, ...opt })
        return new Promise((resolve) => {
            ev.on('end', resolve)
        })
    }

    //cs, 兩檔各版本之內容(觀測時間與測站值相異)
    let cs = {
        a1: genEqContent({ time: '2022-01-11 16:00:00', base: 10 }),
        a2: genEqContent({ time: '2022-02-12 16:00:00', base: 20 }),
        b1: genEqContent({ time: '2022-03-13 16:00:00', base: 30 }),
    }

    //results, fdResult內各項之檔名與內容
    let results = (fd) => {
        return fs.readdirSync(fd).sort().map((id) => [id, ...fs.readdirSync(`${fd}/${id}`).map((fn) => [fn, fs.readFileSync(`${fd}/${id}/${fn}`, 'utf8')])])
    }

    //resultOf, 內容c所應寫出之結果檔
    let resultOf = (id, c) => {
        let eq = parseData(c)
        return [id, [`${eq.id}.json`, JSON.stringify(eq)]]
    }

    before(function() {
        fs.mkdirSync(fdRoot, { recursive: true })
    })
    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //README〈用法〉: 範例須可照抄執行, 且輸出與範例內各'// => '註解逐行相同(第二輪為no difference)
    it('README〈用法〉之範例可連跑兩輪, 輸出與其註解逐行相同, 第二輪為no difference', async function() {
        let md = fs.readFileSync('README.md', 'utf8').replace(/\r\n/g, '\n')
        let code = md.split('\n## 用法\n')[1].split('\n## ')[0].split('```alias\n')[1].split('\n```')[0]
        let wants = code.split('\n').filter((s) => s.startsWith('// => ')).map((s) => s.slice('// => '.length))
        assert.equal(wants.length, 3)

        //以本地src取代套件名, 於空資料夾執行
        let nameSrc = `'w-dwdata-tweqmp/src/WDwdataTweqmp.mjs'`
        assert.equal(code.split(nameSrc).length, 2)
        let fd = `${fdRoot}/readme`
        fs.mkdirSync(`${fd}/cwd`, { recursive: true })
        fs.writeFileSync(`${fd}/run.mjs`, code.replace(nameSrc, `'../../../../src/WDwdataTweqmp.mjs'`), 'utf8')

        let r = spawnSync(process.execPath, ['../run.mjs'], { cwd: `${fd}/cwd`, encoding: 'utf8', timeout: 60000, windowsHide: true })
        assert.deepEqual({ status: r.status, stderr: r.stderr, lines: r.stdout.trim().split('\n').map((s) => s.trim()) }, { status: 0, stderr: '', lines: wants })
    })

    //JSDoc: 自給funDownload者, 本套件不將其下載檔搬入fdDwStorage、不清空fdDwStorageTemp; 比對基準須由自給之funGetCurrent提供
    it('自給funDownload而未給funGetCurrent時, 下載檔不搬入fdDwStorage亦不自fdDwStorageTemp移除, 預設比對基準(fdDwStorage)恆為空, 相同清單於第二輪仍全部視為新增', async function() {
        let fds = initFds('noCurrent')
        let opt = {
            ...fds,
            funDownload: async() => {
                fs.writeFileSync(`${fds.fdDwStorageTemp}/a.txt`, cs.a1, 'utf8')
                return [{ id: 'a.txt', hash: 'v1' }]
            },
        }
        let outs = []
        for (let k = 0; k < 2; k++) {
            outs.push({
                res: await run({}, opt),
                storage: fs.readdirSync(fds.fdDwStorage),
                temp: fs.readdirSync(fds.fdDwStorageTemp),
                result: results(fds.fdResult),
            })
        }
        let want = {
            res: { success: { add: ['a.txt'], modify: [], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 1, numModify: 0, numSame: 0 } },
            storage: [],
            temp: ['a.txt'],
            result: [resultOf('a.txt', cs.a1)],
        }
        assert.deepEqual(outs, [want, want])
    })

    //自給funDownload與funGetCurrent依〈用法〉之作法: 各輪只處理有差異之項
    it('自給funDownload寫出fdDwAttime且funGetCurrent讀取fdDwCurrent時, 各輪只處理有差異之項: 新增、無差異、更新、刪除', async function() {
        let fds = initFds('withCurrent')
        let files = {}
        let clean = (fd) => {
            for (let name of fs.readdirSync(fd)) {
                fs.unlinkSync(`${fd}/${name}`)
            }
        }
        let opt = {
            ...fds,
            funDownload: async() => {
                clean(fds.fdDwStorageTemp)
                clean(fds.fdDwAttime)
                return Object.entries(files).map(([id, ver]) => {
                    let item = { id, hash: ver }
                    fs.writeFileSync(`${fds.fdDwStorageTemp}/${id}`, cs[ver], 'utf8')
                    fs.writeFileSync(`${fds.fdDwAttime}/${id}.json`, JSON.stringify(item), 'utf8')
                    return item
                })
            },
            funGetCurrent: async() => {
                return fs.readdirSync(fds.fdDwCurrent).map((name) => JSON.parse(fs.readFileSync(`${fds.fdDwCurrent}/${name}`, 'utf8')))
            },
        }
        let outs = []
        for (let v of [{ 'a.txt': 'a1', 'b.txt': 'b1' }, { 'a.txt': 'a1', 'b.txt': 'b1' }, { 'a.txt': 'a2', 'b.txt': 'b1' }, { 'a.txt': 'a2' }]) {
            files = v
            outs.push([await run({}, opt), results(fds.fdResult)])
        }
        assert.deepEqual(outs, [
            [
                { success: { add: ['a.txt', 'b.txt'], modify: [], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 2, numModify: 0, numSame: 0 } },
                [resultOf('a.txt', cs.a1), resultOf('b.txt', cs.b1)],
            ],
            [
                { success: { add: [], modify: [], remove: [] }, failed: [], msgCancel: 'no difference', compare: { numRemove: 0, numAdd: 0, numModify: 0, numSame: 2 } },
                [resultOf('a.txt', cs.a1), resultOf('b.txt', cs.b1)],
            ],
            [
                { success: { add: [], modify: ['a.txt'], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 0, numModify: 1, numSame: 1 } },
                [resultOf('a.txt', cs.a2), resultOf('b.txt', cs.b1)],
            ],
            [
                { success: { add: [], modify: [], remove: ['b.txt'] }, failed: [], msgCancel: '', compare: { numRemove: 1, numAdd: 0, numModify: 0, numSame: 1 } },
                [resultOf('a.txt', cs.a2)],
            ],
        ])
    })

    //README〈Breaking changes〉: 自給函數回傳有then函數之物件(非原生Promise)者, 等待其完成, 其失敗同Promise之reject
    it('自給之5個函數回傳thenable者皆等待其完成: 依序執行不重疊, 失敗者該項列failed', async function() {
        let fds = initFds('thenable')
        let logs = []

        //later, 回傳thenable: 被等待時才於稍後完成, 完成時記錄; err有值者以其失敗
        let later = (name, value, err = null) => {
            logs.push(`${name} start`)
            return {
                then: (resolve, reject) => {
                    setTimeout(() => {
                        logs.push(`${name} end`)
                        if (err !== null) {
                            reject(err)
                            return
                        }
                        resolve(value)
                    }, 5)
                },
            }
        }
        let r = await run({}, {
            ...fds,
            funDownload: () => later('download', [{ id: 'add', hash: '1' }, { id: 'bad', hash: '1' }, { id: 'mod', hash: '2' }]),
            funGetCurrent: () => later('current', [{ id: 'mod', hash: '1' }, { id: 'rem', hash: '1' }]),
            funAdd: (v) => later(v.id, undefined, v.id === 'bad' ? new Error('bad item') : null),
            funModify: (v) => later(v.id),
            funRemove: (v) => later(v.id),
        })
        assert.deepEqual(r, {
            success: { add: ['add'], modify: ['mod'], remove: ['rem'] },
            failed: [{ id: 'bad', mode: 'add', event: 'proc-add-callfun-add', msg: 'funAdd failed' }],
            msgCancel: '',
            compare: { numRemove: 1, numAdd: 2, numModify: 1, numSame: 0 },
        })
        //每一函數之完成皆緊接其開始: 前一個未完成前不開始下一個
        assert.equal(logs.length, 12)
        assert.deepEqual(logs.filter((v, i) => i % 2 === 0).map((v) => v.replace(' start', ' end')), logs.filter((v, i) => i % 2 === 1))
    })

    //README〈Breaking changes〉與JSDoc: 使用預設下載函數時, 無效之st於建立任何資料夾前拒絕
    it('使用預設下載函數而st無效(非一般物件、未給hostname)時, 建構即reject固定訊息, 不建立任何資料夾; 自給funDownload者不檢測st', async function() {
        let outs = []
        for (let st of [undefined, null, 'x', {}, { hostname: '' }]) {
            let fds = initFds('badSt')
            let msg = await run(st, fds).then(() => 'resolved', (err) => err.message)
            outs.push([msg, fs.existsSync(`${fdRoot}/badSt`)])
        }
        let msgSt = 'invalid st: must be a readable object'
        let msgHost = 'invalid st.hostname: must be a non-empty string'
        assert.deepEqual(outs, [[msgSt, false], [msgSt, false], [msgSt, false], [msgHost, false], [msgHost, false]])

        let fds = initFds('badSt')
        let r = await run(undefined, { ...fds, funDownload: async() => [{ id: 'k', hash: '1' }], funGetCurrent: async() => [{ id: 'k', hash: '1' }] })
        assert.equal(r.msgCancel, 'no difference')
    })

    //README〈Breaking changes〉: 同一行程內兩輪同時使用同一fdDwStorageTemp時, 後到之輪取消; 前一輪不受影響
    it('同一行程內兩輪之預設下載同時使用同一fdDwStorageTemp時, 後到之輪取消而前一輪照常完成', async function() {
        let fdSrv = `${fdRoot}/srv`
        fs.mkdirSync(fdSrv, { recursive: true })
        fs.writeFileSync(`${fdSrv}/a.txt`, cs.a1, 'utf8')
        let srv = await fakeFtpServer({ fdRoot: fdSrv })
        try {
            let st = { transportation: 'FTP', hostname: '127.0.0.1', port: srv.port, username: 'u1', password: 'p1', fdIni: '.' }
            let fds1 = initFds('same1')
            let fds2 = { ...initFds('same2'), fdDwStorageTemp: fds1.fdDwStorageTemp }
            let rs = await Promise.all([
                run({ ...st, fdDownloadTemp: `${fdRoot}/wftp1` }, fds1),
                run({ ...st, fdDownloadTemp: `${fdRoot}/wftp2` }, fds2),
            ])
            assert.deepEqual(rs, [
                { success: { add: ['a.txt'], modify: [], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 1, numModify: 0, numSame: 0 } },
                { success: { add: [], modify: [], remove: [] }, failed: [], msgCancel: 'error at proc-callfun-download', compare: null },
            ])
            assert.deepEqual(results(fds1.fdResult), [resultOf('a.txt', cs.a1)])
        }
        finally {
            await srv.close()
        }
    })

})
