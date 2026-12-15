const {app,BrowserWindow}=require('electron');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict');
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'automations-ui-'));
app.setPath('userData',temporary);app.requestSingleInstanceLock=()=>true;require('./main.cjs');
app.whenReady().then(async()=>{
 const timeout=setTimeout(()=>app.exit(1),20000);
 try {
 const win=BrowserWindow.getAllWindows()[0];if(win.webContents.isLoading())await new Promise(resolve=>win.webContents.once('did-finish-load',resolve));
 const js=code=>win.webContents.executeJavaScript(code);
 const wait=async expr=>{for(let i=0;i<100;i++){if(await js(expr))return;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+expr);};
 await wait('state?.config');
 await js(`document.querySelector('[data-view="automations"]').click()`);
 await wait(`!document.getElementById('view-automations').hidden`);

 await js(`document.getElementById('automation-new').click();document.querySelector('[data-control="automation-action"] [data-value="command"]').click();document.getElementById('automation-command').value='say Scheduled';document.querySelector('[data-control="automation-repeat"] [data-value="daily"]').click();document.getElementById('automation-date-toggle').click();document.getElementById('calendar-next').click();document.querySelector('#calendar-days button').click();`);
 assert.equal(await js(`document.querySelectorAll('[data-control="automation-action"] button').length`),3);
 assert.equal(await js(`document.querySelectorAll('[data-control="automation-repeat"] button').length`),5);
 assert.equal(await js(`document.querySelector('[data-value="command"]').getAttribute('aria-pressed')`),'true');
 await js(`document.getElementById('automation-form').requestSubmit()`);
 await wait(`document.querySelector('.shortcut-card strong')?.textContent==='say Scheduled'`);
 assert.equal(JSON.parse(fs.readFileSync(path.join(temporary,'automations.json')))[0].repeat,'daily');
 assert.equal(await js(`getComputedStyle(document.getElementById('automation-list'),'::-webkit-scrollbar').width`),'3px');
 await js(`document.querySelector('.shortcut-card').click();document.getElementById('automation-edit').click();document.querySelector('[data-control="automation-action"] [data-value="start"]').click();document.getElementById('automation-form').requestSubmit();`);
 await wait(`document.querySelector('.shortcut-card strong')?.textContent==='Start server'`);
 assert.equal(JSON.parse(fs.readFileSync(path.join(temporary,'automations.json'))).length,1);
 await js(`document.getElementById('automation-search').value='no matches';document.getElementById('automation-search').dispatchEvent(new Event('input'))`);
 assert.equal(await js(`document.querySelectorAll('.shortcut-card').length`),0);
 await js(`document.getElementById('automation-search').value='';document.getElementById('automation-search').dispatchEvent(new Event('input'));document.querySelector('.shortcut-card').click();document.getElementById('automation-delete').click();`);
 await wait(`!document.querySelector('.shortcut-card')`);
 await js(`document.getElementById('automation-new').click();document.querySelector('[data-control="automation-repeat"] [data-value="custom"]').click()`);
 assert.equal(await js(`document.getElementById('automation-weekdays').hidden`),false);
 assert.equal(await js(`document.querySelectorAll('[data-day]').length`),7);
 await js(`document.getElementById('automation-form').requestSubmit()`);
 await wait(`document.getElementById('automation-editor-error').textContent.includes('weekday')`);
 await js(`document.querySelector('[data-day="1"]').click();document.querySelector('[data-day="5"]').click();document.querySelector('[data-day="5"]').click();document.getElementById('automation-form').requestSubmit()`);
 await wait(`document.querySelector('.shortcut-card')`);
 const custom=JSON.parse(fs.readFileSync(path.join(temporary,'automations.json')))[0];assert.equal(custom.repeat,'custom');assert.deepEqual(custom.days,[1]);assert.equal(new Date(custom.nextRun).getDay(),1);
 await js(`document.querySelector('.shortcut-card').click();document.getElementById('automation-edit').click()`);
 assert.equal(await js(`document.querySelector('[data-day="1"]').getAttribute('aria-pressed')`),'true');
 assert.equal(await js(`document.querySelector('[data-day="5"]').getAttribute('aria-pressed')`),'false');
 await js(`document.querySelector('[data-control="automation-repeat"] [data-value="once"]').click()`);
 assert.equal(await js(`document.getElementById('automation-weekdays').hidden`),true);
 assert.equal(await js(`document.querySelector('[data-value="once"]').textContent`),'Never');
 await js(`document.getElementById('automation-form').requestSubmit()`);await wait(`!document.getElementById('automation-editor').open`);
 assert.equal(JSON.parse(fs.readFileSync(path.join(temporary,'automations.json')))[0].repeat,'once');

 await js(`document.querySelector('.shortcut-card').click();document.getElementById('automation-edit').click();document.getElementById('automation-add-action').click();document.getElementById('automation-command-1').value='say Second';document.getElementById('automation-add-action').click();document.getElementById('automation-command-2').value='say Third';document.querySelector('[data-action-block="2"] .action-move-up').click();`);
 assert.deepEqual(await js(`[...document.querySelectorAll('.action-command')].map(node=>node.value)`),['','say Third','say Second']);
 await js(`document.getElementById('automation-form').requestSubmit()`);await wait(`!document.getElementById('automation-editor').open`);
 const sequence=JSON.parse(fs.readFileSync(path.join(temporary,'automations.json')))[0];assert.equal(sequence.actions.length,3);assert.equal(sequence.actions[1].command,'say Third');
 await js(`document.querySelector('.shortcut-card').click();document.getElementById('automation-edit').click();document.querySelector('[data-action-block="1"] .action-remove').click()`);
 assert.equal(await js(`document.querySelectorAll('[data-action-block]').length`),2);
 assert.equal(await js(`document.getElementById('automation-command-1').value`),'say Second');
 await js(`const transfer=new DataTransfer();document.querySelector('[data-action-block="1"] .action-drag-handle').dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));document.querySelector('[data-action-block="0"]').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer}));`);
 assert.equal(await js(`document.getElementById('automation-command').value`),'say Second');
 assert.equal(await js(`document.querySelector('[data-action-block="0"] .action-move-up').disabled`),true);
 console.log('Automation UI passed: cards, segmented controls, custom calendar, persistence, editing, search, deletion, 3px scrollbars.');clearTimeout(timeout);app.exit(0);
 }catch(error){console.error(error);clearTimeout(timeout);app.exit(1);}
});
