// v186: smalle strook van de belvloer in het belscherm, met de popup erbij.
// Toont niets als het project geen belvloer heeft of jij er niet bij mag.
// De strook en de popup delen 1 useBelvloer (1 verbinding).
import { useEffect, useRef, useState } from 'react'
import { Users, LifeBuoy, MessagesSquare } from 'lucide-react'
import '../../styles/belvloer.css'
import { useToast } from '../Toast'
import { useAuth } from '../../context/AuthContext'
import { useBelvloer, useBelvloerProjecten, useBelvloerHartslag } from '../../hooks/useBelvloer'
import { BelvloerInhoud } from './Belvloer'
import { popupStondOpen, onthoudPopup, kiesProject, systeemTekst, voornaam, tijd } from '../../lib/belvloer'

function Strook({ campaignId, leadId }) {
  const toast = useToast()
  const { user } = useAuth()
  const bv = useBelvloer(campaignId)
  useBelvloerHartslag(campaignId, 'belt')
  const [open, setOpen] = useState(() => popupStondOpen())
  const [hulpOpen, setHulpOpen] = useState(false)
  const [hulpTekst, setHulpTekst] = useState('')
  const [bezig, setBezig] = useState(false)
  const gezien = useRef(null) // aantal berichten toen de popup voor het laatst open stond

  useEffect(() => { kiesProject(campaignId) }, [campaignId])
  useEffect(() => { onthoudPopup(open) }, [open])
  useEffect(() => {
    if (open || gezien.current === null) gezien.current = bv.berichten.length
  }, [open, bv.berichten.length])

  if (!bv.stand) return null

  const bellen = bv.mensen.filter(m => m.stand === 'belt').length
  const afspraken = bv.teller?.afspraken || 0
  const doel = bv.project?.dagdoel
  const laatste = [...bv.berichten].reverse().find(b => ['afspraak', 'deal', 'doel'].includes(b.soort))
  const nieuw = open ? 0 : Math.max(0, bv.berichten.length - (gezien.current ?? bv.berichten.length))

  // v188: staat mijn hulpvraag nog open, dan wordt de knop "intrekken"
  const mijnHulp = (bv.hulpvragen || []).find(h => h.profile_id === user?.id)
  const openVanTeam = bv.beheer ? (bv.hulpvragen || []).filter(h => h.profile_id !== user?.id).length : 0
  async function trekIn() {
    if (bezig || !mijnHulp) return
    setBezig(true)
    const { error } = await bv.hulpAfhandelen(mijnHulp.id, 'intrekken')
    setBezig(false)
    if (error) { toast(error.message || 'Intrekken lukte niet', 'error'); return }
    toast('Hulpvraag ingetrokken', 'success')
  }

  async function vraagHulp() {
    if (bezig) return
    setBezig(true)
    const { data, error } = await bv.hulp(leadId, hulpTekst.trim())
    setBezig(false)
    if (error) { toast(error.message || 'Hulp vragen lukte niet', 'error'); return }
    toast(data > 0 ? 'Hulp gevraagd. De manager heeft een melding.' : 'Hulp gevraagd, maar er is nu geen manager om te melden.', data > 0 ? 'success' : 'info')
    setHulpOpen(false)
    setHulpTekst('')
  }

  return (
    <>
      <div className="bv-strook">
        <Users size={14} style={{ flexShrink: 0 }} />
        <span className="bv-strook-tekst">
          {bellen} {bellen === 1 ? 'collega belt' : "collega's bellen"} · team {afspraken}{doel ? ` van ${doel}` : ''} {afspraken === 1 && !doel ? 'afspraak' : 'afspraken'}
        </span>
        <span className="bv-strook-laatste">
          {laatste ? `${systeemTekst(laatste, voornaam(bv.namen[laatste.profile_id]))} · ${tijd(laatste.created_at)}` : ''}
        </span>
        <span className="bv-strook-knoppen">
          <button type="button" className="bv-knop" onClick={() => setOpen(o => !o)} aria-expanded={open}>
            <MessagesSquare size={14} /> Belvloer{nieuw > 0 && <span className="bv-badge">{nieuw}</span>}
            {openVanTeam > 0 && <span className="bv-badge is-hulp" title="Open hulpvragen">{openVanTeam} hulp</span>}
          </button>
          {mijnHulp
            ? <button type="button" className="bv-knop is-waarschuwing" disabled={bezig} onClick={trekIn} title="Je hulpvraag staat open. Klik als het al is opgelost.">
                <LifeBuoy size={14} /> Hulp gevraagd · intrekken
              </button>
            : <button type="button" className="bv-knop is-waarschuwing" onClick={() => setHulpOpen(o => !o)} aria-expanded={hulpOpen}>
                <LifeBuoy size={14} /> Hulp
              </button>}
          {hulpOpen && !mijnHulp && (
            <div className="bv-hulpvak">
              <strong>Hulp vragen aan de manager</strong>
              <span className="bv-zacht" style={{ fontSize: '0.76rem' }}>De manager krijgt een melding met deze lead erbij.</span>
              <input className="bv-veld" value={hulpTekst} maxLength={300} onChange={e => setHulpTekst(e.target.value)} placeholder="Waar loop je tegenaan? (mag leeg)" aria-label="Waar loop je tegenaan" />
              <div className="bv-acties">
                <button type="button" className="bv-knop is-accent" disabled={bezig} onClick={vraagHulp}>Vraag hulp</button>
                <button type="button" className="bv-knop" onClick={() => setHulpOpen(false)}>Annuleren</button>
              </div>
            </div>
          )}
        </span>
      </div>
      {open && (
        <div className="bv-popup" role="dialog" aria-label="Belvloer">
          <BelvloerInhoud bv={bv} aanwezigStand="belt" onSluit={() => setOpen(false)} />
        </div>
      )}
    </>
  )
}

export default function BelvloerStrook({ campaignId, leadId }) {
  const { projecten } = useBelvloerProjecten()
  if (!campaignId || !projecten.some(p => p.id === campaignId)) return null
  return <Strook key={campaignId} campaignId={campaignId} leadId={leadId} />
}
