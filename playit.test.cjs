const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { Playit } = require('./playit.cjs');
const { PlayitIPC } = require('./playit-ipc.cjs');
const { verify } = require('./playit-install.cjs');
const { Preferences } = require('./preferences.cjs');
const { discoverAgents, agentDirectory } = require('./playit-agents.cjs');

function fixture(t, lifecycle) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playit-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const child = new EventEmitter(); child.exitCode = null;
  child.kill = () => { child.exitCode = 0; child.emit('close', 0); };
  const ipc = new EventEmitter(); const calls = [];
  ipc.request = async (type, data) => {
    calls.push({ type, data });
    if (type === 'stop') { child.kill(); return { accepted: true }; }
    return { snapshot: { lifecycle } };
  };
  ipc.close = () => ipc.emit('closed');
  const manager = new Playit(root, {
    install: async () => path.join(root, 'playit'),
    spawn: (file, args, options) => { fs.writeFileSync(args[args.indexOf('--secret-path') + 1], 'secret_key = "abcdef0123456789"\n'); calls.push({ file, args, options }); return child; }, connect: async () => ipc,
    fetch: async () => ({ ok: true, json: async () => ({ status: 'success', data: 'WaitingForUserVisit' }) }),
  });
  t.after(() => manager.close());
  const network = { serverDirectory: root, serverPort: 25565, bindAddress: '', playitEnabled: true };
  return { root, manager, network, child, ipc, calls };
}
function running(tunnels) { return { state: 'running', data: { agent_id: '12345678-1234-1234-1234-123456789abc', tunnels } }; }
const tunnel = { id: 'tunnel', destination: '127.0.0.1:25565', display_address: 'example.gl.joinmc.link', is_disabled: false };

test('discovery lists valid standard, service, portable, and saved credentials without secrets', async t => {
  const { root, network } = fixture(t, running([]));
  const local = path.join(root, 'local'), service = path.join(root, 'service');
  for (const directory of [path.join(local, 'playit_gg'), path.join(service, 'playit_gg'), agentDirectory(root, network)]) fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(local, 'playit_gg', 'playit.toml'), 'secret_key = "abcdef123456"');
  fs.writeFileSync(path.join(service, 'playit_gg', 'playit.toml'), '123456abcdef');
  fs.writeFileSync(path.join(root, 'playit.toml'), 'secret_key = "abcdef654321"');
  fs.writeFileSync(path.join(root, 'secret.toml'), 'invalid');
  fs.writeFileSync(path.join(agentDirectory(root, network), 'secret.toml'), 'secret_key = "abcdef987654"');
  const options = { platform: 'win32', env: { LOCALAPPDATA: local, PROGRAMDATA: service }, home: root, cwd: root, executableDirectory: root };
  const agents = await discoverAgents(root, network, options);
  assert.equal(agents.length, 4);
  assert.equal(agents[0].id, 'saved');
  assert.equal(new Set(agents.map(agent => agent.filename)).size, 4);
  assert.equal(JSON.stringify(agents).includes('abcdef123456'), false);
  fs.rmSync(path.join(service, 'playit_gg', 'playit.toml'));
  assert.equal((await discoverAgents(root, network, options)).length, 3);
});

test('new agent archives the saved credential and leaves other servers unchanged', async t => {
  const { root, manager, network } = fixture(t, running([]));
  const source = path.join(root, 'old.toml'); fs.writeFileSync(source, 'abcdef123456');
  await manager.importAgent(network, source);
  const other = { ...network, serverDirectory: path.join(root, 'other') };
  await manager.importAgent(other, source);
  await manager.newAgent(network);
  const directory = agentDirectory(root, network);
  assert.equal(fs.existsSync(path.join(directory, 'secret.toml')), false);
  assert.equal(fs.readdirSync(directory).filter(name => name.startsWith('secret.toml.backup-')).length, 1);
  assert.equal(fs.existsSync(path.join(agentDirectory(root, other), 'secret.toml')), true);
  assert.equal(fs.readFileSync(source, 'utf8'), 'abcdef123456');
});

test('imported agent reuses its identity and matching tunnel without account approval', async t => {
  const { root, manager, network } = fixture(t, running([tunnel]));
  const source = path.join(root, 'existing.toml');
  const content = '# existing agent\nsecret_key = "0123456789abcdef" # credential\n';
  fs.writeFileSync(source, content);
  await manager.importAgent(network, source);
  const launch = manager.launch;
  const credentials = [];
  manager.launch = (file, args, options) => {
    const target = args[args.indexOf('--secret-path') + 1];
    const saved = fs.readFileSync(target, 'utf8'); credentials.push(saved);
    assert.equal(args.some(arg => arg.includes('0123456789abcdef')), false);
    const child = launch(file, args, options);
    fs.writeFileSync(target, saved); return child;
  };
  await manager.sync(network, true);
  assert.equal(manager.state.status, 'active');
  assert.equal(manager.state.claimUrl, '');
  assert.equal(manager.state.address, tunnel.display_address);
  assert.equal(JSON.stringify(manager.state).includes('0123456789abcdef'), false);
  assert.equal(fs.readFileSync(source, 'utf8'), content);
  await manager.close(); await manager.sync(network, true);
  assert.deepEqual(credentials, ['secret_key = "0123456789abcdef"\n', 'secret_key = "0123456789abcdef"\n']);
});

test('invalid imports preserve the active agent and credential', async t => {
  const { root, manager, network, child } = fixture(t, running([tunnel]));
  await manager.sync(network, true);
  const before = fs.readFileSync(manager.secretFile, 'utf8');
  const source = path.join(root, 'invalid.toml');
  for (const content of ['secret_key = "invalid"', 'other = "abcdef"', 'secret_key = "abcdef"\nsecret_key = "012345"', 'x'.repeat(65537)]) {
    fs.writeFileSync(source, content);
    await assert.rejects(manager.importAgent(network, source), /Choose|valid Playit/);
    assert.equal(manager.child, child);
    assert.equal(manager.state.status, 'active');
    assert.equal(fs.readFileSync(manager.secretFile, 'utf8'), before);
  }
});

test('Playit starts with the server, uses its real address, and stops on server shutdown', async t => {
  const { manager, network, child, calls } = fixture(t, running([tunnel]));
  await manager.sync(network, true);
  assert.equal(manager.state.address, tunnel.display_address);
  assert.equal(manager.state.status, 'active');
  assert.equal(calls[0].options.windowsHide, true);
  assert.ok(calls[0].args.includes('--secret-path'));
  assert.equal(calls[0].args.includes('--secret'), false);
  await manager.sync(network, false);
  assert.equal(child.exitCode, 0);
  assert.equal(manager.state.status, 'waiting');
  assert.equal(manager.state.address, '');
});

test('Playit does not advertise disabled tunnels or tunnels for another local port', async t => {
  const { manager, network } = fixture(t, running([{ ...tunnel, destination: '127.0.0.1:25566' }, { ...tunnel, is_disabled: true }]));
  await manager.sync(network, true);
  assert.notEqual(manager.state.status, 'active');
  assert.equal(manager.state.address, '');
});

test('linked agent automatically creates its tunnel with a backend-only credential and waits for readiness', async t => {
  const { manager, network, ipc } = fixture(t, running([]));
  let creations = 0;
  manager.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Agent-Key abcdef0123456789');
    const payload = JSON.parse(options.body);
    if (url.endsWith('/rundata')) return { ok: true, json: async () => ({ status: 'success', data: { agent_id: running([]).data.agent_id, tunnels: [], pending: [] } }) };
    assert.ok(url.endsWith('/tunnels/create'));
    assert.equal(payload.ports.details, 'minecraft-java');
    assert.equal(payload.origin.data.config.fields.find(field => field.name === 'local_port').value, '25565');
    creations++;
    return { ok: true, json: async () => ({ status: 'success', data: { id: 'created-tunnel' } }) };
  };
  await manager.sync(network, true);
  const job = manager.provisioning;
  ipc.emit('update', { type: 'lifecycle', data: running([]) });
  await job.task;
  assert.equal(creations, 1);
  assert.equal(manager.state.status, 'creating-tunnel');
  assert.equal(manager.state.address, '');
  assert.equal(JSON.stringify(manager.state).includes('abcdef0123456789'), false);
  ipc.emit('update', { type: 'lifecycle', data: running([tunnel]) });
  assert.equal(manager.state.address, tunnel.display_address);
});

test('agent lifecycle updates remove an address after connection loss', async t => {
  const { manager, network, ipc } = fixture(t, running([tunnel]));
  await manager.sync(network, true);
  ipc.emit('update', { type: 'lifecycle', data: { state: 'starting' } });
  assert.equal(manager.state.address, '');
  ipc.emit('closed');
  assert.equal(manager.state.status, 'error');
  assert.equal(manager.state.address, '');
});

test('browser approval URL is exposed without exposing an agent secret', async t => {
  const { manager, network } = fixture(t, { state: 'waiting_for_secret' });
  await manager.sync(network, false, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(manager.state.claimUrl, /^https:\/\/playit\.gg\/claim\/[a-f0-9]{10}$/);
  assert.equal(manager.state.status, 'linking');
  assert.equal(JSON.stringify(manager.state).includes('secret_key'), false);
  await manager.close();
  assert.equal(manager.state.claimUrl, '');
});

test('approved account is provisioned over IPC without putting its key in app state', async t => {
  const { manager, network, calls, ipc } = fixture(t, { state: 'waiting_for_secret' });
  manager.fetch = async url => ({ ok: true, json: async () => ({ status: 'success', data: url.endsWith('/exchange') ? { secret_key: 'private-test-agent-key' } : 'UserAccepted' }) });
  await manager.sync(network, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(calls.some(call => call.type === 'set_secret' && call.data.secret === 'private-test-agent-key'));
  assert.equal(JSON.stringify(manager.state).includes('private-test-agent-key'), false);
  ipc.emit('update', { type: 'lifecycle', data: running([tunnel]) });
  assert.equal(manager.state.address, tunnel.display_address);
});

test('canceling setup during installation prevents the agent from starting', async t => {
  const { manager, network } = fixture(t, running([tunnel]));
  let installed;
  manager.install = () => new Promise(resolve => { installed = resolve; });
  const setup = manager.sync(network, true);
  await new Promise(resolve => setImmediate(resolve));
  const closing = manager.close();
  installed('playit');
  await Promise.all([setup, closing]);
  assert.equal(manager.child, null);
  assert.equal(manager.state.status, 'off');
  assert.equal(manager.state.address, '');
});

test('missing agent download produces a usable error and no public address', async t => {
  const { manager, network } = fixture(t, running([tunnel]));
  manager.install = async () => { throw new Error('Download unavailable'); };
  await manager.sync(network, true);
  assert.equal(manager.state.status, 'error');
  assert.equal(manager.state.message, 'Download unavailable');
  assert.equal(manager.child, null);
});

test('enabling Playit persists per server and disables automatic router forwarding', t => {
  const { root } = fixture(t, running([]));
  const controller = { config: { serverDirectory: root } };
  const preferences = new Preferences(path.join(root, 'preferences.json'), controller);
  preferences.saveNetwork({ serverPort: 25565, externalPort: 25565, bindAddress: '', autoForward: true });
  preferences.setPlayit(true);
  assert.equal(preferences.network().autoForward, false);
  preferences.saveNetwork({ serverPort: 25565, externalPort: 25565, bindAddress: '', autoForward: false });
  assert.equal(preferences.network().playitEnabled, true);
  controller.config.serverDirectory = path.join(root, 'other');
  assert.equal(preferences.network().playitEnabled, false);
});

test('agent download integrity check rejects modified executables', () => {
  assert.throws(() => verify(Buffer.from('modified'), '0'.repeat(64)), /verification failed/);
});

test('IPC handles fragmented frames, correlates replies, and receives lifecycle updates', async t => {
  const endpoint = process.platform === 'win32' ? `\\\\.\\pipe\\playit-ipc-test-${process.pid}` : path.join(os.tmpdir(), `playit-ipc-test-${process.pid}.sock`);
  let connection;
  const server = net.createServer(socket => {
    connection = socket;
    const hello = JSON.stringify({ message_kind: 'hello', data: { protocol: { ipc_version: 3 } } }) + '\n';
    socket.write(hello.slice(0, 12)); socket.write(hello.slice(12));
    let buffer = '';
    socket.on('data', data => {
      buffer += data;
      if (!buffer.includes('\n')) return;
      const request = JSON.parse(buffer.trim()); buffer = '';
      socket.write(JSON.stringify({ message_kind: 'response', data: { request_id: request.request_id, response: { type: 'status', data: { phase: 'running' } } } }) + '\n');
    });
  });
  server.listen(endpoint); await once(server, 'listening');
  t.after(() => { connection?.destroy(); server.close(); });
  const ipc = await PlayitIPC.connect(endpoint); t.after(() => ipc.close());
  assert.equal((await ipc.request('get_status')).phase, 'running');
  const update = once(ipc, 'update');
  connection.write(JSON.stringify({ message_kind: 'event', data: { event: { type: 'lifecycle', data: running([tunnel]) } } }) + '\n');
  assert.deepEqual((await update)[0].data, running([tunnel]));
});
