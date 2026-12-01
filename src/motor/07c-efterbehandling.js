/* =====================================================================
   7c. EFTERBEHANDLING (glød og farvestemning)
   Trin 0 "direkte": scenen tegnes direkte på det antialiaserede lærred (som hidtil).
   Trin 1 "farve":   scenen tegnes i et eget MSAA-mål (rtScene) og lægges på lærredet med
                     farvestemning, vignet og dither.
   Trin 2 "glød":    trin 1 + selektiv glød (bloom) styret af glødmasken i rtScenes alfakanal.
   ===================================================================== */
// Sådan bruges three r160 (linjenumre i three.module.js 0.160.0):
// - rtScene er "visningsrefereret": isXRRenderTarget = true og texture.colorSpace = SRGBColorSpace giver
//   programmerne samme tonemapping (ACES, 20720 og 30151) og samme sRGB-kodning (outputColorSpace, 20753 og
//   30139) som på lærredet. Det er altså de samme programmer på alle trin – intet oversættes om.
// - texture.internalFormat = 'RGBA8': getInternalFormat bruger navnet først (24128-24132). Ellers bliver
//   teksturen SRGB8_ALPHA8 (25347), mens MSAA-renderbufferen bliver RGBA8 (25725: forceLinearTransfer for XR),
//   og MSAA-opløsningen (blitFramebuffer) mellem to forskellige formater giver INVALID_OPERATION og et sort billede.
// - Tågefarven sendes i det lineære arbejdsrum, når et mål er bundet (getUnlitUniformColorSpace 12243,
//   refreshFogUniforms 27522), men shaderen blander tågen ind efter sRGB-kodningen. Derfor får tågen sine
//   sRGB-tal, mens scenen tegnes i rtScene, og den rigtige farve tilbage bagefter.
//   (Rydningsfarven går samme vej (15023), men den er sort, og himlen dækker alt.)
//
// Glødmasken: alfa 1 = ingen glød, alfa 1 − g = glød g. three r160 laver altid konteksten med alpha: true
// (28634) og efterligner alpha: false ved at rydde med alfa 1, så på trin 0 (direkte til lærredet) sættes
// lærredets alfa tilbage til 1 efter scenen (opaqueCanvas) – ellers skinner siden igennem gløden.
// På trin 1-2 skriver sammensætningen selv alfa 1.
// - Standard/Physical: emissiv stråling over CFG.post.emissiveThr gløder (rettelse efter fog_fragment,
//   så tågen også slukker gløden); glowMask(m, k) giver et materiale en fast glød.
// - glowBlend(m): additive og gennemsigtige materialer trækker alfa² fra masken (farven tegnes som før).
// - Alt andet skriver alfa 1.
//
// OBS: postStartTier kører fra 07, før denne fil er nået, så den må kun bruge funktioner og værdier
// fra 00-06 (GFX_KEY ligger derfor i 05).

// WebGL2 og et halvfloat-mål, der kan tegnes i (gløden). Prøves én gang på et midlertidigt lærred.
function postProbe() {
  if (postProbe.ok === undefined) {
    let ok = false;
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (gl) {
        ok = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
    } catch (e) { ok = false; }
    postProbe.ok = ok;
  }
  return postProbe.ok;
}
function postPinned() {
  const m = /[?&]post=(\d)/.exec(location.search);
  return m ? Math.min(2, +m[1]) : null;
}
// Starttrinnet (kaldes i 07, før rendereren laves, fordi det bestemmer lærredets antialiasing):
// ?post=N låser trinnet; uden WebGL2+halvfloat altid 0; ellers spillerens valg; ellers 2 på computer og 0 på touch.
function postStartTier() {
  const can = postProbe(), pin = postPinned();
  if (pin !== null) return can ? pin : 0;
  if (!can) return 0;
  const want = storage.get(GFX_KEY);
  if (want === 'til') return 2;
  if (want === 'fra') return 0;
  return prefersTouch() ? 0 : 2;
}

// Gør et additivt/gennemsigtigt materiale selvlysende i glødmasken (farven tegnes som før)
function glowBlend(m) {
  if (!m) return m;
  if (m.blending === THREE.CustomBlending) {
    m.blendEquationAlpha = THREE.ReverseSubtractEquation;
    m.blendSrcAlpha = THREE.SrcAlphaFactor;
    m.blendDstAlpha = THREE.OneFactor;
    m.needsUpdate = true;
    return m;
  }
  const add = m.blending === THREE.AdditiveBlending;
  if (!add && !(m.blending === THREE.NormalBlending && m.transparent)) return m; // uigennemsigtigt eller anden blanding
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = m.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
  m.blendDst = add ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  m.blendEquationAlpha = THREE.ReverseSubtractEquation; // masken: dstA − srcA²
  m.blendSrcAlpha = THREE.SrcAlphaFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.needsUpdate = true;
  return m;
}
// Store additive slør (userData.noGlow): farven lægges til som før, men glødmasken lades urørt,
// så sløret hverken gløder selv eller sletter gløden bag sig
function noGlowBlend(m) {
  if (!m || m.blending !== THREE.AdditiveBlending) return m;
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = m.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneFactor;
  m.blendEquationAlpha = THREE.AddEquation;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.needsUpdate = true;
  return m;
}
// Lad et uigennemsigtigt Standard/Physical- (eller Basic-) materiale gløde med styrken k (0–1),
// uanset hvor kraftigt det lyser selv. Farven er uændret; k er en del af programnøglen.
function glowMask(m, k) {
  if (!m) return m;
  m.defines = m.defines || {};
  m.defines.GLOW_MASK = clamp(+k || 0, 0, 1).toFixed(3);
  m.needsUpdate = true;
  return m;
}

// ---- Glødmasken i de indbyggede shadere (før noget oversættes) ----
const postEmissiveMask = (() => {
  const thr = CFG.post.emissiveThr.toFixed(3), k = CFG.post.emissiveK.toFixed(3);
  const fogA = '\n  #ifdef USE_FOG\n    gl_FragColor.a = mix( gl_FragColor.a, 1.0, fogFactor );\n  #endif';
  const phys = '#include <fog_fragment>\n#if defined( OPAQUE ) && ! defined( PREMULTIPLIED_ALPHA )\n' +
    `  float glowG = clamp( ( max( max( totalEmissiveRadiance.r, totalEmissiveRadiance.g ), totalEmissiveRadiance.b ) - ${thr} ) * ${k}, 0.0, 0.85 );\n` +
    '  #ifdef GLOW_MASK\n    glowG = max( glowG, GLOW_MASK );\n  #endif\n  gl_FragColor.a = 1.0 - glowG;' + fogA + '\n#endif';
  const basic = '#include <fog_fragment>\n#if defined( OPAQUE ) && defined( GLOW_MASK ) && ! defined( PREMULTIPLIED_ALPHA )\n' +
    '  gl_FragColor.a = 1.0 - GLOW_MASK;' + fogA + '\n#endif';
  let ok = true;
  for (const [id, code] of [['physical', phys], ['basic', basic]]) {
    const F = THREE.ShaderLib[id].fragmentShader, P = F.replace('#include <fog_fragment>', code);
    if (P === F) ok = false; else THREE.ShaderLib[id].fragmentShader = P;
  }
  return ok;
})();

// ---- Fuldskærmspas (rå GLSL ES 1.0 uden includes: samme program, uanset hvilket mål der tegnes i) ----
const POST_VERT = /* glsl */`
  precision highp float;
  attribute vec3 position;
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// Forfilter: 4 bilineære opslag (4×4 pixel), lineært ≈ rgb², vægtet med gløden g = 1 − alfa og Karis-gennemsnit
const POST_PRE = /* glsl */`
  precision highp float;
  uniform sampler2D tSrc; uniform vec2 uTexel;
  varying vec2 vUv;
  vec3 tap(vec2 uv, inout float ws) {
    vec4 s = texture2D(tSrc, uv);
    vec3 v = s.rgb * s.rgb * clamp(1.0 - s.a, 0.0, 1.0);
    float w = 1.0 / (1.0 + max(max(v.r, v.g), v.b));
    ws += w;
    return v * w;
  }
  void main() {
    float ws = 0.0;
    vec3 c = tap(vUv - uTexel, ws) + tap(vUv + uTexel, ws)
           + tap(vUv + vec2(uTexel.x, -uTexel.y), ws) + tap(vUv + vec2(-uTexel.x, uTexel.y), ws);
    gl_FragColor = vec4(c / ws, 1.0);
  }`;
// Dual filter ned: midten ×4 + 4 diagonaler, én kildetexel ude
const POST_DOWN = /* glsl */`
  precision highp float;
  uniform sampler2D tSrc; uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
    c += texture2D(tSrc, vUv - uTexel).rgb + texture2D(tSrc, vUv + uTexel).rgb;
    c += texture2D(tSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tSrc, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
    gl_FragColor = vec4(c * 0.125, 1.0);
  }`;
// Dual filter op (lægges oven i det større niveau med One/One)
const POST_UP = /* glsl */`
  precision highp float;
  uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uWeight;
  varying vec2 vUv;
  void main() {
    vec2 h = uTexel * 0.5;
    vec3 c = texture2D(tSrc, vUv + vec2(-h.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(h.x * 2.0, 0.0)).rgb;
    c += texture2D(tSrc, vUv + vec2(0.0, h.y * 2.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, -h.y * 2.0)).rgb;
    c += (texture2D(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture2D(tSrc, vUv + vec2(h.x, h.y)).rgb
        + texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture2D(tSrc, vUv + vec2(-h.x, -h.y)).rgb) * 2.0;
    gl_FragColor = vec4(c * (uWeight / 12.0), 1.0);
  }`;
// Sammensætning i visningsrummet: glød, mætning, kontrast, gain/lift, vignet og IGN-dither (±0,5/255)
const POST_COMP = /* glsl */`
  precision highp float;
  uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uBloom;
  uniform float uSat; uniform float uCon; uniform vec3 uGain; uniform vec3 uLift; uniform float uVig; uniform float uAspect;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    #ifdef BLOOM
      c = sqrt(c * c + texture2D(tBloom, vUv).rgb * uBloom);
    #endif
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, uSat);
    c = clamp((c - 0.5) * uCon + 0.5, 0.0, 1.0);
    c = c * uGain + uLift * (1.0 - c);
    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
    float r = length(p) / length(vec2(uAspect, 1.0) * 0.5);
    c *= 1.0 - uVig * smoothstep(0.45, 1.05, r);
    c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    gl_FragColor = vec4(c, 1.0);
  }`;

const BLOOM_LEVELS = 5;
const BLOOM_LAST = 0.35; // det groveste niveau (1/32) vejer kun lidt: ellers giver de lange haler et mælket slør på mørke baner

const post = (() => {
  const maxTier = postProbe() ? 2 : 0;
  const pin = postPinned();
  const aa = !!(renderer.getContextAttributes() || {}).antialias; // lærredet selv har antialiasing (kun når der startes på trin 0)
  const gl = renderer.getContext();
  const size = new THREE.Vector2(), fogKeep = new THREE.Color(), fogTmp = new THREE.Color(), tmp = new THREE.Color();
  let rtScene = null, checked = false;
  const bloomRT = [];

  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const pass = (frag, uniforms, extra) => new THREE.RawShaderMaterial(Object.assign({
    uniforms, vertexShader: POST_VERT, fragmentShader: frag,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
  }, extra));
  const uPass = { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } };
  const matPre = pass(POST_PRE, uPass), matDown = pass(POST_DOWN, uPass);
  const matUp = pass(POST_UP, uPass, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const U = {
    tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0 },
    uSat: { value: 1 }, uCon: { value: 1 }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uLift: { value: new THREE.Vector3() },
    uVig: { value: CFG.post.vig }, uAspect: { value: 16 / 9 },
  };
  const matComp = pass(POST_COMP, U), matCompBloom = pass(POST_COMP, U, { defines: { BLOOM: '' } });

  function drawPass(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }
  // Lærredets alfa = 1 overalt (maskeret rydning af kun alfakanalen); three's gemte farvemaske og
  // rydningsfarve nulstilles bagefter, så de sættes igen ved næste brug
  function opaqueCanvas() {
    gl.colorMask(false, false, false, true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
    renderer.state.buffers.color.reset();
  }
  function disposeBloom() {
    for (const rt of bloomRT) rt.dispose();
    bloomRT.length = 0;
  }
  // Målene følger tegnebufferens størrelse (vinduet, pixelforholdet og kvalitetsregulatoren)
  function syncTargets(withBloom) {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(1, size.x), h = Math.max(1, size.y);
    const samples = Math.min(touch.active ? 2 : 4, renderer.capabilities.maxSamples);
    if (!rtScene) {
      rtScene = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, samples, depthBuffer: true, stencilBuffer: false });
      rtScene.texture.colorSpace = THREE.SRGBColorSpace;
      rtScene.texture.internalFormat = 'RGBA8';
      rtScene.isXRRenderTarget = true;
      U.tScene.value = rtScene.texture;
    } else {
      if (rtScene.samples !== samples) { rtScene.samples = samples; rtScene.dispose(); }
      if (rtScene.width !== w || rtScene.height !== h) rtScene.setSize(w, h);
    }
    U.uAspect.value = w / h;
    if (!withBloom) return;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const bw = Math.max(1, Math.round(w / (2 << i))), bh = Math.max(1, Math.round(h / (2 << i)));
      if (!bloomRT[i]) {
        bloomRT[i] = new THREE.WebGLRenderTarget(bw, bh, {
          type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false,
          minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
        });
      } else if (bloomRT[i].width !== bw || bloomRT[i].height !== bh) bloomRT[i].setSize(bw, bh);
    }
    U.tBloom.value = bloomRT[0].texture;
  }
  function renderBloom() {
    const auto = renderer.autoClear;
    renderer.autoClear = false; // alle pas dækker hele målet, og op-passene lægges oven i
    uPass.tSrc.value = rtScene.texture;
    uPass.uTexel.value.set(1 / rtScene.width, 1 / rtScene.height);
    drawPass(matPre, bloomRT[0]);
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      const src = bloomRT[i - 1];
      uPass.tSrc.value = src.texture;
      uPass.uTexel.value.set(1 / src.width, 1 / src.height);
      drawPass(matDown, bloomRT[i]);
    }
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      const src = bloomRT[i];
      uPass.tSrc.value = src.texture;
      uPass.uTexel.value.set(1 / src.width, 1 / src.height);
      uPass.uWeight.value = i === BLOOM_LEVELS - 1 ? BLOOM_LAST : 1;
      drawPass(matUp, bloomRT[i - 1]);
    }
    uPass.uWeight.value = 1;
    renderer.autoClear = auto;
  }
  // Farvestemning ud fra temaet (eller temaets egen `grade`)
  function gradeFor(theme) {
    let g;
    if (theme.moon) g = { name: 'nat', sat: 0.95, con: 1.05, lift: '#0c1430', liftK: 0.04, vig: 0.26, lavaBloom: 0.2 };
    else if ((theme.lavaGlow || 0) >= 1.4) g = { name: 'vulkan', sat: 1.05, con: 1.05, vig: 0.28 };
    else if (theme.sunElev < 12) g = { name: 'gylden', sat: 1.1, gain: '#fff1e0', vig: 0.2 };
    else g = { name: 'dag', sat: 1.06, con: 1.04, vig: CFG.post.vig };
    return theme.grade ? Object.assign(g, theme.grade) : g; // temaets egne værdier vinder
  }
  const displayRGB = (hex, v) => { tmp.set(hex).convertLinearToSRGB(); return v.set(tmp.r, tmp.g, tmp.b); };

  const P = {
    tier: 0, maxTier, pinned: pin !== null, ok: maxTier > 0, emissiveMask: postEmissiveMask,
    aa, choice: POST_START >= 2 ? 'til' : 'fra', grade: null, bloom: CFG.post.bloom,

    render() {
      renderer.info.reset();
      if (this.tier === 0) { renderer.render(scene, camera); opaqueCanvas(); return; }
      const bloom = this.tier >= 2;
      syncTargets(bloom);
      if (!checked) gl.getError(); // tøm fejlkøen før det første billede gennem målene
      const fog = scene.fog;
      if (fog) {
        fogKeep.copy(fog.color);
        fogTmp.copy(fog.color).convertLinearToSRGB();
        fog.color.setRGB(fogTmp.r, fogTmp.g, fogTmp.b, THREE.LinearSRGBColorSpace);
      }
      // Dybden bruges ikke efter scenen: opløs kun farven fra MSAA (r160 opløser ellers også dybden hvert billede)
      renderer.properties.get(rtScene).__ignoreDepthValues = true;
      renderer.setRenderTarget(rtScene);
      renderer.render(scene, camera);
      if (fog) fog.color.copy(fogKeep);
      if (bloom) renderBloom();
      drawPass(bloom ? matCompBloom : matComp, null);
      if (!checked) {
        // Sikkerhedsnet: giver målene en GL-fejl på denne enhed, tegnes der direkte i stedet for et sort billede
        checked = true;
        const err = gl.getError();
        if (err !== gl.NO_ERROR) {
          console.warn('Efterbehandlingen er slået fra (WebGL-fejl ' + err + ')');
          this.maxTier = 0;
          this.ok = false;
          this.setTier(0);
          refreshGfxButton();
        }
      }
    },
    setTheme(theme) {
      const g = gradeFor(theme);
      this.grade = g;
      U.uSat.value = g.sat ?? 1;
      U.uCon.value = g.con ?? 1;
      U.uVig.value = g.vig ?? CFG.post.vig;
      displayRGB(g.gain || '#ffffff', U.uGain.value);
      if (g.lift) {
        const v = displayRGB(g.lift, U.uLift.value);
        v.multiplyScalar((g.liftK ?? 0.04) / Math.max(v.x, v.y, v.z, 1e-4)); // liftens farve, skaleret til styrken liftK
      } else U.uLift.value.set(0, 0, 0);
      this.bloom = g.bloom ?? CFG.post.bloom;
      // Lavahavets glød (mindre i mørke verdener, ellers lægger den et mælket slør over den sorte himmel)
      lavaUniforms.uLavaBloom.value = g.lavaBloom ?? CFG.post.lavaBloom;
      U.uBloom.value = this.bloom / (BLOOM_LEVELS - 1 + BLOOM_LAST); // glødkæden summerer alle niveauer
    },
    // Ingen genoversættelse: begge sammensætninger er oversat på forhånd, og scenens programmer er de samme
    setTier(n) {
      n = clamp(Math.round(+n || 0), 0, this.maxTier);
      if (n < 2) disposeBloom();
      if (n === 0 && rtScene) rtScene.dispose(); // laves igen, når der skiftes op
      this.tier = n;
    },
    // Laveste trin med antialiasing (1, hvis lærredet blev lavet uden)
    floorTier() { return this.aa ? 0 : Math.min(1, this.maxTier); },
    // Trinnet, spilleren har valgt med knappen 'Effekter'
    wantTier() { return this.choice === 'til' ? this.maxTier : this.floorTier(); },
    onLevelLoad() {},
    // Til tests
    sizes() {
      renderer.getDrawingBufferSize(size);
      return {
        buffer: [size.x, size.y], samples: rtScene ? rtScene.samples : 0,
        scene: rtScene ? [rtScene.width, rtScene.height] : null, bloom: bloomRT.map((r) => [r.width, r.height]),
      };
    },
    targets() { return { scene: rtScene, bloom: bloomRT.slice() }; },
    glowBlend, glowMask,
  };
  P.tier = clamp(POST_START, 0, maxTier);
  // Begge sammensætninger (med og uden glød) og glødpassene oversættes nu, så et skift aldrig hakker
  // (ikke når testene har låst trin 0 med ?post=0 – så starter de lidt hurtigere)
  if (maxTier > 0 && pin !== 0) {
    for (const m of [matComp, matCompBloom, matPre, matDown, matUp]) { quad.material = m; renderer.compile(quadScene, quadCam); }
  }
  return P;
})();

// ---- Knappen 'Effekter: Til/Fra' i pausemenuen ----
function refreshGfxButton() {
  const b = $('btn-gfx');
  if (!b) return;
  b.textContent = post.choice === 'til' ? T.gfxOn : T.gfxOff;
  b.classList.toggle('hidden', post.maxTier === 0);
}
function toggleGfx() {
  const on = post.choice !== 'til';
  post.choice = on ? 'til' : 'fra';
  storage.set(GFX_KEY, post.choice);
  post.setTier(post.wantTier());
  // En igangværende afprøvning må ikke bagefter sætte trinnet tilbage over spillerens valg
  if (quality.trial && quality.trial.kind === 'tier') quality.trial = null;
  quality.tierFloor = Math.min(quality.tierFloor, post.tier);
  refreshGfxButton();
  toast(on ? T.toastGfxOn : T.toastGfxOff, '', 1200);
}
refreshGfxButton();
