const net = require('node:net');
const { EventEmitter } = require('node:events');
class PlayitIPC extends EventEmitter {
  constructor(socket) {
    super(); this.socket = socket; this.pending = new Map(); this.sequence = 0;
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', data => {
      buffer += data;
      if (buffer.length > 2 * 1024 * 1024) { socket.destroy(new Error('Playit response is too large.')); return; }
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        try { this.message(JSON.parse(line)); } catch { socket.destroy(new Error('Invalid Playit response.')); return; }
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('Playit connection closed.')); }
      this.pending.clear(); this.emit('closed');
    });
  }
  message(message) {
    if (message.message_kind === 'hello') { this.version = message.data.protocol.ipc_version; this.emit('hello'); }
    if (message.message_kind === 'event') this.emit('update', message.data.event);
    if (message.message_kind === 'response') {
      const { request_id, response } = message.data;
      const pending = this.pending.get(request_id); if (!pending) return;
      this.pending.delete(request_id); clearTimeout(pending.timer);
      if (response.type === 'error') pending.reject(new Error(response.data.message));
      else pending.resolve(response.data);
    }
  }
  request(type, details = {}) {
    return new Promise((resolve, reject) => {
      if (this.socket.destroyed) { reject(new Error('Playit is not connected.')); return; }
      const request_id = ++this.sequence;
      const timer = setTimeout(() => { this.pending.delete(request_id); reject(new Error('Playit request timed out.')); }, 8000);
      this.pending.set(request_id, { resolve, reject, timer });
      this.socket.write(JSON.stringify({ ipc_version: this.version, request_id, request: { type, ...details } }) + '\n');
    });
  }
  close() { this.socket.destroy(); }
  static connect(endpoint) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(endpoint); const ipc = new PlayitIPC(socket);
      const timer = setTimeout(() => { socket.destroy(); reject(new Error('Playit is still starting.')); }, 1500);
      socket.once('error', error => { clearTimeout(timer); reject(error); });
      socket.once('close', () => { clearTimeout(timer); reject(new Error('Playit connection closed.')); });
      ipc.once('hello', () => {
        clearTimeout(timer);
        if (ipc.version !== 3) { ipc.close(); reject(new Error('Unsupported Playit agent protocol.')); }
        else resolve(ipc);
      });
    });
  }
}
module.exports = { PlayitIPC };
