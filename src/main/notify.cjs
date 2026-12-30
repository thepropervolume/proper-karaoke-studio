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
module.exports = { notify };
