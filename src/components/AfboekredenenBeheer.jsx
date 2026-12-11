// v182: eigen afboekredenen maken en zelf aan projecten koppelen.
// Twee plekken, zelfde component:
//   - Flows (geen campaignId): alle redenen, per reden kies je de projecten.
//   - Projectinstellingen (met campaignId): vink aan welke redenen in dit project staan.
// Wijzigingen worden direct opgeslagen.
import { useEffect, useState } from 'react'
import { Plus, Trash2, Pencil, FolderCog } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { getStatusDetails } from '../utils/statusUtils'
import { useToast } from './Toast'
import { useAuth } from '../context/AuthContext'
import { REDEN_BASIS, laadAfboekredenen, koppelReden, redenGeldtIn } from '../lib/afboekredenen'

const kopStijl = { fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', display: 'block', marginBottom: 4 }
const rijStijl = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px' }
const chipStijl = { fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }

function Schakelaar({ aan, onClick, title }) {
  return (
    <button type="button" role="switch" aria-checked={aan} onClick={onClick} title={title}
      style={{ width: 40, height: 22, borderRadius: 11, position: 'relative', border: 'none', cursor: 'pointer', flexShrink: 0, background: aan ? 'var(--primary)' : 'var(--border-strong)', transition: 'background 0.15s' }}>
      <span style={{ position: 'absolute', top: 3, left: aan ? 21 : 3, width: 16, height: 16, borderRadius: '50%', background: 'white', transition: 'left 0.15s' }} />
    </button>
  )
}

export default function AfboekredenenBeheer({ campaignId = null, onChanged }) {
  const toast = useToast()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const [redenen, setRedenen] = useState([])
  const [projecten, setProjecten] = useState([])
  const [oud, setOud] = useState(false)
  const [laden, setLaden] = useState(true)
  const [bezig, setBezig] = useState(false)
  const [naam, setNaam] = useState('')
  const [basis, setBasis] = useState('geen_interesse')
  const [openId, setOpenId] = useState(null)       // reden waarvan de projectkeuze open staat
  const [bewerkId, setBewerkId] = useState(null)
  const [bewerkNaam, setBewerkNaam] = useState('')
  const [wegId, setWegId] = useState(null)

  async function laad() {
    const { redenen: r, oud: o, error } = await laadAfboekredenen()
    if (error) toast(error.message, 'error')
    setRedenen(r)
    setOud(o)
    setLaden(false)
  }

  useEffect(() => {
    laad()
    if (!campaignId) {
      // Eigen redenen staan niet in backoffice-projecten (die hebben een vaste knoppenset)
      supabase.from('campaigns').select('id, name, type').is('deleted_at', null).order('name')
        .then(({ data }) => setProjecten((data || []).filter(p => p.type !== 'backoffice')))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId])

  const klaar = () => { laad(); onChanged?.() }
  const fout = (error) => { toast(error.message || 'Opslaan mislukt', 'error') }

  async function voegToe() {
    const label = naam.trim()
    if (!label || bezig) return
    if (redenen.some(r => r.label.trim().toLowerCase() === label.toLowerCase())) {
      toast(campaignId ? 'Deze reden bestaat al. Vink hem hierboven aan.' : 'Deze reden bestaat al.', 'info')
      return
    }
    setBezig(true)
    const { data, error } = await supabase.from('custom_dispositions')
      .insert(oud
        ? { label, base_status: basis, created_by: profile?.id, campaign_id: campaignId }
        : { label, base_status: basis, created_by: profile?.id })
      .select('id').single()
    if (!error && data && campaignId && !oud) {
      const e2 = await koppelReden({ id: data.id }, campaignId, true)
      if (e2) fout(e2)
    }
    setBezig(false)
    if (error) { fout(error); return }
    setNaam('')
    if (!campaignId && !oud) setOpenId(data.id) // meteen de projecten kiezen
    toast(campaignId ? `Afboekreden "${label}" staat nu in dit project` : `Afboekreden "${label}" gemaakt. Kies nu de projecten.`, 'success')
    klaar()
  }

  async function zetProject(reden, pid, aan) {
    const error = await koppelReden(reden, pid, aan)
    if (error) { fout(error); return }
    klaar()
  }

  async function zetAlle(reden, aan) {
    const { error } = await supabase.from('custom_dispositions').update({ alle_projecten: aan }).eq('id', reden.id)
    if (error) { fout(error); return }
    klaar()
  }

  async function zetActief(reden) {
    const { error } = await supabase.from('custom_dispositions').update({ is_active: !reden.is_active }).eq('id', reden.id)
    if (error) { fout(error); return }
    klaar()
  }

  async function bewaarNaam(reden) {
    const label = bewerkNaam.trim()
    setBewerkId(null)
    if (!label || label === reden.label) return
    const { error } = await supabase.from('custom_dispositions').update({ label }).eq('id', reden.id)
    if (error) { fout(error); return }
    klaar()
  }

  async function verwijder(reden) {
    if (wegId !== reden.id) { setWegId(reden.id); toast('Klik nog een keer om deze reden te verwijderen', 'info'); return }
    setWegId(null)
    const { error } = await supabase.from('custom_dispositions').delete().eq('id', reden.id)
    if (error) { fout(error); return }
    toast('Afboekreden verwijderd', 'success')
    klaar()
  }

  const telt = (r) => <span className="text-muted" style={{ fontSize: '0.75rem' }}>telt als {getStatusDetails(r.base_status).label}</span>

  const formulier = (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
      <div style={{ flex: '1 1 220px' }}>
        <label style={kopStijl}>Nieuwe afboekreden</label>
        <input className="text-sm" style={{ width: '100%' }} placeholder="Bijvoorbeeld: Heeft al een bureau" value={naam} maxLength={40}
          onChange={e => setNaam(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); voegToe() } }} />
      </div>
      <div style={{ flex: '0 1 190px' }}>
        <label style={kopStijl}>Telt in de cijfers als</label>
        <select className="text-sm" style={{ width: '100%' }} value={basis} onChange={e => setBasis(e.target.value)}>
          {REDEN_BASIS.map(s => <option key={s} value={s}>{getStatusDetails(s).label}</option>)}
        </select>
      </div>
      <button type="button" className="btn btn-sm btn-primary" disabled={bezig || !naam.trim()} onClick={voegToe}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Plus size={14} /> {bezig ? 'Bezig...' : 'Toevoegen'}
      </button>
    </div>
  )

  // ---------- Projectinstellingen: aanvinken wat in dit project staat ----------
  if (campaignId) {
    return (
      <div>
        {laden ? <p className="text-muted" style={{ fontSize: '0.85rem' }}>Laden...</p>
          : redenen.length === 0 ? <p className="text-muted" style={{ fontSize: '0.85rem', margin: 0 }}>Er zijn nog geen eigen afboekredenen. Maak de eerste hieronder.</p>
          : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '6px 12px' }}>
              {redenen.map(r => {
                const aan = redenGeldtIn(r, campaignId)
                return (
                  <label key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: r.alle_projecten ? 'default' : 'pointer', fontSize: '0.85rem', opacity: r.is_active ? 1 : 0.5 }}
                    title={r.alle_projecten ? 'Deze reden geldt in alle projecten. Verbergen kan bij de afboekknoppen hierboven.' : undefined}>
                    <input type="checkbox" checked={aan} disabled={r.alle_projecten || !r.is_active || oud} onChange={e => zetProject(r, campaignId, e.target.checked)} />
                    <span style={{ minWidth: 0 }}>
                      {r.label} {telt(r)}
                      {r.alle_projecten && <span className="text-muted" style={{ fontSize: '0.72rem' }}> · alle projecten</span>}
                      {!r.is_active && <span className="text-muted" style={{ fontSize: '0.72rem' }}> · uitgezet</span>}
                    </span>
                  </label>
                )
              })}
            </div>
          )}
        {formulier}
        <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>
          Een vinkje werkt meteen. De beller ziet de reden onder de knop Meer in het belscherm.
          Een reden die je hier maakt kan je daarna ook in een ander project aanvinken.
          Naam wijzigen of verwijderen doe je bij Projecten, tabblad Flows.
        </p>
      </div>
    )
  }

  // ---------- Flows: alle redenen, per reden de projecten kiezen ----------
  return (
    <div>
      <div style={{ border: '1px solid var(--border)', borderRadius: 14, overflow: 'hidden' }}>
        {laden ? <p className="text-muted" style={{ padding: '14px 12px', margin: 0, fontSize: '0.85rem' }}>Laden...</p>
          : redenen.length === 0 ? <p className="text-muted" style={{ padding: '14px 12px', margin: 0, fontSize: '0.85rem' }}>Nog geen eigen afboekredenen. Maak er hieronder een.</p>
          : redenen.map((r, i) => {
            const namen = projecten.filter(p => r.projectIds.includes(p.id)).map(p => p.name)
            const open = openId === r.id
            return (
              <div key={r.id} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', background: 'var(--bg-dark)' }}>
                <div style={{ ...rijStijl, opacity: r.is_active ? 1 : 0.5 }}>
                  <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                    {bewerkId === r.id ? (
                      <input autoFocus className="text-sm" style={{ width: '100%' }} value={bewerkNaam} maxLength={40}
                        onChange={e => setBewerkNaam(e.target.value)} onBlur={() => bewaarNaam(r)}
                        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setBewerkId(null) }} />
                    ) : (
                      <button type="button" onClick={() => { setBewerkId(r.id); setBewerkNaam(r.label) }} title="Klik om de naam te wijzigen"
                        style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: 6, textAlign: 'left' }}>
                        {r.label} <Pencil size={11} style={{ color: 'var(--text-muted)' }} />
                      </button>
                    )}
                    <div>{telt(r)}</div>
                  </div>
                  <div style={{ flex: '2 1 240px', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    {r.alle_projecten
                      ? <span style={{ ...chipStijl, color: 'var(--primary)', borderColor: 'var(--primary)' }}>Alle projecten</span>
                      : namen.length === 0
                        ? <span style={{ ...chipStijl, color: 'var(--warning)', borderColor: 'var(--warning)' }}>Nog geen project gekozen</span>
                        : namen.map(n => <span key={n} style={chipStijl}>{n}</span>)}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
                    {!oud && (
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => setOpenId(open ? null : r.id)} aria-expanded={open}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <FolderCog size={14} /> {open ? 'Klaar' : 'Projecten'}
                      </button>
                    )}
                    <Schakelaar aan={r.is_active} onClick={() => zetActief(r)} title={r.is_active ? 'Aan: klik om uit te zetten' : 'Uit: klik om aan te zetten'} />
                    <button type="button" onClick={() => verwijder(r)} title={wegId === r.id ? 'Klik nog een keer om te verwijderen' : 'Verwijderen'}
                      style={{ background: 'none', border: 'none', padding: 4, cursor: 'pointer', color: wegId === r.id ? 'var(--danger)' : 'var(--text-muted)' }}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                {open && (
                  <div style={{ padding: '4px 12px 14px' }}>
                    <span style={kopStijl}>In welke projecten staat deze knop?</span>
                    {isAdmin && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', cursor: 'pointer', marginBottom: 8, fontWeight: 700 }}>
                        <input type="checkbox" checked={r.alle_projecten} onChange={e => zetAlle(r, e.target.checked)} />
                        Alle projecten (ook nieuwe)
                      </label>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '6px 12px', opacity: r.alle_projecten ? 0.5 : 1 }}>
                      {projecten.map(p => (
                        <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', cursor: r.alle_projecten ? 'default' : 'pointer' }}>
                          <input type="checkbox" disabled={r.alle_projecten} checked={r.alle_projecten || r.projectIds.includes(p.id)}
                            onChange={e => zetProject(r, p.id, e.target.checked)} />
                          {p.name}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
      </div>
      {formulier}
      {oud && (
        <p style={{ fontSize: '0.75rem', margin: '8px 0 0', color: 'var(--warning)' }}>
          Koppelen aan meerdere projecten staat nog niet aan in de database (migratie v182). Tot die tijd geldt een nieuwe reden in alle projecten.
        </p>
      )}
    </div>
  )
}
