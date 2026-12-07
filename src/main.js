'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, Notification, nativeImage, nativeTheme, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { autoUpdater } = require('electron-updater');
const { pathToFileURL } = require('url');

const { Store } = require('./core/store');
const { findSimsUserDirs, ensureModsDir, layout } = require('./core/paths');
const { DownloadWatcher } = require('./core/watcher');
const { installDownload, setEnabled, itemDir, removeIfEmpty, isRelevant } = require('./core/installer');
const { readModOptions, enableMods, isGameRunning, readGameVersion } = require('./core/options');
const { TsrBrowser } = require('./core/tsr-browse');
const { MtsBrowser, mtsItemId } = require('./core/mts-browse');
const { CurseForgeBrowser, cfSlug } = require('./core/cf-browse');
const { tsrItemId } = require('./core/preview');
const { Logger } = require('./core/log');
const I18N = require('./renderer/i18n');
const FF = require('./core/fiftyfifty');
const { scanUnmanaged, adoptUnits } = require('./core/adopt');
const { scanHealth, groupKey } = require('./core/health');
const { scanMods, fixDepth, insideMods } = require('./core/modscan');
const { findOwnedPacks, packsFromPage, PACKS } = require('./core/packs');
const W = require('./core/watch');
const { entryOf, buildListHtml, parseList, matchInstalled } = require('./core/sharelist');

const tsr = new TsrBrowser();
const mts = new MtsBrowser();
const cf = new CurseForgeBrowser();

// Mode bac à sable pour le développement : dossiers factices, rien de réel n'est touché.
if (process.env.RCC_SANDBOX) {
  const sb = path.resolve(process.env.RCC_SANDBOX);
  app.setPath('userData', path.join(sb, 'userData'));
  app.setPath('documents', path.join(sb, 'Documents'));
  app.setPath('downloads', path.join(sb, 'Downloads'));
  if (process.env.RCC_THEME) nativeTheme.themeSource = process.env.RCC_THEME;
} else {
  // L'app s'appelait « Rangeur CC » : reprendre sa bibliothèque et ses réglages au premier lancement.
  const legacy = path.join(app.getPath('appData'), 'Rangeur CC');
  const current = app.getPath('userData');
  try {
    if (fs.existsSync(path.join(legacy, 'library.json')) && !fs.existsSync(path.join(current, 'library.json'))) {
      fs.cpSync(legacy, current, { recursive: true, force: false, errorOnExist: false });
    }
  } catch { /* au pire, la bibliothèque repart de zéro */ }
}

const log = new Logger(path.join(app.getPath('userData'), 'logs'));
process.on('uncaughtException', err => log.error('Exception non gérée :', err));
process.on('unhandledRejection', err => log.error('Promesse rejetée non gérée :', err));

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const ASSETS = path.join(__dirname, '..', 'assets');
const startHidden = process.argv.includes('--hidden');

let win = null;
let tray = null;
let store;
let watcher = null;
let paths = null;
let quitting = false;
let activity = []; // historique, gardé dans library.json (store.data.activity)
const ACTIVITY_MAX = 300;
let queue = Promise.resolve();
let update = { status: app.isPackaged ? 'idle' : 'dev' };
let t = I18N.create('fr');

// Langue : réglage (auto / fr / en), sinon celle de Windows. RCC_LANG la force en développement.
function applyLanguage() {
  const system = (app.getPreferredSystemLanguages && app.getPreferredSystemLanguages()[0]) || app.getLocale();
  t = I18N.create(process.env.RCC_LANG || I18N.pick(store.settings.language, system));
}

// ---------------------------------------------------------------- état

function cacheDir() { return path.join(app.getPath('userData'), 'previews'); }

function resolvePaths() {
  const s = store.settings;
  let simsDir = s.simsDir && fs.existsSync(s.simsDir) ? s.simsDir : null;
  if (!simsDir) {
    const found = findSimsUserDirs(app.getPath('documents'));
    simsDir = found.length ? found[0].path : null;
  }
  paths = simsDir ? layout(simsDir, t.disabledDir) : null;
  if (paths) ensureModsDir(paths.simsDir);
  log.info('Dossier du jeu :', paths ? paths.simsDir : 'introuvable');
}

function previewUrl(item) {
  if (!item.preview) return null;
  const p = path.join(cacheDir(), item.preview);
  return fs.existsSync(p) ? pathToFileURL(p).href : null;
}

// Taille d'un dossier, calculée une fois puis gardée sur l'élément (tri par taille).
function dirSize(p) {
  let total = 0;
  try {
    const st = fs.statSync(p);
    if (st.isFile()) return st.size;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const f = path.join(p, e.name);
      total += e.isDirectory() ? dirSize(f) : fs.statSync(f).size;
    }
  } catch { /* dossier absent */ }
  return total;
}

function fillSizes() {
  let changed = false;
  for (const it of store.items) {
    if (typeof it.size === 'number' || !it.folder) continue;
    const dir = itemDir(it, paths);
    if (dir && fs.existsSync(dir)) { it.size = dirSize(dir); changed = true; }
  }
  if (changed) store.save();
}

// ---------------------------------------------------------------- patch du jeu
// Après un patch, les mods de script cassent souvent. On retient la version vue
// la dernière fois ; si elle change et qu'il y a des mods de script actifs, on prévient.

function scriptMods() { return store.items.filter(i => i.hasScript && i.enabled); }

function checkPatch() {
  const v = paths && readGameVersion(paths.simsDir);
  if (!v) return null;
  if (!store.data.gameVersion) { store.data.gameVersion = v; store.save(); return null; }
  if (v === store.data.gameVersion) return null;
  // Pas de mod de script actif : rien à craindre (sauf pendant le 50/50, qui en coupe une partie).
  if (!scriptMods().length && !store.data.ff) { store.data.gameVersion = v; store.save(); return null; }
  return { from: store.data.gameVersion, to: v };
}

function notifyPatch() {
  const p = checkPatch();
  if (!p || store.data.patchNotified === p.to) return;
  store.data.patchNotified = p.to;
  store.save();
  log.info('Patch du jeu détecté :', p.from, '->', p.to);
  send('library:changed');
  if (store.settings.notifications && Notification.isSupported()) {
    const n = new Notification({ title: t('notif.patch'), body: t('notif.patchBody', { n: scriptMods().length }), silent: true });
    n.on('click', showWindow);
    n.show();
  }
}

// ---------------------------------------------------------------- assistant 50/50
// La logique est dans core/fiftyfifty.js ; ici on déplace les dossiers pour coller à l'état voulu.

function ffSave(ff) {
  const want = FF.desired(ff);
  for (const [id, on] of Object.entries(want)) {
    const it = store.getItem(id);
    if (!it || it.enabled === on) continue;
    try {
      const folder = setEnabled(it, on, paths);
      Object.assign(it, { enabled: on, folder });
    } catch (err) { log.warn('50/50 : déplacement impossible :', it.name, err.message); }
  }
  store.data.ff = ff;
  store.save();
  markCacheDirty();
  send('library:changed');
}

// Les CC supprimés pendant l'assistant sortent des suspects.
function ffAlive(ff) { return { ...ff, candidates: ff.candidates.filter(id => store.getItem(id)), on: ff.on.filter(id => store.getItem(id)) }; }

function ffState() {
  const ff = store.data.ff;
  if (!ff) return null;
  return {
    step: ff.step,
    total: ff.total,
    left: ff.candidates.length,
    testing: ff.on.length,
    steps: FF.estimate(ff.total),
    culprit: ff.culprit || null
  };
}

// ---------------------------------------------------------------- cache du jeu
// Le jeu garde les vignettes du CC dans localthumbcache.package. Après un ajout ou un retrait de CC,
// le vider évite les vignettes fausses ou le CC qui n'apparaît pas. Le jeu le recrée tout seul.
const CACHE_FILES = ['localthumbcache.package'];
let cacheDirty = false;

function cacheFiles() { return paths ? CACHE_FILES.map(f => path.join(paths.simsDir, f)).filter(f => fs.existsSync(f)) : []; }

async function clearGameCache() {
  if (await isGameRunning()) return false;
  for (const f of cacheFiles()) {
    try { fs.rmSync(f, { force: true }); log.info('Cache du jeu vidé :', path.basename(f)); } catch (err) { log.warn('Cache du jeu :', err.message); return false; }
  }
  cacheDirty = false;
  return true;
}

// Appelé à chaque changement du CC : vide le cache tout de suite si le jeu est fermé, sinon dès qu'il l'est.
function markCacheDirty() {
  if (!store.settings.clearCache) return;
  cacheDirty = true;
  clearGameCache().catch(() => {});
}

// ---------------------------------------------------------------- CC déjà installé (non suivi)
let unmanaged = { at: 0, sig: '', units: [] };

function unmanagedUnits(force = false) {
  if (!paths) return [];
  const sig = store.items.length + ':' + store.items.filter(i => i.enabled).length;
  if (force || sig !== unmanaged.sig || Date.now() - unmanaged.at > 30000) {
    try { unmanaged = { at: Date.now(), sig, units: scanUnmanaged(paths, store.items) }; } catch { unmanaged = { at: Date.now(), sig, units: [] }; }
  }
  return unmanaged.units;
}

// ---------------------------------------------------------------- doublons et conflits
// Analysés en arrière-plan quand la bibliothèque change ; les index des .package restent en cache.
const healthCache = new Map();
let health = null;
let healthSig = '';
let healthTimer = null;
let healthBusy = false;

function librarySig() { return store.items.map(i => i.id + (i.enabled ? '1' : '0') + (i.folder || '')).join('|'); }

function scheduleHealth(delay = 3000) {
  clearTimeout(healthTimer);
  healthTimer = setTimeout(async () => {
    healthTimer = null;
    if (!paths) return;
    if (healthBusy) { scheduleHealth(delay); return; }
    healthBusy = true;
    const sig = librarySig();
    try {
      const r = await scanHealth([...store.items], paths, healthCache);
      r.files = scanMods(paths, store.items);
      const before = JSON.stringify(health);
      health = r;
      healthSig = sig;
      if (JSON.stringify(health) !== before) {
        send('library:changed');
        log.info(`Analyse : ${r.dupes.length} groupe(s) de doublons, ${r.conflicts.length} conflit(s), ${r.files.tooDeep.length} trop profond(s), ${r.files.suspect.length} suspect(s)`);
      }
    } catch (err) {
      log.warn('Analyse des doublons :', err.message);
    } finally {
      healthBusy = false;
    }
  }, delay);
}

function healthState() {
  if (!health) return null;
  if (librarySig() !== healthSig && !healthTimer && !healthBusy) scheduleHealth();
  const ignored = new Set(store.data.healthIgnore || []);
  const live = g => g.ids.every(id => store.getItem(id)) && !ignored.has(groupKey(g.ids));
  return { dupes: health.dupes.filter(live), conflicts: health.conflicts.filter(live), files: health.files || null };
}

// ---------------------------------------------------------------- suivi des sites
// Mises à jour des CC installés et nouveautés des créateurs suivis. Toutes les requêtes passent
// par la même file, espacée par site (3 s pour TSR, 31 s pour Mod The Sims, son Crawl-delay).
const polite = new W.Polite();
let watch = { running: false, done: 0, total: 0 };
let followBusy = false;

const updateIds = () => store.items.filter(W.hasUpdate).map(i => i.id);

function sendWatch() { send('watch', { ...watch }); }

function notifyText(title, body) {
  if (!store.settings.notifications || !Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true });
  n.on('click', showWindow);
  n.show();
}

/** En arrière-plan : quelques CC par passage, chacun au plus une fois par semaine. À la demande : tous. */
async function checkUpdates(manual = false) {
  if (watch.running) return 0;
  const now = Date.now();
  const maxAge = manual ? 6 * 3600e3 : 7 * W.DAY;
  const todo = store.items
    .filter(i => W.siteOf(i.sourceUrl) && now - (i.updCheckedAt || 0) > maxAge)
    .sort((a, b) => (a.updCheckedAt || 0) - (b.updCheckedAt || 0))
    .slice(0, manual ? 5000 : 12);
  if (manual) { store.data.updRunAt = now; store.save(); }
  if (!todo.length) return 0;
  const before = new Set(updateIds());
  watch = { running: true, done: 0, total: todo.length, manual };
  sendWatch();
  let fails = 0;
  for (const it of todo) {
    if (store.getItem(it.id)) {
      try {
        const at = await W.fetchUpdatedAt(it.sourceUrl, polite);
        store.updateItem(it.id, { siteUpdatedAt: at || undefined, updCheckedAt: Date.now() });
        fails = 0;
      } catch (err) {
        if (err.status === 404 || err.status === 410) store.updateItem(it.id, { updCheckedAt: Date.now() });
        else if (++fails >= 4) { log.warn('Mises à jour du CC : arrêt après plusieurs échecs :', err.message); break; }
      }
    }
    watch.done++;
    sendWatch();
  }
  watch = { running: false, done: 0, total: 0 };
  sendWatch();
  const fresh = updateIds().filter(id => !before.has(id));
  if (fresh.length) {
    log.info(`Mises à jour du CC : ${fresh.length} nouvelle(s)`);
    notifyText(t('notif.updates', { n: fresh.length }), fresh.map(id => store.getItem(id).name).slice(0, 3).join(', '));
  }
  send('library:changed');
  return fresh.length;
}

async function checkFollows(force = false) {
  if (followBusy) return 0;
  followBusy = true;
  let added = 0;
  const who = [];
  try {
    for (const f of store.data.follows || []) {
      if (!force && Date.now() - (f.checkedAt || 0) < 6 * 3600e3) continue;
      try {
        const fresh = W.freshItems(f, await W.fetchCreatorItems(f, polite));
        if (fresh.length) { f.fresh = [...fresh, ...(f.fresh || [])].slice(0, 40); added += fresh.length; who.push(f.name); }
        f.checkedAt = Date.now();
        f.error = null;
      } catch (err) {
        f.error = err.code === 'SITE_MAINTENANCE' ? 'maintenance' : 'failed';
        log.warn('Créateur suivi :', f.name, err.message);
      }
      store.save();
    }
  } finally {
    followBusy = false;
  }
  if (added) {
    notifyText(t('notif.creators', { n: added }), who.slice(0, 3).join(', '));
    send('library:changed');
  }
  return added;
}

function followsState() {
  return (store.data.follows || []).map(f => ({
    key: f.key, site: f.site, name: f.name, fresh: f.fresh || [], checkedAt: f.checkedAt || null, error: f.error || null
  }));
}

// ---------------------------------------------------------------- packs du jeu
let ownedPacks = null;

// CC rangés avant la 2.0 : on va lire une fois sur leur page les packs qu'ils demandent.
async function backfillPacks() {
  const todo = store.items.filter(i => i.packs === undefined && /thesimsresource\.com|modthesims\.info/i.test(i.sourceUrl || ''));
  let fails = 0;
  for (const it of todo) {
    if (fails >= 3) break;
    await new Promise(r => setTimeout(r, 2000));
    if (!store.getItem(it.id)) continue;
    try {
      const res = await fetch(it.sourceUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(String(res.status));
      const packs = packsFromPage(await res.text(), res.url || it.sourceUrl);
      store.updateItem(it.id, { packs: packs || [] });
      fails = 0;
      if (packs && packs.length) send('library:changed');
    } catch (err) {
      fails++;
      log.warn('Packs requis :', it.name, err.message);
    }
  }
}

function patchOffState() {
  const po = store.data.patchOff;
  if (!po) return null;
  const ids = po.ids.filter(id => { const it = store.getItem(id); return it && !it.enabled; });
  if (!ids.length) { delete store.data.patchOff; store.save(); return null; }
  return { version: po.version, at: po.at, ids };
}

async function getState() {
  const options = paths ? readModOptions(paths.optionsIni) : null;
  if (paths) fillSizes();
  return {
    version: app.getVersion(),
    lang: t.lang,
    settings: { ...store.settings, downloadsIsDefault: path.resolve(store.settings.downloadsDir) === path.resolve(app.getPath('downloads')) },
    paths,
    simsDirs: findSimsUserDirs(app.getPath('documents')),
    items: store.items.map(i => ({ ...i, previewUrl: previewUrl(i), hashes: undefined })),
    activity,
    onboarding: !store.data.onboarded,
    shot: !!process.env.RCC_SHOT,
    fiftyFifty: ffState(),
    unmanaged: unmanagedUnits().length,
    hasGameCache: cacheFiles().length > 0,
    patch: checkPatch(),
    patchOff: patchOffState(),
    health: healthState(),
    updates: updateIds(),
    updRunAt: store.data.updRunAt || null,
    watch,
    follows: followsState(),
    ownedPacks: ownedPacks ? ownedPacks.codes : null,
    packNames: Object.fromEntries(PACKS.map(p => [p.code, p.name])),
    modOptions: options,
    update,
    gameRunning: await isGameRunning(),
    waitingDownloads: countWaitingDownloads()
  };
}

function countWaitingDownloads() {
  try {
    return fs.readdirSync(store.settings.downloadsDir).filter(isRelevant).length;
  } catch { return 0; }
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// entry : { status, key, vars, itemId? }. Le texte est gardé en clé + variables pour
// s'afficher dans la langue courante ; message sert au journal, au diagnostic et aux notifications.
function pushActivity(entry) {
  const message = t(entry.key, entry.vars);
  log[entry.status === 'error' ? 'error' : 'info'](`[${entry.status}]`, message);
  activity.unshift({ ...entry, message, at: Date.now() });
  activity.length = Math.min(activity.length, ACTIVITY_MAX);
  store.save();
  send('activity', activity[0]);
  send('library:changed');
}

// ---------------------------------------------------------------- installation

function enqueue(file, origin) {
  queue = queue.then(() => processFile(file, origin)).catch(() => {});
  return queue;
}

async function processFile(file, origin) {
  if (!paths) {
    pushActivity({ status: 'error', key: 'act.noSims' });
    return;
  }
  send('busy', { file: path.basename(file) });
  log.info(`Traitement (${origin}) :`, path.basename(file));
  try {
    const res = await installDownload(file, {
      paths,
      store,
      cacheDir: cacheDir(),
      settings: store.settings,
      trash: p => shell.trashItem(p).catch(() => {}),
      label: t.label
    });
    if (res.status === 'ignored' && origin !== 'manual') return;
    pushActivity({ status: res.status, ...activityText(res), itemId: res.item && res.item.id });
    if (res.status === 'installed') {
      notifyInstalled(res.item);
      markCacheDirty();
      const src = W.siteOf(res.item.sourceUrl);
      if (src) {
        for (const old of store.items) {
          const o = old.id !== res.item.id && W.siteOf(old.sourceUrl);
          if (o && o.site === src.site && o.id === src.id && old.siteUpdatedAt) store.updateItem(old.id, { updSeen: old.siteUpdatedAt });
        }
      }
    }
    return res;
  } catch (err) {
    log.error(err);
    pushActivity({ status: 'error', key: 'act.failed', vars: { f: path.basename(file), e: err.message } });
  } finally {
    store.data.lastScanAt = Date.now();
    store.save();
    send('busy', null);
  }
}

function activityText(res) {
  const n = res.item ? res.item.name : res.file;
  if (res.status === 'installed') return { key: 'act.installed', vars: { n } };
  if (res.status === 'duplicate') return { key: 'act.duplicate', vars: { n } };
  if (res.status === 'ignored') return res.reason === 'type' ? { key: 'act.ignoredType' } : { key: 'act.ignored', vars: { f: res.file } };
  return { key: 'act.failed', vars: { f: res.file, e: res.message } };
}

async function notifyInstalled(item) {
  if (!store.settings.notifications || !Notification.isSupported()) return;
  const running = await isGameRunning();
  const icon = item.preview ? nativeImage.createFromPath(path.join(cacheDir(), item.preview)) : undefined;
  const n = new Notification({
    title: t('notif.installed'),
    body: item.name + (running ? '\n' + t('notif.nextLaunch') : ''),
    icon: icon && !icon.isEmpty() ? icon.resize({ width: 96 }) : undefined,
    silent: true
  });
  n.on('click', showWindow);
  n.show();
}

function startWatcher() {
  if (watcher) watcher.stop();
  const dir = store.settings.downloadsDir;
  if (!dir || !fs.existsSync(dir)) return;
  watcher = new DownloadWatcher(dir);
  watcher.on('file', f => enqueue(f, 'watch'));
  watcher.on('error', err => { log.warn('Surveillance interrompue, relance dans 5 s :', err && err.message); setTimeout(startWatcher, 5000); });
  watcher.start();
  log.info('Surveille :', dir);
  if (store.data.lastScanAt) watcher.scanSince(store.data.lastScanAt - 5000);
}

// ---------------------------------------------------------------- fenêtre + tray

// Barre de titre intégrée : la barre d'app de la page occupe le haut de la fenêtre,
// Windows dessine seulement les boutons réduire / agrandir / fermer, aux couleurs du thème.
const TITLEBAR_H = 48;
function titleBarColors() {
  return nativeTheme.shouldUseDarkColors
    ? { color: '#0e0c10', symbolColor: '#c9bfcc', height: TITLEBAR_H }
    : { color: '#f3eef2', symbolColor: '#4a3f50', height: TITLEBAR_H };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 860,
    minHeight: 560,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#121014' : '#faf8fa',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarColors(),
    title: 'CCloset',
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  const onTheme = () => { if (win && !win.isDestroyed()) win.setTitleBarOverlay(titleBarColors()); };
  nativeTheme.on('updated', onTheme);
  win.on('closed', () => nativeTheme.off('updated', onTheme));
  if (process.env.RCC_SHOT) {
    // Capture d'écran automatique (développement)
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.RCC_SHOT_JS) {
        try { await win.webContents.executeJavaScript(process.env.RCC_SHOT_JS); } catch (err) { log.warn('Capture, script :', err.message); }
      }
      await new Promise(r => setTimeout(r, 600));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.RCC_SHOT, img.toPNG());
    }, Number(process.env.RCC_SHOT_DELAY || 2500)));
  }
  win.on('close', e => {
    if (!quitting && store.settings.keepInTray) {
      e.preventDefault();
      win.hide();
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
}

function showWindow() {
  if (!win || win.isDestroyed()) createWindow();
  win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
  refreshTrayMenu();
  tray.on('click', showWindow);
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setToolTip(t('tray.tip'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('tray.open'), click: showWindow },
    { label: t('tools.mods'), click: () => paths && shell.openPath(paths.modsDir) },
    ...(update.status === 'ready' ? [{ type: 'separator' }, { label: t('tray.install', { v: update.version }), click: installUpdate }] : []),
    { type: 'separator' },
    { label: t('tray.quit'), click: () => { quitting = true; app.quit(); } }
  ]));
}

// ---------------------------------------------------------------- mises à jour (releases GitHub)

const UPDATE_EVERY = 6 * 3600 * 1000;

function setUpdate(patch) {
  update = { ...update, ...patch };
  send('update', update);
}

function initUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => setUpdate({ status: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => setUpdate({ status: 'none', checkedAt: Date.now() }));
  autoUpdater.on('update-available', i => setUpdate({ status: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('download-progress', p => setUpdate({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', i => {
    setUpdate({ status: 'ready', version: i.version });
    refreshTrayMenu();
    if (store.settings.notifications && Notification.isSupported()) {
      const n = new Notification({ title: t('notif.updReady'), body: t('notif.updBody', { v: i.version }), silent: true });
      n.on('click', showWindow);
      n.show();
    }
  });
  autoUpdater.on('error', err => {
    log.warn('Mise à jour impossible :', err && err.message);
    if (update.status !== 'ready') setUpdate({ status: 'error', error: 'connection' });
  });
  checkForUpdates();
  setInterval(checkForUpdates, UPDATE_EVERY);
}

function checkForUpdates() {
  if (!app.isPackaged || update.status === 'downloading' || update.status === 'ready') return;
  autoUpdater.checkForUpdates().catch(() => { /* déjà journalisé par l'événement error */ });
}

function installUpdate() {
  if (update.status !== 'ready') return;
  log.info('Installation de la mise à jour', update.version);
  quitting = true;
  if (store) { store.data.lastScanAt = Date.now(); store.save(); }
  autoUpdater.quitAndInstall(true, true);
}

// ---------------------------------------------------------------- diagnostic

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Retire le nom d'utilisateur Windows des chemins avant de copier le diagnostic.
function anonymize(text) {
  const home = os.homedir();
  let out = text.replace(new RegExp(escapeRe(home), 'gi'), '%USERPROFILE%');
  const user = path.basename(home);
  if (user.length > 2) out = out.replace(new RegExp(`\\b${escapeRe(user)}\\b`, 'gi'), '<utilisateur>');
  return out;
}

async function diagnostic() {
  const o = paths ? readModOptions(paths.optionsIni) : null;
  const yes = v => (v ? 'oui' : 'non');
  const items = store.items;
  const lines = [
    `CCloset ${app.getVersion()} (Electron ${process.versions.electron}, Windows ${os.release()} ${process.arch})`,
    `Date : ${new Date().toLocaleString('fr-FR')}`,
    `Mise à jour : ${update.status}${update.version ? ' ' + update.version : ''}${update.error ? ' (' + update.error + ')' : ''}`,
    `Dossier du jeu : ${paths ? paths.simsDir : 'introuvable'}`,
    `Dossiers du jeu trouvés : ${findSimsUserDirs(app.getPath('documents')).map(d => d.path).join(' | ') || 'aucun'}`,
    `Dossier surveillé : ${store.settings.downloadsDir} (existe : ${yes(fs.existsSync(store.settings.downloadsDir))})`,
    `Options du jeu : ${o ? `CC ${o.modsEnabled ? 'activé' : 'désactivé'}, scripts ${o.scriptModsEnabled ? 'activés' : 'désactivés'}` : 'Options.ini illisible'}`,
    `Jeu lancé : ${yes(await isGameRunning())}`,
    `CC : ${items.length} (${items.filter(i => !i.enabled).length} désactivés, ${items.filter(i => i.hasScript).length} avec script)`,
    `Réglages : ${['sortByCategory', 'removeAfterInstall', 'notifications', 'openAtLogin', 'keepInTray'].map(k => `${k}=${yes(store.settings[k])}`).join(', ')}`,
    '',
    '--- Activité récente',
    ...activity.slice(0, 15).map(a => `${new Date(a.at).toLocaleTimeString('fr-FR')} [${a.status}] ${a.message}`),
    '',
    '--- Journal',
    log.tail(150)
  ];
  return anonymize(lines.join('\n'));
}

function applyLoginItem() {
  if (!app.isPackaged || process.env.RCC_SANDBOX) return;
  app.setLoginItemSettings({ openAtLogin: !!store.settings.openAtLogin, args: ['--hidden'] });
}

// ---------------------------------------------------------------- IPC

function findItem(id) {
  const it = store.getItem(id);
  if (!it) throw new Error(t('err.notFound'));
  return it;
}

ipcMain.handle('state:get', () => getState());

ipcMain.handle('item:toggle', (_e, id) => {
  const it = findItem(id);
  const folder = setEnabled(it, !it.enabled, paths);
  store.updateItem(id, { enabled: !it.enabled, folder });
  markCacheDirty();
  send('library:changed');
});

// Supprimer (menu de la carte) et Annuler (historique) : les fichiers vont dans la corbeille.
async function trashCC(id, key) {
  const it = findItem(id);
  const dir = itemDir(it, paths);
  if (dir && fs.existsSync(dir)) {
    await shell.trashItem(dir);
    removeIfEmpty(path.dirname(dir), it.enabled ? paths.modsDir : paths.disabledDir);
  }
  for (const tf of it.trayFiles || []) {
    const p = path.join(paths.trayDir, tf);
    if (fs.existsSync(p)) await shell.trashItem(p).catch(() => {});
  }
  if (it.preview) fs.rmSync(path.join(cacheDir(), it.preview), { force: true });
  store.removeItem(id);
  markCacheDirty();
  pushActivity({ status: 'deleted', key, vars: { n: it.name } });
}

ipcMain.handle('item:delete', (_e, id) => trashCC(id, 'act.deleted'));
ipcMain.handle('item:undo', (_e, id) => trashCC(id, 'act.undone'));

// Actions groupées (mode sélection de la bibliothèque)
const idList = ids => (Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string');

ipcMain.handle('items:setEnabled', (_e, ids, enabled) => {
  let n = 0;
  for (const id of idList(ids)) {
    const it = store.getItem(id);
    if (!it || it.enabled === !!enabled) continue;
    try {
      const folder = setEnabled(it, !!enabled, paths);
      Object.assign(it, { enabled: !!enabled, folder });
      n++;
    } catch (err) { log.warn('Activation impossible :', it.name, err.message); }
  }
  store.save();
  if (n) markCacheDirty();
  send('library:changed');
  return n;
});

ipcMain.handle('items:delete', async (_e, ids) => {
  let n = 0;
  for (const id of idList(ids)) {
    if (!store.getItem(id)) continue;
    await trashCC(id, 'act.deleted');
    n++;
  }
  return n;
});

ipcMain.handle('ff:start', async () => {
  if (store.data.ff) return;
  if (await isGameRunning()) throw new Error(t('err.closeGame'));
  if (store.items.filter(i => i.enabled && i.folder).length < 2) throw new Error(t('err.ffFew'));
  const ff = FF.start(store.items);
  log.info('Assistant 50/50 :', ff.total, 'CC suspects');
  ffSave(ff);
});

ipcMain.handle('ff:answer', async (_e, stillBroken) => {
  const ff = store.data.ff;
  if (!ff || ff.culprit) return;
  if (await isGameRunning()) throw new Error(t('err.closeGame'));
  const nextFF = FF.answer(ffAlive(ff), !!stillBroken);
  if (nextFF.culprit) log.info('Assistant 50/50 : coupable trouvé en', nextFF.step, 'essais');
  ffSave(nextFF);
});

// cancel : tout revient comme avant ; keepOff : le coupable reste désactivé ; delete : à la corbeille.
ipcMain.handle('ff:end', async (_e, action) => {
  const ff = store.data.ff;
  if (!ff) return;
  if (await isGameRunning()) throw new Error(t('err.closeGame'));
  const culprit = ff.culprit;
  ffSave(FF.finish(ff, action));
  delete store.data.ff;
  store.save();
  if (action === 'delete' && culprit && store.getItem(culprit)) await trashCC(culprit, 'act.deleted');
  else send('library:changed');
});

ipcMain.handle('patch:ack', (_e, ids) => {
  const v = paths && readGameVersion(paths.simsDir);
  if (v) store.data.gameVersion = v;
  // Mods de script coupés à cause du patch : on les garde en tête pour proposer de les réactiver.
  if (Array.isArray(ids) && ids.length) store.data.patchOff = { version: v || null, at: Date.now(), ids: ids.map(String) };
  store.save();
  send('library:changed');
});

ipcMain.handle('patch:forget', () => {
  delete store.data.patchOff;
  store.save();
  send('library:changed');
});

ipcMain.handle('health:ignore', (_e, ids) => {
  const list = new Set(store.data.healthIgnore || []);
  list.add(groupKey(ids));
  store.data.healthIgnore = [...list].slice(-500);
  store.save();
  send('library:changed');
});

// Garder un CC d'un groupe de doublons : les autres vont à la corbeille.
ipcMain.handle('health:keep', async (_e, ids, keepId) => {
  let n = 0;
  for (const id of ids) {
    if (id === keepId || !store.getItem(id)) continue;
    await trashCC(id, 'act.deleted');
    n++;
  }
  return n;
});

// Dossier Mods : fichiers trop profonds, suspects, taille. Revu à l'ouverture d'Entretien.
ipcMain.handle('mods:rescan', () => scheduleHealth(300));

ipcMain.handle('mods:fixDepth', (_e, rels) => {
  const r = fixDepth(paths, store.items, Array.isArray(rels) ? rels.map(String) : []);
  for (const f of r.folders) store.updateItem(f.id, { folder: f.folder });
  if (r.moved) markCacheDirty();
  log.info(`Fichiers trop profonds remontés : ${r.moved}`);
  scheduleHealth(200);
  send('library:changed');
  return r.moved;
});

ipcMain.handle('mods:trash', async (_e, rel) => {
  const full = insideMods(paths, rel);
  if (!full) throw new Error(t('err.notFound'));
  await shell.trashItem(full);
  scheduleHealth(200);
});

// Archive oubliée dans Mods : installée comme un téléchargement, puis mise à la corbeille.
ipcMain.handle('mods:install', async (_e, rel) => {
  const full = insideMods(paths, rel);
  if (!full) throw new Error(t('err.notFound'));
  const res = await processFile(full, 'manual');
  if (res && (res.status === 'installed' || res.status === 'duplicate') && fs.existsSync(full)) await shell.trashItem(full).catch(() => {});
  scheduleHealth(300);
  return res ? res.status : 'failed';
});

ipcMain.handle('mods:show', (_e, rel) => {
  const full = insideMods(paths, rel);
  if (full) shell.showItemInFolder(full);
});

ipcMain.handle('onboarding:done', () => {
  store.data.onboarded = true;
  store.save();
});

ipcMain.handle('item:openFolder', (_e, id) => {
  const it = findItem(id);
  const dir = itemDir(it, paths);
  if (!dir) return;
  if (it.single) shell.showItemInFolder(dir);
  else shell.openPath(dir);
});

ipcMain.handle('cache:clear', async () => {
  if (await isGameRunning()) throw new Error(t('err.closeGame'));
  const had = cacheFiles().length;
  await clearGameCache();
  return had;
});

// Reprendre le CC déjà installé. sort : le ranger par catégorie (jeu fermé), sinon le laisser en place.
let adopting = false;
ipcMain.handle('adopt:run', async (_e, opts) => {
  if (adopting) return null;
  const sort = !!(opts && opts.sort);
  if (sort && await isGameRunning()) throw new Error(t('err.closeGame'));
  const units = unmanagedUnits(true);
  if (!units.length) return { added: 0, skipped: 0, moved: 0, failed: 0 };
  adopting = true;
  log.info(`Reprise du CC existant : ${units.length} CC (${sort ? 'rangés' : 'laissés en place'})`);
  try {
    const res = await adoptUnits(units, {
      paths, store, cacheDir: cacheDir(), sort, label: t.label,
      onProgress: (done, total) => send('busy', { text: t('adopt.progress', { done, total }) })
    });
    log.info('Reprise terminée :', JSON.stringify(res));
    unmanaged.at = 0;
    if (res.moved) markCacheDirty();
    pushActivity({ status: 'installed', key: 'act.adopted', vars: { n: res.added } });
    return res;
  } finally {
    adopting = false;
    send('busy', null);
  }
});

ipcMain.handle('item:openSource', (_e, id) => {
  const it = findItem(id);
  const url = it.sourceUrl;
  if (url && /^https?:\/\//i.test(url)) shell.openExternal(url);
  // Pas de page connue (CC repris ou glissé à la main) : une recherche web sur son nom.
  else shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(`"${it.name}" sims 4 ${it.hasScript ? 'mod' : 'cc'}`));
});

// Onglet « Trouver du CC » : trois sites, mêmes rayons.
const BROWSERS = { tsr, mts, cf };
const SITE_URL = {
  tsr: /^https:\/\/www\.thesimsresource\.com\//i,
  mts: /^https:\/\/modthesims\.info\//i,
  cf: /^https:\/\/(www\.)?curseforge\.com\//i
};
const pickSource = s => (s === 'mts' || (s === 'cf' && cf.available) ? s : 'tsr');

// Ce qui est déjà installé, reconnu par l'identifiant de la fiche d'origine.
function installedKeys() {
  const keys = new Set();
  for (const i of store.items) {
    const tsrId = tsrItemId(i.sourceUrl);
    if (tsrId) keys.add('tsr:' + tsrId);
    const mtsId = mtsItemId(i.sourceUrl);
    if (mtsId) keys.add('mts:' + mtsId);
    const slug = cfSlug(i.sourceUrl);
    if (slug) keys.add('cf:' + slug);
  }
  return keys;
}

ipcMain.handle('browse:sources', () => ['tsr', 'mts', ...(cf.available ? ['cf'] : [])]);

ipcMain.handle('tsr:tree', async (_e, source) => {
  const src = pickSource(source);
  return src === 'tsr' ? TsrBrowser.tree() : src === 'mts' ? MtsBrowser.tree() : cf.tree();
});

ipcMain.handle('tsr:more', async (_e, q) => {
  const src = pickSource(q.source);
  let res;
  try {
    res = await BROWSERS[src].more({ category: String(q.category), sub: q.sub ? String(q.sub) : null, order: q.order === 'popular' ? 'popular' : 'new', reset: !!q.reset });
  } catch (err) {
    log.warn(`Trouver du CC (${src}) :`, q.category, q.sub || '', err && err.message);
    throw err;
  }
  const installed = installedKeys();
  const keyOf = i => src === 'cf' ? 'cf:' + (cfSlug(i.url) || '') : `${src}:${i.id}`;
  return { ...res, items: res.items.map(i => ({ ...i, source: src, installed: installed.has(keyOf(i)) })) };
});

ipcMain.handle('tsr:open', (_e, url) => {
  if (Object.values(SITE_URL).some(re => re.test(String(url)))) shell.openExternal(url);
});

// Mises à jour du CC, créateurs suivis, listes partagées
ipcMain.handle('watch:check', () => checkUpdates(true));
ipcMain.handle('watch:seen', (_e, id) => {
  const it = findItem(id);
  store.updateItem(id, { updSeen: it.siteUpdatedAt || Date.now() });
  send('library:changed');
});

ipcMain.handle('follow:add', async (_e, q) => {
  let url = typeof q === 'string' ? q.trim() : null;
  let hint = null;
  if (q && q.itemId) { const it = findItem(q.itemId); url = it.sourceUrl; hint = it.creator; }
  if (!url || !/^https?:\/\//i.test(url)) throw new Error(t('err.creatorUrl'));
  let c;
  try { c = await W.resolveCreator(url, polite, hint); } catch (err) {
    throw new Error(err.code === 'SITE_MAINTENANCE' ? t('err.siteDown') : t('err.creatorNotFound'));
  }
  if (!c) throw new Error(t('err.creatorNotFound'));
  const key = W.creatorKey(c);
  const list = store.data.follows || (store.data.follows = []);
  if (list.some(f => f.key === key)) return c.name;
  const f = { key, site: c.site, kind: c.kind, id: c.id, name: c.name, addedAt: Date.now(), checkedAt: Date.now(), seen: [], fresh: [] };
  W.freshItems(f, c.items);
  list.push(f);
  store.save();
  log.info('Créateur suivi :', c.name, `(${c.site})`);
  send('library:changed');
  return c.name;
});
ipcMain.handle('follow:remove', (_e, key) => {
  store.data.follows = (store.data.follows || []).filter(f => f.key !== key);
  store.save();
  send('library:changed');
});
ipcMain.handle('follow:clear', (_e, key) => {
  for (const f of store.data.follows || []) if (!key || f.key === key) f.fresh = [];
  store.save();
  send('library:changed');
});
ipcMain.handle('follow:check', () => checkFollows(true));
ipcMain.handle('follow:open', (_e, key) => {
  const f = (store.data.follows || []).find(x => x.key === key);
  if (f) shell.openExternal(W.pageUrl(f));
});

ipcMain.handle('list:export', async (_e, ids) => {
  const items = (Array.isArray(ids) ? ids : []).map(id => store.getItem(id)).filter(Boolean);
  if (!items.length) return null;
  const day = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(win, {
    title: t('dlg.share'),
    defaultPath: path.join(app.getPath('documents'), `${t('share.file')} ${day}.html`),
    filters: [{ name: 'HTML', extensions: ['html'] }]
  });
  if (r.canceled || !r.filePath) return null;
  const entries = items.map(it => {
    const e = entryOf(it, t.label);
    if (it.preview) {
      const img = nativeImage.createFromPath(path.join(cacheDir(), it.preview));
      if (!img.isEmpty()) e.thumb = 'data:image/jpeg;base64,' + img.resize({ width: 104 }).toJPEG(72).toString('base64');
    }
    return e;
  });
  const names = Object.fromEntries(PACKS.map(p => [p.code, p.name]));
  fs.writeFileSync(r.filePath, buildListHtml(entries, { t, lang: t.lang, title: t('share.title', { n: entries.length }), packName: c => names[c] || c }));
  log.info(`Liste partagée : ${entries.length} CC`);
  shell.showItemInFolder(r.filePath);
  return path.basename(r.filePath);
});

ipcMain.handle('list:open', async (_e, file) => {
  if (!file) {
    const r = await dialog.showOpenDialog(win, { title: t('dlg.openList'), properties: ['openFile'], filters: [{ name: 'CCloset', extensions: ['html', 'htm', 'json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    file = r.filePaths[0];
  }
  if (typeof file !== 'string' || !fs.existsSync(file) || fs.statSync(file).size > 30e6) throw new Error(t('err.notList'));
  const list = parseList(fs.readFileSync(file, 'utf8'));
  if (!list) throw new Error(t('err.notList'));
  const ids = matchInstalled(list.items, store.items);
  return { name: path.basename(file).replace(/\.(html?|json)$/i, ''), at: list.at, items: list.items.map((e, i) => ({ ...e, installedId: ids[i] })) };
});

ipcMain.handle('list:openPages', async (_e, urls) => {
  const list = (Array.isArray(urls) ? urls : []).filter(u => /^https?:\/\//i.test(String(u))).slice(0, 60);
  for (const u of list) { shell.openExternal(u); await new Promise(r => setTimeout(r, 350)); }
  return list.length;
});

ipcMain.handle('update:check', () => checkForUpdates());
ipcMain.handle('update:install', () => installUpdate());
ipcMain.handle('diag:copy', async () => { clipboard.writeText(await diagnostic()); });
ipcMain.handle('diag:openLogs', () => shell.openPath(log.dir));

ipcMain.handle('open:mods', () => paths && shell.openPath(paths.modsDir));
ipcMain.handle('open:downloads', () => shell.openPath(store.settings.downloadsDir));
ipcMain.handle('open:tsr', () => shell.openExternal('https://www.thesimsresource.com/downloads/browse/category/sims4/'));

ipcMain.handle('settings:set', (_e, patch) => {
  const allowed = ['removeAfterInstall', 'notifications', 'openAtLogin', 'keepInTray', 'sortByCategory', 'clearCache'];
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)).map(([k, v]) => [k, !!v]));
  if (['auto', 'fr', 'en'].includes(patch.language)) clean.language = patch.language;
  store.setSettings(clean);
  applyLoginItem();
  if ('language' in clean) {
    applyLanguage();
    resolvePaths();
    refreshTrayMenu();
    send('library:changed');
  }
});

ipcMain.handle('settings:useSimsDir', (_e, dir) => {
  if (!findSimsUserDirs(app.getPath('documents')).some(d => d.path === dir)) throw new Error(t('err.unknownDir'));
  store.setSettings({ simsDir: dir });
  resolvePaths();
  send('library:changed');
});

ipcMain.handle('settings:pickSimsDir', async () => {
  const r = await dialog.showOpenDialog(win, { title: t('dlg.sims'), properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  store.setSettings({ simsDir: r.filePaths[0] });
  resolvePaths();
  send('library:changed');
});

ipcMain.handle('settings:pickDownloadsDir', async () => {
  const r = await dialog.showOpenDialog(win, { title: t('dlg.downloads'), properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  store.setSettings({ downloadsDir: r.filePaths[0] });
  startWatcher();
  send('library:changed');
});

ipcMain.handle('mods:enableInGame', async () => {
  if (await isGameRunning()) throw new Error(t('err.closeGame'));
  enableMods(paths.optionsIni);
  send('library:changed');
});

ipcMain.handle('import:files', async (_e, files) => {
  const list = (Array.isArray(files) ? files : []).filter(f => typeof f === 'string' && fs.existsSync(f));
  for (const f of list) enqueue(f, 'manual');
  await queue;
  return list.length;
});

ipcMain.handle('downloads:processExisting', async () => {
  const dir = store.settings.downloadsDir;
  const files = fs.readdirSync(dir).filter(isRelevant).map(n => path.join(dir, n));
  for (const f of files) enqueue(f, 'bulk');
  await queue;
  return files.length;
});

// ---------------------------------------------------------------- démarrage

app.on('second-instance', showWindow);

app.whenReady().then(() => {
  store = new Store(path.join(app.getPath('userData'), 'library.json'), {
    simsDir: null,
    downloadsDir: app.getPath('downloads'),
    removeAfterInstall: true,
    sortByCategory: true,
    notifications: true,
    openAtLogin: true,
    keepInTray: true,
    clearCache: true,
    language: 'auto'
  });
  applyLanguage();
  const firstRun = !store.data.lastScanAt;
  if (firstRun) store.data.lastScanAt = Date.now();
  // Écran de premier lancement : seulement pour une vraie première installation.
  if (store.data.onboarded === undefined) store.data.onboarded = !firstRun;
  activity = store.data.activity = Array.isArray(store.data.activity) ? store.data.activity : [];
  store.save();
  app.setAppUserModelId('fr.rangeurcc.app');
  log.info(`Démarrage de CCloset ${app.getVersion()}${startHidden ? ' (en arrière-plan)' : ''}`);
  resolvePaths();
  applyLoginItem();
  createTray();
  createWindow();
  startWatcher();
  initUpdater();
  notifyPatch();
  setInterval(notifyPatch, 3600 * 1000);
  // Cache à vider pendant que le jeu tournait : on réessaie chaque minute.
  setInterval(() => { if (cacheDirty) clearGameCache().catch(() => {}); }, 60000);
  scheduleHealth(4000);
  findOwnedPacks().then(r => {
    ownedPacks = r;
    if (r) { log.info(`Jeu trouvé : ${r.dir} (${r.codes.length} pack(s))`); send('library:changed'); }
  }).catch(() => {});
  setTimeout(() => backfillPacks().catch(() => {}), 20000);
  setTimeout(() => checkFollows().catch(() => {}), 60000);
  setTimeout(() => checkUpdates().catch(() => {}), 120000);
  setInterval(() => { checkFollows().catch(() => {}); checkUpdates().catch(() => {}); }, 30 * 60000);
  setInterval(() => { store.data.lastScanAt = Date.now(); store.save(); }, 60000);
});

app.on('before-quit', () => {
  quitting = true;
  if (store) { store.data.lastScanAt = Date.now(); store.save(); }
});
app.on('window-all-closed', () => {
  if (!store || !store.settings.keepInTray) app.quit();
});
