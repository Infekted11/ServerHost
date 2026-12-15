(function () {
  const cards = new Map(); let latest = null, pending = false;
  const $ = id => document.getElementById(id);
  function frontSkin(canvas, image, slim) {
    if (image.width !== 64 || ![32, 64].includes(image.height)) throw new Error('Unsupported skin texture.');
    canvas.width = 128; canvas.height = 256;
    const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false; ctx.scale(8, 8);
    const modern = image.height === 64, arm = slim && modern ? 3 : 4;
    const draw = (sx, sy, w, h, dx, dy, mirror = false) => {
      if (mirror) { ctx.save(); ctx.translate(dx + w, dy); ctx.scale(-1, 1); ctx.drawImage(image, sx, sy, w, h, 0, 0, w, h); ctx.restore(); }
      else ctx.drawImage(image, sx, sy, w, h, dx, dy, w, h);
    };
    draw(8, 8, 8, 8, 4, 0); draw(20, 20, 8, 12, 4, 8);
    draw(44, 20, arm, 12, 4 - arm, 8); draw(modern ? 36 : 44, modern ? 52 : 20, arm, 12, 12, 8, !modern);
    draw(4, 20, 4, 12, 4, 20); draw(modern ? 20 : 4, modern ? 52 : 20, 4, 12, 8, 20, !modern);
    draw(40, 8, 8, 8, 4, 0);
    if (modern) { draw(20, 36, 8, 12, 4, 8); draw(44, 36, arm, 12, 4 - arm, 8); draw(52, 52, arm, 12, 12, 8); draw(4, 36, 4, 12, 4, 20); draw(4, 52, 4, 12, 8, 20); }
  }
  async function loadSkin(card, player) {
    try {
      const response = await window.host.playerSkin(player.uuid);
      if (!response.ok || !response.value) throw new Error('No texture available');
      const image = new Image(); image.src = response.value; await image.decode();
      frontSkin(card.canvas, image, player.slim); card.canvas.hidden = false; card.fallback.hidden = true; card.skinStatus.textContent = 'Front view';
    } catch { card.skinStatus.textContent = 'Skin unavailable'; }
  }
  function makeCard(player) {
    const element = document.createElement('article'); element.className = 'player-card'; element.dataset.uuid = player.uuid;
    const visual = document.createElement('div'); visual.className = 'player-visual';
    const canvas = document.createElement('canvas'); canvas.hidden = true; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', player.name + ' skin, front view');
    const fallback = document.createElement('div'); fallback.className = 'player-silhouette'; fallback.append(window.hostIcons.svg('user'));
    const name = document.createElement('h3'); name.textContent = player.name;
    const skinStatus = document.createElement('p'); skinStatus.className = 'player-skin-status'; skinStatus.textContent = 'Loading skin…';
    const ping = document.createElement('span'); ping.className = 'player-ping';
    visual.append(fallback, canvas); element.append(visual, name, ping, skinStatus);
    const card = { element, canvas, fallback, skinStatus, ping, signature: player.name + '|' + player.skinUrl + '|' + player.slim }; loadSkin(card, player); return card;
  }
  function render(data) {
    latest = data;
    window.dispatchEvent(new CustomEvent('players-update', { detail: data }));
    $('player-online').textContent = data.online === null ? '—' : data.online;
    $('player-max').textContent = data.max;
    $('player-count-button').title = data.available ? `${data.online} of ${data.max} players online. View players.` : data.reason;
    $('player-count-button').setAttribute('aria-label', data.available ? `${data.online} of ${data.max} players online. View players.` : `View players. ${data.reason}`);
    if (!$('players-dialog').open) return;
    $('players-summary').textContent = data.available ? `${data.online} online · ${data.max} player slots` : 'Player statistics';
    $('players-message').textContent = !data.available ? data.reason : data.online === 0 ? 'No players online. Players appear here when they join.' : '';
    $('players-message').hidden = !$('players-message').textContent;
    const ids = new Set(data.players.map(player => player.uuid));
    for (const [uuid, card] of cards) if (!ids.has(uuid)) { card.element.remove(); cards.delete(uuid); }
    for (const player of data.players) {
      let card = cards.get(player.uuid);
      const signature = player.name + '|' + player.skinUrl + '|' + player.slim;
      if (!card || card.signature !== signature) { card?.element.remove(); card = makeCard(player); cards.set(player.uuid, card); }
      card.ping.replaceChildren(window.hostIcons.svg('signal'), document.createTextNode(player.ping === null ? 'Ping unavailable' : `${player.ping} ms`));
      card.ping.title = 'Latency reported by the Minecraft server'; $('players-list').append(card.element);
    }
  }
  async function refresh() {
    if (pending) return; pending = true;
    try { const response = await window.host.players(); if (!response.ok) throw new Error(response.error); render(response.value); }
    catch { render({ available: false, online: null, max: latest?.max ?? '—', players: [], reason: 'Player statistics are temporarily unavailable.' }); }
    finally { pending = false; }
  }
  $('player-count-button').addEventListener('click', () => { $('players-dialog').showModal(); if (latest) render(latest); refresh(); });
  $('players-close').addEventListener('click', () => $('players-dialog').close());
  $('players-refresh').addEventListener('click', refresh);
  $('players-dialog').addEventListener('click', event => { const bounds = $('players-dialog').getBoundingClientRect(); if (event.target === $('players-dialog') && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) $('players-dialog').close(); });
  window.playerView = { refresh, render, frontSkin }; refresh(); setInterval(refresh, 2000);
})();

