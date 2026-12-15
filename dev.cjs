const fs = require('node:fs');
const path = require('node:path');

function watchUI(window, directory = __dirname) {
  const files = new Set(['index.html', 'style.css', 'renderer.js', 'theme.js', 'icons.js', 'players-ui.js', 'map-ui.js', 'resources-ui.js', 'automations-ui.js', 'console-automations-ui.js', 'server-icon-ui.js']);
  const changed = new Set(); let timer;
  const watcher = fs.watch(directory, { persistent: false }, (_, filename) => {
    if (!filename || !files.has(String(filename))) return;
    changed.add(String(filename)); clearTimeout(timer);
    timer = setTimeout(async () => {
      if (window.isDestroyed()) return;
      const cssOnly = changed.size === 1 && changed.has('style.css'); changed.clear();
      try {
        if (cssOnly) await window.webContents.executeJavaScript(`for (const link of document.querySelectorAll('link[rel="stylesheet"]')) { const url = new URL(link.href); url.searchParams.set('dev', Date.now()); link.href = url.href; }`);
        else window.webContents.reloadIgnoringCache();
        console.log(`[dev] ${cssOnly ? 'Updated styles' : 'Reloaded interface'}`);
      } catch (error) { console.error('[dev] Live update failed:', error.message); }
    }, 150);
  });
  watcher.on('error', error => console.error('[dev] File watcher:', error.message));
  const close = () => { clearTimeout(timer); watcher.close(); };
  window.once('closed', close);
  console.log('[dev] Watching UI files. Main-process and preload changes need a restart.');
  return close;
}
module.exports = { watchUI };
