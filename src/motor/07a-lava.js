/* =====================================================================
   7a. LAVAHAVET (animeret shader i bunden af verden)
   Mønstret kommer fra en lille tilbar støjtekstur med mipmaps (TEX.lavaNoise, 06) i stedet for
   støj regnet pr. pixel: billigere, og det kravler ikke i det fjerne.
   ===================================================================== */
const LAVA_VERT = /* glsl */`
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const LAVA_FRAG = /* glsl */`
  uniform float uTime; uniform float uGlow; uniform sampler2D uNoise; uniform float uDetail;
  uniform vec3 uLavaAvg; uniform vec2 uLavaFog; uniform float uLavaBloom; uniform vec4 uSplash;
  varying vec3 vWorld;
  ${SKY_FN}
  void main() {
    vec2 P = vWorld.xz * 0.0075;                                  // 4 støjceller pr. flise = 33 m pr. celle
    float t = uTime * 0.0112;
    // To opslag i alt (hvert opslag koster i software-WebGL). Første: forvrængning (R, G) og revnefelt (A),
    // i en anden skala end pølene, så gentagelsen ikke ses. Revnerne forvrænges ikke (ellers ligner de marmor).
    vec4 w = texture2D(uNoise, P * 0.71 + vec2(0.0, t * 0.5));
    vec2 q = w.rg;
    float c2 = w.a;
    // km-skala: bugtende floder og skorpemarker (regnet i stedet for et tredje opslag)
    float bias = 0.06 * sin(dot(vWorld.xz, vec2(0.0071, 0.0043)) + 2.5 * q.x);
    vec2 pn = P + 0.42 * q + vec2(t * 0.6, -t * 0.4);
    vec4 w2 = texture2D(uNoise, pn);                              // B: hovedfeltet (pøle), A: skorpens lyse/mørke flager
    float n = w2.b;
    float fn = fwidth(n), fc = fwidth(c2);                       // tærskler følger pixelens fodaftryk
    float h = n + bias;
    float heat = smoothstep(0.53 - 0.25 * fn, 0.82 + 0.25 * fn, h);            // varme, flydende pøle
    float cw = 0.045 + 0.5 * fc;
    float crack = (1.0 - smoothstep(0.0, cw, abs(c2 - 0.5))) * (0.045 / cw); // tynde glødende revner i skorpen
    float rim = smoothstep(0.5 - 0.5 * fn, 0.53, h) * (1.0 - smoothstep(0.53, 0.56 + 0.5 * fn, h)); // glødende kant om hver pøl
    float pulse = 0.85 + 0.15 * sin(uTime * 1.7 + n * 14.0);
    vec3 crust = vec3(0.07, 0.016, 0.006) * (0.6 + 0.8 * w2.a);
    vec3 hot = mix(vec3(1.0, 0.22, 0.02) * 1.6, vec3(1.0, 0.62, 0.16) * 2.6, smoothstep(0.725, 0.96, h));
    vec3 col = mix(crust, hot * pulse, heat) + vec3(1.0, 0.3, 0.04) * (1.4 * crack + 0.5 * rim) * (1.0 - heat) * pulse;
    // Langt væk er mønstret mindre end en pixel: brug gennemsnitsgløden
    float lod = smoothstep(8.0, 32.0, length(fwidth(P)) * 256.0);
    col = mix(col, uLavaAvg, lod);
    vec3 V = normalize(vWorld - cameraPosition);
    if (uDetail > 0.5) { // blank skorpe: himlen spejler sig, og solen glimter (hældningen tages fra felterne)
      vec3 N = normalize(vec3((c2 - 0.5) * 0.5, 1.0, (w2.a - 0.5) * 0.5));
      vec3 R = reflect(V, N);
      float k = 1.0 - max(dot(-V, N), 0.0), k2 = k * k;
      float F = 0.04 + 0.96 * k2 * k2 * k;                       // Schlick
      float g = max(1.0 - (1.0 - dot(R, uSunDir)) * 100.0, 0.0); // smal glimt-lap (≈ pow(·, 300))
      float m = (1.0 - heat) * (1.0 - crack) * (1.0 - rim) * (1.0 - 0.6 * lod);
      col += m * (F * mix(uHorizon, uTop, clamp(R.y, 0.0, 1.0)) * 0.08 + uSunColor * (g * g * g * 0.4));
    }
    // Plask, hvor løberen faldt i (lavaSplash)
    float splash = 0.0;
    float age = uTime - uSplash.z;
    if (uSplash.w > 0.0 && age < 3.0) {
      float d = length(vWorld.xz - uSplash.xy);
      float r1 = (d - age * 6.5) * 0.8, r2 = (d - age * 3.2) * 1.2;
      float ring = exp(-r1 * r1) * exp(-age * 1.4);
      float ring2 = exp(-r2 * r2) * exp(-age * 2.0);
      float core = exp(-d * 0.55) * exp(-age * 2.2);
      splash = (ring * 2.0 + ring2 * 1.2 + core * 3.5) * uSplash.w;
      col += vec3(1.0, 0.55, 0.15) * splash;
    }
    col *= uGlow;
    // Horisonten går sømløst over i himlen (himlen er ikke tonemappet, så den blandes ind efter)
    float f = smoothstep(uLavaFog.x, uLavaFog.y, length(vWorld - cameraPosition));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    if (f > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, skyColor(V), f);
    #include <colorspace_fragment>
    // Glødmaske (alfa = 1 − glød): revner, kanter, varme kerner og plasket
    float glow = clamp(crack + rim * 0.6 + heat * smoothstep(0.75, 0.93, h), 0.0, 1.0) * uLavaBloom + min(splash, 1.0) * 0.6;
    gl_FragColor.a = 1.0 - clamp(glow, 0.0, 1.0) * (1.0 - f);
  }`;
const lavaUniforms = {
  ...skyUniforms, // samme værdiobjekter som himlen: applyTheme opdaterer begge på én gang
  uTime: { value: 0 }, uGlow: { value: 1 }, uNoise: { value: TEX.lavaNoise },
  uDetail: { value: renderer.capabilities.isWebGL2 ? 1 : 0 },
  uLavaAvg: { value: new THREE.Vector3(0.21, 0.082, 0.026) }, // col's middelværdi som den ses på skærmen (gamma-rum, efter ACES), før uGlow
  uLavaFog: { value: new THREE.Vector2(160, 1500) },
  uLavaBloom: { value: CFG.post.lavaBloom },
  uSplash: { value: new THREE.Vector4(0, 0, -99, 0) },
};
const lava = new THREE.Mesh(
  new THREE.PlaneGeometry(5000, 5000),
  new THREE.ShaderMaterial({
    uniforms: lavaUniforms, vertexShader: LAVA_VERT, fragmentShader: LAVA_FRAG, fog: false,
    extensions: { derivatives: true },
  }),
);
lava.rotation.x = -Math.PI / 2;
lava.position.y = CFG.lavaY;
// Tegnes efter banens uigennemsigtige ting (men før himlen): lava bag platforme afvises af dybdetesten
// i stedet for at blive farvelagt og malet over
lava.renderOrder = 900;
scene.add(lava);

function setLavaTheme(theme) {
  lavaUniforms.uGlow.value = 0.85 + theme.lavaGlow * 0.15;
  lavaUniforms.uLavaFog.value.set(theme.fogNear * 1.6, Math.min(theme.fogFar * 1.6, 2300));
  lavaUniforms.uLavaBloom.value = theme.grade?.lavaBloom ?? CFG.post.lavaBloom;
}

// Ekstra detaljer i lavaen (blank skorpe); slås fra på svage telefoner og altid på WebGL1
function setLavaDetail(on) {
  lavaUniforms.uDetail.value = on && renderer.capabilities.isWebGL2 ? 1 : 0;
}

// Plask i lavaen, hvor løberen faldt i (ringe af varme ruller ud i 3 s)
function lavaSplash(x, z) {
  if (debug.quiet) return; // testrobottens prøvehop må ikke efterlade plask
  lavaUniforms.uSplash.value.set(x, z, lavaUniforms.uTime.value, 1);
}
