/* =====================================================================
   7b. SKYER
   ===================================================================== */
const cloudGroup = new THREE.Group();
scene.add(cloudGroup);
const cloudMats = [];
for (let i = 0; i < 6; i++) {
  cloudMats.push(new THREE.SpriteMaterial({
    map: TEX.clouds[i % 3], transparent: true, depthWrite: false, fog: true, opacity: i < 3 ? 0.9 : 0.6,
  }));
}
function buildClouds(bounds) {
  while (cloudGroup.children.length) cloudGroup.remove(cloudGroup.children[0]);
  const rng = mulberry32(Math.floor(bounds.cx * 13 + bounds.cz * 7) + 99);
  const cx = bounds.cx, cz = bounds.cz, R = bounds.radius + 260;
  const add = (x, y, z, s, mi) => {
    const sp = new THREE.Sprite(cloudMats[mi]);
    sp.position.set(x, y, z);
    sp.scale.set(s, s * 0.55, 1);
    sp.userData.drift = 0.6 + rng() * 1.2;
    cloudGroup.add(sp);
  };
  // Skyhav under banen (mellem platformene og lavaen)
  for (let i = 0; i < 70; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * R;
    add(cx + Math.cos(a) * r, -18 - rng() * 22, cz + Math.sin(a) * r, 35 + rng() * 70, 3 + Math.floor(rng() * 3));
  }
  // Fjerne skyer i horisonten
  for (let i = 0; i < 46; i++) {
    const a = rng() * Math.PI * 2, r = R * 0.8 + rng() * 380;
    add(cx + Math.cos(a) * r, -5 + rng() * 70, cz + Math.sin(a) * r, 80 + rng() * 140, Math.floor(rng() * 3));
  }
  // Høje fjerskyer
  for (let i = 0; i < 18; i++) {
    const a = rng() * Math.PI * 2, r = rng() * R;
    add(cx + Math.cos(a) * r, 90 + rng() * 60, cz + Math.sin(a) * r, 90 + rng() * 120, 3 + Math.floor(rng() * 3));
  }
}

function setCloudTheme(theme) {
  const clouds = theme.clouds ?? 1; // 0 = ingen skyer (fx i rummet)
  cloudMats.forEach((m, i) => { m.color.set(theme.cloud); m.opacity = (i < 3 ? 0.9 : 0.6) * clouds; });
  cloudGroup.visible = clouds > 0.01;
}

function updateClouds(dt, elapsed) {
  for (const c of cloudGroup.children) c.position.x += c.userData.drift * dt * 0.4;
}

// Andel af skyerne der tegnes (1 = alle); sænkes på svage telefoner
function setCloudDensity(f) {}
