'use strict';
// Suivi des sites, sans compte ni API :
// - mises à jour : la date de dernière modification d'un CC sur sa page, comparée à la date
//   où on l'a installé. TSR la donne dans le JSON de la fiche (lastUpdated), Mod The Sims
//   à côté de chaque fichier (« Uploaded: 13th Oct 2024 ») et dans « Updated ».
// - créateurs suivis : la liste de leurs créations, triée de la plus récente à la plus ancienne.
//   Les pages utilisées sont autorisées par robots.txt (/artists/*/downloads/*, /members/*/downloads/*
//   chez TSR) et on respecte le Crawl-delay de 30 s de Mod The Sims.

const { parseListing } = require('./tsr-browse');
const { parseMtsListing, mtsItemId } = require('./mts-browse');
const { tsrItemId } = require('./preview');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const GAP = { tsr: 3000, mts: 31000 };
const DAY = 86400000;
const TSR = 'https://www.thesimsresource.com';
const MTS = 'https://modthesims.info';

const decode = s => String(s || '')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/** Site et identifiant d'un CC d'après l'adresse de sa page. */
function siteOf(url) {
  if (!url) return null;
  if (/thesimsresource\.com/i.test(url)) { const id = tsrItemId(url); return id ? { site: 'tsr', id } : null; }
  if (/modthesims\.info/i.test(url)) { const id = mtsItemId(url); return id ? { site: 'mts', id } : null; }
  return null;
}

/**
 * Requêtes espacées par site, en file : jamais deux requêtes au même site en moins de GAP ms.
 * get() peut s'arrêter de lire la page dès que `until(texte)` est vrai (les fiches TSR font 700 Ko,
 * l'information utile est dans les 150 premiers).
 */
class Polite {
  constructor({ fetchImpl, now, sleep, gaps } = {}) {
    this.fetch = fetchImpl || ((u, o) => fetch(u, o));
    this.now = now || Date.now;
    this.sleep = sleep || (ms => new Promise(r => setTimeout(r, ms)));
    this.gaps = { ...GAP, ...(gaps || {}) };
    this.chain = {};
    this.last = {};
  }

  get(site, url, { until, max = 800000 } = {}) {
    const run = async () => {
      const wait = site in this.last ? this.last[site] + (this.gaps[site] || 0) - this.now() : 0;
      if (wait > 0) await this.sleep(wait);
      this.last[site] = this.now();
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 20000);
      try {
        const res = await this.fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en,fr;q=0.8' }, signal: ctl.signal, redirect: 'follow' });
        if (res.status === 503) { const e = new Error('SITE_MAINTENANCE'); e.code = 'SITE_MAINTENANCE'; throw e; }
        if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
        let text = '';
        if (until && res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            text += dec.decode(value, { stream: true });
            if (until(text) || text.length > max) { reader.cancel().catch(() => {}); break; }
          }
        } else {
          text = await res.text();
        }
        return { text, url: res.url || url };
      } finally {
        clearTimeout(timer);
      }
    };
    const p = (this.chain[site] || Promise.resolve()).catch(() => {}).then(run);
    this.chain[site] = p;
    return p;
  }
}

// ---------------------------------------------------------------- dates de mise à jour

/** JSON data-item de la fiche TSR dont l'ID est `id`. */
function tsrItemJson(html, id) {
  const needle = `&quot;ID&quot;:&quot;${id}&quot;`;
  for (const m of String(html).matchAll(/data-item="([^"]*)"/g)) {
    if (!m[1].includes(needle) && !m[1].includes(`&quot;ID&quot;:${id},`)) continue;
    try {
      const o = JSON.parse(decode(m[1]));
      if (o && String(o.ID) === String(id)) return o;
    } catch { /* suivante */ }
  }
  return null;
}

function tsrUpdatedAt(html, id) {
  const o = tsrItemJson(html, id);
  if (!o) return null;
  const secs = [o.lastUpdated, o.fileUploadDate, o.publishDate].map(Number).filter(n => n > 0);
  return secs.length ? Math.max(...secs) * 1000 : null;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function mtsDate(s) {
  const m = decode(s).match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  if (!m || MONTHS[m[2].toLowerCase()] === undefined) return null;
  return Date.UTC(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
}

function mtsUpdatedAt(html) {
  const dates = [];
  for (const m of String(html).matchAll(/(?:Uploaded|Updated)(?:<\/strong>)?:\s*(?:<em>)?([^<]{6,40})/g)) {
    const d = mtsDate(m[1]);
    if (d) dates.push(d);
  }
  return dates.length ? Math.max(...dates) : null;
}

/** Date de dernière mise à jour d'un CC sur sa page, ou null si on ne sait pas la lire. */
async function fetchUpdatedAt(url, polite) {
  const src = siteOf(url);
  if (!src) return null;
  if (src.site === 'tsr') {
    const page = `${TSR}/downloads/details/id/${src.id}/`;
    const { text } = await polite.get('tsr', page, { until: s => tsrUpdatedAt(s, src.id) !== null, max: 900000 });
    return tsrUpdatedAt(text, src.id);
  }
  const { text } = await polite.get('mts', `${MTS}/d/${src.id}/`);
  return mtsUpdatedAt(text);
}

/**
 * Une mise à jour compte si elle date d'un jour après l'installation (les sites donnent
 * des dates au jour près), et si on ne l'a pas déjà marquée comme vue.
 */
function hasUpdate(item) {
  if (!item.siteUpdatedAt || !item.installedAt) return false;
  if (item.updSeen && item.updSeen >= item.siteUpdatedAt) return false;
  const installDay = new Date(item.installedAt); installDay.setHours(0, 0, 0, 0);
  return item.siteUpdatedAt >= installDay.getTime() + DAY;
}

// ---------------------------------------------------------------- créateurs

/** Créateur reconnu directement dans une adresse de page de créateur. */
function creatorFromUrl(url) {
  let m = String(url || '').match(/thesimsresource\.com\/(artists|members)\/([^/?#]+)/i);
  if (m) return { site: 'tsr', kind: m[1].toLowerCase(), name: decodeURIComponent(m[2]) };
  m = String(url || '').match(/modthesims\.info\/(?:m\/(\d+)|member\.php\?u=(\d+)|downloads\/[a-z0-9]+\/?\?(?:[^#]*&)?u=(\d+))/i);
  if (m) return { site: 'mts', id: m[1] || m[2] || m[3] };
  return null;
}

const creatorKey = c => c.site === 'tsr' ? `tsr:${c.name.toLowerCase()}` : `mts:${c.id}`;

function listingUrl(c) {
  return c.site === 'tsr'
    ? `${TSR}/${c.kind || 'artists'}/${encodeURIComponent(c.name)}/downloads/browse/category/sims4/`
    : `${MTS}/downloads/ts4/?u=${c.id}`;
}

function pageUrl(c) {
  return c.site === 'tsr' ? listingUrl(c) : `${MTS}/m/${c.id}`;
}

/** Les dernières créations d'un créateur (page 1, les plus récentes d'abord). */
async function fetchCreatorItems(c, polite) {
  const { text } = await polite.get(c.site, listingUrl(c));
  return c.site === 'tsr' ? parseListing(text) : parseMtsListing(text);
}

/**
 * Créateur à partir d'un lien (page du créateur ou page d'un de ses CC) ou d'un CC de la bibliothèque.
 * Chez TSR, un créateur est « artist » ou simple « member » : on essaie les deux.
 * @returns {Promise<{site, name, kind?, id?, items:object[]}|null>}
 */
async function resolveCreator(url, polite, hintName) {
  let c = creatorFromUrl(url);
  const src = c ? null : siteOf(url);
  if (!c && src && src.site === 'tsr') {
    const { text } = await polite.get('tsr', `${TSR}/downloads/details/id/${src.id}/`, { until: s => !!tsrItemJson(s, src.id), max: 900000 });
    const o = tsrItemJson(text, src.id);
    const name = (o && (o.creatorName || o.creator)) || hintName;
    if (!name) return null;
    c = { site: 'tsr', name };
  }
  if (!c && src && src.site === 'mts') {
    const { text } = await polite.get('mts', `${MTS}/d/${src.id}/`);
    const author = decode((text.match(/<meta property="og:author" content="([^"]*)"/i) || [])[1] || hintName || '');
    let id = null;
    for (const m of text.matchAll(/<a href="\/m\/(\d+)">([^<]+)<\/a>/g)) {
      if (!author || decode(m[2]).trim().toLowerCase() === author.trim().toLowerCase()) { id = m[1]; break; }
    }
    if (!id) return null;
    c = { site: 'mts', id, name: author || null };
  }
  if (!c) return null;

  if (c.site === 'tsr') {
    const kinds = c.kind ? [c.kind, c.kind === 'artists' ? 'members' : 'artists'] : ['artists', 'members'];
    for (const kind of kinds) {
      try {
        const items = await fetchCreatorItems({ ...c, kind }, polite);
        if (items.length) return { site: 'tsr', kind, name: items[0].creator || c.name, items };
      } catch (err) {
        if (err.code === 'SITE_MAINTENANCE') throw err;
      }
    }
    return null;
  }
  const items = await fetchCreatorItems(c, polite);
  return { site: 'mts', id: c.id, name: (items[0] && items[0].creator) || c.name || `#${c.id}`, items };
}

/** Garde ce qui est nouveau depuis la dernière visite ; `seen` est mis à jour. */
function freshItems(follow, items) {
  const seen = new Set(follow.seen || []);
  const fresh = items.filter(i => !seen.has(String(i.id)));
  follow.seen = [...items.map(i => String(i.id)), ...(follow.seen || [])].filter((v, i, a) => a.indexOf(v) === i).slice(0, 400);
  return fresh.map(i => ({ id: String(i.id), title: i.title, image: i.image || null, url: i.url, date: i.date || null, packs: i.packs || [] }));
}

module.exports = {
  Polite, siteOf, tsrUpdatedAt, mtsUpdatedAt, mtsDate, fetchUpdatedAt, hasUpdate,
  creatorFromUrl, creatorKey, listingUrl, pageUrl, fetchCreatorItems, resolveCreator, freshItems, DAY
};
