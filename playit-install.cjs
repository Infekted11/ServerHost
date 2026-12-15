const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const VERSION = '2.1.0';
const assets = {
  'win32-x64': ['playitd-windows-x86_64-signed.exe', '0d41b44091894fa9f4648264bf6a5dd3e11d17ba2ebcb9ebf7f5f5e0d7613fd6'],
  'win32-ia32': ['playitd-windows-x86-signed.exe', 'bd4fbe12b3fb47e404b5947732c0c15736613ba17dc5191d3aab283a075a3a39'],
  'linux-x64': ['playit-linux-amd64', '86f36c295f281b575269c216d58268c4ebdb7efa7fe9d012542295cc7d043e24'],
  'linux-arm64': ['playit-linux-aarch64', 'b72725a627685e0064ba3c5ccf3ac5ba45278620e3fc1bba1bb5d9f8ec40a538'],
  'darwin-x64': ['playit-macos-universal.tar.gz', 'f330bdb615b19b247f6149187eb03b2d4622ce60e6c1b0af6e87feb84366dc56'],
  'darwin-arm64': ['playit-macos-universal.tar.gz', 'f330bdb615b19b247f6149187eb03b2d4622ce60e6c1b0af6e87feb84366dc56'],
};
function verify(data, hash) {
  if (createHash('sha256').update(data).digest('hex') !== hash) throw new Error('Playit download verification failed. Try connecting again.');
}
async function installPlayit(root, request = fetch) {
  const asset = assets[`${process.platform}-${process.arch}`];
  if (!asset) throw new Error('Playit is not supported on this computer architecture.');
  const directory = path.join(root, 'bin', VERSION);
  const executable = path.join(directory, process.platform === 'win32' ? 'playitd.exe' : 'playitd');
  const archive = path.join(directory, 'playit.tar.gz');
  if (fs.existsSync(executable)) {
    if (process.platform !== 'darwin') verify(await fs.promises.readFile(executable), asset[1]);
    return executable;
  }
  fs.mkdirSync(directory, { recursive: true });
  const response = await request(`https://github.com/playit-cloud/playit-agent/releases/download/v${VERSION}/${asset[0]}`, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Playit download failed (HTTP ${response.status}). Try again.`);
  const data = Buffer.from(await response.arrayBuffer()); verify(data, asset[1]);
  if (process.platform === 'darwin') {
    fs.writeFileSync(archive, data);
    const { stdout } = await exec('/usr/bin/tar', ['-tzf', archive]);
    const entry = stdout.split(/\r?\n/).find(name => /^(?:\.\/)?(?:[^./][^/]*\/)*playitd$/.test(name) && !name.split('/').includes('..'));
    if (!entry) throw new Error('Official Playit archive has no daemon executable.');
    await exec('/usr/bin/tar', ['-xzf', archive, '-C', directory, entry]);
    if (path.join(directory, entry) !== executable) fs.renameSync(path.join(directory, entry), executable);
    fs.unlinkSync(archive);
  } else {
    fs.writeFileSync(executable + '.tmp', data, { mode: 0o700 });
    fs.renameSync(executable + '.tmp', executable);
  }
  fs.chmodSync(executable, 0o700);
  return executable;
}
module.exports = { installPlayit, verify };
