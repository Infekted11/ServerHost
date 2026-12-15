const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ServerFiles } = require('./files.cjs');
const { Preferences } = require('./preferences.cjs');
const { Forwarding } = require('./forwarding.cjs');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'server-host-services-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const controller = { config: { serverDirectory: root }, child: null };
  return { root, controller, files: new ServerFiles(controller), prefs: new Preferences(path.join(root, 'prefs.json'), controller) };
}
test('file browser edits configs with backups and detects conflicting disk edits', t => {
  const { root, files, controller } = fixture(t);
  files.mkdir('', 'plugins'); fs.writeFileSync(path.join(root, 'plugins', 'config.yml'), 'cost: 1\n');
  const file = files.read('plugins/config.yml'); assert.equal(file.editable, true);
  files.write(file.path, 'cost: 2\n', file.version);
  assert.equal(fs.readFileSync(path.join(root, 'plugins', 'config.yml.server-host.bak'), 'utf8'), 'cost: 1\n');
  assert.throws(() => files.write(file.path, 'cost: 3', file.version), /changed on disk/);
  controller.child = {}; assert.throws(() => files.write(file.path, 'cost: 3', files.read(file.path).version), /Stop/);
});
test('file browser rejects traversal, escaping symlinks, and invalid folder names', t => {
  const { root, files } = fixture(t);
  assert.throws(() => files.list('..'), /outside/);
  fs.symlinkSync(os.tmpdir(), path.join(root, 'escape'), 'junction'); assert.throws(() => files.list('escape'), /outside/);
  assert.throws(() => files.mkdir('', '../escape'), /without slashes/);
});
test('network save preserves unrelated properties and backs up the original', t => {
  const { root, prefs, controller } = fixture(t);
  const original = '# Settings\r\nmotd=hello\r\nserver-port=25565\r\nserver-ip=\r\nonline-mode=true\r\n';
  fs.writeFileSync(path.join(root, 'server.properties'), original);
  prefs.saveNetwork({ serverPort: 25566, externalPort: 25570, bindAddress: '', autoForward: true });
  const source = fs.readFileSync(path.join(root, 'server.properties'), 'utf8');
  assert.match(source, /server-port=25566\r\n/); assert.match(source, /online-mode=true/);
  assert.equal(fs.readFileSync(path.join(root, 'server.properties.server-host.bak'), 'utf8'), original);
  assert.equal(prefs.network().externalPort, 25570); assert.equal(prefs.network().autoForward, true);
  controller.child = {}; assert.throws(() => prefs.saveNetwork({}), /Stop/);
});
test('appearance persists independently of a running server and ports validate', t => {
  const { prefs, controller, root } = fixture(t); controller.child = {};
  prefs.appearance({ accent: '#91c5ff', brightness: 96 });
  assert.equal(new Preferences(path.join(root, 'prefs.json'), controller).appearance().brightness, 96);
  assert.throws(() => prefs.appearance({ accent: 'invalid', brightness: 10 }), /valid/);
  controller.child = null;
  assert.throws(() => prefs.saveNetwork({ serverPort: 70000 }), /Port/);
});
function fakeClient() {
  const calls = [];
  return { calls, getMappings: async () => [], portMapping: async options => calls.push(['map', options]), portUnmapping: async options => calls.push(['unmap', options]), externalIp: async () => '203.0.113.4', destroy: async () => calls.push(['destroy']) };
}
test('UPnP uses selected TCP ports, reports router acceptance, and removes on stop', async () => {
  const client = fakeClient(), forward = new Forwarding(async () => client);
  await forward.sync({ serverPort: 25565, externalPort: 25570, autoForward: true }, true);
  assert.equal(forward.state.status, 'active'); assert.equal(forward.state.address, '203.0.113.4:25570');
  assert.equal(client.calls[0][1].protocol, 'TCP'); assert.equal(client.calls[0][1].private, 25565);
  await forward.close(); assert.ok(client.calls.some(call => call[0] === 'unmap' && call[1].public === 25570)); assert.equal(forward.state.status, 'off');
});
test('UPnP router failures are visible and do not claim a successful mapping', async () => {
  const client = fakeClient(); client.portMapping = async () => { throw new Error('No gateway'); };
  const forward = new Forwarding(async () => client);
  await forward.sync({ serverPort: 25565, externalPort: 25565, autoForward: true }, true);
  assert.equal(forward.state.status, 'error'); assert.match(forward.state.message, /No gateway/); assert.equal(forward.state.address, '');
  assert.equal(client.calls.some(call => call[0] === 'unmap'), false);
  await forward.close();
});
test('UPnP leaves a conflicting router rule untouched', async () => {
  const client = fakeClient(); client.getMappings = async () => [{ public: { port: 25565 }, protocol: 'tcp', private: { port: 25565 }, local: false, description: 'other app' }];
  const forward = new Forwarding(async () => client);
  await forward.sync({ serverPort: 25565, externalPort: 25565, autoForward: true }, true);
  assert.equal(forward.state.status, 'error'); assert.match(forward.state.message, /already used/);
  assert.equal(client.calls.some(call => call[0] === 'map' || call[0] === 'unmap'), false);
  await forward.close();
});
test('detects JAR plugin names and initializes bundled defaults without overwriting', async t => {
  const { root, files } = fixture(t);
  const { ZipFile } = require('yazl'); const { detectPlugins, initializePlugin } = require('./plugins.cjs');
  fs.mkdirSync(path.join(root, 'plugins'));
  const archive = new ZipFile(); archive.addBuffer(Buffer.from('name: ExamplePlugin\nversion: 1.0\nmain: example.Main\n'), 'plugin.yml'); archive.addBuffer(Buffer.from('enabled: true\n'), 'config.yml');
  const output = fs.createWriteStream(path.join(root, 'plugins', 'example.jar')); archive.outputStream.pipe(output); archive.end(); await new Promise((resolve, reject) => { output.on('close', resolve); output.on('error', reject); });
  let plugins = await detectPlugins(files); assert.equal(plugins[0].name, 'ExamplePlugin'); assert.equal(plugins[0].hasDefault, true); assert.equal(plugins[0].configs.length, 0);
  plugins = await initializePlugin(files, 'example.jar'); assert.deepEqual(plugins[0].configs, ['plugins/ExamplePlugin/config.yml']);
  assert.equal(fs.readFileSync(path.join(root, 'plugins', 'ExamplePlugin', 'config.yml'), 'utf8'), 'enabled: true\n');
  await assert.rejects(initializePlugin(files, 'example.jar'), /exist/);
});
test('theme text, muted labels, accent labels, and buttons keep contrast across every brightness', () => {
  const { palette, contrast } = require('./theme.js');
  for (const accent of ['#c5ed9b', '#91c5ff', '#c4a7ff', '#f4b3cd', '#f4c586', '#000000', '#ffffff', '#888888', '#ff0000', '#0000ff']) {
    for (let brightness = 0; brightness <= 100; brightness++) {
      const v = palette({ accent, brightness }).variables;
      for (const surface of ['--bg', '--panel', '--field', '--accent-soft']) {
        for (const label of ['--text', '--muted', '--accent-text', '--host-log', '--error-log']) assert.ok(contrast(v[label], v[surface]) >= 4.5, `${accent} ${brightness} ${label} on ${surface}`);
        assert.ok(contrast(v['--control-border'], v[surface]) >= 3, `Control outline ${brightness}`);
      }
      assert.ok(contrast(v['--accent-ink'], accent) >= 4.5, `Button text ${accent}`);
    }
  }
});
