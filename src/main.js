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
const { readModOptions, enableMods, isGameRunning } = require('./core/options');
const { TsrBrowser } = require('./core/tsr-browse');
const { tsrItemId } = require('./core/preview');
const { Logger } = require('./core/log');

const tsr = new TsrBrowser();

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
const activity = [];
let queue = Promise.resolve();
let update = { status: app.isPackaged ? 'idle' : 'dev' };

// ---------------------------------------------------------------- état

function cacheDir() { return path.join(app.getPath('userData'), 'previews'); }

function resolvePaths() {
  const s = store.settings;
  let simsDir = s.simsDir && fs.existsSync(s.simsDir) ? s.simsDir : null;
  if (!simsDir) {
    const found = findSimsUserDirs(app.getPath('documents'));
    simsDir = found.length ? found[0].path : null;
  }
  paths = simsDir ? layout(simsDir) : null;
  if (paths) ensureModsDir(paths.simsDir);
  log.info('Dossier du jeu :', paths ? paths.simsDir : 'introuvable');
}

function previewUrl(item) {
  if (!item.preview) return null;
  const p = path.join(cacheDir(), item.preview);
  return fs.existsSync(p) ? pathToFileURL(p).href : null;
}

async function getState() {
  const options = paths ? readModOptions(paths.optionsIni) : null;
  return {
    version: app.getVersion(),
    settings: { ...store.settings, downloadsIsDefault: path.resolve(store.settings.downloadsDir) === path.resolve(app.getPath('downloads')) },
    paths,
    simsDirs: findSimsUserDirs(app.getPath('documents')),
    items: store.items.map(i => ({ ...i, previewUrl: previewUrl(i), hashes: undefined })),
    activity,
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

function pushActivity(entry) {
  log[entry.status === 'error' ? 'error' : 'info'](`[${entry.status}]`, entry.message);
  activity.unshift({ ...entry, at: Date.now() });
  activity.length = Math.min(activity.length, 40);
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
    pushActivity({ status: 'error', message: 'Dossier des Sims 4 introuvable : choisis-le dans les réglages.' });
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
      trash: p => shell.trashItem(p).catch(() => {})
    });
    if (res.status === 'ignored' && origin !== 'manual') return;
    pushActivity({ status: res.status, message: res.message, itemId: res.item && res.item.id });
    if (res.status === 'installed') notifyInstalled(res.item);
  } catch (err) {
    log.error(err);
    pushActivity({ status: 'error', message: `Échec pour ${path.basename(file)} : ${err.message}` });
  } finally {
    store.data.lastScanAt = Date.now();
    store.save();
    send('busy', null);
  }
}

async function notifyInstalled(item) {
  if (!store.settings.notifications || !Notification.isSupported()) return;
  const running = await isGameRunning();
  const icon = item.preview ? nativeImage.createFromPath(path.join(cacheDir(), item.preview)) : undefined;
  const n = new Notification({
    title: 'CC installé',
    body: item.name + (running ? '\nIl apparaîtra au prochain lancement du jeu.' : ''),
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
      if (process.env.RCC_SHOT_JS) await win.webContents.executeJavaScript(process.env.RCC_SHOT_JS);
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
  tray.setToolTip('CCloset : surveille tes téléchargements');
  refreshTrayMenu();
  tray.on('click', showWindow);
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir CCloset', click: showWindow },
    { label: 'Ouvrir le dossier Mods', click: () => paths && shell.openPath(paths.modsDir) },
    ...(update.status === 'ready' ? [{ type: 'separator' }, { label: `Installer la version ${update.version} et redémarrer`, click: installUpdate }] : []),
    { type: 'separator' },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } }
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
      const n = new Notification({ title: 'Mise à jour prête', body: `CCloset ${i.version} s'installera au prochain redémarrage de l'app.`, silent: true });
      n.on('click', showWindow);
      n.show();
    }
  });
  autoUpdater.on('error', err => {
    log.warn('Mise à jour impossible :', err && err.message);
    if (update.status !== 'ready') setUpdate({ status: 'error', error: 'Impossible de vérifier les mises à jour (connexion ?).' });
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
  if (!it) throw new Error('CC introuvable');
  return it;
}

ipcMain.handle('state:get', () => getState());

ipcMain.handle('item:toggle', (_e, id) => {
  const it = findItem(id);
  const folder = setEnabled(it, !it.enabled, paths);
  store.updateItem(id, { enabled: !it.enabled, folder });
  send('library:changed');
});

ipcMain.handle('item:delete', async (_e, id) => {
  const it = findItem(id);
  const dir = itemDir(it, paths);
  if (dir && fs.existsSync(dir)) {
    await shell.trashItem(dir);
    removeIfEmpty(path.dirname(dir), it.enabled ? paths.modsDir : paths.disabledDir);
  }
  for (const t of it.trayFiles || []) {
    const p = path.join(paths.trayDir, t);
    if (fs.existsSync(p)) await shell.trashItem(p).catch(() => {});
  }
  if (it.preview) fs.rmSync(path.join(cacheDir(), it.preview), { force: true });
  store.removeItem(id);
  pushActivity({ status: 'deleted', message: `Supprimé (dans la corbeille) : ${it.name}` });
});

ipcMain.handle('item:openFolder', (_e, id) => {
  const dir = itemDir(findItem(id), paths);
  if (dir) shell.openPath(dir);
});

ipcMain.handle('item:openSource', (_e, id) => {
  const url = findItem(id).sourceUrl;
  if (url && /^https?:\/\//i.test(url)) shell.openExternal(url);
});

// Onglet « Trouver du CC »
ipcMain.handle('tsr:tree', () => TsrBrowser.tree());

ipcMain.handle('tsr:more', async (_e, q) => {
  let res;
  try {
    res = await tsr.more({ category: String(q.category), sub: q.sub ? String(q.sub) : null, order: q.order === 'popular' ? 'popular' : 'new', reset: !!q.reset });
  } catch (err) {
    log.warn('TSR :', q.category, q.sub || '', err && err.message);
    throw err;
  }
  const installed = new Set(store.items.map(i => tsrItemId(i.sourceUrl)).filter(Boolean));
  return { ...res, items: res.items.map(i => ({ ...i, installed: installed.has(i.id) })) };
});

ipcMain.handle('tsr:open', (_e, url) => {
  if (/^https:\/\/www\.thesimsresource\.com\//i.test(String(url))) shell.openExternal(url);
});

ipcMain.handle('update:check', () => checkForUpdates());
ipcMain.handle('update:install', () => installUpdate());
ipcMain.handle('diag:copy', async () => { clipboard.writeText(await diagnostic()); });
ipcMain.handle('diag:openLogs', () => shell.openPath(log.dir));

ipcMain.handle('open:mods', () => paths && shell.openPath(paths.modsDir));
ipcMain.handle('open:downloads', () => shell.openPath(store.settings.downloadsDir));
ipcMain.handle('open:tsr', () => shell.openExternal('https://www.thesimsresource.com/downloads/browse/category/sims4/'));

ipcMain.handle('settings:set', (_e, patch) => {
  const allowed = ['removeAfterInstall', 'notifications', 'openAtLogin', 'keepInTray', 'sortByCategory'];
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)).map(([k, v]) => [k, !!v]));
  store.setSettings(clean);
  applyLoginItem();
});

ipcMain.handle('settings:useSimsDir', (_e, dir) => {
  if (!findSimsUserDirs(app.getPath('documents')).some(d => d.path === dir)) throw new Error('Dossier inconnu');
  store.setSettings({ simsDir: dir });
  resolvePaths();
  send('library:changed');
});

ipcMain.handle('settings:pickSimsDir', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Dossier des Sims 4 (celui qui contient Mods, saves, Tray...)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  store.setSettings({ simsDir: r.filePaths[0] });
  resolvePaths();
  send('library:changed');
});

ipcMain.handle('settings:pickDownloadsDir', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Dossier où ton navigateur enregistre les téléchargements', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  store.setSettings({ downloadsDir: r.filePaths[0] });
  startWatcher();
  send('library:changed');
});

ipcMain.handle('mods:enableInGame', async () => {
  if (await isGameRunning()) throw new Error('Ferme le jeu d\'abord : il réécrit ses options en quittant.');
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
    keepInTray: true
  });
  const firstRun = !store.data.lastScanAt;
  if (firstRun) { store.data.lastScanAt = Date.now(); store.save(); }
  app.setAppUserModelId('fr.rangeurcc.app');
  log.info(`Démarrage de CCloset ${app.getVersion()}${startHidden ? ' (en arrière-plan)' : ''}`);
  resolvePaths();
  applyLoginItem();
  createTray();
  createWindow();
  startWatcher();
  initUpdater();
  setInterval(() => { store.data.lastScanAt = Date.now(); store.save(); }, 60000);
});

app.on('before-quit', () => {
  quitting = true;
  if (store) { store.data.lastScanAt = Date.now(); store.save(); }
});
app.on('window-all-closed', () => {
  if (!store || !store.settings.keepInTray) app.quit();
});
