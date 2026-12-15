const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'server-host-playit-ui-'));
app.setPath('userData', root);
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ serverDirectory: root, memory: 4 }));
app.requestSingleInstanceLock = () => true;
require('./main.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  const timeout = setTimeout(() => app.exit(1), 20000);
  try {
    const window = BrowserWindow.getAllWindows()[0];
    if (window.webContents.isLoading()) await new Promise(resolve => window.webContents.once('did-finish-load', resolve));
    const js = code => window.webContents.executeJavaScript(code);
    for (let i = 0; i < 50; i++) { if (await js(`document.getElementById('serverDirectory').value === ${JSON.stringify(root)}`)) break; await delay(100); }
    await js(`document.querySelector('[data-view="preferences"]').click()`);
    await delay(200);
    assert.equal(await js(`document.getElementById('playit-connect').textContent`), 'Connect Playit');
    assert.equal(await js(`document.getElementById('playit-import').textContent`), 'Browse for agent…');
    assert.equal(await js(`document.querySelector('.playit-agent-card:first-child strong').textContent`), 'New agent');
    const detected = path.join(root, 'playit.toml');
    fs.writeFileSync(detected, 'secret_key = "abcdef123456"');
    await js(`document.getElementById('playit-refresh').click()`);
    for (let i = 0; i < 30; i++) { if (await js(`Array.from(document.querySelectorAll('.playit-agent-card')).some(card => card.textContent.includes('Server folder agent'))`)) break; await delay(100); }
    assert.equal(await js(`Array.from(document.querySelectorAll('.playit-agent-card')).some(card => card.textContent.includes('Server folder agent'))`), true);
    assert.equal(await js(`document.getElementById('playit-agents').textContent.includes('abcdef123456')`), false);
    assert.equal(await js(`document.querySelector('.playit-agent-card:first-child .playit-agent-mark').textContent`), '+');
    const { agentDirectory } = require('./playit-agents.cjs');
    const savedDirectory = agentDirectory(path.join(root, 'playit'), { serverDirectory: root });
    fs.mkdirSync(savedDirectory, { recursive: true });
    fs.writeFileSync(path.join(savedDirectory, 'secret.toml'), 'secret_key = "abcdef654321"');
    await js(`document.getElementById('playit-refresh').click()`);
    for (let i = 0; i < 30; i++) { if (await js(`!!document.querySelector('input[name="playit-agent"][value="saved"]')`)) break; await delay(100); }
    assert.equal(await js(`document.querySelector('input[name="playit-agent"]:checked').value`), 'new');
    await js(`document.querySelector('input[name="playit-agent"][value="saved"]').click(); document.getElementById('playit-refresh').click()`);
    await delay(200);
    assert.equal(await js(`document.querySelector('input[name="playit-agent"]:checked').value`), 'saved');
    assert.equal(await js(`document.querySelectorAll('.playit-agent-card').length >= 3`), true);
    let selected = false;
    dialog.showOpenDialog = async () => { selected = true; return { canceled: true, filePaths: [] }; };
    await js(`document.getElementById('playit-import').click()`);
    for (let i = 0; i < 30; i++) { if (selected && await js(`!document.getElementById('playit-import').disabled`)) break; await delay(100); }
    assert.equal(selected, true);
    assert.equal(await js(`document.getElementById('playit-import').disabled`), false);
    window.webContents.send('server:state', { status: 'running', config: { serverDirectory: root, memory: 4 } });
    window.webContents.send('playit:state', { enabled: true, status: 'linking', message: 'Approve in Playit', claimUrl: 'https://playit.gg/claim/1234567890', address: '' });
    await delay(100);
    assert.equal(await js(`document.getElementById('playit-open').hidden`), false);
    assert.equal(await js(`document.getElementById('header-server-address').textContent`), 'On this computer');
    window.webContents.send('playit:state', { enabled: true, status: 'active', message: 'Connected', claimUrl: '', dashboardUrl: 'https://playit.gg/account/tunnels', address: 'friends.gl.joinmc.link' });
    await delay(100);
    assert.equal(await js(`document.getElementById('header-server-address').textContent`), 'friends.gl.joinmc.link');
    assert.equal(await js(`document.getElementById('copy-address').disabled`), false);
    assert.equal(await js(`document.querySelector('input[value="saved"]').closest('label').querySelector('.playit-agent-detail').textContent`), 'Connected');
    if (process.env.PLAYIT_SCREENSHOT) {
      await js(`document.querySelector('.playit-settings').scrollIntoView({ block: 'center' })`);
      await delay(100);
      fs.writeFileSync(process.env.PLAYIT_SCREENSHOT, (await window.webContents.capturePage()).toPNG());
    }
    window.webContents.send('network:state', { status: 'active', address: '203.0.113.4:25565', message: 'Router active' });
    await delay(100);
    assert.equal(await js(`document.getElementById('header-server-address').textContent`), 'friends.gl.joinmc.link');
    window.webContents.send('playit:state', { enabled: true, status: 'error', message: 'Disconnected', address: '' });
    await delay(100);
    assert.equal(await js(`document.getElementById('header-server-address').textContent`), 'On this computer');
    window.webContents.send('playit:state', { enabled: true, status: 'active', message: 'Connected', address: 'friends.gl.joinmc.link' });
    window.webContents.send('server:state', { status: 'stopped' });
    await delay(100);
    assert.equal(await js(`document.getElementById('header-server-address').textContent`), 'On this computer');
    console.log('Playit UI smoke passed: setup controls, address priority, disconnect, and server stop.');
    clearTimeout(timeout); app.exit(0);
  } catch (error) { console.error(error); clearTimeout(timeout); app.exit(1); }
});
app.on('will-quit', () => fs.rmSync(root, { recursive: true, force: true }));
