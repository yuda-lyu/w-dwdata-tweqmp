//stubWDwdataFtp, 取代w-dwdata-ftp之WDwdataFtp(僅供unit-passThrough.test.mjs): 記錄本套件轉傳之(st, opt)於globalThis.__tweqmpStubCalls, 不下載、不建夾、不連線
//記錄存於globalThis, 使測試檔(經動態匯入之獨立模組實例)與本檔共用同一份
let stubWDwdataFtp = async(st, opt) => {
    globalThis.__tweqmpStubCalls.push({ st, opt })
    return { on: () => {} }
}


export default stubWDwdataFtp
