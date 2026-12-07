importScripts('core.js');
const C = DeskCore;
let queue = Promise.resolve();

async function state() {
  let { desk } = await chrome.storage.local.get('desk');
  if (!desk) {
    const all = C.flatten(await chrome.bookmarks.getTree()).filter(bookmark => /^https?:/.test(bookmark.url));
    const candidates = all.map(bookmark => ({ ...bookmark, category: C.classify(bookmark) }));
    desk = { version: 2, items: all.length ? C.visible(candidates) : structuredClone(C.suggestions), settings: { ...C.defaults } };
    await chrome.storage.local.set({ desk });
  } else if (desk.version < 2) {
    C.migrate(desk);
    await chrome.storage.local.set({ desk });
  }
  return desk;
}

async function scratchState() {
  const { scratch } = await chrome.storage.local.get('scratch');
  return scratch || { text: '', revision: 0, updatedAt: null };
}

async function dispatch(message, sender = {}) {
  if (message.type === 'calendar') {
    try {
      return await chrome.runtime.sendNativeMessage('com.quietdesk.calendar', { action: 'today' });
    } catch {
      return { ok: false, code: 'not_installed', message: '尚未连接 Mac 日历助手。请先运行安装包中的“安装日历助手.command”，再点击连接。' };
    }
  }
  if (message.type === 'getScratch') return scratchState();
  if (message.type === 'saveScratch') {
    const current = await scratchState();
    if (message.revision !== current.revision) return { conflict: true, scratch: current };
    if (typeof message.text !== 'string' || message.text.length > 200000) throw Error('草稿最多保存 200,000 个字符');
    const scratch = { text: message.text, revision: current.revision + 1, updatedAt: new Date().toISOString() };
    await chrome.storage.local.set({ scratch });
    return { conflict: false, scratch };
  }
  const desk = await state();
  if (message.type === 'get') return desk;
  if (message.type === 'bookmarks') return C.flatten(await chrome.bookmarks.getTree()).filter(bookmark => /^https?:/.test(bookmark.url));
  if (message.type === 'open') {
    const url = C.safeURL(message.url);
    if (message.newTab) {
      await chrome.tabs.create({ url, active: !message.background });
    } else {
      if (!Number.isInteger(sender.tab?.id)) throw Error('无法识别工作台标签页，请刷新后重试');
      await chrome.tabs.update(sender.tab.id, { url });
    }
    return desk;
  }
  if (message.type === 'settings') {
    for (const [key, value] of Object.entries(message.settings || {})) {
      if (Object.hasOwn(C.defaults, key)) desk.settings[key] = value;
    }
  } else if (message.type === 'add' || message.type === 'drop') {
    const url = C.safeURL(message.url);
    const category = [...C.categories, 'inbox'].includes(message.category) ? message.category : 'inbox';
    const existing = desk.items.find(bookmark => bookmark.url === url);
    C.checkPlacement(desk.items, existing?.id, category);
    let item = existing;
    if (!item || (item.starter && message.type === 'add')) {
      let bookmark;
      if (message.bookmarkId) {
        [bookmark] = await chrome.bookmarks.get(message.bookmarkId);
        if (!bookmark || C.safeURL(bookmark.url) !== url) throw Error('书签已改变，请刷新后重试');
      } else {
        [bookmark] = await chrome.bookmarks.search({ url });
      }
      if (!bookmark && message.type === 'add') {
        const folders = await chrome.bookmarks.search({ title: 'Quiet Desk' });
        let folder = folders.find(candidate => !candidate.url);
        if (!folder) folder = await chrome.bookmarks.create({ title: 'Quiet Desk' });
        bookmark = await chrome.bookmarks.create({ parentId: folder.id, title: String(message.title || url).slice(0, 200), url });
      }
      item = {
        id: bookmark?.id || crypto.randomUUID(), title: bookmark?.title || String(message.title || new URL(url).hostname).slice(0, 200),
        url, local: !bookmark
      };
      if (existing) desk.items = desk.items.filter(bookmark => bookmark.id !== existing.id);
    }
    desk.items = C.place(desk.items, item, category, message.beforeId);
  } else if (message.type === 'move') {
    const item = desk.items.find(bookmark => bookmark.id === message.id);
    if (!item) throw Error('该书签已被移出，请刷新后重试');
    desk.items = C.place(desk.items, item, message.category, message.beforeId);
  } else if (message.type === 'remove') {
    desk.items = desk.items.filter(bookmark => bookmark.id !== message.id);
  } else {
    throw Error('未知操作');
  }
  await chrome.storage.local.set({ desk });
  return desk;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const job = message.type === 'calendar' ? dispatch(message, sender) : queue.then(() => dispatch(message, sender));
  if (message.type !== 'calendar') queue = job.catch(() => {});
  job.then(data => reply({ ok: true, data })).catch(error => reply({ ok: false, error: error.message }));
  return true;
});

function reconcile() {
  queue = queue.then(async () => {
    const { desk: stored } = await chrome.storage.local.get('desk');
    if (!stored) return;
    const desk = C.migrate(stored);
    const all = new Map(C.flatten(await chrome.bookmarks.getTree()).map(bookmark => [bookmark.id, bookmark]));
    desk.items = desk.items.filter(bookmark => bookmark.starter || bookmark.local || all.has(bookmark.id)).map(bookmark => {
      const original = all.get(bookmark.id);
      return original ? { ...bookmark, title: original.title, url: original.url } : bookmark;
    });
    await chrome.storage.local.set({ desk });
  }).catch(() => {});
}
chrome.bookmarks.onChanged.addListener(reconcile);
chrome.bookmarks.onRemoved.addListener(reconcile);
chrome.action.onClicked.addListener(tab => {
  if (!tab.url || !/^https?:/.test(tab.url)) return;
  queue = queue.then(() => dispatch({ type: 'add', url: tab.url, title: tab.title, category: 'inbox' })).then(async () => {
    await chrome.action.setBadgeText({ text: '✓', tabId: tab.id });
    setTimeout(() => chrome.action.setBadgeText({ text: '', tabId: tab.id }).catch(() => {}), 1800);
  }).catch(() => {});
});
