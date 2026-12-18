// v181: middenstuk van het belscherm (design v2). Rustig en zonder scrollen:
// - notities zijn een knop ("+ Notitie") die een klein venster opent
// - gegevens aanpassen zit achter een knop ("Gegevens")
// - de geschiedenis staat in een eigen vak dat zelf scrollt
// Alleen opmaak. Opslaan gaat via de props (saveLeadEdits in WorkInterface),
// hier staat geen supabase-call en geen status-logica.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Pencil, History, X, Save, CheckCircle2, StickyNote, ExternalLink } from 'lucide-react'
import { normalizeWebsite, displayWebsite } from '../../utils/urlUtils'

// Notities staan als regels in leads.notes, de nieuwste onderaan.
// Voor het lezen draaien we ze om: nieuwste bovenaan.
function notitieRegels(notes) {
  return String(notes || '').split('\n').map(r => r.trim()).filter(Boolean).reverse()
}

const VELDEN = [
  ['Bedrijfsnaam', 'name'], ['Telefoonnummer', 'phone'],
  ['Contactpersoon', 'contact_person'], ['Functie', 'function'],
  ['Email', 'email'], ['Website', 'website'],
  ['Straat', 'address'], ['Huisnr.', 'house_number'],
  ['Postcode', 'postal_code'], ['Plaats', 'city'],
  ['Extra info 1', 'extra_info1'], ['Extra info 2', 'extra_info2'], ['Extra info 3', 'extra_info3'],
]

function Venster({ titel, onClose, children, voet }) {
  // Esc sluit; de rest van het belscherm luistert niet mee (stopPropagation)
  useEffect(() => {
    const h = e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [onClose])
  return createPortal(
    <div className="lp-achter" onClick={onClose}>
      <div className="lp-venster" role="dialog" aria-modal="true" aria-label={titel} onClick={e => e.stopPropagation()}>
        <div className="lp-venster-kop">
          <strong>{titel}</strong>
          <button type="button" className="lp-x" onClick={onClose} aria-label="Sluiten"><X size={18} /></button>
        </div>
        <div className="lp-venster-body">{children}</div>
        {voet && <div className="lp-venster-voet">{voet}</div>}
      </div>
    </div>,
    document.body
  )
}

export default function LeadPaneel({
  lead, isMobile, magBellen, pogingen, labelVoor, onVeld, onOpslaan, geschiedenis, aantalGesprekken, naamBeller,
}) {
  const [venster, setVenster] = useState(null) // null | 'notitie' | 'gegevens' | 'alles'
  const [tekst, setTekst] = useState('')
  const [bezig, setBezig] = useState(false)
  const [klaar, setKlaar] = useState(false)
  const tekstRef = useRef(null)
  const regels = notitieRegels(lead?.notes)
  const sluit = () => { setVenster(null); setTekst('') }

  useEffect(() => { if (venster === 'notitie') setTimeout(() => tekstRef.current?.focus(), 50) }, [venster])
  useEffect(() => { setVenster(null); setTekst('') }, [lead?.id])
  // v195: de knop Notitie in de kop (BelHero) opent hetzelfde venster
  useEffect(() => {
    const open = () => setVenster('notitie')
    window.addEventListener('reachconnect:notitie', open)
    return () => window.removeEventListener('reachconnect:notitie', open)
  }, [])

  async function bewaarNotitie() {
    const t = tekst.trim()
    if (!t || bezig) return
    setBezig(true)
    const datum = new Date().toLocaleDateString('nl-NL')
    const voornaam = (naamBeller || '').split(' ')[0]
    const regel = `[${datum}${voornaam ? ' ' + voornaam : ''}] ${t}`
    const nieuw = lead?.notes ? `${lead.notes}\n${regel}` : regel
    // Pas na gelukt opslaan in de state zetten. Mislukt het, dan blijft het
    // venster open met de tekst, zodat je het opnieuw kunt proberen.
    const uitkomst = await onOpslaan({ notes: nieuw })
    setBezig(false)
    if (uitkomst !== 'fout') { onVeld('notes', nieuw); sluit(); setKlaar(true); setTimeout(() => setKlaar(false), 2000) }
  }

  async function bewaarGegevens() {
    if (bezig) return
    setBezig(true)
    const uitkomst = await onOpslaan()
    setBezig(false)
    if (uitkomst !== 'fout') sluit()
  }

  const notitieKnop = (
    <button type="button" className="lp-knop is-hoofd" onClick={() => setVenster('notitie')}>
      {klaar ? <CheckCircle2 size={16} /> : <Plus size={16} />} {klaar ? 'Opgeslagen' : 'Notitie'}
    </button>
  )
  const gegevensKnop = (
    <button type="button" className="lp-knop" onClick={() => setVenster('gegevens')}>
      <Pencil size={15} /> {isMobile ? 'Gegevens' : 'Aanpassen'}
    </button>
  )

  const notitieLijst = (max) => regels.length === 0
    ? <p className="lp-leeg">Nog geen notities.</p>
    : <ul className="lp-notities">{regels.slice(0, max).map((r, i) => <li key={i}>{r}</li>)}</ul>

  // Korte gegevens die NIET al in de kop (BelHero) staan
  const website = lead?.website ? (normalizeWebsite(lead.website) || lead.website) : null
  const adres = [lead?.address, lead?.house_number, lead?.postal_code, lead?.city].filter(Boolean).join(' ')
  const extra = ['extra_info1', 'extra_info2', 'extra_info3'].map(f => (lead?.[f] || '').trim()).filter(Boolean)
  const gegevensRijen = [
    ['E-mail', lead?.email],
    ['Website', website ? <a href={website} target="_blank" rel="nofollow noopener noreferrer" referrerPolicy="no-referrer">{displayWebsite(lead.website)} <ExternalLink size={12} /></a> : null],
    ['Adres', adres],
    // v182: staat er een e-mailadres of website in een extra veld (komt zo uit een import), noem het dan zo
    ...extra.map((e, i) => [/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? 'E-mail' : /^(https?:\/\/|www\.)\S+$/i.test(e) ? 'Website' : `Extra ${i + 1}`, e]),
  ].filter(([, v]) => v)

  return (
    <>
      {isMobile ? (
        <div className="lp lp-tel">
          <div className="lp-kaart">
            <div className="lp-kop">
              <span className="lp-titel"><StickyNote size={14} /> Notities</span>
              <span className="wi-chip">Pogingen: {pogingen}</span>
            </div>
            <div className="lp-scroll">{notitieLijst(3)}</div>
          </div>
          <div className="lp-knoppen">
            {notitieKnop}
            {gegevensKnop}
            <button type="button" className="lp-knop" onClick={() => setVenster('alles')}>
              <History size={15} /> Historie{aantalGesprekken ? ` (${aantalGesprekken})` : ''}
            </button>
          </div>
        </div>
      ) : (
        <div className="lp lp-pc">
          <div className="lp-kaart">
            <div className="lp-kop">
              <span className="lp-titel"><StickyNote size={15} /> Notities en gesprekken</span>
              <span className="lp-kop-rechts">
                <span className="wi-chip">Pogingen: {pogingen}</span>
                {notitieKnop}
              </span>
            </div>
            <div className="lp-scroll">
              {notitieLijst(50)}
              {geschiedenis}
            </div>
          </div>
          <div className="lp-kaart">
            <div className="lp-kop">
              <span className="lp-titel">Gegevens</span>
              {gegevensKnop}
            </div>
            <div className="lp-scroll">
              {gegevensRijen.length === 0
                ? <p className="lp-leeg">Geen extra gegevens.</p>
                : <dl className="lp-gegevens">{gegevensRijen.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
            </div>
          </div>
        </div>
      )}

      {venster === 'notitie' && (
        <Venster titel="Notitie toevoegen" onClose={sluit} voet={
          <button type="button" className="lp-knop is-hoofd is-breed" onClick={bewaarNotitie} disabled={!tekst.trim() || bezig}>
            <Save size={16} /> {bezig ? 'Bezig...' : 'Opslaan'}
          </button>
        }>
          <textarea
            ref={tekstRef}
            className="lp-tekst"
            value={tekst}
            onChange={e => setTekst(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) bewaarNotitie() }}
            rows={isMobile ? 5 : 6}
            placeholder="Wat is er besproken?"
          />
          {regels.length > 0 && (
            <div className="lp-eerder">
              <span className="lp-label">Eerder</span>
              {notitieLijst(3)}
            </div>
          )}
        </Venster>
      )}

      {venster === 'gegevens' && (
        <Venster titel="Gegevens aanpassen" onClose={sluit} voet={
          <button type="button" className="lp-knop is-hoofd is-breed" onClick={bewaarGegevens} disabled={bezig}>
            <Save size={16} /> {bezig ? 'Bezig...' : 'Opslaan'}
          </button>
        }>
          <div className="lp-velden">
            {VELDEN.map(([label, veld]) => (
              <label key={veld} className={veld === 'name' || veld === 'email' || veld === 'website' ? 'is-breed' : ''}>
                <span className="lp-label">{labelVoor(label)}</span>
                {veld === 'phone' && !magBellen
                  ? <span className="lp-verborgen">Verborgen (zie compliance-blok)</span>
                  : <input type="text" value={lead?.[veld] || ''} onChange={e => onVeld(veld, e.target.value)} />}
              </label>
            ))}
          </div>
        </Venster>
      )}

      {venster === 'alles' && (
        <Venster titel="Notities en gesprekken" onClose={sluit} voet={notitieKnop}>
          {notitieLijst(200)}
          {geschiedenis}
        </Venster>
      )}
    </>
  )
}
