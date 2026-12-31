const FONT_OPTIONS = [
  ['Arial', 'Arial, sans-serif'], ['Calibri', 'Calibri, sans-serif'], ['Cambria', 'Cambria, serif'],
  ['Candara', 'Candara, sans-serif'], ['Comic Sans MS', '"Comic Sans MS", cursive'], ['Consolas', 'Consolas, monospace'],
  ['Courier New', '"Courier New", monospace'], ['Georgia', 'Georgia, serif'], ['Helvetica', 'Helvetica, sans-serif'],
  ['Impact', 'Impact, sans-serif'], ['Inter', 'Inter, sans-serif'], ['Lucida Console', '"Lucida Console", monospace'],
  ['Lucida Sans', '"Lucida Sans", sans-serif'], ['Merriweather', 'Merriweather, serif'], ['Monaco', 'Monaco, monospace'],
  ['Montserrat', 'Montserrat, sans-serif'], ['Nunito', 'Nunito, sans-serif'], ['Palatino', 'Palatino, serif'],
  ['Roboto', 'Roboto, sans-serif'], ['Segoe UI', '"Segoe UI", sans-serif'], ['Tahoma', 'Tahoma, sans-serif'],
  ['Times New Roman', '"Times New Roman", serif'], ['Trebuchet MS', '"Trebuchet MS", sans-serif'],
  ['Verdana', 'Verdana, sans-serif'], ['Handlee', 'Handlee, cursive']
];
const STANDARD_COLORS = [
  ['Dark Red', '#B71C1C'],
  ['Red', '#E53935'],
  ['Orange', '#FF9800'],
  ['Yellow', '#FDD835'],
  ['Light Green', '#A7F3D0'],
  ['Green', '#4CAF50'],
  ['Teal', '#00BCD4'],
  ['Blue', '#2196F3'],
  ['Dark Blue', '#1565C0'],
  ['Purple', '#A855F7']
];
const LEGACY_COLORS = new Map([
  ['#8b0000', 'Dark Red'],
  ['#dc2626', 'Red'],
  ['#f97316', 'Orange'],
  ['#facc15', 'Yellow'],
  ['#86efac', 'Light Green'],
  ['#16a34a', 'Green'],
  ['#14b8a6', 'Teal'],
  ['#2563eb', 'Blue'],
  ['#123b66', 'Dark Blue'],
  ['#8b5cf6', 'Purple']
]);
const CALENDAR_PIXELS_PER_MINUTE = 2;
let state;
const defaultTimeOverride = (current = Date.now()) => {
  const date = new Date(current);
  const selectedMinutes = Math.max(480, Math.min(1320, date.getHours() * 60 + date.getMinutes()));
  return { enabled: false, startMinutes: 480, endMinutes: 1320, selectedMinutes };
};
function hueToHex(hue) {
  // HSL to hex with fixed saturation and lightness, so every hue is readable in both themes.
  const saturation = 0.7;
  const lightness = 0.55;
  const channel = offset => {
    const position = (offset + hue / 30) % 12;
    const value = lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(position - 3, 9 - position, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
}
// Picks a standard color no task uses yet, or a new custom color once all are taken.
function randomUnusedColor(tasks, random = Math.random) {
  const used = new Set(tasks.map(task => (task.color || '').toUpperCase()));
  const available = STANDARD_COLORS.map(([, hex]) => hex).filter(hex => !used.has(hex.toUpperCase()));
  if (available.length) return available[Math.floor(random() * available.length)];
  const firstHue = Math.floor(random() * 360);
  for (let step = 0; step < 360; step += 1) {
    const color = hueToHex((firstHue + step) % 360);
    if (!used.has(color)) return color;
  }
  return hueToHex(firstHue);
}
function previousTaskColor(tasks, title, excludeTaskId = null) {
  const normalizedTitle = title.trim().toLowerCase();
  if (!normalizedTitle) return null;
  for (let index = tasks.length - 1; index >= 0; index--) {
    const task = tasks[index];
    if (task.id === excludeTaskId) continue;
    if ((task.title || '').trim().toLowerCase() === normalizedTitle && /^#[0-9a-f]{6}$/i.test(task.color || '')) {
      return task.color;
    }
  }
  return null;
}
function newTaskColorForTitle(tasks, title, fallbackColor, manuallySelected = false, excludeTaskId = null) {
  if (manuallySelected) return null;
  return previousTaskColor(tasks, title, excludeTaskId) || fallbackColor;
}
function currentDate() { return new Date(state ? effectiveNow(state.settings) : Date.now()); }
function localDayKey(date = currentDate()) { return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`; }
function defaultCalendarStart(tasks = []) { const current = currentDate(); const currentMinutes = current.getHours() * 60 + current.getMinutes(); const starts = [Math.floor(currentMinutes / 30) * 30]; tasks.filter(task => isValidDate(task.start) && sameLocalDay(new Date(task.start), current)).forEach(task => { const start = new Date(task.start); starts.push(Math.floor((start.getHours() * 60 + start.getMinutes()) / 30) * 30); }); return Math.min(...starts, 8 * 60); }
const DEFAULT_STATE = {
  notes: [{ id: crypto.randomUUID(), title: 'Welcome note', blocks: [{ id: crypto.randomUUID(), title: 'Ideas', html: '<p>Start writing here.</p>', collapsed: false, width: 100, height: 180, fontFamily: 'Arial, sans-serif' }] }],
  tasks: [], stopwatch: { startedAt: null, elapsed: 0, laps: [] },
  countdown: { endsAt: null, remaining: 0, alarmActive: false, occurrence: null, dismissed: false },
  settings: { silentNotifications: false, theme: 'dark', timeOverride: defaultTimeOverride() },
  calendar: { visibleStart: defaultCalendarStart(), visibleStartUserSet: false }
};

let activeNoteId;
let editorSelection = null;
let stopwatchInterval;
let countdownInterval;
let calendarInterval;
let chartInterval;
let taskBeingEdited;
let taskEndInputEdited = false;
let taskFormBaseline = {};
let taskEditorRemovedBreaks = new Set();
let newTaskColorFallback;
let taskColorManuallySelected = false;
const STORAGE_KEYS = ['notes', 'tasks', 'stopwatch', 'countdown', 'settings', 'calendar'];
let calendarScrollTop = null; // null until the calendar first opens at the current time
let calendarDay;
const lastSavedJson = {
  notes: '',
  tasks: '',
  stopwatch: '',
  countdown: '',
  settings: '',
  calendar: ''
};
let selectedEditorImage = null;
let resizingEditorImage = false;
let resizeData = null;
const $ = selector => document.querySelector(selector);
const now = () => effectiveNow(state?.settings);
const clone = value => JSON.parse(JSON.stringify(value));

async function loadState() {
  const stored = await chrome.storage.local.get([...STORAGE_KEYS, 'todoState']);
  if (!stored.tasks && stored.todoState) {
    const legacy = stored.todoState;
    stored.notes = legacy.notes;
    stored.tasks = legacy.tasks;
    stored.stopwatch = legacy.stopwatch;
    stored.countdown = legacy.countdown;
    stored.settings = legacy.settings;
    stored.calendar = legacy.calendar;
    await chrome.storage.local.set({
      notes: stored.notes || clone(DEFAULT_STATE.notes),
      tasks: stored.tasks || clone(DEFAULT_STATE.tasks),
      stopwatch: stored.stopwatch || clone(DEFAULT_STATE.stopwatch),
      countdown: stored.countdown || clone(DEFAULT_STATE.countdown),
      settings: stored.settings || clone(DEFAULT_STATE.settings),
      calendar: stored.calendar || clone(DEFAULT_STATE.calendar)
    });
    // Everything was copied, and the old copy would keep deleted tasks.
    await chrome.storage.local.remove('todoState');
  }

  const storedTasks = Array.isArray(stored.tasks) ? stored.tasks : [];
  const keptTasks = tasksFromToday(storedTasks);
  state = {
    notes: Array.isArray(stored.notes) && stored.notes.length ? stored.notes : clone(DEFAULT_STATE.notes),
    tasks: keptTasks,
    stopwatch: stored.stopwatch || clone(DEFAULT_STATE.stopwatch),
    countdown: stored.countdown || clone(DEFAULT_STATE.countdown),
    settings: {
      ...clone(DEFAULT_STATE.settings),
      ...(stored.settings || {}),
      timeOverride: { ...defaultTimeOverride(), ...(stored.settings?.timeOverride || {}) }
    },
    calendar: { ...clone(DEFAULT_STATE.calendar), ...(stored.calendar || {}) }
  };


  applyTheme(state.settings.theme);
  applyBackgroundImage(state.settings.backgroundImageUrl);
  syncTimeOverrideControls();

  calendarDay = localDayKey();
  state.calendar = { ...clone(DEFAULT_STATE.calendar), visibleStart: defaultCalendarStart(state.tasks), visibleStartUserSet: false };

  activeNoteId = state.notes[0]?.id || null;

  for (const key of STORAGE_KEYS) {
    lastSavedJson[key] = stableJson(state[key]);
  }

  if (keptTasks.length !== storedTasks.length) await saveSlice('tasks');

  renderAll();
  startClockLoops();
}

// Chrome returns stored objects with sorted keys, so saved values are compared that way.
function stableJson(value) {
  return JSON.stringify(value, (key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]]))
    : item);
}
// Values this tab saved recently. Their change events can arrive after a newer save.
const recentWrites = new Set();
function isOwnWrite(key, json) {
  return json === lastSavedJson[key] || recentWrites.has(`${key}:${json}`);
}
// Applies outside changes to the existing note objects, which open editors hold on to.
function mergeById(current, incoming) {
  return incoming.map(item => {
    const existing = current.find(other => other.id === item.id);
    if (!existing) return item;
    const blocks = item.blocks && mergeById(existing.blocks || [], item.blocks);
    return Object.assign(existing, item, blocks && { blocks });
  });
}

const NOTES_SAVE_DELAY = 400;
let notesSaveTimer = null;
function saveSlice(key, message) {
  return saveSlices([key], message);
}

async function saveSlices(keys, message) {
  if (!state || !Array.isArray(keys)) return;
  if (keys.includes('notes')) {
    clearTimeout(notesSaveTimer);
    notesSaveTimer = null;
  }
  const payload = {};
  const previousJson = {};
  for (const key of keys) {
    previousJson[key] = lastSavedJson[key];
    lastSavedJson[key] = stableJson(state[key]);
    payload[key] = state[key];
  }
  const writes = keys.map(key => `${key}:${lastSavedJson[key]}`);
  writes.forEach(write => recentWrites.add(write));
  try {
    await chrome.storage.local.set(payload);
  } catch (error) {
    console.error('Offline Workspace save error:', error);
    Object.assign(lastSavedJson, previousJson);
    setStatus('Save failed: your latest changes are not stored. Export a backup to keep them.');
    return;
  } finally {
    setTimeout(() => writes.forEach(write => recentWrites.delete(write)), 1000);
  }
  if (message) setStatus(message);
}

// Typing saves once the user pauses, because every save rewrites all notes and images.
function queueNotesSave() {
  clearTimeout(notesSaveTimer);
  notesSaveTimer = setTimeout(() => saveNotes(), NOTES_SAVE_DELAY);
}
function flushNotesSave() {
  if (notesSaveTimer !== null) saveNotes();
}

async function saveState(message) {
  await saveSlices(STORAGE_KEYS, message);
}

const saveNotes = msg => saveSlice('notes', msg);
const saveTasks = msg => saveSlice('tasks', msg);
const saveSettings = msg => saveSlice('settings', msg);
const saveStopwatch = msg => saveSlice('stopwatch', msg);
const saveCountdown = msg => saveSlice('countdown', msg);
const saveCalendar = msg => saveSlice('calendar', msg);

function getCaretCharacterOffsetWithin(element) {
  let caretOffset = 0;
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    const preCaretRange = range.cloneRange();
    preCaretRange.selectNodeContents(element);
    preCaretRange.setEnd(range.endContainer, range.endOffset);
    caretOffset = preCaretRange.toString().length;
  }
  return caretOffset;
}

function setCaretCharacterOffsetWithin(element, offset) {
  const createRange = (node, chars, range) => {
    if (!range) {
      range = document.createRange();
      range.selectNode(node);
      range.setStart(node, 0);
    }
    if (chars.count === 0) {
      range.setEnd(node, chars.count);
    } else if (node && chars.count > 0) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.textContent.length < chars.count) {
          chars.count -= node.textContent.length;
        } else {
          range.setEnd(node, chars.count);
          chars.count = 0;
        }
      } else {
        for (let lp = 0; lp < node.childNodes.length; lp++) {
          range = createRange(node.childNodes[lp], chars, range);
          if (chars.count === 0) break;
        }
      }
    }
    return range;
  };

  try {
    const sel = window.getSelection();
    if (offset >= 0 && element) {
      const range = createRange(element, { count: offset });
      if (range) {
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  } catch {
    // Graceful fallback if selection restoration is not supported
  }
}
let toastTimeout;
function showToast(message, dotColor) {
  const toast = document.getElementById('toast');
  const msgEl = document.getElementById('toastMsg');
  const dotEl = document.getElementById('toastDot');
  if (!toast || !msgEl) return;
  msgEl.textContent = message;
  if (dotEl) {
    if (dotColor) {
      dotEl.style.backgroundColor = dotColor;
    } else if (/fail|error|cannot|must|invalid|delete/i.test(message)) {
      dotEl.style.backgroundColor = '#EF4444';
    } else if (/saved|finish|complete/i.test(message)) {
      dotEl.style.backgroundColor = '#10B981';
    } else if (/pause/i.test(message)) {
      dotEl.style.backgroundColor = '#F59E0B';
    } else {
      dotEl.style.backgroundColor = '#60A5FA';
    }
  }
  toast.classList.add('is-visible');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 2500);
}
function setStatus(message) {
  const status = $('#app-status');
  if (status) status.textContent = message;
  if (message) showToast(message);
}
// Spreads the new theme out from the theme button.
function switchTheme(value) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion || !document.startViewTransition) return applyTheme(value);
  const rect = $('#theme-toggle').getBoundingClientRect();
  document.documentElement.style.setProperty('--spread-x', `${rect.left + rect.width / 2}px`);
  document.documentElement.style.setProperty('--spread-y', `${rect.top + rect.height / 2}px`);
  // Skipped if the tab is hidden meanwhile. The theme is applied either way.
  document.startViewTransition(() => applyTheme(value)).ready.catch(() => {});
}
function applyTheme(value) {
  const current = value === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', current);
  const toggle = $('#theme-toggle');
  if (toggle) {
    toggle.setAttribute('aria-label', `Switch to ${current === 'light' ? 'dark' : 'light'} theme`);
    toggle.title = `Switch to ${current === 'light' ? 'dark' : 'light'} theme`;
  }
  const select = $('#theme-select');
  if (select) select.value = current;
}
function applyBackgroundImage(value) {
  const url = typeof value === 'string' ? value.trim() : '';
  document.body.style.backgroundImage = url ? `url("${url.replaceAll('"', '%22')}")` : '';
  document.body.style.backgroundRepeat = url ? 'no-repeat' : '';
  document.body.style.backgroundSize = url ? 'cover' : '';
  document.body.style.backgroundPosition = url ? 'center' : '';
  document.body.style.backgroundAttachment = url ? 'fixed' : '';
}
function button(label, className = '') { const item = document.createElement('button'); item.type = 'button'; item.textContent = label; item.className = className; return item; }
function escapeHtml(value) { const item = document.createElement('div'); item.textContent = value || ''; return item.innerHTML; }

function renderAll() { renderNotes(); renderTasks(); renderLaps(); updateStopwatch(); updateCountdown(); }
function renderNotes() {
  const list = $('#note-list'); const panel = $('#note-editor-panel'); list.replaceChildren();
  state.notes.forEach(note => {
    const row = document.createElement('div'); row.className = 'note-list-row';
    const item = button(note.title || NOTE_TITLE_PLACEHOLDER, `note-list-item${note.id === activeNoteId ? ' is-active' : ''}`);
    item.addEventListener('click', () => { activeNoteId = note.id; renderNotes(); });
    const remove = button('', 'note-delete-button'); remove.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2M10 11v6M14 11v6"/></svg>'; remove.title = 'Delete note'; remove.setAttribute('aria-label', `Delete ${note.title || NOTE_TITLE_PLACEHOLDER}`);
    remove.addEventListener('click', event => { event.stopPropagation(); deleteNote(note); });
    row.append(item, remove); list.appendChild(row);
  });
  $('#new-note').onclick = () => addNote();
  const note = state.notes.find(item => item.id === activeNoteId) || state.notes[0]; activeNoteId = note.id; panel.replaceChildren();
  const heading = document.createElement('div'); heading.className = 'note-heading';
  const title = document.createElement('input'); title.className = 'note-title'; title.value = note.title || ''; title.placeholder = NOTE_TITLE_PLACEHOLDER; title.setAttribute('aria-label', 'Note title'); title.addEventListener('input', () => { note.title = title.value; renderNotesListOnly(); queueNotesSave(); });
  heading.append(title); panel.appendChild(heading);
  const blockList = document.createElement('div'); blockList.className = 'note-block-list';
  note.blocks.forEach((block, index) => blockList.appendChild(createBlock(note, block, index, blockList)));
  const add = button('+', 'add-box-button'); add.title = 'Add text box'; add.setAttribute('aria-label', 'Add text box');
  add.addEventListener('click', () => {
    note.blocks.push(newBlock()); saveNotes(); renderNotes();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reducedMotion ? 'auto' : 'smooth' });
  });
  panel.append(blockList, add);
}
// Shown for a note without a title.
const NOTE_TITLE_PLACEHOLDER = 'New note';
function addNote() {
  const note = { id: crypto.randomUUID(), title: '', blocks: [newBlock()] };
  state.notes.push(note); activeNoteId = note.id; saveNotes(); renderNotes(); $('.note-title').focus();
}
function deleteNote(note) {
  if (state.notes.length === 1) return setStatus('At least one note must remain.');
  if (!confirm(`Delete "${note.title || NOTE_TITLE_PLACEHOLDER}"?`)) return;
  state.notes = state.notes.filter(item => item.id !== note.id);
  if (activeNoteId === note.id) activeNoteId = state.notes[0].id;
  saveNotes('Note deleted'); renderNotes();
}
function newBlock() { return { id: crypto.randomUUID(), title: 'Text box', html: '', collapsed: false, width: 100, height: 180, fontFamily: 'Arial, sans-serif', fontSize: 18 }; }
function renderNotesListOnly() {
  const items = $('#note-list').querySelectorAll('.note-list-item');
  state.notes.forEach((note, index) => {
    if (items[index]) {
      items[index].textContent = note.title || NOTE_TITLE_PLACEHOLDER;
      items[index].classList.toggle('is-active', note.id === activeNoteId);
    }
  });
}
function createBlock(note, block, index, blockList) {
  const wrapper = document.createElement('div'); wrapper.className = 'editor-wrapper';
  wrapper.dataset.blockId = block.id;
  const drag = button('⠿', 'drag-handle'); drag.title = 'Move text box'; drag.setAttribute('aria-label', 'Move text box');
  const article = document.createElement('article'); article.className = `editor-card${block.collapsed ? ' is-collapsed' : ''}`; article.style.width = `${block.width || 100}%`;
  const toolbar = document.createElement('div'); toolbar.className = 'editor-toolbar';
  const blockTitle = document.createElement('input'); blockTitle.className = 'block-title'; blockTitle.value = block.title || 'Text box'; blockTitle.setAttribute('aria-label', 'Text box title'); blockTitle.addEventListener('input', () => { block.title = blockTitle.value; queueNotesSave(); });
  const fontFamily = document.createElement('select'); fontFamily.className = 'font-family'; fontFamily.setAttribute('aria-label', 'Font family'); populateFonts(fontFamily, block);
  fontFamily.addEventListener('change', () => { rememberFont(fontFamily.value); if (!applyCommand('fontName', fontFamily.value, block)) { block.fontFamily = fontFamily.value; editor.style.fontFamily = fontFamily.value; } saveSlices(['notes', 'settings']); });
  const fontSize = document.createElement('input'); fontSize.className = 'font-size-input'; fontSize.type = 'number'; fontSize.min = '1'; fontSize.max = '200'; fontSize.step = '1'; fontSize.value = block.fontSize || 18; fontSize.setAttribute('aria-label', 'Font size in pixels'); fontSize.title = 'Font size in pixels';
  const decreaseFontSize = button('−', 'format-button font-size-button'); decreaseFontSize.title = 'Decrease font size'; decreaseFontSize.setAttribute('aria-label', 'Decrease font size');
  const increaseFontSize = button('+', 'format-button font-size-button'); increaseFontSize.title = 'Increase font size'; increaseFontSize.setAttribute('aria-label', 'Increase font size');
  [decreaseFontSize, increaseFontSize].forEach(item => item.addEventListener('mousedown', event => event.preventDefault()));
  decreaseFontSize.addEventListener('click', () => changeFontSize(block, fontSize, -1));
  increaseFontSize.addEventListener('click', () => changeFontSize(block, fontSize, 1));
  fontSize.addEventListener('change', () => setFontSize(block, fontSize));
  const color = colorControl(block, 'foreColor');
  const highlight = colorControl(block, 'hiliteColor');
  const collapse = button(block.collapsed ? 'Expand' : 'Collapse', 'icon'); collapse.addEventListener('click', () => { block.collapsed = !block.collapsed; saveNotes(); renderNotes(); });
  const remove = button('Delete', 'danger'); remove.addEventListener('click', () => { note.blocks = note.blocks.filter(item => item.id !== block.id); saveNotes(); renderNotes(); });
  toolbar.append(blockTitle, formatButton('B', 'Bold', 'bold'), formatButton('I', 'Italic', 'italic'), formatButton('U', 'Underline', 'underline'), formatButton('•', 'Bulleted list', 'insertUnorderedList'), formatButton('1.', 'Numbered list', 'insertOrderedList'), fontFamily, decreaseFontSize, fontSize, increaseFontSize, ...color, ...highlight, collapse, remove);
  const editor = document.createElement('div'); editor.className = 'wysiwyg'; editor.contentEditable = 'true'; editor.innerHTML = block.html || ''; editor.dataset.placeholder = 'Start typing...'; editor.style.fontFamily = block.fontFamily || 'Arial, sans-serif'; editor.style.fontSize = `${block.fontSize || 18}px`; editor.style.minHeight = `${block.height || 180}px`;
  prepareEditorImages(editor, block);
  editor.addEventListener('keyup', () => syncToolbar(editor, fontFamily, fontSize)); editor.addEventListener('mouseup', () => syncToolbar(editor, fontFamily, fontSize));
  editor.addEventListener('paste', event => handleEditorPaste(event, editor, block));
  editor.addEventListener('click', event => {
    const image = event.target.closest('.resizable-image');
    if (image && editor.contains(image)) selectEditorImage(image);
    else deselectEditorImage();
  });
  editor.addEventListener('keydown', event => {
    // Enter on an empty quote line ends the quote.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      const node = window.getSelection()?.anchorNode;
      const quote = (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest('blockquote');
      if (quote && editor.contains(quote) && !quote.textContent.trim() && !quote.querySelector('img')) {
        event.preventDefault();
        document.execCommand('formatBlock', false, 'div');
        return;
      }
    }
    if (selectedEditorImage && editor.contains(selectedEditorImage) && (event.key === 'Backspace' || event.key === 'Delete')) {
      event.preventDefault();
      selectedEditorImage.remove();
      deselectEditorImage();
      block.html = editorHtml(editor);
      saveNotes();
    }
  });
  editor.addEventListener('input', event => { applyTypingShortcut(editor, event); convertFontSizes(editor); convertDefaultColors(editor); syncFormatButtons(); block.html = editorHtml(editor); block.fontFamily = window.getComputedStyle(editor).fontFamily || block.fontFamily; block.height = editor.scrollHeight; queueNotesSave(); });
  editor.addEventListener('blur', () => { block.html = editorHtml(editor); saveNotes(); });
  if (block.collapsed) editor.hidden = true; article.append(toolbar, editor); wrapper.append(drag, article); enableBlockDragging(note, block, wrapper, drag, blockList); return wrapper;
}
function prepareEditorImages(editor, block) {
  [...editor.querySelectorAll('img')].forEach(image => {
    const existing = image.parentElement?.classList.contains('resizable-image') ? image.parentElement : null;
    if (existing) {
      if (!existing.querySelector('.image-resize-handle')) addImageResizeHandles(existing, editor, block);
      return;
    }
    wrapImage(editor, image, block);
  });
}
function wrapImage(editor, image, block) {
  const wrapper = document.createElement('span');
  wrapper.className = 'resizable-image';
  wrapper.contentEditable = 'false';
  wrapper.setAttribute('role', 'img');
  wrapper.setAttribute('aria-label', 'Resizable pasted image');
  image.draggable = false;
  image.removeAttribute('width');
  image.removeAttribute('height');
  image.replaceWith(wrapper);
  wrapper.appendChild(image);
  addImageResizeHandles(wrapper, editor, block);
  return wrapper;
}
function addImageResizeHandles(wrapper, editor, block) {
  ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].forEach(position => {
    const handle = document.createElement('span');
    handle.className = `image-resize-handle ${position}`;
    handle.addEventListener('pointerdown', event => startImageResize(event, wrapper, position, editor, block));
    wrapper.appendChild(handle);
  });
}
function selectEditorImage(wrapper) {
  deselectEditorImage();
  selectedEditorImage = wrapper;
  wrapper.classList.add('selected');
}
function deselectEditorImage() {
  selectedEditorImage?.classList.remove('selected');
  selectedEditorImage = null;
}
function startImageResize(event, wrapper, position, editor, block) {
  event.preventDefault();
  event.stopPropagation();
  selectEditorImage(wrapper);
  resizingEditorImage = true;
  const rect = wrapper.getBoundingClientRect();
  resizeData = { startX: event.clientX, startY: event.clientY, width: rect.width, height: rect.height, position, editor, block };
  document.addEventListener('pointermove', resizeImage);
  document.addEventListener('pointerup', stopImageResize);
  document.addEventListener('pointercancel', stopImageResize);
}
function resizeImage(event) {
  if (!resizingEditorImage || !resizeData || !selectedEditorImage) return;
  const { startX, startY, width: startWidth, height: startHeight, position, editor, block } = resizeData;
  const dx = event.clientX - startX;
  const dy = event.clientY - startY;
  const width = Math.max(50, startWidth + (position.includes('e') ? dx : position.includes('w') ? -dx : 0));
  const height = Math.max(50, startHeight + (position.includes('s') ? dy : position.includes('n') ? -dy : 0));
  selectedEditorImage.style.width = `${width}px`;
  selectedEditorImage.style.height = `${height}px`;
}
function stopImageResize() {
  if (resizeData) {
    resizeData.block.html = editorHtml(resizeData.editor);
    saveNotes();
  }
  resizingEditorImage = false;
  resizeData = null;
  document.removeEventListener('pointermove', resizeImage);
  document.removeEventListener('pointerup', stopImageResize);
  document.removeEventListener('pointercancel', stopImageResize);
}
function editorHtml(editor) {
  const copy = editor.cloneNode(true);
  copy.querySelectorAll('.image-resize-handle').forEach(handle => handle.remove());
  return copy.innerHTML;
}
function handleEditorPaste(event, editor, block) {
  const clipboard = event.clipboardData;
  const imageItem = [...(clipboard?.items || [])].find(item => item.type.startsWith('image/'));
  const file = imageItem?.getAsFile() || [...(clipboard?.files || [])].find(item => item.type.startsWith('image/'));
  const html = clipboard?.getData('text/html') || '';
  const htmlImage = html ? new DOMParser().parseFromString(html, 'text/html').querySelector('img') : null;
  // Linked web images are not loaded, because the extension never uses the network.
  const htmlSource = htmlImage?.getAttribute('src') || '';
  const imageSource = htmlSource.startsWith('data:image/') ? htmlSource : null;
  if (!file && !imageSource) {
    event.preventDefault();
    const text = clipboard?.getData('text/plain') || '';
    if (text) document.execCommand('insertText', false, text);
    else if (htmlImage) setStatus('Cannot paste a linked image. Use "Copy image" or a screenshot instead.');
    return;
  }
  event.preventDefault();
  const insertImage = source => {
    const image = document.createElement('img');
    image.src = source;
    image.alt = htmlImage?.getAttribute('alt') || 'Pasted image';
    const range = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0) : null;
    const wrapper = wrapImage(editor, image, block);
    if (!range || !editor.contains(range.commonAncestorContainer)) {
      editor.append(document.createElement('br'), wrapper);
    } else {
      range.deleteContents();
      range.insertNode(wrapper);
      range.setStartAfter(wrapper);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    block.html = editorHtml(editor);
    saveNotes();
  };
  if (!file) {
    insertImage(imageSource);
    return;
  }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    if (typeof reader.result === 'string') insertImage(reader.result);
  });
  reader.readAsDataURL(file);
}
function enableBlockDragging(note, block, wrapper, drag, blockList) {
  drag.addEventListener('pointerdown', event => {
    event.preventDefault();
    const rect = wrapper.getBoundingClientRect();
    const placeholder = document.createElement('div'); placeholder.className = 'editor-placeholder'; placeholder.style.height = `${rect.height}px`;
    blockList.insertBefore(placeholder, wrapper.nextSibling);
    wrapper.classList.add('is-dragging'); wrapper.style.width = `${rect.width}px`; wrapper.style.left = `${rect.left}px`; wrapper.style.top = `${rect.top}px`;
    document.body.appendChild(wrapper);
    const offsetY = event.clientY - rect.top;
    const move = moveEvent => {
      wrapper.style.top = `${moveEvent.clientY - offsetY}px`;
      [...blockList.children].filter(item => item !== wrapper && item !== placeholder).some(item => {
        const itemRect = item.getBoundingClientRect();
        if (moveEvent.clientY < itemRect.top + itemRect.height / 2) { blockList.insertBefore(placeholder, item); return true; }
        return false;
      }) || blockList.appendChild(placeholder);
    };
    const stop = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', stop);
      blockList.insertBefore(wrapper, placeholder);
      wrapper.classList.remove('is-dragging'); wrapper.style.width = ''; wrapper.style.left = ''; wrapper.style.top = '';
      placeholder.remove();
      const order = [...blockList.querySelectorAll('.editor-wrapper')].map(item => item.dataset.blockId);
      const reordered = order.map(id => note.blocks.find(item => item.id === id)).filter(Boolean);
      if (reordered.length === note.blocks.length) { note.blocks = reordered; saveNotes(); renderNotes(); }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', stop, { once: true });
  });
}
function fontEntries(block) {
  const recent = Array.isArray(state.settings.recentFonts) ? state.settings.recentFonts : [];
  const values = [...recent, block.fontFamily || 'Arial, sans-serif', ...FONT_OPTIONS.map(item => item[1])].filter((value, index, list) => list.indexOf(value) === index);
  return values.map(value => FONT_OPTIONS.find(item => item[1] === value) || [value.split(',')[0].replaceAll('"', ''), value]);
}
function populateFonts(select, block) { select.replaceChildren(); fontEntries(block).forEach(([label, value], index) => { const option = new Option(label, value); option.style.fontFamily = value; option.selected = value === (block.fontFamily || 'Arial, sans-serif'); if (index === 0 && state.settings.recentFonts?.length) option.textContent = `Recently used: ${label}`; select.appendChild(option); }); }
function rememberFont(value) { state.settings.recentFonts = [value, ...(state.settings.recentFonts || []).filter(item => item !== value)].slice(0, 8); }
// Toolbar menus and number fields take focus from the editor, so remember its selection.
function rememberEditorSelection() {
  const selection = window.getSelection();
  if (!selection.rangeCount) return;
  const node = selection.anchorNode;
  const editor = (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest('.wysiwyg');
  if (!editor) return;
  const range = selection.getRangeAt(0).cloneRange();
  // Styles chosen at a caret wait here until text is typed or the caret moves.
  const pending = editorSelection?.editor === editor && sameRange(editorSelection.range, range) ? editorSelection.pending : {};
  editorSelection = { editor, range, pending };
}
function sameRange(first, second) {
  return first.startContainer === second.startContainer && first.startOffset === second.startOffset &&
    first.endContainer === second.endContainer && first.endOffset === second.endOffset;
}
// Returns the editor with its selection restored, or null when there is no text to format.
// A block limits this to that block's own editor.
function restoreEditorSelection(block = null) {
  // Selection events arrive late, so a click right after typing would find an old position.
  rememberEditorSelection();
  const { editor, range, pending } = editorSelection || {};
  if (!editor?.isConnected || !editor.contains(range.commonAncestorContainer)) return null;
  if (block && (editor.closest('.editor-wrapper').dataset.blockId !== block.id || !editor.textContent.trim())) return null;
  editor.focus();
  const selection = window.getSelection();
  // Replacing an unchanged selection would drop formatting chosen for the next typed text.
  if (!selection.rangeCount || !sameRange(selection.getRangeAt(0), range)) {
    selection.removeAllRanges();
    selection.addRange(range);
  }
  // Leaving the editor drops styles chosen at a caret, so choose them again.
  if (range.collapsed) Object.entries(pending).forEach(([command, value]) => document.execCommand(command, false, value));
  return editor;
}
function applyCommand(command, value = null, block = null) {
  const editor = restoreEditorSelection(block);
  if (!editor) return false;
  if (value !== null) editorSelection.pending[command] = value;
  const selection = window.getSelection();
  const caret = command.endsWith('List') && selection.isCollapsed && selection.anchorNode.nodeType === Node.TEXT_NODE ? getCaretCharacterOffsetWithin(editor) : null;
  document.execCommand(command, false, value);
  // Chrome moves the caret to the start of the line when it makes the first line a list.
  if (caret !== null && getCaretCharacterOffsetWithin(editor) !== caret) setCaretCharacterOffsetWithin(editor, caret);
  editor.dispatchEvent(new Event('input'));
  syncFormatButtons();
  return true;
}
// The browser command only knows sizes 1-7, so size 7 marks text to convert to pixels.
function convertFontSizes(editor) {
  if (!editor.dataset.fontSize) return;
  editor.querySelectorAll('font[size="7"]').forEach(item => { item.removeAttribute('size'); item.style.fontSize = `${editor.dataset.fontSize}px`; });
}
function setFontSize(block, input) {
  const value = Math.max(1, Math.min(200, Number.parseInt(input.value, 10) || block.fontSize || 18));
  input.value = value;
  const editor = input.closest('.editor-card').querySelector('.wysiwyg');
  editor.dataset.fontSize = value;
  if (applyCommand('fontSize', '7', block)) return;
  block.fontSize = value;
  editor.style.fontSize = `${value}px`;
  saveNotes();
}
function changeFontSize(block, input, delta) {
  input.value = Math.max(1, Math.min(200, (Number.parseInt(input.value, 10) || block.fontSize || 18) + delta));
  setFontSize(block, input);
}
function formatButton(label, title, command) { const item = button(label, 'format-button'); item.title = title; item.setAttribute('aria-label', title); item.dataset.format = command; item.setAttribute('aria-pressed', 'false'); item.addEventListener('mousedown', event => event.preventDefault()); item.addEventListener('click', () => applyCommand(command)); return item; }
// Marks the formats in use at the caret. Only the text box holding the caret has marked buttons.
function syncFormatButtons() {
  // Toolbar fields take the selection, but still act on the text box.
  if (document.activeElement?.closest('.editor-toolbar')) return;
  const node = window.getSelection()?.anchorNode;
  const current = (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest('.wysiwyg')?.closest('.editor-card');
  document.querySelectorAll('.editor-card').forEach(card => {
    card.querySelectorAll('[data-format]').forEach(item => item.setAttribute('aria-pressed', String(card === current && document.queryCommandState(item.dataset.format))));
    if (card !== current) card.querySelectorAll('.color-button').forEach(item => showButtonColor(item, ''));
  });
}
const COLOR_CONTROLS = {
  foreColor: { title: 'Text color', clear: 'Default color' },
  hiliteColor: { title: 'Highlight color', clear: 'No Color' }
};
// The browser cannot fully remove colors, so this one marks text whose color is to be removed.
const DEFAULT_COLOR_MARKER = '#010203';
function convertDefaultColors(editor) {
  editor.querySelectorAll(`font[color="${DEFAULT_COLOR_MARKER}"]`).forEach(item => { item.removeAttribute('color'); item.style.color = 'var(--ink)'; });
  editor.querySelectorAll('[style*="background-color: rgb(1, 2, 3)"]').forEach(item => {
    item.style.backgroundColor = '';
    moveOutOfHighlight(editor, item);
  });
}
// Splits highlighted elements around an item, keeping their other formatting on it.
function moveOutOfHighlight(editor, item) {
  const selection = window.getSelection();
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  const highlighted = () => {
    let outer = item.parentElement;
    while (outer !== editor && !outer.style.backgroundColor) outer = outer.parentElement;
    return outer === editor ? null : outer;
  };
  const isEmpty = node => !node.textContent && !node.querySelector('img');
  let moved = false;
  for (let outer = highlighted(); outer; outer = highlighted()) {
    const range = document.createRange();
    range.setStartAfter(item); range.setEndAfter(outer);
    const after = range.extractContents();
    range.setStartBefore(item); range.setEndAfter(outer);
    const middle = range.extractContents();
    middle.firstElementChild.style.backgroundColor = '';
    outer.after(middle, ...(isEmpty(after) ? [] : [after]));
    if (isEmpty(outer)) outer.remove();
    moved = true;
  }
  if (moved && editor.contains(anchorNode) && editor.contains(focusNode)) selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
}
// The same highlight colors as Word. styles.css keeps the text on each of them readable.
const HIGHLIGHT_COLORS = [
  ['Yellow', '#ffff00'], ['Bright Green', '#00ff00'], ['Turquoise', '#00ffff'], ['Pink', '#ff00ff'], ['Blue', '#0000ff'],
  ['Red', '#ff0000'], ['Dark Blue', '#000080'], ['Teal', '#008080'], ['Green', '#008000'], ['Violet', '#800080'],
  ['Dark Red', '#800000'], ['Dark Yellow', '#808000'], ['Gray 50%', '#808080'], ['Gray 25%', '#c0c0c0'], ['Black', '#000000']
];
function lastHighlight() {
  const saved = state.settings.lastHighlight;
  return HIGHLIGHT_COLORS.some(([, hex]) => hex === saved) ? saved : HIGHLIGHT_COLORS[0][1];
}
// Returns the button that applies the last used highlight, or removes it from text that has it.
function highlightButton() {
  const apply = button('', 'format-button highlight-apply');
  apply.title = 'Highlight'; apply.setAttribute('aria-label', 'Highlight');
  apply.innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><text x="0" y="12" font-size="11" font-family="Arial, sans-serif" fill="currentColor">ab</text><path d="M10.5 12.5 17 4l2.2 1.7-6.5 8.4-2.9 1.2z" fill="currentColor"/><rect class="highlight-bar" y="16" width="20" height="4"/></svg>';
  apply.querySelector('.highlight-bar').style.fill = lastHighlight();
  apply.addEventListener('mousedown', event => event.preventDefault());
  apply.addEventListener('click', () => {
    const card = apply.closest('.editor-card');
    const editor = card.querySelector('.wysiwyg');
    if (!window.getSelection().isCollapsed) syncColorButtons(editor);
    const active = card.querySelector('.color-button.is-highlight').dataset.color === normalizeColor(lastHighlight());
    applyColor(editor, 'hiliteColor', active ? null : lastHighlight());
  });
  return apply;
}
function rememberHighlight(hex) {
  state.settings.lastHighlight = hex;
  saveSlice('settings');
  document.querySelectorAll('.highlight-bar').forEach(bar => { bar.style.fill = hex; });
}
// Returns a toolbar button showing the color at the caret, and the palette it opens.
function colorControl(block, command) {
  const { title } = COLOR_CONTROLS[command];
  const isText = command === 'foreColor';
  const opener = button(isText ? 'A' : '▾', `format-button color-button ${isText ? 'is-text' : 'is-highlight'}`);
  opener.title = title; opener.setAttribute('aria-label', title); opener.dataset.command = command;
  opener.addEventListener('mousedown', event => event.preventDefault());
  const palette = document.createElement('div'); palette.className = `color-palette${isText ? '' : ' is-highlight-palette'}`; palette.popover = 'auto';
  palette.setAttribute('role', 'group'); palette.setAttribute('aria-label', title);
  opener.popoverTargetElement = palette;
  palette.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    fillColorPalette(palette, block, command, opener);
    const rect = (isText ? opener : opener.parentElement).getBoundingClientRect();
    palette.style.left = `${window.scrollX + Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - 228))}px`;
    palette.style.top = `${window.scrollY + rect.bottom + 6}px`;
  });
  if (isText) return [opener, palette];
  const split = document.createElement('span'); split.className = 'highlight-split';
  split.append(highlightButton(), opener);
  return [split, palette];
}
function fillColorPalette(palette, block, command, opener) {
  const editor = opener.closest('.editor-card').querySelector('.wysiwyg');
  const current = opener.dataset.color || '';
  const choose = value => { palette.hidePopover(); applyColor(editor, command, value); };
  const clear = button(COLOR_CONTROLS[command].clear, 'color-clear'); clear.setAttribute('aria-pressed', String(!current));
  clear.addEventListener('click', () => choose(null));
  const swatches = colors => {
    const row = document.createElement('div'); row.className = 'color-swatches';
    colors.forEach(([name, hex]) => {
      const swatch = button('', 'swatch-btn'); swatch.title = name; swatch.setAttribute('aria-label', name);
      swatch.style.backgroundColor = hex; swatch.style.setProperty('--swatch-color', hex);
      const active = swatch.style.backgroundColor === current;
      swatch.classList.toggle('is-active', active); swatch.setAttribute('aria-pressed', String(active));
      swatch.addEventListener('click', () => { if (command === 'hiliteColor') rememberHighlight(hex); choose(hex); });
      row.appendChild(swatch);
    });
    return row;
  };
  // Keeps the text selection visible while a color is chosen.
  const keepSelection = () => palette.querySelectorAll('button').forEach(item => item.addEventListener('mousedown', event => event.preventDefault()));
  if (command === 'hiliteColor') {
    palette.replaceChildren(swatches(HIGHLIGHT_COLORS), clear);
    keepSelection();
    return;
  }
  const recent = Array.isArray(state.settings.recentColors) ? state.settings.recentColors.filter(hex => /^#[0-9a-f]{6}$/i.test(hex)) : [];
  const custom = document.createElement('label'); custom.className = 'color-custom'; custom.textContent = 'Custom color';
  const input = document.createElement('input'); input.type = 'color'; input.value = recent[0] || STANDARD_COLORS[7][1];
  input.addEventListener('change', () => {
    state.settings.recentColors = [input.value, ...recent.filter(hex => hex !== input.value)].slice(0, 5);
    saveSlice('settings');
    choose(input.value);
  });
  custom.appendChild(input);
  palette.replaceChildren(clear, swatches(STANDARD_COLORS), ...(recent.length ? [swatches(recent.map(hex => [hex, hex]))] : []), custom);
  keepSelection();
}
// A null value removes the color. Without a caret in this text box, the color applies at its end.
function applyColor(editor, command, value) {
  if (editor.hidden) return;
  if (editorSelection?.editor !== editor || !editor.contains(editorSelection.range.commonAncestorContainer)) {
    editor.focus();
    const selection = window.getSelection(); selection.selectAllChildren(editor); selection.collapseToEnd();
    rememberEditorSelection();
  }
  applyCommand(command, value ?? DEFAULT_COLOR_MARKER);
  const opener = editor.closest('.editor-card').querySelector(`.color-button[data-command="${command}"]`);
  showButtonColor(opener, value || '');
}
// Equal colors read back from a style always have the same text.
function normalizeColor(color) {
  const probe = document.createElement('span'); probe.style.color = color;
  return probe.style.color;
}
function showButtonColor(opener, color) {
  opener.style.setProperty('--current-color', color || 'initial');
  opener.dataset.color = normalizeColor(color);
  opener.setAttribute('aria-pressed', String(Boolean(color)));
}
function syncColorButtons(editor) {
  const node = window.getSelection()?.anchorNode;
  if (!node || !editor.contains(node)) return;
  const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const textColor = window.getComputedStyle(element).color;
  let highlight = '';
  for (let item = element; item !== editor && !highlight; item = item.parentElement) {
    const background = window.getComputedStyle(item).backgroundColor;
    if (background !== 'rgba(0, 0, 0, 0)') highlight = background;
  }
  const card = editor.closest('.editor-card');
  showButtonColor(card.querySelector('.color-button.is-text'), textColor === normalizeColor(window.getComputedStyle(element).getPropertyValue('--ink').trim()) ? '' : textColor);
  showButtonColor(card.querySelector('.color-button.is-highlight'), highlight);
}
function syncToolbar(editor, select, sizeInput) {
  syncColorButtons(editor);
  const family = document.queryCommandValue('fontName');
  const option = [...select.options].find(item => item.value.toLowerCase().replaceAll('"', '') === family.toLowerCase().replaceAll('"', ''));
  if (option) select.value = option.value;
  if (sizeInput) {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const size = element && editor.contains(element) ? Number.parseFloat(window.getComputedStyle(element).fontSize) : Number.parseFloat(window.getComputedStyle(editor).fontSize);
    if (Number.isFinite(size)) sizeInput.value = Math.round(size);
  }
}
const BLOCK_SELECTOR = 'p, div, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, pre';
const BLOCK_SHORTCUTS = {
  '#': ['formatBlock', 'h1'], '##': ['formatBlock', 'h2'], '###': ['formatBlock', 'h3'], '>': ['formatBlock', 'blockquote'],
  '*': ['insertUnorderedList'], '-': ['insertUnorderedList'], '1.': ['insertOrderedList'], '1)': ['insertOrderedList']
};
const INLINE_SHORTCUTS = [
  [/(?<!\*)\*\*(?![\s*])([^*]*[^\s*])\*\*$/, 2, 'bold'],
  [/(?<!\*)\*(?![\s*])([^*]*[^\s*])\*$/, 1, 'italic'],
  [/(?<![\w_])_(?![\s_])([^_]*[^\s_])_$/, 1, 'italic'],
  [/(?<!~)~~(?![\s~])([^~]*[^\s~])~~$/, 2, 'strikeThrough']
];
// The Markdown shortcut that ends at the caret, or null.
function matchTypingShortcut(text) {
  const line = text.replaceAll('\u00a0', ' ');
  const block = line.match(/^(#{1,3}|[*>-]|1[.)]) $/);
  if (block) return { block: BLOCK_SHORTCUTS[block[1]] };
  for (const [pattern, marker, command] of INLINE_SHORTCUTS) {
    const match = line.match(pattern);
    if (match) return { command, marker, start: match.index };
  }
  return null;
}
// The text nodes between the start of the line and the caret, which may cross formatted text.
function lineBeforeCaret(editor) {
  const selection = window.getSelection();
  const caret = selection.anchorNode;
  if (!selection.isCollapsed || caret?.nodeType !== Node.TEXT_NODE || !editor.contains(caret)) return null;
  const blockOf = node => node.parentElement.closest(BLOCK_SELECTOR);
  const parts = [{ node: caret, text: caret.data.slice(0, selection.anchorOffset) }];
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  walker.currentNode = caret;
  while (walker.previousNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) {
      if (blockOf(node) !== blockOf(caret)) break;
      parts.unshift({ node, text: node.data });
    } else if (node.matches(`br, ${BLOCK_SELECTOR}`) || node.closest('.resizable-image')) break;
  }
  return parts;
}
function selectLineText(parts, start, end) {
  const locate = (offset, isStart) => {
    for (const part of parts) {
      if (offset < part.text.length || (!isStart && offset === part.text.length)) return [part.node, offset];
      offset -= part.text.length;
    }
    const last = parts.at(-1);
    return [last.node, last.text.length];
  };
  window.getSelection().setBaseAndExtent(...locate(start, true), ...locate(end, false));
}
// Only typed characters count, so undoing a shortcut brings back the typed text and keeps it.
function applyTypingShortcut(editor, event) {
  if (event.inputType !== 'insertText' || event.data?.length !== 1) return;
  const parts = lineBeforeCaret(editor); if (!parts) return;
  const text = parts.map(part => part.text).join('');
  const shortcut = matchTypingShortcut(text); if (!shortcut) return;
  if (shortcut.block) {
    const [command, value] = shortcut.block;
    // In a list, the list commands would remove the list.
    if (command !== 'formatBlock' && parts[0].node.parentElement.closest('li')) return;
    selectLineText(parts, 0, text.length);
    document.execCommand('delete');
    document.execCommand(command, false, value);
    return;
  }
  const { command, marker, start } = shortcut;
  const wasActive = document.queryCommandState(command);
  const length = text.length - start - marker * 2;
  selectLineText(parts, text.length - marker, text.length);
  document.execCommand('delete');
  // The caret now follows the text. A range there stays in place while the opening marker goes.
  const end = window.getSelection().getRangeAt(0).cloneRange();
  selectLineText(lineBeforeCaret(editor) || parts, start, start + marker);
  document.execCommand('delete');
  window.getSelection().collapse(end.endContainer, end.endOffset);
  const remaining = lineBeforeCaret(editor); if (!remaining) return;
  selectLineText(remaining, start, start + length);
  if (!wasActive) document.execCommand(command);
  window.getSelection().collapseToEnd();
  // Text typed next continues without the new format.
  if (document.queryCommandState(command) !== wasActive) document.execCommand(command);
}

function dayBounds() { const start = currentDate(); start.setHours(0, 0, 0, 0); const end = new Date(start); end.setDate(end.getDate() + 1); return { start, end }; }
function delayedAnchors(tasks = []) {
  const anchors = new Map();
  const delayed = tasks
    .filter(task => task.delayed && task.status !== 'completed' && isValidDate(task.start) && isValidDate(task.end))
    .sort((first, second) => new Date(first.start) - new Date(second.start));
  let anchor = Math.floor(now() / 60000) * 60000; // moved once a minute, like the tasks behind them
  delayed.forEach(task => {
    const scheduledStart = new Date(task.start).getTime();
    const duration = Math.max(0, new Date(task.end).getTime() - scheduledStart);
    anchor = Math.max(anchor, scheduledStart);
    anchors.set(task.id, { start: anchor, end: anchor + duration });
    anchor += duration;
  });
  return anchors;
}
function taskDisplayEnd(task) {
  if (task.status === 'active') return new Date(task.end).getTime();
  if (task.status === 'paused') return Math.max(new Date(task.end).getTime(), now());
  return task.status === 'extended' ? now() : new Date(task.end).getTime();
}
// Whether the end of a task is the current time: it runs over, or it has no end time.
function endFollowsNow(task) {
  return task?.status === 'extended' || Boolean(task?.openEnded && isStarted(task));
}
function taskEditorEnd(task, current = now()) {
  return endFollowsNow(task) ? current : new Date(task.end).getTime();
}
// Where an unstarted task without an end time is drawn to: 30 minutes, or less if another task
// or midnight comes first. It has no real end until it is started and finished.
function openTaskEnd(tasks, start, editedId = null) {
  const startTime = new Date(start).getTime();
  const next = tasks.filter(task => task.id !== editedId && !(task.delayed && task.status !== 'completed'))
    .map(task => new Date(task.start).getTime())
    .filter(time => Math.floor(time / 60000) > Math.floor(startTime / 60000));
  return Math.min(startTime + 30 * 60000, new Date(startTime).setHours(23, 59, 59, 999), ...next);
}
// The start of the next free time longer than 10 minutes, or the current time if none is left today.
function nextFreeStart(tasks, current = now()) {
  const minute = value => Math.floor(value / 60000);
  const anchors = delayedAnchors(tasks);
  const taken = tasks.map(task => anchors.get(task.id) || { start: new Date(task.start).getTime(), end: taskDisplayEnd(task) })
    .sort((first, second) => first.start - second.start);
  let free = minute(current);
  for (const slot of taken) {
    if (minute(slot.end) <= free) continue;
    if (minute(slot.start) - free > 10) break;
    free = minute(slot.end);
  }
  return minute(new Date(current).setHours(24, 0, 0, 0)) - free > 10 ? free * 60000 : current;
}
// Applies an end time saved for a started task. An end before the current minute finishes the
// task there, the current minute leaves it running over, and a later end makes an extended
// task active again. An unedited field changes nothing.
function applyStartedTaskEnd(task, enteredEnd, endWasEdited, current = now()) {
  const minute = value => Math.floor(new Date(value).getTime() / 60000);
  if (!endWasEdited) return;
  if (minute(enteredEnd) < minute(current)) {
    finishStartedTask(task, new Date(enteredEnd).getTime());
  } else if (minute(enteredEnd) === minute(current)) {
    if (task.status !== 'paused') task.status = 'extended';
  } else {
    if (task.status !== 'paused') task.status = 'active';
    task.end = enteredEnd;
  }
}
// A finished task whose new end is after the current time is no longer finished: it is active
// again if it has begun, or scheduled if it now lies ahead.
function reopenCompletedTask(task, current = now()) {
  if (new Date(task.end).getTime() <= current) return;
  const begun = new Date(task.start).getTime() <= current;
  Object.assign(task, { status: begun ? 'active' : 'scheduled', completedAt: null, pausedAt: null });
  delete task.actualEnd;
  if (!begun) task.actualBreaks = [];
}
function updateExtendedTaskEndField() {
  const form = $('#task-form');
  if (!form || form.hidden || !endFollowsNow(taskBeingEdited) || taskEndInputEdited) return;
  const endInput = form.elements.endTime;
  if (document.activeElement === endInput || document.activeElement === $('#end-am-btn') || document.activeElement === $('#end-pm-btn')) return;
  setTimeFields(form, 'end', new Date(taskEditorEnd(taskBeingEdited)));
  taskFormBaseline.end = taskFormSnapshot().end;
  updateTaskEditorSummary(new Date(taskBeingEdited.start));
}
function taskElapsedEnd(task) {
  if (['active', 'paused'].includes(task.status)) return now();
  return taskDisplayEnd(task);
}
function taskElapsedWindow(task, current = now()) {
  const start = new Date(task.start).getTime();
  if (!Number.isFinite(start) || start > current || task.delayed || task.status === 'scheduled') return null;
  const end = ['active', 'paused', 'extended', 'running', 'in-progress'].includes(task.status)
    ? current
    : Math.min(current, new Date(task.actualEnd || task.end).getTime());
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null;
}
function taskCreationStatus(start, end, current, startsNow) {
  if (!end) return startsNow || start <= current ? 'extended' : 'scheduled';
  if (start < current && end < current) return 'completed';
  if (start <= current && end > current) return 'active';
  return startsNow ? 'active' : 'scheduled';
}
function taskActivityForDay(task, dayStart, dayEnd, current = now()) {
  const window = taskElapsedWindow(task, current);
  if (!window) return null;
  const start = Math.max(window.start, dayStart);
  const end = Math.min(window.end, dayEnd);
  if (end <= start) return null;
  const breaks = taskActualBreaks(task, window.end, current);
  const breakDuration = breaks.reduce((total, item) => total + Math.max(0, Math.min(end, item.end) - Math.max(start, item.start)), 0);
  return { workedDuration: Math.max(0, end - start - breakDuration), breakDuration };
}
function mergeTaskDurations(tasks) {
  const grouped = new Map();
  tasks.forEach(task => {
    const title = task.title?.trim() || 'Untitled task';
    const key = title.toLowerCase();
    const existing = grouped.get(key);
    if (existing) {
      existing.duration += task.duration;
      if (!existing.colors.includes(task.color)) existing.colors.push(task.color);
    } else {
      grouped.set(key, { title, color: task.color, colors: [task.color], duration: task.duration });
    }
  });
  return [...grouped.values()].sort((first, second) => second.duration - first.duration);
}
function parseBreakIntervals(intervals) {
  return intervals.map(item => ({ start: new Date(item.start).getTime(), end: new Date(item.end).getTime() }))
    .filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start);
}
function mergeBreakIntervals(intervals) {
  const merged = [];
  intervals.sort((first, second) => first.start - second.start).forEach(item => {
    const previous = merged[merged.length - 1];
    if (previous && item.start <= previous.end) previous.end = Math.max(previous.end, item.end);
    else merged.push({ ...item });
  });
  return merged;
}
function appendOngoingPause(task, breaks, end, current = now()) {
  if (task.status === 'paused' && task.pausedAt) {
    const start = new Date(task.pausedAt).getTime();
    const pauseEnd = Math.min(current, end);
    if (Number.isFinite(start) && pauseEnd > start) breaks.push({ start, end: pauseEnd });
  }
  return breaks;
}
// Breaks drawn on the calendar. Once a task has begun, a scheduled break that passed without
// being taken was work, so it is left out. Older tasks without actual breaks keep theirs.
function taskBreaks(task, end, current = now()) {
  const begun = isStarted(task) || task.status === 'completed';
  const planned = parseBreakIntervals(task.breaks || [])
    .filter(item => !begun || !Array.isArray(task.actualBreaks) || item.end > current);
  return mergeBreakIntervals(appendOngoingPause(task, [...planned, ...parseBreakIntervals(task.actualBreaks || [])], end, current));
}
function taskActualBreaks(task, end, current = now()) {
  const intervals = Array.isArray(task.actualBreaks) ? task.actualBreaks : task.breaks || [];
  return mergeBreakIntervals(appendOngoingPause(task, parseBreakIntervals(intervals), end, current));
}
function renderTasks() {
  const todayKey = localDayKey();
  if (calendarDay !== todayKey) {
    // The service worker clears storage at midnight. Nothing from the old day may linger here.
    state.tasks = tasksFromToday(state.tasks);
    if (taskBeingEdited && !state.tasks.includes(taskBeingEdited)) {
      taskBeingEdited = null;
      $('#task-form').hidden = true;
    }
    state.calendar.visibleStart = defaultCalendarStart(state.tasks);
    state.calendar.visibleStartUserSet = false;
    calendarDay = todayKey;
    saveCalendar('Calendar start updated');
  }
  // The button is kept, so it still works and stays focused when the calendar is drawn again.
  const newTask = $('#new-task'); const newTaskFocused = document.activeElement === newTask;
  const calendar = $('#day-calendar'); const existingBody = calendar.querySelector('.calendar-day-body'); if (existingBody?.clientHeight) calendarScrollTop = existingBody.scrollTop; calendar.replaceChildren(); renderTaskColorChart(); const day = dayBounds(); const configuredStart = state.calendar.visibleStartUserSet ? state.calendar.visibleStart : defaultCalendarStart(state.tasks); const startMinutes = Math.max(0, Math.min(1439, configuredStart)); const endMinutes = 1440; const range = endMinutes - startMinutes;
  const header = document.createElement('div'); header.className = 'calendar-day-header';
  const dayLabel = document.createElement('strong'); dayLabel.textContent = day.start.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  header.append(dayLabel, newTask, createVisibleTimeEditor(startMinutes)); calendar.appendChild(header);
  if (newTaskFocused) newTask.focus({ preventScroll: true });
  const body = document.createElement('div'); body.className = 'calendar-day-body';
  const timeline = document.createElement('div'); timeline.className = 'calendar-timeline'; timeline.style.height = `${range * CALENDAR_PIXELS_PER_MINUTE}px`;
  const axis = document.createElement('div'); axis.className = 'calendar-axis';
  const nowMinute = (now() - day.start.getTime()) / 60000;
  const timelineMarks = [];
  for (let minute = startMinutes; minute < endMinutes; minute += 30) timelineMarks.push(minute);
  timelineMarks.push(endMinutes);
  for (const minute of timelineMarks) { const label = document.createElement('span'); label.textContent = calendarAxisLabel(minute, endMinutes); label.classList.toggle('is-half', minute % 60 !== 0); label.classList.toggle('is-covered', Math.abs(minute - nowMinute) < 10); label.style.top = `${calendarMinuteOffset(minute, startMinutes)}px`; axis.appendChild(label); }
  const grid = document.createElement('div'); grid.className = 'calendar-grid'; for (const minute of timelineMarks) { const line = document.createElement('i'); line.classList.toggle('is-half', minute % 60 !== 0); line.style.top = `${calendarMinuteOffset(minute, startMinutes)}px`; grid.appendChild(line); }
  const events = document.createElement('div'); events.className = 'calendar-events';
  const delayedSlots = delayedAnchors(state.tasks);
  const taskSlot = task => delayedSlots.get(task.id) || { start: new Date(task.start).getTime(), end: taskDisplayEnd(task) };
  state.tasks.filter(task => isValidDate(task.start) && isValidDate(task.end) && sameLocalDay(new Date(task.start), new Date(task.end)) && sameLocalDay(new Date(task.start), day.start) && new Date(task.start) < day.end && taskSlot(task).end > day.start.getTime() + startMinutes * 60000 && taskSlot(task).start < day.start.getTime() + endMinutes * 60000).forEach(task => renderTaskEvent(events, task, day.start, startMinutes, endMinutes, delayedSlots.get(task.id)));
  const marker = document.createElement('b'); marker.className = 'current-time-marker'; marker.style.top = `${calendarMinuteOffset(nowMinute, startMinutes)}px`;
  marker.dataset.time = formatClock(new Date(now())); grid.style.setProperty('--now-top', marker.style.top); positionSun(now());
  timeline.append(axis, grid, events, marker);

  body.appendChild(timeline);
  calendar.appendChild(body);
  if (calendarScrollTop === null) calendarScrollTop = Math.max(0, parseFloat(marker.style.top) - body.clientHeight / 3);
  body.scrollTop = calendarScrollTop;
  body.addEventListener('scroll', () => { calendarScrollTop = body.scrollTop; });
}
function renderTaskColorChart() {
  const chart = $('#task-color-chart');
  const hoveredSliceKey = chart.querySelector('.task-chart-slice:hover')?.dataset.sliceKey;
  chart.replaceChildren();
  const activityDay = dayBounds();
  const dayStart = activityDay.start.getTime();
  const dayEnd = activityDay.end.getTime();
  const totals = new Map();
  const taskDurations = [];
  const categoryLabels = new Map();
  let breakTotal = 0;
  state.tasks.forEach(task => {
    const activity = taskActivityForDay(task, dayStart, dayEnd);
    if (!activity) return;
    const color = /^#[0-9a-f]{6}$/i.test(task.color || '') ? task.color.toLowerCase() : '#2f6fae';
    if (!categoryLabels.has(color)) categoryLabels.set(color, STANDARD_COLORS.find(([, value]) => value.toLowerCase() === color)?.[0] || LEGACY_COLORS.get(color) || task.title?.trim() || 'Miscellaneous');
    const { workedDuration, breakDuration } = activity;
    if (workedDuration) totals.set(color, (totals.get(color) || 0) + workedDuration);
    if (workedDuration) taskDurations.push({ title: task.title?.trim() || 'Untitled task', color, duration: workedDuration });
    breakTotal += breakDuration;
  });
  const entries = [...totals.entries()].sort((first, second) => second[1] - first[1]);
  if (breakTotal) entries.push(['break', breakTotal]);
  const totalDuration = entries.reduce((sum, entry) => sum + entry[1], 0);
  const header = document.createElement('div'); header.className = 'task-chart-header';
  const headingGroup = document.createElement('div');
  const heading = document.createElement('h3'); heading.textContent = 'Activity Breakdown';
  const total = document.createElement('p'); total.className = 'task-chart-total'; total.textContent = `Today's Total: ${formatElapsedDuration(totalDuration)}`;
  headingGroup.append(heading, total);
  const live = document.createElement('span'); live.className = 'task-chart-live'; live.innerHTML = '<span></span>Live Sync';
  header.append(headingGroup, live); chart.appendChild(header);
  if (!totalDuration) {
    const pie = document.createElement('div'); pie.className = 'task-color-pie task-color-pie-empty'; pie.setAttribute('role', 'img'); pie.setAttribute('aria-label', 'No day breakdown to display');
    const message = document.createElement('span'); message.textContent = 'No day breakdown to display'; pie.appendChild(message); chart.appendChild(pie);
    return;
  }
  const pie = document.createElement('div'); pie.className = 'task-color-pie'; pie.setAttribute('role', 'img'); pie.setAttribute('aria-label', 'Task time distribution by color and breaks');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 220 220'); svg.classList.add('task-chart-svg');
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  const pattern = document.createElementNS('http://www.w3.org/2000/svg', 'pattern'); pattern.id = 'break-pattern'; pattern.setAttribute('width', '12'); pattern.setAttribute('height', '12'); pattern.setAttribute('patternTransform', 'rotate(45)'); pattern.setAttribute('patternUnits', 'userSpaceOnUse');
  const stripe = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); stripe.setAttribute('width', '6'); stripe.setAttribute('height', '12'); pattern.appendChild(stripe); defs.appendChild(pattern); svg.appendChild(defs);
  const centerValue = document.createElement('strong'); centerValue.textContent = formatElapsedDuration(totalDuration);
  const centerLabel = document.createElement('span'); centerLabel.textContent = 'Total tracked';
  const center = document.createElement('div'); center.className = 'task-chart-center'; center.append(centerValue, centerLabel);
  const polar = (radius, degrees) => { const radians = (degrees - 90) * Math.PI / 180; return [110 + radius * Math.cos(radians), 110 + radius * Math.sin(radians)]; };
  const donutPath = (startAngle, endAngle) => { const outerStart = polar(103, startAngle); const outerEnd = polar(103, endAngle); const innerStart = polar(64, endAngle); const innerEnd = polar(64, startAngle); const large = endAngle - startAngle > 180 ? 1 : 0; return `M ${outerStart[0]} ${outerStart[1]} A 103 103 0 ${large} 1 ${outerEnd[0]} ${outerEnd[1]} L ${innerStart[0]} ${innerStart[1]} A 64 64 0 ${large} 0 ${innerEnd[0]} ${innerEnd[1]} Z`; };
  let angle = 0;
  entries.forEach(([color, duration], index) => {
    const span = duration / totalDuration * 360;
    const gap = Math.min(1, span / 4);
    const startAngle = angle + gap; const endAngle = angle + span - gap;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', donutPath(startAngle, endAngle)); path.setAttribute('fill', color === 'break' ? 'url(#break-pattern)' : color); path.classList.add('task-chart-slice'); path.dataset.sliceKey = color;
    const label = color === 'break' ? 'Breaks' : categoryLabels.get(color) || 'Miscellaneous';
    const showSliceDetails = () => {
      centerValue.textContent = formatElapsedDuration(duration);
      centerValue.style.color = color === 'break' ? 'var(--muted)' : `color-mix(in srgb, ${color} 60%, var(--ink))`;
      centerLabel.textContent = `${label} (${(duration / totalDuration * 100).toFixed(1)}%)`;
      path.classList.add('is-hovered');
    };
    if (color === hoveredSliceKey) {
      path.classList.add('is-hovered', 'no-hover-transition');
      showSliceDetails();
    }
    path.addEventListener('mouseenter', showSliceDetails);
    path.addEventListener('mouseleave', () => { centerValue.textContent = formatElapsedDuration(totalDuration); centerValue.style.color = ''; centerLabel.textContent = 'Total tracked'; path.classList.remove('is-hovered'); });
    svg.appendChild(path); angle += span;
  });
  pie.append(svg, center);
  const donut = document.createElement('div'); donut.className = 'task-chart-donut';
  donut.append(pie); chart.appendChild(donut);
  const legend = document.createElement('ul'); legend.className = 'task-color-legend';
  mergeTaskDurations(taskDurations).forEach(task => {
    const item = document.createElement('li'); item.className = 'task-chart-legend-item';
    const swatch = document.createElement('span'); swatch.className = 'task-color-legend-swatch';
    const colors = task.colors.map(color => color || '#2f6fae');
    swatch.style.background = colors.length > 1
      ? `linear-gradient(135deg, ${colors.join(', ')})`
      : colors[0];
    const details = document.createElement('span'); details.className = 'task-chart-legend-details';
    const label = document.createElement('span'); label.textContent = task.title;
    const percentage = document.createElement('small'); percentage.textContent = `${(task.duration / totalDuration * 100).toFixed(1)}%`;
    details.append(label, percentage);
    const duration = document.createElement('strong'); duration.textContent = formatElapsedDuration(task.duration);
    item.append(swatch, details, duration); legend.appendChild(item);
  });
  if (breakTotal) {
    const item = document.createElement('li'); item.className = 'task-chart-legend-item';
    const swatch = document.createElement('span'); swatch.className = 'task-color-legend-swatch break';
    const details = document.createElement('span'); details.className = 'task-chart-legend-details';
    const label = document.createElement('span'); label.textContent = 'Breaks';
    const percentage = document.createElement('small'); percentage.textContent = `${(breakTotal / totalDuration * 100).toFixed(1)}%`;
    details.append(label, percentage);
    const duration = document.createElement('strong'); duration.textContent = formatElapsedDuration(breakTotal);
    item.append(swatch, details, duration); legend.appendChild(item);
  }
  chart.appendChild(legend);
  requestAnimationFrame(() => chart.querySelectorAll('.no-hover-transition').forEach(path => path.classList.remove('no-hover-transition')));
}
function timeInputMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
function timeInputValue(minutes) {
  const hour = Math.floor(minutes / 60);
  return `${String(hour).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
function syncTimeOverrideControls() {
  const slider = $('#time-override-slider');
  if (!slider) return;
  const settings = state?.settings || DEFAULT_STATE.settings;
  const override = { ...defaultTimeOverride(), ...(settings.timeOverride || {}) };
  slider.min = String(override.startMinutes);
  slider.max = String(override.endMinutes);
  slider.value = String(override.selectedMinutes);
  $('#time-override-start').value = timeInputValue(override.startMinutes);
  $('#time-override-end').value = timeInputValue(override.endMinutes);
  $('#time-override-enabled').checked = override.enabled === true;
  $('#time-override-current').textContent = formatMinutes(override.selectedMinutes);
}
function refreshForTimeOverride() {
  renderTasks();
  updateStopwatch();
  updateCountdown();
  if (taskBeingEdited) updateTaskEditorSummary(new Date(taskBeingEdited.start));
}
function updateTimeOverrideBounds() {
  const start = timeInputMinutes($('#time-override-start').value);
  const end = timeInputMinutes($('#time-override-end').value);
  if (start === null || end === null || start >= end) {
    setStatus('End time must be later than the start time.');
    syncTimeOverrideControls();
    return;
  }
  const override = state.settings.timeOverride;
  override.startMinutes = start;
  override.endMinutes = end;
  override.selectedMinutes = Math.max(start, Math.min(end, override.selectedMinutes));
  syncTimeOverrideControls();
  refreshForTimeOverride();
  saveSettings();
}
function formatElapsedDuration(value) { const minutes = Math.round(value / 60000); const hours = Math.floor(minutes / 60); const remainder = minutes % 60; if (!hours) return `${remainder}m`; if (!remainder) return `${hours}h`; return `${hours}h ${remainder}m`; }
function calendarMinuteOffset(minute, visibleStart) { return Math.max(0, minute - visibleStart) * CALENDAR_PIXELS_PER_MINUTE; }
function calendarAxisLabel(minute, visibleEnd) {
  if (minute === visibleEnd && visibleEnd === 1440) return '11:59 PM';
  return formatMinutes(Math.min(minute, 1439));
}
function createVisibleTimeEditor(startMinutes) {
  const editor = document.createElement('div');
  editor.className = 'visible-time-editor';
  editor.setAttribute('aria-label', 'Calendar visible time range');
  const label = document.createElement('span');
  label.className = 'visible-time-label';
  label.textContent = 'Day start';
  const start = createClockEditor('Calendar start time', startMinutes);
  const apply = () => {
    const nextStart = parseClockEditor(start);
    if (nextStart === null) {
      setStatus('Enter each calendar time in h:mm format.');
      return;
    }
    state.calendar.visibleStart = nextStart;
    state.calendar.visibleStartUserSet = true;
    saveCalendar();
    renderTasks();
  };
  [start.input, start.period].forEach(control => {
    control.addEventListener('change', apply);
    control.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        apply();
      }
    });
  });
  editor.append(label, start.input, start.period);
  return editor;
}
function createClockEditor(label, minutes) {
  const hour = Math.floor(minutes / 60) % 12 || 12;
  const minute = minutes % 60;
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.className = 'visible-time-input';
  input.value = `${hour}:${String(minute).padStart(2, '0')}`;
  input.setAttribute('aria-label', label);
  const period = document.createElement('select');
  period.className = 'visible-time-period';
  period.setAttribute('aria-label', `${label} AM or PM`);
  ['AM', 'PM'].forEach(value => period.appendChild(new Option(value, value)));
  period.value = Math.floor(minutes / 60) >= 12 ? 'PM' : 'AM';
  return { input, period };
}
function parseClockEditor(editor) {
  const match = editor.input.value.trim().match(/^(\d{1,2}):([0-5]\d)$/);
  if (!match) return null;
  const hour = Number(match[1]);
  if (hour < 1 || hour > 12) return null;
  return ((hour % 12) + (editor.period.value === 'PM' ? 12 : 0)) * 60 + Number(match[2]);
}
function renderTaskEvent(events, task, dayStart, visibleStart, visibleEnd, anchor = null) {
  const slot = anchor || { start: new Date(task.start).getTime(), end: taskDisplayEnd(task) };
  const start = Math.max(slot.start, dayStart.getTime() + visibleStart * 60000); const end = Math.min(slot.end, dayStart.getTime() + visibleEnd * 60000); if (end <= start) return;
  const event = document.createElement('article'); event.className = `calendar-event task-${task.status || 'scheduled'}${task.status === 'extended' ? ' is-extended' : ''}`; event.style.setProperty('--task-color', task.color || '#234f7d'); event.style.top = `${calendarMinuteOffset((start - dayStart.getTime()) / 60000, visibleStart)}px`; const height = (end - start) / 60000 * CALENDAR_PIXELS_PER_MINUTE; event.style.height = `${height}px`; event.style.setProperty('--event-height', `${height}px`); event.classList.toggle('is-short', height < 46); event.classList.toggle('is-tiny', height < 18);
  const breaks = taskBreaks(task, end).map(item => ({ start: Math.max(start, item.start), end: Math.min(end, item.end) })).filter(item => item.end > item.start);
  const segments = []; let cursor = start;
  breaks.sort((first, second) => first.start - second.start).forEach(item => {
    if (item.start > cursor) segments.push({ start: cursor, end: item.start, type: 'work' });
    segments.push({ start: Math.max(cursor, item.start), end: item.end, type: 'break' });
    cursor = Math.max(cursor, item.end);
  });
  if (cursor < end) segments.push({ start: cursor, end, type: 'work' });
  segments.forEach(segment => { const part = document.createElement('div'); part.className = `calendar-event-segment ${segment.type}`; part.style.top = `${(segment.start - start) / 60000 * CALENDAR_PIXELS_PER_MINUTE}px`; part.style.height = `${(segment.end - segment.start) / 60000 * CALENDAR_PIXELS_PER_MINUTE}px`; event.appendChild(part); });
  const label = document.createElement('div'); label.className = 'calendar-event-label'; label.innerHTML = `<strong>${escapeHtml(task.title)}</strong><span>${formatClock(new Date(start))} - ${task.openEnded && !isStarted(task) ? 'No end time' : formatClock(new Date(end))}</span>`; event.appendChild(label);
  event.title = task.title; event.tabIndex = 0; event.addEventListener('click', () => editTask(task)); event.addEventListener('keydown', keyboardEvent => { if (keyboardEvent.key === 'Enter' || keyboardEvent.key === ' ') { keyboardEvent.preventDefault(); editTask(task); } }); events.appendChild(event);
}
function setTaskAmPm(type, period, userInitiated = true) {
  const form = $('#task-form');
  if (!form) return;
  if (type === 'start') {
    form.elements.startPeriod.value = period;
    $('#start-am-btn')?.classList.toggle('is-active', period === 'AM');
    $('#start-pm-btn')?.classList.toggle('is-active', period === 'PM');
    autoSelectEndPeriod();
  } else {
    if (userInitiated && endFollowsNow(taskBeingEdited)) taskEndInputEdited = true;
    form.elements.endPeriod.value = period;
    $('#end-am-btn')?.classList.toggle('is-active', period === 'AM');
    $('#end-pm-btn')?.classList.toggle('is-active', period === 'PM');
  }
  updateTaskEditorSummary(taskBeingEdited ? new Date(taskBeingEdited.start) : currentDate());
}
// Unstarted tasks can be started. Only started tasks can be paused or finished.
function renderTaskActions(task) {
  const actions = $('#task-dynamic-actions');
  actions.replaceChildren();
  if (task.status === 'completed') return;
  if (!isStarted(task)) {
    const startBtn = button('Start Task', 'task-finish-btn');
    startBtn.addEventListener('click', () => startTaskNow(task));
    actions.append(startBtn);
    return;
  }
  const pauseBtn = button(task.status === 'paused' ? 'Resume Task' : 'Pause Task', 'task-pause-btn');
  pauseBtn.addEventListener('click', () => toggleTaskPause(task));
  const finishBtn = button('Finish Task', 'task-finish-btn');
  finishBtn.addEventListener('click', () => finishTask(task));
  actions.append(pauseBtn, finishBtn);
}
function editTask(task) {
  closeTaskColorPopup();
  taskBeingEdited = task;
  taskColorManuallySelected = false;
  newTaskColorFallback = null;
  taskEndInputEdited = false;
  taskEditorRemovedBreaks = new Set();
  const form = $('#task-form');
  form.hidden = false;
  form.elements.title.value = task.title || '';

  form.elements.color.value = task.color || '#A855F7';
  syncTaskColorPicker();
  setTimeFields(form, 'start', new Date(task.start));
  setEndField(form, task);
  $('#task-form-heading').textContent = 'Edit Task';
  $('#delete-task').style.display = 'inline-flex';
  updateTaskEditorSummary(new Date(task.start));
  renderBreakEditor(task);
  taskFormBaseline = taskFormSnapshot();
  updateExtendedTaskEndField();
  renderTaskActions(task);
  document.querySelector('[data-view="calendar-view"]').click();
  scrollTaskFormIntoView(form);
}
function scrollTaskFormIntoView(form) {
  requestAnimationFrame(() => form.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }));
}
function renderBreakEditor(task) {
  const editor = $('#task-break-editor');
  const list = $('#task-break-list');
  list.replaceChildren();
  editor.hidden = false;
  const taskDate = new Date(task.start);
  taskBreakEntries(task).forEach(({ interval, kind }) => {
    if (kind === 'scheduled') appendBreakRow(list, interval, taskDate);
    else appendBreakHistoryRow(list, interval, kind);
  });
  updateBreakCount();
  $('#add-task-break').onclick = () => {
    appendBreakRow(list, null, taskDate);
    showToast('New break added');
  };
}
function taskBreakEntries(task, current = now()) {
  const entries = new Map();
  const add = (interval, kind) => {
    const start = new Date(interval.start).getTime();
    const end = new Date(interval.end).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    const key = `${start}:${end}`;
    const previous = entries.get(key);
    if (!previous || kind !== 'scheduled') entries.set(key, { interval: { start: new Date(start).toISOString(), end: new Date(end).toISOString() }, kind });
  };
  (task.breaks || []).forEach(interval => add(interval, 'scheduled'));
  (task.actualBreaks || []).forEach(interval => add(interval, 'logged'));
  if (task.status === 'paused' && task.pausedAt) {
    const start = new Date(task.pausedAt).getTime();
    if (Number.isFinite(start) && current > start) {
      add({ start, end: current }, 'ongoing');
    }
  }
  return [...entries.values()].sort((first, second) =>
    new Date(first.interval.start).getTime() - new Date(second.interval.start).getTime()
  );
}
function appendBreakHistoryRow(list, interval, kind) {
  const row = document.createElement('div');
  row.className = `break-history-row break-history-${kind}`;
  const label = document.createElement('span');
  label.className = 'break-history-label';
  label.textContent = kind === 'ongoing' ? 'Break in progress' : 'Logged break';
  const time = document.createElement('time');
  time.textContent = `${formatClock(new Date(interval.start))} – ${formatClock(new Date(interval.end))}`;
  row.append(label, time);
  if (kind === 'logged') {
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'task-break-remove';
    removeBtn.title = 'Delete logged break';
    removeBtn.setAttribute('aria-label', 'Delete logged break');
    removeBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>';
    removeBtn.addEventListener('click', () => {
      taskEditorRemovedBreaks.add(breakIntervalKey(interval));
      row.remove();
      updateBreakCount();
      showToast('Logged break deleted');
    });
    row.appendChild(removeBtn);
  }
  list.appendChild(row);
}
function breakIntervalKey(interval) {
  return `${new Date(interval.start).getTime()}:${new Date(interval.end).getTime()}`;
}
function removeLoggedBreaks(actualBreaks, removedKeys) {
  return actualBreaks.filter(interval => !removedKeys.has(breakIntervalKey(interval)));
}
function setupNewTaskBreakEditor(taskDate) {
  const editor = $('#task-break-editor');
  const list = $('#task-break-list');
  editor.hidden = false;
  list.replaceChildren();
  updateBreakCount();
  $('#add-task-break').onclick = () => {
    appendBreakRow(list, null, taskDate);
    showToast('New break added');
  };
}
function updateBreakCount() {
  const list = $('#task-break-list');
  const rows = list.querySelectorAll('.task-break-row, .break-history-row');
  const count = rows.length;
  $('#task-break-count').textContent = `${count} ${count === 1 ? 'break' : 'breaks'}`;
  let empty = list.querySelector('.breaks-empty-state');
  if (count === 0) {
    if (!empty) {
      empty = document.createElement('div');
      empty.className = 'breaks-empty-state';
      empty.textContent = 'No breaks added. Click "+ Add Break" above to insert a rest interval.';
      list.appendChild(empty);
    }
  } else if (empty) {
    empty.remove();
  }
  list.querySelectorAll('.task-break-row').forEach((row, index) => {
    const title = row.querySelector('.break-title');
    if (title) title.textContent = `Break ${index + 1}`;
  });
}
function appendBreakRow(list, breakInterval, taskDate) {
  list.querySelector('.breaks-empty-state')?.remove();
  const row = document.createElement('div');
  row.className = 'task-break-row';

  const rowHeader = document.createElement('div');
  rowHeader.className = 'break-row-header';
  const dot = document.createElement('span');
  dot.className = 'break-dot';
  const title = document.createElement('span');
  title.className = 'break-title';
  title.textContent = `Break ${list.querySelectorAll('.task-break-row').length + 1}`;
  rowHeader.append(dot, title);

  const inputs = document.createElement('div');
  inputs.className = 'break-time-inputs';

  const startBox = document.createElement('div');
  startBox.className = 'custom-input break-time-box';
  const startInput = document.createElement('input');
  startInput.type = 'text';
  startInput.inputMode = 'numeric';
  startInput.className = 'break-time-input';
  startInput.dataset.breakField = 'start';
  const startAmPm = document.createElement('button');
  startAmPm.type = 'button';
  startAmPm.tabIndex = -1;
  startAmPm.className = 'break-ampm-btn';
  startAmPm.dataset.breakField = 'startPeriod';
  startAmPm.textContent = 'PM';
  startAmPm.addEventListener('click', () => {
    startAmPm.textContent = startAmPm.textContent === 'AM' ? 'PM' : 'AM';
    updateRowDuration();
  });
  startBox.append(startInput, startAmPm);

  const toSpan = document.createElement('span');
  toSpan.className = 'break-to-text';
  toSpan.textContent = 'to';

  const endBox = document.createElement('div');
  endBox.className = 'custom-input break-time-box';
  const endInput = document.createElement('input');
  endInput.type = 'text';
  endInput.inputMode = 'numeric';
  endInput.className = 'break-time-input';
  endInput.dataset.breakField = 'end';
  const endAmPm = document.createElement('button');
  endAmPm.type = 'button';
  endAmPm.tabIndex = -1;
  endAmPm.className = 'break-ampm-btn';
  endAmPm.dataset.breakField = 'endPeriod';
  endAmPm.textContent = 'PM';
  endAmPm.addEventListener('click', () => {
    endAmPm.textContent = endAmPm.textContent === 'AM' ? 'PM' : 'AM';
    updateRowDuration();
  });
  endBox.append(endInput, endAmPm);

  const durationBadge = document.createElement('span');
  durationBadge.className = 'break-duration-pill';
  durationBadge.textContent = '15m';

  function updateRowDuration() {
    const s = parseTimeOnDate(taskDate, startInput.value, startAmPm.textContent);
    const e = parseTimeOnDate(taskDate, endInput.value, endAmPm.textContent);
    if (s && e && e > s) {
      durationBadge.textContent = formatElapsedDuration(e - s);
    } else {
      durationBadge.textContent = '--';
    }
  }

  startInput.addEventListener('input', updateRowDuration);
  endInput.addEventListener('input', updateRowDuration);
  startInput.addEventListener('blur', () => {
    if (formatClockInput(startInput)) updateRowDuration();
  });
  endInput.addEventListener('blur', () => {
    if (formatClockInput(endInput)) updateRowDuration();
  });

  inputs.append(startBox, toSpan, endBox, durationBadge);

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'task-break-remove';
  removeBtn.title = 'Remove break';
  removeBtn.setAttribute('aria-label', 'Remove break');
  removeBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>';
  removeBtn.addEventListener('click', () => {
    row.remove();
    updateBreakCount();
    showToast('Break removed');
  });

  if (breakInterval) {
    row.plannedBreak = breakInterval;
    setBreakField(startInput, startAmPm, new Date(breakInterval.start));
    setBreakField(endInput, endAmPm, new Date(breakInterval.end));
    updateRowDuration();
  } else {
    const form = $('#task-form');
    const taskStart = parseTimeOnDate(taskDate, form.elements.startTime.value, form.elements.startPeriod.value);
    const taskEnd = parseTimeOnDate(taskDate, form.elements.endTime.value, form.elements.endPeriod.value);
    const periods = breakAmPmDefaults(taskStart, taskEnd);
    startAmPm.textContent = periods.start;
    endAmPm.textContent = periods.end;
    updateRowDuration();
  }

  row.append(rowHeader, inputs, removeBtn);
  list.appendChild(row);
  updateBreakCount();
}
function breakAmPmDefaults(taskStart, taskEnd) {
  const start = taskStart instanceof Date && isValidDate(taskStart) ? (taskStart.getHours() >= 12 ? 'PM' : 'AM') : 'PM';
  const end = taskEnd instanceof Date && isValidDate(taskEnd) ? (taskEnd.getHours() >= 12 ? 'PM' : 'AM') : start;
  return { start, end };
}
function setBreakField(input, amPmBtn, date) {
  const value = localInputValue(date);
  const [hourText, minute] = value.slice(11).split(':');
  const hour = Number(hourText);
  input.value = `${hour % 12 || 12}:${minute}`;
  amPmBtn.textContent = hour >= 12 ? 'PM' : 'AM';
}
function updateTaskEditorSummary(taskDate = currentDate()) {
  const form = $('#task-form');
  const start = parseTimeOnDate(taskDate, form.elements.startTime.value, form.elements.startPeriod.value);
  const endInput = form.elements.endTime.value.trim();
  const end = endInput ? parseTimeOnDate(taskDate, endInput, form.elements.endPeriod.value) : null;
  if (!start || !end || end <= start) {
    $('#schedule-summary-text').textContent = start ? `Today, ${formatClock(start)}` : 'Today';
    $('#schedule-duration').textContent = start && !endInput ? 'No end time' : '--';
    return;
  }
  $('#schedule-summary-text').textContent = `Today, ${formatClock(start)} – ${formatClock(end)}`;
  $('#schedule-duration').textContent = formatElapsedDuration(end.getTime() - start.getTime());
}
function readBreaks(form, taskDate, taskStart, taskEnd, clipAfterEnd = false) {
  const rows = [...form.querySelectorAll('.task-break-row')];
  const intervals = [];
  for (const row of rows) {
    const startVal = row.querySelector('[data-break-field="start"]')?.value || '';
    const startPeriod = row.querySelector('[data-break-field="startPeriod"]')?.textContent || 'PM';
    const endVal = row.querySelector('[data-break-field="end"]')?.value || '';
    const endPeriod = row.querySelector('[data-break-field="endPeriod"]')?.textContent || 'PM';
    let start = parseTimeOnDate(taskDate, startVal, startPeriod);
    let end = parseTimeOnDate(taskDate, endVal, endPeriod);
    // Fields show minutes, so an untouched break keeps its exact times.
    const planned = row.plannedBreak;
    const untouched = Boolean(planned && start && end && sameMinute(start, planned.start) && sameMinute(end, planned.end));
    if (untouched) { start = new Date(planned.start); end = new Date(planned.end); }
    if (!start || !end || end <= start) return { error: 'Break end time must be after its start time.' };
    if (start < taskStart || (end > taskEnd && !clipAfterEnd)) return { error: 'Breaks must stay within the scheduled task time.' };
    if (clipAfterEnd && start >= taskEnd.getTime()) continue;
    intervals.push({ start: start.getTime(), end: Math.min(end.getTime(), taskEnd.getTime()), untouched });
  }
  intervals.sort((first, second) => first.start - second.start);
  if (intervals.some((interval, index) => index > 0 && interval.start < intervals[index - 1].end)) {
    return { error: 'Breaks cannot overlap.' };
  }
  const toIso = list => list.map(interval => ({ start: new Date(interval.start).toISOString(), end: new Date(interval.end).toISOString() }));
  return { planned: toIso(intervals.filter(item => item.untouched)), entered: toIso(intervals.filter(item => !item.untouched)) };
}
function splitElapsedBreaks(scheduledBreaks, actualBreaks = [], current = now()) {
  const logged = [...actualBreaks];
  const existing = new Set(logged.map(item => `${new Date(item.start).getTime()}:${new Date(item.end).getTime()}`));
  const scheduled = [];
  scheduledBreaks.forEach(interval => {
    const start = new Date(interval.start).getTime();
    const end = new Date(interval.end).getTime();
    if (Number.isFinite(start) && Number.isFinite(end) && start < current && end < current) {
      const key = `${start}:${end}`;
      if (!existing.has(key)) {
        logged.push(interval);
        existing.add(key);
      }
    } else {
      scheduled.push(interval);
    }
  });
  return { scheduledBreaks: scheduled, actualBreaks: logged };
}
function breakWindowEnd(task, scheduledEnd) {
  if (task.status !== 'completed' && now() > scheduledEnd.getTime()) return currentDate();
  return scheduledEnd;
}
function startTaskNow(task) {
  if (startTask(state.tasks, task, now())) saveTasks('Task Started');
  renderTasks();
  editTask(task);
}
function toggleTaskPause(task) {
  if (resumeTask(task, now())) saveTasks('Task resumed');
  else if (pauseTask(task, now())) saveTasks('Task Paused');
  renderTasks();
  editTask(task);
}
function finishTask(task) {
  finishStartedTask(task, now());
  saveTasks('Task Finished');
  renderTasks();
  editTask(task);
}
function deleteTask(task) {
  if (!confirm(`Delete "${task.title}"?`)) return;
  state.tasks = state.tasks.filter(item => item.id !== task.id);
  taskBeingEdited = null;
  $('#task-form').hidden = true;
  saveTasks('Task Deleted');
  renderTasks();
}
function syncTaskColorPicker() {
  const input = document.querySelector('#task-form [name="color"]');
  if (!input) return;
  const currentHex = (input.value || '#A855F7').toLowerCase();
  const matched = STANDARD_COLORS.find(([, hex]) => hex.toLowerCase() === currentHex);
  const swatches = document.querySelectorAll('#task-form .swatch-btn');
  swatches.forEach(btn => {
    const isMatch = (btn.dataset.color || '').toLowerCase() === currentHex;
    btn.classList.toggle('is-active', isMatch);
    btn.classList.toggle('active', isMatch);
  });
  const labelText = document.getElementById('selected-task-color');
  const customLabel = document.getElementById('custom-color-label');
  const customPreview = document.getElementById('custom-color-preview');
  const headerBadge = document.getElementById('task-header-color');

  if (matched) {
    if (labelText) labelText.textContent = `${matched[0]} (${matched[1]})`;
    if (customLabel) customLabel.classList.remove('is-active');
    if (customPreview) customPreview.style.background = 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)';
  } else {
    if (labelText) labelText.textContent = `Custom (${input.value.toUpperCase()})`;
    if (customLabel) customLabel.classList.add('is-active');
    if (customPreview) customPreview.style.background = input.value;
  }
  if (headerBadge) {
    headerBadge.style.backgroundColor = input.value;
    headerBadge.style.boxShadow = `0 0 12px ${input.value}80`;
  }
}
function setTaskColorPopup(open, returnFocus = false) {
  const popup = document.getElementById('task-color-popup');
  const trigger = document.getElementById('task-header-color');
  if (!popup || !trigger) return;
  popup.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (returnFocus) trigger.focus();
}
function closeTaskColorPopup(returnFocus = false) {
  setTaskColorPopup(false, returnFocus);
}
function setupTaskColorPicker() {
  const container = document.getElementById('standard-colors');
  const input = document.querySelector('#task-form [name="color"]');
  if (!container || !input) return;
  const trigger = document.getElementById('task-header-color');
  trigger?.addEventListener('click', () => {
    const popup = document.getElementById('task-color-popup');
    setTaskColorPopup(popup?.hidden === true);
  });
  container.replaceChildren();
  STANDARD_COLORS.forEach(([name, hex]) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch-btn';
    swatch.dataset.color = hex;
    swatch.title = name;
    swatch.setAttribute('aria-label', name);
    swatch.style.backgroundColor = hex;
    swatch.style.setProperty('--swatch-color', hex);
    swatch.addEventListener('click', () => {
      input.value = hex;
      taskColorManuallySelected = true;
      syncTaskColorPicker();
      closeTaskColorPopup(true);
    });
    container.appendChild(swatch);
  });
  input.addEventListener('input', () => {
    taskColorManuallySelected = true;
    syncTaskColorPicker();
  });
  input.addEventListener('change', () => {
    taskColorManuallySelected = true;
    syncTaskColorPicker();
    closeTaskColorPopup(true);
  });
  syncTaskColorPicker();
}
function formatMinutes(minutes) { const value = Math.max(0, Math.min(1439, minutes)); const hour = Math.floor(value / 60); const minute = value % 60; const suffix = hour >= 12 ? 'PM' : 'AM'; return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${suffix}`; }
function formatDate(date) { return date.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }); }
function formatClock(date) { return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
function isValidDate(value) { const date = value instanceof Date ? value : new Date(value); return !Number.isNaN(date.getTime()); }
function localInputValue(date) { if (!isValidDate(date)) return ''; const offset = date.getTimezoneOffset() * 60000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }
function setTimeFields(form, prefix, date) {
  const value = localInputValue(date);
  if (!value) return;
  const [hourText, minute] = value.slice(11).split(':');
  const hour = Number(hourText);
  const period = hour >= 12 ? 'PM' : 'AM';
  form.elements[`${prefix}Time`].value = `${hour % 12 || 12}:${minute}`;
  form.elements[`${prefix}Period`].value = period;
  $(`#${prefix}-am-btn`)?.classList.toggle('is-active', period === 'AM');
  $(`#${prefix}-pm-btn`)?.classList.toggle('is-active', period === 'PM');
}
// An unstarted task without an end time shows an empty end field.
function setEndField(form, task) {
  setTimeFields(form, 'end', new Date(taskEditorEnd(task)));
  if (task.openEnded && !isStarted(task)) form.elements.endTime.value = '';
}
function parseTimeOnDate(date, timeValue, period) { const match = String(timeValue).trim().match(/^(\d{1,2}):([0-5]\d)$/); if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) return null; const result = new Date(date); result.setHours((Number(match[1]) % 12) + (period === 'PM' ? 12 : 0), Number(match[2]), 0, 0); return isValidDate(result) ? result : null; }
function normalizeClockInput(value) {
  const raw = String(value).trim();
  if (!/^(?:\d{1,4}|\d{1,2}:[0-5]\d)$/.test(raw)) return null;
  const digits = raw.replace(':', '');
  const hours = digits.length <= 2 ? Number(digits) : Number(digits.slice(0, digits.length - 2));
  const minutes = digits.length <= 2 ? 0 : Number(digits.slice(-2));
  if (hours < 1 || hours > 12 || minutes > 59) return null;
  return `${hours}:${String(minutes).padStart(2, '0')}`;
}
function formatClockInput(input) {
  const normalized = normalizeClockInput(input.value);
  if (normalized === null) return false;
  input.value = normalized;
  return true;
}
function shortestEndPeriod(date, startTime, startPeriod, endTime) {
  const start = parseTimeOnDate(date, startTime, startPeriod);
  if (!start) return null;
  return ['AM', 'PM']
    .map(period => ({ period, end: parseTimeOnDate(date, endTime, period) }))
    .filter(candidate => candidate.end && candidate.end > start)
    .sort((first, second) => first.end - second.end)[0]?.period || null;
}
// Picks AM or PM for a typed start: the first one from the current minute on. If both have passed,
// or the task has already begun, it is the latest one that has passed.
function nearestStartPeriod(date, startTime, current = now(), begun = false) {
  const minute = Math.floor(current / 60000) * 60000;
  const options = ['AM', 'PM'].map(period => ({ period, time: parseTimeOnDate(date, startTime, period)?.getTime() }));
  if (options.some(option => option.time === undefined)) return null;
  const ahead = options.filter(option => option.time >= minute);
  const passed = options.filter(option => option.time <= current);
  return ((begun ? passed.at(-1) : ahead[0]) || ahead[0] || passed.at(-1)).period;
}
function autoSelectStartPeriod() {
  const form = $('#task-form');
  const begun = Boolean(taskBeingEdited) && (isStarted(taskBeingEdited) || taskBeingEdited.status === 'completed');
  const period = nearestStartPeriod(taskBeingEdited ? new Date(taskBeingEdited.start) : currentDate(), form.elements.startTime.value, now(), begun);
  if (!period) return;
  form.elements.startPeriod.value = period;
  $('#start-am-btn')?.classList.toggle('is-active', period === 'AM');
  $('#start-pm-btn')?.classList.toggle('is-active', period === 'PM');
}
function autoSelectEndPeriod() {
  const form = $('#task-form');
  if (!form) return;
  const taskDate = taskBeingEdited ? new Date(taskBeingEdited.start) : currentDate();
  const period = shortestEndPeriod(taskDate, form.elements.startTime.value, form.elements.startPeriod.value, form.elements.endTime.value);
  if (!period || form.elements.endPeriod.value === period) return;
  form.elements.endPeriod.value = period;
  $('#end-am-btn')?.classList.toggle('is-active', period === 'AM');
  $('#end-pm-btn')?.classList.toggle('is-active', period === 'PM');
}
function sameMinute(first, second) { return Math.floor(new Date(first).getTime() / 60000) === Math.floor(new Date(second).getTime() / 60000); }
// Whether a task would overlap another one, compared by the minutes shown. Delayed tasks move
// out of the way, as do scheduled ones behind a started task, so those are not conflicts.
function overlaps(tasks, start, end, edited = null, current = now()) {
  const minute = value => Math.floor(new Date(value).getTime() / 60000);
  return tasks.some(task => {
    if (task.id === edited?.id || (task.delayed && task.status !== 'completed')) return false;
    if (edited && isStarted(edited) && task.status === 'scheduled') return false;
    const otherStart = minute(task.start);
    // A task running over takes up the time until now. One that starts during it ends it instead.
    const runsUntil = isStarted(task) && minute(end) <= minute(current) ? Math.max(minute(task.end), minute(current)) : minute(task.end);
    return otherStart < runsUntil && otherStart < minute(end) && runsUntil > minute(start);
  });
}

function renderLaps() { $('#lap-list').replaceChildren(...state.stopwatch.laps.map((lap, index) => { const item = document.createElement('label'); item.className = 'lap-row'; item.innerHTML = `<span>Lap ${index + 1} · ${formatDuration(lap.elapsed)}</span>`; const input = document.createElement('input'); input.placeholder = 'Description'; input.value = lap.description || ''; input.addEventListener('input', () => { lap.description = input.value; saveStopwatch(); }); item.appendChild(input); return item; })); }
function formatDuration(milliseconds) { const seconds = Math.max(0, Math.floor(milliseconds / 1000)); return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':'); }
// Shows a time, and lights up a share of the dial around it, from 0 to 1.
function showDial(output, time, share) { output.textContent = formatDuration(time); output.style.setProperty('--turn', share); }
// The share of a countdown that is left, in whole ticks of the dial. The last tick stays on until the end.
function countdownShare(remaining, duration) { return duration > 0 ? Math.min(60, Math.ceil(remaining * 60 / duration)) / 60 : 0; }
function updateStopwatch() { const elapsed = state.stopwatch.elapsed + (state.stopwatch.startedAt ? now() - state.stopwatch.startedAt : 0); showDial($('#stopwatch-display'), elapsed, Math.floor(elapsed / 1000) % 60 / 60); $('#stopwatch-toggle').textContent = state.stopwatch.startedAt ? 'Pause' : (state.stopwatch.elapsed ? 'Resume' : 'Start'); }
function updateCountdown() { const remaining = state.countdown.endsAt ? Math.max(0, state.countdown.endsAt - now()) : state.countdown.remaining; if (remaining > 0) state.countdown.duration ||= remaining; /* Older saved countdowns have no duration. */ showDial($('#countdown-display'), remaining, countdownShare(remaining, state.countdown.duration)); $('#countdown-start').textContent = state.countdown.endsAt ? 'Pause' : (remaining > 0 ? 'Resume' : 'Start'); }
function startClockLoops() {
  clearInterval(stopwatchInterval);
  clearInterval(countdownInterval);
  clearInterval(calendarInterval);
  clearInterval(chartInterval);
  stopwatchInterval = setInterval(updateStopwatch, 1000);
  countdownInterval = setInterval(updateCountdown, 1000);
  chartInterval = setInterval(() => {
    renderTaskColorChart();
    updateExtendedTaskEndField();
  }, 1000);
  calendarInterval = setInterval(renderTasks, 30000);
}

function wireEvents() {
  setupTaskColorPicker();
  const overrideSlider = $('#time-override-slider');
  overrideSlider?.addEventListener('input', () => {
    state.settings.timeOverride.selectedMinutes = Number(overrideSlider.value);
    $('#time-override-current').textContent = formatMinutes(state.settings.timeOverride.selectedMinutes);
    refreshForTimeOverride();
  });
  overrideSlider?.addEventListener('change', () => saveSettings());
  $('#time-override-start')?.addEventListener('change', updateTimeOverrideBounds);
  $('#time-override-end')?.addEventListener('change', updateTimeOverrideBounds);
  $('#time-override-enabled')?.addEventListener('change', () => {
    state.settings.timeOverride.enabled = $('#time-override-enabled').checked;
    refreshForTimeOverride();
    saveSettings();
  });
  $('#theme-toggle')?.addEventListener('click', () => {
    const nextTheme = state.settings.theme === 'light' ? 'dark' : 'light';
    state.settings.theme = nextTheme;
    switchTheme(nextTheme);
    saveSettings();
  });
  $('#theme-select')?.addEventListener('change', event => {
    const nextTheme = event.target.value === 'light' ? 'light' : 'dark';
    state.settings.theme = nextTheme;
    applyTheme(nextTheme);
    saveSettings();
  });
  const tabs = document.querySelector('.tabs');
  const tabIndicator = document.querySelector('.tab-indicator');
  const updateTabIndicator = tab => {
    if (!tabIndicator || !tab) return;
    tabIndicator.style.width = `${tab.offsetWidth}px`;
    tabIndicator.style.left = `${tab.offsetLeft}px`;
  };
  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(item => item.classList.toggle('is-active', item === tab));
    const calendarWasHidden = !$('#calendar-view').classList.contains('is-visible');
    document.querySelectorAll('.view').forEach(view => view.classList.toggle('is-visible', view.id === tab.dataset.view));
    const calendarBody = $('.calendar-day-body');
    if (calendarWasHidden && calendarBody) calendarBody.scrollTop = calendarScrollTop; // lost if redrawn while hidden
    updateTabIndicator(tab);
  }));
  updateTabIndicator(tabs?.querySelector('.tab.is-active'));
  document.fonts.ready.then(() => updateTabIndicator(tabs?.querySelector('.tab.is-active')));
  window.addEventListener('resize', () => updateTabIndicator(tabs?.querySelector('.tab.is-active')));
  $('#start-am-btn')?.addEventListener('click', () => setTaskAmPm('start', 'AM'));
  $('#start-pm-btn')?.addEventListener('click', () => setTaskAmPm('start', 'PM'));
  $('#end-am-btn')?.addEventListener('click', () => setTaskAmPm('end', 'AM'));
  $('#end-pm-btn')?.addEventListener('click', () => setTaskAmPm('end', 'PM'));

  // Only tasks on today's calendar affect the color of a new one.
  const calendarTasks = () => state.tasks.filter(task => sameLocalDay(new Date(task.start), currentDate()));
  $('#task-title-input').addEventListener('input', event => {
    const color = newTaskColorForTitle(
      calendarTasks(),
      event.currentTarget.value,
      taskBeingEdited ? null : newTaskColorFallback,
      taskColorManuallySelected,
      taskBeingEdited?.id
    );
    if (color) {
      $('#task-form').elements.color.value = color;
      syncTaskColorPicker();
    }
  });

  $('#new-task').addEventListener('click', () => {
    closeTaskColorPopup();
    taskBeingEdited = null;
    taskEndInputEdited = false;
    taskColorManuallySelected = false;
    newTaskColorFallback = randomUnusedColor(calendarTasks());
    const form = $('#task-form');
    form.reset();
    form.elements.color.value = newTaskColorFallback;
    syncTaskColorPicker();
    form.hidden = false;
    const start = new Date(nextFreeStart(state.tasks));
    setTimeFields(form, 'start', start);
    form.elements.endTime.value = '';
    const currentPeriod = start.getHours() >= 12 ? 'PM' : 'AM';
    form.elements.startPeriod.value = currentPeriod;
    form.elements.endPeriod.value = currentPeriod;
    $('#start-am-btn')?.classList.toggle('is-active', currentPeriod === 'AM');
    $('#start-pm-btn')?.classList.toggle('is-active', currentPeriod === 'PM');
    $('#end-am-btn')?.classList.toggle('is-active', currentPeriod === 'AM');
    $('#end-pm-btn')?.classList.toggle('is-active', currentPeriod === 'PM');
    setupNewTaskBreakEditor(start);
    $('#task-dynamic-actions').replaceChildren();
    $('#task-form-heading').textContent = 'New Task';
    $('#delete-task').style.display = 'none';
    updateTaskEditorSummary(start);
    scrollTaskFormIntoView(form);
  });

  const closeTaskModal = () => {
    closeTaskColorPopup();
    taskBeingEdited = null;
    taskEndInputEdited = false;
    taskEditorRemovedBreaks = new Set();
    taskColorManuallySelected = false;
    newTaskColorFallback = null;
    $('#task-form').hidden = true;
  };
  $('#cancel-task').addEventListener('click', () => {
    closeTaskModal();
    showToast('Cancelled');
  });
  $('#close-task').addEventListener('click', closeTaskModal);
  document.addEventListener('pointerdown', event => {
    const popup = document.getElementById('task-color-popup');
    const trigger = document.getElementById('task-header-color');
    if (!popup?.hidden && !popup.contains(event.target) && !trigger?.contains(event.target)) {
      closeTaskColorPopup();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('#task-form').hidden && !$('#task-color-popup').hidden) {
      closeTaskColorPopup(true);
    }
  });
  $('#delete-task').addEventListener('click', () => {
    if (taskBeingEdited) deleteTask(taskBeingEdited);
  });

  ['startTime', 'endTime', 'startPeriod', 'endPeriod'].forEach(name => {
    const formControl = document.querySelector(`#task-form [name="${name}"]`);
    const updateTimeFields = () => {
      if (name === 'endTime' && endFollowsNow(taskBeingEdited)) taskEndInputEdited = true;
      if (name === 'startTime') autoSelectStartPeriod();
      if (name === 'startTime' || name === 'endTime') autoSelectEndPeriod();
      updateTaskEditorSummary(taskBeingEdited ? new Date(taskBeingEdited.start) : currentDate());
    };
    formControl?.addEventListener('input', updateTimeFields);
    formControl?.addEventListener('change', updateTimeFields);
    if (name === 'startTime' || name === 'endTime') {
      formControl?.addEventListener('blur', () => {
        const previousValue = formControl.value;
        if (formatClockInput(formControl) && formControl.value !== previousValue) updateTimeFields();
      });
    }
  });

  $('#task-form').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.target?.tagName !== 'INPUT') return;
    event.preventDefault();
    event.target.blur();
    $('#task-form').querySelector('button[type="submit"]')?.click();
  });

  $('#task-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    const taskDate = taskBeingEdited ? new Date(taskBeingEdited.start) : currentDate();
    const snapshot = taskFormSnapshot();
    const startEdited = !taskBeingEdited || snapshot.start !== taskFormBaseline.start;
    const enteredStart = parseTimeOnDate(taskDate, form.elements.startTime.value, form.elements.startPeriod.value);
    const endInput = form.elements.endTime.value.trim();
    if (!endInput && taskBeingEdited?.status === 'completed') return setStatus('A finished task needs an end time.');
    const endEdited = !taskBeingEdited || (!endInput ? !taskBeingEdited.openEnded
      : endFollowsNow(taskBeingEdited) ? taskEndInputEdited : snapshot.end !== taskFormBaseline.end);
    // Without an end time, the task runs until the user finishes it.
    const openEnded = !endInput || Boolean(taskBeingEdited?.openEnded && !endEdited);
    const enteredEndTime = endInput ? parseTimeOnDate(taskDate, endInput, form.elements.endPeriod.value) : null;
    const current = currentDate();
    // Fields show minutes, so times that were not edited keep their exact values.
    let end = enteredEndTime && !endEdited ? new Date(taskEditorEnd(taskBeingEdited, current.getTime())) : enteredEndTime;
    const startsNow = !taskBeingEdited && enteredStart && enteredStart.getHours() === current.getHours() && enteredStart.getMinutes() === current.getMinutes();
    let start = startsNow ? current : enteredStart && !startEdited ? new Date(taskBeingEdited.start) : enteredStart;
    if (start && startEdited) {
      // A finished task can end partway through the minute this one starts in.
      const endedAt = Math.max(0, ...state.tasks.filter(task => task.id !== taskBeingEdited?.id && task.status === 'completed' && sameMinute(task.end, start))
        .map(task => new Date(task.end).getTime()));
      if (endedAt > start.getTime() && endedAt < (endInput ? end?.getTime() : current.getTime() + 60000)) start = new Date(endedAt);
    }
    const begun = taskBeingEdited ? isStarted(taskBeingEdited) : startsNow || start <= current;
    if (start && !endInput) {
      if (begun) end = new Date(start.getTime() + 1);
      else end = new Date(taskBeingEdited?.openEnded && !startEdited ? taskBeingEdited.end : openTaskEnd(state.tasks, start, taskBeingEdited?.id));
    }

    if (!start || !end) return setStatus('Enter valid start and end time values.');
    if (!sameLocalDay(start, end)) return setStatus('Tasks must start and end on the same day.');
    if (end <= start) return setStatus('End time must be after the start time.');
    if (end.getTime() - start.getTime() >= 86400000) return setStatus('Tasks cannot be longer than one day.');
    if (taskBeingEdited && startEdited && isStarted(taskBeingEdited) && start > current) return setStatus('A started task cannot start in the future.');
    const staysDelayed = Boolean(taskBeingEdited?.delayed) && !startEdited;
    // A begun task without an end time takes up the time through the current minute.
    const takenUntil = openEnded && begun ? new Date(Math.max(current.getTime(), start.getTime()) + 60000) : end;
    if ((startEdited || endEdited) && !staysDelayed && overlaps(state.tasks, start, takenUntil, taskBeingEdited)) return setStatus('Tasks cannot overlap.');

    const values = {
      title: form.elements.title.value.trim(),
      color: form.elements.color.value,
      start: start.toISOString(),
      end: end.toISOString(),
      openEnded
    };
    if (!values.title) return setStatus('Enter a task title.');

    const breaks = openEnded
      ? readBreaks(form, taskDate, start, new Date(new Date(start).setHours(23, 59, 59, 999)))
      : taskBeingEdited
      ? readBreaks(form, taskDate, start, breakWindowEnd(taskBeingEdited, end), taskBeingEdited.status === 'completed')
      : readBreaks(form, taskDate, start, end);
    if (breaks.error) return setStatus(breaks.error);
    const actualBreaks = taskBeingEdited
      ? removeLoggedBreaks(taskBeingEdited.actualBreaks || [], taskEditorRemovedBreaks)
      : [];
    // Past breaks the user entered are recorded as taken. Planned ones count only once begun,
    // and an unstarted task has taken none.
    const unstarted = taskBeingEdited && taskBeingEdited.status !== 'completed' && !isStarted(taskBeingEdited);
    const recordedBreaks = unstarted
      ? { scheduledBreaks: breaks.entered, actualBreaks }
      : splitElapsedBreaks(breaks.entered, actualBreaks, current.getTime());
    values.breaks = [...breaks.planned, ...recordedBreaks.scheduledBreaks].sort((first, second) => new Date(first.start) - new Date(second.start));
    values.actualBreaks = recordedBreaks.actualBreaks;

    if (taskBeingEdited) {
      const followedNow = endFollowsNow(taskBeingEdited);
      const enteredEnd = values.end;
      // A task running over keeps its scheduled end, unless it now starts after it.
      if (followedNow && endInput) values.end = new Date(taskBeingEdited.end) > start ? taskBeingEdited.end : new Date(Math.max(current.getTime(), start.getTime() + 1)).toISOString();
      Object.assign(taskBeingEdited, values);
      if (isStarted(taskBeingEdited) && !endInput) {
        if (taskBeingEdited.status !== 'paused') taskBeingEdited.status = 'extended';
      } else if (isStarted(taskBeingEdited)) applyStartedTaskEnd(taskBeingEdited, enteredEnd, endEdited, current.getTime());
      else if (taskBeingEdited.status === 'completed') {
        if (startEdited || endEdited) reopenCompletedTask(taskBeingEdited, current.getTime());
        if (taskBeingEdited.status === 'completed') setCompletedTaskEnd(taskBeingEdited, taskBeingEdited.end);
      }
      // Only new times cancel a delay or alert again.
      if (startEdited) taskBeingEdited.delayed = false;
      taskBeingEdited.reminded = { ...(taskBeingEdited.reminded || {}), ...(startEdited && { start: false }), ...(endEdited && { end: openEnded && begun }) };
      if (endEdited) taskBeingEdited.endReached = false;
    } else {
      const status = taskCreationStatus(start, openEnded ? null : end, current, startsNow);
      const completedAt = status === 'completed' ? end.toISOString() : null;
      state.tasks.push({
        id: crypto.randomUUID(),
        ...values,
        status,
        completedAt,
        ...(completedAt ? { actualEnd: completedAt } : {}),
        breaks: values.breaks || [],
        actualBreaks: values.actualBreaks,
        pausedAt: null,
        ...(openEnded && begun ? { reminded: { end: true } } : {})
      });
    }

    saveTasks('Changes Saved!');
    taskBeingEdited = null;
    taskEndInputEdited = false;
    taskEditorRemovedBreaks = new Set();
    taskColorManuallySelected = false;
    newTaskColorFallback = null;
    $('#task-break-editor').hidden = true;
    form.reset();
    form.hidden = true;
    renderTasks();
  });
  $('#stopwatch-toggle').addEventListener('click', () => { if (state.stopwatch.startedAt) { state.stopwatch.elapsed += now() - state.stopwatch.startedAt; state.stopwatch.startedAt = null; } else { state.stopwatch.startedAt = now(); } updateStopwatch(); saveStopwatch(); });
  $('#stopwatch-reset').addEventListener('click', () => { state.stopwatch = { startedAt: null, elapsed: 0, laps: [] }; saveStopwatch(); renderLaps(); updateStopwatch(); });
  $('#lap-button').addEventListener('click', () => { const elapsed = state.stopwatch.elapsed + (state.stopwatch.startedAt ? now() - state.stopwatch.startedAt : 0); state.stopwatch.laps.push({ elapsed, description: '' }); saveStopwatch(); renderLaps(); });
  $('#countdown-start').addEventListener('click', () => {
    const { endsAt, remaining } = state.countdown;
    if (endsAt) {
      const left = endsAt - now();
      if (left <= 0) return; // already finishing
      state.countdown = { ...state.countdown, endsAt: null, remaining: left };
    } else if (remaining > 0) {
      state.countdown = { ...state.countdown, endsAt: now() + remaining, remaining: 0 };
    } else {
      const [hours, minutes, seconds] = ['hours', 'minutes', 'seconds'].map(unit => Number($(`#countdown-${unit}`).value || 0));
      const duration = (hours * 3600 + minutes * 60 + seconds) * 1000;
      if (duration <= 0) return setStatus('Enter a countdown duration.');
      state.countdown = { duration, endsAt: now() + duration, remaining: 0, alarmActive: false, occurrence: crypto.randomUUID(), dismissed: false };
    }
    updateCountdown();
    // Saving makes the service worker set or clear the countdown alarm.
    saveCountdown();
  });
  $('#countdown-reset').addEventListener('click', () => { state.countdown = { endsAt: null, remaining: 0, alarmActive: false, occurrence: null, dismissed: false }; ['hours', 'minutes', 'seconds'].forEach(unit => { $(`#countdown-${unit}`).value = 0; }); saveCountdown(); updateCountdown(); });
  wireImportExport();
}
function wireImportExport() {
  $('#export-all').addEventListener('click', () => downloadJson('offline-workspace-backup.json', state));
  $('#import-all').addEventListener('change', importData);
}
function downloadJson(name, data) { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); link.download = name; link.click(); URL.revokeObjectURL(link.href); }
async function readJson(event) { const file = event.target.files[0]; event.target.value = ''; if (!file) return null; try { return JSON.parse(await file.text()); } catch { setStatus('Import failed: choose a valid JSON file.'); return null; } }
// Returns why imported data cannot be used, or null. Bad data would otherwise be saved
// and could stop the workspace from opening.
function importError(data) {
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const hasIds = items => Array.isArray(items) && items.every(item => isObject(item) && typeof item.id === 'string' && item.id);
  const isTime = value => value == null || Number.isFinite(value);
  if ('notes' in data && !(hasIds(data.notes) && data.notes.length && data.notes.every(note => hasIds(note.blocks)))) return 'the notes data is not valid.';
  if ('tasks' in data && !hasIds(data.tasks)) return 'the schedule data is not valid.';
  if ('tasks' in data && !data.tasks.every(isSingleDayTask)) return 'calendar tasks must start and end on the same day.';
  if ('stopwatch' in data && !(isObject(data.stopwatch) && Number.isFinite(data.stopwatch.elapsed) && isTime(data.stopwatch.startedAt) &&
    Array.isArray(data.stopwatch.laps) && data.stopwatch.laps.every(isObject))) return 'the stopwatch data is not valid.';
  if ('countdown' in data && !(isObject(data.countdown) && isTime(data.countdown.endsAt) && isTime(data.countdown.remaining) && isTime(data.countdown.duration))) return 'the countdown data is not valid.';
  if (['settings', 'calendar'].some(key => key in data && !isObject(data[key]))) return 'the settings data is not valid.';
  return null;
}
async function importData(event) {
  const imported = await readJson(event);
  if (!imported) return;
  const data = Object.fromEntries(STORAGE_KEYS.filter(key => imported[key] !== undefined).map(key => [key, imported[key]]));
  if (!Object.keys(data).length) return setStatus('Import failed: no backup data found.');
  const error = importError(data);
  if (error) return setStatus(`Import failed: ${error}`);
  // The manual clock is a hidden development control, so a file must not turn it on.
  if (data.settings) data.settings = { ...state.settings, ...data.settings, timeOverride: state.settings.timeOverride };
  Object.assign(state, data);
  if (data.notes) activeNoteId = state.notes[0].id;
  applyTheme(state.settings.theme);
  applyBackgroundImage(state.settings.backgroundImageUrl);
  await saveSlices(Object.keys(data), 'Backup imported');
  renderAll();
}

function taskFormSnapshot() {
  const form = $('#task-form');
  const rows = [...form.querySelectorAll('.task-break-row')].map(row =>
    [...row.querySelectorAll('[data-break-field]')].map(field => field.value || field.textContent).join(' '));
  return {
    title: form.elements.title.value,
    color: form.elements.color.value,
    start: `${form.elements.startTime.value} ${form.elements.startPeriod.value}`,
    end: `${form.elements.endTime.value} ${form.elements.endPeriod.value}`,
    breaks: JSON.stringify([rows, [...taskEditorRemovedBreaks]])
  };
}
// Applies an outside change to the open editor without touching fields the user has edited.
function syncTaskFormWithTask(task) {
  const form = $('#task-form');
  if (!form || form.hidden) return;
  const before = taskFormSnapshot();
  const edited = Object.keys(before).filter(key => before[key] !== taskFormBaseline[key]);
  if (!edited.includes('title')) form.elements.title.value = task.title || '';
  if (!edited.includes('color')) form.elements.color.value = task.color || '#A855F7';
  syncTaskColorPicker();
  if (!edited.includes('start')) setTimeFields(form, 'start', new Date(task.start));
  taskEndInputEdited = edited.includes('end');
  if (!taskEndInputEdited) setEndField(form, task);
  if (!edited.includes('breaks')) {
    taskEditorRemovedBreaks = new Set();
    renderBreakEditor(task);
  }
  const previousBaseline = taskFormBaseline;
  taskFormBaseline = taskFormSnapshot();
  edited.forEach(key => { taskFormBaseline[key] = previousBaseline[key]; });
  updateTaskEditorSummary(new Date(task.start));
  updateExtendedTaskEndField();
  renderTaskActions(task);
}

function syncNotesUI() {
  const noteList = $('#note-list');
  const panel = $('#note-editor-panel');
  if (!noteList || !panel) return;

  const currentNote = state.notes.find(item => item.id === activeNoteId) || state.notes[0];
  if (!currentNote) {
    renderNotes();
    return;
  }
  activeNoteId = currentNote.id;

  const renderedItems = noteList.querySelectorAll('.note-list-row');
  const countChanged = renderedItems.length !== state.notes.length;
  let idsChanged = countChanged;
  if (!idsChanged) {
    const renderedButtons = noteList.querySelectorAll('.note-list-item');
    state.notes.forEach((note, index) => {
      if (renderedButtons[index]?.textContent !== (note.title || NOTE_TITLE_PLACEHOLDER)) {
        idsChanged = true;
      }
    });
  }

  if (countChanged) {
    renderNotes();
    return;
  }
  renderNotesListOnly();

  const titleInput = panel.querySelector('.note-title');
  if (titleInput && titleInput.value !== currentNote.title) {
    if (document.activeElement !== titleInput) {
      titleInput.value = currentNote.title || '';
    }
  }

  const blockList = panel.querySelector('.note-block-list');
  if (!blockList) {
    renderNotes();
    return;
  }

  const renderedBlocks = [...blockList.querySelectorAll('.editor-wrapper')];
  const blockIds = currentNote.blocks.map(b => b.id);
  const renderedIds = renderedBlocks.map(w => w.dataset.blockId);

  if (blockIds.length !== renderedIds.length || blockIds.some((id, idx) => id !== renderedIds[idx])) {
    const focusedBlockId = document.activeElement?.closest('.editor-wrapper')?.dataset.blockId;
    const isWysiwyg = document.activeElement?.classList.contains('wysiwyg');
    const isBlockTitle = document.activeElement?.classList.contains('block-title');
    const caret = isWysiwyg ? getCaretCharacterOffsetWithin(document.activeElement) : document.activeElement?.selectionStart;

    renderNotes();

    if (focusedBlockId) {
      // Rendering replaced the block list, so look in the panel for the new one.
      const restoredWrapper = panel.querySelector(`.editor-wrapper[data-block-id="${focusedBlockId}"]`);
      if (restoredWrapper) {
        if (isBlockTitle) {
          const title = restoredWrapper.querySelector('.block-title');
          title.focus();
          title.setSelectionRange(caret, caret);
        } else if (isWysiwyg) {
          const editor = restoredWrapper.querySelector('.wysiwyg');
          editor.focus();
          setCaretCharacterOffsetWithin(editor, caret);
        }
      }
    }
    return;
  }

  currentNote.blocks.forEach((block, index) => {
    const wrapper = renderedBlocks[index];
    if (!wrapper) return;

    const bTitle = wrapper.querySelector('.block-title');
    if (bTitle && bTitle.value !== (block.title || 'Text box')) {
      if (document.activeElement !== bTitle) {
        bTitle.value = block.title || 'Text box';
      }
    }

    const card = wrapper.querySelector('.editor-card');
    const collapseBtn = wrapper.querySelector('.editor-toolbar button.icon');
    const editor = wrapper.querySelector('.wysiwyg');
    if (card && editor && collapseBtn) {
      const isCollapsed = card.classList.contains('is-collapsed');
      if (isCollapsed !== !!block.collapsed) {
        card.classList.toggle('is-collapsed', !!block.collapsed);
        editor.hidden = !!block.collapsed;
        collapseBtn.textContent = block.collapsed ? 'Expand' : 'Collapse';
      }
    }

    if (card) card.style.width = `${block.width || 100}%`;
    if (editor) {
      editor.style.fontFamily = block.fontFamily || 'Arial, sans-serif';
      editor.style.fontSize = `${block.fontSize || 18}px`;
      editor.style.minHeight = `${block.height || 180}px`;

      const currentHtml = editorHtml(editor);
      if (currentHtml !== (block.html || '')) {
        if (document.activeElement !== editor) {
          editor.innerHTML = block.html || '';
          prepareEditorImages(editor, block);
        } else {
          const offset = getCaretCharacterOffsetWithin(editor);
          editor.innerHTML = block.html || '';
          prepareEditorImages(editor, block);
          setCaretCharacterOffsetWithin(editor, offset);
        }
      }
    }
  });
}

function handleStorageChanges(changes) {
  if (changes.todoState?.newValue) {
    const legacy = changes.todoState.newValue;
    for (const key of STORAGE_KEYS) {
      if (legacy[key] !== undefined && !changes[key]) {
        changes[key] = { newValue: legacy[key] };
      }
    }
  }

  if (changes.settings?.newValue) {
    const newSettings = changes.settings.newValue;
    const newJson = stableJson(newSettings);
    if (!isOwnWrite('settings', newJson)) {
      lastSavedJson.settings = newJson;
      state.settings = {
        ...clone(DEFAULT_STATE.settings),
        ...newSettings,
        timeOverride: { ...defaultTimeOverride(), ...(newSettings.timeOverride || {}) }
      };
      applyTheme(state.settings.theme);
      applyBackgroundImage(state.settings.backgroundImageUrl);
      syncTimeOverrideControls();
      refreshForTimeOverride();
    }
  }

  if (changes.calendar?.newValue) {
    const newCalendar = changes.calendar.newValue;
    const newJson = stableJson(newCalendar);
    if (!isOwnWrite('calendar', newJson)) {
      lastSavedJson.calendar = newJson;
      state.calendar = { ...clone(DEFAULT_STATE.calendar), ...newCalendar };
      renderTasks();
    }
  }

  if (changes.stopwatch?.newValue) {
    const newStopwatch = changes.stopwatch.newValue;
    const newJson = stableJson(newStopwatch);
    if (!isOwnWrite('stopwatch', newJson)) {
      lastSavedJson.stopwatch = newJson;
      state.stopwatch = newStopwatch;
      updateStopwatch();
      renderLaps();
    }
  }

  if (changes.countdown?.newValue) {
    const newCountdown = changes.countdown.newValue;
    const newJson = stableJson(newCountdown);
    if (!isOwnWrite('countdown', newJson)) {
      lastSavedJson.countdown = newJson;
      state.countdown = newCountdown;
      updateCountdown();
    }
  }

  if (changes.tasks?.newValue) {
    const newTasks = changes.tasks.newValue;
    const newJson = stableJson(newTasks);
    if (!isOwnWrite('tasks', newJson)) {
      lastSavedJson.tasks = newJson;
      state.tasks = Array.isArray(newTasks) ? tasksFromToday(newTasks) : [];
      if (taskBeingEdited) {
        const updated = state.tasks.find(t => t.id === taskBeingEdited.id);
        if (!updated) {
          taskBeingEdited = null;
          $('#task-form').hidden = true;
          showToast('The task being edited was deleted in another tab.');
        } else {
          taskBeingEdited = updated;
          syncTaskFormWithTask(updated);
        }
      }
      renderTasks();
    }
  }

  if (changes.notes?.newValue) {
    const newNotes = changes.notes.newValue;
    const newJson = stableJson(newNotes);
    // Unsaved local typing is newer than this change and is about to be stored.
    if (resizingEditorImage || notesSaveTimer !== null) return;
    if (!isOwnWrite('notes', newJson)) {
      lastSavedJson.notes = newJson;
      state.notes = Array.isArray(newNotes) && newNotes.length ? mergeById(state.notes, newNotes) : clone(DEFAULT_STATE.notes);
      if (!state.notes.some(n => n.id === activeNoteId)) {
        activeNoteId = state.notes[0]?.id || null;
      }
      syncNotesUI();
    }
  }
}

if (typeof document !== 'undefined') {
  wireEvents();
  loadState();
  chrome.storage.onChanged.addListener(handleStorageChanges);
  document.addEventListener('selectionchange', () => { rememberEditorSelection(); syncFormatButtons(); });
  // Storage events keep state current, so focus only refreshes time-based displays.
  // Reloading here would reset the open note and discard unsaved task edits.
  window.addEventListener('focus', () => {
    if (!state) return;
    renderTasks();
    updateStopwatch();
    updateCountdown();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushNotesSave(); });
  window.addEventListener('pagehide', flushNotesSave);
} else if (typeof module !== 'undefined' && module.exports) {
  // Node test entry point: expose the pure scheduling helpers without starting the UI.
  module.exports = { matchTypingShortcut, importError, stableJson, mergeById, delayedAnchors, taskElapsedWindow, taskCreationStatus, taskActivityForDay, mergeTaskDurations, randomUnusedColor, previousTaskColor, newTaskColorForTitle, taskBreaks, taskBreakEntries, taskDisplayEnd, taskEditorEnd, applyStartedTaskEnd, reopenCompletedTask, overlaps, openTaskEnd, nextFreeStart, nearestStartPeriod, splitElapsedBreaks, removeLoggedBreaks, breakAmPmDefaults, parseTimeOnDate, normalizeClockInput, shortestEndPeriod, formatDuration, countdownShare, formatElapsedDuration, calendarAxisLabel };
}
