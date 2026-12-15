const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const repeats = ['once', 'hourly', 'daily', 'weekly', 'custom'];
function actionsOf(item) { return item.actions || [{ action: item.action, command: item.command || '' }]; }
function validateActions(input) {
  const actions = actionsOf(input);
  if (!Array.isArray(actions) || !actions.length || actions.length > 50) throw new Error('Add between 1 and 50 actions.');
  return actions.map(step => {
    if (!step || !['start', 'stop', 'command'].includes(step.action)) throw new Error('Choose a valid server action.');
    const command = step.action === 'command' ? step.command : '';
    if (typeof command !== 'string' || (step.action === 'command' && (!command.trim().replace(/^\//, '') || /[\r\n]/.test(command) || command.length > 1000))) throw new Error('Enter one Minecraft command per block.');
    return { action: step.action, command: command.trim() };
  });
}
function nextTime(time, repeat, now, days = []) {
  if (repeat === 'custom') {
    if (!days.length) throw new Error('Choose at least one weekday.');
    const clock = new Date(time), candidate = new Date(Math.max(time, now));
    candidate.setHours(clock.getHours(), clock.getMinutes(), clock.getSeconds(), clock.getMilliseconds());
    while (candidate.getTime() <= now || candidate.getTime() < time || !days.includes(candidate.getDay())) {
      candidate.setDate(candidate.getDate() + 1);
      candidate.setHours(clock.getHours(), clock.getMinutes(), clock.getSeconds(), clock.getMilliseconds());
    }
    return candidate.getTime();
  }
  const date = new Date(time);
  if (repeat === 'hourly') return time + (Math.floor((now - time) / 3600000) + 1) * 3600000;
  while (date.getTime() <= now) date.setDate(date.getDate() + (repeat === 'weekly' ? 7 : 1));
  return date.getTime();
}
class Automations {
  constructor(file, execute, now = Date.now) {
    this.file = file; this.execute = execute; this.now = now; this.items = []; this.busy = false;
    try { const saved = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(saved)) this.items = saved; } catch {}
  }
  list() { return this.items.map(item => ({ ...item })); }
  persist() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); const temp = this.file + '.tmp'; fs.writeFileSync(temp, JSON.stringify(this.items, null, 2)); fs.renameSync(temp, this.file); }
  add(input, id = null) {
    const existing = id === null ? null : this.items.find(item => item.id === id);
    if (id !== null && !existing) throw new Error("Automation no longer exists.");
    if (!input || !repeats.includes(input.repeat)) throw new Error('Choose an action and repetition.');
    const time = Date.parse(input.time);
    if (!Number.isFinite(time) || time <= this.now()) throw new Error('Choose a future date and time.');
    const days = input.repeat === 'custom' ? input.days : [];
    if (!Array.isArray(days) || (input.repeat === 'custom' && !days.length) || days.some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('Choose at least one valid weekday.');
    const weekdays = [...new Set(days)].sort((a, b) => a - b);
    const actions = validateActions(input);
    const item = { id: existing?.id || randomUUID(), actions, action: actions[0].action, command: actions[0].command, repeat: input.repeat, days: weekdays, nextRun: input.repeat === 'custom' ? nextTime(time, 'custom', time - 1, weekdays) : time, lastRun: existing?.lastRun || null, error: '' };
    const previous = this.items; this.items = existing ? this.items.map(value => value.id === id ? item : value) : [...this.items, item]; try { this.persist(); } catch (error) { this.items = previous; throw error; } return this.list();
  }
  remove(id) { const previous = this.items; this.items = this.items.filter(item => item.id !== id); try { this.persist(); } catch (error) { this.items = previous; throw error; } return this.list(); }
  async runItem(item) {
    const actions = actionsOf(item).map(step => ({ ...step }));
    let failure = null;
    try {
      for (let index = 0; index < actions.length; index++) {
        try { await this.execute(actions[index]); }
        catch (error) { throw new Error('Action ' + (index + 1) + ': ' + error.message); }
      }
      item.error = '';
    } catch (error) { item.error = error.message; failure = error; }
    item.lastRun = this.now(); this.persist();
    if (failure) throw failure;
    return this.list();
  }
  async run(id) {
    if (this.busy) throw new Error('An automation is already running.');
    const item = this.items.find(value => value.id === id);
    if (!item) throw new Error('Automation no longer exists.');
    this.busy = true;
    try { return await this.runItem(item); } finally { this.busy = false; }
  }
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      for (const item of this.items) {
        const now = this.now(); if (item.nextRun === null || item.nextRun > now) continue;
        const previous = item.nextRun;
        item.nextRun = item.repeat === 'once' ? null : nextTime(previous, item.repeat, now, item.days);
        try { this.persist(); } catch (error) { item.nextRun = previous; throw error; }
        try { await this.runItem(item); } catch {}

      }
    } finally { this.busy = false; }
  }
}
module.exports = { Automations, nextTime, actionsOf };
