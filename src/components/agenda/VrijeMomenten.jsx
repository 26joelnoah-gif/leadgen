// v171 (03-12-2026): vrije momenten van 1 accountmanager, direct in de
// afspraak-popup van het belscherm. Eerst een dag kiezen (met het aantal vrije
// plekken), dan een tijd. Geen losse agenda meer nodig voor de gewone gevallen.
// Zelfde bronnen en regels als AgendaPickerModal (v146): afspraken in
// afspraak-projecten + agenda_blocks (ook Google-blokkades), binnen WERKTIJDEN,
// minimaal MIN_VOORUIT_MIN vooruit, met de duur van de gekozen soort.
// Alleen kiezen: het schrijft niets weg. De conflictcheck in WorkInterface blijft de bewaker.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { appointmentMinutes, WERKTIJDEN, MIN_VOORUIT_MIN } from '../../lib/appointmentConfig'

const DAGEN_VOORUIT = 21   // zo ver kijken we
const MAX_DAGEN = 10       // zoveel werkdagen tonen we
const STAP_MIN = 30

const pad = n => String(n).padStart(2, '0')
const tijdTekst = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const dagSleutel = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function dagTekst(d) {
  const vandaag = new Date(); vandaag.setHours(0, 0, 0, 0)
  const verschil = Math.round((new Date(d).setHours(0, 0, 0, 0) - vandaag.getTime()) / 86400000)
  if (verschil === 0) return 'Vandaag'
  if (verschil === 1) return 'Morgen'
  return d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
}

export default function VrijeMomenten({ amId, type, value, onPick, excludeLeadId }) {
  const duur = appointmentMinutes(type)
  const [bezet, setBezet] = useState(null) // null = laden, anders [[start, eind], ...]
  const [fout, setFout] = useState(false)
  const [dag, setDag] = useState(null)

  useEffect(() => {
    if (!amId) { setBezet([]); return }
    let alive = true
    setBezet(null)
    setFout(false)
    const start = new Date(); start.setDate(start.getDate() - 1)
    const eind = new Date(); eind.setDate(eind.getDate() + DAGEN_VOORUIT + 1)
    Promise.all([
      supabase
        .from('leads')
        .select('id, appointment_at, appointment_type, lead_lists!inner(id, campaigns!inner(id, appointment_scheduling_enabled))')
        .eq('status', 'afspraak_gemaakt')
        .eq('lead_lists.campaigns.appointment_scheduling_enabled', true)
        .eq('assigned_to', amId)
        .neq('id', excludeLeadId || '')
        .gte('appointment_at', start.toISOString())
        .lte('appointment_at', eind.toISOString())
        .is('deleted_at', null),
      supabase
        .from('agenda_blocks')
        .select('start_at, end_at')
        .eq('user_id', amId)
        .lte('start_at', eind.toISOString())
        .gte('end_at', start.toISOString()),
    ]).then(([a, b]) => {
      if (!alive) return
      if (a.error || b.error) { setFout(true); setBezet([]); return }
      setBezet([
        ...(a.data || []).filter(l => l.appointment_at).map(l => {
          const s = new Date(l.appointment_at).getTime()
          return [s, s + appointmentMinutes(l) * 60000]
        }),
        ...(b.data || []).map(x => [new Date(x.start_at).getTime(), new Date(x.end_at).getTime()]),
      ])
    }).catch(() => { if (alive) { setFout(true); setBezet([]) } })
    return () => { alive = false }
  }, [amId, excludeLeadId])

  // Per werkdag de vrije starttijden
  const dagen = useMemo(() => {
    if (!bezet) return []
    const vroegst = Date.now() + MIN_VOORUIT_MIN * 60000
    const uit = []
    for (let i = 0; i <= DAGEN_VOORUIT && uit.length < MAX_DAGEN; i++) {
      const d = new Date(); d.setDate(d.getDate() + i); d.setHours(0, 0, 0, 0)
      if (!WERKTIJDEN.dagen.includes(d.getDay())) continue
      const tijden = []
      for (let m = WERKTIJDEN.startMin; m + duur <= WERKTIJDEN.eindMin; m += STAP_MIN) {
        const s = d.getTime() + m * 60000
        const e = s + duur * 60000
        if (s < vroegst) continue
        if (bezet.some(([bs, be]) => bs < e && be > s)) continue
        tijden.push(new Date(s))
      }
      // vandaag zonder plek meer laten we weg, andere dagen tonen we als "vol"
      if (i === 0 && tijden.length === 0) continue
      uit.push({ sleutel: dagSleutel(d), datum: d, tijden })
    }
    return uit
  }, [bezet, duur])

  // Dag volgt de gekozen waarde; anders de eerste dag met plek
  const gekozenSleutel = value ? value.slice(0, 10) : null
  useEffect(() => {
    if (!dagen.length) { setDag(null); return }
    if (gekozenSleutel && dagen.some(d => d.sleutel === gekozenSleutel)) { setDag(gekozenSleutel); return }
    setDag(prev => (prev && dagen.some(d => d.sleutel === prev)) ? prev : (dagen.find(d => d.tijden.length)?.sleutel || dagen[0].sleutel))
  }, [dagen, gekozenSleutel])

  const kop = { display: 'block', color: 'var(--text-muted)', marginBottom: '6px', fontSize: '0.85rem' }
  if (!amId) return null
  if (bezet === null) return <div style={{ ...kop, marginBottom: 10 }}>Vrije momenten laden...</div>
  if (fout) return <div style={{ ...kop, marginBottom: 10 }}>Vrije momenten laden lukte niet. Typ het moment hieronder zelf.</div>

  const huidig = dagen.find(d => d.sleutel === dag)
  const eerste = dagen.find(d => d.tijden.length)?.tijden[0]
  const gekozenTijd = value ? value.slice(11, 16) : null

  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <label style={{ ...kop, marginBottom: 0 }}>Kies een vrij moment</label>
        {eerste && (
          <button type="button" onClick={() => onPick(eerste)}
            style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', padding: 0 }}>
            Eerste vrije: {dagTekst(eerste).toLowerCase()} {tijdTekst(eerste)}
          </button>
        )}
      </div>

      {dagen.length === 0 ? (
        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 6 }}>
          Geen vrije momenten in de komende 3 weken. Kies een andere accountmanager of typ zelf een moment.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '6px 0 4px', scrollbarWidth: 'thin' }}>
            {dagen.map(d => {
              const actief = d.sleutel === dag
              const vol = d.tijden.length === 0
              return (
                <button key={d.sleutel} type="button" disabled={vol} onClick={() => setDag(d.sleutel)}
                  style={{ flex: '0 0 auto', padding: '6px 10px', borderRadius: 8, cursor: vol ? 'not-allowed' : 'pointer', textAlign: 'center', minWidth: 74,
                    border: `2px solid ${actief ? 'var(--primary)' : 'var(--border)'}`,
                    background: actief ? 'var(--accent-soft)' : 'transparent',
                    color: vol ? 'var(--text-muted)' : (actief ? 'var(--primary)' : 'var(--text-primary)'), opacity: vol ? 0.55 : 1 }}>
                  <div style={{ fontWeight: 800, fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{dagTekst(d.datum)}</div>
                  <div style={{ fontSize: '0.7rem', opacity: 0.85 }}>{vol ? 'vol' : `${d.tijden.length} vrij`}</div>
                </button>
              )
            })}
          </div>
          {huidig && huidig.tijden.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(62px, 1fr))', gap: 6, maxHeight: 172, overflowY: 'auto', marginTop: 4 }}>
              {huidig.tijden.map(t => {
                const actief = gekozenSleutel === huidig.sleutel && gekozenTijd === tijdTekst(t)
                return (
                  <button key={t.getTime()} type="button" onClick={() => onPick(t)}
                    style={{ padding: '8px 0', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', fontVariantNumeric: 'tabular-nums',
                      border: `1px solid ${actief ? 'var(--primary)' : 'var(--border)'}`,
                      background: actief ? 'var(--primary)' : 'var(--bg-dark)',
                      color: actief ? 'var(--text-on-accent)' : 'var(--text-primary)' }}>
                    {tijdTekst(t)}
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
