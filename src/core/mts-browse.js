'use strict';
// Parcourt les listes Sims 4 de Mod The Sims (modthesims.info) avec nos rayons.
//
// Chaque rayon / sous-rayon correspond à une ou plusieurs catégories du site
// (/downloads/ts4/<id>/page/<n>/), éventuellement filtrées par « threadcategory ».
// Les pages de listes sont autorisées par le robots.txt ; une requête à la fois,
// espacées d'une seconde, avec un cache. Le téléchargement reste sur le site
// (il demande un compte Mod The Sims) : on ouvre la fiche dans le navigateur.

const { TREE } = require('./taxonomy');

// Site en maintenance (page d'attente servie en 200 ou 503) : une erreur à part, pour le dire
// clairement au lieu d'afficher un rayon vide. Le message passe tel quel par l'IPC.
const MAINTENANCE = /back online|tidy things up|under maintenance|scheduled maintenance|maintenance mode|be right back/i;
function maintenanceError() {
  const err = new Error('SITE_MAINTENANCE');
  err.code = 'SITE_MAINTENANCE';
  return err;
}

const BASE = 'https://modthesims.info';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PAGE_TTL = 10 * 60 * 1000;
const MIN_GAP = 1000;
const PER_PAGE = 20;

// Rayon -> { sources du rayon entier, sources par sous-rayon }. Une source : 'id' ou 'id:threadcategory'.
const MAP = {
  'Cheveux': { all: ['372', '381'], subs: { Femme: ['374'], Homme: ['373'], Enfant: ['372:Child'], 'Bambin et bébé': ['372:Baby/Toddler'], 'Barbes et moustaches': ['381:Beards'], Sourcils: ['381:Eyebrows'] } },
  'Vêtements': { all: ['349'], subs: { Femme: ['351'], Homme: ['350'], Enfant: ['349:Child'], 'Bambin et bébé': ['349:Baby/Toddler'] } },
  'Chaussures': { all: ['603'], subs: {} },
  'Accessoires': { all: ['379', '749'], subs: { Tatouages: ['749'], 'Autres accessoires': ['379'] } },
  'Maquillage': { all: ['378'], subs: { 'Lèvres': ['378:Lipstick'], Yeux: ['378:Eyeshadow', '378:Eyeliner'], Joues: ['378:Blush'], 'Détails de peau': ['378:Freckles or Beauty Marks'], 'Maquillage de costume': ['378:Special Effects'] } },
  'Peau et yeux': { all: ['346', '375'], subs: { 'Teints de peau': ['346'], 'Yeux (lentilles)': ['375'] } },
  'Meubles et objets': { all: ['385'], subs: {
    Cuisine: ['388', '399'], 'Salle de bain': ['392', '398'], Chambre: ['391'], "Chambre d'enfant": ['532'], Salon: ['389', '395'],
    'Salle à manger': ['390'], Bureau: ['393', '400'], 'Extérieur et jardin': ['394'], 'Éclairage': ['401'], 'Déco et divers': ['397'] } },
  'Construction': { all: ['380'], subs: { Murs: ['406:Wall Covering'], Sols: ['406:Floor Covering'], 'Portes et fenêtres': ['408'], 'Toits, escaliers et clôtures': ['411', '409', '412'] } },
  'Lots et Sims': { all: ['143', '145'], subs: { Maisons: ['148'], 'Lieux publics': ['149'], 'Pièces': ['771'], Sims: ['145'] } },
  'Animaux': { all: ['485'], subs: { Chats: ['486:Cats'], Chiens: ['486:Dogs'] } },
  'Poses et animations': { all: ['642'], subs: {} },
  'Mods de gameplay': { all: ['414', '229', '747'], subs: { 'Carrières': ['229'], 'Autres mods': ['414', '747'] } }
};

const decode = s => String(s)
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&raquo;/g, '»')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

const strip = s => decode(String(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** « 3.3k » -> 3300 */
function count(s) {
  const m = String(s || '').trim().match(/^([\d.,]+)\s*([km]?)$/i);
  if (!m) return 0;
  const n = parseFloat(m[1].replace(',', '.'));
  return Math.round(n * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1));
}

/** Extrait les CC d'une page de liste Mod The Sims. */
function parseMtsListing(html) {
  const out = [];
  const cards = String(html).split(/<li[^>]*class="smol-card-component"/).slice(1);
  for (const c of cards) {
    const link = c.match(/<p class="downloadtitle[^"]*">[\s\S]*?<a href='(\/d\/(\d+)\/[^']*)'[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const img = c.match(/<img class='featuredimage'[^>]*src='([^']+)'/);
    const creator = c.match(/class="downloadcreatorname">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/);
    const views = c.match(/title="Views"><\/i>\s*([\d.,]+[km]?)/i);
    const where = c.match(/<p class="forumtitles">([\s\S]*?)<\/p>/);
    out.push({
      id: link[2],
      title: strip(link[3]),
      creator: creator ? strip(creator[1]) : null,
      image: img ? (img[1].startsWith('//') ? 'https:' + img[1] : img[1]) : null,
      url: BASE + link[1],
      views: views ? count(views[1]) : 0,
      path: where ? strip(where[1]).split(/\s*»\s*/) : []
    });
  }
  return out;
}

const hasNext = html => /title="Next Page/.test(html);

class MtsBrowser {
  constructor({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
    this.fetch = fetchImpl;
    this.now = now;
    this.pages = new Map();
    this.sessions = new Map();
    this.lastRequest = 0;
    this.chain = Promise.resolve();
  }

  /** Nos rayons, avec seulement les sous-rayons qui existent sur le site. */
  static tree() {
    return TREE.filter(r => MAP[r.name]).map(r => ({ name: r.name, subs: r.subs.filter(s => MAP[r.name].subs[s]) }));
  }

  static pageUrl(source, page, order) {
    const [id, tc] = source.split(/:(.*)/s);
    const q = new URLSearchParams({ showType: '1', csort: order === 'popular' ? '7' : '0' });
    if (tc) q.set('threadcategory', tc);
    return `${BASE}/downloads/ts4/${id}/page/${page}/?${q}`;
  }

  getPage(url) {
    const cached = this.pages.get(url);
    if (cached && this.now() - cached.at < PAGE_TTL) return Promise.resolve(cached.value);
    const run = async () => {
      const again = this.pages.get(url);
      if (again && this.now() - again.at < PAGE_TTL) return again.value;
      const wait = this.lastRequest + MIN_GAP - Date.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      this.lastRequest = Date.now();
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 20000);
      try {
        const res = await this.fetch(url, { signal: ctl.signal, headers: { 'User-Agent': UA, 'Accept-Language': 'en;q=0.9' } });
        if (res.status === 503) throw maintenanceError();
        if (!res.ok) throw new Error(`Mod The Sims a répondu ${res.status}`);
        const html = await res.text();
        const value = { items: parseMtsListing(html), next: hasNext(html) };
        if (!value.items.length && MAINTENANCE.test(html)) throw maintenanceError();
        this.pages.set(url, { at: this.now(), value });
        return value;
      } finally {
        clearTimeout(t);
      }
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  /** Même contrat que TsrBrowser.more. */
  async more({ category, sub = null, order = 'new', reset = false }) {
    const m = MAP[category];
    if (!m) throw new Error('Rayon inconnu : ' + category);
    const sources = sub ? m.subs[sub] : m.all;
    if (!sources) throw new Error('Sous-rayon inconnu : ' + sub);
    const key = [category, sub || '', order].join('|');
    let s = this.sessions.get(key);
    if (!s || reset) {
      s = { next: Object.fromEntries(sources.map(x => [x, 1])), done: {}, seen: new Set() };
      this.sessions.set(key, s);
    }
    const found = [];
    for (const src of sources.filter(x => !s.done[x])) {
      const page = await this.getPage(MtsBrowser.pageUrl(src, s.next[src], order));
      s.next[src]++;
      if (!page.next || page.items.length < PER_PAGE) s.done[src] = true;
      for (const it of page.items) {
        if (s.seen.has(it.id)) continue;
        s.seen.add(it.id);
        found.push({ ...it, category, subs: sub ? [sub] : [] });
      }
    }
    if (order === 'popular') found.sort((a, b) => b.views - a.views);
    return { items: found, done: sources.every(x => s.done[x]), scanned: found.length };
  }
}

/** Identifiant Mod The Sims d'une URL (/d/<id>/… ou download.php?t=<id>). */
function mtsItemId(...urls) {
  for (const u of urls) {
    if (!u || !/modthesims\.info/i.test(u)) continue;
    const m = u.match(/\/d\/(\d+)/) || u.match(/[?&]t=(\d+)/);
    if (m) return m[1];
  }
  return null;
}

module.exports = { MtsBrowser, parseMtsListing, mtsItemId, MAP };
