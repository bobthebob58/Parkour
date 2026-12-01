/* =====================================================================
   12b. BERØRING (telefon og tablet)
   Venstre del af skærmen: et joystick, der dukker op, hvor tommelfingeren
   rører. Resten af skærmen: træk for at dreje kameraet. Knapper: HOP,
   EVNE og pause. Hotbarens ikoner kan trykkes på for at skifte evne.
   Joysticket er analogt (lidt udslag = gå, fuldt udslag = løb) og sætter
   samtidig de virtuelle W/A/S/D-taster, så klatring, stænger og
   skateboard virker præcis som med tastaturet.
   ===================================================================== */
const touch = {
  active: false,        // touch-styringen vises (touch-skærm eller første berøring)
  stickId: null, x0: 0, y0: 0,
  lookId: null, lookX: 0, lookY: 0,
  lastTouch: 0,         // tidspunkt for seneste berøring (browsere sender bagefter "falske" musehændelser)
};
input.stick = { active: false, x: 0, y: 0 };
input.touchLook = false;
const STICK_R = 56;         // joystickets radius i px
const STICK_DEAD = 0.16;    // dødzone (andel af radius)
const STICK_ZONE = 0.42;    // venstre del af skærmen, hvor joysticket kan startes

// Tastatur- og musetekster omskrevet til touch (bruges på banetips og andre tekster)
const TOUCH_TEXT = [
  [/WASD/g, 'Joysticket'],
  [/[Mm]ellemrum \+ W/g, 'HOP + joystick frem'],
  [/W\/[Mm]ellemrum/g, 'Joystick frem/HOP'],
  [/([Tt])ryk på mellemrum/g, '$1ryk på HOP'],
  [/[Mm]ellemrum/g, 'HOP'],
  [/([Hh])old venstreklik/g, '$1old EVNE'],
  [/\(venstreklik\)/g, '(EVNE-knappen)'],
  [/Venstreklik/g, 'Tryk på EVNE'],
  [/venstreklik/g, 'tryk på EVNE'],
  [/[Hh]øjreklik/g, 'træk i højre side'],
  [/\(scroll\)/g, '(tryk på ikonet forneden)'],
  [/med scrollhjulet/g, 'forneden på skærmen'],
  [/Tryk B for at åbne butikken/g, 'Åbn butikken i pausemenuen'],
  [/ \(B\)/g, ' (i pausemenuen)'],
  [/\((\d)\)/g, '(tryk på ikonet forneden)'],
  [/A\/D/g, 'joysticket til siden'],
  [/Tryk W\b/g, 'Skub joysticket frem'],
  [/tryk W\b/g, 'skub joysticket frem'],
  [/([Hh])old W\b/g, '$1old joysticket frem'],
  [/Tryk S\b/g, 'Træk joysticket tilbage'],
  [/tryk S\b/g, 'træk joysticket tilbage'],
  [/(^|[\s(·!.–-])W:/g, '$1Joystick frem:'],
  [/(^|[\s(·!.–-])S:/g, '$1Joystick tilbage:'],
  [/(^|[\s(·!.–-])W(?=[\s).,!]|$)/g, '$1joysticket frem'],
  [/(^|[\s(·!.–-])S(?=[\s).,!]|$)/g, '$1joysticket tilbage'],
  [/Klik igen/g, 'Tryk igen'],
];
function forTouch(s) {
  if (!touch.active || typeof s !== 'string') return s;
  for (const [re, to] of TOUCH_TEXT) s = s.replace(re, to);
  return s;
}

// Spillets faste tekster i en touch-udgave (skrevet i hånden; resten oversættes af forTouch)
const T_KEYBOARD = {};
function useTouchTexts(on) {
  for (const k of Object.keys(T_TOUCH)) {
    if (!(k in T_KEYBOARD)) T_KEYBOARD[k] = T[k];
    T[k] = on ? T_TOUCH[k] : T_KEYBOARD[k];
  }
}

function prefersTouch() {
  const mm = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  return mm('(pointer: coarse)') || ((navigator.maxTouchPoints || 0) > 0 && mm('(hover: none)'));
}

function setTouchMode(on) {
  if (touch.active === on) return;
  touch.active = on;
  document.body.classList.toggle('touch', on);
  useTouchTexts(on);
  if (on) {
    // Telefoner og tablets: lavere opløsning og mindre skyggekort; resten styres løbende af updateQuality
    resetQualityFloor();
    quality.pr = Math.min(window.devicePixelRatio || 1, quality.max);
    renderer.setPixelRatio(quality.pr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    syncPointScale();
    applyShadowBudget(true);
  }
  if (typeof renderHotbar === 'function' && level) renderHotbar();
}

// ---- Joystick ----
function placeStick(x, y) {
  $('touch-stick').style.transform = `translate(${x - STICK_R}px, ${y - STICK_R}px)`;
}
function setKnob(dx, dy) {
  $('touch-knob').style.transform = `translate(${dx}px, ${dy}px)`;
}
function restStick() {
  $('touch-stick').classList.remove('on');
  $('touch-stick').style.transform = '';
  setKnob(0, 0);
}
function startStick(e) {
  touch.stickId = e.pointerId;
  // Joystickets midte er der, hvor tommelfingeren rører (så der ikke kommer udslag af sig selv
  // tæt ved kanten); kun ringen tegnes flyttet ind, så den er helt på skærmen
  touch.x0 = e.clientX; touch.y0 = e.clientY;
  const bx = clamp(e.clientX, STICK_R + 8, window.innerWidth - STICK_R - 8);
  const by = clamp(e.clientY, STICK_R + 8, window.innerHeight - STICK_R - 8);
  touch.ox = touch.x0 - bx; touch.oy = touch.y0 - by;
  $('touch-stick').classList.add('on');
  placeStick(bx, by);
  moveStick(e);
}
function moveStick(e) {
  let dx = e.clientX - touch.x0, dy = e.clientY - touch.y0;
  const len = Math.hypot(dx, dy);
  if (len > STICK_R) { dx *= STICK_R / len; dy *= STICK_R / len; }
  setKnob(dx + touch.ox, dy + touch.oy);
  let x = dx / STICK_R, y = dy / STICK_R;
  const m = Math.hypot(x, y);
  if (m < STICK_DEAD) { x = 0; y = 0; } else { const k = (m - STICK_DEAD) / (1 - STICK_DEAD) / m; x *= k; y *= k; }
  const st = input.stick;
  st.active = true; st.x = x; st.y = y;
  applyStickKeys();
}
// Virtuelle taster til klatring (frem = op, tilbage = giv slip), stænger og skateboard
function applyStickKeys() {
  const st = input.stick, k = input.keys;
  if (!st.active) return;
  k.KeyW = st.y < -0.5; k.KeyS = st.y > 0.5; k.KeyA = st.x < -0.5; k.KeyD = st.x > 0.5;
}
function endStick() {
  touch.stickId = null;
  const st = input.stick, k = input.keys;
  st.active = false; st.x = 0; st.y = 0;
  k.KeyW = k.KeyS = k.KeyA = k.KeyD = false;
  restStick();
}

// ---- Kamera: træk med fingeren ----
function lookMove(e) {
  const k = 5 / Math.max(window.innerWidth, window.innerHeight); // én skærmbredde ≈ 290°
  cam.yaw -= (e.clientX - touch.lookX) * k;
  cam.pitch = clamp(cam.pitch + (e.clientY - touch.lookY) * k, CFG.camera.minPitch, CFG.camera.maxPitch);
  touch.lookX = e.clientX; touch.lookY = e.clientY;
}

function resetTouch() {
  if (touch.stickId !== null) endStick();
  touch.lookId = null;
  input.touchLook = false;
  input.stick.active = false;
  for (const id of ['btn-touch-jump', 'btn-touch-ability']) $(id).classList.remove('down');
}
// Kort død i lavaen: fingrene, der rører skærmen, følges stadig (så joysticket virker igen efter genstart),
// men alle udslag nulstilles, indtil fingeren flyttes
function pauseTouchOutputs() {
  input.stick.x = 0; input.stick.y = 0;
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  touch.lastTouch = performance.now();
  setTouchMode(true);
  audio.init();
  if (game.state !== 'playing' && game.state !== 'dead') return;
  e.preventDefault();
  if (e.clientX < window.innerWidth * STICK_ZONE) {
    if (touch.stickId !== null) return;
    startStick(e);
  } else {
    if (touch.lookId !== null) return;
    touch.lookId = e.pointerId; touch.lookX = e.clientX; touch.lookY = e.clientY;
    input.touchLook = true;
  }
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ældre browsere */ }
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') return;
  if (e.pointerId === touch.stickId) moveStick(e);
  else if (e.pointerId === touch.lookId && game.state === 'playing') lookMove(e);
});
function endTouchPointer(e) {
  if (e.pointerId === touch.stickId) endStick();
  if (e.pointerId === touch.lookId) { touch.lookId = null; input.touchLook = false; }
}
window.addEventListener('pointerup', endTouchPointer);
window.addEventListener('pointercancel', endTouchPointer);

// ---- Knapper, der kan holdes nede ----
function holdButton(id, down, up) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType === 'touch') { touch.lastTouch = performance.now(); setTouchMode(true); }
    audio.init();
    el.classList.add('down');
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* ældre browsere */ }
    down();
  });
  const release = () => {
    if (!el.classList.contains('down')) return;
    el.classList.remove('down');
    up();
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
holdButton('btn-touch-jump', () => {
  if (game.state !== 'playing') return;
  input.keys.Space = true;   // holdes nede = højere hop (som mellemrum)
  onKeyPress('Space');       // hop, dobbelthop, klatr op, spring fra stang, slip rebet
}, () => { input.keys.Space = false; });
holdButton('btn-touch-ability', () => {
  if (game.state === 'playing') pressAbility();
}, () => { input.leftHeld = false; });
holdButton('btn-touch-pause', () => {
  if (game.state === 'playing') pauseGame();
}, () => {});

// Tryk på et ikon i hotbaren for at vælge evnen
$('hotbar').addEventListener('pointerdown', (e) => {
  const slot = e.target.closest('[data-slot]');
  if (!slot || game.state !== 'playing') return;
  e.preventDefault();
  e.stopPropagation();
  selectAbility(slot.dataset.slot);
});

// Ingen zoom, rulning eller "gummibånd" midt i spillet (menuerne må stadig rulles)
document.addEventListener('touchmove', (e) => {
  if (!(e.target.closest && e.target.closest('.screen'))) e.preventDefault();
}, { passive: false });
document.addEventListener('gesturestart', (e) => { if (touch.active) e.preventDefault(); }); // ikke knib-zoom på Mac-trackpads

// Lodret telefon: foreslå at dreje den – men lad spilleren fortsætte alligevel.
// Drejes telefonen midt i en bane, sættes spillet på pause, så man ikke dør bag beskeden.
$('btn-rotate-ok').addEventListener('click', () => document.body.classList.add('rotate-ok'));
const portraitMq = window.matchMedia ? window.matchMedia('(orientation: portrait) and (max-width: 600px)') : null;
function onPortraitChange() {
  if (portraitMq && portraitMq.matches && touch.active && game.state === 'playing' && !document.body.classList.contains('rotate-ok')) pauseGame();
}
if (portraitMq) {
  if (portraitMq.addEventListener) portraitMq.addEventListener('change', onPortraitChange);
  else if (portraitMq.addListener) portraitMq.addListener(onPortraitChange); // ældre Safari
  window.addEventListener('resize', onPortraitChange);
}

// ---- Billedkvalitet (regulator) ----
// Billedraten måles i vinduer på 2 s, mens man spiller. Falder den (under CFG.post.touchFps på touch,
// CFG.post.desktopFps ellers), prøves ét trin ned. Et trin beholdes kun, hvis det hjalp (mindst 10 % flere
// billeder): er billedraten låst (fx 30 i iOS' strømsparetilstand), gør det ingen forskel, og så går den
// tilbage og prøver ikke det trin igen på banen.
// Touch:    1) efterbehandlingen ned (glød → farve → direkte, hvis lærredet har antialiasing)
//           2) de lette knapper samlet: skygger hvert 2. billede, enkel lava, færre skyer, færre effekter
//           3) opløsningen i trin af 0,25 ned til 0,75; den hæves igen live ved over 56 billeder/s
// Computer: kun efterbehandlingen. Efterbehandling og knapper hæves kun mellem banerne (qualityOnLevelLoad).
// ?post=N låser efterbehandlingens trin (tests).
// Det første vindue efter en baneindlæsning tæller ikke (indlæsning og shader-oversættelse giver altid et hak).
// Blev et trin ned beholdt på en bane, venter hævningen 1, 2, 4 … baner, så det ikke flimrer op og ned.
const quality = {
  pr: 1, max: 1.5, min: 0.75, floor: 0.75, trial: null, t: 0, n: 0, tierFloor: 0, lite: false, liteTried: false,
  sum: 0, cnt: 0, skip: false, keptDown: false, backoff: 0, wait: 0,
};
function resetQualityFloor() {
  quality.floor = quality.min; quality.trial = null;
  quality.tierFloor = post.floorTier(); quality.liteTried = false;
}
function setQualityLite(on) {
  quality.lite = on;
  shadowBudget.every = on ? 2 : 1;
  setLavaDetail(!on);
  setCloudDensity(on ? 0.6 : 1);
  fx.lite = on;
}
function setQualityPr(pr) {
  if (pr === quality.pr) return;
  quality.pr = pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  syncPointScale();
}
function updateQuality(dt) {
  if (game.state !== 'playing' || debug.freeze) { quality.t = 0; quality.n = 0; return; }
  quality.t += dt; quality.n++;
  if (quality.t < 2) return;
  const fps = quality.n / quality.t;
  quality.t = 0; quality.n = 0;
  if (quality.skip) { quality.skip = false; return; }
  quality.sum += fps; quality.cnt++;
  const tr = quality.trial;
  if (tr) {
    quality.trial = null;
    if (fps < tr.fps * 1.1) { // hjalp ikke
      // (aldrig over spillerens eget valg, hvis "Effekter" er slået fra imens)
      if (tr.kind === 'tier') { post.setTier(Math.min(tr.prev, post.wantTier())); quality.tierFloor = post.tier; }
      else if (tr.kind === 'lite') { setQualityLite(false); quality.liteTried = true; }
      else { setQualityPr(tr.prev); quality.floor = tr.prev; }
    } else quality.keptDown = true;
    return;
  }
  const canTier = !post.pinned && post.tier > quality.tierFloor;
  if (!touch.active) {
    if (fps < CFG.post.desktopFps && canTier) { quality.trial = { kind: 'tier', fps, prev: post.tier }; post.setTier(post.tier - 1); }
    return;
  }
  if (fps < CFG.post.touchFps) {
    if (canTier) { quality.trial = { kind: 'tier', fps, prev: post.tier }; post.setTier(post.tier - 1); }
    else if (!quality.lite && !quality.liteTried) { quality.trial = { kind: 'lite', fps }; setQualityLite(true); }
    else if (quality.pr > quality.floor) { quality.trial = { kind: 'pr', fps, prev: quality.pr }; setQualityPr(Math.max(quality.floor, quality.pr - 0.25)); }
  } else if (fps > 56) setQualityPr(Math.min(window.devicePixelRatio || 1, quality.max, quality.pr + 0.125));
}

// Kaldes efter hver baneindlæsning: gik forrige bane over 57 billeder/s i snit, hæves ét trin
// (først de lette knapper, så efterbehandlingen op mod spillerens valg) – aldrig midt i en bane.
function qualityOnLevelLoad() {
  const avg = quality.cnt >= 3 ? quality.sum / quality.cnt : 0;
  quality.sum = 0; quality.cnt = 0;
  quality.t = 0; quality.n = 0; quality.skip = true;
  if (quality.keptDown) { // et trin ned hjalp på forrige bane: vent længere og længere med at prøve igen
    quality.keptDown = false;
    quality.backoff = Math.min(8, Math.max(1, quality.backoff * 2));
    quality.wait = quality.backoff;
    return;
  }
  if (quality.wait > 0) { quality.wait--; return; }
  if (avg <= 57) return;
  if (quality.lite) setQualityLite(false);
  else if (!post.pinned && post.tier < post.wantTier()) post.setTier(post.tier + 1);
}

