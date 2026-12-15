const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { select, download } = require('./updates.cjs');
const digest = 'sha256:' + createHash('sha256').update('fixture').digest('hex');
const release = { tag_name: 'v1.10.0', assets: ['win-x64.exe','mac-x64.dmg','mac-arm64.dmg'].map(s => ({ name: 'ServerHost-1.10.0-' + s, digest })) };
test('stable updates match the current platform and compare numeric versions', () => {
  for (const [platform, arch, index] of [['win32','x64',0],['darwin','x64',1],['darwin','arm64',2]]) {
    assert.equal(select(release,'1.9.9',platform,arch).name, release.assets[index].name);
  }
  assert.equal(select(release,'1.10.0'),null);
  assert.equal(select(release,'2.0.0'),null);
  assert.equal(select({...release, prerelease:true},'1.0.0'),null);
  assert.throws(() => select(release,'1.0.0','win32','arm64'),/verified/);
});
test('only a matching download is returned to the installer', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'update-test-'));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  const asset = { url:'data:text/plain,fixture', name:'fixture', digest };
  await assert.rejects(download({...asset,digest:'wrong'},dir),/checksum/);
  assert.deepEqual(await fs.readdir(dir),[]);
  assert.equal(await fs.readFile(await download(asset,dir),'utf8'),'fixture');
});
