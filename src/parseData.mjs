import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import trim from 'lodash-es/trim.js'
import sep from 'wsemi/src/sep.mjs'
import isnum from 'wsemi/src/isnum.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import cdbl from 'wsemi/src/cdbl.mjs'
import strleft from 'wsemi/src/strleft.mjs'
import strright from 'wsemi/src/strright.mjs'
import checkData from './checkData.mjs'
import getTwTime from './getTwTime.mjs'


//lineHeader, 固定表頭(真實檔皆為第1行), 同以'>>'結尾而不是縣市行, 不得作為測站之縣市
let lineHeader = '全國>> 震度顯示>>'


/**
 * 解析台灣氣象署地震PGA數據檔(*-townshipInt-All.txt)內容
 *
 * 內容不完整或非預期(非字串、無有效觀測時間、含NUL、測站列不完整、無測站列、非以換行結束)時同步拋錯，
 * 不回傳id為'Invalid Date'之物件，錯誤訊息為固定詞彙(格式見checkData)，不含內容；
 * 呼叫端以eq.id為檔名寫檔時，須以try-catch略過拋錯之檔案，或先以checkData檢測
 *
 * 檔內觀測時間為UTC+0，回傳之時間皆為台灣時間(固定UTC+8)，與執行主機之時區無關
 *
 * 測站之縣市取自其前最近之縣市行('<縣市名> >>')；固定表頭'全國>> 震度顯示>>'不是縣市行，測站之前沒有縣市行者county為空字串，town只含站名。
 * 測站代碼(code)與站名一律為檔內之原字串(只去頭尾空白)，不轉為數字；只有經緯度、震度(intensity)與PGA等數值欄位轉為數字
 *
 * @param {String} c 輸入氣象署地震PGA數據檔之文字內容字串，種類為字串(必給)，無效時拋錯
 * @returns {Object} 回傳地震物件，內含id與timeTag(台灣時間戳記'YYYYMMDDHHmmss')、time(台灣時間'YYYY-MM-DDTHH:mm:ss+08:00')、timeRec(台灣時間'YYYY-MM-DD HH-mm:ss')、duration與data(測站數據陣列)
 */
let parseData = (c) => {
    //content:
    // 全國>> 震度顯示>>
    // 觀測時間：2021-12-31 16:00:00
    // 觀測長度(秒)：50
    // 臺北市 >>
    // Staname=  北投區,Stacode=A002,Stalon=121.467,Stalat=25.126,震度0級,PGA(V)= 313.0,PGA(NS)= 313.6,PGA(EW)= 313.6,PGV(V)= -1.000,PGV(NS)= -1.000,PGV(EW)= -1.000
    // Staname=  士林區,Stacode=A006,Stalon=121.515,Stalat=25.094,震度0級,PGA(V)= 313.6,PGA(NS)= 313.6,PGA(EW)= 313.6,PGV(V)= -1.000,PGV(NS)= -1.000,PGV(EW)= -1.000
    // ...

    //check, 檢測先於解析, 殘缺內容(傳輸中斷之殘檔等)須拋錯, 不得以'Invalid Date'為id回傳
    let r = checkData(c)
    if (!r.ok) {
        throw new Error(r.msg)
    }

    //lines
    let lines = sep(c, '\n')
    // console.log('lines',lines)

    //getVal, 取'<鍵>=<值>'之值, 為原字串(sep已去頭尾空白); 測站代碼與站名用此(轉為數字會使'007'與'7'成為同一代碼)
    let getVal = (c) => {
        return get(sep(c, '='), 1, '')
    }

    //pv, 取'<鍵>=<值>'之鍵與值, 值為數字字串者轉為數字; 只用於數值欄位(經緯度與PGA)
    let pv = (c) => {
        let s = sep(c, '=')
        let k = get(s, 0, '')
        k = trim(k)
        let v = get(s, 1, '')
        v = trim(v)
        if (isnum(v)) {
            v = cdbl(v)
        }
        return {
            k,
            v,
        }
    }

    let tw = ''
    let eqDuration = ''
    let county = ''
    let rs = []
    each(lines, (v, k) => {
        let t

        if (v.indexOf('觀測時間：') >= 0) {
            t = v.replace('觀測時間：', '')
            t = trim(t)
            // console.log('t',t)
            tw = getTwTime(t) //地震時間為utc+0, 轉台灣時間(+08:00); 取值方式同checkData, 其已判有效故不為''
            return true //跳出換下一個
        }
        else if (v.indexOf('觀測長度(秒)：') >= 0) {
            t = v.replace('觀測長度(秒)：', '')
            t = trim(t)
            eqDuration = t
            // console.log('eqDuration',eqDuration)
            return true //跳出換下一個
        }

        //固定表頭須先於縣市行判定而略過(v已由sep去頭尾空白)
        if (v === lineHeader) {
            return true //跳出換下一個
        }

        //縣市行
        if (strright(v, 2) === '>>') {
            t = v.replace('>>', '')
            t = trim(t)
            county = t
            // console.log('county',county)
            return true //跳出換下一個
        }

        if (strleft(v, 8) === 'Staname=') {
            let s = sep(v, ',')
            let dt = {}
            let cr
            let r

            //Staname
            let Staname = getVal(get(s, 0, ''))

            //Stacode
            r = getVal(get(s, 1, ''))
            dt = {
                ...dt,
                code: r,
            }

            //Stalon
            r = pv(get(s, 2, ''))
            dt = {
                ...dt,
                lng: r.v,
            }

            //Stalat
            r = pv(get(s, 3, ''))
            dt = {
                ...dt,
                lat: r.v,
            }

            //震度n級
            r = get(s, 4, '')
            r = r.replace('震度', '')
            cr = r
            if (!isestr(cr)) {
                cr = ''
            }
            r = r.replace('級', '')
            if (isestr(r)) {
                if (r.indexOf('弱') >= 0) {
                    r = r.replace('弱', '')
                    r = cdbl(r)
                    r += 0.33 //例如 5弱 -> 5.33
                }
                else if (r.indexOf('強') >= 0) {
                    r = r.replace('強', '')
                    r = cdbl(r)
                    r += 0.66 //例如 5強 -> 5.66
                }
            }
            if (isnum(r)) {
                r = cdbl(r)
            }
            else {
                r = ''
            }
            dt = {
                ...dt,
                cintensity: cr,
                intensity: r,
            }

            //PGA(V)
            r = pv(get(s, 5, ''))
            r = r.v
            if (r < 0) {
                r = ''
            }
            dt = {
                ...dt,
                'PGA(Z)': r,
            }

            //PGA(NS)
            r = pv(get(s, 6, ''))
            r = r.v
            if (r < 0) {
                r = ''
            }
            dt = {
                ...dt,
                'PGA(N-S)': r,
            }

            //PGA(EW)
            r = pv(get(s, 7, ''))
            r = r.v
            if (r < 0) {
                r = ''
            }
            dt = {
                ...dt,
                'PGA(E-W)': r,
            }

            //PGA, 水平向最大PGA
            let PGA = ''
            if (isnum(dt['PGA(N-S)']) && isnum(dt['PGA(E-W)'])) {
                PGA = Math.max(dt['PGA(N-S)'], dt['PGA(E-W)'])
            }
            dt.PGA = PGA

            //county
            dt.county = county

            //town
            dt.town = `${county}${Staname}`

            //push
            rs.push(dt)

        }

    })

    //time, 台灣時間固定為UTC+8, 取自getTwTime之'YYYY-MM-DDTHH:mm:ss+08:00', 不取自主機時區
    let eqTime = tw

    //day, hms, 台灣時間之日期'YYYY-MM-DD'與時分秒'HH:mm:ss'
    let day = tw.slice(0, 10)
    let hms = tw.slice(11, 19)

    let timeTag = `${day}${hms}`.replace(/[-:]/g, '')

    //timeRec, 時與分之間為連字號係沿用既有格式
    let timeRec = `${day} ${hms.replace(':', '-')}`

    //eq
    let eq = {
        id: timeTag, //無地震id, 改使用地震戳記時間
        // tag, //地震戳記
        // number, //當年地震編號
        time: eqTime, //地震時間(台灣時間, 含時區+08:00)
        timeRec, //地震顯示時間
        timeTag, //地震戳記時間
        // ml, //芮式規模
        // depth, //深度(km)
        // location, //地震位置
        // intensity, //最大震度
        // longitude,
        // latitude,
        duration: eqDuration,
        data: rs,
    }

    return eq
}


export default parseData
