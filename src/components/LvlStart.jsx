// v152: startscherm voor bellers in een project met werkwijze "lead voor lead"
// (campaigns.werkwijze = 'lvl' of profiles.werkwijze = 'lvl'). Geen bord of
// lijst om uit te kiezen: de beller drukt op Start bellen en krijgt steeds de
// volgende lead uit de wachtrij (WorkInterface in belmodus, claim_next_lead).
// v172: onder de startknop staat hoeveel openbare terugbelafspraken er in dit
// project liggen (vrij of meer dan 24 uur te laat), met een link naar /tba.
import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { PhoneCall, ListOrdered, Clock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { TBA_OPENBAAR_NA_MS } from '../lib/followUps'

function useOpenbareTbas(projectId, isWorking) {
  const [aantal, setAantal] = useState(0)
  useEffect(() => {
    if (!projectId) { setAantal(0); return }
    let alive = true
    const grens = new Date(Date.now() - TBA_OPENBAAR_NA_MS).toISOString()
    supabase
      .from('leads')
      .select('id, lead_lists!inner(campaign_id)', { count: 'exact', head: true })
      .eq('status', 'terugbelafspraak')
      .is('deleted_at', null)
      .eq('lead_lists.campaign_id', projectId)
      .or(`assigned_to.is.null,next_contact_date.lt.${grens}`)
      .then(({ count, error }) => {
        if (!alive) return
        if (error) { console.warn('Openbare terugbelafspraken tellen mislukt:', error.message); return }
        setAantal(count || 0)
      })
    return () => { alive = false }
  }, [projectId, isWorking])
  return aantal
}

export default function LvlStart({ projects, projectId, onProject, lists, onStart, isWorking }) {
  const enkel = lists.length === 1
  const openbaar = useOpenbareTbas(projectId, isWorking)
  return (
    <div style={{ maxWidth: 560, margin: '24px auto 0' }}>
      {projects.length > 1 && (
        <select
          className="form-control"
          value={projectId || ''}
          onChange={e => onProject(e.target.value)}
          style={{ marginBottom: 16, width: '100%' }}
          title="Project"
        >
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <div className="card" style={{ padding: '28px 24px', textAlign: 'center' }}>
        <div style={{ width: 56, height: 56, borderRadius: 16, margin: '0 auto 14px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent-soft)', color: 'var(--primary)' }}>
          <ListOrdered size={28} />
        </div>
        <h2 style={{ margin: '0 0 6px', fontSize: '1.25rem' }}>Lead voor lead</h2>
        <p className="text-muted" style={{ margin: '0 auto 20px', maxWidth: 420, fontSize: '0.9rem' }}>
          In dit project kies je niet zelf. Druk op Start bellen en je krijgt steeds de volgende lead.
          Je eigen terugbelafspraken komen als eerste.
        </p>
        {enkel ? (
          <button type="button" className="btn btn-primary" style={{ padding: '12px 28px', fontWeight: 800 }} onClick={() => onStart(lists[0].id)} disabled={isWorking}>
            <PhoneCall size={18} /> {isWorking ? 'Je bent al aan het bellen' : 'Start bellen'}
          </button>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {lists.map(l => (
              <button
                key={l.id}
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'space-between', padding: '12px 16px' }}
                onClick={() => onStart(l.id)}
                disabled={isWorking}
              >
                <span style={{ fontWeight: 700, overflowWrap: 'anywhere', textAlign: 'left' }}>{l.name}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, color: 'var(--primary)', flexShrink: 0 }}>
                  <PhoneCall size={16} /> Start bellen
                </span>
              </button>
            ))}
          </div>
        )}
        {openbaar > 0 && (
          <Link to={`/tba?tab=openbaar&project=${projectId}`} className="lvl-tba">
            <Clock size={15} />
            {openbaar === 1 ? '1 openbare terugbelafspraak in dit project' : `${openbaar} openbare terugbelafspraken in dit project`}
          </Link>
        )}
      </div>
    </div>
  )
}
