import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import assert from 'assert'


//掛載點型目錄連結(僅Windows): junction指向磁碟區GUID路徑(\\?\Volume{...}\...)者, lstat回報為資料夾而非符號連結, 只有fs.realpathSync.native解得出其指向; 建立不需系統管理員權限


//volumeRootOf, 磁碟機根目錄(如'C:\')對應之磁碟區GUID路徑(以反斜線結尾)
let volumeRootOf = (root) => {
    let r = spawnSync('mountvol', [root, '/L'], { windowsHide: true, encoding: 'utf8', timeout: 20000 })
    let s = String(r.stdout || '').trim()
    assert.ok(/^\\\\\?\\Volume\{[0-9a-fA-F-]+\}\\$/.test(s), '無法取得磁碟區GUID路徑(mountvol), 無法建立掛載點型目錄連結')
    return s
}


//isMountLink, fp是否為掛載點型目錄連結: lstat為資料夾而其實際位置之上層不是上層之實際位置
let isMountLink = (fp) => {
    let st = fs.lstatSync(fp)
    if (st.isSymbolicLink() || !st.isDirectory()) {
        return false
    }
    return path.dirname(fs.realpathSync.native(fp)) !== fs.realpathSync.native(path.dirname(fp))
}


//mkMountLink, 建立指向資料夾fdTar之掛載點型目錄連結fp, 並確認建出者確為該型(否則測試失敗而非略過)
let mkMountLink = (fdTar, fp) => {
    let abs = path.resolve(fdTar)
    let root = path.parse(abs).root
    fs.symlinkSync(`${volumeRootOf(root)}${abs.slice(root.length)}`, path.resolve(fp), 'junction')
    assert.ok(isMountLink(fp), '建出者須為掛載點型目錄連結')
    assert.strict.deepEqual(fs.realpathSync.native(fp).toLowerCase(), fs.realpathSync.native(abs).toLowerCase())
}


export { mkMountLink, isMountLink }
