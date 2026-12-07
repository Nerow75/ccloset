'use strict';
// Liste de CC à partager : une page HTML autonome, lisible par n'importe qui (liens vers
// chaque CC, classés par catégorie), qui contient aussi ses données en JSON pour que
// CCloset puisse l'ouvrir et dire ce qui manque.

const { siteOf } = require('./watch');

const MARK = 'ccloset-list';

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Ce qu'on garde d'un CC de la bibliothèque. */
function entryOf(item, label = s => s) {
  return {
    name: item.name,
    creator: item.creator || null,
    url: item.sourceUrl || null,
    category: item.category ? label(item.category) : null,
    sub: item.subcategory ? label(item.subcategory) : null,
    packs: item.packs && item.packs.length ? item.packs : undefined,
    script: item.hasScript || undefined
  };
}

/**
 * @param {object[]} entries  entryOf(...) + thumb (data: URI) facultatif
 * @param {object} o  { t (textes), lang, packName(code) }
 */
function buildListHtml(entries, o) {
  const { t, lang = 'fr', packName = c => c } = o;
  const groups = new Map();
  for (const e of entries) {
    const k = e.category || t('share.other');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const data = JSON.stringify({ v: 1, app: 'CCloset', at: o.at || Date.now(), items: entries.map(({ thumb, ...e }) => e) })
    .replace(/</g, '\\u003c');
  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(o.at || Date.now());
  const row = e => `
      <li>
        <div class="th">${e.thumb ? `<img src="${e.thumb}" alt="">` : ''}</div>
        <div class="tx">
          <strong>${esc(e.name)}</strong>
          <small>${[e.creator ? esc(t('share.by', { n: e.creator })) : '', e.sub ? esc(e.sub) : '', e.script ? 'Script' : '', e.packs ? esc(e.packs.map(packName).join(', ')) : ''].filter(Boolean).join(' · ')}</small>
        </div>
        ${e.url ? `<a class="go" href="${esc(e.url)}" target="_blank" rel="noopener">${esc(t('share.get'))}</a>` : `<span class="no">${esc(t('share.noLink'))}</span>`}
      </li>`;
  return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="CCloset">
<title>${esc(o.title)}</title>
<style>
  :root { --bg:#faf8fa; --surface:#fff; --ink:#1c1520; --muted:#74687a; --line:#ece4ea; --accent:#c92a6a; --soft:#fceaf2; color-scheme: light dark; }
  @media (prefers-color-scheme: dark) { :root { --bg:#121014; --surface:#1a171c; --ink:#f1ecf2; --muted:#9a8f9e; --line:#2a252d; --accent:#ff7ab6; --soft:#3a1a2b; } }
  body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.5 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif; }
  .wrap { max-width:760px; margin:0 auto; padding:40px 16px 64px; }
  .eyebrow { color:var(--accent); font-weight:600; font-size:13px; }
  h1 { font:600 30px/1.15 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif; margin:6px 0 8px; }
  .lede { color:var(--muted); margin:0 0 8px; }
  h2 { font-size:17px; margin:28px 0 10px; }
  ul { list-style:none; margin:0; padding:0; display:grid; gap:8px; }
  li { display:grid; grid-template-columns:52px minmax(0,1fr) auto; gap:12px; align-items:center; padding:8px 12px 8px 8px; background:var(--surface); border:1px solid var(--line); border-radius:12px; }
  .th { width:52px; height:52px; border-radius:8px; overflow:hidden; background:var(--soft); }
  .th img { width:100%; height:100%; object-fit:cover; display:block; }
  .tx { min-width:0; }
  .tx strong { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .tx small { color:var(--muted); }
  .go { background:var(--accent); color:#fff; text-decoration:none; font-weight:600; font-size:13px; padding:7px 12px; border-radius:999px; white-space:nowrap; }
  .no { color:var(--muted); font-size:13px; }
  .foot { margin-top:32px; color:var(--muted); font-size:13px; }
  @media (max-width:520px) { li { grid-template-columns:44px minmax(0,1fr); } .th { width:44px; height:44px; } .go, .no { grid-column:2; justify-self:start; } }
</style>
</head>
<body>
<div class="wrap">
  <span class="eyebrow">CCloset</span>
  <h1>${esc(o.title)}</h1>
  <p class="lede">${esc(t('share.lede', { n: entries.length, d: date }))}</p>
${[...groups].map(([g, list]) => `  <h2>${esc(g)} <span class="lede">(${list.length})</span></h2>
  <ul>${list.map(row).join('')}
  </ul>`).join('\n')}
  <p class="foot">${esc(t('share.foot'))}</p>
</div>
<script type="application/json" id="${MARK}">${data}</script>
</body>
</html>
`;
}

/** Lit une liste produite par buildListHtml (ou son JSON seul). null si ce n'en est pas une. */
function parseList(text) {
  const s = String(text || '');
  const m = s.match(new RegExp(`<script type="application/json" id="${MARK}">([\\s\\S]*?)</script>`));
  let o;
  try { o = JSON.parse(m ? m[1] : s); } catch { return null; }
  if (!o || o.app !== 'CCloset' || !Array.isArray(o.items)) return null;
  return {
    at: Number(o.at) || null,
    items: o.items.filter(e => e && typeof e.name === 'string').slice(0, 5000).map(e => ({
      name: String(e.name).slice(0, 200),
      creator: e.creator ? String(e.creator).slice(0, 100) : null,
      url: /^https?:\/\//i.test(e.url || '') ? String(e.url) : null,
      category: e.category ? String(e.category).slice(0, 80) : null,
      sub: e.sub ? String(e.sub).slice(0, 80) : null,
      packs: Array.isArray(e.packs) ? e.packs.map(String).slice(0, 20) : [],
      script: !!e.script
    }))
  };
}

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Pour chaque entrée de la liste, l'id du CC déjà installé qui lui correspond (ou null). */
function matchInstalled(entries, items) {
  const bySite = new Map();
  const byName = new Map();
  for (const it of items) {
    const s = siteOf(it.sourceUrl);
    if (s) bySite.set(`${s.site}:${s.id}`, it.id);
    if (it.sourceUrl) bySite.set(it.sourceUrl, it.id);
    byName.set(norm(it.name) + '|' + norm(it.creator), it.id);
  }
  return entries.map(e => {
    const s = siteOf(e.url);
    return (s && bySite.get(`${s.site}:${s.id}`)) || (e.url && bySite.get(e.url)) || byName.get(norm(e.name) + '|' + norm(e.creator)) || null;
  });
}

module.exports = { entryOf, buildListHtml, parseList, matchInstalled, MARK };
