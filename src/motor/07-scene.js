/* =====================================================================
   7. RENDERER, SCENE, HIMMEL, SKYER, LAVA OG LYS
   ===================================================================== */
const canvas = $('game-canvas');
// Efterbehandlingens trin (07c) bestemmes før rendereren: med glød og farvestemning tegnes scenen
// i et eget antialiaseret mål, så selve lærredet skal kun have antialiasing på trin 0 (den direkte vej).
const POST_START = postStartTier();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: POST_START === 0, powerPreference: 'high-performance' });
renderer.info.autoReset = false; // post.render nulstiller tællerne én gang pr. billede (alle pas tælles med)
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(CFG.camera.fov, window.innerWidth / window.innerHeight, 0.1, 2600);
scene.fog = new THREE.Fog('#b3d4f4', 100, 700);

buildTextures();
buildMaterials();

// ---- Himmel (gradient-shader med sol/måne) ----
// SKY_FN er himlens farve i en retning (uden selve sol-/måneskiven). Lavaen og skyerne bruger den
// også, så horisonten går sømløst over i himlen.
const SKY_FN = /* glsl */`
  uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;
  uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uMoon;
  uniform vec4 uLavaHaze;                         // varmedis fra lavaen i horisonten (rgb = farve, a = aftagning)
  uniform vec3 uLavaEnv; uniform float uEnvLava;  // kun mens miljøkortet bages: lavaen under horisonten
  vec3 skyColor(vec3 d) {
    float h = d.y;
    vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.5));
    col = mix(col, uBottom, smoothstep(-0.02, -0.6, h));
    float band = mix(1.0, step(0.0, h), uEnvLava);
    col += (uHorizon * 0.18 * exp(-abs(h) * 16.0) + uLavaHaze.rgb * exp(-abs(h) * uLavaHaze.a)) * band;
    col = mix(col, uLavaEnv, uEnvLava * smoothstep(-0.03, -0.25, h));
    float s = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (pow(s, 90.0) * 0.55 + pow(s, 7.0) * 0.22) * (1.0 - uMoon * 0.65);
    return col;
  }`;
const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;
const SKY_FRAG = /* glsl */`
  varying vec3 vDir;
  uniform float uEnvScale; uniform float uSunBloom; uniform float uGlowOut;
  ${SKY_FN}
  void main() {
    vec3 d = normalize(vDir);
    float s = max(dot(d, uSunDir), 0.0);
    float size = mix(0.99955, 0.99965, uMoon);
    float disk = smoothstep(size, size + 0.00012, s);
    vec3 diskCol = mix(uSunColor * 9.0, vec3(0.85, 0.9, 1.0) * 1.6, uMoon);
    vec3 col = (skyColor(d) + diskCol * disk) * mix(1.0, uEnvScale, uEnvLava);
    // Glødmasken (alfa = 1 - glød): solskiven og lyset tæt om den. Kun når scenen tegnes i et mål.
    float glow = clamp(disk * uSunBloom + pow(s, 900.0) * 0.3, 0.0, 0.9) * uGlowOut * (1.0 - uEnvLava);
    gl_FragColor = vec4(col, 1.0 - glow);
    #include <colorspace_fragment>
  }`;
const skyUniforms = {
  uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uMoon: { value: 0 },
  uLavaHaze: { value: new THREE.Vector4(0, 0, 0, 18) }, uLavaEnv: { value: new THREE.Color() }, uEnvLava: { value: 0 },
  uEnvScale: { value: 1 }, uSunBloom: { value: CFG.post.sunBloom }, uGlowOut: { value: 0 },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
  side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
});
const skyGroup = new THREE.Group();
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
// Himlen tegnes som det SIDSTE uigennemsigtige (dybde 1, ingen dybdeskrivning): dybdetesten springer alle
// pixels over, som platforme og lava allerede dækker. Intet andet uigennemsigtigt må derfor have depthWrite: false.
skyMesh.renderOrder = 1000;
skyMesh.frustumCulled = false;
skyGroup.add(skyMesh);

// Stjerner (synlige ved skumring og nat)
const starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
{
  const rng = mulberry32(77), N = 1600, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = rng() * 2 - 1, a = rng() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    const y = Math.abs(u) * 0.95 + 0.05;
    pos[i * 3] = Math.cos(a) * r * 900; pos[i * 3 + 1] = y * 900; pos[i * 3 + 2] = Math.sin(a) * r * 900;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(g, starMat);
  stars.renderOrder = -9;
  stars.frustumCulled = false;
  skyGroup.add(stars);
}
scene.add(skyGroup);
// Glødmasken skrives kun, når scenen tegnes i efterbehandlingens mål; lærredet (trin 0) får alfa 1
scene.onBeforeRender = (r, s, c, target) => { skyUniforms.uGlowOut.value = target ? 1 : 0; };

// Miljøkort (refleksioner) genereres fra himlen for hvert tema
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
let envRT = null;

// Lavaen og dens glød (07a-lava.js) og skyerne (07b-skyer.js) ligger i egne filer.

// Gløder der stiger op fra lavaen
const emberUniforms = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uScale: { value: window.innerHeight }, uPR: { value: 1 } };
{
  const rng = mulberry32(3), N = 700;
  const pos = new Float32Array(N * 3), spd = new Float32Array(N), ph = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (rng() - 0.5) * 220; pos[i * 3 + 1] = rng() * 48; pos[i * 3 + 2] = (rng() - 0.5) * 220;
    spd[i] = 1.5 + rng() * 4; ph[i] = rng() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSpeed', new THREE.BufferAttribute(spd, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: emberUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aSpeed; attribute float aPhase;
      uniform float uTime; uniform vec3 uCenter; uniform float uScale; uniform float uPR;
      varying float vA;
      void main() {
        float h = mod(position.y + uTime * aSpeed, 48.0);
        vec3 w;
        w.x = uCenter.x + mod(position.x - uCenter.x + 110.0, 220.0) - 110.0 + sin(uTime * 0.8 + aPhase) * 1.6;
        w.z = uCenter.z + mod(position.z - uCenter.z + 110.0, 220.0) - 110.0 + cos(uTime * 0.6 + aPhase) * 1.6;
        w.y = ${CFG.lavaY.toFixed(1)} + h;
        vA = (1.0 - h / 48.0) * smoothstep(0.0, 3.0, h);
        vec4 mv = viewMatrix * vec4(w, 1.0);
        gl_PointSize = clamp(uScale * 0.35 / -mv.z, 1.0 * uPR, 18.0 * uPR);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA;
        gl_FragColor = vec4(vec3(1.0, 0.55, 0.18) * 1.8, a);
      }`,
  });
  glowBlend(m);
  const embers = new THREE.Points(g, m);
  embers.frustumCulled = false;
  scene.add(embers);
}

// ---- Lys ----
// Solen + et svagt himmellys. Lavaens glød nedefra ligger i miljøkortet (lavaen bages ind under horisonten).
const HEMI_GROUND = new THREE.Color('#3a1408');
const LAVA_ENV = new THREE.Color(0.55, 0.13, 0.03); // lavahavets gennemsnitlige stråling (lineær)
const hemi = new THREE.HemisphereLight('#cfe0ff', HEMI_GROUND, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffffff', 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 260;
setShadowExtent(CFG.shadow.half);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.035;
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3();
const _tc = new THREE.Color();
// Skyggekortet tegnes kun, når updateWorld beder om det (se skyggebudgettet nedenfor)
renderer.shadowMap.autoUpdate = false;
function setShadowExtent(half) {
  const S = sun.shadow.camera;
  S.left = -half; S.right = half; S.top = half; S.bottom = -half;
  S.updateProjectionMatrix();
}

function applyTheme(theme) {
  skyUniforms.uTop.value.set(theme.top);
  skyUniforms.uHorizon.value.set(theme.horizon);
  skyUniforms.uBottom.value.set(theme.bottom);
  skyUniforms.uSunColor.value.set(theme.sunColor);
  skyUniforms.uMoon.value = theme.moon ? 1 : 0;
  const el = theme.sunElev * DEG, az = theme.sunAz * DEG;
  sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  skyUniforms.uSunDir.value.copy(sunDir);
  // Lyset må aldrig komme helt vandret ind (ellers bliver skyggerne meterlange)
  const d = sun.userData.dir = new THREE.Vector3(sunDir.x, Math.max(sunDir.y, 0.42), sunDir.z).normalize();
  // Skyggekameraets akser (samme som lookAt i DirectionalLightShadow): bruges til at låse midten til hele texels
  sun.userData.sx = new THREE.Vector3().crossVectors(THREE.Object3D.DEFAULT_UP, d).normalize();
  sun.userData.sy = new THREE.Vector3().crossVectors(d, sun.userData.sx);
  shadowBudget.force = true;
  sun.color.set(theme.sunColor);
  sun.intensity = theme.sunInt;
  hemi.color.set(theme.hemiSky);
  hemi.groundColor.copy(HEMI_GROUND).multiplyScalar(theme.lavaGlow);
  hemi.intensity = theme.hemiInt * CFG.light.hemi;
  // Varmedis over lavaen i horisonten: tydelig i mørke verdener, svag (eller væk) under en lys horisont
  const hz = skyUniforms.uHorizon.value;
  const k = (theme.haze ?? 0.28) * theme.lavaGlow * (1 - Math.min(1, (0.2126 * hz.r + 0.7152 * hz.g + 0.0722 * hz.b) * 1.4));
  skyUniforms.uLavaHaze.value.set(1.0 * k, 0.28 * k, 0.06 * k, 18);
  scene.fog.color.set(theme.fog);
  scene.fog.near = theme.fogNear;
  scene.fog.far = theme.fogFar;
  setLavaTheme(theme);
  starMat.opacity = theme.stars;
  renderer.toneMappingExposure = theme.exposure;
  setCloudTheme(theme);
  MAT.stoneTop.color.set(theme.stone);
  MAT.rock.color.set(theme.stone).lerp(new THREE.Color('#ffffff'), 0.25);
  // Miljøkortet: himlen foroven og lavaen (set gennem skyhavet) forneden, skaleret med envInt
  skyUniforms.uLavaEnv.value.copy(LAVA_ENV).multiplyScalar(theme.lavaGlow)
    .lerp(_tc.set(theme.bottom), 1 - (theme.envLava ?? 0.75))
    .lerp(_tc.set(theme.cloud).multiplyScalar(0.5), 0.25 * (theme.clouds ?? 1));
  skyUniforms.uEnvScale.value = theme.envInt ?? CFG.light.env;
  skyUniforms.uEnvLava.value = 1;
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.035);
  skyUniforms.uEnvLava.value = 0;
  scene.environment = envRT.texture;
  post.setTheme(theme);
}

// ---- Skyggebudget ----
// every: skyggekortet tegnes hvert n'te billede (2 på svage telefoner); force: tegn det næste billede uanset
const shadowBudget = { every: 1, tick: 0, force: true };
// Touch: mindre kort (1024) over et mindre område (±halfTouch), så texlerne bliver skarpere end før
function applyShadowBudget(touchOn) {
  const size = touchOn ? 1024 : 2048;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  setShadowExtent(touchOn ? CFG.shadow.halfTouch : CFG.shadow.half);
  shadowBudget.force = true;
}

// Punktstørrelser (gløder og partikler) følger den faktiske opløsning, også når kvalitetsregulatoren
// ændrer pixelforholdet. (Stjernernes PointsMaterial ganger selv med pixelforholdet.)
function syncPointScale() {
  const s = window.innerHeight * renderer.getPixelRatio();
  emberUniforms.uScale.value = s;
  emberUniforms.uPR.value = renderer.getPixelRatio();
  particles.uniforms.uScale.value = s;
}

// Himlen, lavaen, gløderne og lyset følger kameraet og spilleren (kaldes hvert billede fra frame())
function updateWorld(dt, elapsed) {
  const pb = player.body.position;
  skyGroup.position.copy(camera.position);
  lavaUniforms.uTime.value = elapsed;
  emberUniforms.uTime.value = elapsed;
  emberUniforms.uCenter.value.set(pb.x, 0, pb.z);
  lava.position.x = Math.round(camera.position.x / 50) * 50;
  lava.position.z = Math.round(camera.position.z / 50) * 50;
  // Skyggen: kortet tegnes hvert shadowBudget.every'te billede (eller når force er sat). Under testenes
  // frysning og med frit kamera tegnes det hvert billede, så skærmbilleder altid har den rigtige skygge.
  const always = debug.freeze || debug.freeCam;
  if (always || shadowBudget.force || ++shadowBudget.tick >= shadowBudget.every) {
    shadowBudget.tick = 0;
    shadowBudget.force = false;
    placeSun(pb);
    renderer.shadowMap.needsUpdate = true;
  }
}

// Skyggekortets midte: lidt foran spilleren i kameraets vandrette blikretning og låst til hele texels
// i lysets plan. Lysretningen er fast pr. bane, så kortets gitter står stille i verden (ingen kravlende kanter).
const _sc = new THREE.Vector3(), _fw = new THREE.Vector3();
function placeSun(pb) {
  const d = sun.userData.dir, sx = sun.userData.sx, sy = sun.userData.sy, S = sun.shadow.camera;
  const half = S.right;
  const ahead = Math.min(touch.active ? CFG.shadow.aheadTouch : CFG.shadow.ahead, half - 6);
  camera.getWorldDirection(_fw);
  _fw.y = 0;
  if (_fw.lengthSq() > 1e-6) _fw.normalize();
  _sc.set(pb.x + _fw.x * ahead, pb.y, pb.z + _fw.z * ahead);
  const texel = (S.right - S.left) / sun.shadow.mapSize.x;
  const u = _sc.dot(sx), v = _sc.dot(sy);
  _sc.addScaledVector(sx, Math.round(u / texel) * texel - u).addScaledVector(sy, Math.round(v / texel) * texel - v);
  sun.target.position.copy(_sc);
  sun.position.copy(_sc).addScaledVector(d, 120);
}

