import fs from 'fs'
import WDwdataTweqmp from '../../src/WDwdataTweqmp.mjs'
import fakeFtpServer from './fakeFtpServer.mjs'


//cwdChild, test/unit-cwd.test.mjs之子行程: 於甲夾呼叫後立即切換工作目錄到乙夾, 待該輪結束後以一行JSON輸出於stdout
//工作目錄為整個行程共用, 故不於測試行程內切換; 假FTP伺服器port給0, 其根目錄為絕對路徑
//引數為JSON: { fdA, fdB, fdSrv, useServer, fds, names, files, items }, fds為給本套件之資料夾鍵(可為空物件), names為甲夾內各資料夾之名稱, 自給之函數皆以甲夾之絕對路徑操作(只驗本套件自己所用之路徑);
//  useServer為true者用預設funDownload自假伺服器下載fdSrv內之檔, 否則自給funDownload: 寫出files(檔名與內容)並回傳items(主鍵值與hash)
let sc = JSON.parse(process.argv[2])
let at = (k) => `${sc.fdA}/${sc.names[k]}`

//st, srv
let srv = null
let st = {}
if (sc.useServer) {
    srv = await fakeFtpServer({ fdRoot: sc.fdSrv })
    st = { transportation: 'FTP', hostname: '127.0.0.1', port: srv.port, username: 'u1', password: 'p1', fdIni: '.' }
}

let errors = []
let opt = {
    ...sc.fds,
    useShowLog: false,
    funGetCurrent: async() => {
        return fs.readdirSync(at('fdDwCurrent')).map((name) => JSON.parse(fs.readFileSync(`${at('fdDwCurrent')}/${name}`, 'utf8')))
    },
    srLog: {
        info: () => {},
        warn: () => {},
        error: (v) => {
            if (v.event.startsWith('proc-')) { //自給funDownload者另有move-files-to-storage之'no files', 為其既有行為
                errors.push(v)
            }
        },
    },
}
if (!sc.useServer) {
    opt.funDownload = async() => {
        for (let [name, content] of sc.files) {
            fs.writeFileSync(`${at('fdDwStorageTemp')}/${name}`, content, 'utf8')
        }
        return sc.items
    }
}

process.chdir(sc.fdA)
let pm = WDwdataTweqmp(st, opt)
process.chdir(sc.fdB) //呼叫後立即切換, 先於套件之任何等待

let ev = await pm
let result = await new Promise((resolve) => {
    ev.on('end', resolve)
})
if (srv !== null) {
    await srv.close()
}
fs.writeSync(1, `\nRESULT ${JSON.stringify({ result, errors })}\n`)
process.exit(0)
