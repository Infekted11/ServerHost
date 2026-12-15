const fs = require('node:fs');
const path = require('node:path');
function installBridge(serverDirectory) {
  if (!fs.statSync(serverDirectory).isDirectory()) throw new Error('Choose an existing server directory.');
  const directory = path.join(serverDirectory, 'plugins'); fs.mkdirSync(directory, { recursive: true });
  const target = path.join(directory, 'server-host-bridge.jar'), source = path.join(__dirname, 'bridge', 'server-host-bridge.jar');
  const data = fs.readFileSync(source);
  if (!fs.existsSync(target) || !fs.readFileSync(target).equals(data)) { fs.writeFileSync(target + '.tmp', data); fs.renameSync(target + '.tmp', target); }
}
function skinURL(value) {
  try { const url = new URL(value); return url.hostname === 'textures.minecraft.net' && ['http:', 'https:'].includes(url.protocol) && /^\/texture\/[a-f0-9]{32,128}$/i.test(url.pathname) && !url.username && !url.password && !url.port && !url.search ? 'https://textures.minecraft.net' + url.pathname : null; } catch { return null; }
}
function position(value) {
  if (!value || typeof value.world !== 'string' || !value.world.length || value.world.length > 128 || !['x', 'y', 'z', 'yaw'].every(key => Number.isFinite(value[key])) || Math.abs(value.x) > 30000000 || Math.abs(value.z) > 30000000) return null;
  return { world: value.world, x: value.x, y: value.y, z: value.z, yaw: value.yaw };
}
function terrainTiles(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 256).filter(tile => tile && typeof tile.world === 'string' && tile.world.length > 0 && tile.world.length <= 128 && ['x', 'z'].every(key => Number.isInteger(tile[key]) && Math.abs(tile[key]) <= 30000000 && tile[key] % 16 === 0) && typeof tile.pixels === 'string' && /^[a-f0-9]{1536}$/i.test(tile.pixels)).map(({ world, x, z, pixels }) => ({ world, x, z, pixels }));
}
class Players {
  constructor(controller, fetcher = fetch) { this.controller = controller; this.fetcher = fetcher; this.cache = new Map(); }
  snapshot() {
    let max = 20;
    try { const source = fs.readFileSync(path.join(this.controller.config.serverDirectory, 'server.properties'), 'utf8'); const values = [...source.matchAll(/^max-players[ \t]*=[ \t]*(\d+)/gm)]; if (values.length) max = Number(values.at(-1)[1]); } catch {}
    const base = { mapScope: this.controller.config.serverDirectory, available: false, online: 0, max, players: [], reason: 'The server is offline.' };
    if (this.controller.status !== 'running') return base;
    try {
      const file = path.join(this.controller.config.serverDirectory, 'plugins', 'ServerHostBridge', 'players.json');
      if (fs.statSync(file).size > 2 * 1024 * 1024) throw new Error('Player snapshot is too large.');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data.schema !== 1 || !data.online || !Number.isFinite(data.updatedAt) || Date.now() - data.updatedAt > 15000 || data.updatedAt > Date.now() + 5000) throw new Error('Player statistics are waiting for a fresh update.');
      if (!Array.isArray(data.players) || !Number.isInteger(data.max) || data.max < 0) throw new Error('Invalid player statistics.');
      const seen = new Set();
      const players = data.players.filter(player => typeof player.uuid === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(player.uuid) && typeof player.name === 'string' && player.name.length > 0 && player.name.length <= 64 && !seen.has(player.uuid) && seen.add(player.uuid)).map(player => ({ uuid: player.uuid, name: player.name, ping: Number.isInteger(player.ping) && player.ping >= 0 ? player.ping : null, skinUrl: skinURL(player.skinUrl), slim: player.slim === true, position: position(player.position) })).sort((a, b) => a.name.localeCompare(b.name));
      return { ...base, available: true, online: players.length, max: data.max, players, terrain: terrainTiles(data.terrain), updatedAt: data.updatedAt, reason: '' };
    } catch (error) { return { ...base, online: null, reason: error.code === 'ENOENT' ? 'Player statistics will be available after the server starts with ServerHostBridge.' : error.message }; }
  }
  async skin(uuid) {
    const player = this.snapshot().players.find(player => player.uuid === uuid);
    if (!player?.skinUrl) return null;
    const cached = this.cache.get(player.skinUrl); if (cached && cached.expires > Date.now()) return cached.promise;
    const promise = (async () => {
      try {
        const response = await this.fetcher(player.skinUrl, { signal: AbortSignal.timeout(5000), redirect: 'error' });
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png') || Number(response.headers.get('content-length') || 0) > 512 * 1024) return null;
        const chunks = []; let size = 0;
        for await (const chunk of response.body) { size += chunk.length; if (size > 512 * 1024) { await response.body.cancel().catch(() => {}); return null; } chunks.push(chunk); }
        const buffer = Buffer.concat(chunks); if (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
        return 'data:image/png;base64,' + buffer.toString('base64');
      } catch { return null; }
    })();
    if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value);
    const entry = { promise, expires: Date.now() + 3600000 }; this.cache.set(player.skinUrl, entry);
    promise.then(value => { if (!value) entry.expires = Date.now() + 60000; }); return promise;
  }
}
module.exports = { Players, installBridge, skinURL };

