const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { createWriteStream } = require('node:fs');
const repo = 'Infekted11/ServerHost';

function select(release, current, platform, arch) {
  const match = /^v(\d+\.\d+\.\d+)$/.exec(release.tag_name);
  if (!match || release.draft || release.prerelease) return null;
  const version = match[1];
  const installed = current.split('.');
  const delta = version.split('.').map((n,i) => Number(n) - Number(installed[i])).find(Boolean);
  if (!(delta > 0)) return null;
  const suffix = platform === 'darwin' ? 'mac-' + arch + '.dmg' : 'win-' + arch + '.exe';
  const name = 'ServerHost-' + version + '-' + suffix;
  const asset = release.assets.find(item => item.name === name);
  if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw Error('No verified installer for this computer yet.');
  return { version, name, digest: asset.digest, url: 'https://github.com/' + repo + '/releases/download/v' + version + '/' + name };
}

async function download(asset, temp) {
  const response = await fetch(asset.url, { signal: AbortSignal.timeout(300000) });
  if (!response.ok) throw Error('Download failed. Try again.');
  const directory = await fs.mkdtemp(path.join(temp, 'ServerHost-'));
  const file = path.join(directory, asset.name);
  try {
    const hash = createHash('sha256');
    await pipeline(response.body, async function* (chunks) {
      for await (const chunk of chunks) { hash.update(chunk); yield chunk; }
    }, createWriteStream(file, { flags: 'wx' }));
    if ('sha256:' + hash.digest('hex') !== asset.digest) throw Error('Installer checksum mismatch.');
    return file;
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  }
}

function register(handle, app, shell, controller) {
  let pending, busy = false;
  handle('update:check', async () => {
    pending = null;
    const current = app.getVersion();
    const res = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw Error(res.status === 404 ? 'No published release found.' : 'GitHub unavailable. Try again later.');
    pending = select(await res.json(), current, process.platform, process.arch);
    return { current, latest: pending?.version };
  });
  handle('update:install', async () => {
    if (!pending || busy) throw Error('Check for updates again.');
    if (controller.child) throw Error('Stop the server before updating.');
    busy = true;
    try {
      const file = await download(pending, app.getPath('temp'));
      if (controller.child) throw Error('Stop the server before updating.');
      const error = await shell.openPath(file);
      if (error) throw Error(error);
      app.quit();
    } finally { busy = false; }
  });
}
module.exports = { register, select, download };
