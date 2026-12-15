// Paper's server.properties reference, plus compatibility settings for older servers.
// https://docs.papermc.io/paper/reference/server-properties/
(function (root) {
  const defaults = {
    'accepts-transfers': 'false', 'allow-flight': 'false',
    'broadcast-console-to-ops': 'true', 'broadcast-rcon-to-ops': 'true', 'bug-report-link': '',
    'chat-spam-threshold-seconds': '10', 'command-spam-threshold-seconds': '10', debug: 'false', difficulty: 'easy',
    'enable-code-of-conduct': 'false', 'enable-jmx-monitoring': 'false', 'enable-query': 'false', 'enable-rcon': 'false', 'enable-status': 'true',
    'enforce-secure-profile': 'true', 'enforce-whitelist': 'false', 'entity-broadcast-range-percentage': '100',
    'force-gamemode': 'false', 'function-permission-level': '2', gamemode: 'survival', 'generate-structures': 'true',
    'generator-settings': '{}', hardcore: 'false', 'hide-online-players': 'false', 'initial-disabled-packs': '', 'initial-enabled-packs': 'vanilla',
    'level-name': 'world', 'level-seed': '', 'level-type': 'minecraft:normal', 'log-ips': 'true',
    'management-server-allowed-origins': '', 'management-server-enabled': 'false', 'management-server-host': 'localhost',
    'management-server-port': '0', 'management-server-secret': '', 'management-server-tls-enabled': 'true',
    'management-server-tls-keystore': '', 'management-server-tls-keystore-password': '',
    'max-chained-neighbor-updates': '1000000', 'max-players': '20', 'max-tick-time': '60000', 'max-world-size': '29999984',
    motd: 'A Minecraft Server', 'network-compression-threshold': '256', 'online-mode': 'true', 'op-permission-level': '4',
    'pause-when-empty-seconds': '-1', 'player-idle-timeout': '0', 'prevent-proxy-connections': 'false',
    'query.port': '25565', 'rate-limit': '0', 'rcon.password': '', 'rcon.port': '25575', 'region-file-compression': 'deflate',
    'require-resource-pack': 'false', 'resource-pack': '', 'resource-pack-id': '', 'resource-pack-prompt': '', 'resource-pack-sha1': '',
    'server-ip': '', 'server-port': '25565', 'simulation-distance': '10', 'spawn-protection': '16', 'status-heartbeat-interval': '0',
    'sync-chunk-writes': 'true', 'text-filtering-config': '', 'text-filtering-version': '0', 'use-native-transport': 'true', 'view-distance': '10', 'white-list': 'true',
    'enable-command-block': 'false', 'allow-nether': 'true', pvp: 'true', 'spawn-monsters': 'true', 'spawn-animals': 'true', 'spawn-npcs': 'true',
    'max-build-height': '256', 'snooper-enabled': 'true', 'announce-player-achievements': 'true', 'resource-pack-hash': '',
    'previews-chat': 'false',
  };
  const notes = {
    'enable-command-block': 'Legacy property. On current Minecraft, use the command_blocks_work game rule; this property is ignored.',
    'allow-nether': 'Legacy property. Newer servers use the allow_entering_nether_using_portals game rule.',
    pvp: 'Legacy property. Newer servers use the pvp game rule.',
    'spawn-monsters': 'Legacy property. Newer servers use the spawn_monsters game rule.',
    'spawn-animals': 'Legacy property, removed in Minecraft 1.21.2.', 'spawn-npcs': 'Legacy property, removed in Minecraft 1.21.2.',
    'max-build-height': 'Legacy property. Modern world height is controlled by the dimension.',
    'snooper-enabled': 'Legacy property, ignored by modern servers.', 'announce-player-achievements': 'Legacy property, replaced by an advancement announcement game rule.',
    'resource-pack-hash': 'Legacy property. Use resource-pack-sha1 on current servers.',
    'previews-chat': 'Legacy property, ignored by modern servers.',
  };
  const choices = {
    difficulty: ['peaceful', 'easy', 'normal', 'hard'], gamemode: ['survival', 'creative', 'adventure', 'spectator'],
    'region-file-compression': ['deflate', 'lz4', 'none', 'gzip'], 'text-filtering-version': ['0', '1'],
  };
  const schema = { defaults, notes, choices };
  if (typeof module !== 'undefined') module.exports = schema;
  else root.serverPropertiesSchema = schema;
})(typeof window === 'undefined' ? globalThis : window);
