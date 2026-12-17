// ==UserScript==
// @name         R20zim Texture Preview
// @namespace    https://github.com/Ozim92/R20zim
// @version      1.4.0-beta.1
// @description  Дополнения для Roll20: токены и иконки по URL, хомяк и JSON записок.
// @homepageURL  https://github.com/Ozim92/R20zim
// @supportURL   https://github.com/Ozim92/R20zim/issues
// @updateURL    https://raw.githubusercontent.com/Ozim92/R20zim/token-texture-preview/R20zim.user.js
// @downloadURL  https://raw.githubusercontent.com/Ozim92/R20zim/token-texture-preview/R20zim.user.js
// @match        https://app.roll20.net/editor*
// @grant        unsafeWindow
// @run-at       document-idle
// @noframes
// ==/UserScript==

// The handout JSON workflow was developed in a local betteR20 build.
// Upstream: https://github.com/TheGiddyLimit/betterR20
// Jumpgate branch by DeathStalker471: https://github.com/DeathStalker471/betterR20

function startR20zimBeta() {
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
  const getHandouts = () => isGm() ? (page.Campaign?.handouts ?? page.currentPlayer?.d20?.Campaign?.handouts ?? page.d20?.Campaign?.handouts) : null;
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
  const campaigns = () => [...new Set([w.Campaign,w.currentPlayer?.d20?.Campaign,w.d20?.Campaign].filter(Boolean))];
  const active = () => {
    for (const c of campaigns()) {
      const p = c.activePage?.();
      if (p?.id) return p;
    }
  };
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

  // Use the live map camera, not the legacy canvas offset, in Jumpgate.
  function mapPlanePoint(scene, camera, x, y) {
    const ray = scene.createPickingRay(x,y,null,camera);
    if (!ray || Math.abs(ray.direction.z) < 1e-8) return null;
    const distance = -ray.origin.z / ray.direction.z;
    const point = {x:ray.origin.x + distance * ray.direction.x,
      y:-(ray.origin.y + distance * ray.direction.y)};
    return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
  }

  function jumpgateCamera() {
    for (const c of campaigns()) {
      const engine = c.view?.model?.engine;
      const scene = engine?.cameraTransform?.getScene?.() || engine?.scene;
      const camera = scene?.cameraToUseForPointers || scene?.activeCamera;
      if (!camera || typeof scene.createPickingRay !== 'function') continue;
      const renderer = scene.getEngine();
      const scale = renderer.getHardwareScalingLevel();
      const width = renderer.getRenderWidth() * scale;
      const height = renderer.getRenderHeight() * scale;
      if (width > 0 && height > 0) return {scene,camera,width,height};
    }
    return null;
  }

  function planeToScreen(origin,right,bottom,width,height,left=0,top=0) {
    if (!origin || !right || !bottom || !(width > 0 && height > 0)) return null;
    const ux = right.x-origin.x, uy = right.y-origin.y;
    const vx = bottom.x-origin.x, vy = bottom.y-origin.y;
    const den = ux*vy-uy*vx;
    if (!Number.isFinite(den) || Math.abs(den)<1e-8) return null;
    const a=width*vy/den, b=-height*uy/den, c=-width*vx/den, d=height*ux/den;
    const matrix = [a,b,c,d,left-a*origin.x-c*origin.y,top-b*origin.x-d*origin.y];
    return matrix.every(Number.isFinite) ? matrix : null;
  }

  function jumpgateProjection(surface,overlay,width,height) {
    const live = jumpgateCamera();
    if (!live) return null;
    const rect = surface.getBoundingClientRect(), dest = overlay.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0 && dest.width > 0 && dest.height > 0)) return null;
    const {scene,camera,width:rw,height:rh} = live;
    const pt = (x,y) => mapPlanePoint(scene,camera,x,y);
    return planeToScreen(pt(0,0),pt(rw,0),pt(0,rh),
      rect.width*width/dest.width,rect.height*height/dest.height,
      (rect.left-dest.left)*width/dest.width,(rect.top-dest.top)*height/dest.height);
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
        const live = jumpgateCamera();
        if (!live) return;
        p = mapPlanePoint(live.scene,live.camera,(e.clientX-rect.left)/rect.width*live.width,
          (e.clientY-rect.top)/rect.height*live.height);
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

  const hpSettings = (() => {
    const TAG = 'R20zim • Маски ранений (служебная запись)';
    const DEFAULT = 35;
    const PRESET = ':death-way:';
    const preset = Array.from({length:30},(_,i)=>
      'https://raw.githubusercontent.com/Ozim92/R20zim/0520b3b9a8d0e8cea3f839cae2b25acd6bbc1ca2/assets/death-way/mask-' +
      String(i+1).padStart(2,'0') + '.png');
    const validBar = v => /^(off|[1234])$/.test(v);
    const list = collection => {
      if (Array.isArray(collection)) return collection;
      if (Array.isArray(collection?.models) && collection.models.length) return collection.models;
      if (typeof collection?.at === 'function' && Number.isSafeInteger(collection.length) &&
          collection.length > 0 && collection.length <= 10000) {
        return Array.from({length:collection.length},(_,i)=>collection.at(i)).filter(Boolean);
      }
      return [];
    };
    const campaign = () => campaigns().find(c=>c.pages && typeof c.get === 'function') ?? campaigns()[0];
    const campaignId = () => w.campaign_id || campaign()?.id;
    const value = (m,key) => m?.get?.(key) ?? m?.attributes?.[key] ?? m?.[key];
    const idOf = m => String(m?.id ?? value(m,'id') ?? value(m,'_id') ?? '');
    function tablesForCampaign() {
      const rows = new Map();
      let ready = false;
      for (const c of campaigns()) {
        const tables = c.rollabletables ?? c.rollableTables;
        if (!tables) continue;
        ready = true;
        for (const t of list(tables)) {
          const id = idOf(t);
          if (id && (!rows.has(id) || (!images(rows.get(id)).length && images(t).length))) rows.set(id,t);
        }
      }
      return {rows:[...rows.values()],ready};
    }
    const truthy = v => v === true || v === 1 || v === '1' || v === 'true';
    const numerical = v => /^[-+]?\d+(?:[.,]\d+)?$/.test(String(v ?? '').trim())
      ? Number(String(v).trim().replace(',', '.')) : NaN;
    const life = (v, m) => {
      const hp = numerical(v), max = numerical(m);
      return Number.isFinite(hp) && Number.isFinite(max) && max > 0
        ? Math.max(0, Math.min(1, hp / max)) : null;
    };
    // Send a visual stage, never current HP or max HP.
    const depth = life => life === 1 ? 0 : life === 0 ? 16 : Math.min(15, Math.ceil(16 * (1 - life) ** 1.5));
    const art = v => {
      if (typeof v !== 'string' || v.length > 2048 || /[\s<>"\\]/.test(v)) return '';
      try {
        const u = new URL(v);
        return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
      } catch { return ''; }
    };
    const unlit = page => {
      const flags = ['showdarkness','showlighting','dynamic_lighting_enabled','adv_fow_enabled','lightenforcelos'];
      return typeof page?.get === 'function' &&
        // Unknown renderer/page configuration fails closed on player views.
        page.get('dynamic_lighting_enabled') !== undefined && page.get('showdarkness') !== undefined &&
        !flags.some(k => truthy(page.get(k))) &&
        [undefined,null,'none'].includes(page.get('darknessEffect'));
    };
    let key, state, oldKey, old, spriteById = new Map();
    let box, tableStamp, creating = 0, written = '', writtenId, writeAt = 0;
    let syncRead, received, syncAt = 0, serial = 0;
    function load() {
      const id = campaignId();
      if (!id) return null;
      const k = 'r20zim-injury-v1:' + id;
      if (key === k) return state;
      key = k; oldKey = 'r20zim-health-tint-v2:' + id;
      state = {bar:'off',table:PRESET,strength:DEFAULT,configured:false,foreground:false,picks:new Map()};
      old = null; received = null; syncRead = null; serial++;
      written = ''; writtenId = null; writeAt = 0; creating = 0;
      if (!gm()) return state;
      try {
        const s = JSON.parse(window.localStorage.getItem(key) || '{}');
        const legacy = JSON.parse(window.localStorage.getItem(oldKey) || '{}');
        old = {...legacy, records:new Map(Array.isArray(legacy.records) ? legacy.records.filter(
          row => Array.isArray(row) && typeof row[0] === 'string' && row[1]?.page
        ) : [])};
        if (s && typeof s === 'object') {
          state.bar = validBar(s.bar) ? s.bar : legacy.enabled && /^[1234]$/.test(legacy.bar) ? legacy.bar : 'off';
          state.configured = s.configured === true;
          state.foreground = s.foreground === true;
          state.table = typeof s.table === 'string' && s.table ? s.table : PRESET;
          state.strength = Number.isInteger(s.strength) && s.strength >= 0 && s.strength <= 100 ? s.strength : DEFAULT;
          state.picks = new Map(Array.isArray(s.picks) ? s.picks.filter(
            row => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string') : []);
        }
      } catch {}
      return state;
    }
    function save() {
      try { window.localStorage.setItem(key,JSON.stringify({...state,picks:[...state.picks]})); }
      catch {}
    }
    function images(table) {
      return [...new Set(list(table?.tableitems ?? table?.tableItems).map(i=>art(value(i,'avatar'))).filter(Boolean))].slice(0,150);
    }
    const poolFor = (tables,id) => id === PRESET ? preset : images(tables.find(t=>idOf(t)===id));
    function random(items) {
      return items[Math.floor(Math.random() * items.length)];
    }
    function imageToken(token) {
      const type = token?.get?.('type');
      return token?.get?.('layer') === 'objects' && (!type || type === 'image') &&
        !token.get('cardid') && !!(token.get('imgsrc') || type === 'image');
    }
    const watched = new WeakSet();
    function watch(token) {
      if (watched.has(token) || typeof token.on !== 'function') return;
      watched.add(token);
      token.on('change',()=>{
        if (!gm() || !state || state.bar === 'off' || !imageToken(token)) return;
        if (life(token.get('bar'+state.bar+'_value'),token.get('bar'+state.bar+'_max')) === null &&
            state.picks.delete(idOf(token))) save();
      });
    }
    function compute(pages,pool) {
      const byPage = new Map();
      let changed = false;
      if (state.bar === 'off' || !pool.length) return byPage;
      for (const page of pages) {
        const result = new Map();
        for (const token of list(page.thegraphics)) {
          if (!imageToken(token) || !idOf(token)) continue;
          watch(token);
          const id = idOf(token), hp = life(token.get('bar'+state.bar+'_value'),token.get('bar'+state.bar+'_max'));
          if (hp === null) { if (state.picks.delete(id)) changed = true; continue; }
          let src = state.picks.get(id);
          if (!pool.includes(src)) { src = random(pool); state.picks.set(id,src); changed = true; }
          const rate = depth(hp);
          if (rate) result.set(id,[src,rate]);
        }
        byPage.set(idOf(page),result);
      }
      if (changed) save();
      return byPage;
    }
    const cleanTint = c => /^#[0-9a-f]{6}$/i.test(c ?? '') ? c.toLowerCase() : 'transparent';
    function cleanup(pages) {
      if (!old?.records.size) return;
      let remaining = 16, dirty = false;
      for (const page of pages) for (const token of list(page.thegraphics)) {
        const id = idOf(token), record = old.records.get(id);
        if (!record || !remaining || typeof token.save !== 'function') continue;
        const current = cleanTint(token.get('tint_color'));
        // Only remove native tint previously written by 1.1.0, not unrelated GM artwork.
        if (!record.manual && current !== 'transparent' && current === cleanTint(record.applied)) {
          try { if (token.save({tint_color:'transparent'}) === false) continue; }
          catch { continue; }
          remaining--;
        }
        old.records.delete(id); dirty = true;
      }
      if (dirty) try { window.localStorage.setItem(oldKey,JSON.stringify({...old,enabled:false,records:[...old.records]}));  }
      catch {}
    }
    function pagesLoaded() {
      const pages = new Map([...list(campaign()?.pages),active()].filter(
        p=>idOf(p) && Array.isArray(p.thegraphics?.models)).map(p=>[idOf(p),p]));
      return [...pages.values()];
    }
    const foregroundName = 'R20zim · Маска ранений';
    const nativeId = v => /^[\w-]{1,128}$/.test(v);
    const nativeWrites = new WeakMap(), nativeCreates = new Map();
    let nativeIssue = '', nativeQueued = false, nativeAllowedCampaign = null;
    const watchedGraphics = new WeakSet();
    const motionFields = ['left','top','width','height','scaleX','scaleY','rotation','flipX','flipY',
      'fliph','flipv','layer', ...['1','2','3','4'].flatMap(n=>['bar'+n+'_value','bar'+n+'_max'])];
    function queueNative() {
      if (!gm() || nativeQueued) return;
      nativeQueued = true;
      queueMicrotask(()=>{ nativeQueued = false; run(); });
    }
    function watchNativeChanges(graphics) {
      if (!graphics || typeof graphics.on !== 'function' || watchedGraphics.has(graphics)) return;
      watchedGraphics.add(graphics);
      graphics.on('add remove '+motionFields.map(k=>'change:'+k).join(' '),model=>{
        if (!state?.foreground || foregroundLink(model)) return;
        queueNative();
      });
    }
    function nativeOwner() {
      const owner = idOf(w.currentPlayer);
      return nativeId(owner) ? owner : '';
    }
    function supportsForeground() {
      const id = campaignId();
      if (!id || !document.getElementById('babylonCanvas') || !nativeOwner()) return false;
      // The normal editor must expose this layer to the GM; a stored campaign
      // visibility flag alone doesn't establish access to the paid layer.
      if (nativeAllowedCampaign !== id) {
        const controls = document.querySelectorAll(
          'button[data-layer="foreground"], a[data-layer="foreground"], li[data-layer="foreground"], ' +
          '[role="menuitem"][data-layer="foreground"], [data-layername="foreground"], [data-layer-name="foreground"], ' +
          '.chooseforeground, .chooseforegroundlayer, .choose-foreground, [data-action="foreground"], ' +
          '[role="menuitem"][aria-label="Foreground"], [role="menuitem"][aria-label="Передний слой"]'
        );
        const usable = [...controls].some(el=>el.getClientRects().length &&
          !el.closest(':disabled,[aria-disabled="true"],.disabled,.locked,[data-disabled="true"]'));
        if (w.currentEditingLayer === 'foreground' || usable) nativeAllowedCampaign = id;
      }
      return nativeAllowedCampaign === id;
    }
    function foregroundLink(model) {
      if (value(model,'name') !== foregroundName || !['gmlayer','foreground'].includes(value(model,'layer'))) return null;
      let note = value(model,'gmnotes');
      if (typeof note !== 'string' || note.length > 600) return null;
      try { note = decodeURIComponent(note); } catch { return null; }
      const found = /^R20ZIMFG1:([\w-]{1,128}):([\w-]{1,128})$/.exec(note.trim().replace(/^<p>([^<]+)<\/p>$/i,'$1'));
      return found ? {owner:found[1], token:found[2]} : null;
    }
    function nativeAttrs(token,sprite,strength) {
      if (!sprite || !strength || !imageToken(token)) return null;
      const getN = (k,fallback) => {
        const v = value(token,k);
        return v === '' || v == null ? fallback : Number(v);
      };
      const left = getN('left',NaN), top = getN('top',NaN), width = getN('width',NaN), height = getN('height',NaN),
        scaleX = getN('scaleX',1), scaleY = getN('scaleY',1), rotation = getN('rotation',0);
      if (![left,top,width,height,scaleX,scaleY,rotation].every(Number.isFinite) ||
          !(width > 0 && height > 0 && scaleX && scaleY)) return null;
      return {type:'image',left,top,width,height,scaleX,scaleY,rotation,
        flipX:truthy(value(token,'flipX') ?? value(token,'fliph')),
        flipY:truthy(value(token,'flipY') ?? value(token,'flipv')),
        imgsrc:sprite[0],baseOpacity:Math.round(strength * sprite[1] * 100/16)/10000,
        layer:'foreground',renderAsScenery:true,renderAsDarkness:false,
        fadeOnOverlap:false,lockMovement:true,disableSnapping:true,disableTokenMenu:true,
        controlledby:'',represents:'',showname:false,showplayers_name:false};
    }
    function runNative(pages,byPage,enable,strength=state?.strength ?? 0) {
      const owner = nativeOwner();
      if (!owner) return;
      const now = Date.now();
      let budget = 10;
      for (const [key,until] of nativeCreates) if (until<=now) nativeCreates.delete(key);
      function modify(m,method,attrs) {
        if (budget <= 0 || (nativeWrites.get(m) || 0)>now || typeof m[method]!=='function') return;
        budget--;
        nativeWrites.set(m,now+10000);
        const callbacks = {wait:true,success:()=>nativeWrites.delete(m),
          error:()=>{nativeWrites.set(m,Date.now()+10000);nativeIssue='Roll20 не сохранил служебную маску.';}};
        try {
          const result = method === 'save' ? m.save(attrs,callbacks) : m.destroy(callbacks);
          if (result === false) callbacks.error();
        } catch { callbacks.error(); }
      }
      const deferred = [];
      for (const page of pages) {
        const graphics = page.thegraphics, sprites = enable ? byPage.get(idOf(page)) : null;
        if (enable) watchNativeChanges(graphics);
        const tokens = new Map(), masks = new Map(), occupied = new Set();
        for (const m of list(graphics)) {
          const link = foregroundLink(m);
          if (!link) { if (imageToken(m)) tokens.set(idOf(m),m); continue; }
          if (link.owner === owner) {
            if (!masks.has(link.token)) masks.set(link.token,[]);
            masks.get(link.token).push(m);
          } else occupied.add(link.token);
        }
        const desired = new Map();
        for (const [token,sprite] of sprites || []) {
          if (occupied.has(token)) continue;
          const attrs = nativeAttrs(tokens.get(token),sprite,strength);
          if (attrs) desired.set(token,attrs);
        }
        for (const [token,models] of masks) {
          const attrs = desired.get(token);
          const mask = models[0];
          for (const extra of attrs ? models.slice(1) : models) modify(extra,'destroy');
          if (!attrs) continue;
          desired.delete(token);
          // Don't publish above the darkness if Roll20 didn't keep the staging flag.
          if (!truthy(value(mask,'renderAsScenery')) || truthy(value(mask,'renderAsDarkness'))) {
            nativeIssue = 'Roll20 не подтвердил «Below Darkness»; маска скрыта.';
            if (value(mask,'layer') !== 'gmlayer' || Number(value(mask,'baseOpacity')) !== 0)
              modify(mask,'save',{layer:'gmlayer',baseOpacity:0,renderAsScenery:true,renderAsDarkness:false});
            continue;
          }
          const diff = Object.fromEntries(Object.entries(attrs).filter(([k,v])=>{
            const current = value(mask,k);
            if (typeof v==='number') return current == null || current === '' || Number(current) !== v;
            if (typeof v==='boolean') return current == null ? v : truthy(current) !== v;
            return String(current ?? '') !== v;
          }));
          if (Object.keys(diff).length) deferred.push(()=>modify(mask,'save',diff));
        }
        for (const [token,attrs] of desired) deferred.push(()=>{
          const key = idOf(page)+':'+token;
          if (budget<=0 || nativeCreates.has(key) || typeof graphics.create!=='function') return;
          budget--;
          nativeCreates.set(key,now+20000);
          const options = {wait:true,success:()=>{nativeCreates.delete(key);queueNative();},error:()=>{
            nativeCreates.set(key,Date.now()+20000); nativeIssue='Roll20 не создал служебную маску.';
          }};
          try {
            if (graphics.create({...attrs,page_id:idOf(page),name:foregroundName,
              gmnotes:'R20ZIMFG1:'+owner+':'+token,baseOpacity:0,layer:'gmlayer'},options) === false)
              options.error();
          } catch { options.error(); }
        });
      }
      deferred.forEach(apply=>apply());
    }
    function assignedPages() {
      let overrides = campaign()?.get?.('playerspecificpages');
      if (typeof overrides === 'string') try { overrides = JSON.parse(overrides); } catch { overrides = null; }
      return new Set([campaign()?.get?.('playerpageid'), ...Object.values(overrides || {})].filter(
        value=>typeof value === 'string' && value));
    }
    function handout() {
      return list(campaign()?.handouts).find(m=>m.get?.('name') === TAG && m.get?.('inplayerjournals') === 'all');
    }
    function write(payload,enabled) {
      const c = campaign(), entry = handout(), now = Date.now();
      if (!entry) {
        // Creation is triggered only by an enabled GM setting with a player-visible scene.
        if (!enabled || creating > now || typeof c?.handouts?.create !== 'function') return;
        creating = now + 15000;
        try { c.handouts.create({name:TAG,archived:true,inplayerjournals:'all',controlledby:''}); }
        catch {}
        return;
      }
      if ((writtenId === idOf(entry) && written === payload) || now - writeAt < 1600 ||
          typeof entry.updateBlobs !== 'function' || typeof entry.save !== 'function') return;
      writeAt = now;
      try {
        entry.updateBlobs({notes:'R20ZIMMASK1:' + encodeURIComponent(payload)});
        if (entry.save({notes:now},{error:()=>{writtenId = null;}}) !== false) {
          written = payload; writtenId = idOf(entry);
        }
      } catch {}
    }
    function consume() {
      const entry = handout(), now = Date.now();
      if (!entry || typeof entry._getLatestBlob !== 'function') { received = null; syncRead = null; return; }
      const rev = idOf(entry) + ':' + entry.get('notes');
      if (syncRead === rev || now - syncAt < 900) return;
      syncAt = now;
      const version = ++serial;
      try {
        entry._getLatestBlob('notes',blob=>{
          if (version !== serial || rev !== idOf(handout()) + ':' + handout()?.get('notes')) return;
          const match = typeof blob === 'string' && blob.match(/R20ZIMMASK1:([^\s<>]+)/);
          if (!match || match[1].length > 300000) { received = null; return; }
          try {
            const data = JSON.parse(decodeURIComponent(match[1]));
            if (!Number.isInteger(data?.strength) || data.strength < 0 || data.strength > 100 ||
                !Array.isArray(data.pages) || !Array.isArray(data.art)) throw new Error();
            received = {strength:data.strength, pages:new Map(data.pages.filter(
              row=>typeof row?.[0] === 'string' && Array.isArray(row[1])).map(([id,rows])=>[
                id,new Map(rows.filter(row=>typeof row?.[0] === 'string' && art(data.art[row[1]]) &&
                  Number.isInteger(row[2]) && row[2] >= 1 && row[2] <= 16).map(
                    ([token,idx,d])=>[token,[art(data.art[idx]),d]]))
              ]))};
            syncRead = rev;
          } catch { received = null; }
        });
      } catch {}
    }
    function publish(byPage,pages) {
      if (!state.configured) return;
      const assigned = assignedPages(), urls = [], index = new Map();
      const shareable = pages.filter(p=>assigned.has(idOf(p)) && unlit(p) && byPage.has(idOf(p)));
      const output = shareable.map(p=>[idOf(p),[...byPage.get(idOf(p))].map(([id,[url,rate]])=>{
        if (!index.has(url)) { index.set(url,urls.length); urls.push(url); }
        return [id,index.get(url),rate];
      })]);
      write(JSON.stringify({strength:output.length ? state.strength : 0,art:urls,pages:output}),output.length > 0);
    }
    // Lightweight, non-interactive canvas; positioned with Roll20's native pan/zoom.
    let overlay, context, frame, lastDraw = 0, currentStrength = 0;
    const cache = new Map();
    function texture(src) {
      if (cache.has(src)) return cache.get(src);
      if (cache.size >= 160) cache.delete(cache.keys().next().value);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.src = src;
      cache.set(src,img);
      return img;
    }
    function draw(now) {
      frame = null;
      if (!spriteById.size || !currentStrength) { overlay?.remove(); overlay = null; return; }
      frame = requestAnimationFrame(draw);
      if (now - lastDraw < 32) return;
      lastDraw = now;
      const page = active(), engine = w.currentPlayer?.d20?.engine ?? w.d20?.engine;
      const wrap = document.querySelector('#editor-wrapper .canvas-container');
      if (!page || idOf(page) !== scene || !wrap || (!gm() && !unlit(page))) {
        overlay?.remove(); overlay = null; return;
      }
      if (!overlay || overlay.parentElement !== wrap) {
        overlay?.remove();
        overlay = document.createElement('canvas');
        overlay.id = 'r20zim-injury-overlay';
        overlay.setAttribute('aria-hidden','true');
        overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:2;pointer-events:none';
        context = overlay.getContext('2d'); wrap.append(overlay);
      }
      if (!context) return;
      const width = wrap.clientWidth, height = wrap.clientHeight, ratio = Math.min(window.devicePixelRatio || 1,2);
      if (!width || !height) return;
      if (overlay.width !== Math.round(width * ratio)) overlay.width = Math.round(width * ratio);
      if (overlay.height !== Math.round(height * ratio)) overlay.height = Math.round(height * ratio);
      context.setTransform(ratio,0,0,ratio,0,0);
      context.clearRect(0,0,width,height);
      const surface = document.getElementById('babylonCanvas');
      let matrix;
      try {
        if (surface) matrix = jumpgateProjection(surface,overlay,width,height);
        else {
          const zoom = Number(engine?.canvasZoom), x = Number(engine?.currentCanvasOffset?.[0]),
            y = Number(engine?.currentCanvasOffset?.[1]);
          if (zoom > 0 && Number.isFinite(x) && Number.isFinite(y)) matrix = [zoom,0,0,zoom,-x*zoom,-y*zoom];
        }
      } catch {}
      if (!matrix) return;
      const [a,b,c,d,e,f] = matrix;
      for (const token of list(page.thegraphics)) {
        const sprite = spriteById.get(idOf(token));
        if (!sprite || !imageToken(token)) continue;
        const graphic = token.view?.graphic;
        if (graphic?.visible === false || graphic?.renderable === false) continue;
        const val = (k,fallback) => {
          const v = graphic?.get?.(k) ?? graphic?.[k] ?? token.get(k) ?? fallback;
          return Number(v);
        };
        const tw = val('width') * Math.abs(val('scaleX',1));
        const th = val('height') * Math.abs(val('scaleY',1));
        const x = val('left'), y = val('top');
        const px = a*x+c*y+e, py = b*x+d*y+f;
        const angle = Number(graphic?.get?.('angle') ?? graphic?.angle ?? token.get('rotation') ?? 0);
        if (![tw,th,px,py,angle].every(Number.isFinite) || !(tw > 0 && th > 0)) continue;
        const radius = Math.hypot(tw,th) * Math.hypot(a,b,c,d) / 2;
        if (px + radius < 0 || py + radius < 0 || px - radius > width || py - radius > height) continue;
        const img = texture(sprite[0]);
        if (!img.complete || !img.naturalWidth) continue;
        context.save();
        context.transform(a,b,c,d,e,f);
        context.translate(x,y); context.rotate(angle * Math.PI / 180);
        context.scale(truthy(token.get('flipX')) ? -1 : 1,truthy(token.get('flipY')) ? -1 : 1);
        context.globalAlpha = currentStrength / 100 * sprite[1] / 16;
        context.drawImage(img,-tw/2,-th/2,tw,th);
        context.restore();
      }
    }
    // Prototype: use one existing token mesh. No model writes or extra graphics.
    let textureTest = false, textureInfo = '', textureTicket = null;
    let textureCooldown = 0, textureFailed = '';
    let textureProbeCount = 0;
    const meshKind = m => m?.getClassName?.();
    function imageIdentity(src) {
      try {
        const u = new URL(src);
        if (u.protocol !== 'https:' || u.username || u.password) return '';
        if (/\.(d20\.io|roll20\.net)$/.test(u.hostname))
          return u.origin+u.pathname.replace(/\/(thumb|med|original|max)\.(png|jpe?g|gif|webp)$/i,'/art.$2');
        return u.origin+u.pathname+u.search;
      } catch { return ''; }
    }
    function sameImage(src, art) {
      const a=imageIdentity(src), b=imageIdentity(art);
      return !!a && a===b;
    }
    function standardChannel(material) {
      const kind = meshKind(material);
      if (kind === 'StandardMaterial') return 'diffuseTexture';
      if (kind === 'PBRMaterial') return 'albedoTexture';
      return '';
    }
    function findTokenMaterial(scene,token) {
      textureProbeCount=0;
      if (!scene || !imageToken(token)) return null;
      const id = idOf(token), graphic = token.view?.graphic, src = value(token,'imgsrc');
      if (!id || !imageIdentity(src)) return null;
      const direct = [graphic,graphic?.mesh,graphic?._mesh,graphic?.babylonMesh,graphic?.sprite?.mesh,
        token.view?.mesh,token.view?._mesh,scene.getMeshById?.(id),scene.getMeshByName?.(id),
        scene.getTransformNodeById?.(id)].filter(Boolean);
      for (const mesh of scene.meshes || []) {
        const meta=mesh?.metadata;
        const knownId = candidate=>candidate===id || (id.length>=16 && typeof candidate==='string' && candidate.includes(id));
        if (knownId(mesh?.id) || knownId(mesh?.name) || meta?.tokenId===id || meta?.graphicId===id ||
            meta?.model===token || mesh?.model===token || mesh?._model===token) direct.push(mesh);
      }
      const candidates = new Set();
      for (const root of direct) {
        candidates.add(root);
        if (typeof root.getChildMeshes==='function') for (const child of root.getChildMeshes(false)) candidates.add(child);
      }
      textureProbeCount=candidates.size;
      const matches=[];
      for (const mesh of candidates) {
        if (mesh?.getScene?.()!==scene || mesh.isDisposed?.()) continue;
        const material=mesh.material, channel=standardChannel(material), texture=material?.[channel];
        const original=texture?.url || texture?.name;
        // Keep atlases and UV-transformed textures untouched.
        if (!channel || typeof material.clone!=='function' || meshKind(texture)!=='Texture' ||
            !sameImage(original,src) || (texture.uScale ?? 1)!==1 || (texture.vScale ?? 1)!==1 ||
            [texture.uOffset,texture.vOffset,texture.uAng,texture.vAng,texture.wAng].some(v=>!!v) ||
            texture.isRenderTarget) continue;
        matches.push({mesh,material,channel,texture,original});
      }
      return matches.length === 1 ? matches[0] : null;
    }
    function restoreTexture(ticket) {
      if (!ticket) return;
      if (ticket.clone && ticket.mesh.material===ticket.clone && !ticket.mesh.isDisposed?.())
        ticket.mesh.material=ticket.material;
      try { ticket.clone?.dispose(false,false); } catch {}
      try { ticket.result?.dispose(); } catch {}
      if (ticket.url) URL.revokeObjectURL(ticket.url);
    }
    function cancelTexture() {
      const ticket=textureTicket;
      textureTicket=null;
      restoreTexture(ticket);
    }
    function alphaComposite(anchor,mask,strength) {
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,1024/Math.max(anchor.naturalWidth,anchor.naturalHeight));
      canvas.width=Math.max(1,Math.round(anchor.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(anchor.naturalHeight*scale));
      const ctx=canvas.getContext('2d');
      ctx.drawImage(anchor,0,0,canvas.width,canvas.height);
      ctx.globalCompositeOperation='source-atop';
      ctx.globalAlpha=strength;
      ctx.drawImage(mask,0,0,canvas.width,canvas.height);
      return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('canvas')),'image/png'));
    }
    function loadTextureImage(url) {
      return new Promise((resolve,reject)=>{
        const img=new Image();
        const timeout=setTimeout(()=>reject(new Error('image timeout')),8000);
        img.crossOrigin='anonymous';
        img.onload=()=>{clearTimeout(timeout);resolve(img);};
        img.onerror=()=>{clearTimeout(timeout);reject(new Error('image/CORS'));};
        img.src=url;
      });
    }
    async function createComposite(ticket,src,strength) {
      const {mesh,material,texture,channel,original,scene}=ticket;
      const isCurrent=()=>textureTicket===ticket && textureTest && gm() && !mesh.isDisposed?.() && mesh.material===material;
      let newTex;
      try {
        const [anchor,mask]=await Promise.all([loadTextureImage(original),loadTextureImage(src)]);
        if (!isCurrent()) return;
        const blob=await alphaComposite(anchor,mask,strength);
        if (!isCurrent()) return;
        const url=URL.createObjectURL(blob);
        ticket.url=url;
        await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(new Error('texture timeout')),8000);
          const ok=()=>{clearTimeout(timeout);resolve();};
          const bad=()=>{clearTimeout(timeout);reject(new Error('texture'));};
          // Babylon's own Texture class, using the same orientation and filtering as the token.
          try { newTex=new texture.constructor(url,scene,false,texture.invertY,texture.samplingMode,ok,bad); }
          catch { bad(); }
        });
        if (!isCurrent()) { newTex?.dispose(); return; }
        // Copy only the texture we own; keep shared Roll20 assets and materials untouched.
        ticket.result=newTex;
        newTex.hasAlpha=texture.hasAlpha;
        newTex.gammaSpace=texture.gammaSpace;
        newTex.wrapU=texture.wrapU;
        newTex.wrapV=texture.wrapV;
        ticket.clone=material.clone('R20zimTextureTest');
        if (!ticket.clone || ticket.clone===material) { ticket.clone=null; throw new Error('material'); }
        ticket.clone[channel]=newTex;
        // Some Standard/PBR materials use the same asset for both image and opacity.
        if (material.opacityTexture===texture) ticket.clone.opacityTexture=newTex;
        mesh.material=ticket.clone;
        URL.revokeObjectURL(url); ticket.url=null;
        textureInfo='Маска в текстуре. Подвигай токен; для выхода выключи тест.';
      } catch {
        if (textureTicket===ticket) {
          if (newTex && ticket.result!==newTex) try { newTex.dispose(); } catch {}
          textureFailed=ticket.signature;
          textureInfo='Не удалось собрать текстуру. Попробуй обычный PNG из библиотеки Roll20.';
          cancelTexture();
        } else if (newTex && ticket.result!==newTex) try { newTex.dispose(); } catch {}
      }
    }
    function tickTexture(page,sprites) {
      if (!textureTest || !gm() || state.foreground || !page || !state.strength) { cancelTexture(); return; }
      const injured = list(page.thegraphics).filter(t=>imageToken(t) && sprites.has(idOf(t)));
      const selected = injured.find(t=>t.view?.graphic?.isSelected === true);
      const token = selected || injured.find(t=>idOf(t)===textureTicket?.tokenId) || injured[0];
      if (!token) { cancelTexture(); textureInfo='Нужен раненый токен с заполненной полосой ХП.'; return; }
      const [src,depth]=sprites.get(idOf(token));
      const signature=JSON.stringify([idOf(page),idOf(token),value(token,'imgsrc'),src,depth,state.strength]);
      if (textureTicket?.signature===signature &&
          !textureTicket.mesh.isDisposed?.() &&
          (textureTicket.mesh.material===textureTicket.clone || textureTicket.mesh.material===textureTicket.material)) return;
      cancelTexture();
      if (signature===textureFailed) return;
      if (Date.now()<textureCooldown) return;
      textureCooldown=Date.now()+1200;
      const live=jumpgateCamera();
      const target=findTokenMaterial(live?.scene,token);
      if (!target) {
        textureInfo='Не нашлась отдельная текстура токена (кандидатов: '+textureProbeCount+').';
        return;
      }
      textureInfo='Собираю текстуру токена…';
      const ticket={...target,scene:live.scene,signature,tokenId:idOf(token)};
      textureTicket=ticket;
      void createComposite(ticket,src,state.strength/100*depth/16);
    }
    function mount(tables,ready) {
      const panel = document.querySelector('#settings-accordion, #mysettings');
      if (!panel || !gm()) { box?.remove(); return; }
      if (!box?.isConnected) {
        const title = [...panel.querySelectorAll('label,h2,h3,h4,h5,div,span,p,legend')].find(el =>
          !el.children.length && /^(?:цвета полосок токена|token bar colou?rs)\s*:?$/i.test(el.textContent.trim()));
        box = document.createElement('div'); box.id = 'r20zim-hp-settings';
        box.style.cssText = 'display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:6px;margin:8px 0';
        const field = (caption,el) => {
          const label = document.createElement('label'); label.htmlFor = el.id; label.textContent = caption;
          label.style.margin = '0'; el.style.cssText = 'min-width:0;width:100%;margin:0';
          box.append(label,el);
        };
        const bar = document.createElement('select'); bar.id = 'r20zim-hp-bar';
        for (const v of ['off','1','2','3','4']) bar.add(new Option(v === 'off' ? 'Выкл.' : 'Полоса '+v,v));
        const table = document.createElement('select'); table.id = 'r20zim-injury-table';
        const strength = document.createElement('input'); strength.id = 'r20zim-injury-strength';
        strength.type = 'range'; strength.min = '0'; strength.max = '100'; strength.step = '1';
        const render = document.createElement('select'); render.id = 'r20zim-injury-render';
        render.add(new Option('Поверх карты','browser'));
        render.add(new Option('Передний слой · Below Darkness (эксперимент)','foreground'));
        const score = document.createElement('output'); score.setAttribute('for',strength.id);
        score.id = 'r20zim-injury-percent';
        const status = document.createElement('small'); status.id = 'r20zim-injury-status';
        status.style.gridColumn = '1 / -1';
        field('Маски ранений',bar); field('Таблица масок',table); field('Макс. непрозрачность',strength);
        box.append(score); score.style.gridColumn = '2';
        field('Где рисовать',render);
        const experiment = document.createElement('button'); experiment.type = 'button';
        experiment.id = 'r20zim-texture-test'; experiment.textContent = 'Тест текстуры';
        experiment.addEventListener('click',event=>{
          event.preventDefault();
          textureTest = !textureTest; textureInfo = ''; textureFailed = ''; textureCooldown = 0;
          if (!textureTest) cancelTexture();
          run();
        });
        field('Локальный тест (ГМ)',experiment); box.append(status);
        bar.addEventListener('change',()=>{
          if (bar.value !== 'off' && bar.value !== state.bar) state.picks.clear();
          state.bar = bar.value; state.configured = true; save(); run();
        });
        table.addEventListener('change',()=>{ state.table = table.value; state.configured = true; state.picks.clear(); save(); run(); });
        render.addEventListener('change',()=>{
          if (render.value === 'foreground' && !supportsForeground()) {
            nativeIssue = 'Сначала открой передний слой в меню слоёв Roll20.';
            render.value = state.foreground ? 'foreground' : 'browser'; run(); return;
          }
          if (render.value === 'foreground' && !window.confirm(
            'Создавать служебные маски на картах? Игроки будут видеть их без R20zim. Сначала проверь режим на тестовой карте.')) {
            render.value = state.foreground ? 'foreground' : 'browser'; return;
          }
          nativeIssue = ''; state.foreground = render.value === 'foreground';
          state.configured = true; save(); run();
        });
        strength.addEventListener('input',()=>{
          state.strength=Number(strength.value); currentStrength=state.strength;
          score.textContent=state.strength+'%';
          if (spriteById.size && !frame) frame=requestAnimationFrame(draw);
        });
        strength.addEventListener('change',()=>{ save(); run(); });
        const group = title?.closest('.form-group,.control-group');
        if (group && panel.contains(group)) group.after(box);
        else if (title) title.after(box);
        else panel.prepend(box);
        tableStamp = null;
      }
      const bar = box.querySelector('#r20zim-hp-bar'), table = box.querySelector('#r20zim-injury-table');
      const strength = box.querySelector('#r20zim-injury-strength');
      const status = box.querySelector('#r20zim-injury-status');
      const entries = [[PRESET,'Death Way (30 масок)'], ...tables.map(t=>[idOf(t),String(value(t,'name') || 'Без названия')])];
      if (!entries.some(([id])=>id===state.table)) entries.push([state.table,'Сохранённая таблица (недоступна)',true]);
      const stamp = JSON.stringify(entries);
      if (tableStamp !== stamp) {
        tableStamp = stamp;
        table.replaceChildren(...entries.map(([id,name,missing])=>{
          const option = new Option(name,id); option.disabled = !!missing; return option;
        }));
      }
      bar.value = state.bar;
      table.value = state.table;
      box.querySelector('#r20zim-injury-render').value = state.foreground ? 'foreground' : 'browser';
      if (document.activeElement !== strength) strength.value = String(state.strength);
      box.querySelector('output').textContent = state.strength+'%';
      box.querySelector('#r20zim-texture-test').textContent = textureTest ? 'Выключить тест' : 'Тест текстуры';
      status.textContent = textureTest ? (state.foreground ? 'Сначала выбери «Поверх карты».' :
        state.bar === 'off' ? 'Сначала выбери полосу ХП.' : textureInfo) : state.bar === 'off' ? '' :
        !poolFor(tables,state.table).length ? (ready ? 'В выбранной таблице нет картинок по HTTPS или таблица не найдена.' :
          'Открой «Колоды и таблицы», чтобы загрузить сохранённую таблицу.') :
        state.foreground ? (!supportsForeground() ? 'Открой меню слоёв Roll20 или переключись на передний слой один раз, если он доступен.' :
          nativeIssue || 'Для обновления масок держи отдельную вкладку мастера открытой.') :
        nativeIssue || (!unlit(active()) ? 'На этой карте маски видит только ГМ: туман или свет.' : '');
    }
    let scene;
    function run() {
      if (!load()) return;
      const page = active(), id = idOf(page);
      if (gm()) {
        const {rows:tables,ready} = tablesForCampaign();
        mount(tables,ready);
        const pages = pagesLoaded();
        cleanup(pages);
        const pool = poolFor(tables,state.table);
        const data = compute(pages,pool);
        if (!state.foreground || state.bar === 'off' || supportsForeground())
          runNative(pages,data,state.foreground && state.bar !== 'off');
        const pageSprites = data.get(id) ?? new Map();
        try { tickTexture(page,pageSprites); } catch { cancelTexture(); textureInfo='Эта версия Jumpgate не открыла текстуру токена.'; }
        spriteById = state.foreground || textureTest ? new Map() : pageSprites;
        currentStrength = state.strength;
        publish(state.foreground ? new Map() : data,pages);
      } else {
        cancelTexture();
        box?.remove();
        consume();
        spriteById = unlit(page) ? received?.pages.get(id) ?? new Map() : new Map();
        currentStrength = received?.strength || 0;
      }
      if (scene !== id || !spriteById.size || !currentStrength) {
        overlay?.remove(); overlay = null;
      }
      scene = id;
      if (spriteById.size && currentStrength && !frame) frame = requestAnimationFrame(draw);
    }
    window.addEventListener?.('pagehide',cancelTexture);
    setInterval(run,450);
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
  function releaseSettingsFocusOnMap(event) {
    const focused = document.activeElement;
    if (!focused?.closest?.('#r20zim-hp-settings') ||
        !event.target.closest?.('#babylonCanvas, #editor-wrapper .canvas-container canvas')) return;
    // Give the editor its normal shortcuts back without touching keyboard/clipboard events.
    focused.blur();
  }
  window.addEventListener('pointerdown',releaseSettingsFocusOnMap,true);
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
}

if (typeof document === 'undefined') {
  startR20zimBeta();
} else {
  // Keep all R20zim observers and model work out of Roll20 / betteR20 bootstrap.
  // Never create or overwrite either upstream's globals.
  const r20Page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  let readySince = null;
  const wait = () => {
    let ready = false;
    try {
      const native = r20Page.currentPlayer?.d20 || r20Page.d20;
      const base = r20Page.d20plus;
      const loading = document.querySelector('#loading-overlay');
      ready = document.readyState === 'complete' && !!(r20Page.Campaign || native?.Campaign)
        && !!native?.engine && (!loading || !loading.getClientRects().length)
        && (!base || typeof base.scriptName === 'string');
    } catch {}
    if (!ready) readySince = null;
    else if (readySince === null) readySince = Date.now();
    else if (Date.now() - readySince >= 2000) {
      startR20zimBeta();
      return;
    }
    setTimeout(wait, 500);
  };
  setTimeout(wait,500);
}



