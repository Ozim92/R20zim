// ==UserScript==
// @name         R20zim
// @namespace    https://github.com/Ozim92/R20zim
// @version      1.1.0
// @description  Дополнения для Roll20: токены и иконки по URL, хомяк и JSON записок.
// @homepageURL  https://github.com/Ozim92/R20zim
// @supportURL   https://github.com/Ozim92/R20zim/issues
// @updateURL    https://raw.githubusercontent.com/Ozim92/R20zim/main/R20zim.user.js
// @downloadURL  https://raw.githubusercontent.com/Ozim92/R20zim/main/R20zim.user.js
// @match        https://app.roll20.net/editor*
// @grant        unsafeWindow
// @run-at       document-idle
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


(() => {
  'use strict';
  if (typeof document === 'undefined') return;
  const w = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const gm = () => w.is_gm === true;
  const active = () => w.d20?.Campaign?.activePage?.();
  // This extra grid action is added by betteR20; hide just its standalone menu row.
  const gridMenuStyle = document.createElement('style');
  gridMenuStyle.textContent = '.context-menu .b20-grid-toggle-root { display: none !important; }';
  document.head.append(gridMenuStyle);

  let lastUrl = '', point = null, mountedMenu;
  let loads = 0, indicator;

  function action(label, cls) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn ' + cls;
    button.textContent = label;
    return button;
  }

  function askUrl() {
    const input = window.prompt('Вставь прямую HTTPS-ссылку на изображение', lastUrl)?.trim();
    if (!input) return null;
    const unsafe = /[\u0000-\u0020"'<>\x60\\]/;
    try {
      const url = new URL(input);
      if (!/^https:\/\//i.test(input) || unsafe.test(input) || url.username || url.password) throw new Error();
      return url.href;
    } catch {
      window.alert('Нужна прямая HTTPS-ссылка без логина и пароля.');
      return null;
    }
  }

  let indicatorSidebar, sidebarObserver;

  function positionImageLoadingIndicator() {
    const sidebar = indicatorSidebar?.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const offset = sidebar?.width > 0 && sidebar.left > 0 ? Math.max(0, viewportWidth - sidebar.left) : 0;
    indicator.style.right = (offset + 12) + 'px';
  }

  // Prepare the original GIF before the first map or token image is requested.
  function prepareImageLoadingIndicator() {
    if (indicator) return;
    const status = document.createElement('div');
    status.id = 'r20zim-loading';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-hidden', 'true');
    Object.assign(status.style, {
      position: 'fixed', right: '12px', bottom: '12px', zIndex: '2147483647',
      pointerEvents: 'none', opacity: '0', transition: 'opacity 250ms ease',
    });

    const fallback = document.createElement('span');
    fallback.textContent = 'Загружается изображение…';
    Object.assign(fallback.style, {
      display: 'block', padding: '8px 12px', borderRadius: '6px', background: '#334155', color: '#fff',
    });

    const hamster = document.createElement('img');
    hamster.alt = 'Загружается изображение…';
    hamster.hidden = true;
    hamster.loading = 'eager';
    hamster.referrerPolicy = 'no-referrer';
    hamster.style.width = 'min(180px, 38vw)';
    hamster.style.height = 'auto';
    hamster.addEventListener('load', () => {
      hamster.hidden = false;
      fallback.style.display = 'none';
    }, {once: true});
    hamster.src = 'https://imageup.ru/img199/5142859/praying-hamster-pulse.gif';
    status.append(fallback, hamster);
    document.body.append(status);
    indicator = status;
    window.addEventListener('resize', positionImageLoadingIndicator);
    if (typeof ResizeObserver === 'function') sidebarObserver = new ResizeObserver(positionImageLoadingIndicator);
    status.getBoundingClientRect();
  }

  function beginLoading() {
    prepareImageLoadingIndicator();
    const sidebar = document.getElementById('rightsidebar');
    if (sidebar !== indicatorSidebar) {
      sidebarObserver?.disconnect();
      indicatorSidebar = sidebar;
      if (sidebar) sidebarObserver?.observe(sidebar);
    }
    positionImageLoadingIndicator();
    loads++;
    indicator.removeAttribute('aria-hidden');
    indicator.style.opacity = '1';
    let finished = false;
    return () => {
      if (finished) return;
      finished = true;
      if (--loads === 0) {
        indicator.style.opacity = '0';
        indicator.setAttribute('aria-hidden', 'true');
      }
    };
  }

  if (gm()) {
    prepareImageLoadingIndicator();
  } else {
    let attempts = 0;
    const prepareForGm = setInterval(() => {
      if (gm()) {
        clearInterval(prepareForGm);
        prepareImageLoadingIndicator();
      } else if (++attempts >= 120) {
        clearInterval(prepareForGm);
      }
    }, 250);
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const timer = setTimeout(() => {
        image.onload = image.onerror = null;
        image.removeAttribute('src');
        reject(new Error('Загрузка изображения заняла больше минуты.'));
      }, 60000);
      image.onload = () => { clearTimeout(timer); resolve(image); };
      image.onerror = () => { clearTimeout(timer); reject(new Error('Не удалось загрузить изображение по ссылке.')); };
      image.src = url;
    });
  }

  function rememberPoint(e) {
    if (!gm() || e.target.closest?.('.context-menu')) return;
    if (e.type === 'pointerdown' && e.button !== 2 && !(e.ctrlKey && e.button === 0)) return;
    point = null;
    const page = active(), engine = w.d20?.engine, canvas = engine?.canvas;
    const surface = document.getElementById('babylonCanvas') || canvas?.upperCanvasEl || engine?.final_canvas;
    const rect = surface?.getBoundingClientRect?.();
    if (!page || !rect?.width || !rect.height || e.clientX < rect.left ||
        e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom) return;
    let p;
    try {
      if (surface.id === 'babylonCanvas') {
        const model = w.d20.Campaign.view?.model?.engine;
        const scene = model?.cameraTransform?.getScene?.() || model?.scene;
        const camera = scene?.cameraToUseForPointers || scene?.activeCamera;
        if (!camera || typeof scene.createPickingRay !== 'function') return;
        const renderer = scene.getEngine(), scale = renderer.getHardwareScalingLevel();
        const x = (e.clientX - rect.left) / rect.width * renderer.getRenderWidth() * scale;
        const y = (e.clientY - rect.top) / rect.height * renderer.getRenderHeight() * scale;
        const ray = scene.createPickingRay(x,y,null,camera);
        if (!ray || Math.abs(ray.direction.z) < 1e-8) return;
        const distance = -ray.origin.z / ray.direction.z;
        p = {x: ray.origin.x + distance * ray.direction.x, y: -(ray.origin.y + distance * ray.direction.y)};
      } else if (surface === canvas?.upperCanvasEl && typeof canvas.getPointer === 'function') {
        p = canvas.getPointer(e);
      } else {
        const zoom = Number(engine?.canvasZoom), offset = engine?.currentCanvasOffset;
        if (zoom > 0 && Number.isFinite(offset?.[0]) && Number.isFinite(offset?.[1])) {
          p = {x: (e.clientX-rect.left)/zoom + offset[0], y: (e.clientY-rect.top)/zoom + offset[1]};
        }
      }
    } catch (_) { return; }
    if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) point = {...p, id: page.id, time: Date.now()};
  }

  function mountToken() {
    const menu = [...document.querySelectorAll('.context-menu')].find(el => el.getClientRects().length);
    if (!menu) { mountedMenu = undefined; return; }
    if (!gm() || !point || !active()?.thegraphics || Date.now()-point.time > 10000 ||
      menu.querySelector('.r20-icon-character-sheet, .r20-icon-turn-order-add, .b20-token-url-root')) {
      menu.querySelector('.r20zim-token-url')?.remove();
      return;
    }
    if (mountedMenu === menu && menu.querySelector('.r20zim-token-url')) return;
    const btn = action('Токен из URL', 'r20zim-token-url');
    btn.style.cssText = 'display:block;margin:4px 8px';
    btn.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      if (!gm() || !point) return;
      const at = point, page = active();
      if (!page?.thegraphics || page.id !== at.id) return;
      point = null;
      menu.style.display = 'none';
      const url = askUrl();
      if (!url) return;
      const layer = w.currentEditingLayer === 'map' ? 'map' : 'objects';
      const finish = beginLoading();
      try {
        const img = await loadImage(url);
        if (!gm() || active()?.id !== at.id) throw new Error('Страница изменилась, токен не добавлен.');
        if (page.thegraphics.create({
          type:'image', layer, page_id:page.id, imgsrc:url,
          left:Math.round(at.x), top:Math.round(at.y), width:img.naturalWidth, height:img.naturalHeight
        }) === false) throw new Error('Roll20 не принял изображение.');
        lastUrl = url;
      } catch (error) { window.alert(error.message || 'Не удалось добавить изображение.'); }
      finally { finish(); }
    });
    menu.append(btn); mountedMenu = menu;
  }

  const isItemDialog = dialog => !!dialog?.querySelector('.ui-dialog-title') &&
    /^(edit table item|редактировать (?:вариант|элемент)(?: таблицы)?)$/i.test(dialog.querySelector('.ui-dialog-title').textContent.trim());
  const dropTargets = dialog => [...(dialog.querySelector('.ui-dialog-content')?.querySelectorAll('.dropbox,.ui-droppable') || [])]
    .filter(el => el.closest('.ui-dialog') === dialog);
  function applyTableImage(dialog, url) {
    const $ = w.jQuery || w.$;
    if (typeof $ !== 'function' || typeof $.fn?.droppable !== 'function') return false;
    const art = document.createElement('li');
    art.className = 'dd-item library-item draggableresult resultimage ui-draggable';
    art.setAttribute('data-fullsizeurl', url);
    art.setAttribute('data-url', url);
    const image = document.createElement('img');
    image.src = url;
    art.append(image);
    const $art = $(art);
    const targets = dropTargets(dialog).flatMap(el => {
      const $target = $(el);
      const widget = $target.data('ui-droppable') || $target.data('droppable');
      if (!widget?.options || widget.options.disabled || typeof widget.options.drop !== 'function') return [];
      if (typeof widget.accept === 'function' && !widget.accept.call(el,$art)) return [];
      return [{el, drop:widget.options.drop}];
    });
    if (targets.length !== 1) return false;
    const {el,drop} = targets[0];
    const event = $.Event(new w.MouseEvent('mouseup',{button:0}),{type:'drop',target:el,currentTarget:el});
    drop.call(el,event,{draggable:$art,helper:$art,position:{left:0,top:0},offset:{left:0,top:0}});
    return true;
  }

  function mountTable(dialog) {
    if (!gm() || !isItemDialog(dialog) || dialog.querySelector('.r20zim-table-url,.b20-ozim-table-image-url')) return;
    const content = dialog.querySelector('.ui-dialog-content');
    if (!content) return;
    const remove = [...content.querySelectorAll('button,a,input[type=button],[role=button]')].find(el =>
      el.closest('.ui-dialog') === dialog && /^(?:(?:delete|remove) (?:table )?(?:item|option)|удалить (?:вариант|элемент)(?: таблицы)?)$/i
        .test((el.matches('input') ? el.value : el.textContent).trim().replace(/\s+/g,' ')));
    const box = dropTargets(dialog).find(el => el.matches('.dropbox'));
    if (!remove && !box) return;
    const btn = action('Set Image from URL','r20zim-table-url');
    btn.style.cssText = 'display:block;margin:8px 0';
    btn.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      if (!gm() || !dialog.isConnected || !isItemDialog(dialog)) return;
      const url = askUrl();
      if (!url) return;
      try {
        if (applyTableImage(dialog,url)) { lastUrl = url; return; }
      } catch (error) { console.warn('R20zim: table item image',error); }
      window.alert('Редактор Roll20 не принял ссылку. Попробуй штатную загрузку или перетаскивание из библиотеки.');
    });
    if (remove) remove.before(btn); else box.after(btn);
  }

  // Inspired by Aura/Tint HealthColor by DXWarlock; independent client implementation.
  const hpSettings = (() => {
    const storage = (() => { try { return window.localStorage; } catch { return null; } })();
    const validBar = bar => /^[1234]$/.test(bar);
    const tint = v => /^#[\da-f]{6}$/i.test(v || '') ? v.toLowerCase() : 'transparent';
    const number = val => (typeof val === 'number' ||
      (typeof val === 'string' && /^[-+]?\d+(?:[.,]\d+)?$/.test(val.trim())))
      ? Number(String(val).trim().replace(',', '.')) : NaN;
    function colorFor(value, max) {
      const hp = number(value), total = number(max);
      if (!Number.isFinite(hp) || !Number.isFinite(total) || total <= 0) return null;
      if (hp <= 0) return '#9e9e9e';
      if (hp / total <= 0.25) return '#ff7777';
      if (hp / total <= 0.50) return '#ffb180';
      if (hp / total < 0.75) return '#ffdf8a';
      return null;
    }

    let key, raw, state;
    function read() {
      if (!gm() || !storage) return null;
      const id = w.campaign_id || w.d20?.Campaign?.id;
      if (!id) return null;
      const k = 'r20zim-health-tint-v2:' + String(id);
      try {
        const value = storage.getItem(k);
        if (k !== key || value !== raw || !state) {
          const data = JSON.parse(value || '{}') || {};
          state = {enabled: data.enabled === true, bar: validBar(data.bar) ? String(data.bar) : '1',
            records: new Map((Array.isArray(data.records) ? data.records : []).filter(row =>
              Array.isArray(row) && typeof row[0] === 'string' && row[1] && typeof row[1].page === 'string'
            ).map(([id,r])=>[id,{page:r.page,original:tint(r.original),applied:tint(r.applied),manual:r.manual===true}]))};
          // A token already tinted by the short-lived per-token preview is restored on its next loaded page.
          if (value === null) {
            const old = JSON.parse(storage.getItem('r20zim-health-tint-v1:' + String(id)) || '[]');
            if (Array.isArray(old)) for (const row of old) {
              if (typeof row?.[0] !== 'string' || typeof row?.[1]?.page !== 'string') continue;
              const [token,r] = row;
              state.records.set(token,{page:r.page,original:tint(r.original),applied:tint(r.applied),manual:false});
            }
            if (state.records.size) {
              const initial = JSON.stringify({enabled:false,bar:'1',records:[...state.records]});
              storage.setItem(k, initial);
            }
          }
          key = k;
          raw = storage.getItem(k);
        }
        return state;
      } catch { return null; }
    }
    function persist() {
      try {
        const value = JSON.stringify({enabled:state.enabled,bar:state.bar,records:[...state.records]});
        storage.setItem(key,value);
        raw = value;
        return true;
      } catch { return false; }
    }
    function configure(enabled,bar) {
      const s = read();
      if (!s || !validBar(bar)) return false;
      const before = {enabled:s.enabled,bar:s.bar};
      s.enabled = enabled === true;
      s.bar = String(bar);
      if (persist()) return true;
      Object.assign(s,before);
      return false;
    }
    function setTint(token, color) {
      try { return token.save({tint_color:color}) !== false; }
      catch { return false; }
    }
    function applyPage(page,s,budget) {
      const graphics = page?.thegraphics;
      if (!Array.isArray(graphics?.models) || !page?.id) return;
      for (const token of graphics.models) {
        const id = String(token?.id ?? '');
        if (!id || typeof token.get !== 'function' || typeof token.save !== 'function') continue;
        const current = tint(token.get('tint_color'));
        const r = s.records.get(id);
        const objectLayer = token.get('layer') === 'objects';
        const desired = s.enabled && objectLayer
          ? colorFor(token.get('bar'+s.bar+'_value'),token.get('bar'+s.bar+'_max')) : null;
        if (r && (r.manual || current !== r.applied)) {
          if (!s.enabled) s.records.delete(id);
          else if (!r.manual) { r.manual = true; r.page = String(page.id); }
          else continue;
          persist();
          continue;
        }
        const next = desired || r?.original || current;
        if (next === current) {
          if (r && !desired) { s.records.delete(id); persist(); }
          continue;
        }
        if (budget.remaining <= 0) continue;
        const newRecord = {page:String(page.id),original:r?.original || current,applied:next,manual:false};
        s.records.set(id,newRecord);
        if (!persist()) {
          if (r) s.records.set(id,r); else s.records.delete(id);
          continue;
        }
        budget.remaining--;
        if (!setTint(token,next)) {
          if (r) s.records.set(id,r); else s.records.delete(id);
          persist();
        } else if (!desired) {
          s.records.delete(id);
          persist();
        }
      }
    }
    function tick() {
      const s = read();
      if (!s || (!s.enabled && !s.records.size)) return;
      const otherPages = w.d20?.Campaign?.pages?.models;
      const loaded = new Map();
      for (const page of [...(Array.isArray(otherPages) ? otherPages : []),active()]) {
        if (page?.id && Array.isArray(page.thegraphics?.models)) loaded.set(String(page.id),page);
      }
      const budget = {remaining:16};
      loaded.forEach(page=>applyPage(page,s,budget));
    }

    function mount() {
      const s = read();
      const boxId = 'r20zim-hp-settings';
      const existing = document.getElementById(boxId);
      if (!s) { existing?.remove(); return; }
      if (existing) {
        existing.querySelector('select').value = s.enabled ? s.bar : 'off';
        return;
      }
      const panel = document.querySelector('#settings-accordion, #mysettings');
      if (!panel) return;
      const title = [...panel.querySelectorAll('label, h2, h3, h4, h5, div, span, p, legend')].find(el =>
        !el.children.length && /^(?:цвета полосок токена|token bar colou?rs)\s*:?$/i.test(el.textContent.trim()));
      const box = document.createElement('div');
      box.id = boxId;
      box.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:8px 0';
      const label = document.createElement('label');
      label.htmlFor = 'r20zim-hp-bar';
      label.textContent = 'Окраска ХП';
      label.style.margin = '0';
      const bar = document.createElement('select');
      bar.id = 'r20zim-hp-bar';
      bar.style.cssText = 'width:auto;margin:0';
      for (const n of ['off','1','2','3','4']) {
        const option = document.createElement('option');
        option.value = n;
        option.textContent = n === 'off' ? 'Выкл.' : 'Полоса ' + n;
        bar.append(option);
      }
      bar.value = s.enabled ? s.bar : 'off';
      bar.addEventListener('change', () => {
        const settings = read();
        if (!settings || !configure(bar.value !== 'off',bar.value === 'off' ? settings.bar : bar.value)) {
          window.alert('Не удалось сохранить настройку окраски.');
          mount();
          return;
        }
        tick();
      });
      box.append(label,bar);
      // Keep the control with the built-in token-bar settings when their heading is present.
      const group = title?.closest('.form-group, .control-group');
      if (group && panel.contains(group)) group.after(box);
      else if (title) title.after(box);
      else panel.prepend(box);
    }
    const run = () => { mount(); tick(); };
    setInterval(run, 1100);
    return {run};
  })();

  const pendingMaps = new WeakSet();
  document.addEventListener('click', e => {
    const btn = e.target.closest?.('.b20-mapimage-apply');
    if (!gm() || !btn || btn.disabled || pendingMaps.has(btn)) return;
    queueMicrotask(() => {
      if (!btn.disabled || !btn.isConnected || pendingMaps.has(btn)) return;
      pendingMaps.add(btn);
      const finish = beginLoading();
      const stop = () => {
        clearTimeout(timerId);
        watch.disconnect();
        pendingMaps.delete(btn);
        finish();
      };
      const watch = new MutationObserver(() => { if (!btn.disabled || !btn.isConnected) stop(); });
      const timerId = setTimeout(stop,60000);
      watch.observe(btn,{attributes:true,attributeFilter:['disabled']});
    });
  },true);

  let queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!gm()) return;
      mountToken();
      document.querySelectorAll('.ui-dialog').forEach(mountTable);
    });
  }
  window.addEventListener('pointerdown',rememberPoint,true);
  window.addEventListener('contextmenu',e => { rememberPoint(e); refresh(); },true);
  new MutationObserver(records => {
    if (records.some(({target,addedNodes,removedNodes}) =>
      target.nodeType === 1 && (target.matches('.context-menu,.ui-dialog') ||
        target.closest('.context-menu,.ui-dialog') || [...addedNodes,...removedNodes].some(node =>
          node.nodeType === 1 && (node.matches('.context-menu,.ui-dialog') || node.querySelector('.context-menu,.ui-dialog')))))) refresh();
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['style','class']});
  hpSettings.run();
  refresh();
})();
