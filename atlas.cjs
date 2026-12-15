const fs = require('node:fs/promises');
const path = require('node:path');
class Atlas {
  constructor(controller, resize = buffer => buffer) { this.controller = controller; this.resize = resize; }
  async read(query = {}) {
    const scope = this.controller.config.serverDirectory;
    const root = path.join(scope, 'plugins', 'ServerHostBridge', 'atlas');
    let worlds;
    try { worlds = JSON.parse(await fs.readFile(path.join(root, 'worlds.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return { scope, worlds: [], tiles: [], keys: [], next: null }; throw error; }
    if (!Array.isArray(worlds)) throw Error('Invalid terrain world index.');
    worlds = worlds.filter(w => /^[a-f\d-]{36}$/i.test(w.id) && typeof w.name === 'string');
    const world = worlds.find(w => w.name === query.world) || worlds[0];
    if (!world) return { scope, worlds: [], tiles: [], keys: [], next: null };
    let entries;
    try { entries = await fs.readdir(path.join(root, world.id)); } catch (error) { if (error.code !== 'ENOENT') throw error; entries = []; }
    const regions = entries.map(name => { const match = /^r\.(-?\d+)\.(-?\d+)\.png$/.exec(name); return match ? { name, x: Number(match[1]) * 512, z: Number(match[2]) * 512 } : null; }).filter(Boolean).sort((a, b) => a.x - b.x || a.z - b.z);
    const bounds = regions.reduce((box, r) => ({ minX: Math.min(box?.minX ?? r.x, r.x), maxX: Math.max(box?.maxX ?? r.x + 512, r.x + 512), minZ: Math.min(box?.minZ ?? r.z, r.z), maxZ: Math.max(box?.maxZ ?? r.z + 512, r.z + 512) }), null);
    const box = query.bounds;
    if (box && !['minX', 'maxX', 'minZ', 'maxZ'].every(k => Number.isFinite(box[k]))) throw Error('Invalid terrain viewport.');
    const selected = box ? regions.filter(r => r.x < box.maxX && r.x + 512 > box.minX && r.z < box.maxZ && r.z + 512 > box.minZ) : [];
    const cursor = Number.isSafeInteger(query.cursor) && query.cursor >= 0 ? query.cursor : 0;
    const size = Math.max(16, Math.min(512, Math.ceil(512 * (Number.isFinite(query.scale) ? query.scale : 1))));
    const tiles = await Promise.all(selected.slice(cursor, cursor + 16).map(async r => {
      const filename = path.join(root, world.id, r.name), stat = await fs.stat(filename), key = `${world.id}:${r.x}:${r.z}`;
      const version = `${stat.mtimeMs}:${stat.size}:${size}`;
      if (query.known?.[key] === version) return null;
      const buffer = await fs.readFile(filename);
      return { key, version, world: world.name, x: r.x, z: r.z, image: 'data:image/png;base64,' + this.resize(buffer, size).toString('base64') };
    }));
    return { scope, worlds, world: world.name, bounds, total: regions.length, tiles: tiles.filter(Boolean), keys: selected.map(r => `${world.id}:${r.x}:${r.z}`), next: cursor + 16 < selected.length ? cursor + 16 : null };
  }
}
module.exports = { Atlas };
