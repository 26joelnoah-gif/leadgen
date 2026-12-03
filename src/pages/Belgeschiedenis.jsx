// v170 (03-12-2026): Belgeschiedenis - een log van alle afboekingen.
// Een beller ziet zijn eigen gesprekken, admin en manager kunnen per
// medewerker of voor iedereen kijken (call_logs-RLS bepaalt wat je mag zien).
// Elke regel: wanneer, welke lead, nummer, uitkomst, duur en notitie.
// Klik op een regel = contactkaart van die lead (LeadDetailModal).
import { useEffect, useMemo, useState } from 'react'
import { History, Phone, Search, Filter, RefreshCw, Contact } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { getStatusDetails } from '../utils/statusUtils'
import { useToast } from '../components/Toast'
import Header from '../components/Header'
import PersonSelect from '../components/PersonSelect'
import LoadingSpinner from '../components/LoadingSpinner'
import EmptyState from '../components/EmptyState'
import CopyButton from '../components/CopyButton'
import LeadDetailModal from '../components/LeadDetailModal'

const PAGINA = 200

const PERIODES = [
  { id: 'vandaag', label: 'Vandaag' },
  { id: 'gisteren', label: 'Gisteren' },
  { id: 'week', label: 'Laatste 7 dagen' },
  { id: 'maand', label: 'Laatste 30 dagen' },
]

// Niet elke regel is een telefoongesprek: bord-acties en offertes staan er ook in.
const BRON_LABELS = {
  bord: 'Bord',
  am_release: 'Teruggezet',
  bron_afspraak: 'Via mailbron',
  offerte_send: 'Offerte',
  offerte_remote: 'Offerte getekend',
}

function periodeRange(id) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  if (id === 'gisteren') {
    const van = new Date(start)
    van.setDate(van.getDate() - 1)
    return { van, tot: start }
  }
  if (id === 'week') start.setDate(start.getDate() - 6)
  if (id === 'maand') start.setDate(start.getDate() - 29)
  return { van: start, tot: null }
}

function fmtMoment(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const vandaag = new Date().toDateString() === d.toDateString()
  const tijd = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  if (vandaag) return tijd
  return d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + tijd
}

function fmtDuur(sec) {
  const s = Math.max(0, Math.round(sec || 0))
  if (!s) return ''
  const m = Math.floor(s / 60)
  return m === 0 ? `${s}s` : `${m}m ${s % 60}s`
}

function fmtTotaal(sec) {
  const m = Math.round((sec || 0) / 60)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} u ${m % 60} min`
}

export default function Belgeschiedenis() {
  const { user, profile } = useAuth()
  const toast = useToast()
  const isBeheer = profile?.role === 'admin' || profile?.role === 'manager'

  const [periode, setPeriode] = useState('vandaag')
  const [wieId, setWieId] = useState('')
  const [uitkomst, setUitkomst] = useState('all')
  const [zoek, setZoek] = useState('')
  const [mensen, setMensen] = useState([])
  const [regels, setRegels] = useState([])
  const [meer, setMeer] = useState(false)
  const [laden, setLaden] = useState(true)
  const [meerLaden, setMeerLaden] = useState(false)
  const [fout, setFout] = useState(null)
  const [detailLead, setDetailLead] = useState(null)
  const [openenId, setOpenenId] = useState(null)
  const [eigenaarNaam, setEigenaarNaam] = useState('')

  // Admin/manager start op "Iedereen", een beller ziet alleen zichzelf
  useEffect(() => {
    if (!user?.id || wieId) return
    setWieId(isBeheer ? 'all' : user.id)
  }, [user?.id, isBeheer])

  useEffect(() => {
    if (!isBeheer) return
    let weg = false
    supabase.from('profiles')
      .select('id, full_name, email, role')
      .is('deleted_at', null)
      .order('full_name')
      .then(({ data }) => { if (!weg) setMensen(data || []) })
    return () => { weg = true }
  }, [isBeheer])

  async function haal(vanaf) {
    const { van, tot } = periodeRange(periode)
    let q = supabase
      .from('call_logs')
      .select('id, lead_id, agent_id, disposition, disposed_at, duration_seconds, notes, source, lead:leads(name, phone, contact_person, city), agent:profiles!agent_id(full_name), list:lead_lists(name)')
      .neq('disposition', 'teruggezet')
      .gte('disposed_at', van.toISOString())
      .order('disposed_at', { ascending: false })
      .order('id', { ascending: true })
      .range(vanaf, vanaf + PAGINA - 1)
    if (tot) q = q.lt('disposed_at', tot.toISOString())
    if (!isBeheer) q = q.eq('agent_id', user.id)
    else if (wieId && wieId !== 'all') q = q.eq('agent_id', wieId)
    if (uitkomst !== 'all') q = q.eq('disposition', uitkomst)
    const { data, error } = await q
    if (error) throw error
    return data || []
  }

  async function laad() {
    if (!user?.id || !wieId) return
    setLaden(true)
    setFout(null)
    try {
      const rijen = await haal(0)
      setRegels(rijen)
      setMeer(rijen.length === PAGINA)
    } catch (err) {
      setFout(err.message || 'Belgeschiedenis laden mislukt')
    } finally {
      setLaden(false)
    }
  }

  async function laadMeer() {
    if (meerLaden) return
    setMeerLaden(true)
    try {
      const rijen = await haal(regels.length)
      setRegels(prev => {
        const bekend = new Set(prev.map(r => r.id))
        return [...prev, ...rijen.filter(r => !bekend.has(r.id))]
      })
      setMeer(rijen.length === PAGINA)
    } catch (err) {
      toast(`Meer laden mislukt: ${err.message || 'onbekende fout'}`, 'error', 6000)
    } finally {
      setMeerLaden(false)
    }
  }

  useEffect(() => { laad() }, [user?.id, wieId, periode, uitkomst])

  // De contactkaart heeft de hele lead nodig; die halen we pas op bij de klik.
  async function openKaart(regel) {
    if (!regel.lead_id || openenId) return
    setOpenenId(regel.id)
    const { data, error } = await supabase.from('leads').select('*').eq('id', regel.lead_id).maybeSingle()
    setOpenenId(null)
    if (error) { toast(`Contactkaart openen mislukt: ${error.message}`, 'error', 6000); return }
    if (!data) { toast('Deze lead kun je niet meer openen. Hij is verwijderd of niet meer van jou.', 'info', 6000); return }
    // naam van de eigenaar voor de regel "Toegewezen aan" op de contactkaart
    let naam = ''
    if (data.assigned_to) {
      naam = mensen.find(m => m.id === data.assigned_to)?.full_name || ''
      if (!naam) {
        const { data: p } = await supabase.from('profiles').select('full_name').eq('id', data.assigned_to).maybeSingle()
        naam = p?.full_name || ''
      }
    }
    setEigenaarNaam(naam)
    setDetailLead(data)
  }

  const zichtbaar = useMemo(() => {
    const t = zoek.trim().toLowerCase()
    if (!t) return regels
    const cijfers = t.replace(/\D/g, '')
    return regels.filter(r => {
      const naam = `${r.lead?.name || ''} ${r.lead?.contact_person || ''} ${r.notes || ''}`.toLowerCase()
      const tel = (r.lead?.phone || '').replace(/\D/g, '')
      return naam.includes(t) || (cijfers.length >= 3 && tel.includes(cijfers))
    })
  }, [regels, zoek])

  const uitkomsten = useMemo(() => {
    const set = new Set(regels.map(r => r.disposition).filter(Boolean))
    if (uitkomst !== 'all') set.add(uitkomst)
    return [...set].sort((a, b) => getStatusDetails(a).label.localeCompare(getStatusDetails(b).label))
  }, [regels, uitkomst])

  const totaalSeconden = zichtbaar.reduce((som, r) => som + (r.duration_seconds || 0), 0)
  const toonBeller = isBeheer && wieId === 'all'

  return (
    <>
      <Header />
      <main className="container pb-12" style={{ maxWidth: '1100px' }}>
        <div className="flex justify-between items-center mb-4 pt-4" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 className="page-title flex items-center gap-2" style={{ margin: 0 }}>
              <History size={26} className="text-primary" /> Belgeschiedenis
            </h1>
            <p className="page-subtitle text-xs" style={{ margin: '4px 0 0' }}>
              {isBeheer ? 'Alle afboekingen per lead. Klik op een regel voor de contactkaart.' : 'Jouw afboekingen per lead. Klik op een regel voor de contactkaart.'}
            </p>
          </div>
          <div className="flex gap-2 items-center" style={{ flexWrap: 'wrap' }}>
            {isBeheer && mensen.length > 0 && (
              <div className="flex items-center gap-2 bg-elevated px-3 py-1.5 rounded-lg border border-border">
                <Filter size={14} className="text-muted" />
                <PersonSelect
                  people={mensen}
                  value={wieId}
                  onChange={id => setWieId(id || 'all')}
                  extraOptions={[{ value: 'all', label: 'Iedereen' }]}
                  showRole
                  className="form-dark text-xs"
                  style={{ padding: '2px 6px', border: 'none', background: 'transparent', minWidth: 170 }}
                />
              </div>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={laad} disabled={laden}>
              <RefreshCw size={14} /> Verversen
            </button>
          </div>
        </div>

        <div className="flex gap-2 mb-3" style={{ flexWrap: 'wrap' }}>
          {PERIODES.map(p => (
            <button key={p.id} type="button" onClick={() => setPeriode(p.id)}
              className={periode === p.id ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}>
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2 mb-4 items-center" style={{ flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="search"
              value={zoek}
              onChange={e => setZoek(e.target.value)}
              placeholder="Zoek op naam, nummer of notitie"
              style={{ width: '100%', padding: '8px 10px 8px 32px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
            />
          </div>
          <select value={uitkomst} onChange={e => setUitkomst(e.target.value)}
            style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>
            <option value="all">Alle uitkomsten</option>
            {uitkomsten.map(u => <option key={u} value={u}>{getStatusDetails(u).label}</option>)}
          </select>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {zichtbaar.length}{meer ? '+' : ''} regels{totaalSeconden ? ` · ${fmtTotaal(totaalSeconden)} beltijd` : ''}
          </span>
        </div>

        {fout && (
          <div className="card" style={{ padding: '12px 14px', color: 'var(--error, #EF4444)', marginBottom: 12 }}>{fout}</div>
        )}

        {laden ? (
          <LoadingSpinner />
        ) : zichtbaar.length === 0 ? (
          <EmptyState
            icon={History}
            title="Geen gesprekken gevonden"
            message="In deze periode is er niets afgeboekt, of je zoekopdracht past nergens bij."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {zichtbaar.map(r => {
              const stand = getStatusDetails(r.disposition)
              const bron = BRON_LABELS[r.source || '']
              const duur = fmtDuur(r.duration_seconds)
              const kanOpen = !!r.lead_id
              return (
                <div
                  key={r.id}
                  className="card"
                  role={kanOpen ? 'button' : undefined}
                  tabIndex={kanOpen ? 0 : undefined}
                  onClick={() => openKaart(r)}
                  onKeyDown={e => { if (e.key === 'Enter') openKaart(r) }}
                  style={{ padding: '12px 14px', display: 'flex', gap: '12px', alignItems: 'flex-start', flexWrap: 'wrap', cursor: kanOpen ? 'pointer' : 'default', opacity: openenId === r.id ? 0.6 : 1 }}
                >
                  <div style={{ flex: '0 0 96px', fontSize: '0.8rem', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {fmtMoment(r.disposed_at)}
                    {duur && <div style={{ fontSize: '0.74rem' }}>{duur}</div>}
                  </div>

                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <div style={{ fontWeight: 800, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                      {r.lead?.name || 'Lead niet meer zichtbaar'}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>
                      {[r.lead?.contact_person, r.lead?.city, r.list?.name].filter(Boolean).join(' · ')}
                      {toonBeller && r.agent?.full_name ? `${(r.lead?.contact_person || r.lead?.city || r.list?.name) ? ' · ' : ''}door ${r.agent.full_name}` : ''}
                    </div>
                    {r.notes && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary, var(--text-muted))', marginTop: 4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
                        {r.notes}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} onClick={e => e.stopPropagation()}>
                    {r.lead?.phone && (
                      <>
                        <a href={`tel:${r.lead.phone}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', textDecoration: 'none', fontVariantNumeric: 'tabular-nums' }}>
                          <Phone size={13} /> {r.lead.phone}
                        </a>
                        <CopyButton text={r.lead.phone} label="Kopieer nummer" />
                      </>
                    )}
                    {bron && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '3px 7px', borderRadius: 6, color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{bron}</span>
                    )}
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, padding: '4px 10px', borderRadius: 6, color: stand.color, background: stand.bg }}>
                      {stand.label}
                    </span>
                    {kanOpen && (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => openKaart(r)} disabled={openenId === r.id} title="Contactkaart openen">
                        <Contact size={14} /> Contactkaart
                      </button>
                    )}
                  </div>
                </div>
              )
            })}

            {meer && (
              <button type="button" className="btn btn-outline" onClick={laadMeer} disabled={meerLaden} style={{ alignSelf: 'center', marginTop: 8 }}>
                {meerLaden ? 'Laden...' : 'Toon meer'}
              </button>
            )}
          </div>
        )}
      </main>

      <LeadDetailModal
        isOpen={!!detailLead}
        onClose={() => setDetailLead(null)}
        lead={detailLead}
        assignedName={eigenaarNaam}
        onUpdated={(id, updates) => setDetailLead(prev => (prev && prev.id === id) ? { ...prev, ...updates } : prev)}
      />
    </>
  )
}
