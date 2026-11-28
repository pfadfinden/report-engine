// Start the download as soon as the finished report is shown. The download link
// stays as the fallback for browsers without JavaScript or if this one is blocked.
(function () {
  var link = document.querySelector('[data-auto-download]');
  if (!link) return;

  // history.state survives reload and back/forward, so those don't download the file again.
  if (history.state && history.state.autoDownloaded) return;
  history.replaceState({ autoDownloaded: true }, '');

  var hint = document.querySelector('[data-auto-download-hint]');
  if (hint) hint.hidden = false;

  link.click();
})();
