const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const TEXT = new Set(['.txt', '.log', '.properties', '.yml', '.yaml', '.json', '.md', '.toml', '.conf', '.cfg', '.xml', '.csv', '.sh', '.command', '.js', '.cjs', '.ts', '.java']);
class ServerFiles {
  constructor(controller) { this.controller = controller; }
  resolve(relative = '') {
    if (typeof relative !== 'string' || path.isAbsolute(relative)) throw new Error('Choose a path inside the server directory.');
    const root = fs.realpathSync(this.controller.config.serverDirectory);
    const target = path.resolve(root, relative);
    const inside = value => value === root || value.startsWith(root + path.sep);
    if (!inside(target) || !inside(fs.realpathSync(target))) throw new Error('This path is outside the server directory.');
    return target;
  }
  list(relative = '') {
    const target = this.resolve(relative);
    const entries = fs.readdirSync(target, { withFileTypes: true }).map(entry => {
      const full = path.join(target, entry.name);
      const stat = fs.lstatSync(full);
      return { name: entry.name, directory: entry.isDirectory(), link: entry.isSymbolicLink(), size: stat.size, modified: stat.mtime.toISOString(), path: path.posix.join(relative, entry.name) };
    }).sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
    return { path: relative, root: this.controller.config.serverDirectory, entries };
  }
  read(relative) {
    const target = this.resolve(relative); const stat = fs.statSync(target);
    if (!stat.isFile() || !TEXT.has(path.extname(target).toLowerCase()) || stat.size > 512 * 1024) return { path: relative, editable: false, reason: 'Preview supports text and configuration files up to 512 KB.' };
    const buffer = fs.readFileSync(target);
    if (buffer.includes(0)) return { path: relative, editable: false, reason: 'This is a binary file.' };
    return { path: relative, editable: true, text: buffer.toString('utf8'), version: crypto.createHash('sha256').update(buffer).digest('hex') };
  }
  write(relative, text, version) {
    if (this.controller.child) throw new Error('Stop the server before editing files.');
    if (typeof text !== 'string' || Buffer.byteLength(text) > 512 * 1024) throw new Error('File is too large.');
    const current = this.read(relative);
    if (!current.editable || current.version !== version) throw new Error('The file changed on disk. Reopen it before saving.');
    const target = this.resolve(relative);
    fs.copyFileSync(target, target + '.server-host.bak');
    fs.writeFileSync(target, text);
    return this.read(relative);
  }
  mkdir(relative, name) {
    if (typeof name !== 'string' || !name.trim() || name === '.' || name === '..' || /[/\\\0]/.test(name)) throw new Error('Enter a folder name without slashes.');
    fs.mkdirSync(path.join(this.resolve(relative), name.trim()));
    return this.list(relative);
  }
}
module.exports = { ServerFiles };
