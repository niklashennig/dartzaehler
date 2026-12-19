// Spracheingabe: versteht gesprochene Würfe wie „Triple zwanzig, zwanzig, Doppel fünf“.

const NUMBER_WORDS = {
  null: 0, eins: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5,
  sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, zwoelf: 12,
  dreizehn: 13, vierzehn: 14, fünfzehn: 15, fuenfzehn: 15, sechzehn: 16, siebzehn: 17,
  achtzehn: 18, neunzehn: 19, zwanzig: 20, fünfundzwanzig: 25, fuenfundzwanzig: 25, fünfzig: 50,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20,
};
const TRIPLE_WORDS = ['triple', 'tripple', 'triple-', 'treble', 'trippel', 'tripel', 'dreifach', 'dreifache', 'dreifachen', 'dreimal', 't'];
const DOUBLE_WORDS = ['double', 'doppel', 'doppelt', 'doppelte', 'doppelten', 'dabel', 'dabbel', 'zweimal', 'd'];
const SINGLE_WORDS = ['single', 'einfach', 'einfache', 'einfachen', 's'];
const BULL_WORDS = ['bull', 'bulls', 'bullseye', 'bullauge', 'bul', 'pull'];
const MISS_WORDS = ['daneben', 'miss', 'vorbei', 'nichts', 'out', 'mist', 'fehlwurf'];
const UNDO_WORDS = ['zurück', 'zurueck', 'rückgängig', 'korrektur', 'löschen', 'undo'];

// Gibt { darts: [...], undo: Anzahl } zurück
function parseSpeech(text) {
  const clean = String(text).toLowerCase()
    .replace(/([a-zäöüß])(\d)/g, '$1 $2')   // „t20“ -> „t 20“
    .replace(/(\d)([a-zäöüß])/g, '$1 $2')
    .replace(/[^a-zäöüß0-9]+/g, ' ')
    .trim();
  const tokens = clean ? clean.split(' ') : [];
  const darts = [];
  let undo = 0, mult = 1;

  const push = (s, m) => {
    if (s === 50) { s = 25; m = 2; }
    if (s === 25 && m === 3) m = 2;
    darts.push({ s, m });
    mult = 1;
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (UNDO_WORDS.includes(t)) { undo++; continue; }
    // „3 x 20“ oder „2 mal 16“: die Zahl davor war der Faktor, nicht ein Wurf
    if (t === 'x' || t === 'mal') {
      const prev = darts[darts.length - 1];
      if (prev && prev.m === 1 && (prev.s === 2 || prev.s === 3)) { darts.pop(); mult = prev.s; }
      continue;
    }
    if (TRIPLE_WORDS.includes(t)) { mult = 3; continue; }
    if (DOUBLE_WORDS.includes(t)) { mult = 2; continue; }
    if (SINGLE_WORDS.includes(t)) { mult = 1; continue; }
    if (MISS_WORDS.includes(t)) { darts.push({ s: 0, m: 0 }); mult = 1; continue; }
    if (BULL_WORDS.includes(t)) {
      // „Bull“ allein = 50, „Single Bull“ = 25
      const single = i > 0 && SINGLE_WORDS.includes(tokens[i - 1]);
      push(25, single ? 1 : 2);
      if (tokens[i + 1] === 'eye' || tokens[i + 1] === 'seye') i++;
      continue;
    }
    let n = /^\d+$/.test(t) ? parseInt(t, 10) : NUMBER_WORDS[t];
    if (n === undefined) continue;
    if (n === 0) { darts.push({ s: 0, m: 0 }); mult = 1; continue; }
    if ((n >= 1 && n <= 20) || n === 25 || n === 50) push(n, mult);
  }
  return { darts, undo };
}

// Gibt es Spracherkennung in diesem Browser?
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
