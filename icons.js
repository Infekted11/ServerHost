(function () {
  const paths = {
    chevronDown: ['m6 9 6 6 6-6'], chevronLeft: ['m15 5-7 7 7 7'],
    list: ['M8 6h13','M8 12h13','M8 18h13','M3 6h.01','M3 12h.01','M3 18h.01'],
    grid: ['M3 3h7v7H3Z','M14 3h7v7h-7Z','M3 14h7v7H3Z','M14 14h7v7h-7Z'],
    configFile: ['M14 2H5v20h14V7Z','M14 2v6h5','M8 12h8','M8 16h8','M11 10v4','M14 14v4'],
    codeFile: ['M14 2H5v20h14V7Z','M14 2v6h5','m10 12-2 2 2 2','m14 12 2 2-2 2'],
    textFile: ['M14 2H5v20h14V7Z','M14 2v6h5','M8 12h8','M8 16h6'],
    archive: ['M14 2H5v20h14V7Z','M14 2v6h5','M10 3h2','M10 6h2','M10 9h2','M10 12h2','M10 16h2v3h-2Z'],
    imageFile: ['M14 2H5v20h14V7Z','M14 2v6h5','m7 18 4-5 3 3 2-2 2 4'],
    database: ['M3 5c0-4 18-4 18 0s-18 4-18 0Z','M3 5v14c0 4 18 4 18 0V5','M3 12c0 4 18 4 18 0'],
    logFile: ['M14 2H5v20h14V7Z','M14 2v6h5','m8 12 2 2-2 2','M12 16h4'],

    terminal: ['m4 6 6 6-6 6','M13 18h7'], folder: ['M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z'],
    settings: [Array.from({length:32}, (_,i) => { const angle=-Math.PI/2+i*Math.PI/16, radius=[8,10,10,8][i%4]; return (i?'L':'M')+(12+Math.cos(angle)*radius).toFixed(2)+' '+(12+Math.sin(angle)*radius).toFixed(2); }).join(' ')+'Z', 'M15.2 12a3.2 3.2 0 1 0-6.4 0 3.2 3.2 0 1 0 6.4 0Z'],
    cpu: ['M7 7h10v10H7Z','M3 8h4','M3 12h4','M3 16h4','M17 8h4','M17 12h4','M17 16h4','M8 3v4','M12 3v4','M16 3v4','M8 17v4','M12 17v4','M16 17v4'],
    memory: ['M3 6h18v12H3Z','M7 10h2v4H7Z','M15 10h2v4h-2Z','M7 18v3','M12 18v3','M17 18v3'],
    disk: ['M5 3h14l3 12v6H2v-6Z','M2 15h20','M16 18h.01','M19 18h.01'],
    loader: ['M12 3a9 9 0 1 1-9 9'],
    refresh: ['M4 10a8 8 0 0 1 13.66-3.66L20 9','M20 4v5h-5','M20 14a8 8 0 0 1-13.66 3.66L4 15','M4 20v-5h5'], play: ['m8 4 12 8-12 8Z'], stop: ['M6 6h12v12H6Z'],
    external: ['M7 17 17 7','M7 7h10v10'], up: ['m5 12 7-7 7 7','M12 5v15'], plus: ['M12 5v14','M5 12h14'], x: ['m6 6 12 12','M6 18 18 6'],
    send: ['M20 5v8a4 4 0 0 1-4 4H4','m9 12-5 5 5 5'], file: ['M14 2H5v20h14V7Z','M14 2v6h5'], link: ['m10 13 4-4','M8 15l-2 2a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0','m16 9 2-2a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0'],
    more: ['M5 12h.01','M12 12h.01','M19 12h.01'], search: ['M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z','m16 16 5 5'],
    users: ['M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z','M2 21v-3a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v3','M17 4a4 4 0 0 1 0 7','M19 14a5 5 0 0 1 3 4v3'],
    signal: ['M4 18v3','M9 13v8','M14 8v13','M19 3v18'], user: ['M8 2h8v7H8Z','M7 10h10v8H7Z','M3 10h4v8H3Z','M17 10h4v8h-4Z','M7 18h5v5H7Z','M12 18h5v5h-5Z'],
    plug: ['M8 3v5','M16 3v5','M5 8h14v4a7 7 0 0 1-14 0Z','M12 19v3'], chevron: ['m9 5 7 7-7 7'], download: ['M12 3v12','m7 10 5 5 5-5','M5 17v4h14v-4'],
  };
  function svg(name) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'icon' })) node.setAttribute(key, value);
    for (const d of paths[name] || paths.file) { const part = document.createElementNS(node.namespaceURI, 'path'); part.setAttribute('d', d); node.append(part); }
    return node;
  }
  function label(element, name, text) { element.replaceChildren(svg(name), document.createTextNode(text ? ' ' + text : '')); }
  function mount() { for (const element of document.querySelectorAll('[data-icon]')) element.replaceChildren(svg(element.dataset.icon)); }
  window.hostIcons = { svg, label, mount }; mount();
})();
