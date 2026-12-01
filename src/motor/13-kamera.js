/* =====================================================================
   13. KAMERA (tredjeperson, roteres med højreklik)
   ===================================================================== */
const cam = {
  yaw: 0, pitch: 0.32, target: new THREE.Vector3(), curDist: CFG.camera.dist,
  // Kameraets reaktioner (kun grafik – fysikken læser dem aldrig): synsvinkel, stød-fjeder, dyk, hældning og rystelse
  fov: CFG.camera.fov, fovKick: 0, fovKickV: 0, dipY: 0, dipV: 0, roll: 0, trauma: 0, deathLook: new THREE.Vector3(),
};
const _camRay = new THREE.Raycaster(), _camDir = new THREE.Vector3(), _deathAt = new THREE.Vector3();
const _reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
// "Reducer bevægelse" i styresystemet: alle kamerabevægelser skrues ned til 35 %
const motionScale = () => (_reduceMotion && _reduceMotion.matches ? 0.35 : 1);

// Stød til kameraet: fov (grader, toppen nås efter 1/kickDecay s), dip (m/s nedad/opad), trauma (0..1 rystelse)
function camKick({ fov = 0, dip = 0, trauma = 0 }) {
  if (debug.quiet) return; // testrobottens planlægning må ikke ophobe stød
  const m = motionScale(), w = CFG.camera.juice.kickDecay;
  cam.fovKickV += fov * m * w * Math.E;
  cam.dipV += dip * m;
  cam.trauma = Math.min(1, cam.trauma + trauma * m);
}

function resetCamJuice() {
  cam.fovKick = cam.fovKickV = cam.dipY = cam.dipV = cam.roll = cam.trauma = 0;
  cam.fov = CFG.camera.fov;
  if (camera.fov !== CFG.camera.fov) { camera.fov = CFG.camera.fov; camera.updateProjectionMatrix(); }
}

// Fjedrene (synsvinkel-stød og dyk) i små skridt, så de er stabile ved lav billedrate
function stepCamSprings(dt) {
  const J = CFG.camera.juice, w = J.kickDecay, k = J.dipK, c = 2 * J.dipZeta * Math.sqrt(k);
  const n = Math.max(1, Math.ceil(dt * 60)), h = dt / n;
  for (let i = 0; i < n; i++) {
    cam.fovKickV += (-w * w * cam.fovKick - 2 * w * cam.fovKickV) * h;
    cam.fovKick += cam.fovKickV * h;
    cam.dipV += (-k * cam.dipY - c * cam.dipV) * h;
    cam.dipY += cam.dipV * h;
  }
}

// Synsvinkel: lidt bredere ved høj vandret fart (fx skateboard over 10 m/s) plus de korte stød
function updateFov(dt) {
  const J = CFG.camera.juice, base = CFG.camera.fov, m = motionScale();
  const v = player.body.velocity, g = player.groundVel;
  const live = game.state === 'playing' || game.state === 'portal';
  // ikke mens man falder frit mod lavaen (intet under fødderne)
  const overVoid = !player.grounded && !player.hang && !abilities.rope && v.y < -2 && !player.blob.visible;
  const speed = live && !overVoid ? Math.hypot(v.x - g.x, v.z - g.z) : 0;
  const fovT = base + J.fovMax * m * smoothstep01((speed - J.lo) / (J.hi - J.lo));
  cam.fov = damp(cam.fov, fovT, fovT > cam.fov ? J.rateUp : J.rateDown, dt);
  let fov = Math.min(cam.fov + cam.fovKick, base + (m < 1 ? 4 : 14));
  if (Math.abs(fov - base) < 0.02) fov = base;
  if (Math.abs(camera.fov - fov) > 0.01 || (fov === base && camera.fov !== base)) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

// Blød, deterministisk rystelse (styres af spillets ur, ikke af tilfældige tal)
function applyShake(dt) {
  cam.trauma = Math.max(0, cam.trauma - dt * 1.6);
  if (cam.trauma <= 0) return;
  const s = cam.trauma * cam.trauma * CFG.camera.juice.shakeAmp, t = elapsed;
  camera.position.x += s * (0.6 * Math.sin(t * 41.3) + 0.4 * Math.sin(t * 23.1 + 1.7));
  camera.position.y += s * (0.6 * Math.sin(t * 37.7 + 0.4) + 0.4 * Math.sin(t * 19.9));
  camera.rotateZ(s * 0.05 * Math.sin(t * 29.3));
}

function updateCamera(dt) {
  const k = input.keys;
  stepCamSprings(dt);
  updateFov(dt);
  // Død: kameraet bliver hængende i luften og drejer blødt ned mod plasket i lavaen
  if (game.state === 'dead') {
    _deathAt.set(player.deathPos.x, CFG.lavaY, player.deathPos.z);
    cam.deathLook.lerp(_deathAt, 1 - Math.exp(-4 * dt));
    camera.lookAt(cam.deathLook);
    cam.roll = 0;
    applyShake(dt);
    return;
  }
  if (game.state === 'playing') {
    if (k.KeyQ) cam.yaw += 2.2 * dt;
    if (k.KeyE) cam.yaw -= 2.2 * dt;
    // På skateboardet følger kameraet automatisk brættet (medmindre man selv drejer med højreklik/fingeren)
    if (player.skate && !input.rightHeld && !input.touchLook && !k.KeyQ && !k.KeyE) {
      cam.yaw = angleDamp(cam.yaw, -player.skate.heading, 3.2, dt);
      cam.pitch = damp(cam.pitch, 0.24, 2, dt);
    }
  }
  const b = player.body.position;
  const ty = Math.max(b.y + CFG.camera.height - CFG.player.radius, CFG.lavaY + 9);
  cam.target.x = damp(cam.target.x, b.x, 22, dt);
  cam.target.y = damp(cam.target.y, ty, 12, dt);
  cam.target.z = damp(cam.target.z, b.z, 22, dt);
  const cp = Math.cos(cam.pitch);
  _camDir.set(Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), Math.cos(cam.yaw) * cp);
  let want = CFG.camera.dist;
  _camRay.set(cam.target, _camDir);
  _camRay.far = want;
  const hits = _camRay.intersectObjects(level.rayMeshes, false);
  if (hits.length) want = Math.max(1.1, hits[0].distance - 0.35);
  cam.curDist = want < cam.curDist ? want : damp(cam.curDist, want, 4, dt);
  camera.position.copy(cam.target).addScaledVector(_camDir, cam.curDist);
  camera.position.y += cam.dipY;
  camera.lookAt(cam.target.x, cam.target.y + cam.dipY * 0.4, cam.target.z);
  // Let hældning: ind i svinget på skateboardet og med svinget i rebet
  const J = CFG.camera.juice, v = player.body.velocity, sk = player.skate;
  let rollT = 0;
  if (game.state === 'playing') {
    if (sk && player.grounded && !sk.grind) rollT = -sk.lean * J.rollSkate * smoothstep01((Math.hypot(v.x, v.z) - 5) / 15);
    else if (abilities.rope) rollT = -clamp((v.x * Math.cos(cam.yaw) - v.z * Math.sin(cam.yaw)) * 0.003, -J.rollRope, J.rollRope);
  }
  cam.roll = damp(cam.roll, rollT * motionScale(), 5, dt);
  if (Math.abs(cam.roll) > 1e-5) camera.rotateZ(cam.roll);
  // Skjul figuren, hvis kameraet presses helt ind på den (så den ikke blokerer udsynet)
  player.model.inner.visible = cam.curDist > 1.6;
  applyShake(dt);
}

// Langsom panorering i hovedmenuen
function updateMenuCamera(elapsed) {
  resetCamJuice();
  const s = level.spawn;
  const h = level.data.startHeading, f = fwdVec(h);
  const a = -h + Math.sin(elapsed * 0.08) * 0.9 + 0.6;
  camera.position.set(s.x + Math.sin(a) * 15, s.y + 6 + Math.sin(elapsed * 0.25) * 1.2, s.z + Math.cos(a) * 15);
  camera.lookAt(s.x + f.x * 12, s.y + 1, s.z + f.z * 12);
}
