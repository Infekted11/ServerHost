const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ServerIcon } = require('./server-icon.cjs');
const { AutomationRunner } = require('./automation-runner.cjs');
const { Automations } = require('./automations.cjs');
const { Resources } = require('./resources.cjs');
const { Players, installBridge } = require('./players.cjs');
const { Atlas } = require('./atlas.cjs');
const { ServerController } = require('./controller.cjs');
const { logDirectory } = require('./server-config.cjs');
const { ServerFiles } = require('./files.cjs');
const { Preferences } = require('./preferences.cjs');
const { Forwarding } = require('./forwarding.cjs');
const { Playit } = require('./playit.cjs');
const { discoverAgents } = require('./playit-agents.cjs');
const { detectPlugins, initializePlugin, installPlugin } = require('./plugins.cjs');
let window, controller, quitting = false;
app.disableHardwareAcceleration();
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { window?.show(); window?.focus(); });
  app.whenReady().then(() => {
    const serverDirectory = path.join(app.getPath('desktop'), 'MinecraftServer');
    controller = new ServerController(path.join(app.getPath('userData'), 'config.json'), {
      serverDirectory, jarPath: '', javaPath: '', logDirectory: '', memory: 4,
    });
    const send = (name, value) => { if (window && !window.isDestroyed()) window.webContents.send(name, value); };
    const files = new ServerFiles(controller);
    const players = new Players(controller);
    const atlas = new Atlas(controller, (buffer, size) => nativeImage.createFromBuffer(buffer).resize({ width: size, height: size, quality: 'good' }).toPNG());
    const resources = new Resources(controller);
    const serverIcon = new ServerIcon(controller, nativeImage);
    const preferences = new Preferences(path.join(app.getPath('userData'), 'preferences.json'), controller);
    const forwarding = new Forwarding();
    const playit = new Playit(path.join(app.getPath('userData'), 'playit'));
    const closeNetwork = () => Promise.all([forwarding.close(), playit.close()]);
    playit.on('state', value => send('playit:state', value));
    forwarding.on('state', value => send('network:state', value));
    let lastStatus = controller.status;
    controller.on('state', value => {
      if (lastStatus !== value.status) {
        lastStatus = value.status;
        if (value.status === 'running' || value.status === 'stopping' || value.status === 'stopped') {
          const network = preferences.network();
          forwarding.sync({ ...network, autoForward: network.autoForward && !network.playitEnabled }, value.status === 'running');
          playit.sync(network, value.status === 'running');
        }
      }
    });
    controller.on('log', value => send('server:log', value));
    controller.on('state', value => send('server:state', { ...value, lines: undefined }));
    const handle = (name, callback) => ipcMain.handle(name, async (event, ...args) => {
      if (event.sender !== window.webContents) throw new Error('Unknown window.');
      try { return { ok: true, value: await callback(...args) }; }
      catch (error) { return { ok: false, error: error.message }; }
    });
    require('./updates.cjs').register(handle, app, shell, controller);
    handle('snapshot', () => controller.snapshot());
    handle('icon:get', () => serverIcon.read());
    handle('icon:choose', async () => {
      const result = await dialog.showOpenDialog(window, { title: 'Choose server icon', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      return result.canceled ? null : serverIcon.save(result.filePaths[0]);
    });
    handle('icon:remove', () => serverIcon.remove());
    handle('resources:get', () => resources.snapshot());
    handle('players:get', () => players.snapshot());
    handle('atlas:get', query => atlas.read(query));
    handle('atlas:preview', async () => {
      const { scope, worlds } = await atlas.read();
      if (!worlds.length) return null;
      const dir = path.join(scope, 'plugins', 'ServerHostBridge', 'atlas', worlds[0].id);
      const [x,z,size] = (await fs.promises.readFile(path.join(dir,'border.txt'),'utf8')).trim().split(',').map(Number);
      if (![x,z,size].every(Number.isFinite) || size <= 0) return null;
      const image = await nativeImage.createThumbnailFromPath(path.join(dir,'world-map.png'), {width: 1536,height: 1536});
      return {scope, worlds, x, z, size, url:image.toDataURL()};
    });
    handle('players:skin', uuid => players.skin(uuid));
    handle('appearance:get', () => preferences.appearance());
    handle('appearance:save', value => preferences.appearance(value));
    handle('network:get', () => ({ ...preferences.network(), forwarding: forwarding.state, playit: playit.state }));
    handle('network:save', async value => { const network = preferences.saveNetwork(value); await forwarding.sync(network, false); await playit.sync(network, false); return { ...network, forwarding: forwarding.state, playit: playit.state }; });
    handle('playit:agents', async () => (await discoverAgents(playit.root, preferences.network())).map(({ id, label, filename }) => ({ id, label, path: filename })));
    handle('playit:connect', async selection => {
      let network = preferences.network();
      if (selection === 'new') await playit.newAgent(network);
      else if (selection && selection !== 'saved') {
        const agent = (await discoverAgents(playit.root, network)).find(agent => agent.id === selection);
        if (!agent) throw new Error('This Playit agent is no longer available. Refresh the agent list and try again.');
        await playit.importAgent(network, agent.filename);
      }
      network = preferences.setPlayit(true);
      await forwarding.close(); await playit.close();
      return playit.sync(network, controller.status === 'running', true);
    });
    handle('playit:import', async () => {
      const network = preferences.network();
      const result = await dialog.showOpenDialog(window, { title: 'Choose existing Playit agent credential', properties: ['openFile'], filters: [{ name: 'Playit credential (secret.toml or playit.toml)', extensions: ['toml'] }] });
      if (result.canceled || !result.filePaths[0]) return playit.state;
      if (preferences.network().serverDirectory !== network.serverDirectory) throw new Error('The selected server changed. Try connecting the existing agent again.');
      await playit.importAgent(network, result.filePaths[0]);
      const enabled = preferences.setPlayit(true);
      await forwarding.close();
      return playit.sync(enabled, controller.status === 'running', true);
    });
    handle('playit:disconnect', async () => { preferences.setPlayit(false); await playit.close(); playit.state.enabled = false; return playit.state; });
    handle('playit:open', async () => {
      const url = playit.state.claimUrl || playit.state.dashboardUrl;
      if (!url || new URL(url).origin !== 'https://playit.gg') throw new Error('Connect Playit first and wait for the setup link.');
      await shell.openExternal(url);
    });
    handle('network:retry', async () => { if (preferences.network().playitEnabled) throw new Error('Disconnect Playit before using UPnP.'); if (controller.status !== 'running') throw new Error('Start the server before retrying UPnP.'); await forwarding.sync(preferences.network(), true); return forwarding.state; });
    handle('files:list', relative => files.list(relative));
    handle('files:read', relative => files.read(relative));
    handle('files:write', (relative, text, version) => files.write(relative, text, version));
    handle('files:mkdir', (relative, name) => files.mkdir(relative, name));
    handle('plugins:list', () => detectPlugins(files));
    handle('plugins:add', async () => {
      if (controller.status !== 'stopped') throw new Error('Stop the server before adding plugins.');
      const result = await dialog.showOpenDialog(window, { title: 'Add plugin', properties: ['openFile'], filters: [{ name: 'Plugin JAR', extensions: ['jar'] }] });
      if (result.canceled || !result.filePaths.length) return null;
      return installPlugin(files, result.filePaths[0]);
    });
    handle('plugins:initialize', jar => initializePlugin(files, jar));
    handle('save', async value => { const result = controller.save(value); await playit.sync(preferences.network(), false); return result; });
    const startServer = () => {
      if (controller.child) throw new Error('The server is already active.');
      try { installBridge(controller.config.serverDirectory); }
      catch (error) { controller.log(`Player monitoring unavailable: ${error.message}`, 'host'); }
      return controller.start();
    };
    handle('start', startServer);
    const automationRunner = new AutomationRunner(controller, startServer);
    const automations = new Automations(path.join(app.getPath('userData'), 'automations.json'), step => automationRunner.execute(step));
    handle('automations:run', id => automations.run(id));
    handle('automations:list', () => automations.list());
    handle('automations:add', value => automations.add(value));
    handle('automations:update', (id, value) => automations.add(value, id));
    handle('automations:remove', id => automations.remove(id));
    const automationTimer = setInterval(() => automations.tick().catch(error => controller.log('Automation: ' + error.message, 'error')), 1000);
    app.on('will-quit', () => clearInterval(automationTimer));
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
      const directory = key === 'logDirectory' ? logDirectory(controller.config) : controller.config[key];
      if (key === 'logDirectory') fs.mkdirSync(directory, { recursive: true });
      const error = await shell.openPath(directory); if (error) throw new Error(error);
    });
    window = new BrowserWindow({ width: 1240, height: 840, minWidth: 920, minHeight: 680, title: 'Server Host', backgroundColor: '#101211', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    window.setMenuBarVisibility(false);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.loadFile('index.html');
    playit.sync(preferences.network(), false);
    if (!app.isPackaged && process.argv.includes('--dev')) require('./dev.cjs').watchUI(window);
    window.on('close', event => {
      if (quitting) return;
      if (!controller.child) {
        event.preventDefault();
        closeNetwork().finally(() => { quitting = true; app.quit(); });
        return;
      }
      event.preventDefault();
      const choice = dialog.showMessageBoxSync(window, { type: 'question', buttons: ['Keep open', 'Stop server and quit'], defaultId: 0, cancelId: 0, message: 'The server is still active.', detail: 'Stopping saves the world before Server Host closes.' });
      if (choice === 1) {
        controller.stop();
        const finish = state => { if (state.status === 'stopped') { closeNetwork().finally(() => { quitting = true; app.quit(); }); } };
        controller.on('state', finish);
      }
    });
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => { if (controller?.child && !quitting) { event.preventDefault(); window?.close(); } });
}
