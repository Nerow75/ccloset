'use strict';
// État du dossier Mods, au-delà des CC eux-mêmes :
// - trop profond : le jeu ne lit un .package qu'à 5 sous-dossiers de Mods au plus
//   (Resource.cfg) et un .ts4script qu'à 1 sous-dossier au plus. Au-delà, il l'ignore.
// - suspects : .package ou .ts4script illisibles, archives jamais extraites,
//   téléchargements incomplets. Le jeu les ignore ou plante dessus.
// - taille : total du dossier et CC les plus lourds (temps de chargement).

const fs = require('fs');
const path = require('path');
const { sanitizeName, ARCHIVE_EXT } = require('./installer');

const MAX_DEPTH = { '.package': 5, '.ts4script': 1 };
const WALK_LIMIT = 15;
const TOP = 10;
const PARTIAL = /\.(crdownload|part|partial|download|tmp|!ut)$/i;
const MAGIC = { '.package': 'DBPF', '.ts4script': 'PK' };

const extOf = p => path.extname(p).toLowerCase();
const norm = p => path.resolve(p).toLowerCase();

function magicOk(file, ext) {
  const want = MAGIC[ext];
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(want.length);
    return fs.readSync(fd, buf, 0, want.length, 0) === want.length && buf.toString('latin1') === want;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Fichier (chemin complet) -> id du CC actif de la bibliothèque qui le contient. */
function ownersOf(items, root) {
  const owner = new Map();
  for (const it of items) {
    if (!it.enabled || !it.folder) continue;
    const where = path.join(root, it.folder);
    if (it.single) owner.set(norm(where), it.id);
    else for (const f of it.files || []) owner.set(norm(path.join(where, f)), it.id);
  }
  return owner;
}

/**
 * @returns {{tooDeep:{rel:string,id:string|null,script:boolean}[], suspect:{rel:string,id:string|null,reason:'broken'|'archive'|'partial'}[],
 *            size:{total:number, files:number, top:{id:string|null, rel:string, size:number}[]}}}
 */
function scanMods(paths, items) {
  const root = paths.modsDir;
  const out = { tooDeep: [], suspect: [], size: { total: 0, files: 0, top: [] } };
  if (!root || !fs.existsSync(root)) return out;
  const owner = ownersOf(items, root);
  const bySize = new Map();

  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < WALK_LIMIT) walk(full, depth + 1); continue; }
      if (!e.isFile()) continue;
      let size = 0;
      try { size = fs.statSync(full).size; } catch { continue; }
      out.size.total += size;
      out.size.files++;
      const ext = extOf(e.name);
      const rel = path.relative(root, full);
      const id = owner.get(norm(full)) || null;
      if (MAX_DEPTH[ext] !== undefined) {
        const key = id || rel;
        const s = bySize.get(key) || { id, rel: id ? null : rel, size: 0 };
        s.size += size;
        bySize.set(key, s);
        if (depth > MAX_DEPTH[ext]) out.tooDeep.push({ rel, id, script: ext === '.ts4script' });
        if (!size || !magicOk(full, ext)) out.suspect.push({ rel, id, reason: 'broken' });
      } else if (ARCHIVE_EXT.has(ext)) {
        out.suspect.push({ rel, id: null, reason: 'archive' });
      } else if (PARTIAL.test(e.name)) {
        out.suspect.push({ rel, id: null, reason: 'partial' });
      }
    }
  };
  walk(root, 0);
  out.size.top = [...bySize.values()].sort((a, b) => b.size - a.size).slice(0, TOP);
  return out;
}

function uniqueDir(parent, name) {
  let c = path.join(parent, name);
  for (let i = 2; fs.existsSync(c); i++) c = path.join(parent, `${name} (${i})`);
  return c;
}

function pruneEmpty(dir, root) {
  const r = norm(root);
  let d = path.resolve(dir);
  while (norm(d) !== r && norm(d).startsWith(r + path.sep)) {
    try { if (fs.readdirSync(d).length) return; fs.rmdirSync(d); } catch { return; }
    d = path.dirname(d);
  }
}

/**
 * Remonte les fichiers trop profonds à une place que le jeu lit :
 * un dossier qui contient un .ts4script va dans Mods/<dossier>/, les autres dans
 * Mods/<premier dossier>/<dossier>/. Tous les fichiers du dossier suivent (un CC reste entier).
 * @param {string[]} rels  chemins relatifs à Mods, tels que scanMods les donne
 * @returns {{moved:number, folders:{id:string, folder:string}[]}}  nouveaux dossiers des CC de la bibliothèque
 */
function fixDepth(paths, items, rels) {
  const root = paths.modsDir;
  const dirs = new Map();
  for (const rel of rels) {
    const full = path.resolve(root, rel);
    if (!norm(full).startsWith(norm(root) + path.sep) || !fs.existsSync(full)) continue;
    dirs.set(norm(path.dirname(full)), path.dirname(full));
  }
  const out = { moved: 0, folders: [] };
  for (const dir of dirs.values()) {
    let names;
    try { names = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name); } catch { continue; }
    const script = names.some(n => extOf(n) === '.ts4script');
    const rel = path.relative(root, dir);
    const first = rel.split(path.sep)[0];
    const parent = script ? root : path.join(root, first);
    const target = uniqueDir(parent, sanitizeName(path.basename(dir)));
    fs.mkdirSync(target, { recursive: true });
    for (const n of names) fs.renameSync(path.join(dir, n), path.join(target, n));
    out.moved += names.length;
    const newRel = path.relative(root, target);
    for (const it of items) {
      if (!it.enabled || !it.folder) continue;
      if (!it.single && norm(path.join(root, it.folder)) === norm(dir)) out.folders.push({ id: it.id, folder: newRel });
      else if (it.single && norm(path.dirname(path.join(root, it.folder))) === norm(dir)) {
        out.folders.push({ id: it.id, folder: path.join(newRel, path.basename(it.folder)) });
      }
    }
    pruneEmpty(dir, root);
  }
  return out;
}

/** Chemin complet d'un fichier signalé, seulement s'il est bien dans Mods. */
function insideMods(paths, rel) {
  const full = path.resolve(paths.modsDir, String(rel || ''));
  return norm(full).startsWith(norm(paths.modsDir) + path.sep) && fs.existsSync(full) ? full : null;
}

module.exports = { scanMods, fixDepth, insideMods, MAX_DEPTH };
