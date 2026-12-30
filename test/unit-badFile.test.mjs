import fs from 'fs'
import util from 'util'
import crypto from 'crypto'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert'
import WDwdataTweqmp from '../src/WDwdataTweqmp.mjs'
import fakeFtpServer from './lib/fakeFtpServer.mjs'
import genEqContent from './lib/genEqContent.mjs'


//規格(sgud/rule/rulebook.md之R-DEF): 預設funAdd與funModify遇內容殘缺之下載檔(傳輸中斷之殘檔等)時, 拋出checkData之固定詞彙訊息(不含內容), 該項列failed:
//不寫出任何結果、不動既有結果、不進fdDwCurrent、不搬入fdDwStorage, 同輪其餘項照常處理, 下輪重試; 遠端檔長期殘缺者每輪回報失敗
describe('badFile', function() {

    //evsKeep, 僅比對與數據檔處理相關之事件(含舊版殘檔略過事件名, 現行不得發出)
    let evsKeep = [
        'proc-add-callfun-add',
        'proc-diff-callfun-modify',
        'proc-add-check-data',
        'proc-diff-check-data',
        'fail-items-stage-main',
        'cancel-stage-main',
        'end',
    ]

    //snapTree, 擷取fdResult內各資料夾及其檔案內容, 供比對結果是否被寫出或被動到
    let snapTree = (fd) => {
        let r = {}
        for (let name of fs.readdirSync(fd)) {
            let fdSub = `${fd}/${name}`
            r[name] = {}
            for (let fn of fs.readdirSync(fdSub)) {
                r[name][fn] = fs.readFileSync(`${fdSub}/${fn}`, 'utf8')
            }
        }
        return r
    }

    //readStorage, 儲存區內各數據檔內容
    let readStorage = (fd) => {
        return _.fromPairs(_.map(fs.readdirSync(fd), (fn) => [fn, fs.readFileSync(`${fd}/${fn}`, 'utf8')]))
    }

    //readCurrent, fdDwCurrent內各hash數據檔(主鍵值對hash)
    let readCurrent = (fd) => {
        return _.fromPairs(_.map(fs.readdirSync(fd), (fn) => {
            let o = JSON.parse(fs.readFileSync(`${fd}/${fn}`, 'utf8'))
            return [o.id, o.hash]
        }))
    }

    //getCur, fdDwCurrent內預期之數據(下載階段以檔案內容之md5作為hash)
    let getCur = (kpc) => {
        return _.mapValues(kpc, (c) => crypto.createHash('md5').update(c).digest('hex'))
    }

    //fdBase, 測試中之臨時資料夾(假伺服器根目錄與各工作資料夾), 測完刪除
    let fdBase = './test/_tmp/badFile'
    after(() => {
        fs.rmSync(fdBase, { recursive: true, force: true })
    })

    //runRounds, 以假FTP伺服器連續執行多輪偵測, 各輪開始前由prepare(fdSrv)更新伺服器內待下載之檔案
    let runRounds = async(tag, prepares, optUse = {}) => {

        //useShowLog
        let useShowLog = _.get(optUse, 'useShowLog', false)

        //srLogErrorThrows, srLog.error是否拋錯(模擬使用端紀錄通道失效)
        let srLogErrorThrows = _.get(optUse, 'srLogErrorThrows', false)

        //consoleThrows, console.log於輸出錯誤物件時是否拋錯(模擬標準輸出失效)
        let consoleThrows = _.get(optUse, 'consoleThrows', false)

        //listenerThrows, change事件之監聽函數於收到錯誤事件時是否拋錯(模擬使用端監聽函數失效)
        let listenerThrows = _.get(optUse, 'listenerThrows', false)

        //msConsole, 攔截console.log之輸出
        let msConsole = []
        let consoleLogOri = console.log
        console.log = (...args) => {
            msConsole.push(args)
            if (consoleThrows && args[0] instanceof Error) {
                throw new Error('console failure')
            }
        }

        fs.mkdirSync(fdBase, { recursive: true })
        let fdSrv = `${fdBase}/${tag}_srv`
        let fds = {
            fdTagRemove: `${fdBase}/${tag}_tagRemove`,
            fdDwStorageTemp: `${fdBase}/${tag}_dwStorageTemp`,
            fdDwStorage: `${fdBase}/${tag}_dwStorage`,
            fdDwAttime: `${fdBase}/${tag}_dwAttime`,
            fdDwCurrent: `${fdBase}/${tag}_dwCurrent`,
            fdResult: `${fdBase}/${tag}_result`,
            fdTaskCpActualSrc: `${fdBase}/${tag}_taskCpActualSrc`,
            fdTaskCpSrc: `${fdBase}/${tag}_taskCpSrc`,
        }
        w.fsCleanFolder(fdSrv)
        _.each(fds, (fd) => {
            w.fsCleanFolder(fd)
        })

        //srv, port給0由系統指派, 避免平行測試時衝突
        let srv = await fakeFtpServer({ fdRoot: fdSrv })

        let st = {
            transportation: 'FTP',
            hostname: '127.0.0.1',
            port: srv.port,
            username: 'u1',
            password: 'p1',
            fdIni: '.',
        }

        let rounds = []
        try {
            for (let prepare of prepares) {

                prepare(fdSrv)

                let pm = w.genPm()
                let ms = []
                let msErr = []
                let srLog = {
                    info: () => {},
                    error: (o) => {
                        msErr.push({ ...o })
                        if (srLogErrorThrows) {
                            throw new Error('sink failure')
                        }
                    },
                }
                let ev = await WDwdataTweqmp(st, { ...fds, srLog, useShowLog })
                ev.on('change', (msg) => {
                    if (_.includes(evsKeep, msg.event)) {
                        ms.push(_.omit(msg, ['timeRunStart', 'timeRunEnd', 'timeRunSpent']))
                        if (listenerThrows && msg.type === 'error') {
                            throw new Error('listener failure')
                        }
                    }
                })
                ev.on('end', (res) => {
                    pm.resolve(res)
                })
                let res = await pm

                rounds.push({ ms, msErr, res, tree: snapTree(fds.fdResult), storage: readStorage(fds.fdDwStorage), current: readCurrent(fds.fdDwCurrent) })
            }
        }
        finally {
            console.log = consoleLogOri
            await srv.close()
            w.fsDeleteFolder(fdSrv)
            _.each(fds, (fd) => {
                w.fsDeleteFolder(fd)
            })
        }

        return { rounds, msConsole }
    }

    //fns, 4個數據檔名, 依檔名排序為處理順序: 第1與第4個為完整檔, 第2與第3個為殘檔
    let fn1 = '310001-townshipInt-All.txt'
    let fn2 = '310002-townshipInt-All.txt'
    let fn3 = '310003-townshipInt-All.txt'
    let fn4 = '310004-townshipInt-All.txt'

    //各檔之觀測時間(UTC+0)與解析後id(加8小時), base使各檔測站值相異
    let c1 = genEqContent({ time: '2021-12-31 16:00:00', base: 0 }) //id 20220101000000
    let c2 = genEqContent({ time: '2022-01-01 16:00:00', base: 10 }) //id 20220102000000
    let c3 = genEqContent({ time: '2022-01-02 16:00:00', base: 20 }) //id 20220103000000
    let c4 = genEqContent({ time: '2022-01-03 16:00:00', base: 30 }) //id 20220104000000

    //c2cut, 傳輸中斷之殘檔: 截於最末測站列之中(第15行缺最後1欄)
    let c2cut = c2.slice(0, c2.lastIndexOf(',PGV(EW)'))
    let msgCut2 = 'invalid c.line[15]: must be a complete station record'

    //c3cut, 傳輸中斷之殘檔: 截於觀測時間標籤之後
    let c3cut = c3.slice(0, c3.indexOf('觀測時間：') + '觀測時間：'.length)
    let msgCut3 = 'invalid c.observationTime: must be a date time string YYYY-MM-DD HH:mm:ss'

    let write = (fdSrv, fn, c) => {
        fs.writeFileSync(`${fdSrv}/${fn}`, c, 'utf8')
    }

    let names = (tree) => {
        return _.mapValues(tree, (o) => _.keys(o))
    }

    let itemStart = (event, id) => {
        return { type: 'info', event, id, msg: 'start...' }
    }

    let itemDone = (event, id) => {
        return { type: 'info', event, id, msg: 'done' }
    }

    let itemError = (event, id, msg) => {
        return { type: 'error', event, id, msg }
    }

    let failedItem = (mode, id) => {
        return {
            id,
            mode,
            event: mode === 'add' ? 'proc-add-callfun-add' : 'proc-diff-callfun-modify',
            msg: mode === 'add' ? 'funAdd failed' : 'funModify failed',
        }
    }

    let evWarn = (items) => {
        return { type: 'warn', event: 'fail-items-stage-main', numFail: items.length, items, msg: 'some items failed' }
    }

    let evEnd = { type: 'info', event: 'end', msg: 'done' }

    it('新增之殘檔須列failed且不寫出結果、不搬入儲存區與fdDwCurrent, 同輪其餘檔案照常, 下輪完整檔成功', async () => {
        let { rounds } = await runRounds('_badFile1', [
            (fdSrv) => {
                write(fdSrv, fn1, c1)
                write(fdSrv, fn2, c2cut)
                write(fdSrv, fn3, c3cut)
                write(fdSrv, fn4, c4)
            },
            (fdSrv) => {
                write(fdSrv, fn1, c1)
                write(fdSrv, fn2, c2)
                write(fdSrv, fn3, c3)
                write(fdSrv, fn4, c4)
            },
        ])
        let r0 = rounds[0]
        let r1 = rounds[1]

        //round 1: 殘檔(第2與第3個)列failed, 其前後之完整檔照常處理
        let failed = [failedItem('add', fn2), failedItem('add', fn3)]
        assert.strict.deepEqual(r0.ms, [
            itemStart('proc-add-callfun-add', fn1),
            itemDone('proc-add-callfun-add', fn1),
            itemStart('proc-add-callfun-add', fn2),
            itemError('proc-add-callfun-add', fn2, msgCut2),
            itemStart('proc-add-callfun-add', fn3),
            itemError('proc-add-callfun-add', fn3, msgCut3),
            itemStart('proc-add-callfun-add', fn4),
            itemDone('proc-add-callfun-add', fn4),
            evWarn(failed),
            evEnd,
        ])
        assert.strict.deepEqual(r0.msErr, [
            { event: 'proc-add-callfun-add', id: fn2, msg: msgCut2 },
            { event: 'proc-add-callfun-add', id: fn3, msg: msgCut3 },
        ])
        assert.strict.deepEqual(r0.res, { success: { add: [fn1, fn4], modify: [], remove: [] }, failed, msgCancel: '', compare: { numRemove: 0, numAdd: 4, numModify: 0, numSame: 0 } })
        assert.strict.deepEqual(names(r0.tree), { [fn1]: ['20220101000000.json'], [fn4]: ['20220104000000.json'] })
        assert.strict.deepEqual(r0.storage, { [fn1]: c1, [fn4]: c4 })
        assert.strict.deepEqual(r0.current, getCur({ [fn1]: c1, [fn4]: c4 }))

        //round 2: 前輪失敗者未搬入儲存區, 故仍以新增處理而成功; 完整檔未變者不處理
        assert.strict.deepEqual(r1.res, { success: { add: [fn2, fn3], modify: [], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 2, numModify: 0, numSame: 2 } })
        assert.strict.deepEqual(names(r1.tree), {
            [fn1]: ['20220101000000.json'],
            [fn2]: ['20220102000000.json'],
            [fn3]: ['20220103000000.json'],
            [fn4]: ['20220104000000.json'],
        })
        assert.strict.deepEqual(r1.current, getCur({ [fn1]: c1, [fn2]: c2, [fn3]: c3, [fn4]: c4 }))
    })

    it('變更為殘檔時須列failed且保留既有結果, 遠端檔長期殘缺者每輪回報失敗, 下輪完整檔取代之', async () => {
        let { rounds } = await runRounds('_badFile2', [
            (fdSrv) => {
                write(fdSrv, fn2, c1) //第1輪: 完整檔
            },
            (fdSrv) => {
                write(fdSrv, fn2, c2cut) //第2輪: 同檔名變為殘檔(傳輸中斷)
            },
            (fdSrv) => {
                write(fdSrv, fn2, c2cut) //第3輪: 遠端檔仍為殘檔
            },
            (fdSrv) => {
                write(fdSrv, fn2, c3) //第4輪: 同檔名重新下載為完整檔
            },
        ])

        //round 1
        assert.strict.deepEqual(names(rounds[0].tree), { [fn2]: ['20220101000000.json'] })

        //round 2與3: 每輪皆回報失敗, 保留round 1之結果(內容逐字相同), 不進fdDwCurrent與儲存區
        for (let i of [1, 2]) {
            let r = rounds[i]
            let failed = [failedItem('modify', fn2)]
            assert.strict.deepEqual(r.ms, [
                itemStart('proc-diff-callfun-modify', fn2),
                itemError('proc-diff-callfun-modify', fn2, msgCut2),
                evWarn(failed),
                evEnd,
            ])
            assert.strict.deepEqual(r.res, { success: { add: [], modify: [], remove: [] }, failed, msgCancel: '', compare: { numRemove: 0, numAdd: 0, numModify: 1, numSame: 0 } })
            assert.strict.deepEqual(r.tree, rounds[0].tree)
            assert.strict.deepEqual(r.storage, { [fn2]: c1 })
            assert.strict.deepEqual(r.current, getCur({ [fn2]: c1 }))
        }

        //round 4: 完整檔取代既有結果, 資料夾內只剩新戳記時間之檔案
        assert.strict.deepEqual(rounds[3].res, { success: { add: [], modify: [fn2], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 0, numModify: 1, numSame: 0 } })
        assert.strict.deepEqual(names(rounds[3].tree), { [fn2]: ['20220103000000.json'] })
        assert.strict.deepEqual(rounds[3].storage, { [fn2]: c3 })
    })

    it('紀錄通道失效時(srLog.error拋錯, console.log拋錯, change監聽函數拋錯), 殘檔列failed不得中止本輪其餘檔案', async () => {
        let prepare = (fdSrv) => {
            write(fdSrv, fn1, c1)
            write(fdSrv, fn2, c2cut)
            write(fdSrv, fn3, c3)
        }
        let modes = [
            { name: 'srLog.error拋錯', opt: { srLogErrorThrows: true } },
            { name: 'console.log拋錯', opt: { useShowLog: true, consoleThrows: true } },
            { name: 'change監聽函數拋錯', opt: { listenerThrows: true } },
        ]
        let r = []
        for (let i = 0; i < modes.length; i++) {
            let m = modes[i]
            let { rounds } = await runRounds(`_badFile5_${i}`, [prepare], m.opt)
            r.push({
                name: m.name,
                res: rounds[0].res,
                names: names(rounds[0].tree),
            })
        }
        let rr = modes.map((m) => ({
            name: m.name,
            res: { success: { add: [fn1, fn3], modify: [], remove: [] }, failed: [failedItem('add', fn2)], msgCancel: '', compare: { numRemove: 0, numAdd: 3, numModify: 0, numSame: 0 } },
            names: { [fn1]: ['20220101000000.json'], [fn3]: ['20220103000000.json'] },
        }))
        assert.strict.deepEqual(r, rr)
    })

    it('殘檔之錯誤物件為checkData固定詞彙訊息且不含內容, useShowLog為true時輸出至console, false時不輸出', async () => {
        let prepare = (fdSrv) => {
            write(fdSrv, fn1, c1)
            write(fdSrv, fn2, c2cut)
        }
        let rOn = await runRounds('_badFile3', [prepare], { useShowLog: true })
        let rOff = await runRounds('_badFile4', [prepare], { useShowLog: false })

        let pickErrs = (msConsole) => {
            return msConsole.map((v) => v[0]).filter((v) => v instanceof Error)
        }
        let errsOn = pickErrs(rOn.msConsole)
        assert.strict.deepEqual(errsOn.map((v) => v.message), [msgCut2])
        let s = util.inspect(errsOn[0])
        assert.ok(!s.includes('Staname') && !s.includes('PGA'), '錯誤物件不得帶檔案內容')
        assert.strict.deepEqual(pickErrs(rOff.msConsole), [])
    })

})
