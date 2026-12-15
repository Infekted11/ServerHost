const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ensureMinecraftTunnel } = require('./playit-tunnels.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playit-tunnels-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agentId = '12345678-1234-1234-1234-123456789abc';
  const name = 'Server Host Minecraft test-server';
  const data = { agent_id: agentId, tunnels: [], pending: [] };
  const calls = [];
  const options = { agentId, name, network: { serverPort: 25566, bindAddress: '' }, recordFile: path.join(root, 'tunnel.json'), checkActive() {},
    api: async (endpoint, body) => {
      calls.push({ endpoint, body });
      if (endpoint.endsWith('/rundata')) return data;
      if (endpoint.endsWith('/create')) { data.pending.push({ id: 'new-tunnel', name, tunnel_type: 'minecraft-java' }); return { id: 'new-tunnel' }; }
      if (endpoint.endsWith('/config')) return null;
      throw new Error('Unexpected endpoint');
    },
  };
  const existing = { id: 'existing-tunnel', name, tunnel_type: 'minecraft-java', disabled_reason: null,
    agent_config: { fields: [{ name: 'local_ip', value: '127.0.0.1' }, { name: 'local_port', value: '25566' }] } };
  return { options, data, calls, existing };
}

test('creates one free Minecraft Java tunnel to the selected local port', async t => {
  const { options, calls } = fixture(t);
  assert.equal(await ensureMinecraftTunnel(options), 'new-tunnel');
  const request = calls.find(call => call.endpoint.endsWith('/create')).body;
  assert.deepEqual(request.ports, { type: 'tunnel-type', details: 'minecraft-java' });
  assert.deepEqual(request.alloc, { type: 'region', details: { region: 'global', port: null } });
  assert.equal(request.origin.data.agent_id, options.agentId);
  assert.deepEqual(request.origin.data.config.fields, [{ name: 'local_ip', value: '127.0.0.1' }, { name: 'local_port', value: '25566' }]);
  assert.equal(JSON.parse(fs.readFileSync(options.recordFile, 'utf8')).id, 'new-tunnel');
  await ensureMinecraftTunnel(options);
  assert.equal(calls.filter(call => call.endpoint.endsWith('/create')).length, 1);
});

test('reuses an existing matching Java tunnel without a mutation', async t => {
  const { options, calls, data, existing } = fixture(t);
  data.tunnels.push({ ...existing, name: 'My manual tunnel' });
  assert.equal(await ensureMinecraftTunnel(options), existing.id);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(options.recordFile, 'utf8')).owned, false);
});

test('updates the app-created tunnel when the local port changes, preserving its address', async t => {
  const { options, calls, data, existing } = fixture(t);
  data.tunnels.push(existing); options.network.serverPort = 25570;
  assert.equal(await ensureMinecraftTunnel(options), existing.id);
  const update = calls.find(call => call.endpoint.endsWith('/config')).body;
  assert.equal(update.tunnel_id, existing.id);
  assert.equal(update.new_config.fields.find(field => field.name === 'local_port').value, '25570');
  assert.equal(calls.some(call => call.endpoint.endsWith('/create')), false);
});

test('does not modify unrelated tunnels or reuse a Bedrock tunnel', async t => {
  const { options, calls, data, existing } = fixture(t);
  data.tunnels.push({ ...existing, name: 'Other game', tunnel_type: 'minecraft-bedrock' });
  assert.equal(await ensureMinecraftTunnel(options), 'new-tunnel');
  assert.equal(calls.some(call => call.endpoint.endsWith('/config')), false);
});

test('does not bypass a disabled app-created tunnel by creating another', async t => {
  const { options, calls, data, existing } = fixture(t);
  data.tunnels.push({ ...existing, disabled_reason: 'DisabledByUser' });
  await assert.rejects(ensureMinecraftTunnel(options), /disabled/);
  assert.equal(calls.length, 1);
});

test('reconciles a late successful create after a timeout without duplicating it', async t => {
  const { options, calls } = fixture(t);
  const api = options.api;
  options.api = async (endpoint, body) => {
    const result = await api(endpoint, body);
    if (endpoint.endsWith('/create')) throw new Error('Request timed out');
    return result;
  };
  await assert.rejects(ensureMinecraftTunnel(options), /timed out/);
  assert.equal(await ensureMinecraftTunnel(options), 'new-tunnel');
  assert.equal(calls.filter(call => call.endpoint.endsWith('/create')).length, 1);
});

test('an unconfirmed create is not retried blindly', async t => {
  const { options, data } = fixture(t); let creates = 0;
  options.api = async endpoint => { if (endpoint.endsWith('/rundata')) return data; creates++; throw new Error('Network lost'); };
  await assert.rejects(ensureMinecraftTunnel(options), /Network lost/);
  await assert.rejects(ensureMinecraftTunnel(options), /not confirmed/);
  assert.equal(creates, 1);
});

test('confirmed API rejection can be retried after the account issue is resolved', async t => {
  const { options } = fixture(t); const api = options.api;
  options.api = async (endpoint, body) => {
    if (endpoint.endsWith('/create')) { const error = new Error('Account limit'); error.definitive = true; throw error; }
    return api(endpoint, body);
  };
  await assert.rejects(ensureMinecraftTunnel(options), /Account limit/);
  options.api = api;
  assert.equal(await ensureMinecraftTunnel(options), 'new-tunnel');
});

test('canceled setup makes no remote tunnel changes', async t => {
  const { options, calls } = fixture(t);
  options.checkActive = () => { throw new Error('Canceled'); };
  await assert.rejects(ensureMinecraftTunnel(options), /Canceled/);
  assert.equal(calls.length, 0);
});
