const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
function port(value) { const number = Number(value); if (!Number.isInteger(number) || number < 1 || number > 65535) throw new Error('Port must be between 1 and 65535.'); return number; }
class Preferences {
  constructor(file, controller) { this.file = file; this.controller = controller; this.data = { appearance: { accent: '#c5ed9b', brightness: 12 }, networks: {} }; try { this.data = { ...this.data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {} }
  persist() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); }
  appearance(input) {
    if (input) {
      const brightness = Number(input.brightness);
      if (!/^#[0-9a-f]{6}$/i.test(input.accent) || !Number.isFinite(brightness) || brightness < 0 || brightness > 100) throw new Error('Choose a valid color and brightness.');
      this.data.appearance = { accent: input.accent, brightness, consoleColors: input.consoleColors ?? this.data.appearance.consoleColors ?? true }; this.persist();
    }
    return this.data.appearance;
  }
  network() {
    const directory = this.controller.config.serverDirectory;
    let source = ''; try { source = fs.readFileSync(path.join(directory, 'server.properties'), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const get = (key, fallback) => { const matches = [...source.matchAll(new RegExp('^[ \\t]*' + key + '[ \\t]*[=:][ \\t]*([^\\r\\n]*)', 'gm'))]; return matches.length ? matches.at(-1)[1].trim() : fallback; };
    const settings = this.data.networks[directory] || {};
    return { serverDirectory: directory, playitEnabled: false, serverPort: Number(get('server-port', '25565')), bindAddress: get('server-ip', ''), externalPort: Number(get('server-port', '25565')), autoForward: false, ...settings, addresses: Object.entries(os.networkInterfaces()).flatMap(([name, addresses]) => addresses.filter(address => address.family === 'IPv4' && !address.internal).map(address => ({ name, address: address.address }))) };
  }
  setPlayit(enabled) {
    const directory = this.controller.config.serverDirectory;
    this.data.networks[directory] = { ...this.data.networks[directory], playitEnabled: Boolean(enabled) };
    if (enabled) this.data.networks[directory].autoForward = false;
    this.persist(); return this.network();
  }
  saveNetwork(input) {
    if (this.controller.child) throw new Error('Stop the server before changing network settings.');
    const serverPort = port(input.serverPort), externalPort = port(input.externalPort);
    const bindAddress = String(input.bindAddress || '').trim();
    if (bindAddress && !net.isIP(bindAddress)) throw new Error('Bind address must be a local IP address or blank.');
    if (input.autoForward && bindAddress && (bindAddress === '127.0.0.1' || bindAddress === '::1')) throw new Error('Use All interfaces or a LAN address for port forwarding.');
    const file = path.join(this.controller.config.serverDirectory, 'server.properties');
    let source = ''; try { source = fs.readFileSync(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const values = { 'server-port': serverPort, 'server-ip': bindAddress };
    for (const [key, value] of Object.entries(values)) {
      const regex = new RegExp('^[ \\t]*' + key + '[ \\t]*[=:][^\\r\\n]*', 'gm'); let seen = false;
      source = source.replace(regex, () => { if (seen) return '# Duplicate ' + key + ' removed by Server Host'; seen = true; return `${key}=${value}`; });
      if (!seen) source += (source && !source.endsWith('\n') ? newline : '') + `${key}=${value}${newline}`;
    }
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.server-host.bak');
    fs.writeFileSync(file + '.server-host.tmp', source); fs.renameSync(file + '.server-host.tmp', file);
    this.data.networks[this.controller.config.serverDirectory] = { ...this.data.networks[this.controller.config.serverDirectory], externalPort, autoForward: Boolean(input.autoForward) }; this.persist();
    return this.network();
  }
}
module.exports = { Preferences, port };
