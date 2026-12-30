const { BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { readActivity } = require('./activity.cjs');

function createLogWindow(profile) {
  let viewer;
  ipcMain.handle('studio:read-activity', event => {
    if (!viewer || viewer.isDestroyed() || event.sender !== viewer.webContents || event.senderFrame !== event.sender.mainFrame)
      throw new Error('Only the Activity Log can read entries.');
    return readActivity(profile);
  });
  return (editor, theme) => {
    if (!viewer || viewer.isDestroyed()) {
      const window = new BrowserWindow({
        width: 820, height: 550, minWidth: 510, minHeight: 340, parent: editor,
        show: false, backgroundColor: theme === 'day' ? '#fafcff' : '#0b111b',
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false,
          preload: path.join(__dirname, 'preload.cjs'), additionalArguments: ['--studio-log-window'] },
      });
      viewer = window;
      window.removeMenu();
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      window.once('ready-to-show', () => { if (!window.isDestroyed()) window.show(); });
      const load = process.env.VITE_DEV_SERVER_URL
        ? window.loadURL(new URL('/src/activity/index.html#' + theme, process.env.VITE_DEV_SERVER_URL).href)
        : window.loadFile(path.join(__dirname, '..', 'dist', 'src', 'activity', 'index.html'), { hash: theme });
      void load.catch(() => { if (!window.isDestroyed()) window.destroy(); });
    } else {
      if (viewer.isMinimized()) viewer.restore();
      viewer.show();
      viewer.focus();
    }
  };
}
module.exports = { createLogWindow };
