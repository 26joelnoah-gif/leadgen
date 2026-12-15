// v165: afspraak inplannen door op een tijd in de agenda te klikken.
// Alleen admin en manager (Agenda.jsx toont de popup alleen dan).
// Doet hetzelfde als "Afspraak gemaakt" in het belscherm: status
// afspraak_gemaakt, appointment_at, assigned_to = accountmanager,
// appointment_type, appointment_by = wie inplant, plus conflictcheck.
import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { CalendarPlus, X, Search } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../Toast'
import PersonSelect from '../PersonSelect'
import { APPOINTMENT_TYPES, DEFAULT_APPOINTMENT_TYPE, duurTekst } from '../../lib/appointmentConfig'
import { SENTIMENTS, findAppointmentConflict, bezetteAccountmanagers } from '../../lib/appointments'

function pad(n) { return String(n).padStart(2, '0') }
function toDateInput(d) { return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '' }
function toTimeInput(d) { return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '09:00' }

export default function AfspraakInplannenModal({ isOpen, onClose, onSaved, initialDate, people = [], defaultAmId = null }) {
  const { user } = useAuth()
  const toast = useToast()
  const [zoek, setZoek] = useState('')
  const [resultaten, setResultaten] = useState([])
  const [zoeken, setZoeken] = useState(false)
  const [lead, setLead] = useState(null)
  const [amId, setAmId] = useState(defaultAmId || '')
  const [soort, setSoort] = useState(DEFAULT_APPOINTMENT_TYPE)
  const [datum, setDatum] = useState('')
  const [tijd, setTijd] = useState('09:00')
  const [contact, setContact] = useState('')
  const [straat, setStraat] = useState('')
  const [plaats, setPlaats] = useState('')
  const [sentiment, setSentiment] = useState('')
  const [fout, setFout] = useState('')
  const [opslaan, setOpslaan] = useState(false)
  const zoekRef = useRef(null)
  // Wie is op het gekozen moment bezet? null = nog niet bekend (dan tonen we iedereen)
  const [bezet, setBezet] = useState(null)

  useEffect(() => {
    if (!isOpen) return
    setZoek(''); setResultaten([]); setLead(null); setFout('')
    setAmId(defaultAmId || '')
    setSoort(DEFAULT_APPOINTMENT_TYPE)
    setDatum(toDateInput(initialDate)); setTijd(toTimeInput(initialDate))
    setContact(''); setStraat(''); setPlaats(''); setSentiment('')
    setTimeout(() => zoekRef.current?.focus(), 50)
  }, [isOpen, initialDate, defaultAmId])

  // Zoeken in leads van projecten met afspraken (RLS bepaalt wat je ziet)
  useEffect(() => {
    if (!isOpen || lead) return
    const q = zoek.trim()
    if (q.length < 2) { setResultaten([]); return }
    let weg = false
    setZoeken(true)
    const t = setTimeout(async () => {
      const veilig = q.replace(/[%,()]/g, ' ')
      const { data, error } = await supabase
        .from('leads')
        .select('id, name, contact_person, phone, city, address, house_number, status, lead_lists!inner(name, campaigns!inner(name, appointment_scheduling_enabled))')
        .eq('lead_lists.campaigns.appointment_scheduling_enabled', true)
        .is('deleted_at', null)
        .or(`name.ilike.%${veilig}%,phone.ilike.%${veilig}%,contact_person.ilike.%${veilig}%`)
        .order('updated_at', { ascending: false })
        .limit(12)
      if (weg) return
      setZoeken(false)
      if (error) { setFout('Zoeken lukte niet: ' + error.message); return }
      setResultaten(data || [])
    }, 250)
    return () => { weg = true; clearTimeout(t) }
  }, [zoek, isOpen, lead])

  // Alleen accountmanagers tonen die op het gekozen moment vrij zijn
  // (blokkades + andere afspraken, met de duur van de gekozen soort).
  // Lukt ophalen niet, dan tonen we iedereen: de conflictcheck bij opslaan blijft.
  const leadId = lead?.id || null
  // Als tekst, zodat een nieuwe lijst met dezelfde mensen niet opnieuw ophaalt
  const amIdsKey = people.map(p => p.id).join(',')
  useEffect(() => {
    if (!isOpen) return
    setBezet(null)
    const start = datum && tijd ? new Date(`${datum}T${tijd}`) : null
    const amIds = amIdsKey ? amIdsKey.split(',') : []
    if (!start || isNaN(start.getTime()) || amIds.length === 0) return
    let weg = false
    const t = setTimeout(async () => {
      try {
        const set = await bezetteAccountmanagers({ amIds, start, type: soort, excludeLeadId: leadId })
        if (!weg) setBezet(set)
      } catch {
        if (!weg) setBezet(null)
      }
    }, 200)
    return () => { weg = true; clearTimeout(t) }
  }, [isOpen, datum, tijd, soort, leadId, amIdsKey])

  const vrijeMensen = useMemo(
    () => (bezet ? people.filter(p => !bezet.has(p.id)) : people),
    [people, bezet]
  )

  // Is de gekozen accountmanager op het nieuwe moment niet meer vrij, dan vervalt de keuze
  useEffect(() => {
    if (bezet && amId && bezet.has(amId)) setAmId('')
  }, [bezet, amId])

  function kiesLead(l) {
    setLead(l)
    setContact(l.contact_person || '')
    setStraat([l.address, l.house_number].filter(Boolean).join(' '))
    setPlaats(l.city || '')
  }

  const isVideo = soort === 'videocall'

  async function bewaar() {
    setFout('')
    if (!lead) return setFout('Kies eerst een lead.')
    if (!amId) return setFout('Kies een accountmanager.')
    if (!datum || !tijd) return setFout('Vul datum en tijd in.')
    if (!contact.trim()) return setFout('Vul de contactpersoon in.')
    if (!isVideo && (!straat.trim() || !plaats.trim())) return setFout('Vul straat en plaats in.')
    if (!sentiment) return setFout('Kies hoe de klant erin staat.')
    // datetime-local zonder tijdzone: altijd via new Date() (regel v106)
    const start = new Date(`${datum}T${tijd}`)
    if (isNaN(start.getTime())) return setFout('Datum of tijd klopt niet.')

    setOpslaan(true)
    try {
      const conflict = await findAppointmentConflict({ amId, start, excludeLeadId: lead.id, type: soort })
      if (conflict) { setFout(`${conflict}. Kies een ander moment.`); return }

      const updates = {
        status: 'afspraak_gemaakt',
        appointment_at: start.toISOString(),
        appointment_type: soort,
        appointment_sentiment: sentiment,
        appointment_by: user?.id || null,
        assigned_to: amId,
        next_contact_date: null,
        locked_by: null,
        locked_at: null,
        call_status: 'available',
        contact_person: contact.trim(),
        updated_at: new Date().toISOString(),
      }
      if (!isVideo || straat.trim()) updates.address = straat.trim() || null
      if (!isVideo || plaats.trim()) updates.city = plaats.trim() || null
      if (straat.trim()) updates.house_number = null // huisnummer zit in het straatveld

      const { error } = await supabase.from('leads').update(updates).eq('id', lead.id)
      if (error) throw error
      const amNaam = people.find(p => p.id === amId)?.full_name || 'accountmanager'
      await supabase.from('activities').insert({
        lead_id: lead.id, user_id: user?.id, action: 'afspraak_ingepland',
        notes: `Afspraak ingepland via de agenda voor ${amNaam}`,
      })
      toast(`Afspraak met ${lead.name} staat in de agenda`, 'success')
      onSaved?.()
      onClose()
    } catch (err) {
      setFout(err.message || 'Opslaan lukte niet')
    } finally {
      setOpslaan(false)
    }
  }

  if (!isOpen) return null

  const veld = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.85rem' }
  const label = { fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4, display: 'block' }
  const pill = (aan) => ({ padding: '6px 10px', borderRadius: 8, fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', border: `1px solid ${aan ? 'var(--accent)' : 'var(--border)'}`, background: aan ? 'var(--accent)' : 'transparent', color: aan ? '#fff' : 'var(--text-primary)' })

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="modal-overlay" onClick={onClose} style={{ zIndex: 11000 }}>
      <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="modal glass-panel"
        onClick={e => e.stopPropagation()} style={{ maxWidth: 480, width: '94%', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 style={{ fontSize: '1.15rem', display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
            <CalendarPlus size={18} className="text-primary" /> Afspraak inplannen
          </h2>
          <button onClick={onClose} className="modal-close" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }} aria-label="Sluiten"><X size={18} /></button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <span style={label}>Lead</span>
            {lead ? (
              <div style={{ ...veld, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span><strong>{lead.name}</strong> <span className="text-muted">· {lead.lead_lists?.campaigns?.name}</span></span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLead(null)}>Wijzig</button>
              </div>
            ) : (
              <>
                <div style={{ position: 'relative' }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-muted)' }} />
                  <input ref={zoekRef} value={zoek} onChange={e => setZoek(e.target.value)} placeholder="Zoek op naam, contactpersoon of telefoon" style={{ ...veld, paddingLeft: 30 }} />
                </div>
                {zoeken && <div className="text-muted text-xs" style={{ marginTop: 6 }}>Zoeken...</div>}
                {!zoeken && zoek.trim().length >= 2 && resultaten.length === 0 && (
                  <div className="text-muted text-xs" style={{ marginTop: 6 }}>Geen lead gevonden in projecten met afspraken. Maak hem eerst aan via Nieuwe lead.</div>
                )}
                {resultaten.length > 0 && (
                  <div style={{ marginTop: 6, border: '1px solid var(--border)', borderRadius: 8, maxHeight: 200, overflowY: 'auto' }}>
                    {resultaten.map(r => (
                      <button key={r.id} type="button" onClick={() => kiesLead(r)}
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', background: 'none', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer', color: 'var(--text-primary)' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{r.name}</div>
                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                          {[r.contact_person, r.city, r.lead_lists?.campaigns?.name, r.status === 'afspraak_gemaakt' ? 'heeft al een afspraak' : null].filter(Boolean).join(' · ')}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div>
            <span style={label}>Accountmanager</span>
            <PersonSelect people={vrijeMensen} value={amId} onChange={setAmId} emptyLabel="Kies accountmanager" className="form-dark" style={veld} />
            {bezet && (
              <div className={vrijeMensen.length === 0 ? 'text-error text-xs' : 'text-muted text-xs'} style={{ marginTop: 6, fontWeight: vrijeMensen.length === 0 ? 700 : 400 }}>
                {vrijeMensen.length === 0
                  ? 'Niemand is vrij op dit moment. Kies een andere datum of tijd.'
                  : `${vrijeMensen.length} van ${people.length} vrij op dit moment. Wie bezet is staat er niet bij.`}
              </div>
            )}
          </div>

          <div>
            <span style={label}>Soort</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {APPOINTMENT_TYPES.map(t => (
                <button key={t.id} type="button" style={pill(soort === t.id)} onClick={() => setSoort(t.id)}>{t.label} · {duurTekst(t.minutes)}</button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div><span style={label}>Datum</span><input type="date" value={datum} onChange={e => setDatum(e.target.value)} style={veld} /></div>
            <div><span style={label}>Tijd</span><input type="time" step="900" value={tijd} onChange={e => setTijd(e.target.value)} style={veld} /></div>
          </div>

          <div><span style={label}>Contactpersoon</span><input value={contact} onChange={e => setContact(e.target.value)} style={veld} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
            <div><span style={label}>Straat + huisnummer{isVideo ? ' (niet nodig)' : ''}</span><input value={straat} onChange={e => setStraat(e.target.value)} style={veld} /></div>
            <div><span style={label}>Plaats{isVideo ? ' (niet nodig)' : ''}</span><input value={plaats} onChange={e => setPlaats(e.target.value)} style={veld} /></div>
          </div>

          <div>
            <span style={label}>Hoe staat de klant erin?</span>
            <div style={{ display: 'flex', gap: 6 }}>
              {SENTIMENTS.map(s => (
                <button key={s.id} type="button" style={pill(sentiment === s.id)} onClick={() => setSentiment(s.id)}>{s.emoji} {s.label}</button>
              ))}
            </div>
          </div>

          {fout && <div className="text-error text-xs" style={{ fontWeight: 700 }}>{fout}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Annuleren</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={bewaar} disabled={opslaan}>{opslaan ? 'Opslaan...' : 'Afspraak inplannen'}</button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  )
}
