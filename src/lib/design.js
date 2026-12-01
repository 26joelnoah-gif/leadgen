// v105: schakelaar oud/nieuw design (docs/DESIGN_UITROL_PLAN.md, fase 0).
// <html data-design="v1|v2">. Alle nieuwe opmaak staat in src/styles/design-v2.css
// onder [data-design="v2"], dus v1 = de app precies zoals hij was.
// Bron van waarheid: profiles.ui_design. localStorage is alleen een snelle
// kopie zodat er bij het laden geen flits van het verkeerde design is.
const STORAGE_KEY = 'reachconnect-design'
const FONT_ID = 'reachconnect-v2-fonts'
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap'

export function normalizeDesign(v) {
  return v === 'v1' ? 'v1' : 'v2'
}

// v148: het nieuwe design (v2) staat voor IEDEREEN aan. Alleen een admin kan
// voor zichzelf nog terug naar v1 (noodknop in de kopbalk), verder niemand.
export function designVoor(profile) {
  return profile?.role === 'admin' && profile?.ui_design === 'v1' ? 'v1' : 'v2'
}

export function applyDesign(value) {
  const v = normalizeDesign(value)
  try { document.documentElement.setAttribute('data-design', v) } catch { /* geen DOM */ }
  try { localStorage.setItem(STORAGE_KEY, v) } catch { /* privemodus */ }
  if (v === 'v2' && typeof document !== 'undefined' && !document.getElementById(FONT_ID)) {
    const link = document.createElement('link')
    link.id = FONT_ID
    link.rel = 'stylesheet'
    link.href = FONT_HREF
    document.head.appendChild(link)
  }
  return v
}

// v163: laag "Glas" boven v2 (src/styles/skin-glas.css).
// <html data-skin="glas" data-glas="dicht|helder">.
// v164: Glas dicht is de standaard voor IEDEREEN. Alleen een admin kan hem
// voor zichzelf (deze browser) op helder of uit zetten; 'uit' staat dan als
// 'uit' in localStorage. Later: keuze per gebruiker/organisatie in de database.
const SKIN_KEY = 'reachconnect-skin'
const GLAS_KEY = 'reachconnect-glas'

export function leesSkin() {
  try { return localStorage.getItem(SKIN_KEY) === 'uit' ? '' : 'glas' } catch { return 'glas' }
}

export function leesGlas() {
  try { return localStorage.getItem(GLAS_KEY) === 'helder' ? 'helder' : 'dicht' } catch { return 'dicht' }
}

// v164: iedereen Glas; alleen een admin kan hem voor zichzelf uitzetten
export function skinVoor(profile) {
  return profile?.role === 'admin' ? leesSkin() : 'glas'
}

// v164: helder is alleen voor een admin; de rest krijgt altijd dicht
export function glasVoor(profile) {
  return profile?.role === 'admin' ? leesGlas() : 'dicht'
}

export function applySkin(skin, glas) {
  try {
    const el = document.documentElement
    if (skin === 'glas') {
      el.setAttribute('data-skin', 'glas')
      el.setAttribute('data-glas', glas === 'helder' ? 'helder' : 'dicht')
    } else {
      el.removeAttribute('data-skin')
      el.removeAttribute('data-glas')
    }
  } catch { /* geen DOM */ }
}

// Volgorde van de knop in de kopbalk: uit -> glas dicht -> glas helder -> uit
export function volgendeSkin() {
  const nu = leesSkin() === 'glas' ? leesGlas() : 'uit'
  const volgende = nu === 'uit' ? 'dicht' : nu === 'dicht' ? 'helder' : 'uit'
  try {
    if (volgende === 'uit') { localStorage.setItem(SKIN_KEY, 'uit'); localStorage.removeItem(GLAS_KEY) }
    else { localStorage.setItem(SKIN_KEY, 'glas'); localStorage.setItem(GLAS_KEY, volgende) }
  } catch { /* privemodus */ }
  applySkin(volgende === 'uit' ? '' : 'glas', volgende)
  return volgende
}
