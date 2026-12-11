const { EventEmitter } = require('node:events');
const { port } = require('./preferences.cjs');
async function createClient() {
  const { default: Client } = await import('@silentbot1/nat-api/lib/upnp/index.js');
  return new Client();
}
function bounded(promise, ms = 10000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Router request timed out.')), ms); })]).finally(() => clearTimeout(timer));
}
class Forwarding extends EventEmitter {
  constructor(factory = createClient) { super(); this.factory = factory; this.state = { status: 'off', message: 'Forwarding is off.', address: '' }; this.queue = Promise.resolve(); this.revision = 0; this.session = null; }
  set(status, message, address = '') { this.state = { status, message, address }; this.emit('state', this.state); }
  sync(network, running) {
    const revision = ++this.revision; clearTimeout(this.refresh);
    this.queue = this.queue.then(async () => {
      if (revision !== this.revision) return;
      await this.remove();
      if (revision !== this.revision) return;
      if (!running || !network.autoForward) { if (this.state.status !== 'error') this.set(network.autoForward ? 'waiting' : 'off', network.autoForward ? 'Ready. Forwarding starts when the server is online.' : 'Forwarding is off.'); return; }
      this.set('connecting', 'Asking the router to forward the TCP port…');
      let client;
      try {
        const serverPort = port(network.serverPort), externalPort = port(network.externalPort);
        client = await this.factory();
        const options = { public: externalPort, private: network.bindAddress ? { port: serverPort, host: network.bindAddress } : serverPort, protocol: 'TCP', ttl: 1200, description: 'Server Host - Paper' };
        const session = { client, options, owned: false }; this.session = session;
        const existing = await bounded(client.getMappings());
        if (existing.some(rule => rule.public.port === externalPort && rule.protocol.toUpperCase() === 'TCP' && !(rule.local && rule.private.port === serverPort && rule.description === options.description))) throw new Error('The external TCP port is already used by another router rule. Choose a different external port.');
        const mapping = client.portMapping(options);
        // A slow successful request still needs cleanup if it finishes after timeout/cancellation.
        mapping.then(async () => { session.owned = true; if (this.session !== session) { let cleanup; try { cleanup = await this.factory(); await bounded(cleanup.portUnmapping(options)); } catch {} finally { await cleanup?.destroy().catch(() => {}); } } }).catch(() => {});
        await bounded(mapping);
        if (revision !== this.revision) { await this.remove(); return; }
        let ip = ''; try { ip = await bounded(client.externalIp(), 5000); } catch {}
        if (revision !== this.revision) { await this.remove(); return; }
        this.set('active', `Router rule active: TCP ${externalPort} → ${serverPort}. Internet reachability is not verified.`, ip ? `${ip}:${externalPort}` : '');
        this.refresh = setTimeout(() => this.sync(network, true), 10 * 60 * 1000); this.refresh.unref?.();
      } catch (error) {
        await this.remove();
        if (revision === this.revision) this.set('error', `UPnP failed: ${error.message} Check that UPnP is enabled on your router. The server can still run locally.`);
      }
    }).catch(error => this.set('error', error.message));
    return this.queue;
  }
  async remove() {
    const session = this.session; if (!session) return;
    this.session = null; this.set('removing', 'Removing the router rule…');
    try { if (session.owned) await bounded(session.client.portUnmapping(session.options)); this.set('off', session.owned ? 'Router rule removed.' : 'No active router rule.'); }
    catch (error) { this.set('error', `Could not confirm router rule removal: ${error.message} Its temporary lease expires unless renewed.`); }
    finally { await session.client.destroy().catch(() => {}); }
  }
  close() { return this.sync({ autoForward: false }, false); }
}
module.exports = { Forwarding };
