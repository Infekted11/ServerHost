const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Players, skinURL, installBridge } = require('./players.cjs');
const uuid = '12345678-1234-1234-1234-123456789abc';
const texture = 'http://textures.minecraft.net/texture/' + 'a'.repeat(64);
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'server-host-players-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'server.properties'), 'max-players=37\n');
  const dir = path.join(root, 'plugins', 'ServerHostBridge'); fs.mkdirSync(dir, { recursive: true });
  const controller = { config: { serverDirectory: root }, status: 'running' };
  const write = data => fs.writeFileSync(path.join(dir, 'players.json'), JSON.stringify({ schema: 1, updatedAt: Date.now(), online: true, max: 37, players: [{ name: 'ExamplePlayer', uuid, ping: 42, skinUrl: texture, slim: true }], ...data }));
  return { root, controller, write };
}
test('reads online player counts, real pings, UUIDs, and skin metadata', t => {
  const { controller, write } = fixture(t); write({});
  const result = new Players(controller).snapshot();
  assert.equal(result.available, true); assert.equal(result.online, 1); assert.equal(result.max, 37);
  assert.equal(result.players[0].ping, 42); assert.equal(result.players[0].slim, true); assert.match(result.players[0].skinUrl, /^https:/);
});
test('stale or missing snapshots cannot display phantom online players', t => {
  const { controller, write } = fixture(t); const players = new Players(controller);
  assert.equal(players.snapshot().online, null);
  write({ updatedAt: Date.now() - 20000 }); assert.equal(players.snapshot().available, false);
  write({}); controller.status = 'stopped'; assert.equal(players.snapshot().online, 0); assert.equal(players.snapshot().players.length, 0); assert.equal(players.snapshot().max, 37);
});

test('positions preserve dimensions and coordinates while rejecting malformed telemetry', t => {
  const { controller, write } = fixture(t), players = new Players(controller);
  const position = { world: 'world_nether', x: -123.5, y: 64, z: 999.25, yaw: 180 };
  const player = { uuid, name: 'Traveler', position };
  write({ players: [player] }); assert.deepEqual(players.snapshot().players[0].position, position);
  for (const invalid of [null, { ...position, x: '123' }, { ...position, z: 30000001 }, { ...position, world: '' }, { ...position, yaw: null }]) {
    write({ players: [{ ...player, position: invalid }] });
    assert.equal(players.snapshot().players[0].position, null);
  }
  write({ updatedAt: Date.now() - 20000, players: [player] }); assert.deepEqual(players.snapshot().players, []);
});

test('terrain accepts bounded chunk pixels and rejects malformed tiles without losing players', t => {
  const { controller, write } = fixture(t), players = new Players(controller);
  const tile = { world: 'world', x: -16, z: 0, pixels: '3478ab'.repeat(256) };
  write({ terrain: [tile, { ...tile, x: 1 }, { ...tile, pixels: '#bad' }, null, { ...tile, z: 30000016 }] });
  assert.deepEqual(players.snapshot().terrain, [tile]); assert.equal(players.snapshot().online, 1);
  write({ terrain: Array(300).fill(tile) }); assert.equal(players.snapshot().terrain.length, 256);
  write({}); assert.deepEqual(players.snapshot().terrain, []);
  write({ updatedAt: Date.now() - 20000, terrain: [tile] }); assert.equal(players.snapshot().available, false);
});
test('only official skin textures are fetched and repeated reads share a cache', async t => {
  const { controller, write } = fixture(t); write({}); let requests = 0;
  const players = new Players(controller, async url => { requests++; assert.match(url, /^https:\/\/textures\.minecraft\.net\/texture\//); return new Response(Buffer.from('89504e470d0a1a0a00000000', 'hex'), { headers: { 'Content-Type': 'image/png' } }); });
  const first = await players.skin(uuid), second = await players.skin(uuid);
  assert.match(first, /^data:image\/png;base64,/); assert.equal(second, first); assert.equal(requests, 1);
  assert.equal(skinURL('https://example.org/skin.png'), null); assert.equal(skinURL('http://127.0.0.1/texture/' + 'a'.repeat(64)), null);
});
test('skin fetch failures preserve player statistics and use the unavailable state', async t => {
  const { controller, write } = fixture(t); write({});
  const players = new Players(controller, async () => { throw new Error('Offline'); });
  assert.equal(await players.skin(uuid), null); assert.equal(players.snapshot().players[0].name, 'ExamplePlayer');
});
test('bridge installation is repeatable and refuses nonexistent server folders', t => {
  const { root } = fixture(t); installBridge(root); installBridge(root);
  assert.ok(fs.statSync(path.join(root, 'plugins/server-host-bridge.jar')).size > 1000);
  const target = path.join(root, 'plugins/server-host-bridge.jar');
  const bundled = fs.readFileSync(path.join(__dirname, 'bridge/server-host-bridge.jar'));
  fs.unlinkSync(target); installBridge(root);
  assert.deepEqual(fs.readFileSync(target), bundled);
  fs.writeFileSync(target, 'outdated'); installBridge(root);
  assert.deepEqual(fs.readFileSync(target), bundled);
  assert.throws(() => installBridge(path.join(root, 'missing')), /ENOENT/);
});
