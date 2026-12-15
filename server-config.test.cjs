const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveLaunch, findJava } = require('./server-config.cjs');
const { ServerController } = require('./controller.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-discovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'paper.jar'), 'fixture');
  const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  const java = path.join(bin, process.platform === 'win32' ? 'java.exe' : 'java');
  fs.writeFileSync(java, 'fixture'); fs.chmodSync(java, 0o755);
  return { dir, java, env: { JAVA_HOME: dir } };
}

test('directory-only settings persist and discover Java, JAR and logs', t => {
  const { dir, java, env } = fixture(t);
  const controller = new ServerController(path.join(dir, 'settings.json'), { memory: 4 });
  controller.save({ serverDirectory: dir });
  const result = resolveLaunch(controller.config, env);
  assert.equal(result.jarPath, path.join(dir, 'paper.jar'));
  assert.equal(result.javaPath, java);
  assert.equal(result.logDirectory, path.join(dir, '.server-host', 'logs'));
  assert.equal(result.memory, 4);
  assert.equal(controller.config.jarPath, '');
});

test('discovers Java on PATH and rediscovers JAR after replacement', t => {
  const { dir, java } = fixture(t);
  fs.renameSync(path.join(dir, 'paper.jar'), path.join(dir, 'paper-2.jar'));
  const result = resolveLaunch({ serverDirectory: dir }, { PATH: path.dirname(java) });
  assert.equal(result.javaPath, java);
  assert.equal(result.jarPath, path.join(dir, 'paper-2.jar'));
});

test('reports missing or ambiguous server JARs and missing Java', t => {
  const { dir, env } = fixture(t);
  fs.writeFileSync(path.join(dir, 'paper-2.jar'), 'fixture');
  assert.throws(() => resolveLaunch({ serverDirectory: dir }, env), /Multiple server JARs/);
  fs.unlinkSync(path.join(dir, 'paper-2.jar'));
  assert.throws(() => resolveLaunch({ serverDirectory: dir }, {}, { platform: 'win32', roots: [] }), /Java was not found/);
  fs.unlinkSync(path.join(dir, 'paper.jar'));
  assert.throws(() => resolveLaunch({ serverDirectory: dir }, env), /No server JAR/);
});

test('finds installed Windows JDK without PATH or JAVA_HOME and prefers newer versions', t => {
  const { dir } = fixture(t);
  fs.unlinkSync(path.join(dir, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'));
  for (const version of ['jdk-21.0.1', 'jdk-25.0.5']) {
    const bin = path.join(dir, version, 'bin'); fs.mkdirSync(bin, { recursive: true });
    const file = path.join(bin, 'java.exe'); fs.writeFileSync(file, 'fixture'); fs.chmodSync(file, 0o755);
  }
  assert.equal(findJava({}, { platform: 'win32', roots: [dir] }), path.join(dir, 'jdk-25.0.5', 'bin', 'java.exe'));
});

test('finds macOS JDK bundles without relying on the system Java stub', t => {
  const { dir } = fixture(t);
  fs.unlinkSync(path.join(dir, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'));
  const bin = path.join(dir, 'temurin-25.jdk', 'Contents', 'Home', 'bin'); fs.mkdirSync(bin, { recursive: true });
  const java = path.join(bin, 'java'); fs.writeFileSync(java, 'fixture'); fs.chmodSync(java, 0o755);
  assert.equal(findJava({}, { platform: 'darwin', roots: [dir] }), java);
});

test('switching directories does not reuse discovered launch paths', t => {
  const { dir, env } = fixture(t);
  const second = path.join(dir, 'second'); fs.mkdirSync(second);
  fs.writeFileSync(path.join(second, 'server.jar'), 'fixture');
  const controller = new ServerController(path.join(dir, 'settings.json'), { memory: 4 });
  controller.save({ serverDirectory: dir });
  resolveLaunch(controller.config, env);
  controller.save({ serverDirectory: second });
  assert.equal(resolveLaunch(controller.config, env).jarPath, path.join(second, 'server.jar'));
});

test('directory-only Start launches discovered JAR in selected folder and stops cleanly', async t => {
  const { dir } = fixture(t);
  const script = path.join(dir, 'fake-server.cjs');
  fs.writeFileSync(script, `console.log('Done (0.1s)!'); process.stdin.on('data', data => { if (data.toString().trim() === 'stop') process.exit(0); });`);
  const controller = new ServerController(path.join(dir, 'settings.json'), { memory: 4 }, (java, args, options) => {
    assert.equal(java, process.execPath);
    assert.deepEqual(args, ['-Xms512M', '-Xmx4G', '-jar', path.join(dir, 'paper.jar'), '--nogui']);
    assert.equal(options.cwd, dir);
    return require('node:child_process').spawn(process.execPath, [script], options);
  });
  t.after(() => controller.child?.kill());
  controller.save({ serverDirectory: dir });
  // Use the current runtime as discovered Java without changing the user's environment.
  controller.config.javaPath = process.execPath;
  const stopped = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server lifecycle timed out')), 5000);
    controller.on('state', state => {
      if (state.status === 'running') controller.stop();
      if (state.status === 'stopped') { clearTimeout(timeout); resolve(); }
    });
  });
  controller.start();
  await stopped;
  assert.equal(controller.child, null);
  assert.equal(fs.readdirSync(path.join(dir, '.server-host', 'logs')).length, 1);
});
