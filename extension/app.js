const $ = s => document.querySelector(s), C = DeskCore;
const live = !!globalThis.chrome?.runtime?.id;
let desk, allBookmarks=[], mode='bookmarks', managerCategory='全部', calendarData=null, calendarLoading=false;
let toastTimer, searchSequence=0;
function el(tag,cls,text) {const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function toast(message) {$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000);}
async function api(type,values={}) {
  if(live) {const r=await chrome.runtime.sendMessage({type,...values});if(!r?.ok) throw Error(r?.error||'操作失败，请重试');return r.data;}
  // A local preview is available without extension APIs. Never represents a live calendar.
  let d = C.migrate(JSON.parse(localStorage.getItem('quiet-desk-preview') || 'null') || {
    version: 2, items: structuredClone(C.suggestions), settings: { ...C.defaults }
  });
  localStorage.setItem('quiet-desk-preview', JSON.stringify(d));
  if (type === 'get') return d;
  if (type === 'bookmarks') return d.items;
  if (type === 'calendar') return {ok: false, code: 'preview', message: '预览模式无法读取 Mac 日历。安装扩展和日历助手后即可连接。'};
  if (type === 'getScratch' || type === 'saveScratch') {
    const current = JSON.parse(localStorage.getItem('quiet-desk-scratch') || 'null') || {text: '', revision: 0, updatedAt: null};
    if (type === 'getScratch') return current;
    if (values.revision !== current.revision) return {conflict: true, scratch: current};
    const scratch = {text: values.text, revision: current.revision + 1, updatedAt: new Date().toISOString()};
    localStorage.setItem('quiet-desk-scratch', JSON.stringify(scratch));
    return {conflict: false, scratch};
  }
  if (type === 'settings') Object.assign(d.settings, values.settings);
  if (type === 'add' || type === 'drop') {
    const url = C.safeURL(values.url);
    const item = d.items.find(bookmark => bookmark.url === url) || {
      id: crypto.randomUUID(), title: values.title || new URL(url).hostname, url, local: true
    };
    d.items = C.place(d.items, item, values.category, values.beforeId);
  }
  if (type === 'move') {
    const item = d.items.find(bookmark => bookmark.id === values.id);
    if (!item) throw Error('该书签已移出，请刷新后重试');
    d.items = C.place(d.items, item, values.category, values.beforeId);
  }
  if (type === 'remove') d.items = d.items.filter(bookmark => bookmark.id !== values.id);
  if (type === 'open') {
    const url = C.safeURL(values.url);
    if (values.newTab) window.open(url, '_blank', 'noopener');
    else window.location.assign(url);
  }
  localStorage.setItem('quiet-desk-preview', JSON.stringify(d));
  return d;
}
async function mutate(type,args={}) {try{desk=await api(type,args);render();return true;}catch(e){toast(e.message);return false;}}
function icon(b,size=38) {
  const n=el('span','logo');n.style.setProperty('--size',size+'px');
  const image=el('img');image.alt='';image.hidden=!live;
  if(live){const url=new URL(chrome.runtime.getURL('/_favicon/'));url.searchParams.set('pageUrl',b.url);url.searchParams.set('size','64');image.src=url.href;image.addEventListener('error',()=>image.hidden=true);}
  n.append(image,el('span','',b.title.slice(0,1).toUpperCase()));return n;
}
function action(label,handler,cls='') {const n=el('button',cls,label);n.type='button';n.addEventListener('click',handler);return n;}
async function navigate(url, event) {
  const newTab = !!(event?.metaKey || event?.ctrlKey || event?.shiftKey || event?.button === 1);
  const background = newTab && !event?.shiftKey;
  try {
    if (!newTab && globalThis.DeskScratch && !await DeskScratch.flush()) {
      toast('请先处理草稿簿的保存提示，再打开网址');
      return;
    }
    await api('open', {url, newTab, background});
  } catch (error) {
    toast(error.message);
  }
}
function openBookmark(bookmark, event) { return navigate(bookmark.url, event); }

function row(b,manage=false) {
  const n=el('div','row');n.append(icon(b,32));const text=el('div','row-text');
  const a=el('a','row-title',b.title);a.href=b.url;a.target='_self';a.rel='noopener';a.addEventListener('click',e=>{e.preventDefault();openBookmark(b,e);});
  a.addEventListener('auxclick',e=>{if(e.button===1){e.preventDefault();openBookmark(b,e);}});
  text.append(a,el('span','row-url',b.url));n.append(text);
  if(manage) {
    const sel=el('select');sel.setAttribute('aria-label','移动 '+b.title+' 到分类');
    for(const c of [...C.categories,'inbox']) {const o=el('option','',c==='inbox'?'稍后整理':c);o.value=c;sel.append(o);}sel.value=b.category;
    sel.addEventListener('change',async()=>{if(!await mutate('move',{id:b.id,category:sel.value}))sel.value=b.category;});
    const siblings = desk.items.filter(item => item.category === b.category);
    const position = siblings.findIndex(item => item.id === b.id);
    const up = action('↑', () => mutate('move', {id: b.id, category: b.category, beforeId: siblings[position - 1]?.id}), 'order-button');
    const down = action('↓', () => mutate('move', {id: b.id, category: b.category, beforeId: siblings[position + 2]?.id}), 'order-button');
    up.disabled = position <= 0;
    down.disabled = position >= siblings.length - 1;
    up.setAttribute('aria-label', '向前移动 ' + b.title);
    down.setAttribute('aria-label', '向后移动 ' + b.title);
    n.append(up, down, sel, action('移出',()=>mutate('remove',{id:b.id}),'remove'));
  } else {
    const pinned=desk.items.some(x=>x.url===b.url);
    n.append(action(pinned?'已收录':'＋ 收下',async()=>{if(pinned){openManager();return;}if(await mutate('add',{url:b.url,title:b.title,bookmarkId:b.id,category:'inbox'})){toast('已加入稍后整理');search();}},'text-button'));
  }return n;
}
function installDropTarget(box, category) {
  function canDrop(transfer) {
    return Array.from(transfer?.types || []).some(type =>
      ['application/x-quiet-desk-id', 'text/uri-list', 'text/plain', 'text/x-moz-url'].includes(type));
  }
  box.addEventListener('dragover', event => {
    if (!canDrop(event.dataTransfer)) return;
    event.preventDefault();
    const internal = Array.from(event.dataTransfer.types).includes('application/x-quiet-desk-id');
    event.dataTransfer.dropEffect = internal ? 'move' : 'copy';
    box.classList.add('drag-over');
    box.querySelectorAll('.drop-before').forEach(node => node.classList.remove('drop-before'));
    event.target.closest('.bookmark-tile')?.classList.add('drop-before');
  });
  box.addEventListener('dragleave', event => {
    if (!box.contains(event.relatedTarget)) {
      box.classList.remove('drag-over');
      box.querySelectorAll('.drop-before').forEach(node => node.classList.remove('drop-before'));
    }
  });
  box.addEventListener('drop', async event => {
    event.preventDefault();
    box.classList.remove('drag-over');
    box.querySelectorAll('.drop-before').forEach(node => node.classList.remove('drop-before'));
    const beforeId = event.target.closest('.bookmark-tile')?.dataset.id;
    const id = event.dataTransfer.getData('application/x-quiet-desk-id');
    if (id) {
      await mutate('move', {id, category, beforeId});
      return;
    }
    try {
      const link = C.droppedLink(event.dataTransfer);
      if (await mutate('drop', {...link, category, beforeId})) toast('已加入 ' + category);
    } catch (error) { toast(error.message); }
  });
}

// Prevent an accidental link navigation if a bookmark is dropped outside a quadrant.
document.addEventListener('dragover', event => {
  if (!event.target.closest('textarea,input')) event.preventDefault();
});
document.addEventListener('drop', event => {
  if (!event.target.closest('textarea,input')) event.preventDefault();
});
document.addEventListener('dragend', () => {
  document.querySelectorAll('.drag-over,.drop-before').forEach(node => node.classList.remove('drag-over', 'drop-before'));
});

function renderDate() {
  const date=new Date();
  const quote=DeskQuotes.forDate(date);
  $('#greeting').textContent=quote.text;
  $('#quoteSource').textContent=quote.source;
  $('#quoteSourceEn').textContent=quote.sourceEn;
  $('#dateLabel').textContent=date.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}).toUpperCase();
  $('#dayNumber').textContent=String(date.getDate()).padStart(2,'0');
  $('#dayCaption').replaceChildren(el('div','',date.toLocaleDateString('zh-CN',{weekday:'long'})),el('div','',date.toLocaleDateString('zh-CN',{month:'long',year:'numeric'})));
}
function appearance() {
  const s=desk.settings;
  document.body.classList.toggle('dark',s.theme==='dark'||(s.theme==='system'&&matchMedia('(prefers-color-scheme:dark)').matches));
  document.body.classList.toggle('compact',s.density==='compact');
  document.documentElement.style.setProperty('--accent',/^#[0-9a-f]{6}$/i.test(s.accent)?s.accent:C.defaults.accent);
  document.body.classList.toggle('has-bg',!!s.background);
  document.body.style.backgroundImage=s.background?`url("${s.background}")`:'';
}
function render() {
  appearance();renderDate();
  const selected=C.visible(desk.items);$('#pinCount').textContent=`${selected.length} / 16`;
  const grid=$('#quadrants');grid.replaceChildren();
  C.categories.forEach(c=>{
    const box=el('section','quadrant'),head=el('div','category-head'),title=el('div','category-title');
    box.dataset.category=c;
    title.append(el('span','',c));
    head.append(title,action('↗',()=>openManager(c)));head.lastChild.setAttribute('aria-label','管理 '+c);
    const tiles=el('div','bookmark-grid');
    for(const b of selected.filter(x=>x.category===c)) {
      const a=el('a','bookmark-tile');a.href=b.url;a.target='_self';a.rel='noopener';a.title=b.title; a.dataset.id=b.id; a.draggable=true;
      a.append(icon(b,44),el('span','bookmark-title',b.title));
      a.addEventListener('dragstart', event => {
        event.dataTransfer.setData('application/x-quiet-desk-id', b.id);
        event.dataTransfer.setData('text/uri-list', b.url);
        event.dataTransfer.setData('text/plain', b.url);
        event.dataTransfer.effectAllowed = 'copyMove';
      });
      a.addEventListener('click',e=>{e.preventDefault();openBookmark(b,e);});
      a.addEventListener('auxclick',e=>{if(e.button===1){e.preventDefault();openBookmark(b,e);}});tiles.append(a);
    }
    const remaining = C.capacity - tiles.children.length;
    for (let slot = 0; slot < remaining; slot++) {
      const add = action('＋', () => openEditor(c), 'bookmark-slot');
      add.setAttribute('aria-label', '添加网址到 ' + c);
      tiles.append(add);
    }
    installDropTarget(box, c);
    box.append(head,tiles);grid.append(box);
  });
  const inbox=desk.items.filter(b=>b.category==='inbox');$('#inboxCount').textContent=inbox.length;
  $('#inboxList').replaceChildren(...inbox.map(b=>row(b,true)));
  if(!inbox.length)$('#inboxList').append(el('p','muted','这里还空着。浏览网页时点击扩展图标，就能先收下。'));
  $('#footerNote').textContent=desk.items.some(b=>b.starter)?'起步推荐 · 可在管理书签中替换':'属于你的一小块安静。';
  if($('#manager').open)renderManager();renderCalendar();
}
function openManager(c='全部') {managerCategory=c;$('#managerSearch').value='';renderManager();if(!$('#manager').open)$('#manager').showModal();}
function renderManager() {
  $('#managerTabs').replaceChildren(...['全部',...C.categories,'inbox'].map(c=>action(c==='inbox'?'稍后整理':c,()=>{managerCategory=c;renderManager();},c===managerCategory?'active':'')));
  const q=$('#managerSearch').value.toLowerCase();const list=desk.items.filter(b=>(managerCategory==='全部'||b.category===managerCategory)&&`${b.title} ${b.url}`.toLowerCase().includes(q));
  $('#managerList').replaceChildren(...list.map(b=>row(b,true)));
  if(!list.length)$('#managerList').append(el('p','muted','还没有匹配的书签。你可以添加网址，也可以在首页搜索已有 Chrome 书签。'));
}
function openEditor(category='inbox') {$('#editForm').reset();$('#editForm').elements.category.value=category;$('#editor').showModal();}
async function search() {
  const seq=++searchSequence,q=$('#searchInput').value.trim().toLowerCase(),results=$('#searchResults');
  if(!q||mode==='web'){results.hidden=true;return;}
  try{allBookmarks=await api('bookmarks');}catch(e){toast(e.message);return;}
  if(seq!==searchSequence)return;
  const unique=new Map([...desk.items,...allBookmarks].map(b=>[b.url,b]));
  const matches=[...unique.values()].filter(b=>`${b.title} ${b.url}`.toLowerCase().includes(q)).slice(0,40);
  results.replaceChildren(...matches.map(b=>row(b)));if(!matches.length)results.append(el('p','muted','没有匹配的书签。切换“网页”可进行网络搜索。'));
  results.hidden=false;
}
function setMode(value){mode=value;$('#bookmarkMode').classList.toggle('active',mode==='bookmarks');$('#webMode').classList.toggle('active',mode==='web');$('#searchInput').placeholder=mode==='web'?'搜索网页，或输入网址…':'搜索书签名称或网址…';search();$('#searchInput').focus();}
function renderCalendar() {
  const body=$('#calendarBody');body.replaceChildren();
  if(calendarLoading){body.append(el('p','muted','正在读取 Mac 日历…'));return;}
  if(!desk.settings.calendarEnabled||!calendarData?.ok) {
    const empty=el('div','calendar-empty');empty.append(el('div','calendar-art','Aa'),el('h3','',desk.settings.calendarEnabled?'还差一步，连接你的日程':'把今天的安排，放在这里。'));
    empty.append(el('p','',calendarData?.message||'连接 Mac 日历，让课程、会议和生活安排，在新的一页里自然出现。'));
    empty.append(action('连接 Mac 日历 ↗',connectCalendar,'primary'));body.append(empty);$('#calendarFoot').textContent='来自 Mac 日历 · 仅在本机读取';return;
  }
  const ids=desk.settings.calendarIds;const events=calendarData.events.filter(e=>ids===null||ids.includes(e.calendarId));
  if(!events.length) body.append(el('div','calendar-empty','今天没有日程，给自己留一点空白。'));
  const now=Date.now();
  for(const event of events) {
    const start=new Date(event.start),end=new Date(event.end),past=end.getTime()<=now,ongoing=!event.allDay&&start.getTime()<=now&&!past;
    const n=el('div','event'+(past?' past':''));const time=d=>d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
    n.append(el('time','',event.allDay?'全天':time(start)));
    const info=el('div','event-info');if(/^#[0-9a-f]{6}$/i.test(event.color||''))info.style.borderColor=event.color;
    info.append(el('h3','',event.title||'未命名日程'));
    if(!event.allDay)info.append(el('p',ongoing?'ongoing':'',`${ongoing?'进行中 · ':''}${time(start)} – ${time(end)}${end.toDateString()!==start.toDateString()?'（跨日）':''}`));
    if(event.location) info.append(el('p','',event.location));info.append(el('p','',event.calendarTitle));n.append(info);body.append(n);
  }
  $('#calendarFoot').textContent=`Mac 日历 · ${events.length} 项安排 · ${new Date(calendarData.fetchedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 更新${calendarData.truncated?' · 日程过多，仅载入前 500 项':''}`;
  renderCalendarChoices();
}
function renderCalendarChoices() {
  const target=$('#calendarChoices');target.replaceChildren();if(!calendarData?.ok||!desk.settings.calendarEnabled)return;
  target.append(el('p','muted','选择显示的日历：'));
  for(const cal of calendarData.calendars){const label=el('label','calendar-choice');const input=el('input');input.type='checkbox';input.checked=desk.settings.calendarIds===null||desk.settings.calendarIds.includes(cal.id);
    input.addEventListener('change',()=>{let ids=desk.settings.calendarIds??calendarData.calendars.map(c=>c.id);ids=input.checked?[...new Set([...ids,cal.id])]:ids.filter(id=>id!==cal.id);mutate('settings',{settings:{calendarIds:ids}});});
    label.append(input,document.createTextNode(cal.title));target.append(label);}
}
async function loadCalendar(){if(calendarLoading||!desk.settings.calendarEnabled)return;calendarLoading=true;renderCalendar();try{calendarData=await api('calendar');}catch(e){calendarData={ok:false,message:'读取失败，请刷新重试。'};}finally{calendarLoading=false;renderCalendar();}}
async function connectCalendar(){await mutate('settings',{settings:{calendarEnabled:true}});await loadCalendar();if(!calendarData?.ok)toast(calendarData?.message||'请完成日历助手安装');}
function openSettings(){for(const k of ['theme','accent','density','engine'])$('#'+k).value=desk.settings[k];renderCalendarChoices();$('#settings').showModal();}
document.querySelectorAll('.close').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
$('#manageButton').addEventListener('click',()=>openManager());$('#settingsButton').addEventListener('click',openSettings);
$('#managerSearch').addEventListener('input',renderManager);$('#addBookmark').addEventListener('click',()=>openEditor(managerCategory==='全部'?'inbox':managerCategory));$('#addInbox').addEventListener('click',()=>openEditor());
$('#editForm').addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('[type=submit]');button.disabled=true;const data=Object.fromEntries(new FormData(e.target));try{if(await mutate('add',data)){$('#editor').close();toast('已保存');}}finally{button.disabled=false;}});
$('#bookmarkMode').addEventListener('click',()=>setMode('bookmarks'));$('#webMode').addEventListener('click',()=>setMode('web'));$('#searchInput').addEventListener('input',search);
$('#searchForm').addEventListener('submit',async e=>{e.preventDefault();const q=$('#searchInput').value.trim();if(!q)return;if(mode==='bookmarks'){await search();return;}
  let url;try{if(/^https?:\/\//i.test(q)||/^[\w-]+\.[a-z]{2,}(\/\S*)?$/i.test(q))url=C.safeURL(q);}catch(err){toast(err.message);return;}
  if(!url){const engines={google:'https://www.google.com/search?q=',bing:'https://www.bing.com/search?q=',baidu:'https://www.baidu.com/s?wd='};url=(engines[desk.settings.engine]||engines.google)+encodeURIComponent(q);}await navigate(url);});
for (const key of ['theme', 'accent', 'density', 'engine']) {
  $('#' + key).addEventListener('change', () => mutate('settings', {settings: {[key]: $('#' + key).value}}));
}
$('#background').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024){toast('请选择 5 MB 以内的 PNG、JPG 或 WebP 图片');return;}
  try{const bitmap=await createImageBitmap(file);const ratio=Math.min(1,1920/bitmap.width,1920/bitmap.height);const canvas=document.createElement('canvas');canvas.width=bitmap.width*ratio;canvas.height=bitmap.height*ratio;canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();await mutate('settings',{settings:{background:canvas.toDataURL('image/jpeg',.8)}});}catch(err){toast('无法读取图片，请换一张重试');}e.target.value='';});
$('#clearBackground').addEventListener('click',()=>mutate('settings',{settings:{background:''}}));$('#connectCalendar').addEventListener('click',connectCalendar);$('#refreshCalendar').addEventListener('click',loadCalendar);
$('#disconnectCalendar').addEventListener('click',async()=>{calendarData=null;await mutate('settings',{settings:{calendarEnabled:false}});renderCalendarChoices();});
$('#exportData').addEventListener('click',async()=>{const scratch=await api('getScratch');const blob=new Blob([JSON.stringify({...desk,scratch},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=el('a');a.href=url;a.download='quiet-desk-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('已导出书签、草稿与设置');});
document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key==='k'&&!document.querySelector('dialog[open]')){e.preventDefault();$('#searchInput').focus();}});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>desk&&appearance());
if(live)chrome.storage.onChanged.addListener(changes=>{if(changes.desk?.newValue){desk=changes.desk.newValue;render();}});
let dateKey=new Date().toDateString();setInterval(()=>{renderDate();if(!document.hidden&&desk?.settings.calendarEnabled)loadCalendar();dateKey=new Date().toDateString();},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&desk){renderDate();if(new Date().toDateString()!==dateKey)calendarData=null;loadCalendar();}});
(async()=>{try{desk=await api('get');$('#previewTag').hidden=live;render();if(desk.settings.calendarEnabled)loadCalendar();}catch(e){toast('工作台未能加载：'+e.message);}})();
