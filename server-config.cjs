const fs = require('node:fs');
const path = require('node:path');

function logDirectory(config) {
  return config.logDirectory || path.join(config.serverDirectory, '.server-host', 'logs');
}

function findJava(env = process.env, options = {}) {
  const platform = options.platform || process.platform;
  const executable = platform === 'win32' ? 'java.exe' : 'java';
  const home = env.USERPROFILE || env.HOME;
  const roots = options.roots || (platform === 'win32'
    ? [env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files'].filter(Boolean)
      .flatMap(base => ['Eclipse Adoptium', 'Java', 'Microsoft', 'Amazon Corretto', 'Zulu', 'BellSoft', 'Semeru'].map(name => path.join(base, name)))
      .concat(home ? [path.join(home, '.jdks')] : [], env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, 'Programs', 'Eclipse Adoptium')] : [])
    : platform === 'darwin' ? ['/Library/Java/JavaVirtualMachines', ...(home ? [path.join(home, 'Library', 'Java', 'JavaVirtualMachines')] : [])]
      : ['/usr/lib/jvm', '/usr/java']);
  const installed = [];
  for (const root of roots) {
    installed.push(path.join(root, 'bin', executable));
    try {
      const entries = fs.readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
        .sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
      for (const entry of entries) {
        installed.push(path.join(root, entry.name, 'bin', executable));
        if (platform === 'darwin') installed.push(path.join(root, entry.name, 'Contents', 'Home', 'bin', executable));
      }
    } catch {}
  }
  const candidates = [
    env.JAVA_HOME && path.join(env.JAVA_HOME, 'bin', executable),
    ...(env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':').filter(Boolean).map(folder => path.join(folder.replace(/^"|"$/g, ''), executable)),
    ...installed,
    ...(platform === 'darwin' ? ['/usr/bin/java'] : []),
  ].filter(Boolean);
  return candidates.find(file => {
    try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; }
  });
}

function resolveLaunch(config, env = process.env, options = {}) {
  if (!config.serverDirectory || !path.isAbsolute(config.serverDirectory) || !fs.statSync(config.serverDirectory).isDirectory()) {
    throw new Error('Choose an existing server directory.');
  }
  let jarPath = config.jarPath;
  if (!jarPath) {
    const jars = fs.readdirSync(config.serverDirectory, { withFileTypes: true })
      .filter(entry => entry.isFile() && /\.jar$/i.test(entry.name) && !/(?:sources|javadoc|installer)\.jar$/i.test(entry.name))
      .map(entry => entry.name);
    const preferred = jars.filter(name => /^(?:paper|purpur|spigot|craftbukkit|server)(?:[-.\d]|\.jar$)/i.test(name));
    const candidates = preferred.length ? preferred : jars;
    if (candidates.length !== 1) throw new Error(candidates.length
      ? 'Multiple server JARs found. Keep one server JAR in the folder or choose a Server JAR override in Settings.'
      : 'No server JAR found. Put your Paper server JAR in the selected directory.');
    jarPath = path.join(config.serverDirectory, candidates[0]);
  }
  if (!fs.statSync(jarPath).isFile()) throw new Error('Choose a valid server JAR.');
  const javaPath = config.javaPath || findJava(env, options);
  if (!javaPath) throw new Error('Java was not found in JAVA_HOME, PATH, or standard installation folders. Install Java for your server version, then try Start again.');
  fs.accessSync(javaPath, fs.constants.X_OK);
  return { ...config, jarPath, javaPath, logDirectory: logDirectory(config) };
}

module.exports = { resolveLaunch, logDirectory, findJava };
