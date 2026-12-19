// Kamera-Modus (Stufe 2a): Live-Bild, Kalibrierung über vier Punkte, Feldraster zur Kontrolle.
// Alle Bildpunkte werden als Anteil der Bildbreite/-höhe gespeichert (0 bis 1),
// damit die Kalibrierung unabhängig von Auflösung und Bildschirmgröße bleibt.

const CAL_TARGETS = [
  { x: 0, y: -R.do, text: 'Tippe auf die Außenkante des Doppelrings in der Mitte der 20 (oben).' },
  { x: R.do, y: 0, text: 'Jetzt die Außenkante des Doppelrings in der Mitte der 6 (rechts).' },
  { x: 0, y: R.do, text: 'Jetzt die Außenkante des Doppelrings in der Mitte der 3 (unten).' },
  { x: -R.do, y: 0, text: 'Zuletzt die Außenkante des Doppelrings in der Mitte der 11 (links).' },
];

const cam = {
  stream: null, points: [], H: null, Hi: null, test: null, drag: -1, loupeAt: null,
};

function camLoad() {
  const saved = LS.get('camCal', null);
  cam.points = saved && saved.length === 4 ? saved : [];
  camUpdateH();
}
function camUpdateH() {
  cam.H = cam.points.length === 4 ? solveHomography(CAL_TARGETS, cam.points) : null;
  cam.Hi = cam.H ? invertH(cam.H) : null;
}

function renderCamera() {
  view = 'camera';
  setBodyMode();
  document.body.classList.add('dark');
  camLoad();
  app.className = 'screen camera';
  app.innerHTML = `
    <header class="bar cam-bar"><button class="icon" data-act="camback">‹</button><h2>Kamera</h2>
      <button class="link-btn" data-act="camrecal">Neu kalibrieren</button></header>
    <div class="cam-wrap" id="camwrap">
      <video id="camvideo" playsinline muted autoplay></video>
      <canvas id="camcanvas"></canvas>
      <canvas id="camloupe" class="cam-loupe" width="240" height="240"></canvas>
    </div>
    <div class="cam-info" id="caminfo"></div>
    <div id="camscore" class="cam-score"></div>`;
  camAttach();
  camStart();
  camScore();
  requestWakeLock();
}

async function camStart() {
  const info = $('#caminfo');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    info.innerHTML = '<div class="voice-msg err">Dieser Browser gibt die Kamera nicht frei.</div>';
    return;
  }
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    const v = $('#camvideo');
    if (!v) { camStop(); return; }
    v.srcObject = cam.stream;
    v.onloadedmetadata = () => { v.play(); camResize(); };
  } catch (err) {
    info.innerHTML = `<div class="voice-msg err">Kamera nicht verfügbar (${esc(err.name || err)}). Bitte in Safari die Kamera erlauben.</div>`;
  }
}

function camStop() {
  if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
  cam.stream = null;
}

function camResize() {
  const v = $('#camvideo'), c = $('#camcanvas');
  if (!v || !c) return;
  const r = v.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr);
  c.height = Math.round(r.height * dpr);
  camDraw();
}
window.addEventListener('resize', () => { if (view === 'camera') camResize(); });

// Bildanteil (0..1) <-> Pixel auf der Zeichenfläche
const camToCanvas = (p, c) => ({ x: p.x * c.width, y: p.y * c.height });

function camDraw() {
  const c = $('#camcanvas');
  if (!c) return;
  const ctx = c.getContext('2d'), dpr = window.devicePixelRatio || 1;
  ctx.clearRect(0, 0, c.width, c.height);

  // Feldraster über das Kamerabild legen
  if (cam.H) {
    const toPx = (x, y) => camToCanvas(applyH(cam.H, x, y), c);
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = 'rgba(255, 214, 120, .85)';
    for (const r of [R.bi, R.bo, R.ti, R.to, R.di, R.do]) {
      ctx.beginPath();
      for (let k = 0; k <= 96; k++) {
        const a = k / 96 * Math.PI * 2, p = toPx(r * Math.sin(a), -r * Math.cos(a));
        k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 20; i++) {
      const a = (i * 18 - 9) * Math.PI / 180;
      const p1 = toPx(R.bo * Math.sin(a), -R.bo * Math.cos(a)), p2 = toPx(R.do * Math.sin(a), -R.do * Math.cos(a));
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255, 214, 120, .95)';
    ctx.font = `700 ${13 * dpr}px ui-rounded, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    BOARD_ORDER.forEach((n, i) => {
      const a = i * 18 * Math.PI / 180, p = toPx(192 * Math.sin(a), -192 * Math.cos(a));
      ctx.fillText(n, p.x, p.y);
    });
  }

  // Kalibrierpunkte
  cam.points.forEach((pt, i) => {
    const p = camToCanvas(pt, c);
    ctx.beginPath(); ctx.arc(p.x, p.y, 9 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(217, 115, 78, .35)'; ctx.fill();
    ctx.lineWidth = 2 * dpr; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${11 * dpr}px system-ui`;
    ctx.fillText(['20', '6', '3', '11'][i], p.x, p.y - 17 * dpr);
  });

  // Test-Treffer
  if (cam.test) {
    const p = camToCanvas(cam.test.img, c);
    ctx.beginPath(); ctx.arc(p.x, p.y, 6 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#6f9c7d'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * dpr; ctx.stroke();
  }
  camInfo();
}

function camInfo() {
  const info = $('#caminfo');
  if (!info || !cam.stream) return;
  if (cam.points.length < 4) {
    info.innerHTML = `<div class="cam-step"><b>Kalibrieren ${cam.points.length + 1}/4</b> ${CAL_TARGETS[cam.points.length].text}
      <small>Du kannst die Punkte danach noch verschieben. Beim Ziehen zeigt eine Lupe die Stelle vergrößert.</small></div>`;
  } else {
    const t = cam.test;
    info.innerHTML = `<div class="cam-step"><b>Kalibriert.</b> Passt das gelbe Raster auf die Drähte der Scheibe? Wenn nicht, zieh die Punkte zurecht.
      <small>Test: Tippe auf eine Pfeilspitze im Bild, dann zeigt die App das Feld.</small></div>
      ${t ? `<div class="cam-hit">${t.hit ? dartLabel(t.hit) : 'außerhalb'}</div>` : ''}`;
  }
}

// Fingerposition -> Bildanteil (0..1)
function camPoint(e) {
  const v = $('#camvideo'), r = v.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}

function camLoupe(pt, e) {
  const l = $('#camloupe'), v = $('#camvideo'), wrap = $('#camwrap');
  if (!l || !v || !v.videoWidth) return;
  if (!pt) { l.classList.remove('show'); return; }
  const ctx = l.getContext('2d'), size = 240, zoom = 4;
  const vw = v.videoWidth, vh = v.videoHeight;
  // Ausschnitt in Videopixeln: so groß, dass er 4-fach vergrößert die Lupe füllt
  const disp = v.getBoundingClientRect();
  const span = (size / 2) / zoom * (vw / disp.width);
  const cx = pt.x * vw, cy = pt.y * vh;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(v, cx - span, cy - span * 1, span * 2, span * 2, 0, 0, size, size);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(size / 2 - 14, size / 2); ctx.lineTo(size / 2 + 14, size / 2);
  ctx.moveTo(size / 2, size / 2 - 14); ctx.lineTo(size / 2, size / 2 + 14); ctx.stroke();
  // Lupe auf die andere Seite des Fingers legen
  const wr = wrap.getBoundingClientRect();
  l.style.left = (e.clientX - wr.left < wr.width / 2) ? 'auto' : '8px';
  l.style.right = (e.clientX - wr.left < wr.width / 2) ? '8px' : 'auto';
  l.classList.add('show');
}

function camAttach() {
  const c = $('#camcanvas');
  c.addEventListener('pointerdown', e => {
    e.preventDefault();
    c.setPointerCapture(e.pointerId);
    const pt = camPoint(e);
    // Nahe an einem vorhandenen Punkt? Dann diesen verschieben.
    const disp = c.getBoundingClientRect();
    cam.drag = cam.points.findIndex(p => Math.hypot((p.x - pt.x) * disp.width, (p.y - pt.y) * disp.height) < 16);
    if (cam.drag < 0 && cam.points.length < 4) { cam.points.push(pt); cam.drag = cam.points.length - 1; }
    if (cam.drag >= 0) { cam.points[cam.drag] = pt; camUpdateH(); camDraw(); }
    else if (cam.Hi) camTest(pt);
    camLoupe(pt, e);
  });
  c.addEventListener('pointermove', e => {
    if (!c.hasPointerCapture(e.pointerId)) return;
    const pt = camPoint(e);
    if (cam.drag >= 0) { cam.points[cam.drag] = pt; camUpdateH(); camDraw(); }
    else if (cam.Hi) camTest(pt);
    camLoupe(pt, e);
  });
  const end = () => {
    if (cam.drag >= 0 && cam.points.length === 4) LS.set('camCal', cam.points);
    cam.drag = -1;
    camLoupe(null);
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
}

function camTest(pt) {
  const b = applyH(cam.Hi, pt.x, pt.y);
  cam.test = { img: pt, hit: hitAt(b.x, b.y) };
  camDraw();
}

function camScore() {
  const el = $('#camscore');
  if (!el || !game) return;
  const st = compute(game);
  el.innerHTML = scoreboardHtml(game, st);
}
