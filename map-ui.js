(() => {
  const $ = id => document.getElementById(id), canvas = $('server-map'), ctx = canvas.getContext('2d');
  let data = { available: false, players: [], reason: 'Waiting for player positions.' }, world = '', follow = null;
  let center = { x: 0, z: 0 }, scale = 1, drag = null;
  const tiles = new Map();
  const regions = new Map();
  let preview, fitPreview = false;
  async function loadPreview(server) {
    const response = await window.host.mapPreview();
    if (!response.ok || !response.value || response.value.scope !== server) return;
    const saved = response.value, image = new Image();
    image.src = saved.url;
    await image.decode();
    if (scope !== server) return;
    preview = { ...saved, image };
    atlasWorlds = saved.worlds;
    if (!world || $('view-map').hidden) world = saved.worlds[0].name;
    fitPreview = !follow && world === saved.worlds[0].name;
    render(data);
    scheduleAtlas();
  }
  let atlasWorlds = [], atlasBounds = null, scope = null, loadingAtlas = false, atlasTimer, atlasGeneration = 0;
  function scheduleAtlas() { clearTimeout(atlasTimer); atlasTimer = setTimeout(refreshAtlas, 120); }
  async function refreshAtlas() {
    if (loadingAtlas || !window.host.atlas || $('view-map').hidden) return;
    loadingAtlas = true;
    const generation = atlasGeneration;
    try {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      const bounds = { minX: center.x - width / 2 / scale, maxX: center.x + width / 2 / scale, minZ: center.z - height / 2 / scale, maxZ: center.z + height / 2 / scale };
      const requestedWorld = world;
      let cursor = 0;
      do {
        const known = Object.fromEntries([...regions].map(([key, tile]) => [key, tile.version]));
        const response = await window.host.atlas({ world: requestedWorld, bounds, scale, cursor, known });
        if (!response.ok) throw Error(response.error);
        if (generation !== atlasGeneration) return;
        const value = response.value;
        if (scope !== null && value.scope !== scope) { regions.clear(); tiles.clear(); atlasWorlds = []; }
        scope = value.scope; atlasWorlds = value.worlds; atlasBounds = value.world === world ? value.bounds : null;
        for (const tile of value.tiles) {
          const image = new Image(); image.src = tile.image; await image.decode();
          if (generation !== atlasGeneration) return;
          regions.set(tile.key, { ...tile, image });
        }
        const keys = new Set(value.keys);
        for (const key of regions.keys()) if (!keys.has(key)) regions.delete(key);
        cursor = value.next;
        render(data);
      } while (cursor !== null);
    } catch (error) { document.querySelector('.map-caption').textContent = 'Terrain atlas temporarily unavailable: ' + error.message; }
    finally { loadingAtlas = false; }
  }
  function updateTerrain() {
    for (const tile of data.available ? data.terrain || [] : []) {
      const key = `${tile.world}:${tile.x}:${tile.z}`;
      if (tiles.get(key)?.pixels === tile.pixels) continue;
      const image = document.createElement('canvas'); image.width = image.height = 16;
      const context = image.getContext('2d'), pixels = context.createImageData(16, 16);
      for (let i = 0; i < 256; i++) {
        const rgb = parseInt(tile.pixels.slice(i * 6, i * 6 + 6), 16);
        pixels.data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], i * 4);
      }
      context.putImageData(pixels, 0, 0); tiles.set(key, { ...tile, image });
    }
    // Older regions remain on disk. Keep only the small live overlay in memory.
    while (tiles.size > 1024) tiles.delete(tiles.keys().next().value);
  }
  const located = () => data.players.filter(p => p.position);
  const visible = () => located().filter(p => p.position.world === world);
  function fit() {
    follow = null;
    const players = visible();
    if (!players.length) { center = { x: 0, z: 0 }; scale = 1; draw(); return; }
    const xs = players.map(p => p.position.x), zs = players.map(p => p.position.z);
    center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
    scale = Math.min(4, Math.max(.000001, Math.min((canvas.clientWidth - 100) / Math.max(128, Math.max(...xs) - Math.min(...xs)), (canvas.clientHeight - 100) / Math.max(128, Math.max(...zs) - Math.min(...zs)))));
    draw();
  }
  function fitTerrain() {
    if (!atlasBounds) return;
    follow = null;
    center = { x: (atlasBounds.minX + atlasBounds.maxX) / 2, z: (atlasBounds.minZ + atlasBounds.maxZ) / 2 };
    scale = Math.max(.000001, Math.min(4, (canvas.clientWidth - 60) / (atlasBounds.maxX - atlasBounds.minX), (canvas.clientHeight - 60) / (atlasBounds.maxZ - atlasBounds.minZ)));
    draw(); scheduleAtlas();
  }
  function draw() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    if (fitPreview && preview) {
      center = { x: preview.x, z: preview.z };
      scale = Math.min(width - 36, height - 36) / preview.size;
      fitPreview = false;
    }
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); ctx.scale(ratio, ratio);
    const style = getComputedStyle(document.documentElement), color = name => style.getPropertyValue(name).trim();
    ctx.fillStyle = color('--bg') || '#101211'; ctx.fillRect(0, 0, width, height);
    const target = visible().find(p => p.uuid === follow);
    if (target) center = { x: target.position.x, z: target.position.z };
    const px = x => width / 2 + (x - center.x) * scale, pz = z => height / 2 + (z - center.z) * scale;
    ctx.imageSmoothingEnabled = false;
    let terrainCount = 0;
    if (preview && preview.worlds[0].name === world) {
      const { image, x, z, size } = preview;
      ctx.drawImage(image, px(Math.round(x-size/2)), pz(Math.round(z-size/2)), size*scale, size*scale);
      terrainCount++;
    }
    for (const tile of regions.values()) {
      if (tile.world !== world) continue;
      terrainCount++;
      ctx.drawImage(tile.image, px(tile.x), pz(tile.z), 512 * scale, 512 * scale);
    }
    for (const tile of tiles.values()) {
      if (tile.world !== world) continue;
      terrainCount++;
      const x = px(tile.x), z = pz(tile.z), size = 16 * scale;
      if (x + size < 0 || z + size < 0 || x > width || z > height) continue;
      ctx.drawImage(tile.image, x, z, size, size);
    }
    document.querySelector('.map-caption').textContent = `N ↑ · X east / Z south · ${terrainCount ? 'Saved terrain · nearby players refresh live' : 'Importing saved terrain · never-visited areas stay blank'}`;
    const step = 2 ** Math.ceil(Math.log2(90 / scale));
    ctx.font = '11px monospace'; ctx.lineWidth = 1;
    for (let axis = 0; axis < 2; axis++) {
      const size = axis ? height : width, origin = axis ? center.z : center.x;
      for (let v = Math.ceil((origin - size / 2 / scale) / step) * step; v <= origin + size / 2 / scale; v += step) {
        const at = axis ? pz(v) : px(v); ctx.strokeStyle = color('--border'); ctx.globalAlpha = terrainCount ? .35 : 1; ctx.beginPath();
        ctx.moveTo(axis ? 0 : at, axis ? at : 0); ctx.lineTo(axis ? width : at, axis ? at : height); ctx.stroke();
        ctx.globalAlpha = 1; ctx.fillStyle = color('--muted'); ctx.fillText(String(v), axis ? 6 : at + 4, axis ? at - 5 : 16);
      }
    }
    for (const player of visible()) {
      const x = px(player.position.x), y = pz(player.position.z);
      ctx.fillStyle = player.uuid === follow ? '#ffd477' : '#83dca4'; ctx.strokeStyle = '#101211'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      const yaw = player.position.yaw * Math.PI / 180;
      ctx.strokeStyle = '#83dca4'; ctx.beginPath(); ctx.moveTo(x - Math.sin(yaw) * 10, y + Math.cos(yaw) * 10); ctx.lineTo(x - Math.sin(yaw) * 19, y + Math.cos(yaw) * 19); ctx.stroke();
      ctx.font = 'bold 12px sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = '#101211'; ctx.strokeText(player.name, x + 12, y + 4); ctx.fillStyle = '#effff3'; ctx.fillText(player.name, x + 12, y + 4);
    }
    $('map-status').textContent = !data.available ? data.reason : !located().length ? (data.players.length ? 'Position data unavailable. Restart the server to load the updated bridge.' : 'No players online.') : `${visible().length} players in ${world} · ${Math.round(100 / scale).toLocaleString()} blocks per 100 px`;
  }
  function render(next) {
    data = next;
    if (data.mapScope && data.mapScope !== scope) {
      preview = null; fitPreview = false; loadPreview(data.mapScope);
      atlasGeneration++; regions.clear(); tiles.clear(); atlasWorlds = []; atlasBounds = null; world = ''; scope = data.mapScope; scheduleAtlas();
    }
    if (data.mapScope && scope === null) scope = data.mapScope;
    updateTerrain();
    const worlds = [...new Set([...located().map(p => p.position.world), ...atlasWorlds.map(w => w.name), ...[...tiles.values()].map(t => t.world)])].sort(), oldWorld = world;
    if (!worlds.includes(world)) world = worlds[0] || '';
    if (!visible().some(p => p.uuid === follow)) follow = null;
    $('map-world').replaceChildren(...worlds.map(name => { const option = document.createElement('option'); option.value = name; option.textContent = name; return option; }));
    $('map-world').value = world; $('map-world').disabled = !worlds.length;
    $('map-players').replaceChildren(...visible().map(player => {
      const button = document.createElement('button'), label = document.createElement('strong'), coordinates = document.createElement('span');
      button.type = 'button'; button.setAttribute('aria-pressed', String(player.uuid === follow)); label.textContent = player.name;
      coordinates.textContent = `X ${Math.floor(player.position.x)} · Y ${Math.floor(player.position.y)} · Z ${Math.floor(player.position.z)}`;
      button.append(label, coordinates); button.addEventListener('click', () => { follow = player.uuid; render(data); }); return button;
    }));
    if (world !== oldWorld) { atlasGeneration++; fit(); scheduleAtlas(); } else draw();
  }
  $('map-world').addEventListener('change', () => { world = $('map-world').value; atlasBounds = null; atlasGeneration++; fit(); render(data); scheduleAtlas(); });
  $('map-fit').addEventListener('click', () => { fit(); render(data); scheduleAtlas(); });
  $('map-fit-terrain').addEventListener('click', fitTerrain);
  const zoom = factor => { scale = Math.max(.000001, Math.min(16, scale * factor)); draw(); scheduleAtlas(); };
  $('map-in').addEventListener('click', () => zoom(2)); $('map-out').addEventListener('click', () => zoom(.5));
  canvas.addEventListener('wheel', event => { event.preventDefault(); zoom(event.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
  canvas.addEventListener('pointerdown', event => { drag = { x: event.clientX, y: event.clientY, ...{ centerX: center.x, centerZ: center.z } }; follow = null; canvas.setPointerCapture(event.pointerId); render(data); });
  canvas.addEventListener('pointermove', event => { if (!drag) return; center = { x: drag.centerX - (event.clientX - drag.x) / scale, z: drag.centerZ - (event.clientY - drag.y) / scale }; draw(); });
  canvas.addEventListener('pointerup', () => { drag = null; scheduleAtlas(); }); canvas.addEventListener('pointercancel', () => { drag = null; });
  window.addEventListener('players-update', event => render(event.detail));
  new ResizeObserver(() => { draw(); scheduleAtlas(); }).observe(canvas);
  new MutationObserver(() => { if (!$('view-map').hidden) scheduleAtlas(); }).observe($('view-map'), { attributes: true, attributeFilter: ['hidden'] });
  setInterval(refreshAtlas, 2000);
  new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
  window.serverMap = { render, refreshAtlas };
})();
