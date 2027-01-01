import fs from 'fs'
import assert from 'assert'
import getOptReader from 'wsemi/src/getOptReader.mjs'


//opt讀取之接線測試(規則R-WT-05): 本套件不自寫opt讀取器, WDwdataTweqmp之opt取值一律經wsemi公開之getOptReader(單一擁有者, 只讀一般物件之自有屬性、每鍵只取一次);
//寫入、清空或刪除目標之資料夾鍵經rd.strictPath、timeToleranceRemove(K3例外)經rd.strictInt, 於進入下載流程前全數讀取檢測完成; 本套件不自行建立資料夾
//opt之行為(給了而無效即拒、未給取預設、非一般物件即拒)由unit-writeTarget.test.mjs以行為驗證, 本檔釘住接線與不自寫
describe('optReader', function() {

    //strip, 去除整行註解(以//或*起首之行); 各接線檢查皆對去除註解後之程式碼
    let strip = (s) => s.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n')

    let keysFd = ['fdTagRemove', 'fdDwStorageTemp', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']

    //findOwnReaders, 掃描原始碼中自寫之opt讀取器: 名為readKey/pickOpt/readOpt/optReader之函數或變數, 或「typeof x === 'object' && x !== null」之物件判斷寫法(自寫讀取器之慣用寫法)
    let findOwnReaders = (src) => {
        let hits = []
        let re1 = /(?:\bfunction\s+(?:readKey|pickOpt|readOpt|optReader)\b|\b(?:let|const|var)\s+(?:readKey|pickOpt|readOpt|optReader)\s*=)/g
        let re2 = /typeof\s+(\w+)\s*===\s*'object'\s*&&\s*\1\s*!==\s*null/g
        for (let re of [re1, re2]) {
            for (let m of src.matchAll(re)) {
                hits.push(m[0])
            }
        }
        return hits
    }

    let srcRaw = fs.readFileSync('./src/WDwdataTweqmp.mjs', 'utf8')
    let code = strip(srcRaw)

    it('掃描器之盲點自測: 抓得到自寫讀取器與舊讀法(lodash get、isestr、isp0int、cdbl)之各種寫法, 不誤抓一般判斷與註解', function() {
        let positives = [
            'let readKey = (opt, key) => {\n    try {\n        if ((typeof opt === \'object\' && opt !== null) || typeof opt === \'function\') {',
            'function pickOpt(opt, key) {',
            'const readOpt = (opt, key) => opt[key]',
            'let optReader = (fn, opt) => {',
            'if (typeof o === \'object\' && o !== null) { return o[k] }',
        ]
        for (let s of positives) {
            assert.ok(findOwnReaders(s).length > 0, `掃描器須抓到自寫讀取器之寫法: ${s.slice(0, 30)}`)
        }
        let negatives = ['let a = typeof x === \'object\'', 'function readKeys() {}', 'let readKeyMap = 1', 'import getOptReader from \'wsemi/src/getOptReader.mjs\'']
        for (let s of negatives) {
            assert.ok(findOwnReaders(s).length === 0, `掃描器不得誤抓: ${s}`)
        }
        let reOld = /\bget\(opt\b|\bisestr\b|\bisp0int\b|\bcdbl\b|from 'lodash-es/
        for (let s of [`let a = get(opt, 'fdResult')`, `if (!isestr(fdResult)) {`, `import isp0int from 'wsemi/src/isp0int.mjs'`, `cdbl(timeToleranceRemove)`, `import get from 'lodash-es/get.js'`]) {
            assert.ok(reOld.test(s), `掃描器須抓到舊讀法: ${s}`)
        }
        assert.ok(!reOld.test(strip('//get(opt, \'x\') isp0int\n * cdbl\nlet rd = getOptReader(\'t\', opt)')), '掃描器不得誤抓註解內之字樣')
        assert.ok(code.length > 1000, `掃描之程式碼須不為空(實際${code.length}字元)`)
    })

    it('規則R-WT-05: src不自寫opt讀取器, 不引用wsemi內部模組; 不再以lodash get、isestr、isp0int、cdbl讀取opt', function() {
        let files = fs.readdirSync('./src').filter((f) => f.endsWith('.mjs'))
        assert.ok(files.length >= 3, `掃描檔數須不少於3(實際${files.length})`)
        let hits = []
        for (let f of files) {
            let src = fs.readFileSync(`./src/${f}`, 'utf8')
            for (let h of findOwnReaders(src)) {
                hits.push(`${f}: ${h.slice(0, 40)}`)
            }
            for (let m of src.matchAll(/from\s+'(wsemi\/src\/_[^']*|\.\/_[^']*)'/g)) {
                hits.push(`${f}: 引用內部模組 ${m[1]}`)
            }
        }
        assert.ok(hits.length === 0, `src不得自寫opt讀取器或引用內部模組: ${hits.join(' | ')}`)
        let reOld = /\bget\(opt\b|\bisestr\b|\bisp0int\b|\bcdbl\b|from 'lodash-es/
        assert.ok(!reOld.test(code), 'WDwdataTweqmp不得再以lodash get、isestr、isp0int、cdbl讀取opt')
    })

    it('接線: WDwdataTweqmp匯入wsemi getOptReader, 以tag(w-dwdata-tweqmp WDwdataTweqmp)呼叫恰1處; srLog、useShowLog與funDownload等不檢測之鍵皆經rd.read', function() {
        assert.ok(/import getOptReader from 'wsemi\/src\/getOptReader\.mjs'/.test(code), '須匯入wsemi getOptReader')
        let n = [...code.matchAll(/getOptReader\('w-dwdata-tweqmp WDwdataTweqmp', opt\)/g)].length
        assert.ok(n === 1, `須以getOptReader('w-dwdata-tweqmp WDwdataTweqmp', opt)取讀取函數恰1處(實際${n})`)
        for (let k of ['srLog', 'useShowLog', 'funDownload', 'funGetCurrent', 'funAdd', 'funModify', 'funRemove']) {
            let nk = [...code.matchAll(new RegExp(`\\brd\\.read\\('${k}'\\)`, 'g'))].length
            assert.ok(nk === 1, `${k}須經rd.read讀取恰1處(實際${nk})`)
        }
    })

    it('接線: 8個資料夾鍵(寫入、清空或刪除目標)各經rdFd(rd.strictPath, 拒純空白與不能建立之名稱, 檢測後轉為絕對路徑)讀取恰1處, 不以rd(寬鬆讀取)與rd.read讀取', function() {
        assert.ok(/\breturn fsGetAbsPath\(rd\.strictPath\(key, def, \{ nonBlank: true, winName: true \}\)\)/.test(code), 'rdFd須以rd.strictPath讀取並檢測(空字串、純空白、含NUL、不能建立之名稱), 檢測後才轉為絕對路徑(規則R-WT-06)')
        assert.ok(/import fsGetAbsPath from 'wsemi\/src\/fsGetAbsPath\.mjs'/.test(code), '須匯入wsemi之fsGetAbsPath')
        let nAbs = [...code.matchAll(/\bfsGetAbsPath\(/g)].length
        assert.ok(nAbs === 1, `fsGetAbsPath須恰於rdFd內呼叫1處(實際${nAbs})`)
        assert.ok(!/\bchkPath\b/.test(code), '路徑檢測皆經rd.strictPath, 不另自行檢測')
        for (let k of keysFd) {
            let n = [...code.matchAll(new RegExp(`\\brdFd\\('${k}',`, 'g'))].length
            assert.ok(n === 1, `${k}須經rdFd讀取恰1處(實際${n})`)
            assert.ok(!new RegExp(`\\brd(\\.read)?\\('${k}'`).test(code), `${k}不得以rd(寬鬆讀取)或rd.read讀取`)
        }
    })

    it('接線: timeToleranceRemove經rd.strictInt(範圍{ use: \'safe\', min: 0 })讀取恰1處, 判定與轉為數值皆由其處理: 不以rd、rd.int、rd.read、rd.strict讀取, 不自行以iseint、cint判定或轉換', function() {
        let reStrict = /\brd\.strictInt\('timeToleranceRemove', 0, \{ use: 'safe', min: 0 \}, 'a non-negative safe integer'\)/g
        let n = [...code.matchAll(reStrict)].length
        assert.ok(n === 1, `timeToleranceRemove須經rd.strictInt讀取恰1處(實際${n})`)
        let nAll = [...code.matchAll(/\brd(\.int|\.read|\.strict)?\('timeToleranceRemove'/g)].length
        assert.ok(nAll === 0, `不得以rd、rd.int、rd.read、rd.strict讀取timeToleranceRemove(實際${nAll})`)
        assert.ok(!/\b(iseint|cint)\b/.test(code), '不得自行以iseint、cint判定或轉換')
    })

    it('接線: 8個資料夾鍵與timeToleranceRemove皆於呼叫WDwdataFtp前讀取檢測完成; 本套件不於建構時自行建立資料夾(fsCreateFolder僅用於saveResult, 資料夾之建立由w-dwdata-ftp於其全部檢測通過後進行)', function() {
        let posCall = code.indexOf('await WDwdataFtp(')
        assert.ok(posCall > 0, '須有await WDwdataFtp(')
        let posLastRead = Math.max(...keysFd.map((k) => code.indexOf(`rdFd('${k}',`)), code.indexOf(`rd.strictInt('timeToleranceRemove',`))
        assert.ok(posLastRead > 0 && posLastRead < posCall, '8鍵與timeToleranceRemove須於呼叫WDwdataFtp前讀取檢測')
        let posSave = code.indexOf('let saveResult =')
        let posRemoveDef = code.indexOf('let funRemoveDef =')
        let creates = [...code.matchAll(/\bfsCreateFolder\(/g)].map((m) => m.index)
        assert.ok(creates.length === 1 && creates[0] > posSave && creates[0] < posRemoveDef, `fsCreateFolder須僅出現於saveResult內(實際${creates.length}處)`)
    })

    it('匯出不變: 預設匯出WDwdataTweqmp, 無其他具名匯出', function() {
        let exportsAll = [...code.matchAll(/^export\s+(.+)$/gm)].map((m) => m[1].trim())
        assert.deepStrictEqual(exportsAll, ['default WDwdataTweqmp'], 'WDwdataTweqmp.mjs之匯出不得改變')
    })

    it('wsemi getOptReader可用(帶rd.strictInt、rd.strictPath、rd.read)且帶resetWarned', function() {
        assert.ok(typeof getOptReader === 'function' && typeof getOptReader.resetWarned === 'function', 'getOptReader與其resetWarned須為函數')
        let rd = getOptReader('w-dwdata-tweqmp test', { a: 1 })
        assert.ok(typeof rd === 'function' && typeof rd.strictInt === 'function' && typeof rd.strictPath === 'function' && typeof rd.read === 'function', 'rd、rd.strictInt、rd.strictPath與rd.read須為函數')
        assert.ok(rd.read('a') === 1 && rd.opt === 'object', 'rd.read須讀原值, rd.opt須為object')
    })

})
