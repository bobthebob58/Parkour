/* =====================================================================
   7b. SKYER
   Ét instanseret lag af billboards (ét tegnekald): hver sky er en kvadrat-instans, der vender mod
   kameraet, driver rundt om banen, tyndes ud når man kigger lige ned, glider blødt ned i lavaen,
   lyses op nedefra af lavaen og får en sølvkant mod solen. Tæt på kameraet toner skyen ud, så et
   fald gennem skyhavet ikke giver en hvid skærm.
   ===================================================================== */
// Atlas: de tre skytotter (TEX.clouds bruges også af rooftops) side om side; fjerde felt er tomt,
// så bredden er en potens af 2 (WebGL1) og mipmaps aldrig blander to totter
const cloudAtlas = (() => {
  const c = makeCanvas(1024, 256), g = c.getContext('2d');
  TEX.clouds.forEach((t, k) => g.drawImage(t.image, k * 256, 0));
  return toTexture(c, { repeat: false });
})();

// Udtoning tæt på kameraet: helt væk inden for 0,25 × skyens bredde, fuld fra 0,6 × bredden
const CLOUD_NEAR = [0.25, 0.6];
const CLOUD_VERT = /* glsl */`
  attribute vec4 iPos;   // x, y, z, drift (m/s langs x)
  attribute vec4 iSize;  // bredde, højde, felt i atlasset, grundalfa
  attribute float iWrap; // lagets halve bredde: skyerne driver rundt inden for ±iWrap om banens midte
  uniform float uTime; uniform vec3 uCenter;
  varying vec2 vUv; varying vec3 vW; varying float vA;
  #include <fog_pars_vertex>
  void main() {
    vec3 c = iPos.xyz; float W = iWrap;
    c.x = uCenter.x + mod(c.x - uCenter.x + uTime * iPos.w + W, 2.0 * W) - W;
    float a = iSize.w * (1.0 - smoothstep(W * 0.85, W, abs(c.x - uCenter.x)))           // ved sømmen
      * smoothstep(${CLOUD_NEAR[0].toFixed(2)} * iSize.x, ${CLOUD_NEAR[1].toFixed(2)} * iSize.x, length(c - cameraPosition)); // tæt på kameraet
    vA = a;
    vUv = vec2((iSize.z + 0.004 + uv.x * 0.992) * 0.25, uv.y);
    vW = c;
    if (a < 0.003) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; } // usynlig: klippes væk, koster intet
    vec4 mvPosition = viewMatrix * vec4(c, 1.0);
    vec2 off = position.xy * iSize.xy;
    mvPosition.xy += off;
    vW = c + (vec4(off, 0.0, 0.0) * viewMatrix).xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const CLOUD_FRAG = /* glsl */`
  uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity; uniform float uLavaY; uniform vec3 uUnder;
  uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uRim;
  varying vec2 vUv; varying vec3 vW; varying float vA;
  #include <fog_pars_fragment>
  void main() {
    vec4 tx = texture2D(uMap, vUv);
    vec3 V = normalize(vW - cameraPosition);
    float a = tx.a * vA * uOpacity;
    a *= mix(1.0, 0.35, smoothstep(0.55, 0.95, -V.y));   // set lige ovenfra: lavaen skal kunne ses
    a *= smoothstep(uLavaY + 1.0, uLavaY + 12.0, vW.y);  // blød overgang ned i lavaen
    if (a < 0.004) discard;
    vec3 col = uColor * tx.rgb * mix(0.84, 1.16, vUv.y); // mørkere bund, lys top
    col += uUnder * (1.0 - vUv.y) * (1.0 - smoothstep(uLavaY + 20.0, uLavaY + 45.0, vW.y)); // lavaens glød nedefra
    col += uSunColor * pow(max(dot(V, uSunDir), 0.0), 6.0) * (1.0 - tx.a) * uRim;         // sølvkant mod solen
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

const cloudUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
Object.assign(cloudUniforms, {
  uMap: { value: cloudAtlas }, uColor: { value: new THREE.Color('#ffffff') }, uOpacity: { value: 1 },
  uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uLavaY: { value: CFG.lavaY },
  uUnder: { value: new THREE.Color() }, uRim: { value: 1.2 },
  // Delt med himlen (samme objekter, ikke kopier)
  uSunDir: skyUniforms.uSunDir, uSunColor: skyUniforms.uSunColor,
});

// Kildedata i vigtighedsorden (horisont, fjerskyer, skyhav); GPU-attributterne er de samme skyer
// sorteret bagfra og frem
const CLOUD_MAX = 134;
const cloudSrc = {
  n: 0, pos: new Float32Array(CLOUD_MAX * 4), size: new Float32Array(CLOUD_MAX * 4),
  wrap: new Float32Array(CLOUD_MAX), sea: new Uint8Array(CLOUD_MAX),
};
const cloudGeo = new THREE.InstancedBufferGeometry();
{
  const quad = new THREE.PlaneGeometry(1, 1);
  cloudGeo.index = quad.index;
  cloudGeo.setAttribute('position', quad.attributes.position);
  cloudGeo.setAttribute('uv', quad.attributes.uv);
  const attr = (name, k) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(CLOUD_MAX * k), k);
    a.setUsage(THREE.DynamicDrawUsage);
    cloudGeo.setAttribute(name, a);
    return a;
  };
  attr('iPos', 4); attr('iSize', 4); attr('iWrap', 1);
  cloudGeo.instanceCount = 0;
}
const cloudMesh = new THREE.Mesh(cloudGeo, new THREE.ShaderMaterial({
  uniforms: cloudUniforms, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG,
  transparent: true, depthWrite: false, fog: true,
}));
cloudMesh.frustumCulled = false;
cloudMesh.matrixAutoUpdate = false;
cloudMesh.renderOrder = -8; // tegnes først blandt de gennemsigtige (stjernerne er -9); gløder og partikler lægger sig ovenpå
scene.add(cloudMesh);

// Sortering (bagfra og frem) hvert kvarte sekund, eller når kameraet har flyttet sig mere end 5 m
const cloudState = { clock: 0, density: 1, sortIn: 0, cam: new THREE.Vector3(1e9, 0, 0), order: [], key: new Float32Array(CLOUD_MAX), dirty: true };

function buildClouds(bounds) {
  const rng = mulberry32(Math.floor(bounds.cx * 13 + bounds.cz * 7) + 99);
  const cx = bounds.cx, cz = bounds.cz, R = bounds.radius + 260;
  const layers = [[], [], []]; // 0 = horisont, 1 = fjerskyer, 2 = skyhav
  // W: lagets halve bredde, så ingen sky står i sømmens udtoning fra start
  const add = (L, W, x, y, z, s, mi) => layers[L].push([x, y, z, (0.6 + rng() * 1.2) * 0.4, s, mi, W]);
  // Skyhav under banen (mellem platformene og lavaen)
  for (let i = 0; i < 70; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * R;
    add(2, R / 0.85, cx + Math.cos(a) * r, -18 - rng() * 22, cz + Math.sin(a) * r, 35 + rng() * 70, 3 + Math.floor(rng() * 3));
  }
  // Fjerne skyer i horisonten
  for (let i = 0; i < 46; i++) {
    const a = rng() * Math.PI * 2, r = R * 0.8 + rng() * 380;
    add(0, (R * 0.8 + 380) / 0.85, cx + Math.cos(a) * r, -5 + rng() * 70, cz + Math.sin(a) * r, 80 + rng() * 140, Math.floor(rng() * 3));
  }
  // Høje fjerskyer
  for (let i = 0; i < 18; i++) {
    const a = rng() * Math.PI * 2, r = rng() * R;
    add(1, R / 0.85, cx + Math.cos(a) * r, 90 + rng() * 60, cz + Math.sin(a) * r, 90 + rng() * 120, 3 + Math.floor(rng() * 3));
  }
  const S = cloudSrc;
  let k = 0;
  layers.forEach((list, L) => {
    for (const [x, y, z, v, s, mi, W] of list) {
      S.pos.set([x, y, z, v], k * 4);
      S.size.set([s, s * 0.55, mi % 3, mi < 3 ? 0.9 : 0.6], k * 4);
      S.wrap[k] = W;
      S.sea[k] = L === 2 ? 1 : 0;
      k++;
    }
  });
  S.n = k;
  cloudUniforms.uCenter.value.set(cx, 0, cz);
  cloudState.clock = 0;
  cloudState.dirty = true;
  sortClouds();
}

function sortClouds() {
  const S = cloudSrc, st = cloudState, cam = camera.position;
  const n = Math.min(S.n, Math.ceil(S.n * st.density));
  const t = st.clock, cx = cloudUniforms.uCenter.value.x;
  const order = st.order, key = st.key;
  let same = order.length === n;
  const prev = same ? order.slice() : null;
  order.length = n;
  for (let i = 0; i < n; i++) {
    order[i] = i;
    const W = S.wrap[i], u = S.pos[i * 4] - cx + t * S.pos[i * 4 + 3] + W;
    const dx = cx + u - Math.floor(u / (2 * W)) * 2 * W - W - cam.x;
    const dy = S.pos[i * 4 + 1] - cam.y, dz = S.pos[i * 4 + 2] - cam.z;
    key[i] = dx * dx + dy * dy + dz * dz;
  }
  order.sort((a, b) => key[b] - key[a]);
  if (same) for (let i = 0; i < n; i++) if (order[i] !== prev[i]) { same = false; break; }
  st.sortIn = 0.25;
  st.cam.copy(cam);
  if (same && !st.dirty) return;
  st.dirty = false;
  const A = cloudGeo.attributes, P = A.iPos.array, Z = A.iSize.array, Wr = A.iWrap.array;
  const seaA = 0.6 + 0.4 * st.density; // færre skyer i havet: de tilbageværende bliver også tyndere
  for (let j = 0; j < n; j++) {
    const i = order[j];
    for (let c = 0; c < 4; c++) { P[j * 4 + c] = S.pos[i * 4 + c]; Z[j * 4 + c] = S.size[i * 4 + c]; }
    if (S.sea[i]) Z[j * 4 + 3] *= seaA;
    Wr[j] = S.wrap[i];
  }
  A.iPos.needsUpdate = A.iSize.needsUpdate = A.iWrap.needsUpdate = true;
  cloudGeo.instanceCount = n;
}

const _lavaUnder = new THREE.Color('#ff5a1e');
function setCloudTheme(theme) {
  const clouds = theme.clouds ?? 1; // 0 = ingen skyer (fx i rummet)
  cloudUniforms.uColor.value.set(theme.cloud);
  cloudUniforms.uOpacity.value = clouds;
  cloudUniforms.uUnder.value.copy(_lavaUnder).multiplyScalar(0.35 * theme.lavaGlow);
  cloudMesh.visible = clouds > 0.01;
}

function updateClouds(dt, elapsed) {
  const st = cloudState;
  if (!debug.freeze) st.clock += dt; // står stille, når testene fryser tiden
  cloudUniforms.uTime.value = st.clock;
  st.sortIn -= dt;
  if (cloudMesh.visible && (st.sortIn <= 0 || st.dirty || st.cam.distanceToSquared(camera.position) > 25)) sortClouds();
}

// Andel af skyerne der tegnes (1 = alle); sænkes på svage telefoner. Skyhavet skæres fra først.
function setCloudDensity(f) {
  const d = Math.max(0, Math.min(1, f));
  if (d !== cloudState.density) { cloudState.density = d; cloudState.dirty = true; }
}
