(function (root) {
  function rgb(hex) { return hex.match(/[a-f0-9]{2}/gi).map(value => parseInt(value, 16)); }
  function mix(a, b, amount) { const x = rgb(a), y = rgb(b); return '#' + x.map((value, i) => Math.round(value + (y[i] - value) * amount).toString(16).padStart(2, '0')).join(''); }
  function luminance(color) { return rgb(color).map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0); }
  function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  function readable(color, backgrounds, target, ratio = 4.5) {
    for (let step = 0; step <= 100; step++) { const candidate = mix(color, target, step / 100); if (backgrounds.every(background => contrast(candidate, background) >= ratio)) return candidate; }
    return target;
  }
  function palette(appearance) {
    let bg = mix('#080b09', '#f5f7f2', Number(appearance.brightness) / 100);
    const light = luminance(bg) > .18, text = light ? '#080b07' : '#ffffff';
    const backdrop = light ? '#ffffff' : '#000000';
    const surface = color => readable(color, [text], backdrop, 5);
    bg = surface(bg);
    const panel = surface(mix(bg, '#ffffff', light ? .35 : .035));
    const field = surface(mix(bg, '#000000', light ? .025 : .16));
    const soft = surface(mix(bg, appearance.accent, light ? .2 : .12));
    const surfaces = [bg, panel, field, soft];
    const accentInk = contrast('#000000', appearance.accent) >= contrast('#ffffff', appearance.accent) ? '#000000' : '#ffffff';
    return { light, variables: {
      '--bg': bg, '--panel': panel, '--field': field, '--text': text,
      '--muted': readable(mix(bg, text, .63), surfaces, text),
      '--border': readable(mix(bg, text, .2), surfaces, text, 1.6),
      '--control-border': readable(mix(bg, text, .4), surfaces, text, 3),
      '--green': appearance.accent, '--accent-text': readable(appearance.accent, surfaces, text), '--accent-soft': soft, '--accent-ink': accentInk,
      '--host-log': readable(light ? '#46642b' : '#bcda9e', surfaces, text), '--error-log': readable(light ? '#a33220' : '#f2ac98', surfaces, text),
    } };
  }
  const api = { mix, luminance, contrast, palette };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.hostTheme = api;
})(globalThis);
