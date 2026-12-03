import assert from 'assert'
import _ from 'lodash-es'
import { spawnSync } from 'child_process'


//觀測時間為UTC+0, 解析結果為台灣時間(固定UTC+8), 不受執行主機之時區(含夏令時間空窗、整日跳過、歷史夏令時間)影響;
//主機時區以子行程之環境變數TZ指定

describe('parseData: 主機時區不影響結果', function() {

    //offsetByTz, 各時區於2021-01-15之getTimezoneOffset(分), 用以確認子行程之TZ確已生效
    let offsetByTz = {
        'Asia/Taipei': -480,
        'UTC': 0,
        'America/New_York': 300,
        'Europe/London': 0,
        'America/Sao_Paulo': 180,
        'Asia/Kolkata': -330,
        'Australia/Lord_Howe': -660,
        'Pacific/Apia': -840,
        'Pacific/Kiritimati': -840,
    }

    //cases, [觀測時間(UTC+0), 台灣時間(UTC+8)], 期望值為手寫
    let cases = [
        ['2021-12-31 16:34:56', '2022-01-01 00:34:56'], //跨年
        ['2021-12-31 15:59:59', '2021-12-31 23:59:59'], //不跨日之界上
        ['2021-04-30 16:00:07', '2021-05-01 00:00:07'], //跨月
        ['2024-02-28 20:11:12', '2024-02-29 04:11:12'], //閏年進入2/29
        ['2023-02-28 20:11:12', '2023-03-01 04:11:12'], //平年2月末
        ['2024-02-29 23:45:01', '2024-03-01 07:45:01'], //閏日跨月
        ['2000-02-28 16:00:00', '2000-02-29 00:00:00'], //能被400整除之世紀年為閏年
        ['2100-02-28 16:00:00', '2100-03-01 00:00:00'], //其他世紀年為平年
        ['2021-07-15 03:04:05', '2021-07-15 11:04:05'], //一般
        ['2021-03-14 02:30:15', '2021-03-14 10:30:15'], //美東夏令時間空窗內之時刻
        ['2021-03-13 22:10:20', '2021-03-14 06:10:20'], //加8小時跨越美東夏令時間起始
        ['2021-11-07 01:30:00', '2021-11-07 09:30:00'], //美東夏令時間結束之重複時刻
        ['2021-03-28 01:30:00', '2021-03-28 09:30:00'], //倫敦夏令時間空窗內之時刻
        ['2011-12-30 01:02:03', '2011-12-30 09:02:03'], //薩摩亞整日跳過之日
        ['2011-12-29 16:00:00', '2011-12-30 00:00:00'], //跨日進位落入薩摩亞跳過之日(以本機日曆求次日者得12-31)
        ['2011-12-30 16:00:00', '2011-12-31 00:00:00'], //跨日進位自薩摩亞跳過之日跨出(以本機日曆求次日者得次年1-01)
        ['2021-10-03 02:15:00', '2021-10-03 10:15:00'], //豪勳爵島之半小時夏令時間空窗
        ['1975-07-01 16:05:06', '1975-07-02 00:05:06'], //台北歷史夏令時間期間, 仍固定UTC+8
        ['0000-02-28 20:00:01', '0000-02-29 04:00:01'], //年0000為閏年
        ['0050-03-04 05:06:07', '0050-03-04 13:06:07'], //年份0000~0099不得對映為19xx
        ['0099-12-31 16:00:00', '0100-01-01 00:00:00'],
        ['0999-12-31 16:00:00', '1000-01-01 00:00:00'],
        ['9999-12-31 15:59:59', '9999-12-31 23:59:59'], //加8小時後仍為4位數年份之上限
    ]

    //bads, 無效之觀測時間, 於任一主機時區皆須以固定詞彙拒絕
    let bads = [
        '9999-12-31 16:00:00', //加8小時後年份為5位數
        '2021-02-29 00:00:00', //平年無2/29
        '0001-02-29 00:00:00', //年1非閏年
        '2021-12-31 24:00:00',
        '2021-12-31 16:60:00',
        '2021-12-31 16:00:60',
        '2021-13-01 16:00:00',
        '2021-12-31T16:00:00', //須以空白分隔
        '2021-12-31\t16:00:00', //分隔須為1個半形空格
        '2021-12-31  16:00:00',
        '', //標籤之後無值
    ]

    let msgTime = 'invalid c.observationTime: must be a date time string YYYY-MM-DD HH:mm:ss'

    //expOk, 有效觀測時間之期望結果; time帶固定位移+08:00, timeRec沿用既有格式'YYYY-MM-DD HH-mm:ss'
    let expOk = (tw) => {
        let tag = tw.replace(/[- :]/g, '')
        let day = tw.slice(0, 10)
        return {
            ok: true,
            msg: '',
            id: tag,
            time: `${day}T${tw.slice(11)}+08:00`,
            timeRec: `${day} ${tw.slice(11, 13)}-${tw.slice(14)}`,
            timeTag: tag,
        }
    }

    //run, 以TZ=tz起子行程
    let run = (tz, times) => {
        let p = spawnSync(process.execPath, ['./test/lib/runInTz.mjs', JSON.stringify(times)], {
            env: { ...process.env, TZ: tz },
            encoding: 'utf8',
            windowsHide: true,
            timeout: 60000,
        })
        assert.ok(p.status === 0, `子行程失敗(TZ=${tz}): ${p.stderr}`)
        return JSON.parse(p.stdout)
    }

    it('期望值之自檢: 手寫之時間字串格式正確, 且id、time、timeRec之組法如期', async () => {
        //以1筆逐字手寫之完整期望核對expOk, 避免組法錯誤而期望值跟著錯
        let r = expOk('2022-01-01 00:34:56')
        let rr = {
            ok: true,
            msg: '',
            id: '20220101003456',
            time: '2022-01-01T00:34:56+08:00',
            timeRec: '2022-01-01 00-34:56',
            timeTag: '20220101003456',
        }
        assert.strict.deepEqual(r, rr)
    })

    _.each(offsetByTz, (offsetMin, tz) => {
        it(`主機時區${tz}: id、time、timeRec、timeTag皆為台灣時間, 與主機時區無關`, async () => {
            let r = run(tz, cases.map((v) => v[0]))
            assert.strict.deepEqual(r.offsetMin, offsetMin) //TZ須確已生效
            let rr = cases.map((v) => expOk(v[1]))
            assert.strict.deepEqual(r.rows, rr)
        })
    })

    _.each(['Asia/Taipei', 'UTC', 'America/New_York', 'Pacific/Apia'], (tz) => {
        it(`主機時區${tz}: 無效之觀測時間由checkData與parseData以相同固定詞彙拒絕`, async () => {
            let r = run(tz, bads)
            assert.strict.deepEqual(r.offsetMin, offsetByTz[tz])
            let rr = bads.map(() => ({ ok: false, msg: msgTime, err: msgTime }))
            assert.strict.deepEqual(r.rows, rr)
        })
    })

})
