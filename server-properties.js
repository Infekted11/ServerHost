// Preserve untouched properties, comments, ordering and line endings verbatim.
(function (root) {
  const schema = typeof module !== 'undefined' ? require('./server-properties-schema.js') : root.serverPropertiesSchema;
  function decode(value) {
    return value.replace(/\\u([0-9a-fA-F]{4})|\\(.)/gs, (_, hex, char) => hex ? String.fromCharCode(parseInt(hex, 16)) : ({ n: '\n', r: '\r', t: '\t', f: '\f' }[char] ?? char));
  }
  function encode(value) {
    return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/\f/g, '\\f').replace(/^ +/, spaces => '\\ '.repeat(spaces.length));
  }
  function parse(text) {
    const lines = text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g).filter(Boolean);
    const blocks = [];
    for (let i = 0; i < lines.length; i++) {
      let raw = lines[i], logical = raw.replace(/[\r\n]+$/, '');
      if (!/^\s*[#!]/.test(logical)) {
        while ((logical.match(/\\+$/)?.[0].length || 0) % 2 && i + 1 < lines.length) {
          const next = lines[++i]; raw += next;
          logical = logical.slice(0, -1) + next.replace(/^[ \t\f]+/, '').replace(/[\r\n]+$/, '');
        }
      }
      const block = { raw };
      if (!/^\s*(?:[#!]|$)/.test(logical)) {
        const start = logical.search(/[^ \t\f]/);
        let end = start;
        for (; end < logical.length; end++) {
          if (logical[end] === '\\') { end++; continue; }
          if (/[=:\t\f ]/.test(logical[end])) break;
        }
        let valueStart = end;
        while (/[ \t\f]/.test(logical[valueStart] || '\0')) valueStart++;
        if (/[=:]/.test(logical[valueStart] || '\0')) valueStart++;
        while (/[ \t\f]/.test(logical[valueStart] || '\0')) valueStart++;
        block.key = decode(logical.slice(start, end));
        block.value = decode(logical.slice(valueStart));
        block.prefix = logical.slice(0, end) + (valueStart > end ? logical.slice(end, valueStart) : '=');
        block.ending = raw.match(/(?:\r\n|\n|\r)$/)?.[0] || '';
      }
      blocks.push(block);
    }
    // Java properties use the last occurrence of a duplicate key.
    const entries = new Map();
    for (const block of blocks) if (block.key !== undefined) entries.set(block.key, block);
    return { entries: [...entries.values()], serialize(values) {
      let result = blocks.map(block => entries.get(block.key) === block && values.has(block.key) && values.get(block.key) !== block.value
        ? block.prefix + encode(values.get(block.key)) + block.ending : block.raw).join('');
      const newline = text.match(/\r\n|\n|\r/)?.[0] || '\n';
      for (const [key, value] of values) if (!entries.has(key)) {
        if (result && !/[\r\n]$/.test(result)) result += newline;
        result += key.replace(/([\\ =:#!])/g, '\\$1') + '=' + encode(value) + newline;
      }
      return result;
    } };
  }
  function settings(model) {
    const entries = new Map(model.entries.map(entry => [entry.key, entry]));
    for (const [key, value] of Object.entries(schema.defaults)) if (!entries.has(key)) entries.set(key, { key, value, missing: true });
    return [...entries.values()].sort((a, b) => a.key.localeCompare(b.key));
  }
  function mount(container, text, onChange) {
    const model = parse(text), controls = new Map(), changed = new Set();
    container.replaceChildren();
    const search = document.createElement('input'); search.type = 'search'; search.placeholder = 'Search server settings…'; search.setAttribute('aria-label', 'Search server settings');
    const list = document.createElement('div'); list.className = 'properties-list';
    const empty = document.createElement('p'); empty.className = 'hint'; empty.textContent = 'No matching settings.'; empty.hidden = true;
    for (const entry of settings(model)) {
      const row = document.createElement('div'); row.className = 'property-row'; row.dataset.key = entry.key;
      const name = document.createElement('span'); name.textContent = entry.key;
      const note = document.createElement('small'); note.className = 'property-note';
      note.textContent = [entry.missing ? 'Not in file · saved when changed.' : '', schema.notes[entry.key] || ''].filter(Boolean).join(' ');
      let options = schema.choices[entry.key] || (/^(true|false)$/.test(entry.value) ? ['true', 'false'] : null);
      const binary = options?.length === 2 && options.includes(entry.value);
      const input = document.createElement(binary ? 'div' : options ? 'select' : /[\r\n]/.test(entry.value) ? 'textarea' : 'input');
      if (binary) {
        input.className = 'property-toggle'; input.setAttribute('role', 'group');
        const slider = document.createElement('span'); slider.className = 'property-toggle-slider'; slider.setAttribute('aria-hidden', 'true'); input.append(slider);
        for (const value of [...options].sort((a, b) => Number(b === 'true' || b === '1') - Number(a === 'true' || a === '1'))) {
          const button = document.createElement('button'); button.type = 'button'; button.dataset.value = value;
          const enabled = value === 'true' || value === '1';
          button.textContent = enabled ? '1' : '0'; button.title = value;
          button.setAttribute('aria-label', `${entry.key}: ${value}`);
          button.addEventListener('click', () => { if (input.value === value) return; input.value = value; paintToggle(); changed.add(entry.key); onChange(); });
          input.append(button);
        }
      } else if (options) {
        options = [...new Set([...options, entry.value])];
        for (const value of options) { const option = document.createElement('option'); option.value = value; option.textContent = value === 'true' ? 'Enabled' : value === 'false' ? 'Disabled' : value; input.append(option); }
      } else { input.type = /password|secret/i.test(entry.key) ? 'password' : 'text'; input.autocomplete = 'off'; input.spellcheck = false; }
      input.value = entry.value; input.setAttribute('aria-label', entry.key);
      function paintToggle() {
        if (!binary) return;
        input.dataset.value = input.value;
        for (const button of input.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.value === input.value));
      }
      paintToggle();
      input.addEventListener('input', () => { changed.add(entry.key); onChange(); });
      row.append(name, input); if (note.textContent) row.append(note); list.append(row); controls.set(entry.key, input);
    }
    search.addEventListener('input', () => {
      let count = 0;
      for (const row of list.children) { row.hidden = !row.firstChild.textContent.toLowerCase().includes(search.value.toLowerCase()); if (!row.hidden) count++; }
      empty.hidden = count > 0;
    });
    container.append(search, list, empty);
    return { serialize: () => model.serialize(new Map([...changed].map(key => [key, controls.get(key).value]))), setDisabled: active => controls.forEach(input => { input.disabled = active; input.querySelectorAll('button').forEach(button => button.disabled = active); }) };
  }
  if (typeof module !== 'undefined') module.exports = { parse, decode, encode, settings, schema };
  else root.serverProperties = { mount };
})(typeof window === 'undefined' ? globalThis : window);
