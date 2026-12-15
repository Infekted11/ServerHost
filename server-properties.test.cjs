const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parse, settings, schema } = require('./server-properties.js');

test('unchanged properties round trip exactly, including comments and continuations', () => {
  const text = '# comment\r\n\r\nlevel-type=minecraft\\:normal\r\nmotd=Winter\\nServer\r\nlong=one\\\r\n  two\r\n';
  const model = parse(text);
  assert.equal(model.entries.find(e => e.key === 'long').value, 'onetwo');
  assert.equal(model.serialize(new Map(model.entries.map(e => [e.key, e.value]))), text);
});

test('catalog exposes missing command blocks and all current settings without replacing saved values', () => {
  const text = 'max-players=12\r\ncustom-setting=original\r\n';
  const model = parse(text), catalog = settings(model);
  assert.equal(catalog.find(entry => entry.key === 'max-players').value, '12');
  assert.equal(catalog.find(entry => entry.key === 'custom-setting').value, 'original');
  assert.equal(catalog.find(entry => entry.key === 'enable-command-block').missing, true);
  assert.equal(catalog.find(entry => entry.key === 'management-server-allowed-origins').missing, true);
  assert.equal(model.serialize(new Map()), text);
  assert.ok(Object.keys(schema.defaults).length >= 75);
});

test('changed missing options append once using the original newline style', () => {
  const model = parse('# Preserve\r\nmax-players=12');
  const saved = model.serialize(new Map([['enable-command-block', 'true'], ['resource-pack-prompt', 'Hello\nWorld']]));
  assert.equal(saved, '# Preserve\r\nmax-players=12\r\nenable-command-block=true\r\nresource-pack-prompt=Hello\\nWorld\r\n');
  assert.equal(parse(saved).serialize(new Map([['enable-command-block', 'false']])), saved.replace('enable-command-block=true', 'enable-command-block=false'));
});

test('changes only the effective duplicate and escapes values without adding properties', () => {
  const model = parse('# Keep\nmax-players=10\nmax-players : 12\nother=unchanged');
  assert.equal(model.serialize(new Map([['max-players', '20']])), '# Keep\nmax-players=10\nmax-players : 20\nother=unchanged');
  const changed = parse('motd=old\n').serialize(new Map([['motd', ' Winter\nServer\\home']]));
  assert.equal(parse(changed).entries[0].value, ' Winter\nServer\\home');
});

test('handles escaped keys, unicode, empty files and values without separators', () => {
  assert.equal(parse('').serialize(new Map()), '');
  const model = parse('escaped\\ key=\\u00a7cWinter\nempty');
  assert.equal(model.entries[0].key, 'escaped key');
  assert.equal(model.entries[0].value, '§cWinter');
  assert.equal(model.serialize(new Map([['empty', 'value']])), 'escaped\\ key=\\u00a7cWinter\nempty=value');
});
