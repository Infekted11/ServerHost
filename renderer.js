const $ = id => document.getElementById(id);
const keys = ['serverDirectory', 'jarPath', 'javaPath', 'logDirectory', 'memory'];
let state, dirty = false, lineCount = 0;
function notice(text, error = false) { $('notice-text').textContent = text; $('notice').className = 'notice' + (error ? ' error' : ''); $('notice').hidden = !text; }
async function call(method, ...args) { const result = await window.host[method](...args); if (!result.ok) throw new Error(result.error); return result.value; }
function showError(error) { notice(error.message, true); }
$('notice-dismiss').addEventListener('click', () => notice(''));
function configValues() { return Object.fromEntries(keys.map(key => [key, $(key).value])); }
function paint(next, loadConfig = false) {
  state = { ...state, ...next };
  if (loadConfig) { for (const key of keys) $(key).value = state.config[key]; dirty = false; window.serverIconView?.refresh(); }
  const active = state.status !== 'stopped';
  const labels = { stopped: 'Offline', starting: 'Starting', running: 'Online', stopping: 'Stopping' };
  $('status').textContent = labels[state.status]; $('status-dot').style.background = state.status === 'running' ? 'var(--green)' : active ? '#e4c276' : '#707a70';
  const loading = state.status === 'starting' || state.status === 'stopping';
  const controlLabel = state.status === 'starting' ? 'Starting server. Click to stop.' : state.status === 'stopping' ? 'Stopping server' : active ? 'Stop server' : 'Start server';
  $('toggle').replaceChildren(window.hostIcons.svg(loading ? 'loader' : active ? 'stop' : 'play'));
  $('toggle').setAttribute('aria-label', controlLabel); $('toggle').title = controlLabel; $('toggle').setAttribute('aria-busy', String(loading));
  $('toggle').className = 'primary server-toggle' + (loading ? ' loading' : active ? ' stop' : ''); $('toggle').disabled = state.status === 'stopping';
  $('memory-stat').textContent = state.config.memory;
  for (const key of keys) $(key).disabled = active;
  document.querySelectorAll('[data-pick]').forEach(button => button.disabled = active);
  $('save').disabled = active || !dirty;
  $('save-hint').textContent = active ? 'Stop the server to edit configuration.' : dirty ? 'You have unsaved changes.' : 'Configuration saved. Ready for the next start.';
  $('command').disabled = state.status !== 'running'; $('send-command').disabled = state.status !== 'running';
  $('console-caption').textContent = state.status === 'running' ? 'Connected to the server process.' : state.status === 'starting' ? 'Waiting for Paper to finish loading…' : state.status === 'stopping' ? 'Waiting for the world to save…' : 'Ready when you are.';
  updateSettingsState(active);
  paintJoinAddress();
  window.playerView?.refresh();
  window.resourceView?.refresh();
  uptime();
}
function uptime() { const seconds = state?.startedAt ? Math.floor((Date.now() - state.startedAt) / 1000) : null; $('uptime').textContent = seconds === null ? '—' : [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(v => String(v).padStart(2, '0')).join(':'); }
function append(entry) {
  $('empty')?.remove();
  const row = document.createElement('div'); row.className = 'log-line ' + entry.type;
  if (entry.type === 'server') {
    const level = String(entry.text).match(/\b(WARN(?:ING)?|ERROR|FATAL|SEVERE|DEBUG|TRACE|INFO)\b(?=\s*[:\]])/i)?.[1]?.toUpperCase();
    if (level) row.classList.add(['ERROR', 'FATAL', 'SEVERE'].includes(level) ? 'level-error' : level.startsWith('WARN') ? 'level-warn' : ['DEBUG', 'TRACE'].includes(level) ? 'level-debug' : 'level-info');
  }
  const time = document.createElement('span'); time.className = 'log-time'; time.textContent = new Date(entry.time).toLocaleTimeString('en-GB');
  const text = document.createElement('span'); text.className = 'log-text'; text.textContent = entry.text;
  row.append(time, text); $('logs').append(row); lineCount++;
  while ($('logs').children.length > 3000) $('logs').firstChild.remove();
  $('line-count').textContent = `${Math.min(lineCount, 3000)} lines`;
  if ($('follow').checked) $('logs').scrollTop = $('logs').scrollHeight;
  if (/eula\.txt|agree to the EULA/i.test(entry.text)) notice('Paper needs the Minecraft EULA accepted before its first start. Review https://aka.ms/MinecraftEULA, then set eula=true in the server folder’s eula.txt and start again.');
}
$('settings').addEventListener('input', event => { if (event.target.id === 'serverDirectory') { $('jarPath').value = ''; $('logDirectory').value = ''; $('javaPath').value = ''; } dirty = true; paint(state); });
$('settings').addEventListener('submit', async event => { event.preventDefault(); try { paint(await call('save', configValues()), true); await refreshPlugins(); notice('Configuration saved.'); } catch (error) { showError(error); } });
for (const button of document.querySelectorAll('[data-pick]')) button.addEventListener('click', async () => { try { const value = await call('pick', button.dataset.pick); if (value) { $(button.dataset.pick).value = value; $(button.dataset.pick).dispatchEvent(new Event('input', { bubbles: true })); } } catch (error) { showError(error); } });
$('toggle').addEventListener('click', async () => {
  $('toggle').disabled = true;
  try { notice(''); if (state.status === 'stopped') { if (dirty) paint(await call('save', configValues()), true); paint(await call('start')); } else paint(await call('stop')); } catch (error) { showError(error); } finally { paint(state); }
});
$('open-server').addEventListener('click', () => call('reveal', 'serverDirectory').catch(showError));
$('open-logs').addEventListener('click', () => call('reveal', 'logDirectory').catch(showError));
$('clear').addEventListener('click', () => { $('logs').replaceChildren(); lineCount = 0; $('line-count').textContent = '0 lines'; });
$('follow').addEventListener('change', () => { if ($('follow').checked) $('logs').scrollTop = $('logs').scrollHeight; });
const commandHistory = []; let historyIndex = 0, commandDraft = '';
$('command').addEventListener('keydown', event => {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || !commandHistory.length) return;
  event.preventDefault();
  if (historyIndex === commandHistory.length) commandDraft = $('command').value;
  historyIndex = Math.max(0, Math.min(commandHistory.length, historyIndex + (event.key === 'ArrowUp' ? -1 : 1)));
  $('command').value = historyIndex === commandHistory.length ? commandDraft : commandHistory[historyIndex];
  $('command').setSelectionRange($('command').value.length, $('command').value.length);
});
$('command-form').addEventListener('submit', async event => {
  event.preventDefault(); const command = $('command').value;
  try {
    await call('command', command);
    if (command.trim() && commandHistory.at(-1) !== command) commandHistory.push(command);
    if (commandHistory.length > 200) commandHistory.shift();
    historyIndex = commandHistory.length; commandDraft = ''; $('command').value = '';
  } catch (error) { showError(error); }
});
window.host.onLog(append); window.host.onState(next => paint(next));
call('snapshot').then(next => { paint(next, true); next.lines.forEach(append); refreshPlugins(); }).catch(showError);
setInterval(uptime, 1000);

let propertiesEditor = null;
let currentView = 'console', currentDirectory = '', selectedFile = null, fileDirty = false, activePlugin = null, pluginList = [], forwardingState = null, networkConfig = null, playitState = null;
function updateSettingsState(active) {
  for (const id of ['server-port', 'external-port', 'bind-address', 'auto-forward', 'network-save']) $(id).disabled = active;
  $('auto-forward').disabled = active || Boolean(playitState?.enabled);
  $('forward-retry').disabled = Boolean(playitState?.enabled) || state?.status !== 'running' || !networkConfig?.autoForward || ['connecting', 'removing'].includes(forwardingState?.status);
  $('file-editor').readOnly = active;
  propertiesEditor?.setDisabled(active);
  $('plugin-initialize').disabled = active;
  $('plugins-add').disabled = active;
  $('plugins-add').title = active ? 'Stop the server to add plugins' : 'Add plugin JAR';
  $('file-save').disabled = active || !fileDirty || !selectedFile?.editable;
}
function leaveFile() { if (fileDirty && !window.confirm('Discard unsaved file changes?')) return false; fileDirty = false; return true; }
async function switchView(view) {
  if (currentView === 'directory' && view !== 'directory' && !leaveFile()) return;
  currentView = view;
  for (const name of ['console', 'directory', 'preferences', 'automations', 'map']) $('view-' + name).hidden = name !== view;
  document.querySelectorAll('[data-view]').forEach(button => { button.classList.toggle('active', button.dataset.view === view); button.setAttribute('aria-pressed', String(button.dataset.view === view)); });
  if (view !== 'directory') document.querySelectorAll('.plugin-button').forEach(button => button.classList.remove('active'));
  try { if (view === 'preferences') await loadNetwork(); } catch (error) { showError(error); }
}
for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', async () => {
  if (button.dataset.view === 'directory') {
    if (!leaveFile()) return;
    exitPluginView(); await switchView('directory'); loadDirectory('').catch(showError);
  } else switchView(button.dataset.view);
});
function applyTheme(appearance) {
  $('console-colors').checked = appearance.consoleColors !== false;
  $('logs').classList.toggle('fixed-colors', $('console-colors').checked);
  const { variables, light } = window.hostTheme.palette(appearance);
  for (const [key, value] of Object.entries(variables)) document.documentElement.style.setProperty(key, value);
  document.documentElement.style.colorScheme = light ? 'light' : 'dark';
  $('accent-color').value = appearance.accent; $('accent-hex').textContent = appearance.accent; $('brightness').value = appearance.brightness; $('brightness-value').textContent = appearance.brightness + '%';
}
function themeValues() { return { accent: $('accent-color').value, brightness: Number($('brightness').value), consoleColors: $('console-colors').checked }; }
$('console-colors').addEventListener('change', async () => {
  const enabled = $('console-colors').checked;
  $('logs').classList.toggle('fixed-colors', enabled);
  $('console-colors').disabled = true;
  try { await call('saveAppearance', themeValues()); }
  catch (error) { $('console-colors').checked = !enabled; $('logs').classList.toggle('fixed-colors', !enabled); showError(error); }
  finally { $('console-colors').disabled = false; }
});
$('accent-color').addEventListener('input', () => applyTheme(themeValues()));
$('brightness').addEventListener('input', () => applyTheme(themeValues()));
for (const button of document.querySelectorAll('[data-color]')) { button.style.setProperty('--swatch', button.dataset.color); button.addEventListener('click', () => applyTheme({ ...themeValues(), accent: button.dataset.color })); }
for (const button of document.querySelectorAll('[data-brightness]')) button.addEventListener('click', () => applyTheme({ ...themeValues(), brightness: Number(button.dataset.brightness) }));
$('appearance-form').addEventListener('submit', async event => { event.preventDefault(); try { applyTheme(await call('saveAppearance', themeValues())); notice('Appearance saved.'); } catch (error) { showError(error); } });
$('appearance-reset').addEventListener('click', async () => { try { applyTheme(await call('saveAppearance', { accent: '#c5ed9b', brightness: 12 })); notice('Appearance reset.'); } catch (error) { showError(error); } });
call('appearance').then(applyTheme).catch(showError);
function paintForwarding(next) {
  forwardingState = next; $('forward-status').textContent = next.message; $('join-address').textContent = next.address || '';
  paintJoinAddress();
  updateSettingsState(state?.status !== 'stopped');
}
function joinAddress() {
  if (state?.status !== 'running') return '';
  if (playitState?.enabled) return playitState.status === 'active' ? playitState.address : '';
  return forwardingState?.status === 'active' ? forwardingState.address : '';
}
function paintJoinAddress() {
  const address = joinAddress();
  $('header-server-address').textContent = address || 'On this computer';
  $('header-server-address').title = address ? playitState?.enabled ? 'Playit server address. Share this with your friends.' : 'Server join address. Router forwarding is active; internet reachability is not verified.' : '';
  $('copy-address').disabled = !address;
}
let selectedPlayitAgent = null, playitAgentDirectory = '', playitAgentRequest = 0;
function paintPlayit(next) {
  if (!next) return;
  const newlyConnected = next.status === 'active' && playitState?.status !== 'active';
  playitState = next;
  $('playit-status').textContent = next.message;
  $('playit-address').textContent = next.address || '';
  $('playit-connect').disabled = ['installing', 'connecting', 'linking'].includes(next.status);
  $('playit-connect').textContent = next.enabled ? 'Reconnect Playit' : 'Connect Playit';
  $('playit-disconnect').disabled = !next.enabled;
  $('playit-open').hidden = !(next.claimUrl || next.dashboardUrl);
  $('playit-open').textContent = next.claimUrl ? 'Approve in Playit' : 'Manage Playit tunnel';
  const savedCard = document.querySelector('input[name="playit-agent"][value="saved"]')?.closest('label');
  if (savedCard) savedCard.querySelector('.playit-agent-detail').textContent = next.status === 'active' ? 'Connected' : 'Available to connect';
  paintJoinAddress(); updateSettingsState(state?.status !== 'stopped');
  if (newlyConnected) loadPlayitAgents(true).catch(showError);
}
async function loadNetwork(preferSaved = false) {
  networkConfig = await call('network');
  $('server-port').value = networkConfig.serverPort; $('external-port').value = networkConfig.externalPort; $('bind-address').value = networkConfig.bindAddress; $('auto-forward').checked = networkConfig.autoForward;
  $('lan-addresses').textContent = networkConfig.addresses.map(item => `${item.name} · ${item.address}:${networkConfig.serverPort}`).join('  /  ') || 'No LAN IPv4 address is available.';
  paintForwarding(networkConfig.forwarding);
  paintPlayit(networkConfig.playit);
  $('playit-target').textContent = `Local address: ${networkConfig.bindAddress || '127.0.0.1'}:${networkConfig.serverPort}`;
  await loadPlayitAgents(preferSaved);
}
async function loadPlayitAgents(preferSaved = false) {
  const request = ++playitAgentRequest;
  const directory = networkConfig?.serverDirectory;
  const agents = await call('playitAgents');
  if (request !== playitAgentRequest || directory !== networkConfig?.serverDirectory) return;
  if (directory !== playitAgentDirectory) selectedPlayitAgent = null;
  playitAgentDirectory = directory;
  const hasSaved = agents.some(agent => agent.id === 'saved');
  if ((preferSaved && hasSaved) || selectedPlayitAgent === null || (selectedPlayitAgent !== 'new' && !agents.some(agent => agent.id === selectedPlayitAgent))) selectedPlayitAgent = hasSaved ? 'saved' : 'new';
  const cards = [{ id: 'new', label: 'New agent' }, ...agents].map(agent => {
    const card = document.createElement('label'); card.className = 'playit-agent-card';
    const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'playit-agent'; radio.value = agent.id; radio.checked = agent.id === selectedPlayitAgent;
    radio.addEventListener('change', () => { selectedPlayitAgent = agent.id; });
    const mark = document.createElement('span'); mark.className = 'playit-agent-mark'; mark.textContent = agent.id === 'new' ? '+' : '↗'; mark.setAttribute('aria-hidden', 'true');
    const title = document.createElement('strong'); title.textContent = agent.label;
    const detail = document.createElement('span'); detail.className = 'playit-agent-detail'; detail.textContent = agent.id === 'new' ? 'Link a new Playit agent' : agent.id === 'saved' && playitState?.status === 'active' ? 'Connected' : 'Available to connect';
    card.append(radio, mark, title, detail);
    if (agent.path) { const location = document.createElement('span'); location.className = 'playit-agent-path'; location.textContent = agent.path; location.title = agent.path; card.append(location); }
    return card;
  });
  $('playit-agents').replaceChildren(...cards);
  $('playit-agents-hint').textContent = agents.length ? 'Choose a detected agent or create a new one. Stop any other running copy before connecting.' : 'No existing agents found in standard locations. Create a new agent or browse for a credential file.';
}
$('playit-refresh').addEventListener('click', () => loadPlayitAgents().catch(showError));
$('network-form').addEventListener('submit', async event => {
  event.preventDefault(); $('network-save').disabled = true;
  try { networkConfig = await call('saveNetwork', { serverPort: Number($('server-port').value), externalPort: Number($('external-port').value), bindAddress: $('bind-address').value, autoForward: $('auto-forward').checked }); paintForwarding(networkConfig.forwarding); notice('Network settings saved. They apply on the next server start.'); await loadNetwork(); }
  catch (error) { showError(error); } finally { updateSettingsState(state.status !== 'stopped'); }
});
$('forward-retry').addEventListener('click', async () => { $('forward-retry').disabled = true; try { paintForwarding(await call('retryForwarding')); } catch (error) { showError(error); } finally { updateSettingsState(state.status !== 'stopped'); } });
$('copy-address').addEventListener('click', async () => { try { await navigator.clipboard.writeText(joinAddress()); notice('Join address copied.'); } catch (error) { showError(error); } });
$('playit-connect').addEventListener('click', async () => {
  $('playit-connect').disabled = true;
  try { paintPlayit(await call('connectPlayit', selectedPlayitAgent || 'new')); await loadNetwork(true); }
  catch (error) { showError(error); $('playit-connect').disabled = false; }
});
$('playit-disconnect').addEventListener('click', async () => { try { paintPlayit(await call('disconnectPlayit')); await loadNetwork(); } catch (error) { showError(error); } });
$('playit-import').addEventListener('click', async () => {
  $('playit-import').disabled = true;
  try { paintPlayit(await call('importPlayit')); await loadNetwork(true); }
  catch (error) { showError(error); }
  finally { $('playit-import').disabled = false; }
});
$('playit-open').addEventListener('click', () => call('openPlayit').catch(showError));
window.host.onPlayit(paintPlayit);
window.host.onNetwork(paintForwarding);
loadNetwork().catch(showError);
function clearPreview() { propertiesEditor = null; $('server-properties-editor').hidden = true; $('server-properties-editor').replaceChildren(); selectedFile = null; fileDirty = false; $('file-editor').hidden = true; $('file-save').disabled = true; $('preview-name').textContent = 'File preview'; $('preview-hint').textContent = 'Select a text or configuration file to view and edit it.'; }
function formatSize(bytes) { return bytes < 1024 ? bytes + ' B' : bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB'; }
let directoryEntries = [], explorerRoot = '', directoryRequest = 0;
let explorerMode = 'list';
try { explorerMode = localStorage.getItem('explorer-view') === 'icons' ? 'icons' : 'list'; } catch {}
const expandedFolders = new Set(), folderChildren = new Map(), loadingFolders = new Set();
function exitPluginView() {
  activePlugin = null; $('plugin-initialize').hidden = true;
  document.querySelectorAll('.plugin-button').forEach(button => button.classList.remove('active'));
}
function fileDetails(entry) {
  if (entry.link) return { icon: 'link', label: 'Link' };
  if (entry.directory) return { icon: 'folder', label: 'Folder' };
  const ext = entry.name.includes('.') ? entry.name.split('.').at(-1).toLowerCase() : '';
  if (['yml', 'yaml', 'properties', 'toml', 'conf', 'cfg'].includes(ext)) return { icon: 'configFile', label: ext.toUpperCase() };
  if (['json', 'xml', 'js', 'cjs', 'mjs', 'ts', 'java', 'py', 'sh', 'command'].includes(ext)) return { icon: 'codeFile', label: ext.toUpperCase() };
  if (['jar', 'zip', 'gz', 'tar', '7z'].includes(ext)) return { icon: 'archive', label: ext.toUpperCase() };
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return { icon: 'imageFile', label: ext.toUpperCase() };
  if (['mca', 'mcr', 'dat', 'db', 'sqlite'].includes(ext)) return { icon: 'database', label: ext.toUpperCase() };
  if (ext === 'log') return { icon: 'logFile', label: 'LOG' };
  if (['txt', 'md', 'csv'].includes(ext)) return { icon: 'textFile', label: ext.toUpperCase() };
  return { icon: 'file', label: ext ? ext.toUpperCase() : 'File' };
}
function setExplorerMode(mode) {
  explorerMode = mode;
  try { localStorage.setItem('explorer-view', mode); } catch {}
  $('view-directory').classList.toggle('icon-mode', mode === 'icons');
  $('explorer-list').setAttribute('aria-pressed', String(mode === 'list'));
  $('explorer-icons').setAttribute('aria-pressed', String(mode === 'icons'));
  $('file-table-head').hidden = mode === 'icons';
  renderFilteredEntries();
}
function renderEntries(entries) { directoryEntries = entries; renderFilteredEntries(); }
function renderFilteredEntries() {
  const query = $('directory-search').value.trim().toLocaleLowerCase();
  $('directory-search-clear').hidden = !$('directory-search').value;
  const focused = document.activeElement?.classList.contains('file-entry') ? document.activeElement.dataset.path : null;
  $('file-entries').replaceChildren();
  const matches = entry => (activePlugin ? entry.path : entry.name).toLocaleLowerCase().includes(query);
  const visible = entry => !query || matches(entry) || (explorerMode === 'list' && expandedFolders.has(entry.path) && (folderChildren.get(entry.path) || []).some(visible));
  function draw(entries, parent, depth = 0, showAll = false) {
    for (const entry of entries.filter(entry => showAll || visible(entry))) {
      const details = fileDetails(entry), expanded = expandedFolders.has(entry.path);
      const button = document.createElement('button'); button.className = 'file-entry'; button.title = entry.path; button.dataset.path = entry.path; button.dataset.kind = details.icon;
      if (selectedFile?.path === entry.path) button.classList.add('selected');
      if (explorerMode === 'list') {
        button.style.setProperty('--depth', depth);
        const disclosure = document.createElement('span'); disclosure.className = 'folder-chevron';
        if (entry.directory && !entry.link) { disclosure.append(window.hostIcons.svg('chevronDown')); disclosure.classList.toggle('expanded', expanded); button.setAttribute('aria-expanded', String(expanded)); }
        button.append(disclosure);
      }
      const name = document.createElement('span'); name.className = 'filename';
      const text = document.createElement('span'); text.className = 'entry-name'; text.textContent = activePlugin ? entry.path.replace(activePlugin.folder + '/', '') : entry.name;
      name.append(window.hostIcons.svg(details.icon), text);
      const size = document.createElement('span'); size.className = 'file-size'; size.textContent = explorerMode === 'icons' ? details.label : entry.directory ? '' : entry.size === undefined ? details.label : formatSize(entry.size);
      button.append(name, size);
      button.addEventListener('click', async () => {
        try {
          if (entry.link) throw new Error('Open symlinks in Finder. The editor stays within the server folder.');
          if (entry.directory && explorerMode === 'list') { await toggleFolder(entry.path); return; }
          if (!leaveFile()) return;
          if (entry.directory) { await loadDirectory(entry.path); return; }
          await openExplorerFile(entry);
        } catch (error) { showError(error); }
      });
      button.addEventListener('keydown', event => {
        if (explorerMode !== 'list' || !entry.directory || entry.link) return;
        if (event.key === 'ArrowRight' && !expandedFolders.has(entry.path) || event.key === 'ArrowLeft' && expandedFolders.has(entry.path)) { event.preventDefault(); toggleFolder(entry.path).catch(showError); }
      });
      parent.append(button);
      if (explorerMode === 'list' && entry.directory && expanded) {
        const group = document.createElement('div'); group.className = 'tree-children'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', entry.name + ' contents');
        const children = folderChildren.get(entry.path);
        if (loadingFolders.has(entry.path) || !children || children.length === 0) {
          const hint = document.createElement('p'); hint.className = 'tree-notice'; hint.style.setProperty('--depth', depth + 1); hint.textContent = loadingFolders.has(entry.path) ? 'Loading…' : 'Empty folder'; group.append(hint);
        } else draw(children, group, depth + 1, showAll || Boolean(query && matches(entry)));
        parent.append(group);
      }
    }
  }
  draw(directoryEntries, $('file-entries'));
  if (!$('file-entries').children.length) {
    const empty = document.createElement('p'); empty.className = 'file-empty'; empty.textContent = query ? 'No files or folders match your search.' : activePlugin ? 'No configuration files yet. This plugin may generate them on its first server start, or may not use configuration files.' : 'This folder is empty.'; $('file-entries').append(empty);
  }
  if (focused) [...document.querySelectorAll('.file-entry')].find(button => button.dataset.path === focused)?.focus({ preventScroll: true });
}
async function toggleFolder(relative) {
  if (loadingFolders.has(relative)) return;
  if (expandedFolders.has(relative)) { expandedFolders.delete(relative); renderFilteredEntries(); return; }
  expandedFolders.add(relative);
  if (!folderChildren.has(relative)) {
    const root = explorerRoot; loadingFolders.add(relative); renderFilteredEntries();
    try { const result = await call('listFiles', relative); if (root === explorerRoot) folderChildren.set(relative, result.entries); }
    catch (error) { expandedFolders.delete(relative); throw error; }
    finally { loadingFolders.delete(relative); }
  }
  renderFilteredEntries();
}
async function openExplorerFile(entry) {
  selectedFile = await call('readFile', entry.path); fileDirty = false;
  const dedicated = selectedFile.editable && selectedFile.path.replace(/\\/g, '/') === 'server.properties';
  $('server-properties-editor').hidden = !dedicated;
  propertiesEditor = dedicated ? window.serverProperties.mount($('server-properties-editor'), selectedFile.text, () => { fileDirty = true; updateSettingsState(state.status !== 'stopped'); }) : null;
  $('preview-name').textContent = entry.name; $('file-editor').hidden = dedicated || !selectedFile.editable; $('file-editor').value = selectedFile.text || '';
  $('preview-hint').textContent = selectedFile.editable ? (state.status !== 'stopped' ? 'Stop the server to edit this file.' : (dedicated ? 'Edit server settings below. Save creates a backup; restart the server to apply changes.' : 'Save creates a .server-host.bak backup. Changes apply when the plugin reloads or the server restarts.')) : selectedFile.reason;
  document.querySelectorAll('.file-entry').forEach(button => button.classList.toggle('selected', button.dataset.path === entry.path));
  updateSettingsState(state.status !== 'stopped');
}
async function loadDirectory(relative) {
  const request = ++directoryRequest, result = await call('listFiles', relative);
  if (request !== directoryRequest) return;
  if (result.root !== explorerRoot) { folderChildren.clear(); expandedFolders.clear(); explorerRoot = result.root; }
  if (relative !== currentDirectory) $('directory-search').value = '';
  currentDirectory = result.path; folderChildren.set(relative, result.entries); clearPreview();
  $('directory-root').textContent = activePlugin ? `${activePlugin.name}${activePlugin.version ? ' · ' + activePlugin.version : ''}` : result.root;
  $('folder-new').disabled = Boolean(activePlugin); $('folder-up').disabled = !relative;
  $('folder-up').title = relative ? 'Back to parent folder' : 'Already in server directory';
  $('breadcrumbs').replaceChildren();
  const parts = relative ? relative.split('/') : [];
  for (let i = -1; i < parts.length; i++) {
    const button = document.createElement('button'); button.textContent = i === -1 ? result.root.split('/').at(-1) : parts[i]; const target = parts.slice(0, i + 1).join('/');
    button.addEventListener('click', () => { if (!leaveFile()) return; exitPluginView(); loadDirectory(target).catch(showError); }); $('breadcrumbs').append(button);
    if (i < parts.length - 1) { const separator = window.hostIcons.svg('chevron'); separator.classList.add('breadcrumb-chevron'); $('breadcrumbs').append(separator); }
  }
  renderEntries(activePlugin ? activePlugin.configs.map(file => result.entries.find(entry => entry.path === file) || { path: file, name: file.split('/').at(-1) }) : result.entries);
}
$('explorer-list').addEventListener('click', () => setExplorerMode('list'));
$('explorer-icons').addEventListener('click', () => setExplorerMode('icons'));
setExplorerMode(explorerMode);
$('file-editor').addEventListener('input', () => { fileDirty = true; updateSettingsState(state.status !== 'stopped'); });
$('file-save').addEventListener('click', async () => {
  if (!selectedFile) return; $('file-save').disabled = true;
  try { selectedFile = await call('writeFile', selectedFile.path, propertiesEditor ? propertiesEditor.serialize() : $('file-editor').value, selectedFile.version); fileDirty = false; notice('File saved. A backup of the previous version is beside it.'); }
  catch (error) { showError(error); } finally { updateSettingsState(state.status !== 'stopped'); }
});
$('folder-up').addEventListener('click', () => { if (!leaveFile()) return; exitPluginView(); loadDirectory(currentDirectory.split('/').slice(0, -1).join('/')).catch(showError); });
$('folder-refresh').addEventListener('click', async () => { if (!leaveFile()) return; try { if (activePlugin) { const name = activePlugin.name; await refreshPlugins(); activePlugin = pluginList.find(plugin => plugin.name === name); } await Promise.all([...expandedFolders].map(async relative => { try { folderChildren.set(relative, (await call('listFiles', relative)).entries); } catch { expandedFolders.delete(relative); folderChildren.delete(relative); } })); await loadDirectory(currentDirectory); } catch (error) { showError(error); } });
$('folder-new').addEventListener('click', () => { if (!leaveFile()) return; $('folder-name').value = ''; $('folder-error').textContent = ''; $('folder-dialog').showModal(); $('folder-name').focus(); });
$('folder-cancel').addEventListener('click', () => $('folder-dialog').close());
$('folder-form').addEventListener('submit', async event => { event.preventDefault(); try { await call('mkdir', currentDirectory, $('folder-name').value); $('folder-dialog').close(); await loadDirectory(currentDirectory); } catch (error) { $('folder-error').textContent = error.message; } });
let pluginRequest = 0;
async function refreshPlugins() {
  const request = ++pluginRequest;
  try {
    const result = await call('plugins'); if (request !== pluginRequest) return; pluginList = result; $('plugin-buttons').replaceChildren(); $('plugin-count').textContent = `${pluginList.length} plugins detected`;
    for (const plugin of pluginList) {
      const button = document.createElement('button'); button.className = 'plugin-button'; button.title = plugin.name; const title = document.createElement('span'); title.className = 'plugin-name'; title.append(window.hostIcons.svg('plug'), document.createTextNode(plugin.name)); button.append(title);
      const detail = document.createElement('small'); detail.textContent = plugin.configs.length ? plugin.configs.length + ' config files' : 'No configs yet'; button.append(detail);
      button.addEventListener('click', async () => {
        if (!leaveFile()) return;
        activePlugin = plugin; $('plugin-initialize').hidden = !plugin.hasDefault || plugin.configs.some(file => file.endsWith('/config.yml')); $('plugin-initialize').disabled = state.status !== 'stopped'; await switchView('directory'); document.querySelectorAll('.plugin-button').forEach(row => row.classList.remove('active')); button.classList.add('active');
        try {
          if (plugin.folder) { await loadDirectory(plugin.folder); $('file-entries').querySelector('button')?.click(); }
          else { $('directory-search').value = ''; currentDirectory = 'plugins'; clearPreview(); $('directory-root').textContent = `${plugin.name}${plugin.version ? ' · ' + plugin.version : ''}`; $('breadcrumbs').textContent = 'plugins / ' + plugin.name; $('folder-new').disabled = true; $('folder-up').disabled = true; renderEntries([]); }
        } catch (error) { showError(error); }
      }); $('plugin-buttons').append(button);
    }
  } catch (error) { $('plugin-count').textContent = 'Could not scan plugins'; showError(error); }
}
$('plugins-refresh').addEventListener('click', refreshPlugins);
$('plugins-add').addEventListener('click', async () => {
  $('plugins-add').disabled = true;
  try {
    const plugin = await call('addPlugin');
    if (plugin) { await refreshPlugins(); notice(`${plugin.name} added. Start the server to load it.`); }
  } catch (error) { showError(error); }
  finally { $('plugins-add').disabled = state?.status !== 'stopped'; }
});
window.host.onState(next => { if (next.status === 'running' || next.status === 'stopped') refreshPlugins(); });

$('plugin-initialize').addEventListener('click', async () => {
  if (!activePlugin) return;
  try { const name = activePlugin.name; await call('initializePlugin', activePlugin.jar); await refreshPlugins(); activePlugin = pluginList.find(plugin => plugin.name === name); $('plugin-initialize').hidden = true; await loadDirectory(activePlugin.folder); $('file-entries').querySelector('button')?.click(); notice('Default configuration created from the plugin JAR.'); }
  catch (error) { showError(error); }
});

$('directory-search').addEventListener('input', renderFilteredEntries);
$('directory-search-clear').addEventListener('click', () => { $('directory-search').value = ''; renderFilteredEntries(); $('directory-search').focus(); });
$('directory-search').addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); $('directory-search').value = ''; renderFilteredEntries(); } });
document.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && currentView === 'directory') { event.preventDefault(); $('directory-search').focus(); $('directory-search').select(); } });

