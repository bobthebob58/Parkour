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
  vec3 skyColor(vec3 d) {
    float h = d.y;
    vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.5));
    col = mix(col, uBottom, smoothstep(-0.02, -0.6, h));
    col += uHorizon * 0.18 * exp(-abs(h) * 16.0);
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
  ${SKY_FN}
  void main() {
    vec3 d = normalize(vDir);
    float s = max(dot(d, uSunDir), 0.0);
    float size = mix(0.99955, 0.99965, uMoon);
    float disk = smoothstep(size, size + 0.00012, s);
    vec3 diskCol = mix(uSunColor * 9.0, vec3(0.85, 0.9, 1.0) * 1.6, uMoon);
    gl_FragColor = vec4(skyColor(d) + diskCol * disk, 1.0);
    #include <colorspace_fragment>
  }`;
const skyUniforms = {
  uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uMoon: { value: 0 },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
  side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
});
const skyGroup = new THREE.Group();
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
skyMesh.renderOrder = -10;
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

// Miljøkort (refleksioner) genereres fra himlen for hvert tema
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
let envRT = null;

// Lavaen og dens glød (07a-lava.js) og skyerne (07b-skyer.js) ligger i egne filer.

// Gløder der stiger op fra lavaen
const emberUniforms = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uScale: { value: window.innerHeight } };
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
      uniform float uTime; uniform vec3 uCenter; uniform float uScale;
      varying float vA;
      void main() {
        float h = mod(position.y + uTime * aSpeed, 48.0);
        vec3 w;
        w.x = uCenter.x + mod(position.x - uCenter.x + 110.0, 220.0) - 110.0 + sin(uTime * 0.8 + aPhase) * 1.6;
        w.z = uCenter.z + mod(position.z - uCenter.z + 110.0, 220.0) - 110.0 + cos(uTime * 0.6 + aPhase) * 1.6;
        w.y = ${CFG.lavaY.toFixed(1)} + h;
        vA = (1.0 - h / 48.0) * smoothstep(0.0, 3.0, h);
        vec4 mv = viewMatrix * vec4(w, 1.0);
        gl_PointSize = clamp(uScale * 0.35 / -mv.z, 1.0, 18.0);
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
  const embers = new THREE.Points(g, m);
  embers.frustumCulled = false;
  scene.add(embers);
}

// ---- Lys ----
const hemi = new THREE.HemisphereLight('#cfe0ff', '#ff6a2a', 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffffff', 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 260;
sun.shadow.camera.left = -34; sun.shadow.camera.right = 34;
sun.shadow.camera.top = 34; sun.shadow.camera.bottom = -34;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.035;
scene.add(sun, sun.target);
// Lavaens glød oplyser platformenes undersider
const lavaLight = new THREE.DirectionalLight('#ff6a2a', 0.9);
scene.add(lavaLight, lavaLight.target);
const sunDir = new THREE.Vector3();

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
  sun.userData.dir = new THREE.Vector3(sunDir.x, Math.max(sunDir.y, 0.42), sunDir.z).normalize();
  sun.color.set(theme.sunColor);
  sun.intensity = theme.sunInt;
  hemi.color.set(theme.hemiSky);
  hemi.intensity = theme.hemiInt;
  lavaLight.intensity = 0.55 * theme.lavaGlow;
  scene.fog.color.set(theme.fog);
  scene.fog.near = theme.fogNear;
  scene.fog.far = theme.fogFar;
  setLavaTheme(theme);
  starMat.opacity = theme.stars;
  renderer.toneMappingExposure = theme.exposure;
  setCloudTheme(theme);
  MAT.stoneTop.color.set(theme.stone);
  MAT.rock.color.set(theme.stone).lerp(new THREE.Color('#ffffff'), 0.25);
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.035);
  scene.environment = envRT.texture;
  post.setTheme(theme);
}

// ---- Skyggebudget ----
// every: skyggekortet tegnes hvert n'te billede (2 på svage telefoner); force: tegn det næste billede uanset
const shadowBudget = { every: 1, tick: 0, force: false };
function applyShadowBudget(touchOn) {
  if (touchOn && sun.shadow.mapSize.x > 1024) {
    sun.shadow.mapSize.set(1024, 1024);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
}

// Punktstørrelser (gløder og partikler) følger den faktiske opløsning, også når kvalitetsregulatoren
// ændrer pixelforholdet. (Stjernernes PointsMaterial ganger selv med pixelforholdet.)
function syncPointScale() {
  const s = window.innerHeight * renderer.getPixelRatio();
  emberUniforms.uScale.value = s;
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
  const d = sun.userData.dir;
  sun.position.set(pb.x + d.x * 120, pb.y + d.y * 120, pb.z + d.z * 120);
  sun.target.position.set(pb.x, pb.y, pb.z);
  lavaLight.position.set(pb.x, pb.y - 100, pb.z);
  lavaLight.target.position.set(pb.x, pb.y, pb.z);
}

