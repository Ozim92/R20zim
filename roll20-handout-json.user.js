// ==UserScript==
// @name         Roll20 Handout JSON
// @namespace    https://github.com/Ozim92
// @version      0.1.0
// @description  Export or restore the notes of one Roll20 handout as JSON (GM only).
// @homepageURL  https://github.com/TheGiddyLimit/betterR20
// @match        https://app.roll20.net/editor*
// @grant        unsafeWindow
// @run-at       document-idle
// @downloadURL  none
// @noframes
// ==/UserScript==

// The handout JSON workflow was developed in a local betteR20 build.
// Upstream: https://github.com/TheGiddyLimit/betterR20
// Jumpgate branch by DeathStalker471: https://github.com/DeathStalker471/betterR20

(() => {
  'use strict';
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const MAX_NOTE_LENGTH = 900_000;
  const ROWS = 'li.handout, .journalitem.handout';
  const ROOTS = '#journal, #journalcontainer';
  const BAR = 'ozim-handout-json';
  const TAGS = new Set('p div span br b strong i em u s strike sup sub h1 h2 h3 h4 h5 h6 ul ol li blockquote pre code hr a img table caption thead tbody tfoot tr td th'.split(' '));
  const DROP = new Set('script style iframe object embed form input button textarea template svg math link meta base'.split(' '));

  function getEntry(payload) {
    const entry = payload?.handout ?? (Array.isArray(payload?.handouts) && payload.handouts.length === 1 ? payload.handouts[0] : null);
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('В файле нет одной записки Roll20.');
    const fields = {};
    for (const [key, source] of [['notes', 'blobNotes'], ['gmnotes', 'blobGmNotes']]) {
      if (entry[source] == null) continue;
      if (typeof entry[source] !== 'string' || entry[source].length > MAX_NOTE_LENGTH) throw new Error('Поля заметок должны быть текстом допустимого размера.');
      fields[key] = entry[source];
    }
    if (!Object.keys(fields).length) throw new Error('В файле нет содержимого для восстановления.');
    const label = entry.title ?? entry.attributes?.name;
    return {title: typeof label === 'string' ? label.slice(0, 120) : '', fields};
  }

  function permittedUrl(value) {
    try {
      const url = new URL(value, 'https://app.roll20.net/');
      return value?.trim() && url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }

  function safeFilename(title) {
    return String(title || 'handout').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, '_').slice(0, 110) || 'handout';
  }

  function cleanHtml(value, doc) {
    const input = doc.createElement('template');
    input.innerHTML = value;
    const output = doc.createElement('template');
    const inert = output.content.ownerDocument;
    function copy(nodes, parent, depth) {
      if (depth > 80) throw new Error('В записке слишком сложная разметка.');
      for (const node of nodes) {
        if (node.nodeType === 3) { parent.append(inert.createTextNode(node.textContent)); continue; }
        if (node.nodeType !== 1 || node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || DROP.has(node.localName)) continue;
        if (!TAGS.has(node.localName)) { copy(node.childNodes, parent, depth + 1); continue; }
        const el = inert.createElement(node.localName);
        if (node.localName === 'a') {
          const href = permittedUrl(node.getAttribute('href'));
          if (href) {
            el.setAttribute('href', href);
            el.setAttribute('rel', 'noopener noreferrer');
          }
        }
        if (node.localName === 'img') {
          const src = permittedUrl(node.getAttribute('src'));
          if (!src) continue;
          el.setAttribute('src', src);
          el.setAttribute('alt', node.getAttribute('alt') || '');
        }
        if (node.localName === 'td' || node.localName === 'th') {
          for (const attr of ['colspan', 'rowspan']) {
            const n = Number(node.getAttribute(attr));
            if (Number.isInteger(n) && n > 0 && n <= 100) el.setAttribute(attr, String(n));
          }
        }
        copy(node.childNodes, el, depth + 1);
        parent.append(el);
      }
    }
    copy(input.content.childNodes, output.content, 0);
    return output.innerHTML;
  }

  if (typeof module !== 'undefined' && module.exports && typeof document === 'undefined') {
    module.exports = {getEntry, permittedUrl, safeFilename};
    return;
  }
  const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const isGm = () => page.is_gm === true;
  const getHandouts = () => isGm() ? page.d20?.Campaign?.handouts : null;
  function lookup(row) {
    const id = row.getAttribute('data-itemid') || row.getAttribute('data-handoutid') || row.querySelector('[data-handoutid]')?.getAttribute('data-handoutid');
    return id ? getHandouts()?.get(id) : null;
  }

  function readBlob(handout, field) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Roll20 не ответил при чтении записки.')), 10000);
      try {
        handout._getLatestBlob(field, data => {
          clearTimeout(timer);
          resolve(typeof data === 'string' ? data : null);
        });
      } catch (err) {
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  async function saveJson(handout) {
    const [blobNotes, blobGmNotes] = await Promise.all([readBlob(handout, 'notes'), readBlob(handout, 'gmnotes')]);
    if (!isGm()) throw new Error('Экспорт доступен только мастеру.');
    if (blobNotes === null && blobGmNotes === null) throw new Error('Не удалось прочитать содержимое записки.');
    const title = handout.get('name') || 'handout';
    const payload = {schema_version: 1, handout: {title, blobNotes, blobGmNotes}};
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeFilename(title) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  async function restore(row, handout, file) {
    if (file.size > MAX_FILE_BYTES) throw new Error('JSON больше 2 МиБ.');
    const {title, fields} = getEntry(JSON.parse(await file.text()));
    for (const key of Object.keys(fields)) fields[key] = cleanHtml(fields[key], document);
    const name = handout.get('name') || 'Без названия';
    const desc = title ? ' из файла «' + title + '»' : ' из файла';
    if (!window.confirm('Заменить содержимое записки «' + name + '»' + desc + '? Восстановление перезапишет поля из файла, включая заметки мастера, если они в нём есть.')) return;
    if (!isGm() || lookup(row) !== handout) throw new Error('Записка больше не доступна в этом журнале.');
    if (typeof handout.updateBlobs !== 'function' || typeof handout.save !== 'function') throw new Error('Этот редактор Roll20 не поддерживается.');
    const stamps = Object.fromEntries(Object.keys(fields).map(key => [key, Date.now()]));
    handout.updateBlobs(fields);
    if (handout.save(stamps) === false) throw new Error('Roll20 не принял изменение.');
    window.alert('Изменения переданы Roll20. Открой записку заново, чтобы проверить результат.');
  }

  function showError(error) {
    window.alert(error instanceof Error ? error.message : 'Не удалось обработать записку.');
  }

  function makeButton(label, tooltip, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    button.textContent = label;
    button.title = tooltip;
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      try { handler(); } catch (error) { showError(error); }
    });
    return button;
  }

  function openImport(row, handout) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) restore(row, handout, file).catch(showError);
    }, {once: true});
    input.click();
  }

  function render() {
    if (!getHandouts()) return;
    const roots = document.querySelectorAll(ROOTS);
    for (const root of roots) for (const row of root.querySelectorAll(ROWS)) {
      if (row.querySelector('.' + BAR) || !lookup(row)) continue;
      const bar = document.createElement('span');
      bar.className = BAR;
      bar.style.cssText = 'display:inline-flex;gap:4px;margin-left:6px;vertical-align:middle';
      bar.append(
        makeButton('JSON ↓', 'Экспорт записки, включая заметки мастера', () => {
          const handout = lookup(row);
          if (handout) saveJson(handout).catch(showError);
        }),
        makeButton('JSON ↑', 'Восстановить содержимое записки из JSON', () => {
          const handout = lookup(row);
          if (handout) openImport(row, handout);
        })
      );
      (row.querySelector('.namecontainer') || row).append(bar);
    }
  }

  let activeRoots = [];
  let pending = false;
  const observe = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; render(); }, 120);
  });
  function refresh() {
    const next = getHandouts() ? [...document.querySelectorAll(ROOTS)] : [];
    if (!isGm() && activeRoots.length) document.querySelectorAll('.' + BAR).forEach(el => el.remove());
    if (next.length === activeRoots.length && next.every((root, i) => activeRoots[i] === root)) return;
    observe.disconnect();
    activeRoots = next;
    for (const root of next) observe.observe(root, {childList: true, subtree: true});
    render();
  }
  refresh();
  setInterval(refresh, 1500);
})();

