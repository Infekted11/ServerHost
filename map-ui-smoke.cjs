const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'map-ui-')));
app.requestSingleInstanceLock = () => true;
require('./main.cjs');
app.whenReady().then(async () => {
  const timeout = setTimeout(() => app.exit(1), 20000);
  try {
    const win = BrowserWindow.getAllWindows()[0];
    win.webContents.on('console-message', (_, ...args) => console.log(...args));
    if (win.webContents.isLoading()) await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    const js = code => win.webContents.executeJavaScript(code);
    ipcMain.removeHandler('players:get');
    ipcMain.handle('players:get', () => ({ ok: true, value: { available: true, online: 2, max: 20, players: [{ uuid: 'one', name: 'Explorer', position: { world: 'world', x: -120, y: 64, z: 240, yaw: 90 } }, { uuid: 'two', name: 'Miner', position: { world: 'world_nether', x: 12, y: 32, z: -20, yaw: 0 } }] } }));
    await new Promise(resolve => setTimeout(resolve, 100));
    await js(`switchView('map'); window.mapFixture = {available:true,players:[{uuid:'one',name:'Explorer',position:{world:'world',x:-120,y:64,z:240,yaw:90}},{uuid:'two',name:'Miner',position:{world:'world_nether',x:12,y:32,z:-20,yaw:0}}]}; serverMap.render(mapFixture)`);
    assert.equal(await js(`$('view-map').hidden`), false);
    assert.equal(await js(`$('map-world').options.length`), 2);
    assert.match(await js(`$('map-players').textContent`), /Explorer.*X -120/);
    await js(`document.querySelector('#map-players button').click()`);
    assert.equal(await js(`document.querySelector('#map-players button').getAttribute('aria-pressed')`), 'true');
    await js(`mapFixture.terrain=[{world:'world',x:-128,z:240,pixels:'3478ab'.repeat(256)}];serverMap.render(mapFixture)`);
    const terrainPixels = () => js(`(() => { const c=$('server-map'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<p.length;i+=4)if(p[i]===52&&p[i+1]===120&&p[i+2]===171)n++;return n; })()`);
    assert.ok(await terrainPixels() > 0, 'terrain must render real tile colors under markers');
    await js(`$('map-in').click();$('map-out').click();$('map-fit').click();$('map-world').value='world_nether';$('map-world').dispatchEvent(new Event('change'))`);
    assert.match(await js(`$('map-players').textContent`), /Miner/);
    assert.doesNotMatch(await js(`$('map-players').textContent`), /Explorer/);
    assert.equal(await terrainPixels(), 0, 'terrain from other worlds must not bleed through');
    await js(`window.dispatchEvent(new CustomEvent('players-update',{detail:{available:false,players:[],reason:'Stale telemetry'}}))`);
    assert.equal(await js(`$('map-players').children.length`), 0);
    assert.equal(await js(`$('map-status').textContent`), 'Stale telemetry');
    assert.ok(await terrainPixels() > 0, 'saved terrain remains visible after telemetry becomes stale');
    await js(`serverMap.render({mapScope:'different-server',available:false,players:[],reason:'Offline'})`);
    assert.equal(await terrainPixels(), 0, 'switching servers clears previous terrain');
    const png = nativeImage.createFromBitmap(Buffer.from([51,102,153,255]), {width:1,height:1}).toDataURL();
    ipcMain.removeHandler('atlas:get');
    ipcMain.handle('atlas:get', () => ({ok:true,value:{scope:'different-server',worlds:[{id:'atlas',name:'saved_world'}],world:'saved_world',bounds:{minX:0,maxX:512,minZ:0,maxZ:512},total:1,keys:['region'],next:null,tiles:[{key:'region',version:'1',world:'saved_world',x:0,z:0,image:png}]}}));
    await js(`serverMap.render({mapScope:'different-server',available:false,players:[],reason:'Offline'});`);
    await new Promise(resolve => setTimeout(resolve, 200));
    await js(`serverMap.refreshAtlas()`);
    await js(`$('map-fit-terrain').click()`);
    assert.equal(await js(`$('map-world').value`), 'saved_world');
    assert.ok(await js(`(() => {const c=$('server-map'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<p.length;i+=4)if(p[i]===153&&p[i+1]===102&&p[i+2]===51)return true;return false;})()`), 'saved atlas renders without online players');
    console.log('Map UI passed: persistent terrain, offline atlas, fit terrain, server isolation, world selection, live markers.');
    clearTimeout(timeout); app.exit(0);
  } catch (error) { console.error(error); clearTimeout(timeout); app.exit(1); }
});

