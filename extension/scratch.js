/* Scratch is stored separately so typing never replaces bookmark state. */
(() => {
  const text = document.querySelector('#scratchText');
  const status = document.querySelector('#scratchStatus');
  const conflict = document.querySelector('#scratchConflict');
  const retry = document.querySelector('#scratchRetry');
  const recoveryKey = 'quiet-desk-scratch-recovery';
  let saved = { text: '', revision: 0, updatedAt: null };
  let timer;
  let saving = false;
  let ready = false;
  let conflicted = false;
  let pendingRemote = null;

  function remember() {
    try {
      if (text.value === saved.text) sessionStorage.removeItem(recoveryKey);
      else sessionStorage.setItem(recoveryKey, JSON.stringify({text: text.value, baseRevision: saved.revision}));
    } catch {
      status.textContent = '正在编辑，请保持此页打开直至保存';
    }
  }

  function showConflict(current) {
    saved = current;
    conflicted = true;
    conflict.hidden = false;
    status.textContent = '有其他页面的更新';
  }

  let saveOperation = null;
  function save() {
    clearTimeout(timer);
    if (saveOperation) return saveOperation;
    saveOperation = performSave().finally(() => { saveOperation = null; });
    return saveOperation;
  }

  async function performSave() {
    clearTimeout(timer);
    if (!ready || saving || conflicted) return;
    if (text.value === saved.text) {
      status.textContent = '已保存到本机';
      remember();
      return;
    }
    const snapshot = text.value;
    saving = true;
    retry.hidden = true;
    status.textContent = '保存中…';
    try {
      const result = await api('saveScratch', {text: snapshot, revision: saved.revision});
      if (result.conflict) {
        showConflict(result.scratch);
      } else {
        saved = result.scratch;
        remember();
        status.textContent = text.value === saved.text ? '已保存到本机' : '待保存';
      }
    } catch {
      status.textContent = '保存失败，草稿仍保留在此页';
      retry.hidden = false;
    } finally {
      saving = false;
      if (pendingRemote) {
        const current = pendingRemote;
        pendingRemote = null;
        receive(current);
      }
    }
    if (!conflicted && retry.hidden && text.value !== saved.text) timer = setTimeout(save, 300);
  }

  globalThis.DeskScratch = {
    async flush() {
      if (!ready) return true;
      await save();
      if (!conflicted && retry.hidden && text.value !== saved.text) await save();
      return !conflicted && retry.hidden && text.value === saved.text;
    }
  };

  text.addEventListener('input', () => {
    remember();
    status.textContent = conflicted ? '有其他页面的更新' : '待保存';
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  });
  text.addEventListener('blur', save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);
  retry.addEventListener('click', save);
  document.querySelector('#scratchKeep').addEventListener('click', () => {
    conflicted = false;
    conflict.hidden = true;
    save();
  });
  document.querySelector('#scratchLoad').addEventListener('click', async () => {
    try {
      saved = await api('getScratch');
      text.value = saved.text;
      conflicted = false;
      conflict.hidden = true;
      retry.hidden = true;
      remember();
      status.textContent = '已载入保存的内容';
    } catch { status.textContent = '读取失败，请重试'; }
  });

  function receive(current) {
    if (!current) return;
    if (saving) {
      if (!pendingRemote || current.revision > pendingRemote.revision) pendingRemote = current;
      return;
    }
    if (!ready || current.revision <= saved.revision) return;
    if (text.value !== saved.text) {
      showConflict(current);
    } else {
      saved = current;
      text.value = current.text;
      remember();
      status.textContent = '已更新为本机最新草稿';
    }
  }
  if (live) chrome.storage.onChanged.addListener(changes => receive(changes.scratch?.newValue));
  else window.addEventListener('storage', event => {
    if (event.key === 'quiet-desk-scratch' && event.newValue) receive(JSON.parse(event.newValue));
  });

  (async () => {
    try {
      saved = await api('getScratch');
      let recovery;
      try { recovery = JSON.parse(sessionStorage.getItem(recoveryKey)); } catch {}
      text.value = recovery?.text ?? saved.text;
      text.disabled = false;
      ready = true;
      if (recovery && recovery.text !== saved.text && recovery.baseRevision !== saved.revision) {
        showConflict(saved);
      } else if (text.value !== saved.text) {
        save();
      } else {
        status.textContent = '自动保存到本机';
        remember();
      }
    } catch {
      status.textContent = '读取草稿失败，请刷新此页重试';
    }
  })();
})();
