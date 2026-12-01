// Efterbehandling (glød og farvestemning): målene, farverne og skift mellem trinene.
// Brug: POST=2 node run.js efterbehandling.js   (ca. 2-4 min i software-WebGL)
module.exports = async (page, h) => {
  const results = [];
  const start = Date.now();
  const check = (name, ok, extra = '') => {
    const line = `${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`;
    results.push(line);
    console.log(`${line} [${Math.round((Date.now() - start) / 1000)} s]`);
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

  await page.waitForFunction(() => window.skyhoj && window.skyhoj.game.state === 'menu', null, { timeout: 90000 });
  if (process.env.POST !== '2') console.log('BEMÆRK: testen er lavet til POST=2');

  // Tegn ét billede nu og mål det (lærredet kopieres i samme opgave, før browseren rydder det):
  // middel-luminans, middel af de mørkeste 5 % og WebGL-fejl
  const measure = () => ev(() => {
    const S = window.skyhoj, r = S.renderer, c = r.domElement;
    S.post.render();
    const w = 320, hh = Math.round((w * c.height) / c.width);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = hh;
    const x = cv.getContext('2d');
    x.drawImage(c, 0, 0, w, hh);
    const d = x.getImageData(0, 0, w, hh).data;
    const L = new Float32Array(w * hh);
    let sum = 0;
    for (let i = 0, j = 0; i < d.length; i += 4, j++) { L[j] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += L[j]; }
    L.sort();
    const k = Math.max(1, Math.floor(L.length * 0.05));
    let dark = 0;
    for (let i = 0; i < k; i++) dark += L[i];
    return { mean: sum / L.length, dark: dark / k, err: r.getContext().getError() };
  });
  // Scenemålets midterpixel (fanger en sort/forældet MSAA-opløsning)
  const centre = () => ev(() => {
    const S = window.skyhoj, T = S.post.targets(), px = new Uint8Array(4);
    if (!T.scene) return null;
    S.renderer.readRenderTargetPixels(T.scene, T.scene.width >> 1, T.scene.height >> 1, 1, 1, px);
    return Array.from(px);
  });
  const play = async (n) => {
    await ev((i) => {
      const S = window.skyhoj;
      S.debug.freeze = false;
      S.startLevel(i);
    }, n - 1);
    await h.wait(1500);
    await ev(() => {
      window.skyhoj.debug.freeze = true; // samme billede på alle trin
      document.getElementById('level-banner').classList.add('hidden');
      document.getElementById('toasts').innerHTML = '';
    });
  };

  check('Glødmasken er sat ind i de indbyggede shadere', await ev(() => skyhoj.post.emissiveMask === true));
  check('Efterbehandlingen kan bruges (WebGL2 + halvfloat)', await ev(() => skyhoj.post.maxTier === 2));
  check('Lærredet har ingen antialiasing (det har scenemålet)', await ev(() => skyhoj.post.aa === false));

  // 1. Tre baner på trin 2
  for (const n of [1, 12, 13]) {
    await play(n);
    const st = await ev(() => {
      const P = window.skyhoj.post;
      P.render();
      return { tier: P.tier, ok: P.ok, err: window.skyhoj.renderer.getContext().getError(), sizes: P.sizes() };
    });
    const px = await centre();
    check(`Bane ${n}: trin 2 er aktivt`, st.tier === 2 && st.ok, `(trin ${st.tier}, ok ${st.ok})`);
    check(`Bane ${n}: ingen WebGL-fejl`, st.err === 0, `(fejl ${st.err})`);
    check(`Bane ${n}: scenemålet har tegnebufferens størrelse`, same(st.sizes.scene, st.sizes.buffer), `(${st.sizes.scene} / ${st.sizes.buffer})`);
    check(`Bane ${n}: glødkæden er 1/2 … 1/32`, st.sizes.bloom.length === 5 && st.sizes.bloom[0][0] === Math.round(st.sizes.buffer[0] / 2) && st.sizes.bloom[4][0] === Math.round(st.sizes.buffer[0] / 32), JSON.stringify(st.sizes.bloom));
    check(`Bane ${n}: scenemålets midte er ikke sort`, !!px && px[0] + px[1] + px[2] > 0, `(rgba ${px})`);

    // 2. Trin 1 har samme farver og tåge som trin 0 (kun farvestemning og vignet adskiller dem)
    if (n === 1 || n === 13) {
      await ev(() => skyhoj.post.setTier(1));
      const m1 = await measure();
      await ev(() => skyhoj.post.setTier(0));
      const m0 = await measure();
      await ev(() => skyhoj.post.setTier(2));
      const d = m1.mean / m0.mean - 1;
      check(`Bane ${n}: trin 1 har samme lysstyrke som trin 0 (±12 %)`, Math.abs(d) <= 0.12 && m1.err === 0 && m0.err === 0, `(${m1.mean.toFixed(1)} / ${m0.mean.toFixed(1)}, ${(d * 100).toFixed(1)} %)`);
    }
    // 3. Gløden lægger ikke et mælket slør over mørke baner
    if (n === 12) {
      await ev(() => skyhoj.post.setTier(1));
      const m1 = await measure();
      await ev(() => skyhoj.post.setTier(2));
      const m2 = await measure();
      check('Bane 12: gløden løfter de mørkeste 5 % højst 4/255', m2.dark - m1.dark <= 4, `(${m1.dark.toFixed(1)} → ${m2.dark.toFixed(1)})`);
    }
  }
  await play(10);
  {
    await ev(() => skyhoj.post.setTier(1));
    const m1 = await measure();
    await ev(() => skyhoj.post.setTier(2));
    const m2 = await measure();
    check('Bane 10: gløden løfter de mørkeste 5 % højst 4/255', m2.dark - m1.dark <= 4, `(${m1.dark.toFixed(1)} → ${m2.dark.toFixed(1)})`);
  }

  // 4. Glødmasken virker: en kraftigt selvlysende kugle og en mat terning med glowMask gløder på trin 2
  {
    const r = await ev(() => {
      const S = window.skyhoj, THREE = window.THREE, cam = S.camera, P = S.post, gl = S.renderer.getContext();
      const fwd = new THREE.Vector3();
      cam.getWorldDirection(fwd);
      const g = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 24, 16), new THREE.MeshStandardMaterial({ color: '#202020', emissive: '#ff40a0', emissiveIntensity: 3 }));
      const cube = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), P.glowMask(new THREE.MeshStandardMaterial({ color: '#808080' }), 0.6));
      const right = new THREE.Vector3().crossVectors(fwd, cam.up).normalize();
      ball.position.copy(cam.position).addScaledVector(fwd, 9).addScaledVector(right, -2);
      cube.position.copy(cam.position).addScaledVector(fwd, 9);
      g.add(ball, cube);
      S.scene.add(g);
      const T = P.targets(), px = new Uint8Array(4);
      P.setTier(2);
      P.render();
      S.renderer.readRenderTargetPixels(T.scene, T.scene.width >> 1, T.scene.height >> 1, 1, 1, px);
      window.__glowTest = g;
      return { alpha: px[3], err: gl.getError() };
    });
    check('glowMask(m, 0.6) skriver glød 0,6 i masken', Math.abs(r.alpha - 102) <= 3 && r.err === 0, `(alfa ${r.alpha})`);
    await ev(() => skyhoj.post.setTier(1));
    const m1 = await measure();
    await ev(() => skyhoj.post.setTier(2));
    const m2 = await measure();
    check('Selvlysende ting gløder på trin 2', m2.mean > m1.mean + 0.3, `(middel ${m1.mean.toFixed(2)} → ${m2.mean.toFixed(2)})`);
    await ev(() => { window.skyhoj.scene.remove(window.__glowTest); });
  }

  // 5. Skift mellem trinene uden fejl (gløden frigives på trin 1 og laves igen på trin 2)
  {
    const r = await ev(() => {
      const S = window.skyhoj, P = S.post, gl = S.renderer.getContext();
      P.setTier(2); P.render();
      P.setTier(1); P.render();
      const freed = P.sizes().bloom.length === 0;
      P.setTier(2); P.render();
      return { freed, tier: P.tier, bloom: P.sizes().bloom.length, err: gl.getError() };
    });
    check('Skift 2 → 1 → 2 uden WebGL-fejl', r.err === 0 && r.tier === 2 && r.freed && r.bloom === 5, JSON.stringify(r));
  }

  // 6. Knappen 'Effekter' i pausemenuen
  {
    const r = await ev(() => {
      const S = window.skyhoj, P = S.post, b = document.getElementById('btn-gfx');
      S.debug.freeze = false;
      S.setState('paused');
      const out = { visible: b.getBoundingClientRect().width > 0, label0: b.textContent };
      b.click();
      out.off = { tier: P.tier, label: b.textContent, saved: localStorage.getItem('skyhoj-grafik') };
      b.click();
      out.on = { tier: P.tier, label: b.textContent, saved: localStorage.getItem('skyhoj-grafik') };
      S.setState('playing');
      return out;
    });
    check('Knappen "Effekter" vises i pausemenuen', r.visible && r.label0 === 'Effekter: Til', `(${r.label0})`);
    check('"Effekter: Fra" giver trin 1 (lærredet har ingen antialiasing) og gemmes', r.off.tier === 1 && r.off.label === 'Effekter: Fra' && r.off.saved === 'fra', JSON.stringify(r.off));
    check('"Effekter: Til" giver trin 2 og gemmes', r.on.tier === 2 && r.on.label === 'Effekter: Til' && r.on.saved === 'til', JSON.stringify(r.on));
  }

  // 7. Telefonformat: målene følger tegnebufferen, og MSAA er 2× på touch
  await page.setViewportSize({ width: 844, height: 390 });
  await h.wait(500);
  {
    const r = await ev(() => {
      const S = window.skyhoj, P = S.post;
      S.setTouchMode(true);
      P.render();
      return { sizes: P.sizes(), pr: S.renderer.getPixelRatio(), err: S.renderer.getContext().getError(), max: S.renderer.capabilities.maxSamples };
    });
    check('Telefon: scenemålet følger tegnebufferen', same(r.sizes.scene, r.sizes.buffer) && r.sizes.buffer[0] === Math.floor(844 * r.pr), `(${r.sizes.scene} / ${r.sizes.buffer}, pr ${r.pr})`);
    check('Telefon: glødkæden følger med', r.sizes.bloom.length === 5 && r.sizes.bloom[0][0] === Math.round(r.sizes.buffer[0] / 2), JSON.stringify(r.sizes.bloom));
    check('Telefon: 2× MSAA i scenemålet', r.sizes.samples === Math.min(2, r.max) && r.err === 0, `(samples ${r.sizes.samples})`);
  }

  const errors = h.logs.filter((l) => l.startsWith('[pageerror]') || (l.startsWith('[error]') && !l.includes('Failed to load resource')) || l.includes('Efterbehandlingen er slået fra'));
  check('Ingen JavaScript- eller WebGL-fejl i konsollen', errors.length === 0, errors.join(' | ').slice(0, 300));
  const failed = results.filter((l) => l.startsWith('FAIL'));
  console.log(`\nRESULTAT: ${results.length - failed.length}/${results.length} OK`);
  if (failed.length) {
    console.log(failed.join('\n'));
    throw new Error(`${failed.length} efterbehandlingstjek fejlede`);
  }
  console.log('BESTÅET');
};
