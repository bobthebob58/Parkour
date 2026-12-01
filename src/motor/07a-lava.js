/* =====================================================================
   7a. LAVAHAVET (animeret shader i bunden af verden)
   Mønstret er støj regnet pr. pixel (skarpe revner helt tæt på). I det fjerne glider det over i en
   middelfarve og derefter i himlen, så det ikke flimrer.
   ===================================================================== */
const LAVA_VERT = /* glsl */`
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const LAVA_FRAG = /* glsl */`
  uniform float uTime; uniform float uGlow; uniform float uDetail;
  uniform vec3 uLavaAvg; uniform vec2 uLavaFog; uniform float uLavaBloom; uniform vec4 uSplash;
  varying vec3 vWorld;
  ${SKY_FN}
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = r * p * 2.03; a *= 0.5; }
    return v;
  }
  void main() {
    vec2 p = vWorld.xz * 0.03;
    float t = uTime * 0.045;
    vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3) - t * 0.8));
    float n = fbm(p + 1.7 * q + vec2(t * 0.6, -t * 0.4));
    float fn = fwidth(n);
    float heat = smoothstep(0.5 - fn, 0.68 + fn, n);              // varme, flydende pøle
    float c2 = fbm(p * 3.1 + q * 2.5 - t * 0.5);
    // Tynde glødende revner i skorpen. Stregen bredes ud efter pixelens fodaftryk (og dæmpes tilsvarende),
    // så den ikke flimrer i det fjerne.
    float cw = 0.035 + fwidth(c2);
    float crack = (1.0 - smoothstep(0.0, cw, abs(c2 - 0.5))) * (0.035 / cw);
    float pulse = 0.8 + 0.2 * sin(uTime * 1.7 + n * 24.0);
    float flake = noise(p * 7.0);
    vec3 crust = vec3(0.07, 0.016, 0.006) * (0.6 + 0.8 * flake);
    vec3 hot = mix(vec3(1.0, 0.22, 0.02) * 1.6, vec3(1.0, 0.62, 0.16) * 2.6, smoothstep(0.62, 0.78, n));
    vec3 col = mix(crust, hot * pulse, heat);
    col += vec3(1.0, 0.3, 0.04) * 1.4 * crack * (1.0 - heat) * pulse;
    // Langt væk er mønstret mindre end en pixel: brug gennemsnitsgløden
    float lod = smoothstep(5.0, 20.0, length(fwidth(vWorld.xz)));
    col = mix(col, uLavaAvg, lod);
    vec3 V = normalize(vWorld - cameraPosition);
    if (uDetail > 0.5) { // blank skorpe: himlen spejler sig, og solen glimter (hældningen tages fra felterne)
      vec3 N = normalize(vec3((c2 - 0.5) * 0.5, 1.0, (flake - 0.5) * 0.5));
      vec3 R = reflect(V, N);
      float k = 1.0 - max(dot(-V, N), 0.0), k2 = k * k;
      float F = 0.04 + 0.96 * k2 * k2 * k;                       // Schlick
      float g = max(1.0 - (1.0 - dot(R, uSunDir)) * 100.0, 0.0); // smal glimt-lap (≈ pow(·, 300))
      float m = (1.0 - heat) * (1.0 - crack) * (1.0 - 0.6 * lod);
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
    // Glødmaske (alfa = 1 − glød): revner, de varmeste kerner og plasket
    float glow = clamp(crack + heat * smoothstep(0.64, 0.76, n), 0.0, 1.0) * (1.0 - lod) * uLavaBloom + min(splash, 1.0) * 0.6;
    gl_FragColor.a = 1.0 - clamp(glow, 0.0, 1.0) * (1.0 - f);
  }`;
const lavaUniforms = {
  ...skyUniforms, // samme værdiobjekter som himlen: applyTheme opdaterer begge på én gang
  uTime: { value: 0 }, uGlow: { value: 1 },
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
