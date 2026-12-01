/* =====================================================================
   7a. LAVAHAVET (animeret shader i bunden af verden)
   ===================================================================== */
const LAVA_VERT = /* glsl */`
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const LAVA_FRAG = /* glsl */`
  uniform float uTime; uniform vec3 uHaze; uniform float uGlow;
  varying vec3 vWorld;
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
    float heat = smoothstep(0.5, 0.68, n);                       // varme, flydende pøle
    float c2 = fbm(p * 3.1 + q * 2.5 - t * 0.5);
    float crack = 1.0 - smoothstep(0.0, 0.035, abs(c2 - 0.5));    // tynde glødende revner i skorpen
    float pulse = 0.8 + 0.2 * sin(uTime * 1.7 + n * 24.0);
    vec3 crust = vec3(0.07, 0.016, 0.006) * (0.6 + 0.8 * noise(p * 7.0));
    vec3 hot = mix(vec3(1.0, 0.22, 0.02) * 1.6, vec3(1.0, 0.62, 0.16) * 2.6, smoothstep(0.62, 0.78, n));
    vec3 col = mix(crust, hot * pulse, heat);
    col += vec3(1.0, 0.3, 0.04) * 1.4 * crack * (1.0 - heat) * pulse;
    col *= uGlow;
    float dist = length(vWorld.xz - cameraPosition.xz);
    col = mix(col, uHaze, smoothstep(160.0, 1100.0, dist));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const lavaUniforms = { uTime: { value: 0 }, uHaze: { value: new THREE.Color('#ff7a3a') }, uGlow: { value: 1 } };
const lava = new THREE.Mesh(
  new THREE.PlaneGeometry(5000, 5000),
  new THREE.ShaderMaterial({ uniforms: lavaUniforms, vertexShader: LAVA_VERT, fragmentShader: LAVA_FRAG, fog: false }),
);
lava.rotation.x = -Math.PI / 2;
lava.position.y = CFG.lavaY;
scene.add(lava);

function setLavaTheme(theme) {
  lavaUniforms.uHaze.value.set(theme.horizon).lerp(new THREE.Color(theme.bottom), 0.2);
  lavaUniforms.uGlow.value = 0.85 + theme.lavaGlow * 0.15;
}

// Ekstra detaljer i lavaen (blank skorpe); slås fra på svage telefoner
function setLavaDetail(on) {}

// Plask i lavaen, hvor løberen faldt i
function lavaSplash(x, z) {}
