/* Shared data rules for the extension and its local preview. */
globalThis.DeskCore = (() => {
  const categories = ['CUHKSZ', 'AI', '生活', '其他'];
  const capacity = 4;
  const defaults = {
    theme: 'light', accent: '#a95337', density: 'comfortable', background: '',
    engine: 'google', calendarEnabled: false, calendarIds: null
  };

  function safeURL(value) {
    let input = String(value || '').trim();
    if (!/^[a-z][a-z\d+.-]*:/i.test(input)) input = 'https://' + input;
    const url = new URL(input);
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
      throw Error('请输入有效的 http / https 网址');
    }
    return url.href;
  }

  function flatten(nodes, path = '') {
    return nodes.flatMap(node => node.url
      ? [{ id: node.id, title: node.title || node.url, url: node.url, path }]
      : flatten(node.children || [], path ? path + ' / ' + node.title : node.title));
  }

  function classify(bookmark) {
    const text = `${bookmark.title} ${bookmark.url} ${bookmark.path || ''}`.toLowerCase();
    if (/cuhk|港中深|大学|blackboard|mkt\d|canvas/.test(text)) return 'CUHKSZ';
    if (/chatgpt|claude|gemini|deepseek|perplexity|人工智能|(^|\W)ai(\W|$)/.test(text)) return 'AI';
    if (/生活|旅行|购物|bilibili|youtube|taobao|小红书|xiaohongshu|netflix/.test(text)) return '生活';
    return '其他';
  }

  function visible(items) {
    return categories.flatMap(category => items.filter(item => item.category === category).slice(0, capacity));
  }

  function migrate(desk) {
    if (desk.version >= 2) return desk;
    const counts = Object.fromEntries(categories.map(category => [category, 0]));
    desk.items = desk.items.map(item => {
      const copy = { ...item };
      delete copy.opens;
      if (categories.includes(copy.category) && ++counts[copy.category] > capacity) copy.category = 'inbox';
      return copy;
    });
    desk.settings = { ...defaults, ...desk.settings };
    delete desk.settings.limit;
    desk.version = 2;
    return desk;
  }

  function checkPlacement(items, id, category) {
    if (![...categories, 'inbox'].includes(category)) throw Error('未知分类');
    const others = items.filter(item => item.category === category && item.id !== id);
    if (category !== 'inbox' && others.length >= capacity) {
      throw Error(`${category} 已有 4 个网址，请先移出一个，再添加`);
    }
  }

  // Array order belongs to the desk. Chrome bookmark indexes never participate.
  function place(items, item, category, beforeId) {
    checkPlacement(items, item.id, category);
    if (beforeId === item.id && item.category === category) return items;
    const result = items.filter(entry => entry.id !== item.id);
    const before = result.findIndex(entry => entry.id === beforeId && entry.category === category);
    const last = result.findLastIndex(entry => entry.category === category);
    result.splice(before >= 0 ? before : last + 1, 0, { ...item, category });
    return result;
  }

  // Read only during drop; browser data is protected during dragover.
  function droppedLink(transfer) {
    const uriList = transfer.getData('text/uri-list');
    const moz = transfer.getData('text/x-moz-url').split(/\r?\n/);
    const plain = transfer.getData('text/plain').trim();
    let candidates = uriList.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    if (!candidates.length && moz[0]) candidates = [moz[0]];
    if (!candidates.length && plain) candidates = plain.split(/\r?\n/).filter(Boolean);
    if (candidates.length !== 1 || !/^https?:\/\/\S+$/i.test(candidates[0])) {
      throw Error('请每次拖入一个 http / https 网址书签');
    }
    return { url: safeURL(candidates[0]), title: moz[1] || '' };
  }

  const suggestions = [
    ['香港中文大学（深圳）', 'https://www.cuhk.edu.cn/', 'CUHKSZ'],
    ['图书馆', 'https://library.cuhk.edu.cn/', 'CUHKSZ'],
    ['学术搜索', 'https://scholar.google.com/', 'CUHKSZ'],
    ['ChatGPT', 'https://chatgpt.com/', 'AI'], ['Claude', 'https://claude.ai/', 'AI'],
    ['Gemini', 'https://gemini.google.com/', 'AI'],
    ['小红书', 'https://www.xiaohongshu.com/', '生活'], ['哔哩哔哩', 'https://www.bilibili.com/', '生活'],
    ['YouTube', 'https://www.youtube.com/', '生活'],
    ['GitHub', 'https://github.com/', '其他'], ['Notion', 'https://www.notion.so/', '其他'],
    ['Gmail', 'https://mail.google.com/', '其他']
  ].map(([title, url, category], index) => ({ id: 'starter-' + index, title, url, category, starter: true }));

  return { categories, capacity, defaults, safeURL, flatten, classify, visible, migrate, checkPlacement, place, droppedLink, suggestions };
})();
