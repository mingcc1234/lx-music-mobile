/* K歌/遥控手机页面公共逻辑 */
var toastTimer = null;
var lastThemeSig = '';
var volumeTimer = null;
var volumeDragging = false;
var favoriteIds = {};
var favTarget = null;

var importFolders = [];
var importTargetId = 'love';
var importPreferredId = '';
var importBusy = false;
var importSeq = 0;
var importPrefer = 'original';
var importJobId = '';
var importPollTimer = null;
var importNotFoundNames = [];

function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function escJs(s) {
  return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"');
}
function toast(msg) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.className = 'toast'; }, 2200);
}
function getJson(url) {
  return fetch(url).then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: 'network' }; });
}
function post(url, data) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data || {})
  }).then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: 'network' }; });
}
function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text).then(function () {
      toast('已复制');
    }).catch(function () {
      fallbackCopyText(text);
    });
    return;
  }
  fallbackCopyText(text);
}
function fallbackCopyText(text) {
  try {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    toast('已复制');
  } catch (e) {
    toast('复制失败');
  }
}
function parseTime(str) {
  var parts = String(str || '0:00').split(':');
  var total = 0;
  for (var i = 0; i < parts.length; i++) total = total * 60 + (Number(parts[i]) || 0);
  return total;
}
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  var m = Math.floor(sec / 60);
  var s = sec % 60;
  return (m < 10 ? '0' + m : m) + ':' + (s < 10 ? '0' + s : s);
}
function applyTheme(t) {
  if (!t) return;
  var sig = JSON.stringify(t);
  if (sig === lastThemeSig) return;
  lastThemeSig = sig;
  var style = document.documentElement.style;
  var vars = {
    '--bg': t.bg, '--card': t.card, '--card2': t.card2, '--card3': t.card3,
    '--text': t.text, '--sub': t.sub, '--primary': t.primary,
    '--primary-dark': t.primaryDark, '--on-primary': t.onPrimary,
    '--border': t.border, '--line': t.line,
    '--primary-soft': t.primarySoft, '--primary-faint': t.primaryFaint,
    '--danger': t.danger, '--danger-soft': t.dangerSoft,
    '--info': t.info, '--info-soft': t.infoSoft,
    '--warn': t.warn, '--warn-soft': t.warnSoft,
    '--favorite': t.favorite, '--favorite-off': t.favoriteOff, '--shadow': t.cardShadow
  };
  for (var key in vars) {
    if (vars[key] != null) style.setProperty(key, vars[key]);
  }
  style.setProperty('--bg-overlay', t.bgOverlay || t.bg);
  document.documentElement.setAttribute('data-theme', t.isDark ? 'dark' : 'light');
  style.colorScheme = t.isDark ? 'dark' : 'light';
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t.bg);
  loadThemeBackground(t);
}
var lastThemeBgKey = '';
function loadThemeBackground(t) {
  var key = t && (t.bgKey || (t.id + '|' + (t.isDark ? 1 : 0) + '|' + t.primary)) || '';
  if (key === lastThemeBgKey) return;
  lastThemeBgKey = key;
  getJson('/api/theme-bg?key=' + enc(key)).then(function (res) {
    if (key !== lastThemeBgKey) return;
    var url = res && res.ok && res.url ? res.url : '';
    var style = document.documentElement.style;
    if (url) style.setProperty('--bg-image', 'url("' + String(url).replace(/"/g, '\\"') + '")');
    else style.setProperty('--bg-image', 'none');
  });
}
function applyVolumeUi(value) {
  var slider = document.getElementById('volumeSlider');
  var label = document.getElementById('volumeValue');
  var v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  if (slider) {
    slider.value = v;
    slider.style.setProperty('--vol', v + '%');
  }
  if (label) label.textContent = v + '%';
}
function onVolumeInput(value) {
  var v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  var slider = document.getElementById('volumeSlider');
  if (slider) slider.style.setProperty('--vol', v + '%');
  var label = document.getElementById('volumeValue');
  if (label) label.textContent = v + '%';
  if (typeof lastState !== 'undefined' && lastState) lastState.volume = v;
  if (volumeTimer) clearTimeout(volumeTimer);
  volumeTimer = setTimeout(function () {
    volumeTimer = null;
    post('/api/volume', { value: v });
  }, 120);
}
function onVolumeChange(value) {
  var v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  if (typeof lastState !== 'undefined' && lastState) lastState.volume = v;
  if (volumeTimer) {
    clearTimeout(volumeTimer);
    volumeTimer = null;
  }
  post('/api/volume', { value: v });
  setTimeout(function () { volumeDragging = false; }, 350);
}
function updateProgressDisplay() {
  if (typeof lastState === 'undefined' || !lastState || !lastState.current) {
    var pb = document.getElementById('progressBar');
    if (pb) pb.style.width = '0%';
    var nt = document.getElementById('nowTime');
    var mt = document.getElementById('maxTime');
    if (nt) nt.textContent = '00:00';
    if (mt) mt.textContent = '00:00';
    return;
  }
  var now = playBaseNow;
  if (playIsPlaying) now = Math.min(playMax, playBaseNow + (Date.now() - playBaseAt) / 1000);
  var pct = playMax > 0 ? Math.max(0, Math.min(100, now / playMax * 100)) : 0;
  var bar = document.getElementById('progressBar');
  if (bar) bar.style.width = pct + '%';
  var nowEl = document.getElementById('nowTime');
  var maxEl = document.getElementById('maxTime');
  if (nowEl) nowEl.textContent = fmtTime(now);
  if (maxEl) maxEl.textContent = fmtTime(playMax);
}

/* ===== 收藏 / 收藏夹 ===== */
function isFav(id) { return !!favoriteIds[id]; }
function loadFavorites(allowRetry) {
  getJson('/api/remote/fav-folders').then(function (res) {
    if (!res || !res.ok) {
      if (allowRetry !== false) setTimeout(function () { loadFavorites(false); }, 1500);
      return;
    }
    favoriteIds = {};
    (res.ids || []).forEach(function (id) { favoriteIds[id] = 1; });
    updateFavButtons();
  });
}
function updateFavButtons() {
  var els = document.querySelectorAll('[data-fav-id]');
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    var id = el.getAttribute('data-fav-id');
    var on = isFav(id);
    el.textContent = on ? '★' : '☆';
    el.className = 'btn-fav' + (on ? '' : ' off');
  }
}
function openFavPicker(id, listId, itemId, songName, songSinger) {
  if (!id) return;
  favTarget = { id: id, listId: listId || '', itemId: itemId || id, name: songName || '', singer: songSinger || '' };
  var title = document.getElementById('favModalTitle');
  if (title) title.textContent = songName ? ('收藏「' + songName + '」') : '收藏到收藏夹';
  document.getElementById('favFolders').innerHTML = '<div class="empty">正在加载收藏夹...</div>';
  document.getElementById('favModal').className = 'modal-mask';
  loadFavFolders();
}
function closeFavPicker() {
  document.getElementById('favModal').className = 'modal-mask hidden';
  favTarget = null;
}
function loadFavFolders() {
  if (!favTarget) return;
  var target = favTarget;
  getJson('/api/remote/fav-folders?id=' + enc(target.id)).then(function (res) {
    if (!favTarget || favTarget !== target) return;
    if (!res || !res.ok) {
      document.getElementById('favFolders').innerHTML = '<div class="empty">收藏夹加载失败</div>';
      return;
    }
    favoriteIds = {};
    (res.ids || []).forEach(function (id) { favoriteIds[id] = 1; });
    updateFavButtons();
    renderFavFolders(res.folders || []);
  });
}
function renderFavFolders(folders) {
  var el = document.getElementById('favFolders');
  if (!folders.length) {
    el.innerHTML = '<div class="empty">还没有收藏夹，点击下方新建一个吧</div>';
    return;
  }
  el.innerHTML = folders.map(function (folder) {
    var icon = folder.id === 'love' ? '❤️' : '📁';
    return '<button class="folder-item" onclick="pickFavFolder(\'' + escJs(folder.id) + '\',' + (folder.has ? 'true' : 'false') + ')">' +
      '<span class="folder-ico">' + icon + '</span>' +
      '<span class="folder-info"><span class="folder-name">' + esc(folder.name) + '</span>' +
      '<div class="folder-count">' + folder.count + ' 首歌曲' + (folder.has ? ' · 已收藏' : '') + '</div></span>' +
      (folder.has ? '<span class="folder-check">✓</span>' : '') +
      '</button>';
  }).join('');
}
function pickFavFolder(folderId, has) {
  if (!favTarget) return;
  var target = favTarget;
  if (has) {
    post('/api/remote/list-remove', { listId: folderId, id: target.id }).then(function (res) {
      if (!res || !res.ok) {
        toast((res && res.message) || '取消收藏失败');
        return;
      }
      toast('已取消收藏');
      afterFavChanged();
    });
    return;
  }
  post('/api/remote/list-add', {
    id: target.id,
    listId: target.listId,
    itemId: target.itemId,
    targetListId: folderId,
    name: target.name,
    singer: target.singer
  }).then(function (res) {
    if (!res || !res.ok) {
      toast((res && res.message) || '收藏失败');
      return;
    }
    toast(res.message || '已收藏');
    afterFavChanged();
  });
}
function afterFavChanged() {
  loadFavFolders();
  if (typeof currentTab !== 'undefined' && currentTab === 'my' && typeof my !== 'undefined' && my.view === 'songs') {
    reloadActiveMyList();
  }
}
function reloadActiveMyList() {
  if (typeof my === 'undefined' || my.view !== 'songs') return;
  var listId = my.activeId;
  var name = my.activeName;
  getJson('/api/remote/list-songs?listId=' + enc(listId)).then(function (res) {
    if (my.view !== 'songs' || my.activeId !== listId || my.activeName !== name) return;
    if (!res || !res.ok) return;
    my.songs = res.list || [];
    if (typeof renderMy === 'function') renderMy();
  });
}
function createFavFolder() {
  var input = prompt('请输入收藏夹名称（最多20个字）', '');
  if (input == null) return;
  var name = String(input).replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name) {
    toast('请输入收藏夹名称');
    return;
  }
  post('/api/remote/list-create', { name: name }).then(function (res) {
    if (!res || !res.ok) {
      toast((res && res.message) || '创建失败');
      return;
    }
    toast('已创建收藏夹「' + (res.name || name) + '」');
    if (!favTarget) {
      loadFavFolders();
      return;
    }
    var target = favTarget;
    post('/api/remote/list-add', {
      id: target.id,
      listId: target.listId,
      itemId: target.itemId,
      targetListId: res.id,
      name: target.name,
      singer: target.singer
    }).then(function (addRes) {
      if (addRes && addRes.ok) toast(addRes.message || '已收藏');
      else toast((addRes && addRes.message) || '收藏失败');
      afterFavChanged();
    });
  });
}

/* ===== 我的列表操作 ===== */
function copyMyListNames() {
  if (typeof my === 'undefined' || !my.songs || !my.songs.length) {
    toast('列表暂无歌曲');
    return;
  }
  var lines = my.songs.map(function (item) {
    return item.singer ? (item.name + ' - ' + item.singer) : item.name;
  });
  copyText(lines.join('\n'));
}
function renameMyFolder() {
  if (typeof my === 'undefined' || !my.activeId) return;
  var input = prompt('请输入新的收藏夹名称（最多20个字）', my.activeName || '');
  if (input == null) return;
  var name = String(input).replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name) {
    toast('请输入收藏夹名称');
    return;
  }
  post('/api/remote/list-rename', { listId: my.activeId, name: name }).then(function (res) {
    if (!res || !res.ok) {
      toast((res && res.message) || '重命名失败');
      return;
    }
    my.activeName = res.name || name;
    toast('已重命名');
    if (typeof renderMy === 'function') renderMy();
  });
}
function deleteMyFolder() {
  if (typeof my === 'undefined' || !my.activeId) return;
  if (!confirm('确定删除收藏夹「' + (my.activeName || '') + '」吗？收藏夹内的歌曲也会被删除')) return;
  post('/api/remote/list-delete', { listId: my.activeId }).then(function (res) {
    if (!res || !res.ok) {
      toast((res && res.message) || '删除失败');
      return;
    }
    toast('已删除收藏夹');
    my.view = 'lists';
    my.activeId = '';
    my.activeName = '';
    my.songs = [];
    if (typeof loadMyLists === 'function') loadMyLists();
    if (typeof renderMy === 'function') renderMy();
  });
}

/* ===== 导入复制的歌名 ===== */
var IMPORT_PREFER_OPTIONS = [
  { value: 'original', label: '原唱优先' },
  { value: 'instrumental', label: '伴奏优先' },
  { value: 'any', label: '不限版本' }
];

function renderImportPrefers() {
  var el = document.getElementById('importPrefers');
  if (!el) return;
  el.innerHTML = IMPORT_PREFER_OPTIONS.map(function (opt) {
    return '<button class="' + (importPrefer === opt.value ? 'active' : '') + '" onclick="selectImportPrefer(\'' + opt.value + '\')">' + opt.label + '</button>';
  }).join('');
}
function selectImportPrefer(value) {
  if (importBusy) return;
  importPrefer = value;
  renderImportPrefers();
}
function setImportUiBusy(busy) {
  importBusy = busy;
  var btn = document.getElementById('importSubmitBtn');
  var cancelBtn = document.getElementById('importCancelBtn');
  var textEl = document.getElementById('importText');
  if (btn) {
    btn.disabled = busy;
    if (!busy) btn.textContent = '开始导入';
  }
  if (cancelBtn) cancelBtn.className = busy ? 'import-cancel-btn' : 'import-cancel-btn hidden';
  if (textEl) textEl.disabled = busy;
}
function openImportModal(preferredId) {
  var seq = ++importSeq;
  importPreferredId = preferredId || '';
  importTargetId = importPreferredId || 'love';
  importPrefer = 'original';
  importJobId = '';
  importNotFoundNames = [];
  if (importPollTimer) {
    clearTimeout(importPollTimer);
    importPollTimer = null;
  }
  setImportUiBusy(false);
  document.getElementById('importText').value = '';
  document.getElementById('importHint').textContent = '导入时会按歌名自动搜索匹配歌曲';
  document.getElementById('importFolders').innerHTML = '<span class="hint" style="margin:0">正在加载收藏夹...</span>';
  var copyBtn = document.getElementById('importCopyNotFoundBtn');
  if (copyBtn) copyBtn.className = 'btn-more hidden';
  var cancelBtn = document.getElementById('importCancelBtn');
  if (cancelBtn) cancelBtn.className = 'import-cancel-btn hidden';
  renderImportPrefers();
  document.getElementById('importModal').className = 'modal-mask';
  loadImportFolders();
  if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
    navigator.clipboard.readText().then(function (text) {
      if (seq !== importSeq || !text) return;
      var el = document.getElementById('importText');
      if (el.value.trim()) return;
      el.value = text;
      onImportTextInput();
    }).catch(function () {});
  }
}
function closeImportModal() {
  if (importBusy) {
    toast('正在导入中，请稍候或取消');
    return;
  }
  importSeq++;
  if (importPollTimer) {
    clearTimeout(importPollTimer);
    importPollTimer = null;
  }
  document.getElementById('importModal').className = 'modal-mask hidden';
}
function loadImportFolders() {
  getJson('/api/remote/fav-folders').then(function (res) {
    if (!res || !res.ok) {
      document.getElementById('importFolders').innerHTML = '<span class="hint" style="margin:0">收藏夹加载失败</span>';
      return;
    }
    importFolders = res.folders || [];
    var hasTarget = importFolders.some(function (folder) { return folder.id === importTargetId; });
    if (!hasTarget) {
      var hasPreferred = importFolders.some(function (folder) { return folder.id === importPreferredId; });
      if (hasPreferred) importTargetId = importPreferredId;
      else if (importFolders.length) importTargetId = importFolders[0].id;
      else importTargetId = 'love';
    }
    renderImportFolders();
  });
}
function renderImportFolders() {
  var el = document.getElementById('importFolders');
  if (!importFolders.length) {
    el.innerHTML = '<span class="hint" style="margin:0">暂无收藏夹</span>';
    return;
  }
  el.innerHTML = importFolders.map(function (folder) {
    return '<button class="' + (folder.id === importTargetId ? 'active' : '') + '" onclick="selectImportFolder(\'' + escJs(folder.id) + '\')">' + esc(folder.name) + '（' + folder.count + '）</button>';
  }).join('');
}
function selectImportFolder(id) {
  if (importBusy) return;
  importTargetId = id;
  renderImportFolders();
}
function countImportLines(text) {
  var seen = {};
  var count = 0;
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var value = line.trim();
    if (!value) return;
    var key = value.toLowerCase();
    if (seen[key]) return;
    seen[key] = 1;
    count++;
  });
  return count;
}
function onImportTextInput() {
  if (importBusy) return;
  var count = countImportLines(document.getElementById('importText').value);
  document.getElementById('importHint').textContent = count ? ('识别到 ' + count + ' 首歌名，点击开始导入') : '导入时会按歌名自动搜索匹配歌曲';
}
function submitImportNames() {
  if (importBusy) return;
  var text = document.getElementById('importText').value;
  var count = countImportLines(text);
  if (!count) { toast('请先粘贴歌名'); return; }
  setImportUiBusy(true);
  document.getElementById('importHint').textContent = '正在创建导入任务...';
  var copyBtn = document.getElementById('importCopyNotFoundBtn');
  if (copyBtn) copyBtn.className = 'btn-more hidden';
  post('/api/remote/import-names/start', {
    targetListId: importTargetId,
    text: text,
    prefer: importPrefer
  }).then(function (res) {
    if (!res || !res.ok) {
      setImportUiBusy(false);
      var msg = (res && res.message) || '导入失败';
      document.getElementById('importHint').textContent = msg;
      toast(msg);
      return;
    }
    importJobId = res.jobId;
    document.getElementById('importHint').textContent = '准备导入 ' + res.total + ' 首歌...';
    pollImportJob(res.jobId);
  });
}
function pollImportJob(jobId) {
  if (importPollTimer) clearTimeout(importPollTimer);
  importPollTimer = setTimeout(function () {
    importPollTimer = null;
    if (!importJobId || importJobId !== jobId) return;
    getJson('/api/remote/import-names/status?jobId=' + enc(jobId)).then(function (res) {
      if (!importJobId || importJobId !== jobId) return;
      if (!res || !res.ok) {
        pollImportJob(jobId);
        return;
      }
      var hint = document.getElementById('importHint');
      var btn = document.getElementById('importSubmitBtn');
      if (res.status === 'queued') {
        if (hint) hint.textContent = '排队中，前面还有任务...';
        if (btn) btn.textContent = '排队中...';
      } else if (res.status === 'running') {
        if (hint) hint.textContent = '正在搜索并导入 ' + res.done + '/' + res.total + '...';
        if (btn) btn.textContent = '导入中 ' + res.done + '/' + res.total;
      }
      if (res.status === 'done' || res.status === 'failed' || res.status === 'cancelled') {
        handleImportJobEnd(res);
      } else {
        pollImportJob(jobId);
      }
    });
  }, 700);
}
function handleImportJobEnd(res) {
  importJobId = '';
  setImportUiBusy(false);
  var hint = document.getElementById('importHint');
  if (res.status === 'done') {
    var summary = res.message || ('导入完成：成功 ' + res.added + ' 首，已存在 ' + res.existed + ' 首，未找到 ' + res.notFound + ' 首');
    if (hint) hint.textContent = summary;
    toast(summary);
    importNotFoundNames = res.notFoundList || [];
    var copyBtn = document.getElementById('importCopyNotFoundBtn');
    if (copyBtn) copyBtn.className = importNotFoundNames.length ? 'btn-more' : 'btn-more hidden';
    if (typeof currentTab !== 'undefined' && currentTab === 'my' && typeof my !== 'undefined') {
      if (my.view === 'songs') reloadActiveMyList();
      else if (typeof loadMyLists === 'function') loadMyLists();
    }
  } else if (res.status === 'cancelled') {
    if (hint) hint.textContent = '已取消导入';
    toast('已取消导入');
  } else {
    var msg = res.message || '导入失败';
    if (hint) hint.textContent = msg;
    toast(msg);
  }
}
function cancelImportJob() {
  if (!importJobId) return;
  var jobId = importJobId;
  document.getElementById('importHint').textContent = '正在取消导入...';
  post('/api/remote/import-names/cancel', { jobId: jobId }).then(function () {});
}
function copyImportNotFound() {
  if (!importNotFoundNames.length) return;
  copyText(importNotFoundNames.join('\n'));
}
