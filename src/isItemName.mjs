//isItemName, 主鍵值能否作為本機資料夾內之單一項目名稱(以主鍵值組結果夾路徑前檢查, 規則R-ID-01):
//非空字串、非'.'與'..'、不含'/'、反斜線與NUL; Windows另拒冒號(磁碟代號、NTFS資料流寫法)
//不另拒尾端之點或空白與保留裝置名: 經Node之fs操作時照原名處理
//platform預設process.platform, 以參數注入供測試非Windows之行為
let isItemName = (name, platform = process.platform) => {

    //check
    if (typeof name !== 'string' || name === '' || name === '.' || name === '..') {
        return false
    }
    if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf('\0') >= 0) {
        return false
    }

    return platform !== 'win32' || name.indexOf(':') < 0
}


export default isItemName
