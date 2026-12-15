const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
class Resources {
  constructor(controller, sample = exec, platform = process.platform) { this.controller = controller; this.sample = sample; this.platform = platform; this.previous = null; }
  async snapshot() {
    const c = this.controller.config, pid = this.controller.child?.pid || null;
    const result = { time: Date.now(), pid, serverDirectory: c.serverDirectory, active: Boolean(pid), cpu: pid ? null : 0, memory: pid ? null : 0, heapLimit: Number(c.memory) * 1024 ** 3, cores: os.availableParallelism?.() || os.cpus().length, disk: null, error: '' };
    try {
      const disk = fs.statfsSync(c.serverDirectory);
      const total = disk.blocks * disk.bsize, free = disk.bavail * disk.bsize, used = (disk.blocks - disk.bfree) * disk.bsize;
      if (total > 0) result.disk = { total, free, used, percent: used / total * 100 };
    } catch {}
    if (!pid) this.previous = null;
    if (pid) {
      try {
        if (!Number.isInteger(pid) || pid < 1) throw new Error('Invalid process.');
        let cpu, kb;
        if (this.platform === 'win32') {
          const { stdout } = await this.sample('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$p = Get-Process -Id ' + pid + ' -ErrorAction Stop; @{ cpu = $p.TotalProcessorTime.TotalMilliseconds; memory = $p.WorkingSet64 } | ConvertTo-Json -Compress'], { timeout: 5000, maxBuffer: 4096, windowsHide: true });
          const metrics = JSON.parse(stdout.replace(/^\uFEFF/, '')), now = Date.now();
          if (!Number.isFinite(metrics.cpu) || !Number.isFinite(metrics.memory)) throw new Error('No process metrics.');
          const previous = this.previous;
          cpu = previous?.pid === pid && now > previous.time ? Math.max(0, (metrics.cpu - previous.cpu) / (now - previous.time) * 100) : 0;
          kb = metrics.memory / 1024;
          this.previous = { pid, time: now, cpu: metrics.cpu };
        } else {
          const { stdout } = await this.sample('/bin/ps', ['-p', String(pid), '-o', '%cpu=', '-o', 'rss='], { timeout: 1500, maxBuffer: 4096, env: { ...process.env, LC_ALL: 'C' } });
          [cpu, kb] = stdout.trim().split(/\s+/).map(Number);
        }
        if (!Number.isFinite(cpu) || !Number.isFinite(kb) || cpu < 0 || kb < 0) throw new Error('No process metrics.');
        if (this.controller.child?.pid !== pid) return { ...result, active: false, pid: null, cpu: 0, memory: 0 };
        result.cpu = cpu; result.memory = kb * 1024;
      } catch { result.error = 'Java process statistics are unavailable.'; }
    }
    return result;
  }
}
module.exports = { Resources };
