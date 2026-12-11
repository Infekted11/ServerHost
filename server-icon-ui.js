(function () {
  const $ = id => document.getElementById(id); let request = 0;
  function render(icon) {
    for (const prefix of ['header', 'settings']) {
      const image = $(prefix + '-icon-image'); image.hidden = !icon.dataUrl;
      $(prefix + '-icon-placeholder').hidden = Boolean(icon.dataUrl);
      if (icon.dataUrl) image.src = icon.dataUrl; else image.removeAttribute('src');
    }
    $('remove-server-icon').disabled = !icon.exists;
    $('server-icon-note').textContent = icon.message || (icon.exists ? 'server-icon.png · 64 × 64' : 'No icon selected.');
  }
  async function refresh() { const id = ++request; try { const icon = await call('serverIcon'); if (id === request) render(icon); } catch (error) { $('server-icon-note').textContent = error.message; } }
  $('choose-server-icon').addEventListener('click', async () => {
    if (dirty) { notice('Save the server configuration before choosing its icon.', true); return; }
    try { const icon = await call('chooseServerIcon'); if (!icon) return; ++request; render(icon); notice('Server icon saved. Restart the server to update its icon in Minecraft.'); } catch (error) { showError(error); }
  });
  $('remove-server-icon').addEventListener('click', async () => {
    if (dirty) { notice('Save the server configuration before changing its icon.', true); return; }
    try { ++request; render(await call('removeServerIcon')); notice('Server icon removed. The previous icon is saved as a backup. Restart the server to update Minecraft.'); } catch (error) { showError(error); }
  });
  $('header-server-icon').addEventListener('click', async () => { await switchView('preferences'); if (currentView === 'preferences') $('server-icon-settings').scrollIntoView({ block: 'nearest' }); });
  window.serverIconView = { refresh, render }; refresh();
})();
