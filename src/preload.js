'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch, cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('cc', {
  getState: () => invoke('state:get'),
  toggle: id => invoke('item:toggle', id),
  remove: id => invoke('item:delete', id),
  undo: id => invoke('item:undo', id),
  setManyEnabled: (ids, enabled) => invoke('items:setEnabled', ids, enabled),
  removeMany: ids => invoke('items:delete', ids),
  ffStart: () => invoke('ff:start'),
  ffAnswer: stillBroken => invoke('ff:answer', stillBroken),
  ffEnd: action => invoke('ff:end', action),
  ackPatch: ids => invoke('patch:ack', ids),
  forgetPatch: () => invoke('patch:forget'),
  healthIgnore: ids => invoke('health:ignore', ids),
  healthKeep: (ids, keepId) => invoke('health:keep', ids, keepId),
  modsRescan: () => invoke('mods:rescan'),
  checkUpdates: () => invoke('watch:check'),
  updateSeen: id => invoke('watch:seen', id),
  follow: q => invoke('follow:add', q),
  unfollow: key => invoke('follow:remove', key),
  followClear: key => invoke('follow:clear', key),
  followCheck: () => invoke('follow:check'),
  followOpen: key => invoke('follow:open', key),
  exportList: ids => invoke('list:export', ids),
  openList: file => invoke('list:open', file ? webUtils.getPathForFile(file) : null),
  openPages: urls => invoke('list:openPages', urls),
  onWatch: cb => on('watch', cb),
  modsFixDepth: rels => invoke('mods:fixDepth', rels),
  modsTrash: rel => invoke('mods:trash', rel),
  modsInstall: rel => invoke('mods:install', rel),
  modsShow: rel => invoke('mods:show', rel),
  clearCache: () => invoke('cache:clear'),
  adopt: opts => invoke('adopt:run', opts),
  finishOnboarding: () => invoke('onboarding:done'),
  openFolder: id => invoke('item:openFolder', id),
  openSource: id => invoke('item:openSource', id),
  openMods: () => invoke('open:mods'),
  openDownloads: () => invoke('open:downloads'),
  openTsr: () => invoke('open:tsr'),
  tsrTree: source => invoke('tsr:tree', source),
  browseSources: () => invoke('browse:sources'),
  tsrMore: q => invoke('tsr:more', q),
  tsrOpen: url => invoke('tsr:open', url),
  setSettings: patch => invoke('settings:set', patch),
  useSimsDir: dir => invoke('settings:useSimsDir', dir),
  pickSimsDir: () => invoke('settings:pickSimsDir'),
  pickDownloadsDir: () => invoke('settings:pickDownloadsDir'),
  enableModsInGame: () => invoke('mods:enableInGame'),
  importFiles: files => invoke('import:files', files.map(f => webUtils.getPathForFile(f))),
  processExisting: () => invoke('downloads:processExisting'),
  checkUpdate: () => invoke('update:check'),
  installUpdate: () => invoke('update:install'),
  copyDiagnostic: () => invoke('diag:copy'),
  openLogs: () => invoke('diag:openLogs'),
  onUpdate: cb => on('update', cb),
  onChange: cb => on('library:changed', cb),
  onActivity: cb => on('activity', cb),
  onBusy: cb => on('busy', cb)
});
