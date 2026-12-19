// Spiellogik des Dartzählers.
// Gespeichert wird nur die Liste aller Würfe; daraus wird der komplette Spielstand neu berechnet.
// Dadurch sind Rückgängig und die Synchronisation mit der Anzeige ganz einfach.

const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25];

// Ein Wurf ist { s: Segment (1-20, 25 = Bull), m: Faktor (0 = daneben, 1, 2, 3) }
function dartValue(d) { return d.m === 0 ? 0 : d.s * d.m; }

function dartLabel(d) {
  if (d.m === 0) return 'Miss';
  if (d.s === 25) return d.m === 2 ? 'Bull' : '25';
  return (d.m === 3 ? 'T' : d.m === 2 ? 'D' : '') + d.s;
}

function newStats() {
  return { darts: 0, points: 0, best: 0, marks: 0, bestCheckout: 0, legDarts: [] };
}

function compute(game) {
  return game.cfg.type === 'cricket' ? computeCricket(game) : computeX01(game);
}

// ---------- 301 / 501 / 701 ----------
function computeX01(game) {
  const cfg = game.cfg, n = cfg.players.length;
  const legsWon = Array(n).fill(0);
  const stats = cfg.players.map(newStats);
  const lastTurn = Array(n).fill(null);
  let starter = 0, current = 0, leg = 1, winner = null, flash = null;
  let scores = Array(n).fill(cfg.start);
  let legDarts = Array(n).fill(0);
  let turn = [], turnStart = scores[0];

  for (const d of game.darts) {
    if (winner !== null) break;
    turn.push(d);
    stats[current].darts++;
    legDarts[current]++;
    const rest = scores[current] - dartValue(d);
    const bust = rest < 0 || (cfg.doubleOut && rest === 1) || (rest === 0 && cfg.doubleOut && d.m !== 2);
    const finished = !bust && rest === 0;
    if (!bust) { scores[current] = rest; stats[current].points += dartValue(d); }
    flash = null;

    if (bust || finished || turn.length === 3) {
      const total = bust ? 0 : turnStart - scores[current];
      const s = stats[current];
      if (bust) s.points -= turnStart - scores[current]; // Punkte der geplatzten Aufnahme zählen nicht
      s.best = Math.max(s.best, total);
      lastTurn[current] = { darts: turn, total, bust };
      flash = { kind: bust ? 'bust' : 'turn', player: current, total, rest: turnStart };

      if (bust) scores[current] = turnStart;
      if (finished) {
        s.bestCheckout = Math.max(s.bestCheckout, turnStart);
        s.legDarts.push(legDarts[current]);
        legsWon[current]++;
        flash = { kind: 'leg', player: current, total, leg };
        if (legsWon[current] >= cfg.legs) { winner = current; turn = []; break; }
        leg++;
        starter = (starter + 1) % n;
        scores = Array(n).fill(cfg.start);
        legDarts = Array(n).fill(0);
        current = starter;
      } else {
        current = (current + 1) % n;
      }
      turn = [];
      turnStart = scores[current];
    }
  }
  return { type: 'x01', scores, current, turn, legsWon, leg, winner, stats, lastTurn, flash };
}

// ---------- Cricket ----------
function computeCricket(game) {
  const cfg = game.cfg, n = cfg.players.length;
  const emptyMarks = () => cfg.players.map(() => Object.fromEntries(CRICKET_TARGETS.map(t => [t, 0])));
  const legsWon = Array(n).fill(0);
  const stats = cfg.players.map(newStats);
  const lastTurn = Array(n).fill(null);
  let marks = emptyMarks(), points = Array(n).fill(0);
  let starter = 0, current = 0, leg = 1, winner = null, flash = null;
  let turn = [], turnMarks = 0;

  const closedAll = p => CRICKET_TARGETS.every(t => marks[p][t] >= 3);

  for (const d of game.darts) {
    if (winner !== null) break;
    turn.push(d);
    stats[current].darts++;
    flash = null;
    if (d.m > 0 && CRICKET_TARGETS.includes(d.s)) {
      for (let i = 0; i < d.m; i++) {
        if (marks[current][d.s] < 3) { marks[current][d.s]++; turnMarks++; stats[current].marks++; }
        else if (marks.some((mk, p) => p !== current && mk[d.s] < 3)) {
          points[current] += d.s; turnMarks++; stats[current].marks++;
        }
      }
    }
    const won = closedAll(current) && points.every((pt, p) => p === current || points[current] >= pt);
    if (won || turn.length === 3) {
      lastTurn[current] = { darts: turn, total: turnMarks, bust: false };
      flash = { kind: 'turn', player: current, total: turnMarks };
      if (won) {
        legsWon[current]++;
        flash = { kind: 'leg', player: current, total: turnMarks, leg };
        if (legsWon[current] >= cfg.legs) { winner = current; turn = []; break; }
        leg++;
        starter = (starter + 1) % n;
        marks = emptyMarks();
        points = Array(n).fill(0);
        current = starter;
      } else {
        current = (current + 1) % n;
      }
      turn = [];
      turnMarks = 0;
    }
  }
  return { type: 'cricket', marks, points, current, turn, legsWon, leg, winner, stats, lastTurn, flash };
}

// ---------- Finish-Vorschlag ----------
const ALL_DARTS = (() => {
  const list = [];
  for (let s = 1; s <= 20; s++) for (let m = 1; m <= 3; m++) list.push({ s, m });
  list.push({ s: 25, m: 1 }, { s: 25, m: 2 });
  return list.sort((a, b) => dartValue(b) - dartValue(a));
})();
const DOUBLE_PREF = [20, 16, 8, 18, 12, 10, 4, 14, 2, 6, 9, 5, 3, 7, 11, 13, 15, 17, 19, 1, 25];
const coCache = {};

// Bewertung: kleiner ist besser. Beliebte Doppel und einfache Vorbereitungswürfe bevorzugen.
function finishCost(d, doubleOut) {
  if (!doubleOut) return d.m === 1 ? 0 : 0.5;
  return DOUBLE_PREF.indexOf(d.s) * 0.5;
}
function setupCost(d) {
  if (d.s === 25) return d.m === 2 ? 2.5 : 3;
  return d.m === 1 ? 0 : d.m === 3 ? 1 : 2;
}

function checkoutHint(rest, dartsLeft, doubleOut) {
  if (rest <= 0 || rest > 170 || (doubleOut && rest < 2) || dartsLeft < 1) return null;
  const key = rest + '|' + dartsLeft + '|' + doubleOut;
  if (key in coCache) return coCache[key];
  const finishers = doubleOut ? ALL_DARTS.filter(d => d.m === 2) : ALL_DARTS;
  let best = null, bestCost = Infinity;
  const consider = (combo) => {
    const last = combo[combo.length - 1];
    let cost = finishCost(last, doubleOut);
    for (let i = 0; i < combo.length - 1; i++) cost += setupCost(combo[i]);
    if (cost < bestCost) { bestCost = cost; best = combo; }
  };
  for (let k = 1; k <= dartsLeft && !best; k++) {
    if (k === 1) {
      for (const f of finishers) if (dartValue(f) === rest) consider([f]);
    } else if (k === 2) {
      for (const a of ALL_DARTS) for (const f of finishers)
        if (dartValue(a) + dartValue(f) === rest) consider([a, f]);
    } else {
      for (const a of ALL_DARTS) for (const b of ALL_DARTS) {
        const r = rest - dartValue(a) - dartValue(b);
        if (r <= 0) continue;
        for (const f of finishers) if (dartValue(f) === r) consider([a, b, f]);
      }
    }
  }
  coCache[key] = best;
  return best;
}

// ---------- Geometrie der Scheibe (Maße in mm vom Mittelpunkt) ----------
const R = { bi: 6.35, bo: 15.9, ti: 99, to: 107, di: 162, do: 170 };

// Welches Feld liegt an dieser Stelle? null = weit außerhalb, Miss = neben dem Doppelring
function hitAt(x, y) {
  const r = Math.hypot(x, y);
  if (r > 260) return null;
  if (r > R.do) return { s: 0, m: 0 };
  if (r <= R.bi) return { s: 25, m: 2 };
  if (r <= R.bo) return { s: 25, m: 1 };
  const a = (Math.atan2(x, -y) * 180 / Math.PI + 9 + 360) % 360;
  const s = BOARD_ORDER[Math.floor(a / 18) % 20];
  const m = r >= R.di ? 2 : (r >= R.ti && r <= R.to) ? 3 : 1;
  return { s, m };
}

// ---------- Perspektive (Homographie) ----------
// Rechnet zwischen Scheibenkoordinaten (mm) und Bildkoordinaten um.
function solveHomography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  // Gauß-Verfahren
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}

function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

function invertH(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(v => v / det);
}
