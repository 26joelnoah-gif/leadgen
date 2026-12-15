// v186: digitale belvloer per project. Gedeelde regels en hulpjes.
// Toegang en beheer worden in de database bepaald (mijn_belvloer_ids /
// mijn_belvloer_beheer_ids); de browser vraagt het alleen op.
import { supabase } from './supabase'

// Na zoveel tijd zonder teken van leven telt iemand als "weg"
export const AANWEZIG_MS = 150 * 1000
export const HARTSLAG_MS = 60 * 1000
export const BELBLOK_MINUTEN = [25, 45, 60]
export const PAUZE_MINUTEN = [5, 15, 30]

const LS_PROJECT = 'reachconnect-belvloer-project'
const LS_POPUP = 'reachconnect-belvloer-popup'
const LS_PAUZE = 'reachconnect-belvloer-pauze'

function lees(key) { try { return localStorage.getItem(key) } catch { return null } }
function schrijf(key, v) { try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, v) } catch { /* geen opslag */ } }

export const gekozenProject = () => lees(LS_PROJECT)
export const kiesProject = id => schrijf(LS_PROJECT, id || null)
export const popupStondOpen = () => lees(LS_POPUP) === '1'
export const onthoudPopup = open => schrijf(LS_POPUP, open ? '1' : null)

// ---- projecten waar ik op de belvloer mag (5 min onthouden, gedeeld) ----
let projectenCache = null // { at, user, rijen }
let projectenBezig = null
export async function haalBelvloerProjecten(userId, { vers = false } = {}) {
  if (!userId) return []
  if (!vers && projectenCache && projectenCache.user === userId && Date.now() - projectenCache.at < 5 * 60 * 1000) return projectenCache.rijen
  if (projectenBezig) return projectenBezig
  projectenBezig = supabase.rpc('mijn_belvloer_projecten').then(({ data, error }) => {
    projectenBezig = null
    if (error) throw error
    projectenCache = { at: Date.now(), user: userId, rijen: data || [] }
    return projectenCache.rijen
  }).catch(err => { projectenBezig = null; throw err })
  return projectenBezig
}

// ---- pauze: 1 stand voor alle onderdelen op de pagina ----
const pauzeLuisteraars = new Set()
export function leesPauzeTot() {
  const v = lees(LS_PAUZE)
  if (!v) return null
  const t = new Date(v)
  if (isNaN(t) || t.getTime() <= Date.now()) { schrijf(LS_PAUZE, null); return null }
  return v
}
export function zetPauze(minuten) {
  schrijf(LS_PAUZE, minuten ? new Date(Date.now() + minuten * 60000).toISOString() : null)
  pauzeLuisteraars.forEach(f => f())
}
export function volgPauze(f) { pauzeLuisteraars.add(f); return () => pauzeLuisteraars.delete(f) }

// ---- hartslag: ik ben er, op dit project, met deze stand ----
// 'belt' wint van 'online': het belscherm en de popup sturen allebei.
let laatsteSlag = { key: '', at: 0 }
export async function stuurHartslag(userId, campaignId, stand) {
  if (!userId || !campaignId) return
  const pauzeTot = leesPauzeTot()
  const echteStand = pauzeTot ? 'pauze' : stand
  const key = `${campaignId}|${echteStand}|${pauzeTot || ''}`
  const nu = Date.now()
  if (laatsteSlag.key === key && nu - laatsteSlag.at < 45000) return
  if (stand !== 'belt' && laatsteSlag.key.includes('|belt|') && nu - laatsteSlag.at < 90000) return
  laatsteSlag = { key, at: nu }
  const { error } = await supabase.from('belvloer_aanwezig').upsert({
    profile_id: userId, campaign_id: campaignId, stand: echteStand,
    pauze_tot: pauzeTot, gezien_at: new Date().toISOString(),
  }, { onConflict: 'profile_id' })
  if (error) laatsteSlag = { key: '', at: 0 }
}

// Stand van een collega voor het scherm: belt | online | pauze | weg
export function standVan(rij, nu = Date.now()) {
  if (!rij || nu - new Date(rij.gezien_at).getTime() > AANWEZIG_MS) return 'weg'
  if (rij.stand === 'pauze') return rij.pauze_tot && new Date(rij.pauze_tot).getTime() > nu ? 'pauze' : 'online'
  return rij.stand === 'belt' ? 'belt' : 'online'
}
export const STAND_INFO = {
  belt: { label: 'belt nu', kleur: 'var(--success, #10B981)', volgorde: 0 },
  online: { label: 'online', kleur: 'var(--info, #3B82F6)', volgorde: 1 },
  pauze: { label: 'pauze', kleur: 'var(--warning, #F59E0B)', volgorde: 2 },
  weg: { label: 'weg', kleur: 'var(--text-muted)', volgorde: 3 },
}

export function initialen(naam) {
  const delen = String(naam || '').trim().split(/\s+/).filter(Boolean)
  if (delen.length === 0) return '?'
  if (delen.length === 1) return delen[0].slice(0, 2).toUpperCase()
  return (delen[0][0] + delen[delen.length - 1][0]).toUpperCase()
}
export function voornaam(naam) { return String(naam || '').trim().split(/\s+/)[0] || 'Collega' }
export function tijd(iso) {
  const d = new Date(iso)
  const vandaag = d.toDateString() === new Date().toDateString()
  const t = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  return vandaag ? t : `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} ${t}`
}

// Tekst van een automatisch bericht. Bewust zonder naam van de lead.
export function systeemTekst(b, naam) {
  switch (b.soort) {
    case 'afspraak': return `${naam} maakte een afspraak`
    case 'deal': return `${naam} sloot een deal`
    case 'doel': return `Teamdoel gehaald: ${b.tekst} afspraken`
    case 'blok': return `${naam} startte een belblok van ${b.tekst}`
    case 'blok_klaar': return `Belblok klaar: ${b.tekst}`
    case 'hulp': return `${naam} vraagt hulp${b.tekst ? `: ${b.tekst}` : ''}`
    default: return b.tekst || ''
  }
}
export const isSysteem = b => !['chat', 'tip'].includes(b.soort)

export function openBelvloerVenster(campaignId) {
  const url = `/belvloer/${campaignId}?venster=1`
  const w = window.open(url, 'reachconnect-belvloer', 'popup,width=380,height=760')
  if (!w) window.open(url, '_blank', 'noopener')
}
