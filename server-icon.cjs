const fs = require('node:fs');
const path = require('node:path');
class ServerIcon {
  constructor(controller, nativeImage) { this.controller = controller; this.nativeImage = nativeImage; }
  file() { return path.join(this.controller.config.serverDirectory, 'server-icon.png'); }
  read() {
    try {
      const file = this.file(); if (fs.statSync(file).size > 2 * 1024 * 1024) throw new Error('The current icon is too large. Choose a replacement.');
      const image = this.nativeImage.createFromPath(file), size = image.getSize();
      if (image.isEmpty() || size.width !== 64 || size.height !== 64) return { exists: true, dataUrl: null, message: 'Choose an image to replace the invalid server icon.' };
      return { exists: true, dataUrl: 'data:image/png;base64,' + image.toPNG().toString('base64'), message: '' };
    } catch (error) { if (error.code === 'ENOENT') return { exists: false, dataUrl: null, message: '' }; throw error; }
  }
  save(source) {
    const directory = this.controller.config.serverDirectory;
    if (!fs.statSync(directory).isDirectory()) throw new Error('Save an existing server directory first.');
    if (fs.statSync(source).size > 20 * 1024 * 1024) throw new Error('Choose an image smaller than 20 MB.');
    const image = this.nativeImage.createFromPath(source);
    if (image.isEmpty()) throw new Error('The selected file could not be opened as an image.');
    const { width, height } = image.getSize(), side = Math.min(width, height);
    const png = image.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side }).resize({ width: 64, height: 64, quality: 'best' }).toPNG();
    const file = this.file();
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.server-host.bak');
    fs.writeFileSync(file + '.tmp', png); fs.renameSync(file + '.tmp', file); return this.read();
  }
  remove() {
    const file = this.file();
    if (fs.existsSync(file)) fs.renameSync(file, file + '.server-host.bak');
    return this.read();
  }
}
module.exports = { ServerIcon };
