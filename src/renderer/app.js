'use strict';
/* global cc, I18N */

const $ = sel => document.querySelector(sel);
const state = { view: 'library', data: null, filter: 'all', category: '', query: '', sort: 'recent', sel: null, seen: new Set(), openMenu: null, bulkOffered: false };

// Langue : devinée d'après le navigateur jusqu'à ce que le processus principal la donne.
let t = I18N.create(I18N.pick('auto', navigator.language));

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) node.append(c.nodeType ? c : document.createTextNode(String(c)));
  return node;
}

// Aperçu manquant : le cintre de la marque, en filigrane
const PLACEHOLDER = '<svg class="placeholder" viewBox="0 10.5 100 49.4" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M44.2 19.2A5.8 5.8 0 1 1 50 25V30"/><path d="M28.5 46.13L9.6 55.26Q6 57 10 57H90Q94 57 90.4 55.26L71.5 46.13"/><path d="M47.53 33.89A8.8 8.8 0 1 0 47.53 46.11"/><path d="M65.13 33.89A8.8 8.8 0 1 0 65.13 46.11"/></g></svg>';

// ------------------------------------------------------------- langue

/** Remplit les textes fixes de la page (data-i18n et data-i18n-attr). */
function applyStatic() {
  document.documentElement.lang = t.lang;
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = t(n.dataset.i18n);
  for (const n of document.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of n.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':');
      n.setAttribute(attr, t(key));
    }
  }
  const search = $('#search');
  search.placeholder = t(SEARCH_KEY[state.view]);
  $('#sideLabel').textContent = t(state.view === 'library' ? 'side.categories' : 'side.rayons');
  applySide();
}

function setLang(lang) {
  if (lang === t.lang) return;
  t = I18N.create(lang);
  applyStatic();
  if (browse.tree) renderRayons();
  renderTsrGrid();
}

const byLabel = (x, y) => t.label(x).localeCompare(t.label(y), t.lang);

function relDate(ts) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return t('rel.now');
  if (d < 3600) return t('rel.min', { n: Math.floor(d / 60) });
  if (d < 86400) return t('rel.h', { n: Math.floor(d / 3600) });
  if (d < 86400 * 7) return t('rel.d', { n: Math.floor(d / 86400) });
  return new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

function toast(message, { kind = '', image = null } = {}) {
  const n = el('div', { class: 'toast ' + kind }, image ? el('img', { src: image, alt: '' }) : null, el('span', {}, message));
  $('#toasts').append(n);
  setTimeout(() => { n.classList.add('leave'); setTimeout(() => n.remove(), 220); }, 4200);
}

async function run(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
  } catch (e) {
    toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'error' });
  }
}

// ------------------------------------------------------------- colonne repliable
// Large : le bouton replie la colonne en rail d'icônes (choix retenu).
// Sous 900 px : toujours en rail, le bouton l'ouvre par-dessus le contenu.

const NARROW = 900;
const side = { pref: null, open: false };

function sideCollapsed() { return side.pref === 'collapsed' || window.innerWidth < NARROW; }

function applySide() {
  const collapsed = sideCollapsed();
  if (!collapsed) side.open = false;
  const open = collapsed && side.open;
  document.body.classList.toggle('side-collapsed', collapsed);
  document.body.classList.toggle('side-open', open);
  $('#sideScrim').hidden = !open;
  const btn = $('#btnSide');
  const label = t(collapsed && !open ? 'side.expand' : 'side.collapse');
  btn.setAttribute('aria-expanded', String(!collapsed || open));
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

function toggleSide() {
  if (window.innerWidth < NARROW) side.open = !side.open;
  else {
    side.pref = side.pref === 'collapsed' ? 'expanded' : 'collapsed';
    prefs.set('rcc.side', side.pref);
  }
  applySide();
}

function closeSideOverlay() {
  if (!side.open) return;
  side.open = false;
  applySide();
}

// ------------------------------------------------------------- rendu

async function refresh() {
  state.data = await cc.getState();
  setLang(state.data.lang);
  render();
  if (!state.tourChecked) {
    state.tourChecked = true;
    // Une fois, au premier lancement de la 2.0 (les captures automatiques s'en passent).
    if (!state.data.onboarding && !state.data.shot && prefs.get('rcc.tour') !== '2') setTimeout(startTour, 700);
  }
}

function render() {
  const d = state.data;
  if (!d) return;
  renderStatus(d);
  renderBanners(d);
  renderGrid(d);
  if (state.view === 'history') renderHistory(d);
  if (!$('#settings').hidden) renderSettings(d);
  renderOnboarding(d);
  renderFF(d);
  if (state.ffModal === 'list' && state.listBuild) drawList();
}

function renderStatus(d) {
  const box = $('#status');
  // En rail, seule la pastille reste : elle ouvre la colonne (alerte) ou les réglages.
  const mini = (title, warn, onClick) => el('button', { class: 'watch-mini' + (warn ? ' warn' : ''), title, 'aria-label': title, onclick: onClick });
  const warnCard = (title, text, label, onClick) => {
    box.className = 'watch warn';
    box.replaceChildren(el('strong', {}, title), el('p', {}, text),
      el('button', { class: 'btn small primary', onclick: onClick }, label),
      mini(title, true, () => { side.open = true; applySide(); }));
  };
  if (!d.paths) {
    warnCard(t('st.noSims'), t('st.noSimsText'), t('st.pick'), () => run(cc.pickSimsDir));
    return;
  }
  const o = d.modOptions;
  const hasScripts = d.items.some(i => i.hasScript && i.enabled);
  if (o && (!o.modsEnabled || (hasScripts && !o.scriptModsEnabled))) {
    warnCard(t(!o.modsEnabled ? 'st.ccOff' : 'st.scriptsOff'),
      t(d.gameRunning ? 'st.closeGame' : 'st.willNotShow'),
      t('st.enable'), () => run(cc.enableModsInGame, t('st.enabled')));
    return;
  }
  const from = d.settings.downloadsIsDefault ? t('st.downloads') : shortPath(d.settings.downloadsDir);
  const to = d.paths.simsDir.split(/[\\/]/).pop().replace(/ /g, ' ');
  box.className = 'watch';
  box.replaceChildren(
    el('button', { class: 'watch-ok', title: t('st.seeSettings'), onclick: () => openSettings(true) },
      el('strong', {}, t('st.watching')), el('span', {}, `${from} → ${to}`)),
    mini(`${t('st.watching')} : ${from} → ${to}`, false, () => openSettings(true)));
}

function shortPath(p) {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

function banner({ kind = '', title, text, actions = [] }) {
  return el('div', { class: 'banner ' + kind },
    el('div', {}, el('strong', {}, title), text ? el('p', {}, text) : null),
    el('div', { class: 'row' }, actions.map(a => el('button', { class: 'btn small ' + (a.primary ? 'primary' : ''), onclick: a.onClick }, a.label))));
}

function renderBanners(d) {
  const box = $('#banners');
  box.replaceChildren();
  if (!d.paths) return;
  const ff = d.fiftyFifty;
  if (ff && !ff.culprit) {
    box.append(banner({
      kind: 'ff',
      title: t('ff.bTitle', { step: ff.step, steps: Math.max(ff.step, ff.steps) }),
      text: ff.left ? t('ff.bText', { n: ff.testing, left: ff.left }) + ' ' + t(d.gameRunning ? 'ff.bQuit' : 'ff.bLaunch') : t('ff.none'),
      actions: [
        ...(ff.left ? [
          { label: t('ff.still'), primary: true, onClick: () => run(() => cc.ffAnswer(true)) },
          { label: t('ff.gone'), onClick: () => run(() => cc.ffAnswer(false)) }
        ] : []),
        { label: t('ff.stop'), onClick: () => run(() => cc.ffEnd('cancel'), t('ff.end.cancel')) }
      ]
    }));
  }
  const scripts = d.items.filter(i => i.hasScript && i.enabled);
  if (d.patch && !state.patchHidden && scripts.length) {
    const names = scripts.slice(0, 3).map(i => i.name).join(', ') + (scripts.length > 3 ? '…' : '');
    box.append(banner({
      kind: 'warn',
      title: t('patch.title', { v: d.patch.to }),
      text: t('patch.text', { n: scripts.length, names }),
      actions: [
        { label: t('patch.disable'), primary: true, onClick: () => run(async () => {
          await cc.setManyEnabled(scripts.map(i => i.id), false);
          await cc.ackPatch(scripts.map(i => i.id));
        }, t('patch.disabled', { n: scripts.length })) },
        { label: t('patch.list'), onClick: openScripts },
        { label: t('patch.ok'), onClick: () => { state.patchHidden = true; run(cc.ackPatch); } }
      ]
    }));
  } else if (d.patchOff && !ff) {
    box.append(banner({
      title: t('patchOff.title', { n: d.patchOff.ids.length, v: d.patchOff.version || '' }),
      text: t('patchOff.text'),
      actions: [
        { label: t('patchOff.check'), primary: true, onClick: openScripts },
        { label: t('patchOff.forget'), onClick: () => run(cc.forgetPatch) }
      ]
    }));
  }
  const h = d.health;
  const deep = h && h.files ? deepGroups(h.files, d.items) : [];
  if (deep.length && !state.deepLater && !ff && !(d.onboarding && !state.obDone)) {
    box.append(banner({
      title: t('files.bTitle', { n: deep.length }),
      text: t('files.bText'),
      actions: [
        { label: t('health.see'), primary: true, onClick: openHealth },
        { label: t('later'), onClick: () => { state.deepLater = true; render(); } }
      ]
    }));
  }
  if (h && h.dupes.length && !state.healthLater && !ff && !(d.onboarding && !state.obDone)) {
    box.append(banner({
      title: t('health.bTitle', { n: h.dupes.reduce((s, g) => s + g.ids.length - 1, 0) }),
      text: t('health.bText'),
      actions: [
        { label: t('health.see'), primary: true, onClick: openHealth },
        { label: t('later'), onClick: () => { state.healthLater = true; render(); } }
      ]
    }));
  }
  const upd = d.updates || [];
  if (upd.length && !state.updLater && !ff && !(d.onboarding && !state.obDone)) {
    box.append(banner({
      title: t('upd2.bTitle', { n: upd.length }),
      text: t('upd2.bText'),
      actions: [
        { label: t('health.see'), primary: true, onClick: openUpdates },
        { label: t('later'), onClick: () => { state.updLater = true; render(); } }
      ]
    }));
  }
  const fresh = (d.follows || []).filter(f => f.fresh.length);
  const nFresh = fresh.reduce((s, f) => s + f.fresh.length, 0);
  if (nFresh && state.freshLater !== nFresh && !ff && !(d.onboarding && !state.obDone)) {
    box.append(banner({
      title: t('fol.bTitle', { n: nFresh, who: fresh.map(f => f.name).slice(0, 3).join(', ') }),
      text: t('fol.bText'),
      actions: [
        { label: t('health.see'), primary: true, onClick: openCreators },
        { label: t('later'), onClick: () => { state.freshLater = nFresh; render(); } }
      ]
    }));
  }
  if (d.unmanaged > 0 && !state.adoptLater && !(d.onboarding && !state.obDone)) {
    box.append(banner({
      title: t('adopt.bTitle', { n: d.unmanaged }),
      text: t('adopt.bText'),
      actions: [
        { label: t('adopt.go'), primary: true, onClick: openAdopt },
        { label: t('later'), onClick: () => { state.adoptLater = true; render(); } }
      ]
    }));
  }
  const u = d.update;
  if (u && u.status === 'ready' && state.updateDismissed !== u.version) {
    box.append(banner({
      title: t('up.readyTitle', { v: u.version }),
      text: t('up.readyText'),
      actions: [
        { label: t('up.restart'), primary: true, onClick: () => run(cc.installUpdate) },
        { label: t('later'), onClick: () => { state.updateDismissed = u.version; render(); } }
      ]
    }));
  }
  // Au premier lancement, l'écran d'accueil fait déjà cette proposition.
  if (d.waitingDownloads > 0 && !state.bulkOffered && !(d.onboarding && !state.obDone)) {
    box.append(banner({
      title: t('wait.title', { n: d.waitingDownloads }),
      text: t('wait.text'),
      actions: [
        { label: t('wait.go'), primary: true, onClick: () => { state.bulkOffered = true; run(cc.processExisting); render(); } },
        { label: t('later'), onClick: () => { state.bulkOffered = true; render(); } }
      ]
    }));
  }
}

function filteredItems(d) {
  const q = state.query.trim().toLowerCase();
  return d.items.filter(i => {
    if (state.filter === 'on' && !i.enabled) return false;
    if (state.filter === 'off' && i.enabled) return false;
    if (state.category && i.category !== state.category && `${i.category}/${i.subcategory}` !== state.category) return false;
    if (!q) return true;
    return [i.name, i.creator, i.originalName, t.label(i.category), t.label(i.subcategory)].some(v => v && v.toLowerCase().includes(q));
  });
}

const SORTERS = {
  recent: (a, b) => b.installedAt - a.installedAt,
  oldest: (a, b) => a.installedAt - b.installedAt,
  name: (a, b) => a.name.localeCompare(b.name, t.lang, { sensitivity: 'base', numeric: true }),
  size: (a, b) => (b.size || 0) - (a.size || 0)
};

function fmtSize(bytes) {
  const mb = bytes / 1048576;
  const [n, unit] = mb >= 1024 ? [mb / 1024, 'gigabyte'] : mb >= 1 ? [mb, 'megabyte'] : [bytes / 1024, 'kilobyte'];
  return new Intl.NumberFormat(t.locale, { style: 'unit', unit, maximumFractionDigits: n < 10 ? 1 : 0 }).format(n);
}

/** Badge « 2 packs » (ou « Pack manquant » si le jeu installé ne les a pas tous). */
function packBadge(packs) {
  if (!packs || !packs.length) return null;
  const d = state.data;
  const name = p => (d.packNames && d.packNames[p]) || p;
  const owned = d.ownedPacks ? new Set(d.ownedPacks) : null;
  const missing = owned ? packs.filter(p => /^(EP|GP|SP|FP)\d\d$/.test(p) && !owned.has(p)) : [];
  const all = t('packs.all', { list: packs.map(name).join(', ') });
  return el('span', {
    class: 'badge' + (missing.length ? ' vip' : ' soft'),
    title: missing.length ? t('packs.missingTitle', { list: missing.map(name).join(', ') }) + '\n' + all : all
  }, missing.length ? t('packs.missing', { n: missing.length }) : t('packs.n', { n: packs.length }));
}

function renderGrid(d) {
  state.updates = new Set(d.updates || []);
  state.issues = new Map();
  if (d.health) {
    for (const g of d.health.conflicts) for (const id of g.ids) state.issues.set(id, 'conflict');
    for (const g of d.health.dupes) for (const id of g.ids) state.issues.set(id, 'dupe');
  }
  const items = filteredItems(d).sort(SORTERS[state.sort] || SORTERS.recent);
  const total = d.items.length;
  $('#libCount').textContent = total || '';
  $('#toolbar').hidden = total === 0;
  $('#empty').hidden = total !== 0;
  renderCategories(d);
  const top = state.category.split('/')[0];
  $('#libTitle').textContent = top ? t.label(top) : t('lib.title');
  const off = items.filter(i => !i.enabled).length;
  $('#count').textContent = total ? t('lib.count', { n: items.length, off }) : '';

  const grid = $('#grid');
  grid.replaceChildren(...items.map(card));
  if (total && !items.length) grid.append(el('p', { class: 'browse-error' }, state.query.trim() ? t('lib.noMatch', { q: state.query.trim() }) : t('lib.nothing')));
  for (const i of d.items) state.seen.add(i.id);
  renderSelBar(d, items);
}

function renderCategories(d) {
  const counts = {};
  const subs = {};
  for (const i of d.items) {
    if (!i.category) continue;
    counts[i.category] = (counts[i.category] || 0) + 1;
    if (i.subcategory) {
      const o = (subs[i.category] ||= {});
      o[i.subcategory] = (o[i.subcategory] || 0) + 1;
    }
  }
  const cats = Object.keys(counts).sort(byLabel);
  let [top, sub] = state.category.split('/');
  if (top && !counts[top]) { state.category = ''; top = sub = undefined; }
  else if (sub && !(subs[top] || {})[sub]) { state.category = top; sub = undefined; }
  const pickCat = c => { state.category = c; renderGrid(d); $('#content').scrollTop = 0; closeSideOverlay(); };

  if (state.view === 'library') $('#sideLabel').hidden = !cats.length;
  $('#libCats').replaceChildren(...(cats.length ? [
    el('button', { 'aria-current': String(!top), onclick: () => pickCat('') }, el('span', {}, t('all')), el('span', { class: 'n' }, d.items.length)),
    ...cats.map(c => el('button', { 'aria-current': String(top === c), onclick: () => pickCat(c) }, el('span', {}, t.label(c)), el('span', { class: 'n' }, counts[c])))
  ] : []));

  const list = top && subs[top] ? Object.keys(subs[top]).sort(byLabel) : [];
  $('#libSubs').replaceChildren(...(list.length ? [null, ...list] : []).map(x => el('button', {
    role: 'tab', 'aria-selected': String((x || undefined) === sub),
    onclick: () => pickCat(x ? `${top}/${x}` : top)
  }, x ? t.label(x) : t('all'), x ? el('span', { class: 'n' }, subs[top][x]) : null)));
}

function card(item) {
  const isNew = state.seen.size > 0 && !state.seen.has(item.id);
  const thumb = el('div', { class: 'thumb' });
  if (item.previewUrl) thumb.append(el('img', { src: item.previewUrl, alt: '', loading: 'lazy', draggable: 'false' }));
  else thumb.insertAdjacentHTML('beforeend', PLACEHOLDER);
  const badges = [];
  if (item.hasScript) badges.push(el('span', { class: 'badge' }, 'Script'));
  if (item.trayFiles && item.trayFiles.length) badges.push(el('span', { class: 'badge' }, (item.kind === 'tray' ? '' : '+ ') + t('badge.tray')));
  if (state.updates && state.updates.has(item.id)) badges.push(el('span', { class: 'badge ok', title: t('upd2.badgeTitle') }, t('upd2.badge')));
  const issue = state.issues && state.issues.get(item.id);
  if (issue) badges.push(el('span', { class: 'badge vip', title: t(issue === 'dupe' ? 'badge.dupeTitle' : 'badge.conflictTitle') }, t(issue === 'dupe' ? 'badge.dupe' : 'badge.conflict')));
  const pb = packBadge(item.packs);
  if (pb) badges.push(pb);
  if (badges.length) thumb.append(el('div', { class: 'badges' }, badges));

  // Deux lignes courtes plutôt qu'une longue coupée : la catégorie, puis le créateur et la date
  // (la date ne rétrécit pas, seul un nom de créateur trop long est abrégé).
  const cat = item.category && item.subcategory ? `${t.label(item.category)} › ${t.label(item.subcategory)}` : t.label(item.category);
  const when = state.sort === 'size' && typeof item.size === 'number' ? fmtSize(item.size) : relDate(item.installedAt);
  const meta = el('p', { class: 'meta', title: [item.creator, when].filter(Boolean).join(' · ') },
    item.creator ? el('span', { class: 'who' }, item.creator) : null,
    el('span', { class: 'when' }, when));
  const toggle = item.folder
    ? el('label', { class: 'switch' },
        el('input', { type: 'checkbox', checked: item.enabled, 'aria-label': t('card.toggle'), onchange: () => run(() => cc.toggle(item.id)) }),
        t(item.enabled ? 'card.on' : 'card.off'))
    : el('span', { class: 'switch' }, t('card.inTray'));

  const menuBtn = el('button', { class: 'btn icon', 'aria-label': t('card.more'), 'aria-haspopup': 'menu', onclick: e => { e.stopPropagation(); openMenu(menuWrap, item); } });
  menuBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/></svg>';
  const menuWrap = el('div', { class: 'menu-wrap' }, menuBtn);

  const picked = !!state.sel && state.sel.has(item.id);
  if (state.sel) {
    thumb.append(el('input', {
      type: 'checkbox', class: 'pick', checked: picked, 'aria-label': t('sel.pick', { n: item.name }),
      onclick: e => e.stopPropagation(), onchange: () => togglePick(item.id)
    }));
  }
  const onclick = state.sel ? e => { if (!e.target.closest('.card-foot')) togglePick(item.id); } : null;
  return el('article', { class: 'card' + (item.enabled ? '' : ' off') + (isNew ? ' new' : '') + (state.sel ? ' selecting' : '') + (picked ? ' picked' : ''), onclick, title: item.originalName ? t('card.file', { f: item.originalName }) : null },
    thumb,
    el('div', { class: 'card-body' }, el('h3', {}, item.name), cat ? el('p', { title: cat }, cat) : null, meta),
    el('div', { class: 'card-foot' }, toggle, menuWrap));
}

// ------------------------------------------------------------- sélection (actions groupées)

function setSelecting(on) {
  state.sel = on ? new Set() : null;
  state.selConfirm = false;
  const btn = $('#btnSelect');
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('active', on);
  closeMenu();
  if (state.data) renderGrid(state.data);
}

function togglePick(id) {
  if (!state.sel) return;
  if (state.sel.has(id)) state.sel.delete(id); else state.sel.add(id);
  state.selConfirm = false;
  renderGrid(state.data);
}

function selectAllVisible() {
  const visible = filteredItems(state.data).map(i => i.id);
  const all = visible.length && visible.every(id => state.sel.has(id));
  for (const id of visible) all ? state.sel.delete(id) : state.sel.add(id);
  state.selConfirm = false;
  renderGrid(state.data);
}

function renderSelBar(d, visible) {
  const bar = $('#selBar');
  bar.hidden = !state.sel;
  if (!state.sel) return;
  const known = new Set(d.items.map(i => i.id));
  for (const id of state.sel) if (!known.has(id)) state.sel.delete(id);
  const ids = [...state.sel];
  const n = ids.length;
  const allShown = visible.length > 0 && visible.every(i => state.sel.has(i.id));
  const btn = (label, onClick, cls = '', disabled = false) => el('button', { class: 'btn small ' + cls, onclick: onClick, disabled }, label);

  if (state.selConfirm && n) {
    bar.replaceChildren(
      el('span', { class: 'sel-count' }, t('sel.confirm', { n })),
      el('div', { class: 'row' },
        btn(t('sel.deleteYes', { n }), () => { state.selConfirm = false; run(async () => { await cc.removeMany(ids); if (state.sel) state.sel.clear(); }, t('sel.deleted', { n })); }, 'danger'),
        btn(t('cancel'), () => { state.selConfirm = false; renderSelBar(d, visible); })));
    bar.querySelector('.danger').focus();
    return;
  }
  const items = d.items.filter(i => state.sel.has(i.id) && i.folder);
  const toOn = items.filter(i => !i.enabled).length;
  const toOff = items.filter(i => i.enabled).length;
  bar.replaceChildren(
    el('span', { class: 'sel-count' }, n ? t('sel.count', { n }) : t('sel.hint')),
    el('div', { class: 'row' },
      btn(t(allShown ? 'sel.none' : 'sel.all'), selectAllVisible, 'ghost'),
      btn(t('sel.enable'), () => run(() => cc.setManyEnabled(ids, true), t('sel.enabled', { n: toOn })), '', !toOn),
      btn(t('sel.disable'), () => run(() => cc.setManyEnabled(ids, false), t('sel.disabled', { n: toOff })), '', !toOff),
      btn(t('share.btn'), () => run(async () => { const f = await cc.exportList(ids); if (f) toast(t('share.saved', { f })); }), '', !n),
      btn(t('sel.delete'), () => { state.selConfirm = true; renderSelBar(d, visible); }, 'danger-ghost', !n),
      btn(t('sel.done'), () => setSelecting(false), 'primary')));
}

// ------------------------------------------------------------- assistant 50/50

function ffMark() {
  const m = el('div', { class: 'empty-mark' });
  m.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/></svg>';
  return m;
}

function openFFIntro() {
  const d = state.data;
  if (!d) return;
  closeSideOverlay();
  if (d.fiftyFifty) { $('#content').scrollTop = 0; return; }
  const n = d.items.filter(i => i.enabled && i.folder).length;
  const steps = Math.ceil(Math.log2(Math.max(2, n)));
  const card = $('#ffCard');
  card.replaceChildren(
    ffMark(),
    el('h2', { id: 'ffTitle' }, t('ff.title')),
    el('p', { class: 'ob-lede' }, t('ff.lede')),
    el('ol', { class: 'ff-steps' },
      el('li', {}, el('span', {}, '1'), el('div', {}, t('ff.s1'))),
      el('li', {}, el('span', {}, '2'), el('div', {}, t('ff.s2'))),
      el('li', {}, el('span', {}, '3'), el('div', {}, t('ff.s3')))),
    el('p', { class: 'ff-note' }, n >= 2 ? t('ff.estimate', { n, steps }) : t('err.ffFew')),
    el('div', { class: 'ob-foot' },
      el('button', { class: 'btn', onclick: closeFF }, t('cancel')),
      el('button', { class: 'btn primary', disabled: n < 2, onclick: () => { closeFF(); run(cc.ffStart); } }, t('ff.start'))));
  state.ffModal = 'intro';
  $('#ffModal').hidden = false;
  (card.querySelector('.btn.primary:not(:disabled)') || card.querySelector('.btn')).focus();
}

function closeFF() {
  state.ffModal = null;
  state.listBuild = null;
  $('#ffCard').classList.remove('wide');
  $('#ffModal').hidden = true;
}

// ------------------------------------------------------------- fenêtres de liste

function openList(build) {
  closeSideOverlay();
  state.listBuild = build;
  state.ffModal = 'list';
  $('#ffCard').classList.add('wide');
  drawList();
  $('#ffModal').hidden = false;
  const b = $('#ffCard .ob-foot .btn.primary') || $('#ffCard .ob-foot .btn');
  if (b) b.focus({ preventScroll: true });
  $('#ffCard').scrollTop = 0;
}

/** Redessinée à chaque changement de la bibliothèque, en gardant la position de défilement. */
function drawList() {
  const card = $('#ffCard');
  const top = card.scrollTop;
  const focused = document.activeElement && card.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  card.replaceChildren(...state.listBuild(state.data));
  card.scrollTop = top;
  if (focused) { const again = card.querySelector(`[data-k="${focused}"]`); if (again) again.focus(); }
}

function listMark(svg) {
  const m = el('div', { class: 'empty-mark' });
  m.innerHTML = `<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${svg}</g></svg>`;
  return m;
}

function itemSwitch(item) {
  return el('label', { class: 'switch' },
    el('input', { type: 'checkbox', checked: item.enabled, 'data-k': 'sw' + item.id, 'aria-label': t('card.toggle') + ' : ' + item.name, onchange: () => run(() => cc.toggle(item.id)) }),
    t(item.enabled ? 'card.on' : 'card.off'));
}

function listRow(item, actions, note) {
  const th = el('div', { class: 'lr-thumb' });
  if (item.previewUrl) th.append(el('img', { src: item.previewUrl, alt: '', loading: 'lazy', draggable: 'false' }));
  else th.insertAdjacentHTML('beforeend', PLACEHOLDER);
  const where = item.category ? (item.subcategory ? `${t.label(item.category)} › ${t.label(item.subcategory)}` : t.label(item.category)) : null;
  return el('li', { class: 'lr-row' + (item.enabled ? '' : ' off') },
    th,
    el('div', { class: 'lr-text' },
      el('strong', { title: item.name }, item.name),
      el('small', {}, [note, item.creator, where, relDate(item.installedAt)].filter(Boolean).join(' · '))),
    el('div', { class: 'row' }, actions));
}

const SCRIPT_ICON = '<path d="M8.5 8 4.5 12l4 4M15.5 8l4 4-4 4M13.5 6l-3 12"/>';
const HEALTH_ICON = '<rect x="3.5" y="6.5" width="11" height="13" rx="2"/><path d="M9.5 6.5V5.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-4"/>';

function openScripts() {
  openList(d => {
    const po = d.patchOff;
    const off = new Set(po ? po.ids : []);
    const scripts = d.items.filter(i => i.hasScript && i.folder)
      .sort((a, b) => (off.has(b.id) - off.has(a.id)) || (b.enabled - a.enabled) || a.name.localeCompare(b.name, t.lang));
    const on = scripts.filter(i => i.enabled);
    const rows = scripts.map(it => listRow(it, [
      el('button', { class: 'btn small', 'data-k': 'pg' + it.id, title: it.sourceUrl || t('scripts.searchTitle'), onclick: () => run(() => cc.openSource(it.id)) }, t(it.sourceUrl ? 'scripts.page' : 'scripts.search')),
      itemSwitch(it)
    ], off.has(it.id) ? t('scripts.offPatch') : po && it.installedAt > po.at ? t('scripts.updated') : null));
    const lede = po ? t('scripts.ledeOff', { v: po.version || '' }) : d.patch ? t('scripts.ledePatch', { v: d.patch.to }) : t('scripts.lede');
    return [
      listMark(SCRIPT_ICON),
      el('h2', { id: 'ffTitle' }, t('scripts.title', { n: scripts.length })),
      el('p', { class: 'ob-lede' }, lede),
      scripts.length ? el('ul', { class: 'lr-list' }, rows) : el('p', { class: 'ff-note' }, t('scripts.none')),
      el('div', { class: 'ob-foot' },
        el('button', { class: 'btn', onclick: closeFF }, t('close')),
        po ? el('button', { class: 'btn primary', 'data-k': 'all', onclick: () => run(() => cc.setManyEnabled(po.ids, true), t('scripts.allOnDone', { n: po.ids.length })) }, t('scripts.allOn'))
          : on.length ? el('button', { class: 'btn primary', 'data-k': 'all', onclick: () => run(async () => {
            await cc.setManyEnabled(on.map(i => i.id), false);
            if (d.patch) await cc.ackPatch(on.map(i => i.id));
          }, t('patch.disabled', { n: on.length })) }, t('scripts.allOff')) : null)
    ];
  });
}

const FILE_ICON = '<path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1-1.5Z"/><path d="M14 3.5V8h4"/>';
const SIZE_ICON = '<path d="M4 19.5h16M7 16.5V11M12 16.5V5.5M17 16.5V8.5"/>';

/** Ligne d'un fichier que la bibliothèque ne connaît pas. */
function fileRow(rel, note, actions) {
  const parts = rel.split(/[\\/]/);
  const th = el('div', { class: 'lr-thumb' });
  th.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">${FILE_ICON}</g></svg>`;
  return el('li', { class: 'lr-row' },
    th,
    el('div', { class: 'lr-text' },
      el('strong', { title: rel }, parts[parts.length - 1]),
      el('small', { title: rel }, [note, parts.length > 1 ? 'Mods › ' + parts.slice(0, -1).join(' › ') : 'Mods'].filter(Boolean).join(' · '))),
    el('div', { class: 'row' }, actions));
}

/** Fichiers trop profonds, regroupés : un CC de la bibliothèque compte une fois. */
function deepGroups(files, items) {
  const byId = new Map(items.map(i => [i.id, i]));
  const seen = new Map();
  for (const f of files.tooDeep) {
    const key = f.id && byId.has(f.id) ? f.id : f.rel;
    if (!seen.has(key)) seen.set(key, { item: f.id ? byId.get(f.id) : null, rels: [], script: false, rel: f.rel });
    const g = seen.get(key);
    g.rels.push(f.rel);
    g.script = g.script || f.script;
  }
  return [...seen.values()];
}

function fileSections(d, out) {
  const files = d.health && d.health.files;
  if (!files) return;
  const byId = new Map(d.items.map(i => [i.id, i]));
  const deep = deepGroups(files, d.items);
  if (deep.length) {
    const all = deep.flatMap(g => g.rels);
    out.push(el('h3', { class: 'lr-sec' }, t('files.deep', { n: deep.length })), el('p', { class: 'lr-help' }, t('files.deepHelp')),
      el('div', { class: 'lr-head' }, el('span', {}, t('files.deepWhere')),
        el('button', { class: 'btn small primary', 'data-k': 'fixall', onclick: () => run(async () => {
          const n = await cc.modsFixDepth(all);
          toast(t('files.fixed', { n }));
        }) }, t('files.fixAll'))),
      el('ul', { class: 'lr-list' }, deep.map(g => {
        const note = t(g.script ? 'files.depthScript' : 'files.depthPackage');
        const fix = el('button', { class: 'btn small', onclick: () => run(async () => toast(t('files.fixed', { n: await cc.modsFixDepth(g.rels) }))) }, t('files.fix'));
        return g.item ? listRow(g.item, [fix], note) : fileRow(g.rel, note, [el('button', { class: 'btn small ghost', onclick: () => run(() => cc.modsShow(g.rel)) }, t('files.show')), fix]);
      })));
  }
  if (files.suspect.length) {
    out.push(el('h3', { class: 'lr-sec' }, t('files.suspect', { n: files.suspect.length })), el('p', { class: 'lr-help' }, t('files.suspectHelp')),
      el('ul', { class: 'lr-list' }, files.suspect.map(f => {
        const note = t('files.' + f.reason);
        const it = f.id && byId.get(f.id);
        if (it) {
          return listRow(it, [
            el('button', { class: 'btn small', onclick: () => run(() => cc.openFolder(it.id)) }, t('menu.folder')),
            el('button', { class: 'btn small', onclick: () => run(() => cc.remove(it.id), t('files.trashed')) }, t('files.trash'))
          ], note);
        }
        const actions = [el('button', { class: 'btn small ghost', onclick: () => run(() => cc.modsShow(f.rel)) }, t('files.show'))];
        if (f.reason === 'archive') actions.push(el('button', { class: 'btn small primary', onclick: () => run(() => cc.modsInstall(f.rel)) }, t('files.install')));
        actions.push(el('button', { class: 'btn small', onclick: () => run(() => cc.modsTrash(f.rel), t('files.trashed')) }, t('files.trash')));
        return fileRow(f.rel, note, actions);
      })));
  }
}

function openHeavy() {
  cc.modsRescan().catch(() => {});
  openList(d => {
    const s = d.health && d.health.files ? d.health.files.size : null;
    const byId = new Map(d.items.map(i => [i.id, i]));
    const out = [listMark(SIZE_ICON), el('h2', { id: 'ffTitle' }, t('heavy.title'))];
    if (!s) out.push(el('p', { class: 'ob-lede' }, t('health.wait')));
    else if (!s.top.length) out.push(el('p', { class: 'ob-lede' }, t('heavy.none')));
    else {
      out.push(el('p', { class: 'ob-lede' }, t('heavy.lede', { size: fmtSize(s.total), n: s.files })),
        el('ul', { class: 'lr-list' }, s.top.map(e => {
          const it = e.id && byId.get(e.id);
          return it
            ? listRow(it, [el('button', { class: 'btn small', onclick: () => run(() => cc.openFolder(it.id)) }, t('menu.folder')), itemSwitch(it)], fmtSize(e.size))
            : fileRow(e.rel, fmtSize(e.size), [el('button', { class: 'btn small ghost', onclick: () => run(() => cc.modsShow(e.rel)) }, t('files.show'))]);
        })));
    }
    out.push(el('div', { class: 'ob-foot' }, el('span'), el('button', { class: 'btn', onclick: closeFF }, t('close'))));
    return out;
  });
}

const UPD_ICON = '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v3.5H16"/><path d="M12 8.5V12l2.5 1.5"/>';
const FOL_ICON = '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M17.5 8v6M14.5 11h6"/>';
const LIST_ICON = '<path d="M9 6.5h10.5M9 12h10.5M9 17.5h10.5"/><circle cx="5" cy="6.5" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="17.5" r="1"/>';

/** Site et identifiant d'un CC d'après sa page (même règle que le processus principal). */
function siteKey(url) {
  const u = String(url || '');
  let m = /thesimsresource\.com/i.test(u) && (u.match(/(?:itemId|\/id)\/(\d{4,})/i) || u.match(/\/downloads\/(\d{4,})/i));
  if (m) return 'tsr:' + m[1];
  m = /modthesims\.info/i.test(u) && (u.match(/\/d\/(\d+)/) || u.match(/[?&]t=(\d+)/));
  return m ? 'mts:' + m[1] : null;
}

function followOf(item) {
  const site = (siteKey(item.sourceUrl) || '').split(':')[0];
  if (!site || !item.creator) return null;
  return (state.data.follows || []).find(f => f.site === site && f.name.toLowerCase() === item.creator.toLowerCase()) || null;
}

const dayFmt = ts => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(ts);

function openUpdates() {
  openList(d => {
    const byId = new Map(d.items.map(i => [i.id, i]));
    const list = (d.updates || []).map(id => byId.get(id)).filter(Boolean);
    const checkable = d.items.filter(i => siteKey(i.sourceUrl)).length;
    const w = d.watch || {};
    const out = [listMark(UPD_ICON), el('h2', { id: 'ffTitle' }, t('upd2.title'))];
    out.push(el('p', { class: 'ob-lede' }, !checkable ? t('upd2.noSource') : list.length ? t('upd2.lede') : t('upd2.none', { n: checkable })));
    if (list.length) {
      out.push(el('ul', { class: 'lr-list' }, list.map(it => listRow(it, [
        el('button', { class: 'btn small primary', 'data-k': 'up' + it.id, onclick: () => run(() => cc.openSource(it.id)) }, t('upd2.see')),
        el('button', { class: 'btn small', onclick: () => run(() => cc.updateSeen(it.id)) }, t('upd2.done'))
      ], t('upd2.on', { d: dayFmt(it.siteUpdatedAt) })))));
      out.push(el('p', { class: 'ff-note' }, t('upd2.how')));
    }
    if (checkable) {
      out.push(el('p', { class: 'ff-note' }, w.running
        ? t('upd2.progress', { done: w.done, total: w.total })
        : d.updRunAt ? t('upd2.last', { d: relDate(d.updRunAt) }) : t('upd2.auto')));
    }
    out.push(el('div', { class: 'ob-foot' },
      checkable ? el('button', { class: 'btn', 'data-k': 'chk', disabled: !!w.running, onclick: () => run(async () => {
        const n = await cc.checkUpdates();
        toast(n ? t('upd2.found', { n }) : t('upd2.nothing'));
      }) }, t(w.running ? 'upd2.checking' : 'upd2.check')) : el('span'),
      el('button', { class: 'btn' + (list.length ? '' : ' primary'), onclick: closeFF }, t('close'))));
    return out;
  });
}

function remoteThumb(src) {
  const th = el('div', { class: 'lr-thumb' });
  if (src) th.append(el('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }));
  else th.insertAdjacentHTML('beforeend', PLACEHOLDER);
  return th;
}

function openCreators() {
  state.folInput = state.folInput || '';
  openList(d => {
    const list = d.follows || [];
    const out = [listMark(FOL_ICON), el('h2', { id: 'ffTitle' }, t('fol.title')), el('p', { class: 'ob-lede' }, t('fol.lede'))];
    const input = el('input', {
      type: 'url', class: 'text-input', 'data-k': 'folin', value: state.folInput, placeholder: t('fol.placeholder'), 'aria-label': t('fol.placeholder'),
      oninput: e => { state.folInput = e.target.value; }
    });
    const add = async () => {
      const v = state.folInput.trim();
      if (!v || state.folBusy) return;
      state.folBusy = true; drawList();
      try {
        const n = await cc.follow(v);
        state.folInput = '';
        toast(t('fol.added', { n }));
      } catch (e) {
        toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'error' });
      } finally {
        state.folBusy = false;
        if (state.ffModal === 'list') drawList();
      }
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    out.push(el('div', { class: 'fol-add' }, input,
      el('button', { class: 'btn primary', 'data-k': 'foladd', disabled: !!state.folBusy, onclick: add }, t(state.folBusy ? 'fol.adding' : 'fol.add'))));
    if (!list.length) out.push(el('p', { class: 'ff-note' }, t('fol.none')));
    for (const f of list) {
      const site = f.site === 'mts' ? 'Mod The Sims' : 'The Sims Resource';
      out.push(el('div', { class: 'lr-head' },
        el('span', {}, el('strong', { class: 'fol-name' }, f.name), ' · ' + site + (f.fresh.length ? ' · ' + t('fol.newN', { n: f.fresh.length }) : '')),
        el('div', { class: 'row' },
          f.fresh.length ? el('button', { class: 'btn small ghost', onclick: () => run(() => cc.followClear(f.key)) }, t('fol.seen')) : null,
          el('button', { class: 'btn small ghost', onclick: () => run(() => cc.followOpen(f.key)) }, t('fol.page')),
          el('button', { class: 'btn small ghost', onclick: () => run(() => cc.unfollow(f.key), t('fol.removed', { n: f.name })) }, t('fol.unfollow')))));
      if (f.fresh.length) {
        out.push(el('ul', { class: 'lr-list' }, f.fresh.map(it => el('li', { class: 'lr-row' },
          remoteThumb(it.image),
          el('div', { class: 'lr-text' }, el('strong', { title: it.title }, it.title), el('small', {}, [it.date ? relDate(it.date) : null, it.packs && it.packs.length ? t('packs.n', { n: it.packs.length }) : null].filter(Boolean).join(' · ') || site)),
          el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => run(() => cc.tsrOpen(it.url)) }, t('fol.open')))))));
      } else {
        out.push(el('p', { class: 'lr-help' }, f.error === 'maintenance' ? t('tsr.maintenance', { site }) : f.error ? t('fol.failed') : t('fol.nothing', { d: f.checkedAt ? relDate(f.checkedAt) : '' })));
      }
    }
    out.push(el('div', { class: 'ob-foot' },
      list.length ? el('button', { class: 'btn', onclick: () => run(async () => { const n = await cc.followCheck(); toast(n ? t('fol.found', { n }) : t('fol.nothingNew')); }) }, t('upd2.check')) : el('span'),
      el('button', { class: 'btn', onclick: closeFF }, t('close'))));
    return out;
  });
}

async function openSharedList(file) {
  const list = await cc.openList(file || null);
  if (list) showSharedList(list);
}

function showSharedList(list) {
  state.sharedList = list;
  state.listConfirm = false;
  openList(d => {
    const L = state.sharedList;
    const bySite = new Map();
    for (const i of d.items) { const k = siteKey(i.sourceUrl); if (k) bySite.set(k, i.id); }
    const ids = new Set(d.items.map(i => i.id));
    const rows = L.items.map(e => ({ e, have: (e.installedId && ids.has(e.installedId)) || (siteKey(e.url) && bySite.has(siteKey(e.url))) }));
    const missing = rows.filter(r => !r.have && r.e.url);
    const nHave = rows.filter(r => r.have).length;
    const out = [listMark(LIST_ICON), el('h2', { id: 'ffTitle' }, L.name),
      el('p', { class: 'ob-lede' }, t('list.lede', { n: L.items.length, have: nHave, miss: L.items.length - nHave }))];
    out.push(el('ul', { class: 'lr-list' }, rows.sort((a, b) => a.have - b.have).map(({ e, have }) => el('li', { class: 'lr-row' + (have ? ' off' : '') },
      remoteThumb(null),
      el('div', { class: 'lr-text' }, el('strong', { title: e.name }, e.name),
        el('small', {}, [e.creator, e.sub ? `${e.category} › ${e.sub}` : e.category, e.packs.length ? packBadgeText(e.packs) : null].filter(Boolean).join(' · '))),
      el('div', { class: 'row' }, have ? el('span', { class: 'lr-ok' }, t('list.have'))
        : e.url ? el('button', { class: 'btn small', onclick: () => run(() => cc.openPages([e.url])) }, t('list.open')) : el('span', { class: 'lr-ok' }, t('share.noLink')))))));
    out.push(el('p', { class: 'ff-note' }, t('list.how')));
    const many = missing.length > 10;
    out.push(el('div', { class: 'ob-foot' },
      el('button', { class: 'btn', onclick: closeFF }, t('close')),
      missing.length ? el('button', { class: 'btn primary', 'data-k': 'all', onclick: () => {
        if (many && !state.listConfirm) { state.listConfirm = true; drawList(); return; }
        state.listConfirm = false;
        run(() => cc.openPages(missing.map(r => r.e.url)), t('list.opened', { n: Math.min(missing.length, 60) }));
      } }, state.listConfirm ? t('list.openSure', { n: Math.min(missing.length, 60) }) : t('list.openAll', { n: missing.length })) : null));
    return out;
  });
}

function packBadgeText(packs) {
  const names = state.data.packNames || {};
  return packs.map(p => names[p] || p).join(', ');
}

function openHealth() {
  cc.modsRescan().catch(() => {});
  openList(d => {
    const h = d.health || { dupes: [], conflicts: [] };
    const byId = new Map(d.items.map(i => [i.id, i]));
    const ignore = g => el('button', { class: 'btn small ghost', onclick: () => run(() => cc.healthIgnore(g.ids)) }, t('health.ignore'));
    const out = [listMark(HEALTH_ICON), el('h2', { id: 'ffTitle' }, t('health.title'))];
    const fl = h.files || { tooDeep: [], suspect: [] };
    if (!h.dupes.length && !h.conflicts.length && !fl.tooDeep.length && !fl.suspect.length) {
      out.push(el('p', { class: 'ob-lede' }, d.health ? t('health.none') : t('health.wait')));
    } else {
      out.push(el('p', { class: 'ob-lede' }, t('health.lede')));
    }
    if (h.dupes.length) {
      out.push(el('h3', { class: 'lr-sec' }, t('health.dupes', { n: h.dupes.length })), el('p', { class: 'lr-help' }, t('health.dupesHelp')));
      for (const g of h.dupes) {
        const items = g.ids.map(id => byId.get(id)).filter(Boolean);
        out.push(el('div', { class: 'lr-head' }, el('span', {}, t(g.exact ? 'health.exact' : 'health.versions')), ignore(g)),
          el('ul', { class: 'lr-list' }, items.map((it, i) => listRow(it, [
            el('button', { class: 'btn small', onclick: () => run(() => cc.openFolder(it.id)) }, t('menu.folder')),
            el('button', { class: 'btn small' + (i === 0 ? ' primary' : ''), 'data-k': 'keep' + it.id, onclick: () => run(() => cc.healthKeep(g.ids, it.id), t('health.kept', { n: items.length - 1 })) }, t('health.keep'))
          ], i === 0 ? t('health.newest') : null))));
      }
    }
    if (h.conflicts.length) {
      out.push(el('h3', { class: 'lr-sec' }, t('health.conflicts', { n: h.conflicts.length })), el('p', { class: 'lr-help' }, t('health.conflictsHelp')));
      for (const g of h.conflicts) {
        const items = g.ids.map(id => byId.get(id)).filter(Boolean);
        out.push(el('div', { class: 'lr-head' }, el('span', {}, t('health.shared', { n: g.shared })), ignore(g)),
          el('ul', { class: 'lr-list' }, items.map(it => listRow(it, [
            el('button', { class: 'btn small', onclick: () => run(() => cc.openFolder(it.id)) }, t('menu.folder')),
            itemSwitch(it)
          ]))));
      }
    }
    fileSections(d, out);
    out.push(el('div', { class: 'ob-foot' }, el('span'), el('button', { class: 'btn', onclick: closeFF }, t('close'))));
    return out;
  });
}

/** Résultat : reste affiché tant que le coupable est trouvé et que rien n'a été choisi. */
function renderFF(d) {
  const ff = d.fiftyFifty;
  const culprit = ff && ff.culprit && d.items.find(i => i.id === ff.culprit);
  if (!culprit) {
    if (state.ffModal === 'result') closeFF();
    return;
  }
  if (state.ffModal === 'result' && state.ffShown === culprit.id) return;
  const thumb = el('div', { class: 'thumb' });
  if (culprit.previewUrl) thumb.append(el('img', { src: culprit.previewUrl, alt: '' }));
  else thumb.insertAdjacentHTML('beforeend', PLACEHOLDER);
  const cat = [culprit.category, culprit.subcategory].filter(Boolean).map(t.label).join(' › ');
  const end = action => () => { closeFF(); run(() => cc.ffEnd(action), t('ff.end.' + action)); };
  $('#ffCard').replaceChildren(
    ffMark(),
    el('h2', { id: 'ffTitle' }, t('ff.found')),
    el('p', { class: 'ob-lede' }, t('ff.foundText', { steps: ff.step })),
    el('div', { class: 'ff-culprit' }, thumb, el('div', {}, el('strong', {}, culprit.name), el('span', {}, [culprit.creator, cat].filter(Boolean).join(' · ')))),
    el('p', { class: 'ff-note' }, t('ff.verify')),
    el('div', { class: 'ob-foot' },
      el('button', { class: 'btn ghost', onclick: end('cancel') }, t('ff.reenable')),
      el('div', { class: 'row' },
        el('button', { class: 'btn danger-ghost', onclick: end('delete') }, t('ff.delete')),
        el('button', { class: 'btn primary', onclick: end('keepOff') }, t('ff.keepOff')))));
  state.ffModal = 'result';
  state.ffShown = culprit.id;
  $('#ffModal').hidden = false;
  $('#ffCard .btn.primary').focus();
}

function closeMenu() {
  if (state.openMenu) state.openMenu.remove();
  state.openMenu = null;
}

function openMenu(wrap, item) {
  const wasOpen = state.openMenu && state.openMenu.parentNode === wrap;
  closeMenu();
  if (wasOpen) return;
  const hasUpd = state.updates && state.updates.has(item.id);
  const fol = followOf(item);
  const canFollow = item.creator && siteKey(item.sourceUrl);
  const menu = el('div', { class: 'menu', role: 'menu', onclick: e => e.stopPropagation() },
    el('button', { role: 'menuitem', onclick: () => { closeMenu(); run(() => cc.openSource(item.id)); } }, t(hasUpd ? 'upd2.menu' : item.sourceUrl ? 'menu.source' : 'menu.search')),
    hasUpd ? el('button', { role: 'menuitem', onclick: () => { closeMenu(); run(() => cc.updateSeen(item.id)); } }, t('upd2.done')) : null,
    fol ? el('button', { role: 'menuitem', onclick: () => { closeMenu(); run(() => cc.unfollow(fol.key), t('fol.removed', { n: fol.name })); } }, t('fol.menuOff', { n: fol.name }))
      : canFollow ? el('button', { role: 'menuitem', onclick: () => { closeMenu(); run(async () => toast(t('fol.added', { n: await cc.follow({ itemId: item.id }) }))); } }, t('fol.menu', { n: item.creator })) : null,
    el('button', { role: 'menuitem', disabled: !item.folder, onclick: () => { closeMenu(); run(() => cc.openFolder(item.id)); } }, t('menu.folder')),
    el('button', { role: 'menuitem', class: 'danger', onclick: () => askDelete(menu, item) }, t('menu.delete')));
  wrap.append(menu);
  state.openMenu = menu;
  menu.querySelector('button:not(:disabled)')?.focus();
}

function askDelete(menu, item) {
  menu.replaceChildren(el('div', { class: 'confirm' },
    el('div', {}, t('del.confirm', { n: item.name })),
    el('div', { class: 'row' },
      el('button', { class: 'btn small danger', onclick: () => { closeMenu(); run(() => cc.remove(item.id)); } }, t('del.yes')),
      el('button', { class: 'btn small', onclick: closeMenu }, t('cancel')))));
  menu.querySelector('.danger')?.focus();
}

// ------------------------------------------------------------- trouver du CC

const browse = { query: '', source: 'tsr', sources: null, tree: null, category: null, sub: null, order: 'new', items: [], done: false, loading: false, token: 0, error: null };
const SITES = { tsr: 'The Sims Resource', mts: 'Mod The Sims', cf: 'CurseForge' };
const prefs = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sans stockage */ } }
};
const compact = n => new Intl.NumberFormat(t.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);

function setView(v) {
  state.view = v;
  prefs.set('rcc.view', v);
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', String(b.dataset.v === v));
  for (const id of ['library', 'browse', 'history']) $('#' + id).hidden = v !== id;
  $('#libCats').hidden = v !== 'library';
  $('#rayons').hidden = v !== 'browse';
  $('#sideLabel').textContent = t(v === 'library' ? 'side.categories' : 'side.rayons');
  $('#sideLabel').hidden = v === 'history' || (v === 'library' && !$('#libCats').children.length);
  const search = $('#search');
  search.value = searchQuery();
  search.placeholder = t(SEARCH_KEY[v]);
  $('#content').scrollTop = 0;
  if (v === 'browse') openBrowse();
  if (v === 'history' && state.data) renderHistory(state.data);
}

const SEARCH_KEY = { library: 'search.library', browse: 'search.browse', history: 'search.history' };
function searchQuery() { return state.view === 'library' ? state.query : state.view === 'browse' ? browse.query : hist.query; }

// ------------------------------------------------------------- historique

const hist = { query: '' };
const entryText = a => (a.key ? t(a.key, a.vars) : a.message);
const HIST_ICON = {
  installed: '<path d="M5 12.5l4.2 4L19 7"/>',
  deleted: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
  duplicate: '<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/>',
  ignored: '<circle cx="12" cy="12" r="7.5"/><path d="M7 17 17 7"/>',
  error: '<path d="M12 7v6M12 16.5v.5"/><circle cx="12" cy="12" r="8.5"/>'
};

function dayLabel(ts) {
  const day = d => new Date(d).toDateString();
  if (day(ts) === day(Date.now())) return t('hist.today');
  if (day(ts) === day(Date.now() - 86400000)) return t('hist.yesterday');
  return new Date(ts).toLocaleDateString(t.locale, { weekday: 'long', day: 'numeric', month: 'long' });
}

function histRow(a, item) {
  const installed = a.status === 'installed';
  const icon = el('div', { class: 'h-thumb ' + a.status });
  if (installed && item && item.previewUrl) icon.append(el('img', { src: item.previewUrl, alt: '', loading: 'lazy' }));
  else icon.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${HIST_ICON[a.status] || HIST_ICON.installed}</g></svg>`;

  let title = entryText(a);
  let sub = null;
  if (installed) {
    title = item ? item.name : (a.vars && a.vars.n) || title;
    if (!item) sub = t('hist.gone');
    else if (item.category && item.folder) sub = t('hist.into', { where: [item.category, item.subcategory].filter(Boolean).map(t.label).join(' › ') });
    else if (!item.folder) sub = t('hist.inTray');
  }
  const actions = [];
  if (installed && item) {
    if (item.folder) {
      const open = el('button', { class: 'btn icon', title: t('menu.folder'), 'aria-label': t('menu.folder'), onclick: () => run(() => cc.openFolder(item.id)) });
      open.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>';
      actions.push(open);
    }
    actions.push(el('button', { class: 'btn small', title: t('hist.undoTitle'), onclick: () => run(() => cc.undo(item.id)) }, t('hist.undo')));
  }
  return el('li', { class: 'h-row ' + a.status },
    icon,
    el('div', { class: 'h-text' }, el('strong', { title }, title), sub ? el('span', {}, sub) : null),
    el('time', {}, new Date(a.at).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' })),
    el('div', { class: 'h-actions' }, actions));
}

function renderHistory(d) {
  const all = d.activity || [];
  const q = hist.query.trim().toLowerCase();
  const items = new Map(d.items.map(i => [i.id, i]));
  const shown = q ? all.filter(a => {
    const it = items.get(a.itemId);
    return [entryText(a), it && it.name, it && it.creator].some(v => v && v.toLowerCase().includes(q));
  }) : all;
  $('#histCount').textContent = all.length ? t('hist.count', { n: all.length }) : '';
  const box = $('#histList');
  if (!all.length) { box.replaceChildren(el('p', { class: 'browse-error' }, t('hist.empty'))); return; }
  if (!shown.length) { box.replaceChildren(el('p', { class: 'browse-error' }, t('hist.noMatch', { q: hist.query.trim() }))); return; }
  const groups = [];
  for (const a of shown) {
    const key = new Date(a.at).toDateString();
    if (!groups.length || groups[groups.length - 1].key !== key) groups.push({ key, at: a.at, rows: [] });
    groups[groups.length - 1].rows.push(histRow(a, items.get(a.itemId)));
  }
  box.replaceChildren(...groups.map(g => el('section', { class: 'h-day' }, el('h3', {}, dayLabel(g.at)), el('ul', {}, g.rows))));
}

// ------------------------------------------------------------- premier lancement

function renderOnboarding(d) {
  const box = $('#onboard');
  const show = !!d.onboarding && !state.obDone;
  const wasHidden = box.hidden;
  box.hidden = !show;
  if (!show) return;
  const row = (ok, title, detail, action) => el('li', { class: 'ob-row' + (ok ? '' : ' warn') },
    el('span', { class: 'ob-ico', 'aria-hidden': 'true' }),
    el('div', { class: 'ob-text' }, el('strong', {}, title), ...[].concat(detail).filter(Boolean)),
    action ? el('button', { class: 'btn small' + (action.primary ? ' primary' : ''), onclick: action.onClick }, action.label) : el('span'));
  const sub = text => el('span', { class: 'sub' }, text);
  const rows = [];

  rows.push(d.paths
    ? row(true, t('ob.game'), sub(pathEl(d.paths.simsDir)), { label: t('set.change'), onClick: () => run(cc.pickSimsDir) })
    : row(false, t('ob.game'), sub(t('ob.gameMissing')), { label: t('ob.pick'), primary: true, onClick: () => run(cc.pickSimsDir) }));

  rows.push(row(true, t('set.watched'), [sub(pathEl(d.settings.downloadsDir)), sub(t('ob.watchText'))],
    { label: t('set.change'), onClick: () => run(cc.pickDownloadsDir) }));

  const o = d.modOptions;
  if (!d.paths || !o) rows.push(row(false, t('ob.options'), sub(t('ob.optionsUnknown'))));
  else if (o.modsEnabled && o.scriptModsEnabled) rows.push(row(true, t('ob.options'), sub(t('ob.optionsOk'))));
  else rows.push(row(false, t('ob.options'), sub(t(d.gameRunning ? 'st.closeGame' : 'ob.optionsOff')),
    { label: t('st.enable'), primary: true, onClick: () => run(cc.enableModsInGame, t('st.enabled')) }));

  if (state.obSorting) rows.push(row(true, t('ob.existing'), sub(t('ob.sorting'))));
  else if (d.waitingDownloads > 0) rows.push(row(false, t('ob.existing'), sub(t('ob.existingText', { n: d.waitingDownloads })),
    { label: t('wait.go'), primary: true, onClick: () => { state.obSorting = true; state.bulkOffered = true; run(cc.processExisting); renderOnboarding(state.data); } }));
  else rows.push(row(true, t('ob.existing'), sub(t('ob.existingNone'))));

  if (d.unmanaged > 0) rows.push(row(false, t('ob.adopt'), sub(t('ob.adoptText', { n: d.unmanaged })),
    { label: t('adopt.go'), primary: true, onClick: openAdopt }));

  $('#obRows').replaceChildren(...rows);
  $('#obLang').value = d.settings.language || 'auto';
  if (wasHidden) $('#btnObGo').focus();
}

function finishOnboarding() {
  state.obDone = true;
  $('#onboard').hidden = true;
  if (state.data) renderBanners(state.data);
  run(cc.finishOnboarding);
  setTimeout(startTour, 350);
}

// ------------------------------------------------------------- reprendre le CC déjà installé

function openAdopt() {
  const d = state.data;
  if (!d || !d.unmanaged) return;
  let sort = true;
  const choice = (value, title, text) => el('label', { class: 'ad-choice' },
    el('input', { type: 'radio', name: 'adoptMode', checked: value, onchange: () => { sort = value; } }),
    el('span', {}, el('strong', {}, title), el('small', {}, text)));
  const m = el('div', { class: 'empty-mark' });
  m.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="m9 13.5 2.2 2.2L15.5 11"/></g></svg>';
  $('#ffCard').replaceChildren(
    m,
    el('h2', { id: 'ffTitle' }, t('adopt.title', { n: d.unmanaged })),
    el('p', { class: 'ob-lede' }, t('adopt.lede')),
    el('div', { class: 'ad-choices', role: 'radiogroup' },
      choice(true, t('adopt.sort'), t('adopt.sortText')),
      choice(false, t('adopt.keep'), t('adopt.keepText'))),
    el('p', { class: 'ff-note' }, t('adopt.note')),
    el('div', { class: 'ob-foot' },
      el('button', { class: 'btn', onclick: closeFF }, t('cancel')),
      el('button', { class: 'btn primary', onclick: () => {
        closeFF();
        run(async () => {
          const r = await cc.adopt({ sort });
          if (r) toast(t('adopt.done', { n: r.added }));
        });
      } }, t('adopt.run'))));
  state.ffModal = 'intro';
  $('#ffModal').hidden = false;
  $('#ffCard .btn.primary').focus();
}

// ------------------------------------------------------------- visite guidée

const TOUR = [
  { sel: '#tabs [data-v="library"]', key: 'lib' },
  { sel: '#toolbar .head-tools', key: 'sort', when: () => state.data && state.data.items.length > 0 },
  { sel: '#tabs [data-v="browse"]', key: 'browse' },
  { sel: '#tabs [data-v="history"]', key: 'hist' },
  { sel: '#btnFF', key: 'ff' },
  { sel: '#status', key: 'watch' },
  { sel: '#btnSettings', key: 'settings' }
];
const tour = { steps: [], i: 0 };

function startTour() {
  if (!$('#onboard').hidden || state.ffModal) return;
  if (state.view !== 'library') setView('library');
  openSettings(false);
  if (state.sel) setSelecting(false);
  tour.steps = TOUR.filter(s => !s.when || s.when());
  tour.i = 0;
  $('#tour').hidden = false;
  prefs.set('rcc.tour', '2');
  showTourStep();
}

function endTour() {
  $('#tour').hidden = true;
  closeSideOverlay();
}

function showTourStep() {
  const step = tour.steps[tour.i];
  if (!step) { endTour(); return; }
  // Colonne en rail étroit : on l'ouvre pour montrer ce qu'elle contient.
  const inSide = !!document.querySelector('#sidebar ' + step.sel) || step.sel.startsWith('#tabs') || step.sel === '#status';
  if (window.innerWidth < NARROW) { side.open = inSide; applySide(); }
  const target = document.querySelector(step.sel);
  if (!target) { tour.i++; showTourStep(); return; }
  target.scrollIntoView({ block: 'nearest' });
  const last = tour.i === tour.steps.length - 1;
  $('#tourTip').replaceChildren(
    el('p', { class: 'tour-count' }, `${tour.i + 1} / ${tour.steps.length}`),
    el('h3', { id: 'tourTitle' }, t('tour.' + step.key + '.t')),
    el('p', {}, t('tour.' + step.key)),
    el('div', { class: 'tour-foot' },
      el('button', { class: 'btn small ghost', onclick: endTour }, t(last ? 'close' : 'tour.skip')),
      el('div', { class: 'row' },
        tour.i > 0 ? el('button', { class: 'btn small', onclick: () => { tour.i--; showTourStep(); } }, t('tour.prev')) : null,
        el('button', { class: 'btn small primary', onclick: () => { tour.i++; showTourStep(); } }, t(last ? 'tour.done' : 'tour.next')))));
  requestAnimationFrame(() => placeTour(target));
  $('#tourTip .btn.primary').focus();
}

function placeTour(target) {
  const r = target.getBoundingClientRect();
  const pad = 6;
  const spot = $('#tourSpot');
  Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  const tip = $('#tourTip');
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const gap = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left;
  let top;
  if (r.right + gap + w <= vw - 12) { left = r.right + gap; top = r.top + r.height / 2 - h / 2; }
  else if (r.bottom + gap + h <= vh - 12) { left = r.left + r.width / 2 - w / 2; top = r.bottom + gap; }
  else { left = r.left + r.width / 2 - w / 2; top = r.top - gap - h; }
  tip.style.left = Math.max(12, Math.min(left, vw - w - 12)) + 'px';
  tip.style.top = Math.max(56, Math.min(top, vh - h - 12)) + 'px';
}

async function openBrowse() {
  if (!browse.sources) {
    try { browse.sources = await cc.browseSources(); } catch { browse.sources = ['tsr']; }
    const saved = prefs.get('rcc.source');
    if (browse.sources.includes(saved)) browse.source = saved;
  }
  if (!browse.tree) {
    try { browse.tree = await cc.tsrTree(browse.source); } catch (e) { toast(String(e.message || e), { kind: 'error' }); return; }
    if (!browse.tree.length) { browse.error = 'tsr.unreachable'; renderTsrGrid(); return; }
    const saved = browse.tree.find(r => r.name === prefs.get('rcc.rayon'));
    browse.category = (saved || browse.tree[0]).name;
    const sub = prefs.get('rcc.sub');
    browse.sub = saved && saved.subs.includes(sub) ? sub : null;
  }
  renderRayons();
  if (!browse.items.length && !browse.loading) loadBrowse(true);
}

function setSource(src) {
  if (src === browse.source) return;
  browse.source = src;
  prefs.set('rcc.source', src);
  browse.tree = null;
  browse.items = [];
  browse.error = null;
  browse.token++;
  browse.loading = false;
  renderTsrGrid();
  openBrowse();
}

function renderSources() {
  const box = $('#source');
  const list = browse.sources || ['tsr'];
  box.hidden = list.length < 2;
  box.replaceChildren(...list.map(src => el('button', {
    role: 'tab', 'aria-selected': String(src === browse.source), onclick: () => setSource(src)
  }, src === 'tsr' ? 'TSR' : src === 'mts' ? 'ModTheSims' : SITES[src])));
  $('#browseHint').textContent = browse.source === 'mts' ? t('browse.hintMts') : t('browse.hint', { site: SITES[browse.source] });
}

function pick(category, sub) {
  closeSideOverlay();
  if (category === browse.category && sub === browse.sub) return;
  browse.category = category;
  browse.sub = sub;
  prefs.set('rcc.rayon', category);
  prefs.set('rcc.sub', sub || '');
  renderRayons();
  loadBrowse(true);
}

function renderRayons() {
  renderSources();
  $('#rayons').replaceChildren(...browse.tree.map(r => el('button', {
    'aria-current': String(r.name === browse.category),
    onclick: () => pick(r.name, null)
  }, el('span', {}, t.label(r.name)))));
  const rayon = browse.tree.find(r => r.name === browse.category);
  $('#browseTitle').textContent = browse.sub ? `${t.label(browse.category)} › ${t.label(browse.sub)}` : t.label(browse.category);
  $('#subs').replaceChildren(...(rayon.subs.length ? [null, ...rayon.subs] : []).map(sub => el('button', {
    role: 'tab', 'aria-selected': String(sub === browse.sub),
    onclick: () => pick(browse.category, sub)
  }, sub ? t.label(sub) : t('all'))));
  for (const b of document.querySelectorAll('#order button')) b.setAttribute('aria-selected', String(b.dataset.o === browse.order));
}

async function loadBrowse(reset) {
  const token = ++browse.token;
  if (reset) { browse.items = []; browse.done = false; }
  browse.error = null;
  browse.loading = true;
  renderTsrGrid();
  try {
    const res = await cc.tsrMore({ source: browse.source, category: browse.category, sub: browse.sub, order: browse.order, reset });
    if (token !== browse.token) return;
    const known = new Set(browse.items.map(i => i.id));
    browse.items.push(...res.items.filter(i => !known.has(i.id)));
    browse.done = res.done || (!res.items.length && !reset);
  } catch (err) {
    if (token !== browse.token) return;
    browse.error = /SITE_MAINTENANCE/.test(String(err && err.message)) ? 'tsr.maintenance' : 'tsr.unreachable';
  } finally {
    if (token === browse.token) { browse.loading = false; renderTsrGrid(); }
  }
}

function tsrCard(it) {
  const thumb = el('div', { class: 'thumb' });
  if (it.image) thumb.append(el('img', { src: it.image, alt: '', loading: 'lazy', draggable: 'false', referrerpolicy: 'no-referrer' }));
  else thumb.insertAdjacentHTML('beforeend', PLACEHOLDER);
  const badges = [];
  if (it.installed) badges.push(el('span', { class: 'badge ok' }, t('tsr.installed')));
  if (it.earlyAccess && it.source === 'tsr') badges.push(el('span', { class: 'badge vip', title: t('tsr.vipTitle') }, t('tsr.vip')));
  const pb = packBadge(it.packs);
  if (pb) badges.push(pb);
  if (badges.length) thumb.append(el('div', { class: 'badges' }, badges));
  const meta = el('p', { class: 'meta' },
    it.creator ? el('span', { class: 'who' }, it.creator) : null,
    it.downloads ? el('span', { class: 'when' }, t('tsr.downloads', { n: compact(it.downloads) }))
      : it.views ? el('span', { class: 'when' }, t('tsr.views', { n: compact(it.views) })) : null);
  const extra = !browse.sub && it.subs && it.subs.length ? it.subs.map(t.label).join(', ') : null;
  return el('button', { class: 'card tsr-card', title: t('tsr.open', { site: SITES[it.source] || SITES.tsr }), onclick: () => run(() => cc.tsrOpen(it.url)) },
    thumb,
    el('div', { class: 'card-body' }, el('h3', {}, it.title), meta, extra ? el('p', {}, extra) : null));
}

function skeleton() {
  return el('div', { class: 'card skeleton', 'aria-hidden': 'true' }, el('div', { class: 'thumb' }),
    el('div', { class: 'card-body' }, el('div', { class: 'line' }), el('div', { class: 'line short' })));
}

function renderTsrGrid() {
  const q = browse.query.trim().toLowerCase();
  const shown = q ? browse.items.filter(i => [i.title, i.creator].some(v => v && v.toLowerCase().includes(q))) : browse.items;
  const cards = shown.map(tsrCard);
  if (q && browse.items.length && !shown.length) cards.push(el('p', { class: 'browse-error' }, t('tsr.noMatch', { q: browse.query.trim() })));
  if (browse.loading && !browse.items.length) cards.push(...Array.from({ length: 8 }, skeleton));
  if (browse.error) {
    cards.push(el('div', { class: 'browse-error' }, el('p', {}, t(browse.error, { site: SITES[browse.source] })),
      el('button', { class: 'btn small', onclick: () => (browse.tree ? loadBrowse(!browse.items.length) : openBrowse()) }, t('tsr.retry'))));
  } else if (!browse.loading && !browse.items.length && !q && browse.tree) {
    cards.push(el('p', { class: 'browse-error' }, t(browse.order === 'new' ? 'tsr.nothingNew' : 'tsr.nothing')));
  }
  $('#tsrGrid').replaceChildren(...cards);
  const more = $('#btnMore');
  more.hidden = !browse.items.length || browse.done || !!browse.error;
  more.disabled = browse.loading;
  more.textContent = t(browse.loading ? 'browse.loading' : 'browse.more');
  $('#browseStatus').textContent = browse.items.length ? t('tsr.shown', { n: browse.items.length }) : '';
}

// ------------------------------------------------------------- réglages

/**
 * Chemin tronqué au milieu : le début s'abrège, les deux derniers dossiers restent lisibles.
 * Le chemin complet s'affiche au survol.
 */
function pathEl(p) {
  const parts = String(p || '').split(/(?<=[\\/])/);
  const keep = parts.length > 2 ? 2 : parts.length;
  return el('span', { class: 'mid', title: p },
    el('span', { class: 'head' }, parts.slice(0, parts.length - keep).join('')),
    el('span', { class: 'tail' }, parts.slice(parts.length - keep).join('')));
}

function renderSettings(d) {
  const list = $('#simsDirs');
  list.replaceChildren(...d.simsDirs.map(s => el('label', {},
    el('input', { type: 'radio', name: 'sims', checked: d.paths && d.paths.simsDir === s.path, onchange: () => run(() => cc.useSimsDir(s.path), t('toast.simsChanged')) }),
    el('span', {}, s.name, s === d.simsDirs[0] ? t('set.latest') : '', el('small', {}, pathEl(s.path))))));
  if (d.paths && !d.simsDirs.some(s => s.path === d.paths.simsDir)) {
    list.prepend(el('label', {}, el('input', { type: 'radio', name: 'sims', checked: true }), el('span', {}, t('set.chosen'), el('small', {}, pathEl(d.paths.simsDir)))));
  }
  if (!list.children.length) list.append(el('p', { class: 'path' }, t('set.noneFound')));

  $('#dlPath').replaceChildren(pathEl(d.settings.downloadsDir));
  for (const box of document.querySelectorAll('[data-s]')) box.checked = !!d.settings[box.dataset.s];
  $('#language').value = d.settings.language || 'auto';
  $('#adoptLine').textContent = d.unmanaged ? t('set.adoptLine', { n: d.unmanaged }) : t('set.adoptNone');
  $('#btnAdopt').hidden = !d.unmanaged;
  const h = d.health;
  const fl = h && h.files ? { p: deepGroups(h.files, d.items).length, s: h.files.suspect.length } : { p: 0, s: 0 };
  $('#healthLine').textContent = !h ? t('set.healthWait')
    : h.dupes.length || h.conflicts.length || fl.p || fl.s ? t('set.healthLine', { d: h.dupes.length, c: h.conflicts.length, ...fl }) : t('set.healthNone');
  $('#sizeLine').textContent = h && h.files ? t('set.sizeLine', { size: fmtSize(h.files.size.total), n: h.files.size.files }) : '';
  $('#btnHeavy').hidden = !(h && h.files && h.files.size.top.length);
  $('#packsLine').textContent = d.ownedPacks ? t('set.packsLine', { n: d.ownedPacks.length }) : t('set.packsNone');
  $('#btnScripts').hidden = !d.items.some(i => i.hasScript && i.folder);
  $('#version').textContent = `CCloset ${d.version}`;
  renderUpdateLine(d);
}

function updateText(u, version) {
  switch (u && u.status) {
    case 'dev': return t('upd.dev');
    case 'checking': return t('upd.checking');
    case 'downloading': return t('upd.downloading', { v: u.version, p: u.percent || 0 });
    case 'ready': return t('upd.ready', { v: u.version });
    case 'none': return t('upd.none', { v: version });
    case 'error': return t('upd.error');
    default: return t('upd.version', { v: version });
  }
}

function renderUpdateLine(d) {
  const u = d.update;
  const line = $('#updateLine');
  line.textContent = updateText(u, d.version);
  line.classList.toggle('ready', !!u && u.status === 'ready');
  const btn = $('#btnCheckUpdate');
  const ready = u && u.status === 'ready';
  btn.textContent = t(ready ? 'set.restartInstall' : 'set.check');
  btn.classList.toggle('primary', !!ready);
  btn.disabled = !u || ['dev', 'checking', 'downloading'].includes(u.status);
}

function openSettings(open) {
  $('#settings').hidden = !open;
  $('#scrim').hidden = !open;
  if (open) { closeSideOverlay(); renderSettings(state.data); $('#btnCloseSettings').focus(); }
}

// ------------------------------------------------------------- événements

$('#btnTsr').onclick = () => run(cc.openTsr);
for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => setView(b.dataset.v);
$('#btnGoBrowse').onclick = () => setView('browse');
$('#btnMore').onclick = () => loadBrowse(false);
for (const b of document.querySelectorAll('#order button')) {
  b.onclick = () => { if (browse.order === b.dataset.o) return; browse.order = b.dataset.o; renderRayons(); loadBrowse(true); };
}
$('#btnMods').onclick = () => run(cc.openMods);
$('#btnSettings').onclick = () => openSettings(true);
$('#btnFF').onclick = openFFIntro;
$('#btnClearCache').onclick = () => run(async () => {
  const had = await cc.clearCache();
  toast(t(had ? 'cache.done' : 'cache.empty'));
});
$('#btnAdopt').onclick = () => { openSettings(false); openAdopt(); };
$('#btnHealth').onclick = () => { openSettings(false); openHealth(); };
$('#btnHeavy').onclick = () => { openSettings(false); openHeavy(); };
$('#btnUpdates').onclick = () => { openSettings(false); openUpdates(); };
$('#btnCreators').onclick = () => { openSettings(false); openCreators(); };
$('#btnOpenList').onclick = () => { openSettings(false); run(() => openSharedList()); };
$('#btnMyCreators').onclick = () => openCreators();
$('#btnScripts').onclick = () => { openSettings(false); openScripts(); };
$('#btnTour').onclick = () => { openSettings(false); setTimeout(startTour, 200); };
$('#tour').addEventListener('click', e => { if (e.target.id === 'tour') endTour(); });
window.addEventListener('resize', () => { if (!$('#tour').hidden) showTourStep(); });
$('#ffModal').onclick = e => { if (e.target === e.currentTarget && (state.ffModal === 'intro' || state.ffModal === 'list')) closeFF(); };
$('#btnSelect').onclick = () => setSelecting(!state.sel);
$('#sort').onchange = e => { state.sort = e.target.value; prefs.set('rcc.sort', state.sort); renderGrid(state.data); };
$('#btnCloseSettings').onclick = () => openSettings(false);
$('#scrim').onclick = () => openSettings(false);
$('#btnSide').onclick = toggleSide;
$('#sideScrim').onclick = closeSideOverlay;
window.addEventListener('resize', applySide);
$('#btnPickSims').onclick = () => run(cc.pickSimsDir);
$('#btnPickDl').onclick = () => run(cc.pickDownloadsDir);
$('#btnOpenDl').onclick = () => run(cc.openDownloads);
$('#btnCheckUpdate').onclick = () => run(state.data.update && state.data.update.status === 'ready' ? cc.installUpdate : cc.checkUpdate);
$('#btnDiag').onclick = () => run(cc.copyDiagnostic, t('toast.diag'));
$('#btnLogs').onclick = () => run(cc.openLogs);
for (const box of document.querySelectorAll('[data-s]')) {
  box.onchange = () => run(async () => { await cc.setSettings({ [box.dataset.s]: box.checked }); await refresh(); });
}
$('#language').onchange = e => run(async () => { await cc.setSettings({ language: e.target.value }); await refresh(); });
$('#search').oninput = e => {
  if (state.view === 'library') { state.query = e.target.value; if (state.data) renderGrid(state.data); }
  else if (state.view === 'browse') { browse.query = e.target.value; renderTsrGrid(); }
  else { hist.query = e.target.value; if (state.data) renderHistory(state.data); }
};
$('#btnObGo').onclick = finishOnboarding;
$('#obLang').onchange = e => run(async () => { await cc.setSettings({ language: e.target.value }); await refresh(); });
for (const b of document.querySelectorAll('#filter button')) {
  b.onclick = () => {
    state.filter = b.dataset.f;
    for (const o of document.querySelectorAll('#filter button')) o.setAttribute('aria-selected', String(o === b));
    renderGrid(state.data);
  };
}
document.addEventListener('click', closeMenu);
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#search').focus(); $('#search').select(); return; }
  const a = document.activeElement;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox';
  if (state.sel && state.view === 'library' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) { e.preventDefault(); selectAllVisible(); return; }
  if (!$('#tour').hidden) {
    if (e.key === 'Escape') endTour();
    else if (e.key === 'ArrowRight') { tour.i = Math.min(tour.i + 1, tour.steps.length - 1); showTourStep(); }
    else if (e.key === 'ArrowLeft') { tour.i = Math.max(tour.i - 1, 0); showTourStep(); }
    return;
  }
  if (e.key !== 'Escape') return;
  const search = $('#search');
  if (a === search && search.value) { search.value = ''; search.dispatchEvent(new Event('input')); return; }
  if (state.ffModal === 'intro' || state.ffModal === 'list') closeFF();
  else if (state.ffModal) return;
  else if (state.openMenu) closeMenu();
  else if (state.sel) setSelecting(false);
  else if (!$('#settings').hidden) openSettings(false);
  else closeSideOverlay();
});

// Glisser-déposer
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; $('#drop').hidden = false; } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  dragDepth = 0;
  $('#drop').hidden = true;
  const files = [...e.dataTransfer.files];
  const lists = files.filter(f => /\.html?$/i.test(f.name));
  const rest = files.filter(f => !lists.includes(f));
  if (lists.length) run(() => openSharedList(lists[0]));
  if (rest.length) run(() => cc.importFiles(rest));
});

cc.onWatch(w => {
  if (!state.data) return;
  state.data.watch = w;
  if (state.ffModal === 'list' && state.listBuild) drawList();
});

let refreshTimer = null;
cc.onChange(() => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 80); });
cc.onBusy(b => {
  $('#busy').hidden = !b;
  if (b) $('#busyText').textContent = b.text || t('busy', { f: b.file });
});
cc.onActivity(a => {
  const item = a.itemId && state.data && state.data.items.find(i => i.id === a.itemId);
  if (a.status === 'error') toast(a.message, { kind: 'error' });
  else if (a.status !== 'installed') toast(a.message);
  else setTimeout(() => {
    const fresh = state.data.items.find(i => i.id === a.itemId) || item;
    toast(a.message, { image: fresh && fresh.previewUrl });
  }, 150);
});
cc.onUpdate(u => {
  if (!state.data) return;
  state.data.update = u;
  renderBanners(state.data);
  if (!$('#settings').hidden) renderUpdateLine(state.data);
});
window.addEventListener('focus', refresh);

side.pref = prefs.get('rcc.side');
if (SORTERS[prefs.get('rcc.sort')]) state.sort = prefs.get('rcc.sort');
$('#sort').value = state.sort;
applyStatic();
refresh();
if (['browse', 'history'].includes(prefs.get('rcc.view'))) setView(prefs.get('rcc.view'));
