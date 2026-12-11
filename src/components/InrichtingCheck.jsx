// v182: controle van de inrichting (projecten, teams, accounts) voor de admin.
// Leest alleen; alle gegevens komen uit PersoneelOverzicht, plus 1 lichte telling
// per project (gesprekken in de laatste 30 dagen, alleen count).
// Regel: een punt staat hier alleen als je er iets aan kan doen.
import { useEffect, useMemo, useState } from 'react'
import { ShieldCheck, AlertTriangle, ChevronDown } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fmtGeleden } from '../lib/aanwezigheid'

const DAGEN = 30
const BEL_ROLLEN = ['employee', 'accountmanager', 'backoffice']
const WERK_ROLLEN = [...BEL_ROLLEN, 'manager', 'recruiter']

export default function InrichtingCheck({ users, projects, teams, campaignTeams, managerLinks, projectenVan }) {
  const [gesprekken, setGesprekken] = useState(null) // Map campaign_id -> aantal, null = nog niet geladen
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem('reachconnect-inrichting-open') !== '0' } catch { return true }
  })
  const wissel = () => setOpen(o => {
    try { localStorage.setItem('reachconnect-inrichting-open', o ? '0' : '1') } catch { /* geen opslag */ }
    return !o
  })

  useEffect(() => {
    let leeft = true
    async function tel() {
      const ids = projects.filter(p => p.is_active !== false).map(p => p.id)
      if (!ids.length) { setGesprekken(new Map()); return }
      const { data: lijsten, error } = await supabase.from('lead_lists').select('id, campaign_id, soort').in('campaign_id', ids).is('deleted_at', null)
      if (error || !leeft) return
      const sinds = new Date(Date.now() - DAGEN * 86400000).toISOString()
      const uit = new Map()
      await Promise.all(ids.map(async (cid) => {
        const lijstIds = (lijsten || []).filter(l => l.campaign_id === cid && l.soort !== 'mail').map(l => l.id)
        if (!lijstIds.length) { uit.set(cid, 0); return }
        const { count, error: e2 } = await supabase.from('call_logs').select('id', { count: 'exact', head: true })
          .in('lead_list_id', lijstIds).gte('created_at', sinds)
        if (!e2) uit.set(cid, count || 0)
      }))
      if (leeft) setGesprekken(uit)
    }
    tel()
    return () => { leeft = false }
  }, [projects])

  const punten = useMemo(() => {
    const actief = users.filter(u => u.is_active !== false)
    const actiefIds = new Set(actief.map(u => u.id))
    const actieveProjecten = projects.filter(p => p.is_active !== false)
    const teamById = new Map(teams.map(t => [t.id, t]))
    const uit = []

    // 1. Project zonder bellers
    const zonderBellers = actieveProjecten.filter(p => {
      const teamIds = campaignTeams.filter(ct => ct.campaign_id === p.id).map(ct => ct.team_id)
      return !teamIds.some(tid => (teamById.get(tid)?.team_members || []).some(m => actiefIds.has(m.profile_id)))
    })
    if (zonderBellers.length) uit.push({
      id: 'bellers', titel: 'Project zonder bellers', namen: zonderBellers.map(p => p.name),
      doen: 'Koppel een team met mensen in de projectinstellingen, of zet het project op pauze.',
    })

    // 2. Project zonder manager
    const zonderManager = actieveProjecten.filter(p => !managerLinks.some(m => m.campaign_id === p.id && actiefIds.has(m.manager_id)))
    if (zonderManager.length) uit.push({
      id: 'manager', titel: 'Project zonder manager', namen: zonderManager.map(p => p.name),
      doen: 'Kies een manager in de projectinstellingen. Anders krijgt niemand de meldingen van dit project.',
    })

    // 3. Project waar niet gebeld wordt
    if (gesprekken) {
      const stil = actieveProjecten.filter(p => gesprekken.get(p.id) === 0)
      if (stil.length) uit.push({
        id: 'stil', titel: `Project waar ${DAGEN} dagen niet gebeld is`, namen: stil.map(p => p.name),
        doen: 'Zet het project op pauze als het stilligt. Dan staat het niet meer tussen het lopende werk.',
      })
    }

    // 4. Account actief, maar lang niets gedaan
    const grens = Date.now() - DAGEN * 86400000
    const slapend = actief.filter(u => WERK_ROLLEN.includes(u.role) && (!u.last_seen_at || new Date(u.last_seen_at).getTime() < grens))
    if (slapend.length) uit.push({
      id: 'slapend', titel: `Account actief, maar ${DAGEN} dagen niets gedaan`,
      namen: slapend.map(u => `${u.full_name || u.email} (${u.last_seen_at ? fmtGeleden(u.last_seen_at) : 'nooit'})`),
      doen: 'Zet deze accounts op non-actief in de tabel hieronder. Hun open leads komen dan terug in de lijst.',
    })

    // 5. Beller zonder project, en teams die leeg zijn of nergens aan hangen
    const zonderProject = actief.filter(u => BEL_ROLLEN.includes(u.role) && !(projectenVan.get(u.id) || []).length)
    const legeTeams = teams.filter(t => !(t.team_members || []).some(m => actiefIds.has(m.profile_id)))
    if (zonderProject.length) uit.push({
      id: 'los', titel: 'Beller zonder project', namen: zonderProject.map(u => u.full_name || u.email),
      doen: 'Zet de beller in een team (Team), of zet het account op non-actief.',
    })
    if (legeTeams.length) uit.push({
      id: 'teams', titel: 'Team zonder mensen', namen: legeTeams.map(t => t.name),
      doen: 'Vul het team in Team, of verwijder het als je het niet meer gebruikt.',
    })
    return uit
  }, [users, projects, teams, campaignTeams, managerLinks, projectenVan, gesprekken])

  const goed = punten.length === 0
  const kleur = goed ? 'var(--success)' : 'var(--warning)'

  return (
    <div className="card" style={{ padding: 0, marginBottom: 16, overflow: 'hidden' }}>
      <button type="button" onClick={wissel} aria-expanded={open}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-primary)', textAlign: 'left' }}>
        {goed ? <ShieldCheck size={18} color={kleur} /> : <AlertTriangle size={18} color={kleur} />}
        <strong style={{ fontSize: '0.92rem' }}>Controle van de inrichting</strong>
        <span style={{ fontSize: '0.8rem', color: kleur, fontWeight: 700 }}>
          {goed ? 'Alles staat goed' : `${punten.length} ${punten.length === 1 ? 'punt' : 'punten'} om na te lopen`}
        </span>
        <ChevronDown size={16} style={{ marginLeft: 'auto', color: 'var(--text-muted)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
      </button>
      {open && !goed && (
        <div style={{ borderTop: '1px solid var(--border)' }}>
          {punten.map((p, i) => (
            <div key={p.id} style={{ padding: '12px 16px', borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{p.titel} <span className="text-muted" style={{ fontWeight: 600 }}>({p.namen.length})</span></div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '6px 0' }}>
                {p.namen.map(n => (
                  <span key={n} style={{ fontSize: '0.75rem', fontWeight: 600, padding: '2px 9px', borderRadius: 999, background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}>{n}</span>
                ))}
              </div>
              <div className="text-muted" style={{ fontSize: '0.78rem' }}>{p.doen}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
