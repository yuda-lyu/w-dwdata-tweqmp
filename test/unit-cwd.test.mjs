import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { spawnSync } from 'child_process'
import assert from 'assert/strict'
import parseData from '../src/parseData.mjs'
import genEqContent from './lib/genEqContent.mjs'


//資料夾鍵於呼叫當下定案為絕對路徑(sgud/rule R-WT-06): 呼叫後使用端改變工作目錄者, 預設funAdd、funModify、funRemove與刪除前之核對仍只操作呼叫當下所指之資料夾, 與w-dwdata-ftp之下載、比對在同一處
//切換工作目錄只於子行程(test/lib/cwdChild.mjs)內為之
describe('cwd', function() {

    let fdRoot = path.resolve('./test/_tmp/cwd').split(path.sep).join('/')
    let fpChild = path.resolve('./test/lib/cwdChild.mjs')

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) //曾作子行程工作目錄之夾, 子行程結束後短時間內可能刪不掉
    })

    //names, 各資料夾之預設名稱
    let names = {
        fdTagRemove: '_tagRemove',
        fdDwStorageTemp: '_dwStorageTemp',
        fdDwStorage: '_dwStorage',
        fdDwAttime: '_dwAttime',
        fdDwCurrent: '_dwCurrent',
        fdResult: '_result',
        fdTaskCpActualSrc: '_taskCpActualSrc',
        fdTaskCpSrc: '_taskCpSrc',
    }

    //各檔內容之觀測時間與測站值相異; same內容未變, mod變更, neu新增, old只在前次
    let cOf = (day, base) => genEqContent({ time: `2022-01-${day} 16:00:00`, base })
    let same = cOf('10', 0)
    let prev = [['mod.txt', cOf('11', 10)], ['old.txt', cOf('12', 20)], ['same.txt', same]]
    let now = [['mod.txt', cOf('13', 30)], ['neu.txt', cOf('14', 40)], ['same.txt', same]]

    //decoys, 乙夾之同名下載檔: 可解析而內容不同, 使誤自乙夾讀取者照樣成功而得到別的結果
    let decoys = [['mod.txt', cOf('21', 50)], ['neu.txt', cOf('22', 60)], ['old.txt', cOf('23', 70)], ['same.txt', cOf('24', 80)]]

    let md5 = (c) => crypto.createHash('md5').update(c).digest('hex')
    let itemsOf = (files) => files.map(([id, c]) => ({ id, hash: md5(c) }))

    //readFiles, 資料夾內各檔之相對路徑與內容(排序)
    let readFiles = (fd) => {
        return fs.readdirSync(fd, { recursive: true, withFileTypes: true })
            .filter((v) => v.isFile())
            .map((v) => path.join(v.parentPath, v.name))
            .sort()
            .map((fp) => [path.relative(fd, fp).split(path.sep).join('/'), fs.readFileSync(fp, 'utf8')])
    }

    //snap, 資料夾內全部項目(資料夾以結尾之/標示)與檔案內容
    let snap = (fd) => {
        let dirs = fs.readdirSync(fd, { recursive: true, withFileTypes: true }).filter((v) => v.isDirectory())
        return [readFiles(fd), dirs.map((v) => `${path.relative(fd, path.join(v.parentPath, v.name)).split(path.sep).join('/')}/`).sort()]
    }

    //write, 於fd建立各工作資料夾, 寫入比對基準cur、儲存檔sto、暫存檔tmp, 並使ids各有一份舊結果
    let write = (fd, { cur, sto, tmp, ids }) => {
        for (let name of Object.values(names)) {
            fs.mkdirSync(`${fd}/${name}`, { recursive: true })
        }
        for (let item of itemsOf(cur)) {
            fs.writeFileSync(`${fd}/${names.fdDwCurrent}/${item.id}.json`, JSON.stringify(item), 'utf8')
        }
        for (let [name, c] of sto) {
            fs.writeFileSync(`${fd}/${names.fdDwStorage}/${name}`, c, 'utf8')
        }
        for (let [name, c] of tmp) {
            fs.writeFileSync(`${fd}/${names.fdDwStorageTemp}/${name}`, c, 'utf8')
        }
        for (let id of ids) {
            fs.mkdirSync(`${fd}/${names.fdResult}/${id}`)
            fs.writeFileSync(`${fd}/${names.fdResult}/${id}/prev.json`, `${path.basename(fd)}-${id}`, 'utf8')
        }
    }

    //resultOf, 內容c經預設處理寫出之結果(相對於fdResult)
    let resultOf = (id, c) => {
        let eq = parseData(c)
        return [`${id}/${eq.id}.json`, JSON.stringify(eq)]
    }

    for (let [title, genFds] of [
        ['相對路徑', () => Object.fromEntries(Object.entries(names).map(([k, v]) => [k, `./${v}`]))],
        ['未給(用預設之相對路徑)', () => ({})],
        ['絕對路徑', (fdA) => Object.fromEntries(Object.entries(names).map(([k, v]) => [k, `${fdA}/${v}`]))],
    ]) {

        for (let useServer of [false, true]) {

            it(`${useServer ? '預設' : '自給'}funDownload: 資料夾${title}而呼叫後改變工作目錄, 預設之新增、變更、刪除皆於呼叫當下之資料夾, 切換後之工作目錄內之同名項目不變`, function() {
                let fd = `${fdRoot}/${useServer ? 'server' : 'own'}-${title}`
                let [fdA, fdB, fdSrv] = ['a', 'b', 'srv'].map((v) => `${fd}/${v}`)
                fs.rmSync(fd, { recursive: true, force: true })

                //old之數據檔只在乙夾之fdDwStorage: 刪除前之核對若看乙夾, 該項即被當成數據檔仍在而不刪除
                write(fdA, { cur: prev, sto: prev.filter(([id]) => id !== 'old.txt'), tmp: [], ids: ['mod.txt', 'old.txt', 'same.txt'] })
                write(fdB, { cur: decoys, sto: decoys, tmp: decoys, ids: ['mod.txt', 'neu.txt', 'old.txt', 'same.txt'] })
                fs.mkdirSync(fdSrv)
                for (let [name, c] of now) {
                    fs.writeFileSync(`${fdSrv}/${name}`, c, 'utf8')
                }
                let before = snap(fdB)

                let sc = { fdA, fdB, fdSrv, useServer, fds: genFds(fdA), names, files: now, items: itemsOf(now) }
                let r = spawnSync(process.execPath, [fpChild, JSON.stringify(sc)], { windowsHide: true, encoding: 'utf8', timeout: 60000 })
                let line = String(r.stdout).split('\n').find((v) => v.startsWith('RESULT '))
                assert.ok(r.status === 0 && line !== undefined, `子行程失敗: ${String(r.stderr).slice(0, 2000)}`)
                let { result, errors } = JSON.parse(line.slice('RESULT '.length))

                assert.deepEqual(snap(fdB), before, '呼叫後所切換到之資料夾不得改變')
                assert.deepEqual({ result, errors }, {
                    result: {
                        success: { add: ['neu.txt'], modify: ['mod.txt'], remove: ['old.txt'] },
                        failed: [],
                        msgCancel: '',
                        compare: { numRemove: 1, numAdd: 1, numModify: 1, numSame: 1 },
                    },
                    errors: [],
                })
                assert.deepEqual(readFiles(`${fdA}/${names.fdResult}`), [resultOf(...now[0]), resultOf(...now[1]), ['same.txt/prev.json', 'a-same.txt']])
            })

        }

    }

})
