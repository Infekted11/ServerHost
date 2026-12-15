const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ServerController } = require('./controller.cjs');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-host-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const java = path.join(dir, 'fake-java');
  fs.writeFileSync(java, `#!${process.execPath}\nconsole.log('Done (0.1s)! For help, type "help"');\nprocess.stdin.setEncoding('utf8');\nrequire('node:readline').createInterface({input: process.stdin}).on('line', command => { if (command.trim() === 'stop') { console.log('Saving world'); process.exit(0); } else console.log('received: ' + command.trim()); });\n`);
  fs.chmodSync(java, 0o755);
  const jar = path.join(dir, 'paper.jar'); fs.writeFileSync(jar, 'fixture');
  const defaults = { serverDirectory: dir, javaPath: java, jarPath: jar, logDirectory: path.join(dir, 'logs'), memory: 2 };
  const controller = new ServerController(path.join(dir, 'settings.json'), defaults,
    (_java, _args, options) => require('node:child_process').spawn(process.execPath, [java], options));
  return { dir, defaults, controller };
}
function waitFor(controller, predicate) {
  if (predicate(controller.snapshot())) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { controller.off('state', listener); reject(new Error('State timeout')); }, 5000);
    const listener = state => { if (predicate(state)) { clearTimeout(timer); controller.off('state', listener); resolve(); } };
    controller.on('state', listener);
  });
}
test('persists editable paths and rejects invalid memory', t => {
  const { controller, defaults } = fixture(t);
  controller.save({ ...defaults, memory: 6 });
  assert.equal(new ServerController(controller.configFile, defaults).config.memory, 6);
  assert.throws(() => controller.save({ ...defaults, memory: 0 }), /Memory/);
  assert.throws(() => controller.save({ ...defaults, jarPath: 'relative.jar' }), /absolute/);
});
test('launches, streams commands, saves logs, gracefully stops and restarts', async t => {
  const { controller, defaults } = fixture(t);
  t.after(() => controller.child?.kill());
  controller.start();
  assert.throws(() => controller.start(), /already active/);
  assert.throws(() => controller.save(defaults), /Stop the server/);
  await waitFor(controller, state => state.status === 'running');
  const received = new Promise(resolve => controller.on('log', line => { if (line.text.includes('received: list')) resolve(); })); controller.command('list'); await received;
  assert.throws(() => controller.command('list\nstop'), /one console/);
  controller.stop(); assert.equal(controller.status, 'stopping');
  await waitFor(controller, state => state.status === 'stopped');
  assert.ok(controller.lines.some(line => /Saving world/.test(line.text)));
  const logs = fs.readdirSync(defaults.logDirectory);
  assert.match(fs.readFileSync(path.join(defaults.logDirectory, logs[0]), 'utf8'), /received: list/);
  controller.start(); await waitFor(controller, state => state.status === 'running');
  controller.stop(); await waitFor(controller, state => state.status === 'stopped');
  assert.equal(controller.child, null);
});
test('missing JAR leaves controller stopped', t => {
  const { controller } = fixture(t); controller.config.jarPath += '-missing';
  assert.throws(() => controller.start(), /ENOENT/); assert.equal(controller.status, 'stopped');
});
