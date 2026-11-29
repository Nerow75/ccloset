'use strict';
// Packs du jeu : ceux qu'un CC demande (lus sur sa page) et ceux qui sont installés
// (dossiers EP01, GP05, SP12… du jeu). Les noms restent en anglais : ce sont ceux des sites.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PACKS = [
  ['EP01', 'Get to Work'], ['EP02', 'Get Together'], ['EP03', 'City Living'], ['EP04', 'Cats & Dogs', 'Cats and Dogs'],
  ['EP05', 'Seasons'], ['EP06', 'Get Famous'], ['EP07', 'Island Living'], ['EP08', 'Discover University'],
  ['EP09', 'Eco Lifestyle'], ['EP10', 'Snowy Escape'], ['EP11', 'Cottage Living'], ['EP12', 'High School Years'],
  ['EP13', 'Growing Together'], ['EP14', 'Horse Ranch'], ['EP15', 'For Rent'], ['EP16', 'Lovestruck'],
  ['EP17', 'Life & Death', 'Life and Death'], ['EP18', 'Businesses & Hobbies', 'Businesses and Hobbies'],
  ['EP19', 'Enchanted by Nature'], ['EP20', 'Adventure Awaits'],
  ['GP01', 'Outdoor Retreat'], ['GP02', 'Spa Day'], ['GP03', 'Dine Out'], ['GP04', 'Vampires'], ['GP05', 'Parenthood'],
  ['GP06', 'Jungle Adventure'], ['GP07', 'StrangerVille'], ['GP08', 'Realm of Magic'],
  ['GP09', 'Journey to Batuu', 'Star Wars: Journey to Batuu', 'Star Wars'], ['GP10', 'Dream Home Decorator'],
  ['GP11', 'My Wedding Stories'], ['GP12', 'Werewolves'],
  ['SP01', 'Luxury Party'], ['SP02', 'Perfect Patio'], ['SP03', 'Cool Kitchen'], ['SP04', 'Spooky'],
  ['SP05', 'Movie Hangout'], ['SP06', 'Romantic Garden'], ['SP07', 'Kids Room'], ['SP08', 'Backyard'],
  ['SP09', 'Vintage Glamour'], ['SP10', 'Bowling Night'], ['SP11', 'Fitness'], ['SP12', 'Toddler'],
  ['SP13', 'Laundry Day'], ['SP14', 'My First Pet'], ['SP15', 'Moschino'], ['SP16', 'Tiny Living'],
  ['SP17', 'Nifty Knitting'], ['SP18', 'Paranormal'], ['FP01', 'Holiday Celebration']
].map(([code, name, ...aliases]) => ({ code, name, aliases: [name, ...aliases] }));

const BY_CODE = new Map(PACKS.map(p => [p.code, p]));
const SUFFIX = /\s+(expansion|game|stuff)?\s*packs?$|\s+kit$/;

const norm = s => String(s).toLowerCase().replace(/&amp;/g, '&').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** « Cats and Dogs Expansion Pack » -> EP04 ; nom inconnu -> null. */
function codeFor(name) {
  const n = norm(name).replace(SUFFIX, '').trim();
  const code = n.toUpperCase().replace(/\s+/g, '');
  if (BY_CODE.has(code)) return code;
  const hit = PACKS.find(p => p.aliases.some(a => norm(a) === n));
  return hit ? hit.code : null;
}

function packName(code) { return BY_CODE.has(code) ? BY_CODE.get(code).name : code; }

// Une mention de pack n'est prise en compte qu'à proximité d'un mot qui parle de packs,
// pour ne pas lire « Seasons » dans « Seasons greetings ».
const TRIGGER = /\b(packs?|required?|requires|requirements?|needs?|needed|expansions?|dlc|ep\d\d|gp\d\d|sp\d\d)\b/g;
const WINDOW = 400;

/** Packs cités dans un texte libre (description TSR). Renvoie des codes, sans doublon. */
function packsFromText(text) {
  if (!text) return [];
  const t = ' ' + norm(text) + ' ';
  const zones = [];
  for (const m of t.matchAll(TRIGGER)) zones.push([Math.max(0, m.index - 60), m.index + WINDOW]);
  if (!zones.length) return [];
  const found = new Set();
  const inZone = i => zones.some(([a, b]) => i >= a && i <= b);
  for (const p of PACKS) {
    for (const a of [p.code, ...p.aliases]) {
      const re = new RegExp(' ' + norm(a).replace(/ /g, '\\s') + ' ', 'g');
      for (const m of t.matchAll(re)) if (inZone(m.index)) { found.add(p.code); break; }
      if (found.has(p.code)) break;
    }
  }
  return PACKS.filter(p => found.has(p.code)).map(p => p.code);
}

const decode = s => String(s).replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/**
 * Packs demandés d'après la page d'un CC.
 * - Mod The Sims : la section « Packs Needed » (icônes avec le nom en alt) ;
 * - The Sims Resource : la description de l'objet (texte libre).
 * @returns {string[]|null} codes (ou noms inconnus tels quels) ; null si la page n'en dit rien d'exploitable
 */
function packsFromPage(html, url) {
  html = String(html || '');
  if (/modthesims\.info/i.test(url)) {
    const i = html.indexOf('Packs Needed');
    if (i < 0) return [];
    const end = html.indexOf('</section>', i);
    const block = html.slice(i, end > i ? end : i + 20000);
    const out = [];
    for (const m of block.matchAll(/\balt="([^"]+)"/g)) {
      const name = decode(m[1]).trim();
      if (/^(the )?sims 4$/i.test(name)) continue;
      const v = codeFor(name) || name;
      if (!out.includes(v)) out.push(v);
    }
    return out;
  }
  if (/thesimsresource\.com/i.test(url)) {
    const id = (String(url).match(/\/id\/(\d+)/) || [])[1];
    for (const m of html.matchAll(/data-item="([^"]*)"/g)) {
      let o;
      try { o = JSON.parse(decode(m[1])); } catch { continue; }
      if (o && String(o.ID) === id) return packsFromText([o.description, o.notes, o.requires].filter(Boolean).join('\n'));
    }
    const desc = (html.match(/<meta[^>]+(?:property|name)="(?:og:)?description"[^>]+content="([^"]*)"/i) || [])[1];
    return packsFromText(desc ? decode(desc) : '');
  }
  return null;
}

// ---------------------------------------------------------------- packs installés

function regValue(key, name) {
  return new Promise(resolve => {
    execFile('reg', ['query', key, '/v', name], { windowsHide: true, timeout: 5000 }, (err, out) => {
      if (err) return resolve(null);
      const m = String(out).match(new RegExp(name.replace(/ /g, '\\s') + '\\s+REG_\\w+\\s+(.+)', 'i'));
      resolve(m ? m[1].trim() : null);
    });
  });
}

async function installDirCandidates() {
  const dirs = process.env.RCC_GAME_DIR ? [process.env.RCC_GAME_DIR] : []; // tests et bac à sable
  for (const k of ['HKLM\\SOFTWARE\\Maxis\\The Sims 4', 'HKLM\\SOFTWARE\\WOW6432Node\\Maxis\\The Sims 4']) {
    const v = await regValue(k, 'Install Dir');
    if (v) dirs.push(v);
  }
  const steam = await regValue('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  if (steam) {
    const libs = [steam];
    try {
      const vdf = fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.push(m[1].replace(/\\\\/g, '\\'));
    } catch { /* pas de bibliothèque Steam */ }
    for (const l of libs) dirs.push(path.join(l, 'steamapps', 'common', 'The Sims 4'));
  }
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
    dirs.push(path.join(base, 'EA Games', 'The Sims 4'), path.join(base, 'Origin Games', 'The Sims 4'));
  }
  return [...new Set(dirs)];
}

/** Codes des packs présents dans un dossier d'installation du jeu. */
function packsIn(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isDirectory() && /^(EP|GP|SP|FP)\d\d$/i.test(e.name)).map(e => e.name.toUpperCase()).sort();
  } catch { return null; }
}

/** @returns {Promise<{dir:string, codes:string[]}|null>} null si le jeu n'a pas été trouvé */
async function findOwnedPacks() {
  for (const dir of await installDirCandidates()) {
    if (!fs.existsSync(path.join(dir, 'Game')) && !fs.existsSync(path.join(dir, 'Data'))) continue;
    const codes = packsIn(dir);
    if (codes) return { dir, codes };
  }
  return null;
}

module.exports = { PACKS, codeFor, packName, packsFromText, packsFromPage, packsIn, findOwnedPacks };
