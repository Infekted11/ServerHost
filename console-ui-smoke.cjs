const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict');
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'console-ui-'));
app.setPath('userData',temporary);app.requestSingleInstanceLock=()=>true;require('./main.cjs');
app.whenReady().then(async()=>{
 const timeout=setTimeout(()=>app.exit(1),20000);
 try{
 const win=BrowserWindow.getAllWindows()[0];if(win.webContents.isLoading())await new Promise(resolve=>win.webContents.once('did-finish-load',resolve));const js=code=>win.webContents.executeJavaScript(code);
 const wait=async expr=>{for(let i=0;i<100;i++){if(await js(expr))return;await new Promise(resolve=>setTimeout(resolve,30));}throw Error('Timed out: '+expr);};await wait('state?.config');
 ipcMain.removeHandler('command');ipcMain.handle('command',(_,value)=>value==='fail'?{ok:false,error:'Rejected'}:{ok:true});
 await js(`$('command').disabled=false;$('command').value='say First';$('command-form').requestSubmit()`);await wait(`$('command').value===''`);
 await js(`$('command').value='say Second';$('command-form').requestSubmit()`);await wait(`$('command').value===''`);
 await js(`$('command').value='draft';$('command').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}))`);assert.equal(await js(`$('command').value`),'say Second');
 await js(`$('command').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}))`);assert.equal(await js(`$('command').value`),'say First');
 await js(`$('command').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));$('command').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));$('command').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))`);assert.equal(await js(`$('command').value`),'draft');
 await js(`$('command').value='fail';$('command-form').requestSubmit()`);await wait(`$('notice-text').textContent==='Rejected'`);assert.equal(await js(`$('command').value`),'fail');
 await js(`$('console-automations-toggle').click()`);await wait(`$('console-automation-list').textContent.includes('No automations yet')`);
 const item=await js(`call('addAutomation',{action:'stop',repeat:'once',time:new Date(Date.now()+3600000).toISOString()})`);const nextRun=item[0].nextRun;
 await js(`$('console-automations-toggle').click();$('console-automations-toggle').click()`);await wait(`document.querySelector('.console-automation-item')`);
 assert.equal(await js(`$('console-automations-toggle').getAttribute('aria-expanded')`),'true');
 await js(`document.querySelector('.console-automation-item').click()`);await wait(`$('console-automation-status').textContent==='Automation finished.'`);
 const saved=JSON.parse(fs.readFileSync(path.join(temporary,'automations.json')))[0];assert.equal(saved.nextRun,nextRun);assert.ok(saved.lastRun);
 await js(`$('console-automations').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);assert.equal(await js(`$('console-automations').hidden`),true);
 assert.equal(await js(`document.activeElement.id`),'console-automations-toggle');
 console.log('Console UI passed: command history, draft restoration, failed submission, automation picker, manual execution, schedule preservation, Escape.');clearTimeout(timeout);app.exit(0);
 }catch(error){console.error(error);clearTimeout(timeout);app.exit(1);}
});
