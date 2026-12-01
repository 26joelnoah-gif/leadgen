// v162: klanten bijhouden in ReachConnect.
// - KlantenOverzicht: tab "Klanten" in Admin. Alleen admin ziet klantgegevens
//   (RLS op public.klanten). Toevoegen, wijzigen, status, gekoppelde leads.
// - KlantBlok: in het belscherm. Is de lead al klant (leads.klant_id), dan
//   staat er een rode melding. Anders een knop "Is al klant" (RPC lead_is_klant):
//   maakt de klant aan, koppelt de lead en de wachtrij slaat hem voortaan over.
// Een lead die past bij een klant (naam, telefoon, e-mail of website) wordt
// automatisch gekoppeld door de database (trigger tr_leads_klant_koppelen).
import { useState, useEffect, useMemo, useCallback } from 'react'
import { Building2, Plus, Search, X, Check, Trash2, ExternalLink, AlertTriangle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToast } from './Toast'

export const KLANT_STATUSSEN = [
  { id: 'onboarding', label: 'Onboarding', color: 'var(--warning)' },
  { id: 'actief', label: 'Actief', color: 'var(--success)' },
  { id: 'recurring', label: 'Recurring', color: 'var(--info)' },
  { id: 'gepauzeerd', label: 'Gepauzeerd', color: 'var(--text-secondary)' },
  { id: 'voormalig', label: 'Voormalig', color: 'var(--text-muted)' }
]
const statusVan = (id) => KLANT_STATUSSEN.find(s => s.id === id) || KLANT_STATUSSEN[1]
const BRON_LABEL = { notion: 'Notion', admin: 'Handmatig', beller: 'Gemeld door beller' }

const LEEG = {
  naam: '', bedrijf: '', contactpersoon: '', email: '', telefoon: '', website: '',
  status: 'actief', diensten: '', samenwerking: '', mrr: '', notitie: '', campaign_id: ''
}

const euro = (n) => n == null ? '' : new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)

export function KlantenOverzicht() {
  const toast = useToast()
  const [klanten, setKlanten] = useState([])
  const [telling, setTelling] = useState({})
  const [projecten, setProjecten] = useState([])
  const [laden, setLaden] = useState(true)
  const [zoek, setZoek] = useState('')
  const [filter, setFilter] = useState('lopend')
  const [bewerk, setBewerk] = useState(null) // null | {..klant} | LEEG
  const [bezig, setBezig] = useState(false)
  const [verwijderId, setVerwijderId] = useState(null)

  const laad = useCallback(async () => {
    setLaden(true)
    const [k, l, c] = await Promise.all([
      supabase.from('klanten').select('*').order('naam'),
      supabase.from('leads').select('klant_id').not('klant_id', 'is', null).is('deleted_at', null),
      supabase.from('campaigns').select('id, name').is('deleted_at', null).order('name')
    ])
    if (k.error) toast('Klanten laden mislukt: ' + k.error.message, 'error')
    setKlanten(k.data || [])
    const t = {}
    ;(l.data || []).forEach(r => { t[r.klant_id] = (t[r.klant_id] || 0) + 1 })
    setTelling(t)
    setProjecten(c.data || [])
    setLaden(false)
  }, [])

  useEffect(() => { laad() }, [laad])

  const zichtbaar = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    return klanten.filter(k => {
      if (filter === 'lopend' && k.status === 'voormalig') return false
      if (filter === 'gemeld' && k.bron !== 'beller') return false
      if (filter !== 'lopend' && filter !== 'gemeld' && filter !== 'alle' && k.status !== filter) return false
      if (!q) return true
      return [k.naam, k.bedrijf, k.contactpersoon, k.email, k.telefoon, k.website].some(v => (v || '').toLowerCase().includes(q))
    })
  }, [klanten, zoek, filter])

  const mrrTotaal = useMemo(() => klanten.filter(k => k.status !== 'voormalig').reduce((s, k) => s + (Number(k.mrr) || 0), 0), [klanten])
  const gemeld = klanten.filter(k => k.bron === 'beller').length

  async function opslaan() {
    if (!bewerk?.naam?.trim()) { toast('Vul een naam in.', 'error'); return }
    setBezig(true)
    const rij = {
      naam: bewerk.naam.trim(),
      bedrijf: bewerk.bedrijf?.trim() || null,
      contactpersoon: bewerk.contactpersoon?.trim() || null,
      email: bewerk.email?.trim() || null,
      telefoon: bewerk.telefoon?.trim() || null,
      website: bewerk.website?.trim() || null,
      status: bewerk.status || 'actief',
      diensten: (Array.isArray(bewerk.diensten) ? bewerk.diensten : String(bewerk.diensten || '').split(','))
        .map(s => s.trim()).filter(Boolean),
      samenwerking: bewerk.samenwerking?.trim() || null,
      mrr: bewerk.mrr === '' || bewerk.mrr == null ? null : Number(bewerk.mrr),
      notitie: bewerk.notitie?.trim() || null,
      campaign_id: bewerk.campaign_id || null
    }
    const res = bewerk.id
      ? await supabase.from('klanten').update(rij).eq('id', bewerk.id)
      : await supabase.from('klanten').insert({ ...rij, bron: 'admin' })
    setBezig(false)
    if (res.error) { toast('Opslaan mislukt: ' + res.error.message, 'error'); return }
    toast(bewerk.id ? 'Klant bijgewerkt' : 'Klant toegevoegd. Passende leads zijn gekoppeld.', 'success')
    setBewerk(null)
    laad()
  }

  async function verwijder(id) {
    if (verwijderId !== id) { setVerwijderId(id); return }
    setVerwijderId(null)
    const { error } = await supabase.from('klanten').delete().eq('id', id)
    if (error) { toast('Verwijderen mislukt: ' + error.message, 'error'); return }
    toast('Klant verwijderd. De leads zijn weer belbaar.', 'success')
    setBewerk(null)
    laad()
  }

  const veld = (key, label, props = {}) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
      {label}
      <input className="input" value={bewerk?.[key] ?? ''} onChange={e => setBewerk(b => ({ ...b, [key]: e.target.value }))} {...props} />
    </label>
  )

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <Tegel label="Lopende klanten" waarde={klanten.filter(k => k.status !== 'voormalig').length} />
        <Tegel label="Recurring per maand" waarde={euro(mrrTotaal)} />
        <Tegel label="Gekoppelde leads" waarde={Object.values(telling).reduce((a, b) => a + b, 0)} />
        <Tegel label="Gemeld door bellers" waarde={gemeld} accent={gemeld > 0} onClick={() => setFilter('gemeld')} />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <div style={{ position: 'relative', flex: '1 1 220px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input className="input" placeholder="Zoek op naam, telefoon, website..." value={zoek} onChange={e => setZoek(e.target.value)} style={{ paddingLeft: 30, width: '100%' }} />
        </div>
        <select className="input" value={filter} onChange={e => setFilter(e.target.value)} style={{ width: 'auto' }}>
          <option value="lopend">Lopend (zonder voormalig)</option>
          <option value="alle">Alle klanten</option>
          <option value="gemeld">Gemeld door bellers</option>
          {KLANT_STATUSSEN.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <button className="btn btn-primary btn-sm" onClick={() => setBewerk({ ...LEEG })}>
          <Plus size={14} /> Klant toevoegen
        </button>
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="table" style={{ width: '100%', fontSize: '0.85rem' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>Klant</th>
              <th style={{ textAlign: 'left' }}>Status</th>
              <th style={{ textAlign: 'left' }}>Diensten</th>
              <th style={{ textAlign: 'right' }}>Per maand</th>
              <th style={{ textAlign: 'left' }}>Contact</th>
              <th style={{ textAlign: 'right' }}>Leads</th>
              <th style={{ textAlign: 'left' }}>Bron</th>
            </tr>
          </thead>
          <tbody>
            {laden && <tr><td colSpan={7} style={{ padding: 16, color: 'var(--text-muted)' }}>Laden...</td></tr>}
            {!laden && zichtbaar.length === 0 && <tr><td colSpan={7} style={{ padding: 16, color: 'var(--text-muted)' }}>Geen klanten gevonden.</td></tr>}
            {zichtbaar.map(k => {
              const st = statusVan(k.status)
              return (
                <tr key={k.id} onClick={() => setBewerk({ ...LEEG, ...k, diensten: (k.diensten || []).join(', '), mrr: k.mrr ?? '', campaign_id: k.campaign_id || '' })} style={{ cursor: 'pointer' }}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{k.naam}</div>
                    {k.bedrijf && k.bedrijf !== k.naam && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{k.bedrijf}</div>}
                  </td>
                  <td><span style={{ color: st.color, fontWeight: 500 }}>{st.label}</span></td>
                  <td style={{ color: 'var(--text-secondary)' }}>{(k.diensten || []).join(', ') || '-'}</td>
                  <td style={{ textAlign: 'right' }}>{euro(k.mrr) || '-'}</td>
                  <td style={{ color: 'var(--text-secondary)' }}>{k.contactpersoon || '-'}{k.telefoon ? ` · ${k.telefoon}` : ''}</td>
                  <td style={{ textAlign: 'right' }}>{telling[k.id] || 0}</td>
                  <td style={{ color: k.bron === 'beller' ? 'var(--warning)' : 'var(--text-muted)' }}>{BRON_LABEL[k.bron] || k.bron}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 10 }}>
        Een lead met dezelfde naam, telefoon, e-mail of website als een klant wordt automatisch gekoppeld
        en komt niet meer in de belwachtrij. Voormalige klanten worden niet gekoppeld.
      </p>

      {bewerk && (
        <div className="modal-overlay" onClick={() => !bezig && setBewerk(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 560, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Building2 size={18} /> {bewerk.id ? 'Klant wijzigen' : 'Klant toevoegen'}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setBewerk(null)} aria-label="Sluiten"><X size={16} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {veld('naam', 'Naam *')}
              {veld('bedrijf', 'Bedrijfsnaam (anders dan naam)')}
              {veld('contactpersoon', 'Contactpersoon')}
              {veld('telefoon', 'Telefoon')}
              {veld('email', 'E-mail', { type: 'email' })}
              {veld('website', 'Website')}
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Status
                <select className="input" value={bewerk.status} onChange={e => setBewerk(b => ({ ...b, status: e.target.value }))}>
                  {KLANT_STATUSSEN.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
              {veld('mrr', 'Recurring per maand (EUR)', { type: 'number', min: 0, step: 1 })}
              {veld('diensten', 'Diensten (met komma)')}
              {veld('samenwerking', 'Samenwerking')}
              <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Project
                <select className="input" value={bewerk.campaign_id || ''} onChange={e => setBewerk(b => ({ ...b, campaign_id: e.target.value }))}>
                  <option value="">Geen project</option>
                  {projecten.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Notitie
                <textarea className="input" rows={3} value={bewerk.notitie || ''} onChange={e => setBewerk(b => ({ ...b, notitie: e.target.value }))} />
              </label>
            </div>
            {bewerk.notion_url && (
              <a href={bewerk.notion_url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: '0.8rem', marginTop: 10 }}>
                <ExternalLink size={12} /> Open in Notion
              </a>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 18 }}>
              {bewerk.id ? (
                <button className="btn btn-sm btn-secondary" onClick={() => verwijder(bewerk.id)} style={{ color: 'var(--danger)' }}>
                  <Trash2 size={14} /> {verwijderId === bewerk.id ? 'Klik nogmaals om te verwijderen' : 'Verwijderen'}
                </button>
              ) : <span />}
              <button className="btn btn-primary btn-sm" disabled={bezig} onClick={opslaan}>
                <Check size={14} /> {bezig ? 'Opslaan...' : 'Opslaan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Tegel({ label, waarde, accent, onClick }) {
  return (
    <div className="card" onClick={onClick} style={{ padding: '12px 16px', minWidth: 150, cursor: onClick ? 'pointer' : 'default', borderColor: accent ? 'var(--warning)' : undefined }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{label}</div>
      <div style={{ fontSize: '1.3rem', fontWeight: 600 }}>{waarde}</div>
    </div>
  )
}

// Belscherm: melding als de lead al klant is, anders de knop "Is al klant".
export function KlantBlok({ lead, onGemeld }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [notitie, setNotitie] = useState('')
  const [bezig, setBezig] = useState(false)

  useEffect(() => { setOpen(false); setNotitie('') }, [lead?.id])

  if (!lead) return null

  if (lead.klant_id) {
    return (
      <div className="wi-briefing-item" style={{
        marginBottom: 8, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 12,
        background: 'var(--danger-bg, color-mix(in srgb, var(--danger) 12%, transparent))',
        border: '1px solid color-mix(in srgb, var(--danger) 40%, transparent)', fontSize: '0.88rem'
      }}>
        <AlertTriangle size={18} style={{ color: 'var(--danger)', flexShrink: 0 }} />
        <div>
          <strong style={{ color: 'var(--danger)' }}>Bestaande klant.</strong>
          <span style={{ color: 'var(--text-primary)' }}> Niet bellen voor acquisitie. Ga door naar de volgende lead.</span>
        </div>
      </div>
    )
  }

  async function melden() {
    setBezig(true)
    const { error } = await supabase.rpc('lead_is_klant', { p_lead: lead.id, p_notitie: notitie || null })
    setBezig(false)
    if (error) { toast('Melden mislukt: ' + error.message, 'error'); return }
    toast('Gemeld als bestaande klant. Deze lead komt niet meer terug.', 'success')
    setOpen(false)
    onGemeld?.()
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOpen(true)} style={{ marginBottom: 8 }}>
        <Building2 size={14} /> Is al klant
      </button>
    )
  }

  return (
    <div className="wi-briefing-item" style={{ marginBottom: 8, padding: '10px 14px', borderRadius: 12, border: '1px solid var(--border)', fontSize: '0.88rem' }}>
      <div style={{ marginBottom: 6 }}>Werkt dit bedrijf al met ons samen? Dan komt de lead niet meer in de bellijst en krijgt de beheerder een melding.</div>
      <input className="input" placeholder="Notitie (bijv. 'klant van Dylan, video')" value={notitie} onChange={e => setNotitie(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-sm btn-primary" disabled={bezig} onClick={melden}>{bezig ? 'Bezig...' : 'Ja, is al klant'}</button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={bezig} onClick={() => setOpen(false)}>Annuleren</button>
      </div>
    </div>
  )
}
