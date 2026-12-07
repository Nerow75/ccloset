'use strict';
// Tests du circuit d'installation sans Electron : node test/run.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const assert = require('assert');
const { execFileSync } = require('child_process');

const { installDownload, setEnabled, itemDir } = require('../src/core/installer');
const { extractThumbnail } = require('../src/core/dbpf');
const { findSimsUserDirs, ensureModsDir, layout } = require('../src/core/paths');
const { readZoneInfo } = require('../src/core/zone');
const { readModOptions, enableMods } = require('../src/core/options');
const { Store } = require('../src/core/store');
const { tsrItemId, candidatePages } = require('../src/core/preview');
const { categoryFromUrl, categoryFromPackage, categorize } = require('../src/core/categorize');
const { classifyTsr, subFor } = require('../src/core/taxonomy');

const { makePackage, makeRar, PNG } = require('./fixtures');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n       ')); process.exitCode = 1; }
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rcc-test-'));
  const docs = path.join(root, 'Documents');
  const simsDir = path.join(docs, 'Electronic Arts', 'Les Sims 4'); // espaces insécables comme le vrai
  fs.mkdirSync(path.join(simsDir, 'saves'), { recursive: true });
  fs.writeFileSync(path.join(simsDir, 'Options.ini'), '[options]\r\nmodsdisabled = 1\r\n\r\nscriptmodsenabled = 0\r\n');
  const sims3 = path.join(docs, 'Electronic Arts', 'Les Sims 3');
  fs.mkdirSync(path.join(sims3, 'saves'), { recursive: true }); fs.mkdirSync(path.join(sims3, 'Mods'));
  const dl = path.join(root, 'Downloads'); fs.mkdirSync(dl);

  const paths = layout(simsDir);
  const store = new Store(path.join(root, 'app', 'library.json'), { removeAfterInstall: true });
  const trashed = [];
  const ctx = {
    paths, store, cacheDir: path.join(root, 'app', 'previews'), settings: store.settings,
    trash: async p => { trashed.push(p); fs.rmSync(p, { force: true }); },
    fetchPreview: async zone => zone.referrerUrl && /1798232/.test(zone.referrerUrl)
      ? { pageUrl: 'https://www.thesimsresource.com/members/DOLilac/downloads/details/category/sims4-clothing-female-elder-everyday/title/x/id/1798232/', name: 'Rebel Heart Set', creator: 'DOLilac', image: { ext: 'jpg', data: Buffer.alloc(2000, 1) } }
      : null
  };

  console.log('CCloset : tests');

  await test('détecte le dossier Sims 4 (espaces insécables), ignore les Sims 3', () => {
    const found = findSimsUserDirs(docs).filter(d => d.path.startsWith(root));
    assert.strictEqual(found.length, 1);
    assert.strictEqual(found[0].path, simsDir);
    assert.strictEqual(found[0].name, 'Les Sims 4');
    ensureModsDir(simsDir);
    assert.ok(fs.readFileSync(path.join(paths.modsDir, 'Resource.cfg'), 'utf8').includes('*/*/*/*/*.package'));
  });

  await test('lit et corrige les options mods du jeu', () => {
    assert.deepStrictEqual(readModOptions(paths.optionsIni), { modsEnabled: false, scriptModsEnabled: false });
    enableMods(paths.optionsIni);
    assert.deepStrictEqual(readModOptions(paths.optionsIni), { modsEnabled: true, scriptModsEnabled: true });
    assert.ok(fs.existsSync(paths.optionsIni + '.ccloset.bak'));
  });

  await test('extrait la miniature d\'un .package', () => {
    const f = path.join(root, 't.package'); fs.writeFileSync(f, makePackage(7));
    const t = extractThumbnail(f);
    assert.strictEqual(t.ext, 'png');
    assert.ok(t.data.subarray(0, 8).equals(PNG.subarray(0, 8)));
  });

  await test('reconnaît les URL TSR', () => {
    assert.strictEqual(tsrItemId('https://www.thesimsresource.com/downloads/download/itemId/1798232/'), '1798232');
    assert.strictEqual(tsrItemId('https://www.thesimsresource.com/members/X/downloads/details/category/a/title/b/id/1798240/'), '1798240');
    assert.deepStrictEqual(candidatePages({ referrerUrl: 'https://www.thesimsresource.com/downloads/download/itemId/55555/' }), ['https://www.thesimsresource.com/downloads/55555']);
  });

  let pkgItem;
  await test('installe un .package TSR avec la page d\'origine (Zone.Identifier)', async () => {
    const f = path.join(dl, 'TSR_rebel_heart_bottom.package');
    fs.writeFileSync(f, makePackage(1));
    fs.writeFileSync(f + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://www.thesimsresource.com/downloads/download/itemId/1798232/\r\nHostUrl=https://cdn.example/f.package\r\n');
    assert.ok(readZoneInfo(f).referrerUrl.includes('1798232'));
    const r = await installDownload(f, ctx);
    assert.strictEqual(r.status, 'installed', r.message);
    pkgItem = r.item;
    assert.strictEqual(pkgItem.name, 'Rebel Heart Set');
    assert.strictEqual(pkgItem.creator, 'DOLilac');
    assert.ok(fs.existsSync(path.join(paths.modsDir, 'Vêtements', 'Femme', 'Rebel Heart Set', 'TSR_rebel_heart_bottom.package')));
    assert.ok(!fs.existsSync(f), 'le fichier a quitté Téléchargements');
    assert.ok(pkgItem.preview.endsWith('.jpg'));
    assert.strictEqual(pkgItem.category, 'Vêtements');
    assert.strictEqual(pkgItem.subcategory, 'Femme');
  });

  await test('refuse un doublon', async () => {
    const f = path.join(dl, 'TSR_rebel_heart_bottom (1).package');
    fs.writeFileSync(f, makePackage(1));
    const r = await installDownload(f, ctx);
    assert.strictEqual(r.status, 'duplicate');
    assert.strictEqual(store.items.length, 1);
  });

  await test('installe un .zip (package + script + Tray + archive imbriquée), sans aperçu web', async () => {
    const AdmZip = require('adm-zip');
    const inner = new AdmZip(); inner.addFile('deep/inner.package', makePackage(3));
    const zip = new AdmZip();
    zip.addFile('Mon Set/part1.package', makePackage(2));
    zip.addFile('Mon Set/scripts/mod.ts4script', Buffer.from('PK-fake-script'));
    zip.addFile('Mon Set/Lot/0x00000000123.trayitem', Buffer.from('tray'));
    zip.addFile('Mon Set/readme.txt', Buffer.from('hello'));
    zip.addFile('__MACOSX/Mon Set/._part1.package', Buffer.from('junk'));
    zip.addFile('../../evil.package', makePackage(9));
    zip.addFile('bundle.zip', inner.toBuffer());
    const f = path.join(dl, 'Mon_super_set.zip'); zip.writeZip(f);
    const r = await installDownload(f, ctx);
    assert.strictEqual(r.status, 'installed', r.message);
    const dir = path.join(paths.modsDir, '[Script] Mon super set'); // 1 seul niveau pour le script
    const files = fs.readdirSync(dir).sort();
    assert.deepStrictEqual(files, ['evil.package', 'inner.package', 'mod.ts4script', 'part1.package']);
    assert.ok(fs.existsSync(path.join(paths.trayDir, '0x00000000123.trayitem')));
    assert.ok(!fs.existsSync(path.join(root, 'evil.package')) && !fs.existsSync(path.join(docs, 'evil.package')));
    assert.ok(r.item.hasScript);
    assert.ok(r.item.preview.endsWith('.png'), 'miniature tirée du .package');
    assert.ok(trashed.includes(f));
  });

  await test('installe un .7z', async () => {
    const src = path.join(root, '7src'); fs.mkdirSync(path.join(src, 'a', 'b'), { recursive: true });
    fs.writeFileSync(path.join(src, 'a', 'b', 'hair.package'), makePackage(4, { casName: 'yfHair_EP01_LongWavy' }));
    const f = path.join(dl, 'Coiffure.7z');
    execFileSync(require('7zip-bin').path7za, ['a', f, path.join(src, '*'), '-r'], { stdio: 'ignore' });
    const r = await installDownload(f, ctx);
    assert.strictEqual(r.status, 'installed', r.message);
    assert.ok(fs.existsSync(path.join(paths.modsDir, 'Cheveux', 'Femme', 'Coiffure', 'hair.package')), 'préfixe EA "yf" = femme');
  });

  await test('installe un .rar', async () => {
    const f = path.join(dl, 'Robe_soiree.rar');
    fs.writeFileSync(f, makeRar([['Robe/robe.package', makePackage(5)], ['Robe\\sous\\robe2.package', makePackage(6)], ['Robe/lisez-moi.txt', Buffer.from('x')]]));
    const r = await installDownload(f, ctx);
    assert.strictEqual(r.status, 'installed', r.message);
    assert.deepStrictEqual(fs.readdirSync(path.join(paths.modsDir, 'Vêtements', 'Robe soiree')), ['robe.package', 'robe2.package']);
  });

  await test('devine la catégorie (URL TSR, contenu du .package, nom)', () => {
    const tsr = slug => categoryFromUrl(`https://www.thesimsresource.com/members/A/downloads/details/category/sims4-${slug}/title/x/id/1/`);
    assert.strictEqual(tsr('hair-hairstyles'), 'Cheveux');
    assert.strictEqual(tsr('hair-facial-beards'), 'Cheveux');
    assert.strictEqual(tsr('makeup-female-lipstick'), 'Maquillage');
    assert.strictEqual(tsr('makeup-female-eyecolors'), 'Peau et yeux');
    assert.strictEqual(tsr('skintones'), 'Peau et yeux');
    assert.strictEqual(tsr('accessories-female-earrings'), 'Accessoires');
    assert.strictEqual(tsr('shoes'), 'Chaussures');
    assert.strictEqual(tsr('clothing-female-elder-everyday'), 'Vêtements');
    assert.strictEqual(tsr('objects'), 'Meubles et objets');
    assert.strictEqual(tsr('objectrecolors-furnishing-comfort-beds'), 'Meubles et objets');
    assert.strictEqual(tsr('sets-objects-adultbedroom'), 'Meubles et objets');
    assert.strictEqual(tsr('sets-makeup'), 'Maquillage');
    assert.strictEqual(tsr('floors'), 'Construction');
    assert.strictEqual(tsr('walls'), 'Construction');
    assert.strictEqual(tsr('terrainpaint'), 'Construction');
    assert.strictEqual(tsr('lots-residential'), 'Lots et Sims');
    assert.strictEqual(tsr('pets'), 'Animaux');
    assert.strictEqual(tsr('mods'), 'Mods de gameplay');
    const pkg = (n, o) => { const f = path.join(root, n); fs.writeFileSync(f, makePackage(60, o)); return f; };
    assert.strictEqual(categoryFromPackage(pkg('a.package', { casName: 'yfLipstick_Matte' })), 'Maquillage');
    assert.strictEqual(categoryFromPackage(pkg('a2.package', { casName: 'yfHair_EP01_LongWavy' })), 'Cheveux');
    assert.strictEqual(categoryFromPackage(pkg('b.package', { casName: 'ymShoes_Boots' })), 'Chaussures');
    assert.strictEqual(categoryFromPackage(pkg('c.package', { casName: 'yuEyebrows_Soft' })), 'Peau et yeux');
    assert.strictEqual(categoryFromPackage(pkg('d.package', { casName: 'yfTop_Crop' })), 'Vêtements');
    assert.strictEqual(categoryFromPackage(pkg('e.package', { type: 0x319e4f1d })), 'Meubles et objets');
    assert.strictEqual(categorize({ packages: [], name: 'Canapé sofa moderne' }), 'Meubles et objets');
    assert.strictEqual(categorize({ packages: [], name: 'truc' }), 'Autres');
    assert.strictEqual(categorize({ urls: ['https://www.thesimsresource.com/members/A/downloads/details/category/sims4-lots-residential/title/x/id/1/'], packages: [pkg('l.package')], name: 'Villa' }), 'Lots et Sims');
    assert.strictEqual(categorize({ packages: [pkg('f.package')], name: 'cheveux bouclés sans source' }), 'Cheveux');
    assert.strictEqual(categorize({ packages: [pkg('g.package')], name: 'Robe de soirée' }), 'Vêtements');
    assert.strictEqual(categorize({ packages: [pkg('h.package')], name: 'xyz' }), 'Vêtements');
    assert.strictEqual(categorize({ packages: [], name: "Boucles d'oreilles dorées" }), 'Accessoires');
    assert.strictEqual(categorize({ packages: [], name: 'Canapé moderne' }), 'Meubles et objets');
  });

  await test('classe dans une arborescence claire (genre, âge, pièce)', () => {
    const c = (slug, title, description = '', keywords = '') => { const r = classifyTsr({ slug, title, description, keywords }); return r && r.category + ' > ' + r.subs.join('+'); };
    assert.strictEqual(c('hair-hairstyles', "S-CLUB Men's short hair"), 'Cheveux > Homme');
    assert.strictEqual(c('hair-hairstyles', 'Nikita Hair', 'A messy, high bun hairstyle. Teen - Elder'), 'Cheveux > Femme');
    assert.strictEqual(c('hair-hairstyles', 'Athena V1 - Toddler Conversion'), 'Cheveux > Bambin et bébé');
    assert.strictEqual(c('hair-hairstyles', 'Mini Vivienne - Child Hairstyle'), 'Cheveux > Enfant');
    assert.strictEqual(c('hair-hairstyles', 'Kerionne Hair', 'For female and male frames!'), 'Cheveux > Femme+Homme');
    assert.strictEqual(c('hair-hairstyles', 'Charles Beard'), 'Cheveux > Barbes et moustaches');
    assert.strictEqual(c('hair-hairstyles-male', 'Troy'), 'Cheveux > Homme');
    assert.strictEqual(c('clothing-male-elder-everyday', 'Camino Jacket'), 'Vêtements > Homme');
    assert.strictEqual(c('clothing-female-toddler', 'Bikini'), 'Vêtements > Bambin et bébé');
    assert.strictEqual(c('shoes', 'Retro suede boots Male'), 'Chaussures > Homme');
    assert.strictEqual(c('accessories-female-earrings', 'Hoop'), 'Accessoires > Bijoux');
    assert.strictEqual(c('makeup-female-eyecolors', 'Esme Eyes'), 'Peau et yeux > Yeux (lentilles)');
    assert.strictEqual(c('makeup-female-lipstick', 'Esme Lipstick'), 'Maquillage > Lèvres');
    assert.strictEqual(c('objects-furnishing-decor-clutter', 'Pittsburgh Soap Dispenser'), 'Meubles et objets > Salle de bain');
    assert.strictEqual(c('objects-furnishing-decor-clutter', 'MIRA Kitchen Collection Toaster'), 'Meubles et objets > Cuisine');
    assert.strictEqual(c('objects-furnishing-comfort-beds', 'Julietta - kids bed single'), "Meubles et objets > Chambre d'enfant");
    assert.strictEqual(c('objects-furnishing-comfort-beds', 'Tiffany bed'), 'Meubles et objets > Chambre');
    assert.strictEqual(c('objects-furnishing-plumbing-sinks', 'Marble Sink'), 'Meubles et objets > Salle de bain');
    assert.strictEqual(c('objects-furnishing', 'Lux Royale - Sofa'), 'Meubles et objets > Salon');
    assert.strictEqual(c('objects-buildmode-windows', 'Arch window'), 'Construction > Portes et fenêtres');
    assert.strictEqual(c('rooms-kitchen', 'Ronia - Kitchen'), 'Lots et Sims > Pièces');
    assert.strictEqual(c('pets-accessories-dogs', 'Collar'), 'Animaux > Chiens');
    assert.strictEqual(c('mods-poses', 'Pal poses'), 'Poses et animations > ');
    assert.strictEqual(subFor('Cheveux', 'Coupe courte', 'ym Hair Short'), 'Homme');
    assert.strictEqual(subFor('Cheveux', 'Coupe courte homme'), 'Homme');
    assert.strictEqual(subFor('Meubles et objets', 'Frigo rétro cuisine'), 'Cuisine');
    assert.strictEqual(subFor('Vêtements', 'Robe soiree'), null);
  });

  await test('sans tri par catégorie, tout va à la racine de Mods', async () => {
    const f = path.join(dl, 'Sans_tri.package'); fs.writeFileSync(f, makePackage(70));
    const r = await installDownload(f, { ...ctx, settings: { ...ctx.settings, sortByCategory: false } });
    assert.ok(fs.existsSync(path.join(paths.modsDir, 'Sans tri', 'Sans_tri.package')));
    store.removeItem(r.item.id);
  });

  await test('en anglais, les nouveaux dossiers de catégorie sont traduits', async () => {
    const I18N = require('../src/renderer/i18n');
    const en = I18N.create('en');
    const f = path.join(dl, 'TSR_rebel_heart_en.package');
    fs.writeFileSync(f, makePackage(71));
    fs.writeFileSync(f + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://www.thesimsresource.com/downloads/download/itemId/1798232/\r\n');
    const r = await installDownload(f, { ...ctx, label: en.label });
    assert.strictEqual(r.status, 'installed', r.message);
    assert.strictEqual(r.item.category, 'Vêtements', 'la catégorie stockée reste l\'identifiant français');
    assert.ok(fs.existsSync(path.join(paths.modsDir, 'Clothing', 'Female', 'Rebel Heart Set', 'TSR_rebel_heart_en.package')));
    fs.rmSync(path.join(paths.modsDir, 'Clothing'), { recursive: true, force: true });
    store.removeItem(r.item.id);
  });

  await test('les textes existent dans les deux langues, le dossier désactivé existant est gardé', () => {
    const I18N = require('../src/renderer/i18n');
    // Chaque clé (minuscule en tête, contrairement aux catégories) apparaît une fois en fr et une fois en en.
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
    const seen = {};
    for (const m of src.matchAll(/^\s+'([a-z][a-zA-Z0-9.]*)':/gm)) seen[m[1]] = (seen[m[1]] || 0) + 1;
    assert.deepStrictEqual(Object.keys(seen).filter(k => seen[k] !== 2), []);
    assert.ok(Object.keys(seen).length > 100);
    assert.strictEqual(I18N.pick('auto', 'fr-CA'), 'fr');
    assert.strictEqual(I18N.pick('auto', 'en-GB'), 'en');
    assert.strictEqual(I18N.pick('fr', 'en-US'), 'fr');
    fs.mkdirSync(path.join(simsDir, 'Mods désactivés'), { recursive: true });
    assert.ok(layout(simsDir, 'Disabled Mods').disabledDir.endsWith('Mods désactivés'));
  });

  await test('assistant 50/50 : trouve le coupable en log2(n) essais, puis remet tout', () => {
    const FF = require('../src/core/fiftyfifty');
    // 37 CC activés, 3 déjà désactivés par le joueur, 1 sans dossier (Tray seul)
    const items = Array.from({ length: 40 }, (_, k) => ({ id: 'c' + k, folder: 'F' + k, enabled: k >= 3 }));
    items.push({ id: 'tray', folder: null, enabled: true });
    for (const culprit of ['c3', 'c20', 'c39']) {
      let ff = FF.start(items);
      assert.strictEqual(ff.total, 37);
      let guard = 0;
      while (!ff.culprit && guard++ < 20) {
        const want = FF.desired(ff);
        assert.ok(!want.c0 && !want.c1 && !want.c2, 'les CC déjà désactivés restent désactivés');
        ff = FF.answer(ff, want[culprit]); // le problème n'existe que si le coupable est activé
      }
      assert.strictEqual(ff.culprit, culprit);
      assert.ok(ff.step <= FF.estimate(37), `${ff.step} essais pour 37 CC`);
      const kept = FF.desired(FF.finish(ff, 'keepOff'));
      assert.strictEqual(kept[culprit], false);
      assert.strictEqual(Object.values(kept).filter(v => !v).length, 4, 'seul le coupable change');
      const back = FF.desired(FF.finish(ff, 'cancel'));
      assert.deepStrictEqual(back, Object.fromEntries(items.filter(i => i.folder).map(i => [i.id, i.enabled])));
      assert.ok(!('tray' in back), 'un CC sans dossier ne bouge jamais');
    }
  });

  await test('lit la version du jeu dans GameVersion.txt', () => {
    const { readGameVersion } = require('../src/core/options');
    assert.strictEqual(readGameVersion(simsDir), null);
    fs.writeFileSync(path.join(simsDir, 'GameVersion.txt'), Buffer.concat([Buffer.from([14, 0, 0, 0]), Buffer.from('1.116.223.1030')]));
    assert.strictEqual(readGameVersion(simsDir), '1.116.223.1030');
  });

  await test('ignore une archive sans contenu Sims', async () => {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(); zip.addFile('photo.jpg', Buffer.alloc(10));
    const f = path.join(dl, 'vacances.zip'); zip.writeZip(f);
    const r = await installDownload(f, ctx);
    assert.strictEqual(r.status, 'ignored');
    assert.ok(fs.existsSync(f), 'le fichier reste en place');
  });

  await test('désactive puis réactive un CC', () => {
    const it = store.getItem(pkgItem.id);
    let folder = setEnabled(it, false, paths);
    store.updateItem(it.id, { enabled: false, folder });
    assert.strictEqual(folder, path.join('Vêtements', 'Femme', 'Rebel Heart Set'));
    assert.ok(fs.existsSync(path.join(paths.disabledDir, 'Vêtements', 'Femme', 'Rebel Heart Set', 'TSR_rebel_heart_bottom.package')));
    assert.ok(!fs.existsSync(path.join(paths.modsDir, 'Vêtements', 'Femme')), 'dossier de sous-catégorie vide supprimé');
    assert.ok(!fs.existsSync(path.join(paths.modsDir, folder)));
    folder = setEnabled(it, true, paths);
    store.updateItem(it.id, { enabled: true, folder });
    assert.ok(fs.existsSync(path.join(itemDir(it, paths), 'TSR_rebel_heart_bottom.package')));
  });

  await test('la bibliothèque est persistée', () => {
    const again = new Store(path.join(root, 'app', 'library.json'), {});
    assert.strictEqual(again.items.length, 4);
  });

  await test('repère le CC déjà installé et le regroupe sans se tromper', () => {
    const { scanUnmanaged } = require('../src/core/adopt');
    const sd = path.join(root, 'Adopt', 'Les Sims 4');
    const ap = layout(sd);
    const put = (rel, seed = 1) => { const f = path.join(ap.modsDir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, makePackage(seed)); return f; };
    put('robe_libre.package', 1);
    put('Mon Set/monset_haut.package', 2); put('Mon Set/monset_bas.package', 3);
    put('Vrac/robe.package', 4); put('Vrac/canape.package', 5);
    fs.writeFileSync(path.join(ap.modsDir, 'Mon Set', 'lisez-moi.txt'), 'merci');
    for (let i = 0; i < 10; i++) put(`Cheveux/coiffure_${i}.package`, 10 + i);
    put('Parent/a.package', 30); put('Parent/Enfant/b.package', 31);
    put('Suivi/deja.package', 40);
    const units = scanUnmanaged(ap, [{ folder: 'Suivi', enabled: true }]);
    const rels = units.map(u => u.rel).sort();
    assert.ok(rels.includes('robe_libre.package'), 'fichier posé à la racine');
    assert.ok(rels.includes('Mon Set'), 'petit dossier = un CC');
    assert.strictEqual(units.find(u => u.rel === 'Mon Set').files.length, 2);
    assert.strictEqual(units.filter(u => u.rel.startsWith('Cheveux')).length, 10, 'gros dossier = un CC par fichier');
    assert.ok(rels.includes(path.join('Parent', 'Enfant')), 'sous-dossier groupé');
    assert.ok(rels.includes(path.join('Parent', 'a.package')), 'dossier parent jamais groupé');
    assert.ok(!rels.some(r => r.startsWith('Suivi')), 'CC déjà suivi exclu');
    assert.ok(rels.includes(path.join('Vrac', 'robe.package')), 'fichiers sans rapport : un CC chacun');
    assert.strictEqual(units.length, 1 + 1 + 2 + 10 + 2);
  });

  await test('reprend le CC existant : rangé, laissé en place, doublons ignorés', async () => {
    const { scanUnmanaged, adoptUnits } = require('../src/core/adopt');
    const sd = path.join(root, 'Adopt', 'Les Sims 4');
    const ap = layout(sd);
    const st = new Store(path.join(root, 'Adopt', 'library.json'), {});
    st.data.items.push({ id: 'x', folder: 'Suivi', enabled: true, hashes: [], files: [] });
    const actx = { paths: ap, store: st, cacheDir: path.join(root, 'Adopt', 'previews') };
    // Un doublon exact d'un CC déjà connu : pas de deuxième carte.
    const crypto = require('crypto');
    st.data.items[0].hashes = [crypto.createHash('sha1').update(fs.readFileSync(path.join(ap.modsDir, 'Suivi', 'deja.package'))).digest('hex')];
    fs.writeFileSync(path.join(ap.modsDir, 'copie.package'), fs.readFileSync(path.join(ap.modsDir, 'Suivi', 'deja.package')));

    const all = scanUnmanaged(ap, st.items);
    const keep = all.filter(u => u.rel.startsWith('Cheveux'));
    let r = await adoptUnits(keep, { ...actx, sort: false });
    assert.deepStrictEqual(r, { added: 10, skipped: 0, moved: 0, failed: 0 });
    const hair = st.items.find(i => i.folder === path.join('Cheveux', 'coiffure_0.package'));
    assert.ok(hair && hair.single && hair.adopted && hair.preview, 'carte d\'un seul fichier, avec aperçu');
    assert.strictEqual(itemDir(hair, ap), path.join(ap.modsDir, 'Cheveux', 'coiffure_0.package'));

    // Désactiver puis réactiver un CC d'un seul fichier.
    let folder = setEnabled(hair, false, ap);
    assert.ok(fs.existsSync(path.join(ap.disabledDir, folder)) && fs.statSync(path.join(ap.disabledDir, folder)).isFile());
    Object.assign(hair, { enabled: false, folder });
    folder = setEnabled(hair, true, ap);
    Object.assign(hair, { enabled: true, folder });
    assert.ok(fs.statSync(path.join(ap.modsDir, folder)).isFile());

    const rest = scanUnmanaged(ap, st.items);
    assert.ok(!rest.some(u => u.rel.startsWith('Cheveux')), 'déjà repris, plus listé');
    r = await adoptUnits(rest, { ...actx, sort: true });
    assert.strictEqual(r.skipped, 1, 'la copie est ignorée');
    assert.strictEqual(r.failed, 0);
    assert.strictEqual(r.added, rest.length - 1);
    assert.strictEqual(r.moved, r.added);
    const set = st.items.find(i => i.name === 'Mon Set');
    assert.ok(set && !set.single && set.folder !== 'Mon Set', 'set rangé dans une catégorie');
    assert.ok(fs.existsSync(path.join(ap.modsDir, set.folder, 'monset_haut.package')));
    assert.ok(fs.existsSync(path.join(ap.modsDir, set.folder, 'lisez-moi.txt')), 'le readme suit le CC');
    assert.ok(!fs.existsSync(path.join(ap.modsDir, 'Mon Set')), 'ancien dossier supprimé');
    assert.ok(!fs.existsSync(path.join(ap.modsDir, 'Parent')), 'dossiers vidés supprimés');
    assert.ok(fs.existsSync(path.join(ap.modsDir, 'copie.package')), 'la copie reste en place');
    assert.strictEqual(scanUnmanaged(ap, st.items).length, 1, 'seule la copie reste non suivie');
  });

await test('doublons et conflits : copie exacte, deux versions, ressource remplacée deux fois', async () => {
    const { scanHealth } = require('../src/core/health');
    const sd = path.join(root, 'Health', 'Les Sims 4');
    const hp = layout(sd);
    const TUNING = 0x62e94d38;
    const mk = (id, folder, seed, keys, extra = {}) => {
      const dir = path.join(hp.modsDir, folder);
      fs.mkdirSync(dir, { recursive: true });
      const buf = makePackage(seed, { keys });
      fs.writeFileSync(path.join(dir, 'a.package'), buf);
      return { id, folder, enabled: true, files: ['a.package'], hashes: [require('crypto').createHash('sha1').update(buf).digest('hex')], installedAt: seed, ...extra };
    };
    const many = n => Array.from({ length: n }, (_, i) => ({ type: TUNING, inst: 1000 + i }));
    const items = [
      mk('a', 'A', 1, many(10)),
      mk('a2', 'A copie', 1, many(10)),                                    // même fichier
      mk('v1', 'V1', 2, [...many(9), { type: TUNING, inst: 5000 }]),        // autre version de A
      mk('m1', 'Mod 1', 3, [{ type: TUNING, inst: 7 }, { type: TUNING, inst: 8 }]),
      mk('m2', 'Mod 2', 4, [{ type: TUNING, inst: 7 }, { type: TUNING, inst: 9 }, { type: TUNING, inst: 10 }]),
      mk('off', 'Coupé', 5, [{ type: TUNING, inst: 9 }], { enabled: false }),
      mk('ok', 'Seul', 6, [{ type: TUNING, inst: 42 }])
    ];
    // Le CC désactivé est rangé dans le dossier des désactivés.
    fs.mkdirSync(hp.disabledDir, { recursive: true });
    fs.renameSync(path.join(hp.modsDir, 'Coupé'), path.join(hp.disabledDir, 'Coupé'));
    const cache = new Map();
    const r = await scanHealth(items, hp, cache);
    assert.strictEqual(r.dupes.length, 1);
    assert.deepStrictEqual([...r.dupes[0].ids].sort(), ['a', 'a2', 'v1']);
    assert.strictEqual(r.dupes[0].exact, false, 'une version différente dans le groupe');
    assert.strictEqual(r.dupes[0].ids[0], 'v1', 'le plus récent en premier');
    assert.strictEqual(r.conflicts.length, 1);
    assert.deepStrictEqual([...r.conflicts[0].ids].sort(), ['m1', 'm2'], 'le CC désactivé ne compte pas');
    assert.ok(cache.size >= 7, 'index gardés en cache');
    const again = await scanHealth(items.filter(i => i.id !== 'm2'), hp, cache);
    assert.strictEqual(again.conflicts.length, 0);
  });

  await test('packs requis : Mod The Sims, description TSR, packs installés', () => {
    const P = require('../src/core/packs');
    const mts = '<div class="message-header bold">Packs Needed</div><div><img alt="Get to Work" /><img alt="Cats and Dogs" /><img alt="Sims 4" /><img alt="Crystal Creations Kit" /></div></section>';
    assert.deepStrictEqual(P.packsFromPage(mts, 'https://modthesims.info/d/1/x.html'), ['EP01', 'EP04', 'Crystal Creations Kit']);
    assert.deepStrictEqual(P.packsFromPage('<p>rien</p>', 'https://modthesims.info/d/1/x.html'), []);
    const item = JSON.stringify({ ID: 42, description: 'Packs used:\r\nSeasons\r\nSpa Day Game Pack' }).replace(/"/g, '&quot;');
    assert.deepStrictEqual(P.packsFromPage('<div data-item="' + item + '"></div>', 'https://www.thesimsresource.com/downloads/details/category/x/title/y/id/42/'), ['EP05', 'GP02']);
    assert.deepStrictEqual(P.packsFromText('Happy seasons greetings, a cozy rug for your sims.'), [], 'pas de faux positif');
    assert.deepStrictEqual(P.packsFromText('Requires EP03 and the Werewolves pack'), ['EP03', 'GP12']);
    assert.strictEqual(P.packsFromPage('<p></p>', 'https://example.com/'), null);
    const game = path.join(root, 'Game4');
    for (const d of ['Game', 'EP01', 'GP02', 'Data', 'sp12']) fs.mkdirSync(path.join(game, d), { recursive: true });
    assert.deepStrictEqual(P.packsIn(game), ['EP01', 'GP02', 'SP12']);
  });

  await test('dossier Mods : trop profond, fichiers suspects, taille, remontée', () => {
    const { scanMods, fixDepth, insideMods } = require('../src/core/modscan');
    const hp = layout(path.join(root, 'ModScan', 'Les Sims 4'));
    const put = (rel, data) => { const f = path.join(hp.modsDir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
    const pkg = makePackage(11);
    const zip = Buffer.from('PK\u0003\u0004 script');
    put('1/2/3/4/5/ok.package', pkg);                     // 5 sous-dossiers : lu par le jeu
    put('1/2/3/4/5/6/Robe/deep.package', pkg);            // 7 : ignoré
    put('Robe/deep-extra.txt', 'x');
    put('Scripts/MCCC/mc_cmd.ts4script', zip);            // 2 : ignoré pour un script
    put('Scripts/MCCC/mc_cmd.package', pkg);
    put('[Script] Bon/bon.ts4script', zip);               // 1 : lu
    put('vide.package', Buffer.alloc(0));
    put('faux.package', 'pas un dbpf');
    put('Pack.zip', 'PK');
    put('robe.package.crdownload', 'x');
    const items = [{ id: 'mc', name: 'MCCC', enabled: true, folder: path.join('Scripts', 'MCCC'), files: ['mc_cmd.ts4script', 'mc_cmd.package'] }];

    const r = scanMods(hp, items);
    const deep = r.tooDeep.map(f => f.rel.replace(/\\/g, '/')).sort();
    assert.deepStrictEqual(deep, ['1/2/3/4/5/6/Robe/deep.package', 'Scripts/MCCC/mc_cmd.ts4script']);
    assert.strictEqual(r.tooDeep.find(f => f.script).id, 'mc', 'le fichier est rattaché à son CC');
    const sus = Object.fromEntries(r.suspect.map(f => [path.basename(f.rel), f.reason]));
    assert.deepStrictEqual(sus, { 'vide.package': 'broken', 'faux.package': 'broken', 'Pack.zip': 'archive', 'robe.package.crdownload': 'partial' });
    assert.strictEqual(r.size.files, 10);
    assert.strictEqual(r.size.top[0].id, 'mc', 'un CC compte avec tous ses fichiers');

    const fixed = fixDepth(hp, items, r.tooDeep.map(f => f.rel));
    assert.strictEqual(fixed.moved, 3);
    assert.ok(fs.existsSync(path.join(hp.modsDir, 'MCCC', 'mc_cmd.ts4script')), 'le script remonte à 1 sous-dossier');
    assert.ok(fs.existsSync(path.join(hp.modsDir, '1', 'Robe', 'deep.package')), 'le .package remonte sous son premier dossier');
    assert.ok(!fs.existsSync(path.join(hp.modsDir, 'Scripts')), 'les dossiers vidés disparaissent');
    assert.deepStrictEqual(fixed.folders, [{ id: 'mc', folder: 'MCCC' }]);
    items[0].folder = 'MCCC';
    assert.strictEqual(scanMods(hp, items).tooDeep.length, 0);

    assert.strictEqual(insideMods(hp, '../../etc'), null, 'jamais hors du dossier Mods');
    assert.ok(insideMods(hp, 'Pack.zip'));
  });

  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${passed} test(s) réussi(s)` + (process.exitCode ? ', avec des échecs' : ''));
})();
