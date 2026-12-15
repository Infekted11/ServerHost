const fs = require('node:fs');
const path = require('node:path');

async function ensureMinecraftTunnel({ api, network, agentId, recordFile, name, checkActive }) {
  const host = network.bindAddress || '127.0.0.1';
  const port = String(network.serverPort);
  const config = { fields: [{ name: 'local_ip', value: host }, { name: 'local_port', value: port }] };
  let record;
  try { record = JSON.parse(await fs.promises.readFile(recordFile, 'utf8')); } catch {}
  if (record?.agentId !== agentId) record = null;
  const save = async value => {
    await fs.promises.mkdir(path.dirname(recordFile), { recursive: true });
    await fs.promises.writeFile(recordFile + '.tmp', JSON.stringify({ agentId, name, ...value }, null, 2));
    await fs.promises.rename(recordFile + '.tmp', recordFile);
  };
  checkActive();
  const data = await api('/v1/agents/rundata', {});
  if (data.agent_id !== agentId || !Array.isArray(data.tunnels) || !Array.isArray(data.pending)) throw new Error('Playit returned an unexpected agent. Reconnect Playit to retry.');
  const minecraft = data.tunnels.filter(tunnel => tunnel.tunnel_type === 'minecraft-java');
  if (minecraft.some(tunnel => tunnel.disabled_reason && (tunnel.name === name || (record?.owned && tunnel.id === record.id)))) throw new Error('Your existing Minecraft tunnel is disabled in Playit. Enable it there, then reconnect.');
  const matching = minecraft.find(tunnel => {
    const fields = Object.fromEntries((tunnel.agent_config?.fields || []).map(field => [field.name, field.value]));
    return !tunnel.disabled_reason && (fields.local_ip || '127.0.0.1') === host && fields.local_port === port;
  });
  if (matching) {
    await save({ id: matching.id, owned: matching.name === name, status: 'ready' });
    return matching.id;
  }
  const pending = data.pending.find(tunnel => tunnel.id === record?.id || (tunnel.tunnel_type === 'minecraft-java' && tunnel.name === name));
  if (pending) { await save({ id: pending.id, owned: true, status: 'pending' }); return pending.id; }
  // Only adjust a tunnel created by this app for this server; leave other tunnels alone.
  const owned = minecraft.find(tunnel => !tunnel.disabled_reason && (tunnel.name === name || (record?.owned && tunnel.id === record.id)));
  if (owned) {
    checkActive();
    await api('/v1/tunnels/config', { tunnel_id: owned.id, new_agent_id: null, new_config: config });
    await save({ id: owned.id, owned: true, status: 'ready' });
    return owned.id;
  }
  // A timed-out create may still succeed remotely. Reconcile it instead of spending another free port.
  if (record?.status === 'creating') throw new Error('Playit has not confirmed the previous tunnel request. Reconnect to check again, or review the tunnel in Playit.');
  checkActive();
  await save({ status: 'creating' });
  checkActive();
  let result;
  try {
    result = await api('/v1/tunnels/create', {
      ports: { type: 'tunnel-type', details: 'minecraft-java' },
      origin: { type: 'agent', data: { agent_id: agentId, config } },
      enabled: true, name, firewall_id: null,
      alloc: { type: 'region', details: { region: 'global', port: null } },
    });
  } catch (error) {
    if (error.definitive) await save({ status: 'rejected' });
    throw error;
  }
  if (typeof result?.id !== 'string' || !result.id) throw new Error('Playit did not confirm the new tunnel. Reconnect to check its status.');
  await save({ id: result.id, owned: true, status: 'pending' });
  return result.id;
}

module.exports = { ensureMinecraftTunnel };
