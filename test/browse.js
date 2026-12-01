'use strict';
// Tests de la navigation TSR, hors ligne (fausse page de liste) : node test/browse.js
const assert = require('assert');
const { TsrBrowser, parseListing } = require('../src/core/tsr-browse');
const { classifyTsr } = require('../src/core/taxonomy');

const enc = o => JSON.stringify(o).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const item = (id, slug, title, extra = {}) => `<div class="item-wrapper" data-item="${enc({
  ID: String(id), title, PrimaryCategory: slug, title_urlVersion: 't', creatorName: 'Créa', downloads: String(id * 10),
  publishDate: String(1790000000 + id), hasEarlyAccess: 0, featuredImage: '1',
  images: { 1: { small: { src: `/scaled/1/${id}.jpg` }, details: { src: `/scaled/1/d${id}.jpg` } } }, ...extra
})}"></div>`;

(async () => {
  let n = 0;
  const ok = (name, fn) => Promise.resolve(fn()).then(() => { n++; console.log('  ok  ' + name); });

  await ok('lit une page de liste TSR', () => {
    const [a] = parseListing(item(7, 'sims4-hair-hairstyles', 'MIRA_Kitchen__Toaster.package', { hasEarlyAccess: 1 }));
    assert.strictEqual(a.title, 'MIRA Kitchen Toaster');
    assert.strictEqual(a.image, 'https://www.thesimsresource.com/scaled/1/7.jpg');
    assert.strictEqual(a.url, 'https://www.thesimsresource.com/downloads/details/category/sims4-hair-hairstyles/title/t/id/7/');
    assert.strictEqual(a.earlyAccess, true);
    assert.strictEqual(a.downloads, 70);
  });

  await ok('corrige un objet mal rangé par son créateur', () => {
    assert.deepStrictEqual(classifyTsr({ slug: 'objects-furnishing-surfaces-counters', title: 'Pumpkin Latte Reading Corner - Zig Zag Shelf' }).subs, ['Salon']);
  });

  await ok('filtre par sous-rayon et pagine', async () => {
    const pages = {
      'sims4-hair-hairstyles/': item(1, 'sims4-hair-hairstyles', "Men's short hair") + item(2, 'sims4-hair-hairstyles', 'Long wavy hair', { description: 'Female teen to elder' }),
      'sims4-hair-hairstyles/page/2/': item(3, 'sims4-hair-hairstyles', 'Buzz cut', { keywords: 'male,short' }),
      'sims4-hair-hairstyles-male/': item(4, 'sims4-hair-hairstyles-male', 'Classic quiff')
    };
    const calls = [];
    const fetchImpl = async url => {
      const k = url.replace('https://www.thesimsresource.com/downloads/browse/category/', '');
      calls.push(k);
      return { ok: true, status: 200, text: async () => pages[k] || '' };
    };
    const b = new TsrBrowser({ fetchImpl });
    const r = await b.more({ category: 'Cheveux', sub: 'Homme' });
    assert.deepStrictEqual(r.items.map(i => i.id).sort(), ['1', '3', '4']);
    assert.ok(r.done);
    assert.ok(calls.every(c => !/search/.test(c)), 'jamais de page /search/ (interdite par robots.txt)');
    const before = calls.length;
    const f = await b.more({ category: 'Cheveux', sub: 'Femme', reset: true });
    assert.deepStrictEqual(f.items.map(i => i.id), ['2']);
    assert.ok(calls.length - before <= 3, 'les pages déjà lues viennent du cache');
  });

  await ok('site en maintenance : erreur à part, rien en cache', async () => {
    const page = '<html><body><h1>We are working to tidy things up</h1><p>We will be back online soon.</p></body></html>';
    let n = 0;
    const fetchImpl = async () => { n++; return { ok: true, status: 200, text: async () => page }; };
    const b = new TsrBrowser({ fetchImpl });
    await assert.rejects(() => b.more({ category: 'Cheveux', sub: 'Homme' }), /SITE_MAINTENANCE/);
    const before = n;
    await assert.rejects(() => b.more({ category: 'Cheveux', sub: 'Homme', reset: true }), /SITE_MAINTENANCE/);
    assert.ok(n > before, 'la page d\'attente ne reste pas en cache');
    const b503 = new TsrBrowser({ fetchImpl: async () => ({ ok: false, status: 503, text: async () => '' }) });
    await assert.rejects(() => b503.more({ category: 'Cheveux', sub: 'Homme' }), /SITE_MAINTENANCE/);
  });

  await ok('Mod The Sims : lit une liste, filtre par sous-rayon, pagine', async () => {
    const { MtsBrowser, parseMtsListing, mtsItemId } = require('../src/core/mts-browse');
    const card = (id, title, views) => `<li data-component="" class="smol-card-component">
      <img class='featuredimage' loading='lazy' src='//thumbs2.modthesims2.com/img/${id}.largethumb.png' />
      <p class="downloadtitle clamped"><a href='/d/${id}/slug-${id}.html' title="">${title}</a></p>
      <p class="downloadcreator">by <span class="downloadcreatorname"><strong><a href="/m/1">RoseO&#039;Blood</a></strong></span></p>
      <span><i class="fa-light fa-eye fa-lg" title="Views"></i> ${views}</span>
      <p class="forumtitles"><a href="#">Hair</a> &raquo; <a href="#">Female</a></p></li>`;
    const [a] = parseMtsListing(card(696822, 'Alpha &amp; Omega', '3.3k'));
    assert.deepStrictEqual([a.id, a.title, a.creator, a.views, a.url, a.image, a.path.join('>')],
      ['696822', 'Alpha & Omega', "RoseO'Blood", 3300, 'https://modthesims.info/d/696822/slug-696822.html', 'https://thumbs2.modthesims2.com/img/696822.largethumb.png', 'Hair>Female']);
    assert.strictEqual(mtsItemId('https://modthesims.info/download.php?t=696822'), '696822');
    assert.strictEqual(mtsItemId('https://modthesims.info/d/12345/x.html'), '12345');

    const calls = [];
    const fetchImpl = async url => {
      calls.push(url);
      const p = Number(url.match(/page\/(\d+)/)[1]);
      const cards = Array.from({ length: p === 1 ? 20 : 3 }, (_, k) => card(p * 100 + k, 'CC ' + k, '1'));
      return { ok: true, status: 200, text: async () => cards.join('') + (p === 1 ? '<a title="Next Page - Results">Next</a>' : '') };
    };
    const b = new MtsBrowser({ fetchImpl });
    const r1 = await b.more({ category: 'Construction', sub: 'Sols' });
    assert.strictEqual(r1.items.length, 20);
    assert.ok(!r1.done);
    assert.ok(/\/downloads\/ts4\/406\/page\/1\/\?.*threadcategory=Floor\+Covering/.test(calls[0]), calls[0]);
    const r2 = await b.more({ category: 'Construction', sub: 'Sols' });
    assert.strictEqual(r2.items.length, 3);
    assert.ok(r2.done);
    await b.more({ category: 'Cheveux', order: 'popular' });
    assert.ok(calls.some(u => /\/372\/page\/1\/\?.*csort=7/.test(u)), 'tri par téléchargements');
    assert.ok(MtsBrowser.tree().every(r => r.subs.every(s => typeof s === 'string')));
  });

  await ok('CurseForge : masqué sans clé, recherche par catégories avec clé', async () => {
    const { CurseForgeBrowser, cfSlug } = require('../src/core/cf-browse');
    assert.strictEqual(new CurseForgeBrowser({ key: null }).available, false);
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, key: opts.headers['x-api-key'] });
      if (url.includes('/v1/categories')) {
        return { ok: true, status: 200, json: async () => ({ data: [
          { id: 1, name: 'Mods', isClass: true }, { id: 10, name: 'Hair', classId: 1 }, { id: 11, name: 'Chairs', classId: 1 }, { id: 12, name: 'Script Mods', classId: 1 }
        ] }) };
      }
      return { ok: true, status: 200, json: async () => ({
        data: [{ id: 5, name: 'Long Hair', authors: [{ name: 'Ana' }], logo: { thumbnailUrl: 'https://media.forgecdn.net/5.png' }, links: { websiteUrl: 'https://www.curseforge.com/sims4/create-a-sim/long-hair' }, downloadCount: 1200 }],
        pagination: { index: 0, pageSize: 24, resultCount: 1, totalCount: 1 }
      }) };
    };
    const b = new CurseForgeBrowser({ key: 'test-key', fetchImpl });
    const tree = await b.tree();
    assert.deepStrictEqual(tree.map(r => r.name), ['Cheveux', 'Meubles et objets', 'Mods de gameplay']);
    const r = await b.more({ category: 'Cheveux', order: 'popular' });
    assert.deepStrictEqual([r.items[0].title, r.items[0].creator, r.items[0].downloads, r.done], ['Long Hair', 'Ana', 1200, true]);
    const search = calls.find(c => c.url.includes('/mods/search'));
    assert.ok(/gameId=78062/.test(search.url) && /categoryIds=%5B10%5D/.test(search.url) && /sortField=6/.test(search.url), search.url);
    assert.ok(calls.every(c => c.key === 'test-key'));
    assert.strictEqual(cfSlug('https://www.curseforge.com/sims4/create-a-sim/long-hair'), 'long-hair');
  });

  console.log(`\n${n} test(s) réussi(s)`);
})().catch(e => { console.error('  FAIL', e); process.exitCode = 1; });
