import addDay from 'wsemi/src/addDay.mjs'
import istime from 'wsemi/src/istime.mjs'


//reTime, 觀測時間之值, 真實檔皆為此格式
let reTime = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})$/

//hShift, 觀測時間為UTC+0, 地震時間為台灣時間(固定UTC+8, 不採歷史夏令時間)
let hShift = 8


/**
 * 地震觀測時間(UTC+0)字串轉台灣時間(UTC+8)之日期與時分秒，供checkData與parseData共用，使兩者判定一致(本套件內部使用)
 *
 * 不經本機時間與本機時區：日期時間是否真實存在以wsemi之istime判定(年份0000~9999)，跨日以wsemi之addDay進位
 *
 * @param {String} v 輸入觀測時間字串，格式'YYYY-MM-DD HH:mm:ss'
 * @returns {Object|null} 回傳{ day, hh, mi, ss }，day為'YYYY-MM-DD'；格式不符、非真實存在之日期時間、或加8小時後超出9999年時回傳null
 */
let getTwTime = (v) => {
    let m = reTime.exec(v)
    if (m === null) {
        return null
    }
    let [, day, hh, mi, ss] = m
    if (!istime(`${day}T${hh}:${mi}:${ss}`)) {
        return null
    }
    let h = Number(hh) + hShift
    if (h >= 24) {
        h -= 24
        day = addDay(day, 1)
        if (day === '') { //超出9999年, 無法組成14位數字之id
            return null
        }
    }
    return { day, hh: String(h).padStart(2, '0'), mi, ss }
}


export default getTwTime
