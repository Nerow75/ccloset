'use strict';
/* global cc */

const $ = sel => document.querySelector(sel);
const state = { view: 'library', data: null, filter: 'all', category: '', query: '', seen: new Set(), openMenu: null, bulkOffered: false };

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

function relDate(ts) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return "à l'instant";
  if (d < 3600) return `il y a ${Math.floor(d / 60)} min`;
  if (d < 86400) return `il y a ${Math.floor(d / 3600)} h`;
  if (d < 86400 * 7) return `il y a ${Math.floor(d / 86400)} j`;
  return new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function toast(message, { kind = '', image = null } = {}) {
  const t = el('div', { class: 'toast ' + kind }, image ? el('img', { src: image, alt: '' }) : null, el('span', {}, message));
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('leave'); setTimeout(() => t.remove(), 220); }, 4200);
}

async function run(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
  } catch (e) {
    toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'error' });
  }
}

// ------------------------------------------------------------- rendu

async function refresh() {
  state.data = await cc.getState();
  render();
}

function render() {
  const d = state.data;
  if (!d) return;
  renderStatus(d);
  renderBanners(d);
  renderGrid(d);
  if (!$('#settings').hidden) renderSettings(d);
}

function renderStatus(d) {
  const box = $('#status');
  const warnCard = (title, text, label, onClick) => {
    box.className = 'watch warn';
    box.replaceChildren(el('strong', {}, title), el('p', {}, text),
      el('button', { class: 'btn small primary', onclick: onClick }, label));
  };
  if (!d.paths) {
    warnCard('Dossier des Sims 4 introuvable', "Lance le jeu une fois pour qu'il le crée, ou indique-le à la main.", 'Choisir le dossier', () => run(cc.pickSimsDir));
    return;
  }
  const o = d.modOptions;
  const hasScripts = d.items.some(i => i.hasScript && i.enabled);
  if (o && (!o.modsEnabled || (hasScripts && !o.scriptModsEnabled))) {
    warnCard(!o.modsEnabled ? 'CC désactivé dans le jeu' : 'Mods de script désactivés',
      d.gameRunning ? 'Ferme le jeu puis clique sur Activer.' : "Sans ça, ton CC n'apparaîtra pas dans le jeu.",
      'Activer', () => run(cc.enableModsInGame, 'Option activée : relance le jeu pour en profiter.'));
    return;
  }
  const from = d.settings.downloadsIsDefault ? 'Téléchargements' : shortPath(d.settings.downloadsDir);
  const to = d.paths.simsDir.split(/[\\/]/).pop().replace(/\u00a0/g, ' ');
  box.className = 'watch';
  box.replaceChildren(el('button', { class: 'watch-ok', title: 'Voir les réglages', onclick: () => openSettings(true) },
    el('strong', {}, 'Surveillance active'), el('span', {}, `${from} → ${to}`)));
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
  const u = d.update;
  if (u && u.status === 'ready' && state.updateDismissed !== u.version) {
    box.append(banner({
      title: `La version ${u.version} est prête.`,
      text: 'Redémarre l\'app pour l\'installer, ça prend quelques secondes. Sinon, elle s\'installera la prochaine fois que tu quitteras CCloset.',
      actions: [
        { label: 'Redémarrer', primary: true, onClick: () => run(cc.installUpdate) },
        { label: 'Plus tard', onClick: () => { state.updateDismissed = u.version; render(); } }
      ]
    }));
  }
  if (d.waitingDownloads > 0 && !state.bulkOffered) {
    const n = d.waitingDownloads;
    box.append(banner({
      title: `${n} fichier${n > 1 ? 's' : ''} de CC ${n > 1 ? 'sont' : 'est'} déjà dans tes téléchargements.`,
      text: 'Les archives sans contenu Sims seront laissées en place.',
      actions: [
        { label: 'Les ranger', primary: true, onClick: () => { state.bulkOffered = true; run(cc.processExisting); render(); } },
        { label: 'Plus tard', onClick: () => { state.bulkOffered = true; render(); } }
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
    return [i.name, i.creator, i.originalName].some(v => v && v.toLowerCase().includes(q));
  });
}

function renderGrid(d) {
  const items = filteredItems(d);
  const total = d.items.length;
  $('#libCount').textContent = total || '';
  $('#toolbar').hidden = total === 0;
  $('#empty').hidden = total !== 0;
  renderCategories(d);
  const top = state.category.split('/')[0];
  $('#libTitle').textContent = top || 'Ma bibliothèque';
  const off = items.filter(i => !i.enabled).length;
  $('#count').textContent = total ? `${items.length} CC${off ? ` · ${off} désactivé${off > 1 ? 's' : ''}` : ''}` : '';

  const grid = $('#grid');
  grid.replaceChildren(...items.map(card));
  if (total && !items.length) grid.append(el('p', { class: 'browse-error' }, state.query.trim() ? `Aucun CC ne correspond à « ${state.query.trim()} ».` : 'Aucun CC ici.'));
  for (const i of d.items) state.seen.add(i.id);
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
  const cats = Object.keys(counts).sort((x, y) => x.localeCompare(y, 'fr'));
  let [top, sub] = state.category.split('/');
  if (top && !counts[top]) { state.category = ''; top = sub = undefined; }
  else if (sub && !(subs[top] || {})[sub]) { state.category = top; sub = undefined; }
  const pickCat = c => { state.category = c; renderGrid(d); $('#content').scrollTop = 0; };

  if (state.view === 'library') $('#sideLabel').hidden = !cats.length;
  $('#libCats').replaceChildren(...(cats.length ? [
    el('button', { 'aria-current': String(!top), onclick: () => pickCat('') }, el('span', {}, 'Tout'), el('span', { class: 'n' }, d.items.length)),
    ...cats.map(c => el('button', { 'aria-current': String(top === c), onclick: () => pickCat(c) }, el('span', {}, c), el('span', { class: 'n' }, counts[c])))
  ] : []));

  const list = top && subs[top] ? Object.keys(subs[top]).sort((x, y) => x.localeCompare(y, 'fr')) : [];
  $('#libSubs').replaceChildren(...(list.length ? [null, ...list] : []).map(x => el('button', {
    role: 'tab', 'aria-selected': String((x || undefined) === sub),
    onclick: () => pickCat(x ? `${top}/${x}` : top)
  }, x || 'Tout', x ? el('span', { class: 'n' }, subs[top][x]) : null)));
}

function card(item) {
  const isNew = state.seen.size > 0 && !state.seen.has(item.id);
  const thumb = el('div', { class: 'thumb' });
  if (item.previewUrl) thumb.append(el('img', { src: item.previewUrl, alt: '', loading: 'lazy', draggable: 'false' }));
  else thumb.insertAdjacentHTML('beforeend', PLACEHOLDER);
  const badges = [];
  if (item.hasScript) badges.push(el('span', { class: 'badge' }, 'Script'));
  if (item.trayFiles && item.trayFiles.length) badges.push(el('span', { class: 'badge' }, item.kind === 'tray' ? 'Lot / Sims' : '+ Lot / Sims'));
  if (badges.length) thumb.append(el('div', { class: 'badges' }, badges));

  const cat = item.category && item.subcategory ? `${item.category} › ${item.subcategory}` : item.category;
  const sub = [cat, item.creator, relDate(item.installedAt)].filter(Boolean).join(' · ');
  const toggle = item.folder
    ? el('label', { class: 'switch' },
        el('input', { type: 'checkbox', checked: item.enabled, 'aria-label': 'Activer dans le jeu', onchange: () => run(() => cc.toggle(item.id)) }),
        item.enabled ? 'Actif' : 'Désactivé')
    : el('span', { class: 'switch' }, 'Dans Tray');

  const menuBtn = el('button', { class: 'btn icon', 'aria-label': 'Plus d\'actions', 'aria-haspopup': 'menu', onclick: e => { e.stopPropagation(); openMenu(menuWrap, item); } });
  menuBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/></svg>';
  const menuWrap = el('div', { class: 'menu-wrap' }, menuBtn);

  return el('article', { class: 'card' + (item.enabled ? '' : ' off') + (isNew ? ' new' : ''), title: item.originalName ? 'Fichier : ' + item.originalName : null },
    thumb,
    el('div', { class: 'card-body' }, el('h3', {}, item.name), el('p', {}, sub)),
    el('div', { class: 'card-foot' }, toggle, menuWrap));
}

function closeMenu() {
  if (state.openMenu) state.openMenu.remove();
  state.openMenu = null;
}

function openMenu(wrap, item) {
  const wasOpen = state.openMenu && state.openMenu.parentNode === wrap;
  closeMenu();
  if (wasOpen) return;
  const menu = el('div', { class: 'menu', role: 'menu', onclick: e => e.stopPropagation() },
    el('button', { role: 'menuitem', disabled: !item.sourceUrl, onclick: () => { closeMenu(); run(() => cc.openSource(item.id)); } }, 'Voir la page du CC'),
    el('button', { role: 'menuitem', disabled: !item.folder, onclick: () => { closeMenu(); run(() => cc.openFolder(item.id)); } }, 'Ouvrir le dossier'),
    el('button', { role: 'menuitem', class: 'danger', onclick: () => askDelete(menu, item) }, 'Supprimer…'));
  wrap.append(menu);
  state.openMenu = menu;
  menu.querySelector('button:not(:disabled)')?.focus();
}

function askDelete(menu, item) {
  menu.replaceChildren(el('div', { class: 'confirm' },
    el('div', {}, `Supprimer « ${item.name} » ? Les fichiers vont dans la corbeille.`),
    el('div', { class: 'row' },
      el('button', { class: 'btn small danger', onclick: () => { closeMenu(); run(() => cc.remove(item.id)); } }, 'Supprimer'),
      el('button', { class: 'btn small', onclick: closeMenu }, 'Annuler'))));
  menu.querySelector('.danger')?.focus();
}

// ------------------------------------------------------------- trouver du CC

const browse = { query: '', tree: null, category: null, sub: null, order: 'new', items: [], done: false, loading: false, token: 0, error: null };
const prefs = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sans stockage */ } }
};
const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });

function setView(v) {
  state.view = v;
  prefs.set('rcc.view', v);
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', String(b.dataset.v === v));
  $('#library').hidden = v !== 'library';
  $('#browse').hidden = v !== 'browse';
  $('#libCats').hidden = v !== 'library';
  $('#rayons').hidden = v !== 'browse';
  $('#sideLabel').textContent = v === 'library' ? 'Catégories' : 'Rayons';
  $('#sideLabel').hidden = v === 'library' && !$('#libCats').children.length;
  const search = $('#search');
  search.value = v === 'library' ? state.query : browse.query;
  search.placeholder = v === 'library' ? 'Rechercher dans ma bibliothèque' : 'Filtrer les CC affichés';
  $('#content').scrollTop = 0;
  if (v === 'browse') openBrowse();
}

async function openBrowse() {
  if (!browse.tree) {
    try { browse.tree = await cc.tsrTree(); } catch (e) { toast(String(e.message || e), { kind: 'error' }); return; }
    const saved = browse.tree.find(r => r.name === prefs.get('rcc.rayon'));
    browse.category = (saved || browse.tree[0]).name;
    const sub = prefs.get('rcc.sub');
    browse.sub = saved && saved.subs.includes(sub) ? sub : null;
  }
  renderRayons();
  if (!browse.items.length && !browse.loading) loadBrowse(true);
}

function pick(category, sub) {
  if (category === browse.category && sub === browse.sub) return;
  browse.category = category;
  browse.sub = sub;
  prefs.set('rcc.rayon', category);
  prefs.set('rcc.sub', sub || '');
  renderRayons();
  loadBrowse(true);
}

function renderRayons() {
  $('#rayons').replaceChildren(...browse.tree.map(r => el('button', {
    'aria-current': String(r.name === browse.category),
    onclick: () => pick(r.name, null)
  }, r.name)));
  const rayon = browse.tree.find(r => r.name === browse.category);
  $('#browseTitle').textContent = browse.sub ? `${browse.category} › ${browse.sub}` : browse.category;
  $('#subs').replaceChildren(...(rayon.subs.length ? [null, ...rayon.subs] : []).map(sub => el('button', {
    role: 'tab', 'aria-selected': String(sub === browse.sub),
    onclick: () => pick(browse.category, sub)
  }, sub || 'Tout')));
  for (const b of document.querySelectorAll('#order button')) b.setAttribute('aria-selected', String(b.dataset.o === browse.order));
}

async function loadBrowse(reset) {
  const token = ++browse.token;
  if (reset) { browse.items = []; browse.done = false; }
  browse.error = null;
  browse.loading = true;
  renderTsrGrid();
  try {
    const res = await cc.tsrMore({ category: browse.category, sub: browse.sub, order: browse.order, reset });
    if (token !== browse.token) return;
    const known = new Set(browse.items.map(i => i.id));
    browse.items.push(...res.items.filter(i => !known.has(i.id)));
    browse.done = res.done || (!res.items.length && !reset);
  } catch {
    if (token !== browse.token) return;
    browse.error = 'Impossible de joindre The Sims Resource. Vérifie ta connexion.';
  } finally {
    if (token === browse.token) { browse.loading = false; renderTsrGrid(); }
  }
}

function tsrCard(it) {
  const thumb = el('div', { class: 'thumb' });
  if (it.image) thumb.append(el('img', { src: it.image, alt: '', loading: 'lazy', draggable: 'false', referrerpolicy: 'no-referrer' }));
  else thumb.insertAdjacentHTML('beforeend', PLACEHOLDER);
  const badges = [];
  if (it.installed) badges.push(el('span', { class: 'badge ok' }, 'Déjà installé'));
  if (it.earlyAccess) badges.push(el('span', { class: 'badge vip', title: 'Réservé aux membres VIP de TSR pendant quelques jours' }, 'VIP en avance'));
  if (badges.length) thumb.append(el('div', { class: 'badges' }, badges));
  const meta = [it.creator, it.downloads ? `${compact.format(it.downloads)} téléch.` : null].filter(Boolean).join(' · ');
  const extra = !browse.sub && it.subs && it.subs.length ? it.subs.join(', ') : null;
  return el('button', { class: 'card tsr-card', title: 'Ouvrir sur The Sims Resource', onclick: () => run(() => cc.tsrOpen(it.url)) },
    thumb,
    el('div', { class: 'card-body' }, el('h3', {}, it.title), el('p', {}, meta), extra ? el('p', {}, extra) : null));
}

function skeleton() {
  return el('div', { class: 'card skeleton', 'aria-hidden': 'true' }, el('div', { class: 'thumb' }),
    el('div', { class: 'card-body' }, el('div', { class: 'line' }), el('div', { class: 'line short' })));
}

function renderTsrGrid() {
  const q = browse.query.trim().toLowerCase();
  const shown = q ? browse.items.filter(i => [i.title, i.creator].some(v => v && v.toLowerCase().includes(q))) : browse.items;
  const cards = shown.map(tsrCard);
  if (q && browse.items.length && !shown.length) cards.push(el('p', { class: 'browse-error' }, `Aucun CC affiché ne correspond à « ${browse.query.trim()} ». Essaie « Voir plus ».`));
  if (browse.loading && !browse.items.length) cards.push(...Array.from({ length: 8 }, skeleton));
  if (browse.error) {
    cards.push(el('div', { class: 'browse-error' }, el('p', {}, browse.error),
      el('button', { class: 'btn small', onclick: () => loadBrowse(!browse.items.length) }, 'Réessayer')));
  } else if (!browse.loading && !browse.items.length && !q) {
    cards.push(el('p', { class: 'browse-error' }, browse.order === 'new'
      ? 'Rien de ce genre dans les dernières créations. Essaie « Populaires ».'
      : 'Rien trouvé ici pour l\'instant.'));
  }
  $('#tsrGrid').replaceChildren(...cards);
  const more = $('#btnMore');
  more.hidden = !browse.items.length || browse.done || !!browse.error;
  more.disabled = browse.loading;
  more.textContent = browse.loading ? 'Chargement…' : 'Voir plus';
  $('#browseStatus').textContent = browse.items.length ? `${browse.items.length} CC affichés` : '';
}

// ------------------------------------------------------------- réglages

function renderSettings(d) {
  const list = $('#simsDirs');
  list.replaceChildren(...d.simsDirs.map(s => el('label', {},
    el('input', { type: 'radio', name: 'sims', checked: d.paths && d.paths.simsDir === s.path, onchange: () => run(() => cc.useSimsDir(s.path), 'Dossier du jeu changé.') }),
    el('span', {}, s.name, s === d.simsDirs[0] ? ' (le plus récent)' : '', el('small', {}, s.path)))));
  if (d.paths && !d.simsDirs.some(s => s.path === d.paths.simsDir)) {
    list.prepend(el('label', {}, el('input', { type: 'radio', name: 'sims', checked: true }), el('span', {}, 'Dossier choisi', el('small', {}, d.paths.simsDir))));
  }
  if (!list.children.length) list.append(el('p', { class: 'path' }, 'Aucun dossier trouvé.'));

  $('#dlPath').textContent = d.settings.downloadsDir;
  for (const box of document.querySelectorAll('[data-s]')) box.checked = !!d.settings[box.dataset.s];

  const act = $('#activity');
  act.replaceChildren(...d.activity.slice(0, 20).map(a => el('li', {},
    el('time', {}, new Date(a.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })),
    el('span', { class: a.status === 'error' ? 'error' : '' }, a.message))));
  if (!d.activity.length) act.append(el('li', { class: 'empty-line' }, 'Rien depuis l\'ouverture de l\'app.'));
  $('#version').textContent = `CCloset ${d.version}`;
  renderUpdateLine(d);
}

function updateText(u, version) {
  switch (u && u.status) {
    case 'dev': return 'Mises à jour désactivées en mode développement.';
    case 'checking': return 'Recherche d\'une mise à jour…';
    case 'downloading': return `Téléchargement de la version ${u.version}… ${u.percent || 0} %`;
    case 'ready': return `Version ${u.version} prête : redémarre l'app pour l'installer.`;
    case 'none': return `Tu as la dernière version (${version}).`;
    case 'error': return u.error;
    default: return `Version ${version}.`;
  }
}

function renderUpdateLine(d) {
  const u = d.update;
  const line = $('#updateLine');
  line.textContent = updateText(u, d.version);
  line.classList.toggle('ready', !!u && u.status === 'ready');
  const btn = $('#btnCheckUpdate');
  const ready = u && u.status === 'ready';
  btn.textContent = ready ? 'Redémarrer et installer' : 'Rechercher une mise à jour';
  btn.classList.toggle('primary', !!ready);
  btn.disabled = !u || ['dev', 'checking', 'downloading'].includes(u.status);
}

function openSettings(open) {
  $('#settings').hidden = !open;
  $('#scrim').hidden = !open;
  if (open) { renderSettings(state.data); $('#btnCloseSettings').focus(); }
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
$('#btnCloseSettings').onclick = () => openSettings(false);
$('#scrim').onclick = () => openSettings(false);
$('#btnPickSims').onclick = () => run(cc.pickSimsDir);
$('#btnPickDl').onclick = () => run(cc.pickDownloadsDir);
$('#btnOpenDl').onclick = () => run(cc.openDownloads);
$('#btnCheckUpdate').onclick = () => run(state.data.update && state.data.update.status === 'ready' ? cc.installUpdate : cc.checkUpdate);
$('#btnDiag').onclick = () => run(cc.copyDiagnostic, 'Diagnostic copié : colle-le dans ton message.');
$('#btnLogs').onclick = () => run(cc.openLogs);
for (const box of document.querySelectorAll('[data-s]')) {
  box.onchange = () => run(async () => { await cc.setSettings({ [box.dataset.s]: box.checked }); await refresh(); });
}
$('#search').oninput = e => {
  if (state.view === 'library') { state.query = e.target.value; if (state.data) renderGrid(state.data); }
  else { browse.query = e.target.value; renderTsrGrid(); }
};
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
  if (e.key !== 'Escape') return;
  const search = $('#search');
  if (document.activeElement === search && search.value) { search.value = ''; search.dispatchEvent(new Event('input')); return; }
  if (state.openMenu) closeMenu();
  else if (!$('#settings').hidden) openSettings(false);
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
  if (files.length) run(() => cc.importFiles(files));
});

let refreshTimer = null;
cc.onChange(() => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 80); });
cc.onBusy(b => {
  $('#busy').hidden = !b;
  if (b) $('#busyText').textContent = `Installation de ${b.file}…`;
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

refresh();
if (prefs.get('rcc.view') === 'browse') setView('browse');
