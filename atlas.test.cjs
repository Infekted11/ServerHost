const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { Atlas } = require('./atlas.cjs');
const id = '12345678-1234-1234-1234-123456789abc';
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'terrain-atlas-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'plugins/ServerHostBridge/atlas');
  await fs.mkdir(path.join(dir, id), { recursive: true });
  await fs.writeFile(path.join(dir, 'worlds.json'), JSON.stringify([{ id, name: 'world' }]));
  const controller = { config: { serverDirectory: root }, status: 'stopped' };
  const atlas = new Atlas(controller);
  return { root, dir, controller, atlas };
}
test('saved regions are available offline and beyond the player vicinity; unknown areas stay empty', async t => {
  const { atlas, dir, root } = await fixture(t);
  await fs.writeFile(path.join(dir, id, 'r.-2.3.png'), 'fixture');
  await fs.writeFile(path.join(dir, id, 'r.500.400.png'), 'distant');
  let result = await atlas.read({ world: 'world', bounds: { minX: -1024, maxX: -512, minZ: 1536, maxZ: 2048 } });
  assert.equal(result.scope, root); assert.equal(result.total, 2); assert.equal(result.tiles.length, 1);
  assert.equal(result.tiles[0].x, -1024); assert.equal(result.tiles[0].z, 1536);
  result = await atlas.read({ world: 'world', bounds: { minX: 256000, maxX: 256512, minZ: 204800, maxZ: 205312 } });
  assert.equal(result.tiles.length, 1); assert.equal(result.tiles[0].x, 256000);
  result = await atlas.read({ bounds: { minX: 0, maxX: 512, minZ: 0, maxZ: 512 } }); assert.deepEqual(result.tiles, []);
});
test('atlas paginates without a total region cap and skips unchanged images', async t => {
  const { atlas, dir } = await fixture(t);
  for (let i = 0; i < 40; i++) await fs.writeFile(path.join(dir, id, `r.${i}.0.png`), 'fixture');
  const query = { bounds: { minX: 0, maxX: 40000, minZ: 0, maxZ: 512 }, scale: .1 };
  let result = await atlas.read(query), total = result.tiles.length;
  assert.equal(result.next, 16); assert.equal(result.keys.length, 40);
  const tile = result.tiles[0];
  const unchanged = await atlas.read({ ...query, known: { [tile.key]: tile.version } });
  assert.equal(unchanged.tiles.length, 15);
  while (result.next !== null) { result = await atlas.read({ ...query, cursor: result.next }); total += result.tiles.length; }
  assert.equal(total, 40);
});
test('server switching cannot expose the previous server atlas', async t => {
  const { atlas, dir, controller, root } = await fixture(t);
  await fs.writeFile(path.join(dir, id, 'r.0.0.png'), 'fixture');
  controller.config.serverDirectory = path.join(root, 'other-server');
  const result = await atlas.read(); assert.deepEqual(result.worlds, []); assert.deepEqual(result.tiles, []);
});
