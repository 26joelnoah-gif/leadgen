// v185 (15-12-2026): Mijn cijfers - een beller ziet zijn eigen cijfers naast
// het gemiddelde van de bellers in zijn projecten. Hij ziet NOOIT de cijfers
// van een collega: RPC mijn_cijfers geeft alleen zijn eigen rij en een
// opgeteld gemiddelde (pas vanaf 3 bellers, anders is het terug te rekenen).
// Belletje = call_log zonder bron (geen bord-actie). Gesprek = belletje dat
// geen 'geen gehoor', voicemail of verkeerd nummer was.
import { useEffect, useState } from 'react'
import { BarChart3, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import Header from '../components/Header'
import LoadingSpinner from '../components/LoadingSpinner'

const PERIODES = [
  { dagen: 7, label: '7 dagen' },
  { dagen: 30, label: '30 dagen' },
  { dagen: 90, label: '90 dagen' },
]

// Onder dit aantal belletjes zegt een vergelijking nog niets
const MIN_BELLETJES = 30

function deel(a, b) { return b > 0 ? a / b : null }
function getal(v, dec = 0) {
  if (v == null || !isFinite(v)) return '-'
  return v.toLocaleString('nl-NL', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}
function procent(v, dec = 0) { return v == null ? '-' : `${getal(v * 100, dec)}%` }

function cijfers(c) {
  if (!c) return null
  return {
    perAfspraak: deel(c.belletjes, c.afspraken),
    bereik: deel(c.gesprekken, c.belletjes),
    afspraakPerGesprek: deel(c.afspraken, c.gesprekken),
    perDag: deel(c.belletjes, c.werkdagen),
  }
}

// hogerBeter = false bij "belletjes per afspraak": minder belletjes nodig is beter
function oordeel(ik, team, hogerBeter) {
  if (ik == null || team == null || team === 0) return null
  const verschil = (ik - team) / team
  const goed = hogerBeter ? verschil >= 0.1 : verschil <= -0.1
  const minder = hogerBeter ? verschil <= -0.1 : verschil >= 0.1
  if (goed) return { label: 'Beter dan gemiddeld', kleur: 'var(--success, #10B981)' }
  if (minder) return { label: 'Onder gemiddeld', kleur: 'var(--warning, #F59E0B)' }
  return { label: 'Rond het gemiddelde', kleur: 'var(--text-secondary, #9CA3AF)' }
}

function Kaart({ titel, uitleg, ik, team, toon, hogerBeter, genoeg }) {
  const o = genoeg ? oordeel(ik, team, hogerBeter) : null
  return (
    <div className="card" style={{ padding: 16, display: 'grid', gap: 6 }}>
      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>{titel}</div>
      <div style={{ fontSize: '1.9rem', fontWeight: 800, lineHeight: 1.1 }}>{toon(ik)}</div>
      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary, var(--text-muted))' }}>
        Gemiddelde: <strong>{team == null ? 'nog niet bekend' : toon(team)}</strong>
      </div>
      {o && <div style={{ fontSize: '0.78rem', fontWeight: 700, color: o.kleur }}>{o.label}</div>}
      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{uitleg}</div>
    </div>
  )
}

function weekLabel(iso) {
  const d = new Date(iso + 'T00:00:00')
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
}

export default function MijnCijfers() {
  const [dagen, setDagen] = useState(30)
  const [data, setData] = useState(null)
  const [laden, setLaden] = useState(true)
  const [fout, setFout] = useState(null)

  async function laad(d = dagen) {
    setLaden(true)
    setFout(null)
    const { data: r, error } = await supabase.rpc('mijn_cijfers', { p_dagen: d })
    setLaden(false)
    if (error) { setFout(error.message || 'Cijfers laden mislukt'); return }
    setData(r)
  }
  useEffect(() => { laad(dagen) }, [dagen]) // eslint-disable-line react-hooks/exhaustive-deps

  const ik = data?.ik || null
  const team = data?.team || null
  const mijn = cijfers(ik)
  const gem = cijfers(team)
  const genoeg = (ik?.belletjes || 0) >= MIN_BELLETJES
  const weken = data?.weken || []
  const maxWeek = Math.max(1, ...weken.map(w => w.belletjes))

  return (
    <>
      <Header />
      <main className="container pb-12" style={{ maxWidth: '1000px' }}>
        <div className="flex justify-between items-center mb-4 pt-4" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 className="page-title flex items-center gap-2" style={{ margin: 0 }}>
              <BarChart3 size={26} className="text-primary" /> Mijn cijfers
            </h1>
            <p className="page-subtitle text-xs" style={{ margin: '4px 0 0' }}>
              Jouw cijfers naast het gemiddelde van de bellers in jouw projecten. Alleen jij ziet jouw cijfers.
            </p>
          </div>
          <div className="flex gap-2 items-center" style={{ flexWrap: 'wrap' }}>
            {PERIODES.map(p => (
              <button key={p.dagen} type="button" className={`btn btn-sm ${dagen === p.dagen ? 'btn-primary' : 'btn-outline'}`} onClick={() => setDagen(p.dagen)}>
                {p.label}
              </button>
            ))}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => laad()} disabled={laden} aria-label="Verversen">
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        {fout && <div className="card" style={{ padding: '12px 14px', color: 'var(--error, #EF4444)', marginBottom: 12 }}>{fout}</div>}

        {laden && !data ? <LoadingSpinner /> : data && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginBottom: 14 }}>
              {[
                ['Belletjes', ik.belletjes],
                ['Gesprekken', ik.gesprekken],
                ['Afspraken', ik.afspraken],
                ['Deals', ik.deals],
                ['Dagen gebeld', ik.werkdagen],
              ].map(([label, v]) => (
                <div key={label} className="card" style={{ padding: '10px 14px' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>{label}</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>{getal(v)}</div>
                </div>
              ))}
            </div>

            {!genoeg && (
              <div className="card" style={{ padding: '10px 14px', marginBottom: 14, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Je hebt in deze periode minder dan {MIN_BELLETJES} belletjes. Dat is te weinig om eerlijk te vergelijken. Kies een langere periode of bel nog even door.
              </div>
            )}
            {!team && (
              <div className="card" style={{ padding: '10px 14px', marginBottom: 14, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Er is nog geen gemiddelde. Dat komt er als minstens 3 bellers in jouw projecten genoeg gebeld hebben.
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginBottom: 18 }}>
              <Kaart titel="Belletjes per afspraak" uitleg="Hoeveel belletjes je nodig hebt voor 1 afspraak. Lager is beter."
                ik={mijn.perAfspraak} team={gem?.perAfspraak ?? null} toon={v => getal(v, 0)} hogerBeter={false} genoeg={genoeg} />
              <Kaart titel="Bereik" uitleg="Bij hoeveel belletjes je iemand aan de lijn krijgt."
                ik={mijn.bereik} team={gem?.bereik ?? null} toon={procent} hogerBeter genoeg={genoeg} />
              <Kaart titel="Afspraak per gesprek" uitleg="Van hoeveel gesprekken je een afspraak maakt."
                ik={mijn.afspraakPerGesprek} team={gem?.afspraakPerGesprek ?? null} toon={v => procent(v, 1)} hogerBeter genoeg={genoeg} />
              <Kaart titel="Belletjes per dag" uitleg="Gemiddeld op de dagen dat je belt."
                ik={mijn.perDag} team={gem?.perDag ?? null} toon={v => getal(v, 0)} hogerBeter genoeg={genoeg} />
            </div>

            <div className="card" style={{ padding: 16 }}>
              <div style={{ fontWeight: 800, marginBottom: 4 }}>Jouw laatste 8 weken</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 12 }}>Balk = belletjes. Het getal erboven = afspraken in die week.</div>
              {weken.length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Nog geen belletjes in de laatste 8 weken.</div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 170, overflowX: 'auto' }}>
                  {weken.map(w => (
                    <div key={w.week} style={{ flex: '1 0 54px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 4 }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 800, color: w.afspraken > 0 ? 'var(--accent)' : 'var(--text-muted)' }}>
                        {w.afspraken} {w.afspraken === 1 ? 'afspraak' : 'afspr.'}
                      </div>
                      <div title={`${w.belletjes} belletjes, ${w.gesprekken} gesprekken`} style={{ width: '100%', maxWidth: 56, height: `${Math.max(4, Math.round((w.belletjes / maxWeek) * 100))}px`, background: 'var(--accent)', opacity: 0.85, borderRadius: '6px 6px 0 0' }} />
                      <div style={{ fontSize: '0.72rem', fontWeight: 700 }}>{getal(w.belletjes)}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{weekLabel(w.week)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {team && (
              <p style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 12 }}>
                Het gemiddelde is berekend over {team.bellers} bellers in jouw projecten, over dezelfde periode. Je ziet geen cijfers van een collega.
              </p>
            )}
          </>
        )}
      </main>
    </>
  )
}
