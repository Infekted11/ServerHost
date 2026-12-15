(() => {
  const el = id => document.getElementById(id);
  const names = { start: 'Start server', stop: 'Stop server', command: 'Run command' };
  const repeats = {once:'Never', hourly:'Every hour', daily:'Every day', weekly:'Every week', custom:'Custom'};
  let items = [], pending = false, editing = null, selected = null, signature = '', chosen = new Date(), month = new Date();
  const stepsOf = item => item.actions || [{action:item.action,command:item.command || ''}];
  const actionLabel = step => step.action === 'command' ? step.command : names[step.action];
  const titleOf = item => stepsOf(item).map(actionLabel).join(' → ');
  let actionBlocks = [], dragged = null;
  function readActions() { return [...el('automation-actions').querySelectorAll('[data-action-block]')].map(block => ({ action: block.querySelector('.action-kind').value, command: block.querySelector('.action-command').value })); }
  function moveAction(index, destination) { actionBlocks = readActions(); const [step] = actionBlocks.splice(index, 1); actionBlocks.splice(destination, 0, step); renderActions(); el('automation-actions').children[destination]?.querySelector('.action-move-up').focus(); }
  function renderActions() {
    const container = el('automation-actions'); container.replaceChildren();
    actionBlocks.forEach((step,index) => {
      const block = document.createElement('section'); block.className = 'shortcut-block automation-action-block'; block.dataset.actionBlock = String(index);
      const body = document.createElement('div');
      const heading = document.createElement('div'); heading.className = 'action-block-heading';
      const handle = text('button','⋮⋮','action-drag-handle'); handle.type='button';handle.draggable=true;handle.setAttribute('aria-label','Drag action ' + (index+1) + ' to reorder');
      handle.ondragstart = event => { dragged=index; event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(index));block.classList.add('dragging'); };
      handle.ondragend = () => { dragged=null;container.querySelectorAll('.drag-over,.dragging').forEach(node=>node.classList.remove('drag-over','dragging')); };
      block.ondragover = event => { if(dragged===null)return;event.preventDefault();event.dataTransfer.dropEffect='move';block.classList.add('drag-over'); };
      block.ondragleave = event => {if(!block.contains(event.relatedTarget))block.classList.remove('drag-over');};
      block.ondrop = event => {event.preventDefault();if(dragged!==null){const source=dragged;dragged=null;moveAction(source,index);}};
      const controls=document.createElement('div');controls.className='action-block-controls';
      for(const [label,symbol,cls,disabled,click] of [
        ['Move action '+(index+1)+' up','↑','action-move-up',index===0,()=>moveAction(index,index-1)],
        ['Move action '+(index+1)+' down','↓','action-move-down',index===actionBlocks.length-1,()=>moveAction(index,index+1)],
        ['Remove action '+(index+1),'×','action-remove',actionBlocks.length===1,()=>{actionBlocks=readActions();actionBlocks.splice(index,1);renderActions();}]
      ]) {const button=text('button',symbol,cls);button.type='button';button.disabled=disabled;button.setAttribute('aria-label',label);button.onclick=click;controls.append(button);}
      heading.append(handle,text('h3','Action '+(index+1)),controls);
      const kind=document.createElement('input');kind.type='hidden';kind.className='action-kind';kind.value=step.action;kind.id=index===0?'automation-action':'automation-action-'+index;
      const segments=document.createElement('div');segments.className='shortcut-segments';segments.dataset.control=kind.id;segments.setAttribute('role','group');segments.setAttribute('aria-label','Action '+(index+1)+' type');
      const commandLabel=text('label','Minecraft command');commandLabel.hidden=step.action!=='command';if(index===0)commandLabel.id='automation-command-label';
      const command=document.createElement('input');command.className='action-command';command.id=index===0?'automation-command':'automation-command-'+index;command.value=step.command || '';command.maxLength=1000;command.placeholder='say Scheduled message';command.required=step.action==='command';command.spellcheck=false;commandLabel.append(command);
      for(const [value,label] of [['stop','Stop server'],['start','Start server'],['command','Command']]) {const button=text('button',label);button.type='button';button.dataset.value=value;button.setAttribute('aria-pressed',String(step.action===value));button.onclick=()=>{kind.value=value;segments.querySelectorAll('button').forEach(node=>node.setAttribute('aria-pressed',String(node===button)));commandLabel.hidden=value!=='command';command.required=value==='command';};segments.append(button);}
      body.append(heading,kind,segments,commandLabel);block.append(body);container.append(block);
    });
    el('automation-add-action').disabled=actionBlocks.length>=50;
  }
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let weekdays = new Set();
  function repeatLabel(item) { return item.repeat === 'custom' ? (item.days || []).map(day => dayNames[day]).join(', ') : item.repeat === 'once' ? 'Never (runs once)' : repeats[item.repeat]; }
  function syncWeekdays() { document.querySelectorAll('[data-day]').forEach(button => button.setAttribute('aria-pressed', String(weekdays.has(Number(button.dataset.day))))); }
  const icon = name => window.hostIcons.svg(name);
  function text(tag, value, cls) { const node = document.createElement(tag); node.textContent = value; if (cls) node.className = cls; return node; }
  function render(next = items) {
    items = next; const query = el('automation-search').value.toLowerCase();
    const filtered = items.filter(item => (titleOf(item) + ' ' + repeatLabel(item)).toLowerCase().includes(query));
    const key = JSON.stringify([items,query]); if (key === signature) return; signature = key;
    el('automation-count').textContent = `${items.length} automation${items.length === 1 ? '' : 's'}`;
    const list = el('automation-list'); list.replaceChildren();
    for (const item of filtered) {
      const card = document.createElement('button'); card.type = 'button'; card.className = 'shortcut-card shortcut-' + stepsOf(item)[0].action;
      const top = document.createElement('span'); top.className = 'shortcut-card-top'; top.append(icon(item.action === 'command' ? 'terminal' : item.action === 'start' ? 'play' : 'stop'), icon('more'));
      card.append(top, text('strong', titleOf(item)), text('span', repeatLabel(item), 'shortcut-card-repeat'), text('small', item.error ? 'Action failed · View details' : item.nextRun ? new Date(item.nextRun).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : 'Completed'));
      card.onclick = () => details(item.id); list.append(card);
    }
    if (!filtered.length) { const empty = document.createElement('div'); empty.className = 'shortcuts-empty'; empty.append(icon('refresh'),text('h3',query ? 'No matching automations' : 'Let your server take care of itself.'),text('p',query ? 'Try another search.' : 'Schedule a start, a graceful stop, or a Minecraft command.')); if(!query) {const add = text('button','Create Automation','shortcut-add');add.type='button';add.onclick=()=>editor();empty.append(add);}list.append(empty); }
  }
  function details(id) {
    selected = id; const item = items.find(value => value.id === id); if(!item)return;
    el('automation-details-title').textContent = 'Automation'; const body = el('automation-details-body');body.replaceChildren();
    for(const [label,value] of [...stepsOf(item).map((step,index)=>['Action '+(index+1),actionLabel(step)]),['Repeat',repeatLabel(item)],['Next run',item.nextRun?new Date(item.nextRun).toLocaleString():'Completed'],['Last run',item.lastRun?new Date(item.lastRun).toLocaleString():'Not run yet'],['Result',item.error || (item.lastRun?'Completed successfully':'Scheduled')]]) {const row=text('div','','shortcut-detail');row.append(text('span',label),text('strong',value));body.append(row);}
    el('automation-details').showModal();
  }
  function syncSegments() {
    el('automation-weekdays').hidden = el('automation-repeat').value !== 'custom';
    document.querySelectorAll('[data-control]').forEach(group=>group.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.value===el(group.dataset.control).value))));

  }
  function syncDate() {
    const pad=n=>String(n).padStart(2,'0');el('automation-time').value=`${chosen.getFullYear()}-${pad(chosen.getMonth()+1)}-${pad(chosen.getDate())}T${pad(chosen.getHours())}:${pad(chosen.getMinutes())}`;
    el('automation-date-toggle').textContent=chosen.toLocaleString([],{dateStyle:'medium',timeStyle:'short'});
    el('calendar-hour').value=chosen.getHours();el('calendar-minute').value=pad(chosen.getMinutes());
  }
  function calendar() {
    el('calendar-month').textContent=month.toLocaleString([],{month:'long',year:'numeric'});const grid=el('calendar-days');grid.replaceChildren();
    for(let i=0;i<new Date(month.getFullYear(),month.getMonth(),1).getDay();i++)grid.append(document.createElement('span'));
    const count=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();for(let day=1;day<=count;day++){const button=text('button',day);button.type='button';button.setAttribute('aria-label',new Date(month.getFullYear(),month.getMonth(),day).toLocaleDateString([],{dateStyle:'full'}));button.setAttribute('aria-pressed',String(chosen.getFullYear()===month.getFullYear()&&chosen.getMonth()===month.getMonth()&&chosen.getDate()===day));button.onclick=()=>{chosen.setFullYear(month.getFullYear(),month.getMonth(),day);syncDate();calendar();};grid.append(button);}
  }
  function editor(item = null) {
    editing=item?.id || null;el('automation-editor-title').textContent=item?'Edit Automation':'New Automation';el('automation-editor-error').textContent='';
    actionBlocks=item?stepsOf(item).map(step=>({...step})):[{action:'stop',command:''}];renderActions();el('automation-repeat').value=item?.repeat || 'once';
    weekdays = new Set(item?.days || []); syncWeekdays();
    chosen=new Date(item?.nextRun || Date.now()+3600000);chosen.setSeconds(0,0);month=new Date(chosen.getFullYear(),chosen.getMonth(),1);syncDate();calendar();syncSegments();el('automation-date-picker').hidden=true;el('automation-date-toggle').setAttribute('aria-expanded','false');el('automation-editor').showModal();
  }
  async function refresh() {if(pending||el('view-automations').hidden)return;pending=true;try{render(await call('automations'));}catch(error){showError(error);}finally{pending=false;}}
  document.querySelectorAll('[data-day]').forEach(button => button.onclick = () => { const day = Number(button.dataset.day); if (weekdays.has(day)) weekdays.delete(day); else weekdays.add(day); syncWeekdays(); });
  el('automation-add-action').onclick=()=>{actionBlocks=readActions();actionBlocks.push({action:'command',command:''});renderActions();el('automation-actions').lastElementChild.querySelector('.action-command').focus();};
  el('automation-new').onclick=()=>editor();el('automation-cancel').onclick=()=>el('automation-editor').close();el('automation-details-close').onclick=()=>el('automation-details').close();
  el('automation-edit').onclick=()=>{const item=items.find(value=>value.id===selected);el('automation-details').close();if(item)editor(item);};
  el('automation-delete').onclick=async()=>{try{render(await call('removeAutomation',selected));el('automation-details').close();}catch(error){showError(error);}};
  el('automation-search').oninput=()=>render();
  document.querySelectorAll('[data-control]').forEach(group=>group.addEventListener('click',event=>{const button=event.target.closest('button[data-value]');if(!button)return;el(group.dataset.control).value=button.dataset.value;syncSegments();}));
  el('automation-date-toggle').onclick=()=>{const open=el('automation-date-picker').hidden;el('automation-date-picker').hidden=!open;el('automation-date-toggle').setAttribute('aria-expanded',String(open));};
  el('calendar-prev').onclick=()=>{month.setMonth(month.getMonth()-1);calendar();};el('calendar-next').onclick=()=>{month.setMonth(month.getMonth()+1);calendar();};
  for(const id of ['calendar-hour','calendar-minute'])el(id).oninput=()=>{if(!el(id).checkValidity()||el(id).value==='')return;chosen.setHours(Number(el('calendar-hour').value),Number(el('calendar-minute').value));syncDate();};
  el('automation-form').onsubmit=async event=>{event.preventDefault();const button=el('automation-save');button.disabled=true;try{const value={actions:readActions(),repeat:el('automation-repeat').value,days:[...weekdays],time:new Date(el('automation-time').value).toISOString()};render(await (editing?call('updateAutomation',editing,value):call('addAutomation',value)));el('automation-editor').close();}catch(error){el('automation-editor-error').textContent=error.message;}finally{button.disabled=false;}};
  document.querySelector('[data-view="automations"]').addEventListener('click',refresh);setInterval(refresh,2000);
})();
