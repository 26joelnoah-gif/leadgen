// v186: kleine kaart op Vandaag: hoe staat de belvloer er nu voor.
// Licht: 1 verzoek bij openen, geen realtime. Toont niets zonder belvloer.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Users } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useBelvloerProjecten, useBelvloerHartslag } from '../../hooks/useBelvloer'
import { gekozenProject, standVan } from '../../lib/belvloer'

export default function BelvloerKaart() {
  const { projecten } = useBelvloerProjecten()
  const project = projecten.find(p => p.id === gekozenProject()) || projecten[0] || null
  const [info, setInfo] = useState(null)
  useBelvloerHartslag(project?.id || null, 'online')

  useEffect(() => {
    if (!project?.id) { setInfo(null); return }
    let alive = true
    Promise.all([
      supabase.rpc('belvloer_stand', { p_campaign: project.id }),
      supabase.from('belvloer_aanwezig').select('profile_id, stand, pauze_tot, gezien_at').eq('campaign_id', project.id)
        .gt('gezien_at', new Date(Date.now() - 5 * 60000).toISOString()),
    ]).then(([s, a]) => {
      if (!alive || s.error) return
      const bellen = (a.data || []).filter(r => standVan(r) === 'belt').length
      setInfo({ bellen, afspraken: s.data?.teller?.afspraken_week ?? (s.data?.teller?.afspraken || 0), doel: s.data?.project?.dagdoel || null, focus: s.data?.project?.focus || null })
    })
    return () => { alive = false }
  }, [project?.id])

  if (!project || !info) return null
  return (
    <div className="card" style={{ padding: '12px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <Users size={18} className="text-primary" />
      <div style={{ flex: 1, minWidth: 180 }}>
        <div style={{ fontWeight: 800 }}>Belvloer {project.naam}</div>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          {info.bellen} {info.bellen === 1 ? 'collega belt nu' : "collega's bellen nu"} · team {info.afspraken} {info.afspraken === 1 ? 'afspraak' : 'afspraken'} deze week
          {info.focus ? ` · Focus: ${info.focus}` : ''}
        </div>
      </div>
      <Link to={`/belvloer/${project.id}`} className="btn btn-outline btn-sm">Open belvloer</Link>
    </div>
  )
}
