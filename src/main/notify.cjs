/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
function createExportNotifier({ app, Notification }, platform = process.platform) {
  if (platform === 'win32') {
    // Electron can register a per-user Start shortcut when showing a toast.
    // A source run would register electron.exe under the installer's ID, hiding
    // KaraStudio in Search and changing the sender on installed notifications.
    if (!app.isPackaged) return () => false;
    app.setAppUserModelId('com.thepropervolume.karaokestudio');
  }
  return (result, label, focus) => notify(Notification, result, label, focus);
}

function notify(Notification, result, label, focus) {
  try {
    if (!Notification.isSupported()) return false;
    const message = new Notification({
      title: result === 'success' ? 'KaraStudio export complete' : 'KaraStudio export failed',
      body: label + (result === 'success' ? ' finished successfully.' : ' could not finish. Check the export details.'),
    });
    if (focus) message.once('click', focus);
    message.show();
    return true;
  } catch { return false; }
}
module.exports = { createExportNotifier };
