'use strict';
// Fake-Chrome harness: loads background.js in a sandbox where storage, alarms,
// notifications, runtime and tabs are simulated. The virtual clock controls
// Date.now(), alarms fire only when the test says so, and notification buttons
// can be clicked programmatically. Everything runs offline with no dependencies.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const RealDate = Date;
const BACKGROUND_SRC = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');

const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function createEnv(startMs) {
  const clock = { now: startMs };
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() { return clock.now; }
  }

  const pendingStorageEvents = [];
  const listeners = { storage: [], alarm: [], button: [], clicked: [], installed: [], startup: [], message: [] };
  const db = { data: {}, alarms: new Map(), notifications: new Map(), popups: [], tabs: [], contexts: [], focused: [] };

  const chrome = {
    storage: {
      local: {
        async get(keys) {
          const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {});
          const out = {};
          for (const key of list) {
            if (db.data[key] !== undefined) out[key] = clone(db.data[key]);
          }
          return out;
        },
        async set(items) {
          const changes = {};
          for (const [key, value] of Object.entries(items)) {
            changes[key] = { newValue: clone(value) };
            db.data[key] = clone(value);
          }
          pendingStorageEvents.push(changes);
        }
      },
      onChanged: { addListener(fn) { listeners.storage.push(fn); } }
    },
    alarms: {
      async create(name, info = {}) {
        db.alarms.delete(name);
        db.alarms.set(name, {
          when: typeof info.when === 'number' ? info.when : undefined,
          period: info.periodInMinutes
        });
      },
      async clear(name) { return db.alarms.delete(name); },
      async getAll() {
        return [...db.alarms.entries()].map(([name, alarm]) => ({ name, scheduledTime: alarm.when, ...alarm }));
      },
      onAlarm: { addListener(fn) { listeners.alarm.push(fn); } }
    },
    notifications: {
      // On Windows, reusing the id of a notification that is still in the notification center
      // updates it silently, so only a new id pops up.
      async create(id, options) {
        if (!db.notifications.has(id)) db.popups.push({ id, title: options.title });
        db.notifications.set(id, clone(options));
      },
      async clear(id) { return db.notifications.delete(id); },
      async getAll() {
        const out = {};
        for (const id of db.notifications.keys()) out[id] = true;
        return out;
      },
      onButtonClicked: { addListener(fn) { listeners.button.push(fn); } },
      onClicked: { addListener(fn) { listeners.clicked.push(fn); } }
    },
    runtime: {
      onInstalled: { addListener(fn) { listeners.installed.push(fn); } },
      onStartup: { addListener(fn) { listeners.startup.push(fn); } },
      onMessage: { addListener(fn) { listeners.message.push(fn); } },
      getURL: file => `chrome-extension://offline-workspace/${file}`,
      async getContexts() { return clone(db.contexts); }
    },
    tabs: {
      async create(props) {
        db.tabs.push(props);
        return { id: db.tabs.length };
      },
      async update(tabId, props) { db.focused.push({ tabId, ...props }); }
    },
    windows: {
      async get(windowId) { return { id: windowId, state: db.windowState }; },
      async update(windowId, props) { db.focused.push({ windowId, ...props }); }
    }
  };

  const sandbox = {
    chrome,
    crypto,
    console: { log() {}, warn() {}, error() {} },
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout: () => {},
    Date: FakeDate,
    importScripts: file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox, { filename: file })
  };
  vm.createContext(sandbox);
  vm.runInContext(BACKGROUND_SRC, sandbox, { filename: 'background.js' });

  async function flush(rounds = 35) {
    for (let i = 0; i < rounds; i += 1) {
      while (pendingStorageEvents.length) {
        const changes = pendingStorageEvents.shift();
        for (const fn of listeners.storage) fn(clone(changes));
      }
      await new Promise(resolve => setImmediate(resolve));
    }
  }

  async function invokeAll(fns) {
    for (const fn of fns) fn();
    await flush();
  }

  return {
    clock,
    // --- virtual time ---
    advance: ms => { clock.now += ms; },
    // --- storage ---
    seed(obj) {
      for (const [key, value] of Object.entries(obj)) db.data[key] = clone(value);
    },
    async save(obj) {
      await chrome.storage.local.set(obj);
      await flush();
    },
    tasks: () => clone(db.data.tasks || []),
    task(id) { return (db.data.tasks || []).find(item => item.id === id); },
    countdown: () => clone(db.data.countdown || {}),
    // --- alarms ---
    alarmsAll: () => [...db.alarms.entries()].map(([name, alarm]) => ({ name, ...alarm })),
    alarmByName(name) {
      const alarm = db.alarms.get(name);
      return alarm ? { name, ...alarm } : undefined;
    },
    async fireDueOnce() {
      const due = [...db.alarms.entries()]
        .filter(([, alarm]) => alarm.when !== undefined && alarm.when <= clock.now)
        .sort((first, second) => first[1].when - second[1].when);
      if (!due.length) return null;
      const [name, alarm] = due[0];
      if (alarm.period !== undefined) db.alarms.set(name, { ...alarm, when: clock.now + alarm.period * 60000 });
      else db.alarms.delete(name);
      for (const fn of listeners.alarm) fn({ name });
      await flush();
      return name;
    },
    async fireAllDue(limit = 40) {
      const fired = [];
      let name;
      while ((name = await this.fireDueOnce())) {
        fired.push(name);
        if (fired.length >= limit) throw new Error(`alarm storm: more than ${limit} alarms fired`);
      }
      return fired;
    },
    // --- notifications ---
    notificationsAll: () => new Map(db.notifications),
    notification(id) { return db.notifications.get(id); },
    async clickButton(id, index) {
      for (const fn of listeners.button) fn(id, index);
      await flush();
    },
    popups: () => clone(db.popups),
    async dismiss(id) { db.notifications.delete(id); },
    async bodyClick(id) {
      for (const fn of listeners.clicked) fn(id);
      await flush();
    },
    // --- lifecycle and messages ---
    onInstalled: () => invokeAll(listeners.installed),
    onStartup: () => invokeAll(listeners.startup),
    async send(message) {
      let response;
      let receivedResponse = false;
      let responseChannelKeptOpen = false;
      const sendResponse = value => {
        response = clone(value);
        receivedResponse = true;
      };
      for (const fn of listeners.message) {
        if (fn(clone(message), {}, sendResponse) === true) responseChannelKeptOpen = true;
      }
      await flush();
      if (responseChannelKeptOpen && !receivedResponse) throw new Error('message listener kept the channel open without responding');
      return response;
    },
    tabsOpened: () => clone(db.tabs),
    setContexts(contexts, windowState = 'normal') { Object.assign(db, { contexts, windowState }); },
    focused: () => clone(db.focused)
  };
}

// ISO string for an absolute millisecond timestamp (uses the host clock, not the fake one).
const isoAt = ms => new RealDate(ms).toISOString();

module.exports = { createEnv, isoAt, RealDate };
