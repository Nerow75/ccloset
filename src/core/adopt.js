'use strict';
// Reprise du CC installé avant CCloset (ou à la main) : on le repère dans Mods et dans
// le dossier des CC désactivés, on crée une carte par CC, et on peut le ranger par catégorie.
//
// Qu'est-ce qu'« un CC » dans un dossier fait à la main ?
//  - un fichier posé directement dans Mods : un CC à lui seul ;
//  - un dossier qui contient peu de fichiers (MAX_GROUP) qui vont ensemble : un seul CC
//    (un mod de script avec son .package, ou un set dont les fichiers partagent un préfixe) ;
//  - un dossier qui en contient beaucoup (« Cheveux », « CC de Machin ») : un CC par fichier.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { extractThumbnail } = require('./dbpf');
const { categorizeDetailed } = require('./categorize');
const { sanitizeName, nameFromFile, MOD_EXT } = require('./installer');

const MAX_GROUP = 8;
const MAX_DEPTH = 8;
const extOf = p => path.extname(p).toLowerCase();

const norm = p => path.resolve(p).toLowerCase();

const MIN_PREFIX = 5;
/** Les fichiers vont ensemble : un mod de script, ou des noms qui commencent pareil (TSR_rebel_heart_…). */
function belongTogether(files) {
  if (files.length < 2 || files.some(f => extOf(f) === '.ts4script')) return true;
  const names = files.map(f => path.basename(f, path.extname(f)).toLowerCase());
  let n = 0;
  while (n < names[0].length && names.every(x => x[n] === names[0][n])) n++;
  return n >= MIN_PREFIX;
}

/** Chemins déjà suivis par la bibliothèque (dossier ou fichier de chaque CC). */
function managedPaths(items, paths) {
  const set = new Set();
  for (const it of items) {
    if (!it.folder) continue;
    set.add(norm(path.join(it.enabled ? paths.modsDir : paths.disabledDir, it.folder)));
  }
  return set;
}

function insideManaged(p, managed) {
  let d = norm(p);
  for (;;) {
    if (managed.has(d)) return true;
    const up = path.dirname(d);
    if (up === d) return false;
    d = up;
  }
}

/**
 * Liste les CC que la bibliothèque ne connaît pas.
 * @returns {{base:'mods'|'disabled', rel:string, single:boolean, files:string[], name:string, hasScript:boolean, mtime:number}[]}
 */
function scanUnmanaged(paths, items) {
  const managed = managedPaths(items, paths);
  const units = [];
  // Renvoie true si le dossier contient du CC (suivi ou non), pour ne jamais grouper
  // un dossier qui en contient un autre : les deux cartes se marcheraient dessus.
  const walk = (root, base, dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    const files = [];
    let nested = false;
    let any = false;
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (insideManaged(full, managed)) { nested = true; continue; }
        if (depth < MAX_DEPTH && walk(root, base, full, depth + 1)) nested = true;
      } else if (MOD_EXT.has(extOf(e.name))) {
        any = true;
        if (!managed.has(norm(full))) files.push(full);
      }
    }
    if (!files.length) return any || nested;
    const grouped = dir !== root && files.length <= MAX_GROUP && !nested && files.length === entries.filter(e => MOD_EXT.has(extOf(e.name))).length && belongTogether(files);
    const make = (target, list, single) => {
      let mtime = 0;
      for (const f of list) { try { mtime = Math.max(mtime, fs.statSync(f).mtimeMs); } catch { /* ignore */ } }
      units.push({
        base,
        rel: path.relative(root, target),
        single,
        files: list,
        name: single ? nameFromFile(target) : path.basename(target).replace(/^\[Script\]\s*/i, ''),
        hasScript: list.some(f => extOf(f) === '.ts4script'),
        mtime
      });
    };
    if (grouped) make(dir, files, false);
    else for (const f of files) make(f, [f], true);
    return true;
  };
  if (paths.modsDir) walk(paths.modsDir, 'mods', paths.modsDir, 0);
  if (paths.disabledDir && fs.existsSync(paths.disabledDir)) walk(paths.disabledDir, 'disabled', paths.disabledDir, 0);
  return units;
}

function sha1(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
}

function uniquePath(dir, name) {
  let candidate = path.join(dir, name);
  for (let i = 2; fs.existsSync(candidate); i++) candidate = path.join(dir, `${name} (${i})`);
  return candidate;
}

/** Supprime les dossiers devenus vides, en remontant jusqu'à root (exclu). */
function pruneEmpty(dir, root) {
  const r = norm(root);
  let d = path.resolve(dir);
  while (norm(d) !== r && norm(d).startsWith(r + path.sep)) {
    try { if (fs.readdirSync(d).length) return; fs.rmdirSync(d); } catch { return; }
    d = path.dirname(d);
  }
}

/**
 * Crée les cartes (et range si sort) pour une liste d'unités renvoyée par scanUnmanaged.
 * @param {object} ctx { paths, store, cacheDir, sort:boolean, label?, onProgress?(done,total) }
 * @returns {Promise<{added:number, skipped:number, moved:number, failed:number}>}
 */
async function adoptUnits(units, ctx) {
  const { paths, store, cacheDir } = ctx;
  const label = ctx.label || (s => s);
  const out = { added: 0, skipped: 0, moved: 0, failed: 0 };
  fs.mkdirSync(cacheDir, { recursive: true });
  let i = 0;
  for (const u of units) {
    i++;
    if (ctx.onProgress) ctx.onProgress(i, units.length);
    await new Promise(r => setImmediate(r)); // laisse respirer l'interface
    try {
      const root = u.base === 'mods' ? paths.modsDir : paths.disabledDir;
      const src = path.join(root, u.rel);
      if (!fs.existsSync(src)) { out.skipped++; continue; }
      const hashes = u.files.map(sha1);
      // Une copie d'un CC déjà dans la bibliothèque : on la laisse, sans carte en double.
      if (hashes.every(h => store.hasHash(h))) { out.skipped++; continue; }

      const packages = u.files.filter(f => extOf(f) === '.package');
      const { category, sub } = categorizeDetailed({ packages, hasScript: u.hasScript, name: u.name });

      let folder = u.rel;
      let single = u.single;
      let fileNames = u.files.map(f => path.basename(f));
      if (ctx.sort) {
        // Même rangement qu'une installation : Mods/<Catégorie>/<Sous-catégorie>/<Nom>/,
        // et les mods de script dans Mods/[Script] <Nom>/ (un .ts4script plus profond est ignoré par le jeu).
        const parent = u.hasScript
          ? root
          : path.join(root, sanitizeName(label(category)), ...(sub ? [sanitizeName(label(sub))] : []));
        const dirName = sanitizeName(u.hasScript ? `[Script] ${u.name}` : u.name);
        const already = !single && norm(path.dirname(src)) === norm(parent) && path.basename(src) === dirName;
        if (!already) {
          fs.mkdirSync(parent, { recursive: true });
          const dir = uniquePath(parent, dirName);
          fs.mkdirSync(dir);
          for (const f of u.files) fs.renameSync(f, path.join(dir, path.basename(f)));
          if (!single) {
            // Fichiers non mods laissés dans l'ancien dossier (images, readme) : ils suivent.
            for (const rest of fs.readdirSync(src)) {
              const from = path.join(src, rest);
              if (fs.statSync(from).isFile()) fs.renameSync(from, path.join(dir, rest));
            }
          }
          pruneEmpty(single ? path.dirname(src) : src, root);
          folder = path.relative(root, dir);
          single = false;
          out.moved++;
        }
      }

      const id = crypto.randomUUID();
      let preview = null;
      const where = path.join(root, folder);
      for (const name of fileNames.filter(n => n.toLowerCase().endsWith('.package'))) {
        const thumb = extractThumbnail(single ? where : path.join(where, name));
        if (thumb) {
          preview = `${id}.${thumb.ext}`;
          fs.writeFileSync(path.join(cacheDir, preview), thumb.data);
          break;
        }
      }
      store.data.items.push({
        id,
        name: u.name,
        creator: null,
        folder,
        single: single || undefined,
        enabled: u.base === 'mods',
        files: fileNames,
        trayFiles: [],
        hashes,
        hasScript: u.hasScript,
        category,
        subcategory: sub || null,
        kind: 'mod',
        sourceUrl: null,
        preview,
        originalName: single ? path.basename(u.rel) : null,
        installedAt: u.mtime || Date.now(),
        adopted: true
      });
      out.added++;
    } catch {
      out.failed++;
    }
  }
  store.data.items.sort((a, b) => b.installedAt - a.installedAt);
  store.save();
  return out;
}

module.exports = { scanUnmanaged, adoptUnits, MAX_GROUP };
