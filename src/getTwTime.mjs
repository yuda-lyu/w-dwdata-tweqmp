import timeTZ2offset from 'wsemi/src/timeTZ2offset.mjs'


//reTime, 觀測時間之值, 真實檔皆為此格式; 限日期與時間以1個半形空格分隔且不帶毫秒與時區, timeTZ2offset另收'T'分隔與毫秒, 故須由此先擋
let reTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/


/**
 * 地震觀測時間(UTC+0)字串轉台灣時間(UTC+8)字串，供checkData與parseData共用，使兩者判定一致(本套件內部使用)
 *
 * 台灣時間固定UTC+8(不採歷史夏令時間)；日期時間是否真實存在(年份0000~9999)與位移換算(跨日、月、年依格里曆)皆交wsemi之timeTZ2offset，不經本機時間與本機時區
 *
 * @param {String} v 輸入觀測時間字串，格式'YYYY-MM-DD HH:mm:ss'
 * @returns {String} 回傳台灣時間字串'YYYY-MM-DDTHH:mm:ss+08:00'；格式不符、非真實存在之日期時間、或加8小時後超出9999年(無法組成14位數字之id)時回傳''
 */
let getTwTime = (v) => {
    if (!reTime.test(v)) {
        return ''
    }
    return timeTZ2offset(`${v.replace(' ', 'T')}Z`, '+08:00')
}


export default getTwTime
