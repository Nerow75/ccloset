'use strict';
// Assistant 50/50 : retrouve le CC qui pose problème en coupant les suspects en deux à
// chaque essai. Logique pure (sans fichiers) : main.js applique ensuite les états voulus.
//
// ff = { original: {id: enabled}, candidates: [id], on: [id], step, total, culprit }

/** Démarre : tous les CC activés sont suspects. */
function start(items) {
  const original = Object.fromEntries(items.filter(i => i.folder).map(i => [i.id, !!i.enabled]));
  const candidates = items.filter(i => i.folder && i.enabled).map(i => i.id);
  return next({ original, candidates: [], on: [], step: 0, total: candidates.length, culprit: null }, candidates);
}

/** Essai suivant avec ces suspects : on active la première moitié, ou on désigne le coupable. */
function next(ff, candidates) {
  const out = { ...ff, candidates: [...candidates] };
  if (out.candidates.length <= 1) {
    out.culprit = out.candidates[0] || null;
    out.on = [];
  } else {
    out.on = out.candidates.slice(0, Math.ceil(out.candidates.length / 2));
    out.step = ff.step + 1;
  }
  return out;
}

/** Réponse du joueur : le problème est-il toujours là avec la moitié activée ? */
function answer(ff, stillBroken) {
  const on = new Set(ff.on);
  return next(ff, ff.candidates.filter(id => on.has(id) === !!stillBroken));
}

/** État voulu pour chaque CC suivi. Les CC hors suspects gardent leur état d'origine. */
function desired(ff) {
  const out = {};
  const on = new Set(ff.on);
  const cand = new Set(ff.candidates);
  for (const [id, wasOn] of Object.entries(ff.original)) {
    if (ff.culprit) out[id] = id === ff.culprit ? false : wasOn;
    else if (cand.has(id)) out[id] = on.has(id);
    else out[id] = wasOn;
  }
  return out;
}

/** Fin : cancel remet tout comme avant, keepOff laisse le coupable désactivé. */
function finish(ff, action) {
  const keep = action === 'keepOff' && ff.culprit;
  return { ...ff, candidates: [], on: [], culprit: keep ? ff.culprit : null };
}

const estimate = n => Math.ceil(Math.log2(Math.max(2, n)));

module.exports = { start, next, answer, desired, finish, estimate };
