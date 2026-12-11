(function () {
  const $ = id => document.getElementById(id);
  const history = []; let pending = false, session = null;
  function bytes(value) { return value >= 1024 ** 3 ? (value / 1024 ** 3).toFixed(1) + ' GB' : Math.round(value / 1024 ** 2) + ' MB'; }
  function chart(name, key, ceiling) {
    const points = history.map((sample, i) => {
      const value = key === 'disk' ? sample.disk?.percent : sample[key];
      return Number.isFinite(value) ? { x: (60 - history.length + i) / 59 * 248, y: 56 - Math.min(1, value / ceiling) * 50 } : null;
    });
    let line = '', previous = null;
    for (const point of points) { if (point) line += `${previous ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)} `; previous = point; }
    $(name + '-line').setAttribute('d', line);
    const valid = points.filter(Boolean);
    $(name + '-area').setAttribute('d', valid.length > 1 && valid.length === points.length ? `${line}L${valid.at(-1).x.toFixed(1)},62 L${valid[0].x.toFixed(1)},62 Z` : '');
  }
  function render(sample) {
    const key = sample.serverDirectory + '|' + (sample.pid || 'offline');
    if (key !== session) { session = key; history.length = 0; }
    history.push(sample); if (history.length > 60) history.shift();
    $('resource-cpu').textContent = sample.cpu === null ? '—' : sample.cpu.toFixed(1) + '%';
    $('resource-memory').textContent = sample.memory === null ? '—' : bytes(sample.memory);
    $('resource-heap').textContent = 'Heap limit ' + bytes(sample.heapLimit);
    $('resource-disk').textContent = sample.disk ? sample.disk.percent.toFixed(1) + '%' : '—';
    $('resource-free').textContent = sample.disk ? bytes(sample.disk.free) + ' free' : 'Unavailable';
    $('resources-status').textContent = sample.error || (sample.active ? 'Monitoring the Java process.' : 'Server offline · disk monitoring active.');
    chart('cpu', 'cpu', Math.max(100, ...history.map(item => item.cpu || 0)));
    chart('memory', 'memory', Math.max(sample.heapLimit, ...history.map(item => item.memory || 0), 1));
    chart('disk', 'disk', 100);
  }
  async function refresh() {
    if (pending) return; pending = true;
    try { const response = await window.host.resources(); if (!response.ok) throw new Error(response.error); render(response.value); }
    catch { $('resources-status').textContent = 'Resource statistics unavailable.'; for (const id of ['resource-cpu','resource-memory','resource-disk']) $(id).textContent = '—'; }
    finally { pending = false; }
  }
  window.resourceView = { refresh, render }; refresh(); setInterval(refresh, 2000);
})();
