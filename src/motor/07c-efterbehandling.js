/* =====================================================================
   7c. EFTERBEHANDLING (glød og farvestemning)
   ===================================================================== */
// Trin 0 = direkte til lærredet (som hidtil).
function postStartTier() { return 0; }
// Gør et additivt/gennemsigtigt materiale selvlysende i glødmasken (farven tegnes som før)
function glowBlend(m) { return m; }
// Lad et uigennemsigtigt Standard/Physical-materiale gløde med styrken k (0–1), uanset hvor kraftigt det lyser selv
function glowMask(m, k) { return m; }
const post = {
  tier: 0, ok: false,
  render() { renderer.info.reset(); renderer.render(scene, camera); },
  setTheme() {}, setTier() {}, onLevelLoad() {},
};
