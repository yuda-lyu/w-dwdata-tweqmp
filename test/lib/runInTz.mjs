//子行程執行器: 由父行程以環境變數TZ指定主機時區後起本檔, 對各觀測時間跑checkData與parseData, 結果以JSON寫至stdout
//用法: node test/lib/runInTz.mjs <觀測時間字串陣列之JSON>
import checkData from '../../src/checkData.mjs'
import parseData from '../../src/parseData.mjs'
import genEqContent from './genEqContent.mjs'


let times = JSON.parse(process.argv[2])

let rows = times.map((time) => {
    let c = genEqContent({ time })
    let ck = checkData(c)
    let r = { ok: ck.ok, msg: ck.msg }
    try {
        let eq = parseData(c)
        r.id = eq.id
        r.time = eq.time
        r.timeRec = eq.timeRec
        r.timeTag = eq.timeTag
    }
    catch (err) {
        r.err = err.message
    }
    return r
})

//offsetMin, 本行程實際套用之主機時區位移(供父行程確認TZ已生效, 值為getTimezoneOffset之定義: UTC減本機, 分)
let offsetMin = new Date(Date.UTC(2021, 0, 15)).getTimezoneOffset()

process.stdout.write(JSON.stringify({ offsetMin, rows }))
