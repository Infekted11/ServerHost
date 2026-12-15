const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { randomBytes, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { installPlayit } = require('./playit-install.cjs');
const { PlayitIPC } = require('./playit-ipc.cjs');
const { ensureMinecraftTunnel } = require('./playit-tunnels.cjs');
const { readAgentSecret, agentDirectory } = require('./playit-agents.cjs');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

class Playit extends EventEmitter {
  constructor(root, dependencies = {}) {
    super(); this.root = root; this.install = dependencies.install || installPlayit; this.launch = dependencies.spawn || spawn;
    this.connect = dependencies.connect || PlayitIPC.connect; this.fetch = dependencies.fetch || fetch;
    this.state = { status: 'off', message: 'Playit is off.', address: '', claimUrl: '', dashboardUrl: '', enabled: false };
    this.revision = 0; this.queue = Promise.resolve();
  }
  set(status, message, details = {}) { this.state = { ...this.state, status, message, address: '', ...details }; this.emit('state', this.state); }
  async importAgent(network, filename) {
    const secret = await readAgentSecret(filename);
    const key = createHash('sha256').update(network.serverDirectory).digest('hex').slice(0, 20);
    const directory = path.join(this.root, 'servers', key);
    await this.close();
    await fs.promises.mkdir(directory, { recursive: true });
    const target = path.join(directory, 'secret.toml');
    try {
      await fs.promises.writeFile(target + '.tmp', `secret_key = "${secret}"\n`, { mode: 0o600 });
      await fs.promises.chmod(target + '.tmp', 0o600);
      await fs.promises.rename(target + '.tmp', target);
    } finally { await fs.promises.rm(target + '.tmp', { force: true }); }
  }
  async newAgent(network) {
    await this.close();
    const filename = path.join(agentDirectory(this.root, network), 'secret.toml');
    try { await fs.promises.rename(filename, filename + `.backup-${Date.now()}-${randomBytes(4).toString('hex')}`); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  sync(network, running, setup = false) {
    const revision = ++this.revision;
    this.queue = this.queue.catch(() => {}).then(async () => {
      if (revision !== this.revision) return;
      this.network = network;
      this.state.enabled = Boolean(network.playitEnabled);
      if (!network.playitEnabled || (!running && !setup)) {
        await this.stop();
        this.set(network.playitEnabled ? 'waiting' : 'off', network.playitEnabled ? 'Playit will connect when the server is online.' : 'Playit is off.', { claimUrl: '', dashboardUrl: '' });
        return;
      }
      const key = createHash('sha256').update(network.serverDirectory).digest('hex').slice(0, 20);
      if (this.child && this.key === key) { this.lifecycle(this.lastLifecycle); return; }
      await this.stop(); this.key = key;
      try {
        this.set('installing', 'Preparing the official Playit agent…', { claimUrl: '', dashboardUrl: '' });
        const executable = await this.install(this.root);
        if (revision !== this.revision) return;
        const directory = path.join(this.root, 'servers', key); fs.mkdirSync(directory, { recursive: true });
        this.secretFile = path.join(directory, 'secret.toml');
        const endpoint = process.platform === 'win32' ? `\\\\.\\pipe\\server-host-playit-${process.pid}-${key}` : path.join(directory, 'agent.sock');
        this.set('connecting', 'Connecting to Playit…');
        const child = this.launch(executable, ['--secret-path', path.join(directory, 'secret.toml'), '--socket-path', endpoint, '--log-path', path.join(directory, 'agent.log')], { windowsHide: true, stdio: 'ignore' });
        this.child = child;
        child.on('error', () => { if (this.child === child) this.set('error', 'Could not launch Playit. Try Connect Playit again.'); });
        child.on('close', () => {
          if (this.child !== child) return;
          this.child = null; this.ipc?.close(); this.ipc = null; clearTimeout(this.claimTimer);
          this.set('error', 'Playit stopped. Click Connect Playit to reconnect.');
        });
        let ipc;
        for (let attempt = 0; attempt < 40 && this.child === child && revision === this.revision; attempt++) {
          try { ipc = await this.connect(endpoint); break; } catch { await pause(200); }
        }
        if (!ipc) throw new Error('Could not connect to the Playit agent. Try Connect Playit again.');
        if (revision !== this.revision) { ipc.close(); await this.stop(); return; }
        this.ipc = ipc;
        ipc.on('update', update => { if (this.ipc === ipc && update.type === 'lifecycle') this.lifecycle(update.data); });
        ipc.on('closed', () => { if (this.ipc === ipc) this.set('error', 'Lost connection to Playit. Click Connect Playit to reconnect.'); });
        const subscription = await ipc.request('subscribe');
        this.lifecycle(subscription.snapshot.lifecycle);
      } catch (error) { await this.stop(); this.set('error', error.message); }
    });
    return this.queue.then(() => this.state);
  }
  lifecycle(lifecycle) {
    if (!lifecycle) return;
    this.lastLifecycle = lifecycle;
    if (lifecycle.state === 'waiting_for_secret') {
      this.set('linking', 'Approve Server Host in Playit to connect your account.');
      if (!this.claimSession) this.claim(this.ipc);
      return;
    }
    if (lifecycle.state === 'running') {
      const targetHost = this.network.bindAddress || '127.0.0.1';
      const destination = `${targetHost.includes(':') ? `[${targetHost}]` : targetHost}:${this.network.serverPort}`;
      const tunnels = lifecycle.data.tunnels || [];
      const tunnel = tunnels.find(tunnel => !tunnel.is_disabled && tunnel.destination === destination);
      const agentId = lifecycle.data.agent_id;
      const dashboardUrl = /^[a-f0-9-]{36}$/i.test(agentId || '') ? `https://playit.gg/account/agents/${agentId}` : 'https://playit.gg/account/tunnels';
      if (tunnel?.display_address) this.set('active', 'Playit connected. Share this address with your friends.', { address: tunnel.display_address, claimUrl: '', dashboardUrl });
      else this.provisionTunnel(agentId, dashboardUrl);
      return;
    }
    if (['error', 'has_invalid_secret', 'disabled_over_limit'].includes(lifecycle.state)) {
      this.set('error', lifecycle.data?.message || 'Playit could not connect. Check your Playit account.'); return;
    }
    this.set('connecting', 'Connecting to Playit…', { claimUrl: '' });
  }
  provisionTunnel(agentId, dashboardUrl) {
    if (this.provisioning) {
      this.set(this.provisioning.error ? 'error' : 'creating-tunnel', this.provisioning.error || 'Waiting for Playit to activate your Minecraft tunnel…', { claimUrl: '', dashboardUrl });
      return;
    }
    const ipc = this.ipc;
    const job = {}; this.provisioning = job;
    const network = { ...this.network };
    const key = this.key;
    const secretFile = this.secretFile;
    const active = () => this.ipc === ipc && this.provisioning === job && Boolean(ipc);
    this.set('creating-tunnel', 'Creating your free Minecraft Java tunnel automatically…', { claimUrl: '', dashboardUrl });
    job.task = (async () => {
      try {
        const secret = this.agentSecret || (await fs.promises.readFile(secretFile, 'utf8')).match(/^\s*secret_key\s*=\s*"([a-f0-9]+)"\s*$/mi)?.[1];
        if (!secret) throw new Error('The saved Playit credential is unavailable. Reconnect Playit to retry.');
        await ensureMinecraftTunnel({
          api: async (endpoint, body) => { if (!active()) throw new Error('Playit setup was canceled.'); return this.api(endpoint, body, secret); },
          network, agentId, recordFile: path.join(this.root, 'servers', key, 'tunnel.json'), name: `Server Host Minecraft ${key}`,
          checkActive: () => { if (!active()) throw new Error('Playit setup was canceled.'); },
        });
        if (active() && this.state.status !== 'active') this.set('creating-tunnel', 'Minecraft tunnel configured. Waiting for Playit to publish the join address…', { claimUrl: '', dashboardUrl });
      } catch (error) {
        if (active() && this.state.status !== 'active') {
          job.error = error.code === 'ENOENT' ? 'The saved Playit credential is unavailable. Reconnect Playit to retry.' : error.message;
          this.set('error', job.error, { claimUrl: '', dashboardUrl });
        }
      }
    })();
  }
  async api(endpoint, body, secret) {
    const headers = { 'Content-Type': 'application/json' };
    if (secret) headers.Authorization = `Agent-Key ${secret}`;
    const response = await this.fetch(`https://api.playit.gg${endpoint}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`Playit setup request failed (HTTP ${response.status}).`);
    const data = await response.json();
    if (data.status !== 'success') {
      const code = typeof data.data === 'string' ? data.data : data.data?.error;
      const messages = {
        RequiresVerifiedAccount: 'Playit requires you to verify your account email before creating a tunnel. Verify it, then reconnect Playit.',
        RequiresPlayitPremium: 'Playit declined free tunnel creation for this account. Review your Playit account and reconnect.',
        RegionRequiresPlayitPremium: 'Playit declined the free global tunnel allocation. Review your Playit account and reconnect.',
      };
      const error = new Error(messages[code] || 'Playit could not complete automatic setup. Check your account or free tunnel limit, then reconnect Playit.');
      error.definitive = ['fail', 'error'].includes(data.status); throw error;
    }
    return data.data;
  }
  async claim(ipc) {
    const session = {}; this.claimSession = session;
    const code = randomBytes(5).toString('hex'); const started = Date.now();
    const poll = async () => {
      if (this.ipc !== ipc || !ipc || this.claimSession !== session) return;
      try {
        if (Date.now() - started > 10 * 60 * 1000) throw new Error('Playit approval expired. Click Connect Playit to retry.');
        const result = await this.api('/claim/setup', { code, agent_type: 'assignable', version: 'Server Host / Playit 2.1.0' });
        if (this.ipc !== ipc || this.claimSession !== session) return;
        if (result === 'UserRejected') throw new Error('Playit approval was declined. Click Connect Playit to retry.');
        if (result === 'UserAccepted') {
          const secret = await this.api('/claim/exchange', { code });
          if (this.ipc !== ipc || this.claimSession !== session) return;
          await ipc.request('set_secret', { secret: secret.secret_key });
          this.agentSecret = secret.secret_key;
          this.set('connecting', 'Account linked. Connecting to Playit…', { claimUrl: '' }); return;
        }
        this.set('linking', 'Open Playit and approve this agent, then return here.', { claimUrl: `https://playit.gg/claim/${code}` });
        this.claimTimer = setTimeout(poll, 2000); this.claimTimer.unref?.();
      } catch (error) { if (this.ipc === ipc) this.set('error', error.message, { claimUrl: '' }); }
    };
    await poll();
  }
  async stop() {
    const provisioning = this.provisioning;
    clearTimeout(this.claimTimer); this.claimSession = null; this.lastLifecycle = null; this.provisioning = null; this.agentSecret = null;
    const ipc = this.ipc; this.ipc = null;
    const child = this.child; this.child = null;
    if (child) {
      const ended = new Promise(resolve => child.once('close', resolve));
      try { if (ipc) await ipc.request('stop'); else child.kill(); } catch { child.kill(); }
      let timer;
      await Promise.race([ended, new Promise(resolve => { timer = setTimeout(resolve, 2500); })]).finally(() => clearTimeout(timer));
      if (child.exitCode === null) child.kill();
    }
    ipc?.close();
    await provisioning?.task;
  }
  async close() { ++this.revision; await this.queue.catch(() => {}); await this.stop(); this.set('off', 'Playit is off.', { claimUrl: '', dashboardUrl: '' }); }
}
module.exports = { Playit };
