// 下載版（Windows）主程式：載入單一檔案版網頁，並自動從 GitHub Releases 更新
const { app, BrowserWindow, dialog, Menu, shell } = require('electron');
const path = require('path');
const { autoUpdater } = require('electron-updater');

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: '3D 教學建模',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'dist-single', 'index.html'));
  // 外部連結用系統瀏覽器開啟
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.key === 'F12' && input.type === 'keyDown') win.webContents.toggleDevTools();
  });
}

function setupUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', async (info) => {
    const r = await dialog.showMessageBox(win, {
      type: 'info',
      buttons: ['立即重新啟動並更新', '稍後（關閉程式時自動更新）'],
      defaultId: 0,
      cancelId: 1,
      title: '有新版本',
      message: `新版本 ${info.version} 已下載完成。`,
      detail: '請先儲存作品。重新啟動後就會是最新版本。',
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on('error', (err) => console.error('更新失敗', err));
  autoUpdater.checkForUpdates().catch(() => {});
  // 每 2 小時再檢查一次
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 2 * 60 * 60 * 1000);
}

app.whenReady().then(() => {
  createWindow();
  setupUpdater();
});
app.on('window-all-closed', () => app.quit());
