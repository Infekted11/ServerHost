const fs = require('node:fs');
const path = require('node:path');
const yauzl = require('yauzl');
const YAML = require('yaml');
function resource(file, names) {
  return new Promise(resolve => {
    yauzl.open(file, { lazyEntries: true }, (error, zip) => {
      if (error) return resolve(null);
      let finished = false;
      const finish = value => { if (!finished) { finished = true; zip.close(); resolve(value); } };
      zip.on('error', () => finish(null)); zip.on('end', () => finish(null));
      zip.on('entry', entry => {
        if (!names.includes(entry.fileName) || entry.uncompressedSize > 65536) return zip.readEntry();
        zip.openReadStream(entry, (error, stream) => {
          if (error) return finish(null);
          const chunks = []; let size = 0;
          stream.on('error', () => finish(null));
          stream.on('data', chunk => { size += chunk.length; if (size > 65536) { stream.destroy(); finish(null); } else chunks.push(chunk); });
          stream.on('end', () => { finish(Buffer.concat(chunks).toString('utf8')); });
        });
      }); zip.readEntry();
    });
  });
}
async function detectPlugins(files) {
  let root; try { root = files.resolve('plugins'); } catch { return []; }
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const folders = entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => entry.name);
  const jars = await Promise.all(entries.filter(entry => entry.isFile() && entry.name.endsWith('.jar')).map(async entry => {
    let data = null; try { data = YAML.parse(await resource(path.join(root, entry.name), ['plugin.yml', 'paper-plugin.yml']) || '', { maxAliasCount: 20 }); } catch {}
    if (typeof data?.name !== 'string') data = null;
    const bundledConfig = await resource(path.join(root, entry.name), ['config.yml']);
    return { name: data?.name || entry.name.replace(/\.jar$/, ''), version: String(data?.version || ''), jar: entry.name, hasDefault: bundledConfig !== null };
  }));
  const plugins = [];
  function configs(relative, depth = 0, result = []) {
    if (depth > 4 || result.length >= 200) return result;
    for (const entry of files.list(relative).entries) {
      if (entry.link || entry.name.startsWith('.') || /\.server-host\.(bak|tmp)$/.test(entry.name)) continue;
      if (entry.directory && !['logs', 'cache', 'libraries'].includes(entry.name)) configs(entry.path, depth + 1, result);
      else if (!entry.directory && /\.(ya?ml|json|properties|toml|conf|cfg|txt)$/i.test(entry.name)) result.push(entry.path);
      if (result.length >= 200) break;
    }
    return result;
  }
  for (const plugin of jars) {
    const folder = folders.find(name => name.toLowerCase() === plugin.name.toLowerCase());
    plugins.push({ ...plugin, folder: folder ? path.posix.join('plugins', folder) : null, configs: folder ? configs(path.posix.join('plugins', folder)) : [] });
  }
  for (const folder of folders) if (!plugins.some(plugin => plugin.folder === path.posix.join('plugins', folder))) {
    plugins.push({ name: folder, version: '', jar: null, folder: path.posix.join('plugins', folder), configs: configs(path.posix.join('plugins', folder)) });
  }
  return plugins.sort((a, b) => a.name.localeCompare(b.name));
}
async function initializePlugin(files, jar) {
  if (files.controller.child) throw new Error('Stop the server before creating plugin configuration.');
  const plugin = (await detectPlugins(files)).find(plugin => plugin.jar === jar);
  if (!plugin || !plugin.hasDefault || /[/\\\0]/.test(plugin.name) || ['.', '..'].includes(plugin.name)) throw new Error('No bundled default configuration is available.');
  const config = await resource(files.resolve(path.join('plugins', jar)), ['config.yml']);
  if (config === null) throw new Error('The plugin does not contain config.yml.');
  const relative = plugin.folder || path.join('plugins', plugin.name);
  if (!plugin.folder) fs.mkdirSync(path.join(files.resolve('plugins'), plugin.name));
  fs.writeFileSync(path.join(files.resolve(relative), 'config.yml'), config, { flag: 'wx' });
  return detectPlugins(files);
}
async function installPlugin(files, source) {
  if (files.controller.status !== 'stopped') throw new Error('Stop the server before adding plugins.');
  if (path.extname(source).toLowerCase() !== '.jar') throw new Error('Choose a plugin JAR file.');
  let metadata;
  try { metadata = YAML.parse(await resource(source, ['plugin.yml', 'paper-plugin.yml']) || '', { maxAliasCount: 20 }); } catch {}
  if (!metadata || typeof metadata.name !== 'string' || !metadata.name.trim()) throw new Error('This JAR does not contain a valid plugin.yml or paper-plugin.yml.');
  if (files.controller.status !== 'stopped') throw new Error('Stop the server before adding plugins.');
  const root = files.resolve();
  try { fs.mkdirSync(path.join(root, 'plugins')); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const target = path.join(files.resolve('plugins'), path.basename(source));
  try { fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); }
  catch (error) { if (error.code === 'EEXIST') throw new Error('A plugin JAR with this filename already exists.'); throw error; }
  return { name: metadata.name };
}
module.exports = { detectPlugins, initializePlugin, installPlugin };
