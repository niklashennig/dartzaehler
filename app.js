// Dartzähler: Oberfläche, Eingabe und Verbindung zur Anzeige

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const LS = {
  get(k, d) { try { const v = localStorage.getItem('dart.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem('dart.' + k, JSON.stringify(v)); },
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let game = LS.get('game', null);           // Spiel auf diesem Gerät (Eingabe)
let displayGame = LS.get('displayGame', null); // Spiel, das die Anzeige zuletzt bekommen hat
let view = 'home';
let pendingMult = 1;
let setupCfg = LS.get('lastCfg', { type: 'x01', start: 501, players: ['Spieler 1'], doubleOut: true, legs: 1 });

const APP_VERSION = 'Version 8 · Kamera (Test)';
const PEER_PREFIX = 'dartzaehler-v1-';
const ICON = `<svg viewBox="-50 -50 100 100"><circle r="48" fill="#3b302b"/><circle r="40" fill="#efe3cf"/><circle r="30" fill="#d0674a"/><circle r="22" fill="#efe3cf"/><circle r="12" fill="#6f9c7d"/><circle r="5" fill="#d0674a"/></svg>`;

function gameTitle(cfg) {
  const base = cfg.type === 'cricket' ? 'Cricket' : cfg.start + (cfg.doubleOut ? ' · Double Out' : ' · Single Out');
  return base + (cfg.legs > 1 ? ` · First to ${cfg.legs}` : '');
}
function avgText(cfg, s) {
  if (!s.darts) return '–';
  return cfg.type === 'cricket' ? (s.marks / s.darts * 3).toFixed(2) + ' MPR' : 'Ø ' + (s.points / s.darts * 3).toFixed(1);
}

// ================= Gemeinsame Bausteine (Handy und Anzeige) =================

function scoreboardHtml(g, st) {
  if (g.cfg.type === 'cricket') return cricketHtml(g, st);
  return `<div class="scores n${g.cfg.players.length}">` + g.cfg.players.map((name, i) => {
    const active = i === st.current && st.winner === null;
    const lt = st.lastTurn[i];
    const legs = g.cfg.legs > 1 ? `<span class="legs">${'●'.repeat(st.legsWon[i])}${'○'.repeat(g.cfg.legs - st.legsWon[i])}</span>` : '';
    return `<div class="pcard ${active ? 'active' : ''}">
      <div class="pname"><span>${esc(name)}</span>${legs}</div>
      <div class="pscore">${st.scores[i]}</div>
      <div class="pmeta">${avgText(g.cfg, st.stats[i])}${lt ? ` · zuletzt ${lt.bust ? 'Bust' : lt.total}` : ''}</div>
    </div>`;
  }).join('') + `</div>`;
}

function markSym(n) {
  if (n <= 0) return '';
  if (n === 1) return '<span class="mk">/</span>';
  if (n === 2) return '<span class="mk">✕</span>';
  return '<span class="mk closed">⊗</span>';
}

function cricketHtml(g, st) {
  const ps = g.cfg.players;
  const head = ps.map((p, i) => `<th class="${i === st.current && st.winner === null ? 'active' : ''}">${esc(p)}${g.cfg.legs > 1 ? `<div class="legs">${'●'.repeat(st.legsWon[i])}${'○'.repeat(g.cfg.legs - st.legsWon[i])}</div>` : ''}</th>`).join('');
  const rows = CRICKET_TARGETS.map(t => {
    const allClosed = ps.every((_, i) => st.marks[i][t] >= 3);
    return `<tr class="${allClosed ? 'dead' : ''}"><th>${t === 25 ? 'Bull' : t}</th>${ps.map((_, i) => `<td>${markSym(st.marks[i][t])}</td>`).join('')}</tr>`;
  }).join('');
  const pts = ps.map((_, i) => `<td class="pts">${st.points[i]}</td>`).join('');
  const mpr = ps.map((_, i) => `<td class="mpr">${avgText(g.cfg, st.stats[i])}</td>`).join('');
  return `<table class="cricket"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}<tr class="sum"><th>Punkte</th>${pts}</tr><tr class="sum2"><th></th>${mpr}</tr></tbody></table>`;
}

function flashText(g, f) {
  const name = esc(g.cfg.players[f.player]);
  if (f.kind === 'bust') return `Bust! ${name} bleibt bei ${f.rest}`;
  if (f.kind === 'leg') return `${name} gewinnt Leg ${f.leg}`;
  return g.cfg.type === 'cricket' ? `${name}: ${f.total} Marks` : `${name}: ${f.total}`;
}

function turnHtml(g, st) {
  if (st.winner !== null) return '';
  const cur = st.current;
  const slots = [0, 1, 2].map(k => {
    const d = st.turn[k];
    return `<div class="slot ${d ? 'filled' : ''} ${d && d.m === 0 ? 'miss' : ''}">${d ? dartLabel(d) : ''}</div>`;
  }).join('');
  const sum = st.turn.reduce((a, d) => a + dartValue(d), 0);
  let info = '';
  if (!st.turn.length && st.flash) info += `<div class="flash ${st.flash.kind}">${flashText(g, st.flash)}</div>`;
  if (g.cfg.type === 'x01') {
    const co = checkoutHint(st.scores[cur], 3 - st.turn.length, g.cfg.doubleOut);
    if (co) info += `<div class="finish">Finish: <b>${co.map(dartLabel).join(' · ')}</b></div>`;
  }
  return `<div class="turn-head"><span>${esc(g.cfg.players[cur])} ist dran</span><span class="sum">${st.turn.length && g.cfg.type === 'x01' ? sum : ''}</span></div>
    <div class="slots">${slots}</div>${info}`;
}

function winnerHtml(g, st, withButtons) {
  if (st.winner === null) return '';
  const isX = g.cfg.type === 'x01';
  const rows = g.cfg.players.map((p, i) => {
    const s = st.stats[i];
    return `<tr class="${i === st.winner ? 'win' : ''}"><td>${esc(p)}</td><td>${avgText(g.cfg, s)}</td><td>${s.darts}</td>${isX ? `<td>${s.best}</td><td>${s.bestCheckout || '–'}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="overlay"><div class="modal win-modal">
    <div class="trophy">${ICON}</div>
    <h2>${esc(g.cfg.players[st.winner])} gewinnt!</h2>
    <table class="stats"><thead><tr><th></th><th>Schnitt</th><th>Darts</th>${isX ? '<th>Höchste</th><th>Checkout</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
    ${withButtons ? `<div class="modal-buttons">
      <button class="big primary" data-act="rematch">Revanche</button>
      <button class="big" data-act="new">Neues Spiel</button>
      <button class="ghost" data-act="undo">Letzten Wurf zurücknehmen</button></div>` : ''}
  </div></div>`;
}

// ================= Startseite =================

function renderHome() {
  view = 'home';
  setBodyMode();
  const st = game && compute(game);
  const canResume = game && st.winner === null && game.darts.length > 0;
  app.className = 'screen home';
  app.innerHTML = `
    <div class="home-wrap">
      <div class="logo">${ICON}</div>
      <h1>Dartzähler</h1>
      <p class="sub">Zählen auf dem iPhone, Anzeige auf dem großen Bildschirm.</p>
      <div class="home-buttons">
        ${canResume ? `<button class="big primary" data-act="resume">Weiterspielen<small>${esc(gameTitle(game.cfg))}</small></button>` : ''}
        <button class="big ${canResume ? '' : 'primary'}" data-act="new">Neues Spiel<small>Auf diesem Gerät eingeben</small></button>
        <button class="big" data-act="display">Als Anzeige nutzen<small>iPad, MacBook oder Fernseher</small></button>
      </div>
      <p class="version">${APP_VERSION}</p>
      ${net.role === 'join' ? `<p class="conn-note"><span class="dot ${dotClass()}"></span>Anzeige ${esc(net.code)}: ${statusText()}</p>` : ''}
    </div>`;
}

// ================= Spiel einrichten =================

function renderSetup() {
  view = 'setup';
  setBodyMode();
  const c = setupCfg;
  app.className = 'screen setup';
  app.innerHTML = `
    <header class="bar"><button class="icon" data-act="home">‹</button><h2>Neues Spiel</h2><span></span></header>
    <section class="card"><h3>Spielart</h3><div class="seg">
      ${[301, 501, 701].map(v => `<button data-act="type" data-v="${v}" class="${c.type === 'x01' && c.start === v ? 'on' : ''}">${v}</button>`).join('')}
      <button data-act="type" data-v="cricket" class="${c.type === 'cricket' ? 'on' : ''}">Cricket</button>
    </div></section>
    <section class="card"><h3>Spieler</h3>
      <div class="players">${c.players.map((p, i) => `<div class="prow"><input value="${esc(p)}" data-i="${i}" maxlength="14" autocomplete="off">${c.players.length > 1 ? `<button class="icon" data-act="delp" data-i="${i}">✕</button>` : ''}</div>`).join('')}</div>
      ${c.players.length < 4 ? '<button class="ghost" data-act="addp">+ Spieler hinzufügen</button>' : ''}
    </section>
    ${c.type === 'x01' ? `<section class="card"><h3>Ausmachen</h3><div class="seg">
      <button data-act="out" data-v="1" class="${c.doubleOut ? 'on' : ''}">Double Out</button>
      <button data-act="out" data-v="0" class="${!c.doubleOut ? 'on' : ''}">Single Out</button>
    </div></section>` : ''}
    <section class="card"><h3>Legs zum Sieg</h3><div class="seg">
      ${[1, 2, 3, 5].map(v => `<button data-act="legs" data-v="${v}" class="${c.legs === v ? 'on' : ''}">${v}</button>`).join('')}
    </div></section>
    <button class="big primary" data-act="start">Los geht's</button>`;
}

function startGame(cfg) {
  const players = cfg.players.map((p, i) => p.trim() || `Spieler ${i + 1}`);
  setupCfg = { ...cfg, players };
  LS.set('lastCfg', setupCfg);
  game = { id: Date.now(), cfg: { ...setupCfg, players: [...players] }, darts: [], ts: Date.now() };
  saveGame();
  renderPlay();
}

function saveGame() {
  game.ts = Date.now();
  LS.set('game', game);
  net.broadcast();
}

// ================= Spielen (Eingabe) =================

function renderPlay() {
  view = 'play';
  setBodyMode();
  app.className = 'screen play';
  app.innerHTML = `
    <header class="bar"><button class="icon" data-act="home">‹</button><h2 id="title"></h2>
      <div class="bar-right"><button class="link-btn" data-act="camera">Kamera</button>
      <button class="link-btn" data-act="link"><span class="dot"></span>Anzeige</button></div></header>
    <div id="scores"></div>
    <div id="turnbar" class="turnbar"></div>
    <div id="voicebar"></div>
    <div id="input"></div>
    <div class="actions">
      <button data-act="undo">↶ Zurück</button>
      <button data-act="miss">Daneben</button>
    </div>
    <div id="overlay"></div>`;
  renderInput();
  $('#voicebar').innerHTML = voiceBarHtml();
  updatePlay();
  requestWakeLock();
}

function updatePlay() {
  if (view !== 'play' || !game) return;
  const st = compute(game);
  $('#title').textContent = (game.cfg.type === 'cricket' ? 'Cricket' : game.cfg.start) + (game.cfg.legs > 1 ? ` · Leg ${st.leg}` : '');
  $('#scores').innerHTML = scoreboardHtml(game, st);
  $('#turnbar').innerHTML = turnHtml(game, st);
  $('#overlay').innerHTML = winnerHtml(game, st, true);
  updateDots();
}

function addDart(d) {
  if (!game || compute(game).winner !== null) return;
  game.darts.push({ s: d.s, m: d.m });
  saveGame();
  updatePlay();
  if (navigator.vibrate) navigator.vibrate(12);
}

function renderInput() {
  const el = $('#input');
    el.innerHTML = `<div class="keypad">
      <div class="mods">
        <button data-act="mult" data-v="2" class="${pendingMult === 2 ? 'on' : ''}">Double</button>
        <button data-act="mult" data-v="3" class="${pendingMult === 3 ? 'on' : ''}">Triple</button>
      </div>
      <div class="nums">${Array.from({ length: 20 }, (_, i) => `<button data-act="num" data-v="${i + 1}">${i + 1}</button>`).join('')}
        <button data-act="num" data-v="25" class="bull">${pendingMult === 2 ? 'Bull' : '25'}</button></div>
    </div>`;
}

// ================= Spracheingabe =================
let rec = null, listening = false;
const MIC = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

function renderVoice(msg, kind) {
  const btn = $('#micbtn'), box = $('#voicemsg');
  if (btn) {
    btn.classList.toggle('on', listening);
    btn.querySelector('span').textContent = listening ? 'Ich höre zu … (tippen zum Stoppen)' : 'Sprechen';
  }
  if (box && msg !== undefined) {
    box.className = 'voice-msg ' + (kind || '');
    box.textContent = msg || '';
    box.hidden = !msg;
  }
}

function voiceBarHtml() {
  return `${SpeechRec ? `<button class="mic" id="micbtn" data-act="voice">${MIC}<span>Sprechen</span></button>` : ''}
    <input id="dictate" class="dictate" placeholder="Oder diktieren/tippen: z. B. T20 20 D5" enterkeyhint="done"
      autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
    <div id="voicemsg" class="voice-msg" hidden></div>
    ${SpeechRec ? `<button class="auto-toggle ${autoListen ? 'on' : ''}" id="autobtn" data-act="autolisten">${autoListen ? 'Dauerzuhören an (Experiment)' : 'Dauerzuhören aus (Experiment)'}</button>` : ''}`;
}

// Safari auf dem iPhone verträgt nur eine Spracherkennung gleichzeitig. Darum bekommt jede
// Ansage eine frische Erkennung, und die alte wird sofort komplett freigegeben (abort).
// Ein Wächter bricht ab, wenn Safari nicht reagiert.
let session = null, watchdog = null;
const HANG_MSG = 'Keine Reaktion. Tipp nochmal auf Sprechen oder nutze das Diktat-Feld (Mikrofon auf der Tastatur).';

function releaseRec(r) {
  clearTimeout(watchdog);
  listening = false;
  if (rec === r) rec = null;
  try { r.abort(); } catch { /* schon beendet */ }
}

function armWatchdog(r, ses) {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => {
    if (rec !== r || ses.handled) return;
    ses.handled = true;
    if (ses.lastText) { const p = parseSpeech(ses.lastText); releaseRec(r); applyVoice(p.darts.length || p.undo ? p : null, ses.lastText); }
    else { releaseRec(r); renderVoice(HANG_MSG, 'err'); }
  }, 9000);
}

function toggleVoice() {
  if (listening && rec) {
    if (session) session.userStopped = true;
    try { rec.stop(); } catch { /* schon beendet */ }
    return;
  }
  if (!game || compute(game).winner !== null) return;
  if (rec) releaseRec(rec);

  const r = rec = new SpeechRec();
  r.lang = 'de-DE';
  r.interimResults = true;
  r.maxAlternatives = 3;
  r.continuous = false;
  const ses = session = { handled: false, lastText: '', userStopped: false };
  const mine = () => rec === r && session === ses && !ses.handled;

  r.onstart = () => {
    if (!mine()) return;
    listening = true;
    renderVoice('Sag z. B. „Triple zwanzig, zwanzig, Doppel fünf“', '');
  };
  r.onresult = e => {
    if (!mine()) return;
    const res = e.results[e.results.length - 1];
    ses.lastText = res[0].transcript;
    armWatchdog(r, ses);
    if (!res.isFinal) { renderVoice(`„${ses.lastText}“`, ''); return; }
    ses.handled = true;
    let best = null;
    for (let i = 0; i < res.length; i++) {
      const p = parseSpeech(res[i].transcript);
      if (p.darts.length || p.undo) { best = p; break; }
    }
    releaseRec(r);
    applyVoice(best, ses.lastText);
  };
  r.onerror = e => {
    if (!mine()) return;
    ses.handled = true;
    releaseRec(r);
    let msg;
    if (e.error === 'aborted') msg = ses.userStopped ? '' : HANG_MSG;
    else if ((e.error === 'not-allowed' || e.error === 'service-not-allowed') && autoStartAttempt) msg = 'Safari erlaubt den automatischen Start nicht. Das Experiment klappt auf diesem iPhone leider nicht, tipp auf Sprechen.';
    else if (e.error === 'not-allowed' || e.error === 'service-not-allowed') msg = 'Mikrofon nicht erlaubt. Bitte in Safari erlauben und die Diktierfunktion einschalten.';
    else if (e.error === 'no-speech') msg = 'Nichts gehört, tipp nochmal auf Sprechen.';
    else msg = 'Spracheingabe fehlgeschlagen (' + e.error + ').';
    renderVoice(msg, 'err');
  };
  r.onend = () => {
    if (!mine()) { if (rec === r) { rec = null; listening = false; renderVoice(); } return; }
    ses.handled = true;
    releaseRec(r);
    if (ses.lastText) {
      const p = parseSpeech(ses.lastText);
      applyVoice(p.darts.length || p.undo ? p : null, ses.lastText);
    } else renderVoice(ses.userStopped ? '' : 'Nichts gehört, tipp nochmal auf Sprechen.', 'err');
  };

  armWatchdog(r, ses);
  try { r.start(); } catch { releaseRec(r); renderVoice(HANG_MSG, 'err'); }
}

// ---------- Diktat-Feld: nutzt das Mikrofon der iPhone-Tastatur ----------
let dictTimer = null;
function submitDictation() {
  clearTimeout(dictTimer);
  const el = $('#dictate');
  if (!el || !el.value.trim()) return;
  const text = el.value;
  const p = parseSpeech(text);
  el.value = '';
  applyVoice(p.darts.length || p.undo ? p : null, text);
}

function applyVoice(p, raw) {
  if (!p) { const m = `Nicht verstanden: „${raw}“`; renderVoice(m, 'err'); return { msg: m, ok: false }; }
  if (!game) return { msg: 'Auf dem iPhone läuft kein Spiel', ok: false };
  for (let i = 0; i < p.undo; i++) actions.undo();
  const startPlayer = compute(game).current;
  const added = [];
  for (const d of p.darts) {
    const st = compute(game);
    if (st.winner !== null || (added.length && st.current !== startPlayer)) break;
    addDart(d);
    added.push(dartLabel(d));
  }
  const skipped = p.darts.length - added.length;
  let msg = added.length ? 'Eingetragen: ' + added.join(' · ') : 'Zurückgenommen';
  if (skipped > 0) msg += ` (${skipped} zu viel, ignoriert)`;
  renderVoice(msg, 'ok');
  if (added.length) afterVoiceEntry();
  return { msg, ok: true };
}

// ================= Anzeige hört zu (Chrome auf dem MacBook) =================
// Chrome darf dauerhaft zuhören. Erkannte Würfe gehen ans iPhone, das sie einträgt.
let dispListen = false, dispRec = null;
const dispVoice = { msg: '', kind: '' };

function setDispVoice(msg, kind) {
  dispVoice.msg = msg; dispVoice.kind = kind || '';
  const el = $('#dispvoice');
  if (el) { el.textContent = msg; el.className = 'disp-voice ' + dispVoice.kind; }
  else if (view === 'display') updateDisplay();
}

function toggleDisplayListen() {
  dispListen = !dispListen;
  if (dispListen) { setDispVoice('', ''); startDisplayRec(); }
  else { const r = dispRec; dispRec = null; try { r && r.abort(); } catch { /* egal */ } dispVoice.msg = ''; }
  updateDisplay();
}

function startDisplayRec() {
  if (!dispListen || !SpeechRec || view !== 'display') return;
  const r = dispRec = new SpeechRec();
  r.lang = 'de-DE';
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 3;
  r.onresult = e => {
    if (dispRec !== r) return;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i], text = res[0].transcript;
      if (!res.isFinal) { setDispVoice(`„${text.trim()}“`, ''); continue; }
      let best = null;
      for (let k = 0; k < res.length; k++) {
        const p = parseSpeech(res[k].transcript);
        if (p.darts.length || p.undo) { best = p; break; }
      }
      if (!best) { setDispVoice(`Nicht verstanden: „${text.trim()}“`, 'err'); continue; }
      if (!net.conns.length) { setDispVoice('Kein iPhone verbunden, nichts eingetragen.', 'err'); continue; }
      net.send({ type: 'voice', darts: best.darts, undo: best.undo, text });
      setDispVoice(`„${text.trim()}“ … wird eingetragen`, '');
    }
  };
  r.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      dispListen = false; dispRec = null;
      setDispVoice('Mikrofon nicht erlaubt. Bitte oben in der Adresszeile freigeben, am besten in Chrome.', 'err');
      updateDisplay();
    }
  };
  // Chrome beendet die Erkennung nach einer Weile von selbst: dann sofort neu starten
  r.onend = () => { if (dispListen && dispRec === r) setTimeout(startDisplayRec, 250); };
  try { r.start(); } catch { /* läuft schon */ }
}

// ================= iPhone-Experiment: Dauerzuhören =================
// Safari liefert nach der ersten Ansage nichts mehr. Darum lädt sich die Seite nach jeder
// Ansage neu und versucht, das Zuhören automatisch wieder zu starten.
let autoListen = LS.get('autoListen', false);
let remoteVoice = false;
let autoStartAttempt = false; // true, wenn das Zuhören nach dem Neuladen ohne Tippen gestartet wurde // true, wenn die Ansage von der Anzeige kam

function afterVoiceEntry() {
  if (!autoListen || remoteVoice || !LS.get('autoLoop', false)) return;
  setTimeout(() => location.reload(), 900);
}

function toggleAutoListen() {
  autoListen = !autoListen;
  LS.set('autoListen', autoListen);
  if (!autoListen) LS.set('autoLoop', false);
  const el = $('#autobtn');
  if (el) { el.classList.toggle('on', autoListen); el.textContent = autoListen ? 'Dauerzuhören an (Experiment)' : 'Dauerzuhören aus (Experiment)'; }
}


// ================= Anzeige (iPad / MacBook / Fernseher) =================

function joinUrl() {
  return location.origin + location.pathname + '?join=' + net.code;
}

function qrSvg(text) {
  if (!window.qrcode) return '';
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

let showDispQr = false;

function renderDisplay() {
  view = 'display';
  setBodyMode();
  net.host();
  updateDisplay();
  requestWakeLock();
}

function updateDisplay() {
  if (view !== 'display') return;
  app.className = 'screen display';
  const g = displayGame;
  if (!g) {
    app.innerHTML = `<div class="disp-wait">
      <div class="logo">${ICON}</div>
      <h1>Anzeige bereit</h1>
      <div class="qr">${qrSvg(joinUrl())}</div>
      <p>Scanne den Code mit der iPhone-Kamera.<br>Oder tippe im Spiel oben auf „Anzeige“ und gib diesen Code ein:</p>
      <div class="code">${esc(net.code)}</div>
      <p class="status"><span class="dot ${dotClass()}"></span>${statusText()}</p>
      <button class="ghost" data-act="home">Zurück</button>
    </div>`;
    return;
  }
  const st = compute(g);
  app.innerHTML = `
    <header class="disp-head">
      <div class="disp-title">${esc(gameTitle(g.cfg))}${g.cfg.legs > 1 ? ` · Leg ${st.leg}` : ''}</div>
      <div class="disp-conn"><span class="dot ${dotClass()}"></span>${statusText()} · Code <b>${esc(net.code)}</b>
        ${SpeechRec ? `<button class="ghost small listen ${dispListen ? 'on' : ''}" data-act="displisten">${dispListen ? '● Hört zu' : 'Zuhören'}</button>` : ''}
        <button class="ghost small" data-act="dispqr">QR</button><button class="ghost small" data-act="home">✕</button></div>
    </header>
    <main class="disp-main">${scoreboardHtml(g, st)}</main>
    <footer class="disp-turn turnbar">${turnHtml(g, st)}</footer>
    ${dispListen || dispVoice.msg ? `<div id="dispvoice" class="disp-voice ${dispVoice.kind}">${esc(dispVoice.msg || 'Sag nach dem Wurf z. B. „Triple zwanzig, zwanzig, Doppel fünf“')}</div>` : ''}
    ${winnerHtml(g, st, false)}
    ${showDispQr ? `<div class="overlay" data-act="dispqr"><div class="modal"><div class="qr">${qrSvg(joinUrl())}</div><div class="code">${esc(net.code)}</div></div></div>` : ''}`;
}

// ================= Verbindung zwischen den Geräten =================
// Die Geräte sprechen direkt miteinander (WebRTC). Der kostenlose PeerJS-Dienst
// hilft nur dabei, dass sie sich über den Code finden.

const net = {
  peer: null, conns: [], status: 'aus', code: null, role: null, retry: null, _connect: null,

  setStatus(s) { this.status = s; onNetChange(); },

  host() {
    if (this.role === 'host' && this.peer && !this.peer.destroyed) return;
    this.stop();
    this.role = 'host';
    this.code = LS.get('displayCode', null) || randomCode();
    LS.set('displayCode', this.code);
    if (!window.Peer) { this.setStatus('offline'); return; }
    const p = this.peer = new Peer(PEER_PREFIX + this.code);
    this.status = 'startet';
    p.on('open', () => this.setStatus(this.conns.length ? 'verbunden' : 'wartet'));
    p.on('connection', c => this.attach(c));
    p.on('disconnected', () => { if (!p.destroyed) setTimeout(() => !p.destroyed && p.reconnect(), 2000); });
    p.on('error', err => {
      if (err.type === 'unavailable-id') { LS.set('displayCode', null); this.stop(); this.host(); onNetChange(); }
      else if (['network', 'server-error', 'socket-error', 'browser-incompatible'].includes(err.type)) this.setStatus('offline');
    });
  },

  join(code) {
    code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    this.stop();
    this.role = 'join';
    this.code = code;
    LS.set('joinCode', code);
    if (!window.Peer) { this.setStatus('offline'); return; }
    const p = this.peer = new Peer();
    this._connect = () => {
      if (this.peer !== p || p.destroyed) return;
      this.setStatus('verbinde');
      this.attach(p.connect(PEER_PREFIX + code, { reliable: true }));
    };
    p.on('open', this._connect);
    p.on('error', err => {
      if (err.type === 'peer-unavailable') { this.setStatus('nicht gefunden'); this.scheduleRetry(); }
      else if (['network', 'server-error', 'socket-error'].includes(err.type)) { this.setStatus('offline'); this.scheduleRetry(); }
    });
    p.on('disconnected', () => { if (!p.destroyed) setTimeout(() => !p.destroyed && p.reconnect(), 2000); });
    this.setStatus('verbinde');
  },

  scheduleRetry() {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this._connect && this._connect(), 5000);
  },

  attach(c) {
    c.on('open', () => {
      this.conns.push(c);
      this.setStatus('verbunden');
      if (this.role === 'join' && game) c.send({ type: 'state', game });
    });
    c.on('data', msg => onNetData(msg));
    c.on('close', () => {
      this.conns = this.conns.filter(x => x !== c);
      this.setStatus(this.conns.length ? 'verbunden' : this.role === 'host' ? 'wartet' : 'getrennt');
      if (this.role === 'join') this.scheduleRetry();
    });
    c.on('error', () => {});
  },

  send(msg) { for (const c of this.conns) if (c.open) c.send(msg); },

  broadcast() {
    if (this.role !== 'join') return;
    for (const c of this.conns) if (c.open) c.send({ type: 'state', game });
  },

  stop() {
    clearTimeout(this.retry);
    this._connect = null;
    const p = this.peer;
    this.peer = null; this.conns = []; this.role = null; this.status = 'aus';
    if (p) p.destroy();
  },

  disconnect() { LS.set('joinCode', null); this.stop(); onNetChange(); },
};

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function onNetData(msg) {
  if (!msg) return;
  if (net.role === 'join' && msg.type === 'voice') {
    remoteVoice = true;
    const res = applyVoice(msg.darts.length || msg.undo ? { darts: msg.darts, undo: msg.undo } : null, msg.text);
    remoteVoice = false;
    net.send({ type: 'voiceResult', msg: res.msg, ok: res.ok });
    return;
  }
  if (net.role === 'host' && msg.type === 'voiceResult') { setDispVoice(msg.msg, msg.ok ? 'ok' : 'err'); return; }
  if (net.role === 'host' && msg.type === 'state' && msg.game) {
    displayGame = msg.game;
    LS.set('displayGame', displayGame);
    updateDisplay();
  }
}

function statusText() {
  return {
    aus: 'nicht verbunden', startet: 'startet …', wartet: 'wartet auf iPhone', verbinde: 'verbinde …',
    verbunden: 'verbunden', getrennt: 'getrennt, versuche erneut …', 'nicht gefunden': 'Anzeige nicht gefunden, versuche erneut …',
    offline: 'keine Internetverbindung',
  }[net.status] || net.status;
}
function dotClass() {
  return net.status === 'verbunden' ? 'on' : ['verbinde', 'startet', 'wartet', 'getrennt', 'nicht gefunden'].includes(net.status) ? 'wait' : 'off';
}
function updateDots() {
  document.querySelectorAll('.link-btn .dot').forEach(d => { d.className = 'dot ' + (net.role === 'join' ? dotClass() : 'off'); });
}
function onNetChange() {
  if (view === 'display') updateDisplay();
  else if (view === 'play') { updateDots(); if ($('#linkModal')) renderLinkModal(); }
  else if (view === 'home') renderHome();
}

function renderLinkModal() {
  const connected = net.role === 'join';
  $('#overlay').innerHTML = `<div class="overlay" id="linkModal"><div class="modal">
    <h2>Anzeige verbinden</h2>
    ${connected ? `<p class="status"><span class="dot ${dotClass()}"></span>Code ${esc(net.code)}: ${statusText()}</p>
      <div class="modal-buttons"><button class="big" data-act="unlink">Trennen</button><button class="ghost" data-act="closemodal">Schließen</button></div>`
    : `<p>Öffne auf dem iPad, MacBook oder Fernseher diese Seite und wähle „Als Anzeige nutzen“. Dann den QR-Code mit der iPhone-Kamera scannen oder den Code hier eingeben:</p>
      <input id="codeInput" class="code-input" maxlength="4" placeholder="CODE" autocapitalize="characters" autocomplete="off">
      <div class="modal-buttons"><button class="big primary" data-act="dolink">Verbinden</button><button class="ghost" data-act="closemodal">Abbrechen</button></div>`}
  </div></div>`;
}

// ================= Bildschirm anlassen =================
let wakeLock = null;
async function requestWakeLock() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* nicht schlimm */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (view === 'play' || view === 'display')) requestWakeLock();
});

function setBodyMode() { document.body.classList.toggle('dark', view === 'display'); }

// ================= Klicks =================
const actions = {
  home: () => {
    if (view === 'camera') camStop();
    if (view === 'display') { net.stop(); if (dispListen) toggleDisplayListen(); }
    LS.set('autoLoop', false);
    showDispQr = false;
    renderHome();
  },
  resume: renderPlay,
  new: renderSetup,
  display: renderDisplay,
  type: b => { const v = b.dataset.v; setupCfg = v === 'cricket' ? { ...setupCfg, type: 'cricket' } : { ...setupCfg, type: 'x01', start: +v }; renderSetup(); },
  out: b => { setupCfg.doubleOut = b.dataset.v === '1'; renderSetup(); },
  legs: b => { setupCfg.legs = +b.dataset.v; renderSetup(); },
  addp: () => { setupCfg.players.push(`Spieler ${setupCfg.players.length + 1}`); renderSetup(); },
  delp: b => { setupCfg.players.splice(+b.dataset.i, 1); renderSetup(); },
  start: () => startGame(setupCfg),
  rematch: () => startGame(game.cfg),
  undo: () => { if (game && game.darts.length) { game.darts.pop(); saveGame(); updatePlay(); } },
  miss: () => addDart({ s: 0, m: 0 }),
  voice: () => { autoStartAttempt = false; if (autoListen) LS.set('autoLoop', !listening); toggleVoice(); },
  displisten: toggleDisplayListen,
  camera: () => renderCamera(),
  camback: () => { camStop(); renderPlay(); },
  camrecal: () => { cam.points = []; cam.test = null; LS.set('camCal', null); camUpdateH(); camDraw(); },
  autolisten: toggleAutoListen,
  mult: b => { const v = +b.dataset.v; pendingMult = pendingMult === v ? 1 : v; renderInput(); },
  num: b => {
    const s = +b.dataset.v;
    let m = pendingMult;
    if (s === 25 && m === 3) m = 2;
    pendingMult = 1;
    renderInput();
    addDart({ s, m });
  },
  link: () => { renderLinkModal(); const i = $('#codeInput'); if (i) i.focus(); },
  dolink: () => { const v = $('#codeInput').value; if (v.trim()) { net.join(v); renderLinkModal(); } },
  unlink: () => { net.disconnect(); renderLinkModal(); },
  closemodal: () => updatePlay(),
  dispqr: () => { showDispQr = !showDispQr; updateDisplay(); },
};

app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && actions[b.dataset.act]) actions[b.dataset.act](b);
});
app.addEventListener('input', e => {
  if (e.target.matches('.prow input')) setupCfg.players[+e.target.dataset.i] = e.target.value;
  if (e.target.id === 'codeInput') e.target.value = e.target.value.toUpperCase();
});
app.addEventListener('input', e => {
  if (e.target.id === 'dictate') {
    clearTimeout(dictTimer);
    dictTimer = setTimeout(submitDictation, 2000); // nach 2 Sekunden Pause automatisch eintragen
  }
});
app.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'dictate') { e.preventDefault(); submitDictation(); }
  if (e.key === 'Enter' && e.target.id === 'codeInput') actions.dolink();
});

// ================= Start =================
(function init() {
  const params = new URLSearchParams(location.search);
  const joinCode = params.get('join');
  if (joinCode) {
    history.replaceState(null, '', location.pathname);
    net.join(joinCode);
  } else if (params.get('mode') === 'display') {
    renderDisplay();
    return;
  } else if (LS.get('joinCode', null)) {
    net.join(LS.get('joinCode', null)); // zuletzt benutzte Anzeige automatisch wieder verbinden
  }
  if (autoListen && LS.get('autoLoop', false) && game && compute(game).winner === null) {
    renderPlay();
    setTimeout(() => {
      autoStartAttempt = true;
      toggleVoice();
      // Kommt Safari nicht in Gang, hat es den Start ohne Tippen verweigert
      setTimeout(() => {
        if (!listening && !$('#voicemsg').textContent) renderVoice('Safari erlaubt den automatischen Start nicht. Tipp auf Sprechen.', 'err');
      }, 2500);
    }, 400);
    return;
  }
  renderHome();
})();
