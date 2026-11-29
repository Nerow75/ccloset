'use strict';
// Journal texte simple : un fichier courant + une archive, chacun plafonné à MAX octets.
const fs = require('fs');
const path = require('path');
const util = require('util');

const MAX = 1024 * 1024;

class Logger {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'rangeur-cc.log');
    this.old = path.join(dir, 'rangeur-cc.old.log');
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* journal facultatif */ }
  }

  write(level, args) {
    const msg = args.map(a => (a instanceof Error ? (a.stack || a.message) : typeof a === 'string' ? a : util.inspect(a, { depth: 3, breakLength: 160 }))).join(' ');
    const line = `${new Date().toISOString()} [${level}] ${msg}\n`;
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > MAX) fs.renameSync(this.file, this.old);
      fs.appendFileSync(this.file, line);
    } catch { /* disque plein ou verrouillé : on n'arrête pas l'app pour ça */ }
    try { if (!process.env.RCC_QUIET) process.stdout.write(line); } catch { /* pas de console */ }
  }

  info(...a) { this.write('info', a); }
  warn(...a) { this.write('warn', a); }
  error(...a) { this.write('error', a); }
  debug() { /* trop bavard pour le fichier (electron-updater) */ }

  tail(lines = 200) {
    const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
    const all = (read(this.old) + read(this.file)).split('\n').filter(Boolean);
    return all.slice(-lines).join('\n');
  }
}

module.exports = { Logger };
