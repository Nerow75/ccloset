'use strict';
// Parcourt CurseForge (section Les Sims 4) avec son API officielle.
//
// CurseForge interdit la lecture de ses pages par un programme : seule l'API est permise,
// avec une clé délivrée par Overwolf au développeur (https://console.curseforge.com).
// Sans clé, la source n'apparaît pas. La clé vient de la variable d'environnement
// CCLOSET_CF_KEY (développement) ou de cf-key.json, écrit par le build à partir d'un secret.

const fs = require('fs');
const path = require('path');
const { TREE } = require('./taxonomy');

const API = 'https://api.curseforge.com';
const GAME_ID = 78062; // Les Sims 4
const PAGE_SIZE = 24;
const TTL = 10 * 60 * 1000;
const SORT = { new: 11, popular: 6 }; // ReleasedDate, TotalDownloads

// Nos rayons -> mots repérés dans le nom des catégories CurseForge.
const MATCH = {
  'Cheveux': /\bhair|eyebrow|beard/i,
  'Vêtements': /cloth|outfit|apparel|\b(tops?|bottoms?|dress(es)?)\b|full ?body/i,
  'Chaussures': /\bshoes?\b|footwear/i,
  'Accessoires': /accessor|jewel|glasses|\bhats?\b|\bnails?\b|tattoo/i,
  'Maquillage': /make ?up|lipstick|eyeshadow|blush/i,
  'Peau et yeux': /\bskin|eye ?colou?r|\bcontacts?\b/i,
  'Meubles et objets': /furni|\bobjects?\b|decor|appliance|lighting|electronic|plumbing|chairs?|sofas?|tables?|beds?|rugs?|carpets?/i,
  'Construction': /\bbuild|\bwalls?\b|\bfloors?\b|\bdoors?\b|windows?|\broofs?\b|terrain/i,
  'Lots et Sims': /\blots?\b|\bhouses?\b|household|residential|community|\brooms?\b|\bsims\b/i,
  'Animaux': /\bpets?\b|animal|\bcats?\b|\bdogs?\b/i,
  'Poses et animations': /\bposes?\b|animation/i,
  'Mods de gameplay': /gameplay|script|tuning|career|trait|\bmods?\b|cheat|\bui\b/i
};

function readKey() {
  if (process.env.CCLOSET_CF_KEY) return process.env.CCLOSET_CF_KEY.trim();
  try { return String(JSON.parse(fs.readFileSync(path.join(__dirname, 'cf-key.json'), 'utf8')).key || '').trim() || null; } catch { return null; }
}

/** Rayon -> ids de catégories CurseForge, à partir de la liste renvoyée par l'API. */
function mapCategories(categories) {
  const out = {};
  for (const c of categories || []) {
    if (!c || c.isClass || c.gameId && c.gameId !== GAME_ID) continue;
    const label = `${c.name || ''} ${c.slug || ''}`.trim();
    const rayon = Object.keys(MATCH).find(r => MATCH[r].test(label));
    if (rayon) (out[rayon] ||= []).push(c.id);
  }
  return out;
}

/** Convertit un mod de l'API en carte pour l'onglet. */
function toItem(m, category) {
  return {
    id: String(m.id),
    title: String(m.name || '').trim(),
    creator: m.authors && m.authors[0] ? m.authors[0].name : null,
    image: (m.logo && (m.logo.thumbnailUrl || m.logo.url)) || (m.screenshots && m.screenshots[0] && m.screenshots[0].thumbnailUrl) || null,
    url: (m.links && m.links.websiteUrl) || `https://www.curseforge.com/sims4/search?search=${encodeURIComponent(m.name || '')}`,
    downloads: Number(m.downloadCount) || 0,
    category,
    subs: []
  };
}

class CurseForgeBrowser {
  constructor({ fetchImpl = globalThis.fetch, key = readKey(), now = Date.now } = {}) {
    this.fetch = fetchImpl;
    this.key = key;
    this.now = now;
    this.cats = null;
    this.cache = new Map();
    this.sessions = new Map();
  }

  get available() { return !!this.key; }

  async api(pathname) {
    if (!this.key) throw new Error('CurseForge : aucune clé');
    const hit = this.cache.get(pathname);
    if (hit && this.now() - hit.at < TTL) return hit.value;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await this.fetch(API + pathname, { signal: ctl.signal, headers: { 'x-api-key': this.key, Accept: 'application/json' } });
      if (!res.ok) throw new Error(`CurseForge a répondu ${res.status}`);
      const value = await res.json();
      this.cache.set(pathname, { at: this.now(), value });
      return value;
    } finally {
      clearTimeout(t);
    }
  }

  async categories() {
    if (!this.cats) {
      const res = await this.api(`/v1/categories?gameId=${GAME_ID}`);
      this.cats = mapCategories(res.data);
    }
    return this.cats;
  }

  /** Les rayons pour lesquels CurseForge a au moins une catégorie (sans sous-rayons). */
  async tree() {
    const cats = await this.categories();
    return TREE.filter(r => cats[r.name]).map(r => ({ name: r.name, subs: [] }));
  }

  async more({ category, order = 'new', reset = false }) {
    const ids = (await this.categories())[category];
    if (!ids) throw new Error('Rayon inconnu : ' + category);
    const key = [category, order].join('|');
    let s = this.sessions.get(key);
    if (!s || reset) { s = { index: 0, done: false }; this.sessions.set(key, s); }
    if (s.done) return { items: [], done: true, scanned: 0 };
    const q = new URLSearchParams({
      gameId: String(GAME_ID),
      categoryIds: JSON.stringify(ids.slice(0, 10)),
      sortField: String(SORT[order] || SORT.new),
      sortOrder: 'desc',
      pageSize: String(PAGE_SIZE),
      index: String(s.index)
    });
    const res = await this.api(`/v1/mods/search?${q}`);
    const data = res.data || [];
    const total = res.pagination ? res.pagination.totalCount : 0;
    s.index += data.length;
    s.done = !data.length || s.index >= total || s.index + PAGE_SIZE > 10000;
    return { items: data.map(m => toItem(m, category)), done: s.done, scanned: data.length };
  }
}

/** Identifiant CurseForge (le slug) d'une URL de fiche. */
function cfSlug(...urls) {
  for (const u of urls) {
    const m = u && u.match(/curseforge\.com\/sims4\/[^/]+\/([^/?#]+)/i);
    if (m) return m[1].toLowerCase();
  }
  return null;
}

module.exports = { CurseForgeBrowser, mapCategories, toItem, cfSlug, GAME_ID };
