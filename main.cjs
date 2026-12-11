const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ServerIcon } = require('./server-icon.cjs');
const { Resources } = require('./resources.cjs');
const { Players, installBridge } = require('./players.cjs');
const { ServerController } = require('./controller.cjs');
const { ServerFiles } = require('./files.cjs');
const { Preferences } = require('./preferences.cjs');
const { Forwarding } = require('./forwarding.cjs');
const { detectPlugins, initializePlugin } = require('./plugins.cjs');
let window, controller, quitting = false;
app.disableHardwareAcceleration();
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { window?.show(); window?.focus(); });
  app.whenReady().then(() => {
    const serverDirectory = path.join(app.getPath('desktop'), 'testServer');
    const javaHome = '/Library/Java/JavaVirtualMachines/temurin-25.jdk/Contents/Home/bin/java';
    let jar = 'paper-26.3-273.jar';
    try { jar = fs.readdirSync(serverDirectory).find(name => /^paper.*\.jar$/.test(name)) || jar; } catch {}
    controller = new ServerController(path.join(app.getPath('userData'), 'config.json'), {
      serverDirectory, jarPath: path.join(serverDirectory, jar), javaPath: fs.existsSync(javaHome) ? javaHome : '/usr/bin/java',
      logDirectory: path.join(app.getPath('userData'), 'logs'), memory: 4,
    });
    const send = (name, value) => { if (window && !window.isDestroyed()) window.webContents.send(name, value); };
    const files = new ServerFiles(controller);
    const players = new Players(controller);
    const resources = new Resources(controller);
    const serverIcon = new ServerIcon(controller, nativeImage);
    const preferences = new Preferences(path.join(app.getPath('userData'), 'preferences.json'), controller);
    const forwarding = new Forwarding();
    forwarding.on('state', value => send('network:state', value));
    let lastStatus = controller.status;
    controller.on('state', value => {
      if (lastStatus !== value.status) {
        lastStatus = value.status;
        if (value.status === 'running' || value.status === 'stopping' || value.status === 'stopped') forwarding.sync(preferences.network(), value.status === 'running');
      }
    });
    controller.on('log', value => send('server:log', value));
    controller.on('state', value => send('server:state', { ...value, lines: undefined }));
    const handle = (name, callback) => ipcMain.handle(name, async (event, ...args) => {
      if (event.sender !== window.webContents) throw new Error('Unknown window.');
      try { return { ok: true, value: await callback(...args) }; }
      catch (error) { return { ok: false, error: error.message }; }
    });
    handle('snapshot', () => controller.snapshot());
    handle('icon:get', () => serverIcon.read());
    handle('icon:choose', async () => {
      const result = await dialog.showOpenDialog(window, { title: 'Choose server icon', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      return result.canceled ? null : serverIcon.save(result.filePaths[0]);
    });
    handle('icon:remove', () => serverIcon.remove());
    handle('resources:get', () => resources.snapshot());
    handle('players:get', () => players.snapshot());
    handle('players:skin', uuid => players.skin(uuid));
    handle('appearance:get', () => preferences.appearance());
    handle('appearance:save', value => preferences.appearance(value));
    handle('network:get', () => ({ ...preferences.network(), forwarding: forwarding.state }));
    handle('network:save', async value => { const network = preferences.saveNetwork(value); await forwarding.sync(network, false); return { ...network, forwarding: forwarding.state }; });
    handle('network:retry', async () => { if (controller.status !== 'running') throw new Error('Start the server before retrying UPnP.'); await forwarding.sync(preferences.network(), true); return forwarding.state; });
    handle('files:list', relative => files.list(relative));
    handle('files:read', relative => files.read(relative));
    handle('files:write', (relative, text, version) => files.write(relative, text, version));
    handle('files:mkdir', (relative, name) => files.mkdir(relative, name));
    handle('plugins:list', () => detectPlugins(files));
    handle('plugins:initialize', jar => initializePlugin(files, jar));
    handle('save', value => controller.save(value));
    handle('start', () => { if (controller.child) throw new Error('The server is already active.'); installBridge(controller.config.serverDirectory); return controller.start(); });
    handle('stop', () => controller.stop());
    handle('command', value => controller.command(value));
    handle('pick', async key => {
      if (!['serverDirectory', 'jarPath', 'javaPath', 'logDirectory'].includes(key)) throw new Error('Unknown path.');
      const directory = key.endsWith('Directory');
      const result = await dialog.showOpenDialog(window, { defaultPath: controller.config[key], properties: [directory ? 'openDirectory' : 'openFile'], ...(key === 'jarPath' ? { filters: [{ name: 'Server JAR', extensions: ['jar'] }] } : {}) });
      return result.canceled ? null : result.filePaths[0];
    });
    handle('reveal', async key => {
      if (!['serverDirectory', 'logDirectory'].includes(key)) throw new Error('Unknown folder.');
      if (key === 'logDirectory') fs.mkdirSync(controller.config[key], { recursive: true });
      const error = await shell.openPath(controller.config[key]); if (error) throw new Error(error);
    });
    window = new BrowserWindow({ width: 1240, height: 840, minWidth: 920, minHeight: 680, title: 'Server Host', backgroundColor: '#101211', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    window.setMenuBarVisibility(false);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.loadFile('index.html');
    if (!app.isPackaged && process.argv.includes('--dev')) require('./dev.cjs').watchUI(window);
    window.on('close', event => {
      if (quitting) return;
      if (!controller.child) {
        event.preventDefault();
        forwarding.close().finally(() => { quitting = true; app.quit(); });
        return;
      }
      event.preventDefault();
      const choice = dialog.showMessageBoxSync(window, { type: 'question', buttons: ['Keep open', 'Stop server and quit'], defaultId: 0, cancelId: 0, message: 'The server is still active.', detail: 'Stopping saves the world before Server Host closes.' });
      if (choice === 1) {
        controller.stop();
        const finish = state => { if (state.status === 'stopped') { forwarding.close().finally(() => { quitting = true; app.quit(); }); } };
        controller.on('state', finish);
      }
    });
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => { if (controller?.child && !quitting) { event.preventDefault(); window?.close(); } });
}
