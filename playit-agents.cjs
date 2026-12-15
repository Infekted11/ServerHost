const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');

function agentDirectory(root, network) {
  return path.join(root, 'servers', createHash('sha256').update(network.serverDirectory).digest('hex').slice(0, 20));
}
async function readAgentSecret(filename) {
  const stat = await fs.stat(filename);
  if (!stat.isFile() || stat.size > 65536) throw new Error('Choose a valid Playit credential file.');
  const content = (await fs.readFile(filename, 'utf8')).trim();
  const matches = [...content.matchAll(/^\s*secret_key\s*=\s*["']([a-f0-9]+)["']\s*(?:#.*)?$/gmi)];
  if (matches.length === 1) return matches[0][1];
  if (/^[a-f0-9]+$/i.test(content)) return content;
  throw new Error('This file does not contain a valid Playit agent secret_key.');
}
async function discoverAgents(root, network, options = {}) {
  const platform = options.platform || process.platform, env = options.env || process.env;
  const home = options.home || os.homedir();
  const locations = platform === 'win32' ? [
    [path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'playit_gg'), 'Windows agent'],
    [path.join(env.PROGRAMDATA || 'C:\\ProgramData', 'playit_gg'), 'Windows service agent'],
  ] : platform === 'darwin' ? [[path.join(home, 'Library', 'Application Support', 'playit_gg'), 'macOS agent']] : [
    [path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'playit_gg'), 'Linux agent'],
    ['/etc/playit', 'Linux service agent'],
  ];
  locations.push([network.serverDirectory, 'Server folder agent'], [options.cwd || process.cwd(), 'Portable agent'], [options.executableDirectory || path.dirname(process.execPath), 'Portable agent']);
  const candidates = [{ filename: path.join(agentDirectory(root, network), 'secret.toml'), label: 'Saved agent for this server', id: 'saved' }];
  for (const [directory, label] of locations) for (const name of ['playit.toml', 'secret.toml']) candidates.push({ filename: path.join(directory, name), label });
  const seen = new Set(), agents = [];
  for (const candidate of candidates) {
    try {
      const filename = await fs.realpath(candidate.filename);
      const canonical = platform === 'win32' ? filename.toLowerCase() : filename;
      if (seen.has(canonical)) continue;
      await readAgentSecret(filename); seen.add(canonical);
      agents.push({ id: candidate.id || createHash('sha256').update(canonical).digest('hex'), label: candidate.label, filename });
    } catch { /* Missing, unreadable, or invalid credentials are not selectable. */ }
  }
  return agents;
}
module.exports = { agentDirectory, readAgentSecret, discoverAgents };
