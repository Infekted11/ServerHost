const { randomUUID } = require('node:crypto');
class AutomationRunner {
  constructor(controller, start, timeout = 300000) { this.controller = controller; this.start = start; this.timeout = timeout; }
  waitFor(target, action) {
    const controller = this.controller;
    return new Promise((resolve, reject) => {
      const finish = error => { clearTimeout(timer); controller.off('state', state); error ? reject(error) : resolve(); };
      const state = value => {
        if (value.status === target) finish();
        else if (target === 'running' && ['stopped', 'stopping'].includes(value.status)) finish(new Error('Server stopped before becoming ready.'));
      };
      const timer = setTimeout(() => finish(new Error('Timed out waiting for the server to be ' + target + '.')), this.timeout);
      controller.on('state', state);
      try { action(); state({status:controller.status}); } catch (error) { finish(error); }
    });
  }
  async execute(step) {
    const controller = this.controller;
    if (step.action === 'start') {
      if (controller.status === 'running') return;
      if (controller.status === 'stopping') throw new Error('Server is still stopping.');
      return this.waitFor('running', () => { if (controller.status !== 'starting') this.start(); });
    }
    if (step.action === 'stop' || (step.action === 'command' && step.command.trim().replace(/^\//, '') === 'stop')) {
      if (controller.status === 'stopped') return;
      return this.waitFor('stopped', () => controller.stop());
    }
    if (controller.status !== 'running' || !controller.child) throw new Error('The server must be running for a command.');
    const token = randomUUID();
    return new Promise((resolve, reject) => {
      const finish = error => { clearTimeout(timer); controller.off('log', log); controller.off('state', state); error ? reject(error) : resolve(); };
      const log = entry => {
        if (entry.type !== 'server') return;
        if (entry.text.endsWith('SERVERHOST_ACTION ' + token + ' OK')) finish();
        else if (entry.text.endsWith('SERVERHOST_ACTION ' + token + ' ERROR')) finish(new Error('Minecraft command failed. See the server console.'));
      };
      const state = value => { if (value.status !== 'running') finish(new Error('Server stopped before command completion.')); };
      const timer = setTimeout(() => finish(new Error('Command completion timed out. Restart the server to load the updated ServerHostBridge.')), this.timeout);
      controller.on('log', log); controller.on('state', state);
      try {
        const encoded = Buffer.from(step.command.trim().replace(/^\//, '')).toString('base64');
        controller.child.stdin.write('serverhostbridge:serverhostrun ' + token + ' ' + encoded + '\n', error => { if (error) finish(error); });
        controller.log('> ' + step.command, 'command');
      } catch (error) { finish(error); }
    });
  }
}
module.exports = { AutomationRunner };
