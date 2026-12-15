(() => {
  const panel = $('console-automations'), toggle = $('console-automations-toggle'), list = $('console-automation-list'), status = $('console-automation-status');
  const names = {start:'Start server',stop:'Stop server',command:'Run command'};
  let running = false, request = 0;
  async function load() {
    const version = ++request;
    try {
      const items = await call('automations'); if (version !== request) return;
      list.replaceChildren();
      if (!items.length) { const empty=document.createElement('p');empty.className='hint';empty.textContent='No automations yet. Create one in Workspace → Automations.';list.append(empty); }
      for (const item of items) {
        const steps=item.actions || [{action:item.action,command:item.command}];
        const button=document.createElement('button');button.type='button';button.className='console-automation-item';button.disabled=running;
        const symbol=window.hostIcons.svg('play');const detail=document.createElement('span');
        const title=document.createElement('strong');title.textContent=steps.map(step=>step.action==='command'?step.command:names[step.action]).join(' → ');
        const caption=document.createElement('small');caption.textContent=steps.length+' action'+(steps.length===1?'':'s')+' · Run now';detail.append(title,caption);button.append(symbol,detail);
        button.onclick=async()=>{
          if(running)return;running=true;status.textContent='Running automation…';panel.setAttribute('aria-busy','true');list.querySelectorAll('button').forEach(node=>node.disabled=true);
          try {await call('runAutomation',item.id);status.textContent='Automation finished.';}
          catch(error){status.textContent=error.message;showError(error);}
          finally{running=false;panel.setAttribute('aria-busy','false');list.querySelectorAll('button').forEach(node=>node.disabled=false);}
        };
        list.append(button);
      }
    } catch(error){status.textContent=error.message;}
  }
  function close(){panel.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Show automations');toggle.focus();}
  toggle.onclick=()=>{if(!panel.hidden){close();return;}panel.hidden=false;toggle.setAttribute('aria-expanded','true');toggle.setAttribute('aria-label','Hide automations');if(!running)status.textContent='';load();};
  $('console-automations-close').onclick=close;
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close();}});
})();
