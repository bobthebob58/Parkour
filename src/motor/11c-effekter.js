/* =====================================================================
   11c. EFFEKTER (ringe, glimt og lyssøjler ved hop, greb og kontrolpunkter)
   Faste puljer: intet oprettes under spillet, og hvilende effekter er skjulte (0 tegnekald).
   ===================================================================== */
const fx = (() => {
  const group = new THREE.Group();
  scene.add(group);
  const ZAXIS = new THREE.Vector3(0, 0, 1), _n = new THREE.Vector3(), _c = new THREE.Vector3();

  // Ringe: én fælles flade og ét program (materialerne er kloner med egne uniforms)
  const ringGeo = new THREE.PlaneGeometry(2, 2);
  const ringMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uThick: { value: 0.2 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uAlpha; uniform float uThick;
      varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float a = (1.0 - smoothstep(1.0 - uThick * 0.4, 1.0, r)) * smoothstep(1.0 - uThick * 1.6, 1.0 - uThick * 0.5, r);
        if (a * uAlpha < 0.01) discard;
        gl_FragColor = vec4(uColor, a * uAlpha);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const rings = [];
  for (let i = 0; i < 8; i++) {
    const mesh = new THREE.Mesh(ringGeo, glowBlend(ringMat.clone()));
    mesh.visible = false;
    mesh.renderOrder = 3;
    group.add(mesh);
    rings.push({ mesh, u: mesh.material.uniforms, t: 0, life: 1, r0: 1, r1: 1, alpha: 1, dy: 0 });
  }

  // Glimt: kort stjerneblink (greb, møntfangst, stød)
  const flashes = [];
  for (let i = 0; i < 4; i++) {
    const mat = glowBlend(new THREE.SpriteMaterial({
      map: TEX.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    }));
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 3;
    group.add(sprite);
    flashes.push({ sprite, t: 0, life: 1, size: 1 });
  }

  // Lyssøjle ved kontrolpunkter: åben cylinder med rullende striber
  const pillarMat = glowBlend(new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying float vF;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vF = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uAlpha; uniform float uTime;
      varying vec2 vUv; varying float vF;
      void main() {
        float a = pow(1.0 - vUv.y, 1.6) * (0.65 + 0.35 * sin(vUv.y * 28.0 - uTime * 10.0)) * uAlpha;
        a *= 0.35 + 0.65 * (1.0 - vF);   // blødere midte, tydelig kant
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
  }));
  const pillarMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), pillarMat);
  pillarMesh.visible = false;
  pillarMesh.renderOrder = 3;
  group.add(pillarMesh);
  const pillar = { t: 0, life: 1.4, r: 1, alpha: 0.7 };

  // Let udgave (ingen lyssøjle, højst 4 ringe): sat af kvalitetsregulatoren, eller på touch med lav opløsning
  let liteOn = false;
  const lite = () => liteOn || (touch.active && quality.pr < 1);
  const oldest = (arr, ok) => {
    let best = arr[0], bk = -1;
    for (const o of arr) if (ok(o) && o.t / o.life > bk) { bk = o.t / o.life; best = o; }
    return best;
  };
  const activeRings = () => rings.reduce((n, r) => n + (r.mesh.visible ? 1 : 0), 0);

  return {
    group,
    get lite() { return lite(); },
    set lite(on) { liteOn = !!on; },

    // Ring, der udvider sig fra r0 til r1 (vandret som standard; n = ringens normal)
    ring(x, y, z, { color = '#ffffff', r0 = 0.5, r1 = 2, life = 0.4, thick = 0.2, alpha = 1, nx = 0, ny = 1, nz = 0, dy = 0 } = {}) {
      if (debug.quiet) return;
      // en ledig plads – ellers genbruges den ældste (fx.lite: højst 4 ringe ad gangen)
      const slot = (!(lite() && activeRings() >= 4) && rings.find((r) => !r.mesh.visible)) || oldest(rings, (r) => r.mesh.visible);
      Object.assign(slot, { t: 0, life, r0, r1, alpha, dy });
      slot.u.uColor.value.set(color);
      slot.u.uThick.value = thick;
      slot.u.uAlpha.value = alpha;
      slot.mesh.position.set(x, y, z);
      slot.mesh.quaternion.setFromUnitVectors(ZAXIS, _n.set(nx, ny, nz).normalize());
      slot.mesh.scale.setScalar(r0);
      slot.mesh.visible = true;
    },

    flash(x, y, z, { color = '#ffffff', size = 1, life = 0.15 } = {}) {
      if (debug.quiet) return;
      const f = flashes.find((s) => !s.sprite.visible) || oldest(flashes, () => true);
      Object.assign(f, { t: 0, life, size });
      // lidt ud mod kameraet, så kanter og hænder ikke skærer glimtet over
      _c.copy(camera.position).sub(_n.set(x, y, z));
      const d = _c.length();
      f.sprite.position.set(x, y, z).addScaledVector(_c, d > 0.01 ? Math.min(0.4, d * 0.5) / d : 0);
      f.sprite.material.color.set(color);
      f.sprite.material.opacity = 1;
      f.sprite.scale.setScalar(0.001);
      f.sprite.visible = true;
    },

    pillar(x, y, z, { color = '#5dff9b', r = 1, life = 1.4, alpha = 0.5 } = {}) {
      if (debug.quiet || lite()) return;
      Object.assign(pillar, { t: 0, life, r, alpha });
      pillarMat.uniforms.uColor.value.set(color);
      pillarMesh.position.set(x, y, z);
      pillarMesh.scale.set(r, 0.001, r);
      pillarMesh.visible = true;
    },

    update(dt) {
      for (const r of rings) {
        if (!r.mesh.visible) continue;
        r.t += dt;
        const k = r.t / r.life;
        if (k >= 1) { r.mesh.visible = false; continue; }
        const e = 1 - (1 - k) ** 3;
        r.mesh.scale.setScalar(lerp(r.r0, r.r1, e));
        r.u.uAlpha.value = r.alpha * (1 - k) ** 2;
        r.mesh.position.y += r.dy * dt;
      }
      for (const f of flashes) {
        if (!f.sprite.visible) continue;
        f.t += dt;
        const k = f.t / f.life;
        if (k >= 1) { f.sprite.visible = false; continue; }
        f.sprite.scale.setScalar(Math.max(0.001, f.size * Math.sin(Math.PI * k)));
      }
      if (pillarMesh.visible) {
        pillar.t += dt;
        const t = pillar.t;
        if (t >= pillar.life) pillarMesh.visible = false;
        else {
          pillarMesh.scale.set(pillar.r * (1 + t * 0.15), 14 * smoothstep01(t / 0.25), pillar.r * (1 + t * 0.15));
          pillarMat.uniforms.uAlpha.value = pillar.alpha * (1 - smoothstep01((t - 0.35) / (pillar.life - 0.35)));
          pillarMat.uniforms.uTime.value = t;
        }
      }
    },

    clear() {
      for (const r of rings) r.mesh.visible = false;
      for (const f of flashes) f.sprite.visible = false;
      pillarMesh.visible = false;
    },

    active() {
      return activeRings() + flashes.reduce((n, f) => n + (f.sprite.visible ? 1 : 0), 0) + (pillarMesh.visible ? 1 : 0);
    },

    // Oversæt effekternes shadere ved opstart (ellers hakker det første dobbelthop på iOS)
    prewarm() {
      const all = [...rings.map((r) => r.mesh), ...flashes.map((f) => f.sprite), pillarMesh];
      camera.getWorldDirection(_n);
      for (const o of all) { o.position.copy(camera.position).addScaledVector(_n, 4); o.visible = true; }
      group.updateMatrixWorld(true);
      try { renderer.compile(group, camera, scene); } catch (e) { /* oversættes så ved første brug */ }
      for (const o of all) o.visible = false;
    },
  };
})();

function smoothstep01(x) {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}
