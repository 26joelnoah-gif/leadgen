// v194: heeft dit apparaat vaste, brede schuifbalken (Windows, Linux, Mac met
// "altijd tonen")? Dan zetten we <html data-schuif="eigen"> en maakt
// src/styles/scrollbars.css ze dun en rustig. Zwevende balken (Mac standaard,
// telefoon) nemen geen ruimte in: daar meten we 0 en blijft alles zoals het is.
export function applySchuifbalk() {
  try {
    const el = document.createElement('div')
    el.style.cssText = 'position:absolute;top:-9999px;left:-9999px;width:80px;height:80px;overflow:scroll;visibility:hidden'
    document.body.appendChild(el)
    const breed = el.offsetWidth - el.clientWidth
    el.remove()
    if (breed > 0) document.documentElement.setAttribute('data-schuif', 'eigen')
    else document.documentElement.removeAttribute('data-schuif')
  } catch { /* meten lukt niet = gewone schuifbalken */ }
}
