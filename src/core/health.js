'use strict';
// Doublons et conflits dans la bibliothèque.
//
// - Doublon : deux CC qui partagent un fichier identique (même empreinte), ou dont les
//   .package contiennent presque les mêmes ressources (deux versions du même CC).
// - Conflit : deux CC actifs qui remplacent une même ressource du jeu (même type, groupe
//   et instance). Le jeu n'en garde qu'une : l'un des deux ne fait pas ce qu'il devrait.
//   Les miniatures sont ignorées, elles ne changent rien en jeu.

const fs = require('fs');
const path = require('path');
const { readIndex, THUMB_TYPES } = require('./dbpf');

const IGNORED = new Set([...THUMB_TYPES, 0x3453CF95, 0xBA856C78]); // + images DDS / RLE des vignettes
const SAME_RATIO = 0.8;  // part de ressources communes au-delà de laquelle c'est le même CC
const MAX_SHARE = 40;    // une ressource partagée par plus de CC est un élément commun, pas un conflit

/** Clés des ressources d'un .package (hors miniatures). */
function packageKeys(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    const keys = new Set();
    for (const e of readIndex(fd, size)) {
      if (IGNORED.has(e.type >>> 0)) continue;
      keys.add(`${(e.type >>> 0).toString(16)}:${(e.group >>> 0).toString(16)}:${(e.instHi >>> 0).toString(16)}:${(e.instLo >>> 0).toString(16)}`);
    }
    return keys;
  } catch {
    return new Set();
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function packagesOf(item, paths) {
  if (!item.folder) return [];
  const where = path.join(item.enabled ? paths.modsDir : paths.disabledDir, item.folder);
  if (item.single) return /\.package$/i.test(where) ? [where] : [];
  return (item.files || []).filter(f => /\.package$/i.test(f)).map(f => path.join(where, f));
}

class Groups {
  constructor() { this.parent = new Map(); }
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let r = x;
    while (this.parent.get(r) !== r) r = this.parent.get(r);
    this.parent.set(x, r);
    return r;
  }
  union(a, b) { this.parent.set(this.find(a), this.find(b)); }
  list() {
    const by = new Map();
    for (const x of this.parent.keys()) {
      const r = this.find(x);
      if (!by.has(r)) by.set(r, []);
      by.get(r).push(x);
    }
    return [...by.values()].filter(g => g.length > 1);
  }
}

/**
 * @param {object[]} items  éléments de la bibliothèque
 * @param {object} paths
 * @param {Map} [cache]     fichier -> { mtime, size, keys }, gardé entre deux analyses
 * @returns {Promise<{dupes:{ids:string[], exact:boolean}[], conflicts:{ids:string[], shared:number}[]}>}
 */
async function scanHealth(items, paths, cache = new Map()) {
  const keysOf = new Map();
  let n = 0;
  for (const it of items) {
    const keys = new Set();
    for (const f of packagesOf(it, paths)) {
      let st;
      try { st = fs.statSync(f); } catch { continue; }
      let c = cache.get(f);
      if (!c || c.mtime !== st.mtimeMs || c.size !== st.size) {
        c = { mtime: st.mtimeMs, size: st.size, keys: packageKeys(f) };
        cache.set(f, c);
        if (++n % 25 === 0) await new Promise(r => setImmediate(r)); // laisse respirer
      }
      for (const k of c.keys) keys.add(k);
    }
    keysOf.set(it.id, keys);
  }

  // Doublons exacts : un fichier identique.
  const dupes = new Groups();
  const exact = new Set();
  const byHash = new Map();
  for (const it of items) {
    for (const h of it.hashes || []) {
      const other = byHash.get(h);
      if (other && other !== it.id) { dupes.union(other, it.id); exact.add(it.id).add(other); } else byHash.set(h, it.id);
    }
  }

  // Ressources communes, deux à deux.
  const byKey = new Map();
  for (const [id, keys] of keysOf) for (const k of keys) {
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(id);
  }
  const shared = new Map();
  for (const ids of byKey.values()) {
    if (ids.length < 2 || ids.length > MAX_SHARE) continue;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = ids[i] < ids[j] ? ids[i] + '|' + ids[j] : ids[j] + '|' + ids[i];
      shared.set(k, (shared.get(k) || 0) + 1);
    }
  }
  const enabled = new Set(items.filter(i => i.enabled).map(i => i.id));
  const conflictPairs = [];
  for (const [k, count] of shared) {
    const [a, b] = k.split('|');
    const smaller = Math.min(keysOf.get(a).size, keysOf.get(b).size);
    if (smaller && count / smaller >= SAME_RATIO) dupes.union(a, b);
    else conflictPairs.push([a, b, count]);
  }

  const dupeGroups = dupes.list();
  const inDupe = new Map();
  dupeGroups.forEach((g, i) => g.forEach(id => inDupe.set(id, i)));

  const conflicts = new Groups();
  const counts = new Map();
  for (const [a, b, count] of conflictPairs) {
    if (!enabled.has(a) || !enabled.has(b)) continue;
    if (inDupe.has(a) && inDupe.get(a) === inDupe.get(b)) continue;
    conflicts.union(a, b);
    counts.set(a, (counts.get(a) || 0) + count);
  }
  const byDate = id => -(items.find(i => i.id === id).installedAt || 0);
  const sort = ids => ids.sort((x, y) => byDate(x) - byDate(y));
  return {
    dupes: dupeGroups.map(g => ({ ids: sort(g), exact: g.every(id => exact.has(id)) })),
    conflicts: conflicts.list().map(g => ({ ids: sort(g), shared: g.reduce((s, id) => s + (counts.get(id) || 0), 0) }))
  };
}

/** Identifiant stable d'un groupe, pour « Ignorer ». */
const groupKey = ids => [...ids].sort().join('+');

module.exports = { scanHealth, packageKeys, groupKey };
