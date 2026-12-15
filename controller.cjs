const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { resolveLaunch } = require('./server-config.cjs');

class ServerController extends EventEmitter {
  constructor(configFile, defaults, launch = spawn) {
    super(); this.configFile = configFile; this.config = defaults; this.child = null;
    this.status = 'stopped'; this.lines = []; this.sequence = 0; this.startedAt = null;
    this.launch = launch;
    try { this.config = { ...defaults, ...JSON.parse(fs.readFileSync(configFile, 'utf8')) }; } catch {}
  }
  snapshot() { return { config: this.config, status: this.status, startedAt: this.startedAt, pid: this.child?.pid || null, lines: this.lines }; }
  update() { this.emit('state', this.snapshot()); }
  log(text, type = 'server') {
    const entry = { id: ++this.sequence, time: new Date().toISOString(), text, type };
    this.lines.push(entry); if (this.lines.length > 3000) this.lines.shift();
    if (this.logFile) { try { fs.appendFileSync(this.logFile, `[${entry.time}] ${text}\n`); } catch { this.logFile = null; } }
    this.emit('log', entry);
  }
  save(input) {
    if (this.child) throw new Error('Stop the server before changing its paths or memory.');
    const config = {};
    for (const key of ['serverDirectory', 'jarPath', 'javaPath', 'logDirectory']) {
      const value = input[key] == null ? '' : input[key];
      if (typeof value !== 'string' || (value.trim() ? !path.isAbsolute(value.trim()) : key === 'serverDirectory')) throw new Error('Choose an absolute server directory; overrides must also be absolute paths.');
      config[key] = value.trim();
    }
    config.memory = Number(input.memory ?? this.config.memory ?? 4);
    if (!Number.isInteger(config.memory) || config.memory < 1 || config.memory > 32) throw new Error('Memory must be between 1 and 32 GB.');
    fs.mkdirSync(path.dirname(this.configFile), { recursive: true });
    fs.writeFileSync(this.configFile, JSON.stringify(config, null, 2));
    this.config = config; this.update(); return this.snapshot();
  }
  start() {
    if (this.child) throw new Error('The server is already active.');
    const c = resolveLaunch(this.config);
    if (!fs.statSync(c.serverDirectory).isDirectory()) throw new Error('Server directory is not a folder.');
    if (!fs.statSync(c.jarPath).isFile()) throw new Error('Choose a valid Paper server JAR.');
    fs.accessSync(c.javaPath, fs.constants.X_OK);
    fs.mkdirSync(c.logDirectory, { recursive: true });
    this.logFile = path.join(c.logDirectory, `server-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
    fs.writeFileSync(this.logFile, '');
    this.status = 'starting'; this.startedAt = Date.now();
    this.log(`Starting ${path.basename(c.jarPath)} with ${c.memory} GB of memory.`, 'host');
    const child = this.launch(c.javaPath, ['-Xms512M', `-Xmx${c.memory}G`, '-jar', c.jarPath, '--nogui'], { cwd: c.serverDirectory, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child; this.update();
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8'); let pending = '';
      stream.on('data', chunk => {
        pending += chunk;
        const lines = pending.split(/\r?\n/); pending = lines.pop();
        for (const line of lines) {
          this.log(line.replace(/\x1b\[[0-9;]*m/g, ''));
          if (/Done \([\d.]+s\)!/.test(line) && this.status === 'starting') { this.status = 'running'; this.update(); }
        }
      });
      stream.on('end', () => { if (pending) this.log(pending); });
    }
    child.stdin.on('error', error => this.log(`Console input: ${error.message}`, 'host'));
    child.on('error', error => this.log(`Could not launch Java: ${error.message}`, 'error'));
    child.on('close', (code, signal) => {
      this.log(`Server stopped${signal ? ` (${signal})` : ` (exit ${code})`}.`, code === 0 ? 'host' : 'error');
      this.child = null; this.status = 'stopped'; this.startedAt = null; this.logFile = null; this.update();
    });
    return this.snapshot();
  }
  stop() {
    if (!this.child || this.status === 'stopping') return this.snapshot();
    this.status = 'stopping'; this.log('Saving the world and stopping the server…', 'host');
    this.child.stdin.write('stop\n'); this.update(); return this.snapshot();
  }
  command(value) {
    if (!this.child || this.status !== 'running') throw new Error('Wait until the server is running to send a command.');
    if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value) || value.length > 1000) throw new Error('Enter one console command.');
    value = value.trim().replace(/^\//, '');
    if (value === 'stop') return this.stop();
    this.child.stdin.write(value + '\n'); this.log('> ' + value, 'command');
  }
}
module.exports = { ServerController };
