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
  // middel-luminans (hele billedet og midten uden vignet), middel af de mørkeste 5 % og WebGL-fejl.
  // grab(true) beholder også pixelene, så to billeder kan sammenlignes.
  await ev(() => {
    window.__grab = (keep) => {
      const S = window.skyhoj, r = S.renderer, c = r.domElement;
      S.post.render();
      const w = 320, hh = Math.round((w * c.height) / c.width), a = w / hh;
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = hh;
      const x = cv.getContext('2d');
      x.drawImage(c, 0, 0, w, hh);
      const d = x.getImageData(0, 0, w, hh).data;
      const L = new Float32Array(w * hh);
      let sum = 0, cs = 0, cn = 0;
      for (let i = 0, j = 0; i < d.length; i += 4, j++) {
        L[j] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        sum += L[j];
        const px = ((j % w) / w - 0.5) * a, py = Math.floor(j / w) / hh - 0.5;
        if (Math.hypot(px, py) / Math.hypot(a * 0.5, 0.5) < 0.35) { cs += L[j]; cn++; } // vignetten begynder ved 0,35
      }
      const rgb = keep ? d.slice() : null;
      const sorted = L.slice().sort();
      const k = Math.max(1, Math.floor(L.length * 0.05));
      let dark = 0;
      for (let i = 0; i < k; i++) dark += sorted[i];
      return { mean: sum / L.length, centre: cs / cn, dark: dark / k, err: r.getContext().getError(), rgb };
    };
  });
  const measure = () => ev(() => { const m = window.__grab(false); delete m.rgb; return m; });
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

    // 2. Trin 1 har samme farver og tåge som trin 0 (kun farvestemning og vignet adskiller dem):
    //    med neutral farvestemning er billederne ens, og med banens farvestemning er midten højst ±12 % fra
    if (n === 1 || n === 13) {
      const r = await ev(() => {
        const S = window.skyhoj, P = S.post;
        P.setTheme({ grade: { sat: 1, con: 1, vig: 0 } });
        P.setTier(1);
        const a = window.__grab(true);
        P.setTier(0);
        const b = window.__grab(true);
        P.setTheme(S.level.theme);
        P.setTier(1);
        const g1 = window.__grab(false);
        P.setTier(0);
        const g0 = window.__grab(false);
        P.setTier(2);
        let diff = 0;
        for (let i = 0; i < a.rgb.length; i += 4) diff += Math.abs(a.rgb[i] - b.rgb[i]) + Math.abs(a.rgb[i + 1] - b.rgb[i + 1]) + Math.abs(a.rgb[i + 2] - b.rgb[i + 2]);
        return { diff: diff / (a.rgb.length * 0.75), n1: a.mean, n0: b.mean, g1: g1.mean, g0: g0.mean, c1: g1.centre, c0: g0.centre, err: a.err + b.err + g1.err + g0.err };
      });
      const dn = r.n1 / r.n0 - 1, dc = r.c1 / r.c0 - 1, dg = r.g1 / r.g0 - 1;
      check(`Bane ${n}: trin 1 uden farvestemning er som trin 0 (samme farver og tåge)`, r.diff <= 3 && Math.abs(dn) <= 0.02 && r.err === 0,
        `(gns. forskel ${r.diff.toFixed(2)}/255 pr. kanal, lysstyrke ${(dn * 100).toFixed(1)} %)`);
      check(`Bane ${n}: farvestemningen ændrer midtens lysstyrke højst ±12 %`, Math.abs(dc) <= 0.12,
        `(midten ${(dc * 100).toFixed(1)} %, hele billedet med vignet ${(dg * 100).toFixed(1)} %)`);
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
      const spark = new THREE.Sprite(P.glowBlend(new THREE.SpriteMaterial({ color: '#60d0ff', blending: THREE.AdditiveBlending, depthWrite: false })));
      spark.scale.set(1.4, 1.4, 1);
      spark.position.copy(cam.position).addScaledVector(fwd, 9).addScaledVector(right, 2);
      g.add(ball, cube, spark);
      S.scene.add(g);
      g.updateMatrixWorld(true);
      // Pixelpositionerne (WebGL: origo nederst til venstre) for kuglen, terningen og gnisten
      const at = (o, w, h) => { const v = o.getWorldPosition(new THREE.Vector3()).project(cam); return [Math.round((v.x + 1) / 2 * (w - 1)), Math.round((v.y + 1) / 2 * (h - 1))]; };
      const objs = [ball, cube, spark];
      P.setTier(2);
      P.render();
      const T = P.targets(), px = new Uint8Array(4);
      const mask = objs.map((o) => { const [x, y] = at(o, T.scene.width, T.scene.height); S.renderer.readRenderTargetPixels(T.scene, x, y, 1, 1, px); return px[3]; });
      // Lærredets alfa skal være 1 på alle trin (three laver altid konteksten med alpha: true)
      const canvasAlpha = (tier) => {
        P.setTier(tier);
        P.render();
        const c = S.renderer.domElement;
        return objs.map((o) => { const [x, y] = at(o, c.width, c.height); gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return px[3]; });
      };
      const a0 = canvasAlpha(0), a1 = canvasAlpha(1), a2 = canvasAlpha(2);
      window.__glowTest = g;
      return { mask, a0, a1, a2, err: gl.getError() };
    });
    check('Glødmasken skrives: emissiv kugle, glowMask-terning (0,6) og additiv gnist', r.mask[0] < 200 && Math.abs(r.mask[1] - 102) <= 3 && r.mask[2] < 200 && r.err === 0, `(alfa ${r.mask})`);
    check('Lærredets alfa er 1 på trin 0, 1 og 2 (siden skinner ikke igennem gløden)', [...r.a0, ...r.a1, ...r.a2].every((a) => a === 255), `(trin 0: ${r.a0}, trin 1: ${r.a1}, trin 2: ${r.a2})`);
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

  // 8. Almindelig start uden ?post= (som når man dobbeltklikker index.html): spillet skal starte og selv
  //    vælge trin 2 på en computer. (Alle andre tests låser trinnet med ?post=, så de når aldrig denne vej.)
  await page.setViewportSize({ width: 1280, height: 720 });
  await ev(() => localStorage.removeItem('skyhoj-grafik'));
  await page.goto(page.url().replace(/&post=\d/, ''));
  {
    let r;
    try {
      await page.waitForFunction(() => window.skyhoj && window.skyhoj.game.state === 'menu', null, { timeout: 90000 });
      r = await ev(() => ({ tier: window.skyhoj.post.tier, pinned: window.skyhoj.post.pinned, url: location.search }));
    } catch (e) { r = { fejl: String(e).slice(0, 120) }; }
    check('Spillet starter uden ?post= og vælger selv trin 2 på en computer', r.tier === 2 && r.pinned === false && !/post=/.test(r.url || 'post='), JSON.stringify(r));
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
