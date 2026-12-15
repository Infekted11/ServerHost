(() => {
  const button = document.getElementById('update-action');
  const status = document.getElementById('update-status');
  let available = false;
  async function run() {
    button.disabled = true;
    status.textContent = available ? 'Downloading and verifying the installer…' : 'Checking GitHub…';
    try {
      const result = await (available ? window.host.installUpdate() : window.host.checkUpdate());
      if (!result.ok) throw Error(result.error);
      if (available) { status.textContent = 'Finish installation in the window that opens.'; return; }
      const { current, latest } = result.value;
      document.querySelector('footer .version').textContent = '/ ' + current;
      available = Boolean(latest);
      status.textContent = available ? 'Installed ' + current + ' · Stop the server first. The app will close and open the installer.' : current + ' · Up to date';
      button.textContent = available ? 'Update to ' + latest : 'Check again';
    } catch (error) {
      status.textContent = error.message;
    } finally { button.disabled = false; }
  }
  button.onclick = run;
  run();
})();
