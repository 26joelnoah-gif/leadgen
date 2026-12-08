// v172: pagina Terugbellen. Twee tabbladen:
//  - Van mij: je eigen terugbelafspraken (ook als ze te laat zijn).
//  - Openbaar: terugbelafspraken die vrij zijn (van niemand) of meer dan 24 uur
//    te laat. Die mag iedereen in het project bellen, ook een beller.
// Alles is per project te filteren; "Openbaar" staat gegroepeerd per project.
// De pagina haalt zelf de terugbelafspraken op (niet via useLeads): de RLS van
// leads bepaalt wat je ziet (eigen leads + leads in de lijsten van je team).
// v174: admin en manager hebben een derde tabblad "Te laat": afspraken die niet
// zijn nagekomen. Met "Terug in de lijst" (RPC terugbel_terug_in_lijst) wordt
// de afspraak van niemand en krijgt hij voorrang in de belwachtrij van
// projecten met "beste leads eerst".
// Bellen gaat via claim_lead, net als op het bord: een afspraak van een collega
// neem je bewust over (2 klikken) en dan krijgen jullie allebei een melding.
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Phone, Clock, Search, FolderOpen, AlertTriangle, Undo2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../components/Toast'
import { formatDateTime } from '../utils/dateUtils'
import { relativeDue, isOpenbareTba, isTeLaat } from '../lib/followUps'
import LoadingSpinner from '../components/LoadingSpinner'
import EmptyState from '../components/EmptyState'
import Header from '../components/Header'

const PAGE = 1000
const POLL_MS = 60000
const GEEN_PROJECT = 'geen'
const KOLOMMEN = 'id, name, phone, city, status, next_contact_date, assigned_to, locked_by, voorrang_op, lead_list_id, lead_lists(name, campaign_id, campaigns(id, name, type))'

function projectVan(lead) {
  const c = lead.lead_lists?.campaigns
  return c?.id ? { id: c.id, name: c.name || 'Project' } : { id: GEEN_PROJECT, name: 'Zonder project' }
}

export default function TBAs() {
  const { user, profile, isWorking, toggleWorkingMode, isDemoMode } = useAuth()
  // v174: de echte rol telt (niet de werkmodus); de RPC controleert het zelf ook
  const magTerugzetten = profile?.role === 'admin' || profile?.role === 'manager'
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [leads, setLeads] = useState([])
  const [namen, setNamen] = useState({})
  const [loading, setLoading] = useState(true)
  const [fout, setFout] = useState(null)
  const [zoek, setZoek] = useState('')
  const [bezig, setBezig] = useState(null)
  const [bevestig, setBevestig] = useState(null)
  const [terugBezig, setTerugBezig] = useState(null)
  const [allesBevestig, setAllesBevestig] = useState(false)
  const allesTimer = useRef(null)
  const [nu, setNu] = useState(Date.now())
  const bevestigTimer = useRef(null)
  const tabGekozen = useRef(!!params.get('tab'))

  const tabParam = params.get('tab')
  const tab = tabParam === 'openbaar' ? 'openbaar' : (tabParam === 'telaat' && magTerugzetten) ? 'telaat' : 'mijn'
  const projectId = params.get('project') || 'alle'
  const zet = useCallback((naam, waarde) => {
    setParams(prev => {
      const p = new URLSearchParams(prev)
      if (waarde) p.set(naam, waarde); else p.delete(naam)
      return p
    }, { replace: true })
  }, [setParams])

  const load = useCallback(async () => {
    if (!user?.id) return
    if (isDemoMode) { setLeads([]); setLoading(false); return }
    try {
      const all = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from('leads')
          .select(KOLOMMEN)
          .eq('status', 'terugbelafspraak')
          .is('deleted_at', null)
          .order('next_contact_date', { ascending: true, nullsFirst: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) throw error
        all.push(...(data || []))
        if (!data || data.length < PAGE) break
      }
      setLeads(all)
      setNu(Date.now())
      setFout(null)
      const ids = [...new Set(all.map(l => l.assigned_to).filter(id => id && id !== user.id))]
      if (ids.length) {
        const { data: profs } = await supabase.from('profiles').select('id, full_name').in('id', ids)
        const byId = {}
        ;(profs || []).forEach(p => { byId[p.id] = p.full_name })
        setNamen(byId)
      } else {
        setNamen({})
      }
    } catch (err) {
      // Bij een laadfout blijven de oude afspraken staan
      console.error('Terugbelafspraken laden mislukt:', err)
      setFout(err.message || 'Laden mislukt')
    } finally {
      setLoading(false)
    }
  }, [user?.id, isDemoMode])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (!user?.id) return
    const t = setInterval(() => { if (!document.hidden) load() }, POLL_MS)
    const opFocus = () => load()
    window.addEventListener('focus', opFocus)
    return () => { clearInterval(t); window.removeEventListener('focus', opFocus) }
  }, [user?.id, load])
  // Na het bellen meteen opnieuw kijken: de lead heeft dan een nieuwe status
  useEffect(() => { if (!isWorking) load() }, [isWorking]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { clearTimeout(bevestigTimer.current); clearTimeout(allesTimer.current) }, [])

  const mijn = useMemo(() => leads.filter(l => l.assigned_to === user?.id), [leads, user?.id])
  const openbaar = useMemo(() => leads.filter(l => isOpenbareTba(l, nu)), [leads, nu])
  // v174: niet nagekomen = het moment is voorbij en hij is nog niet teruggezet
  const teLaatLijst = useMemo(() => leads.filter(l => isTeLaat(l, nu) && !l.voorrang_op), [leads, nu])

  // Heb je zelf niets staan maar ligt er wel openbaar werk? Dan meteen daarheen.
  useEffect(() => {
    if (loading || tabGekozen.current) return
    tabGekozen.current = true
    if (mijn.length === 0 && openbaar.length > 0) zet('tab', 'openbaar')
  }, [loading, mijn.length, openbaar.length, zet])

  const bron = tab === 'openbaar' ? openbaar : tab === 'telaat' ? teLaatLijst : mijn

  // Projecten met hun aantal, voor de filterknoppen
  const projecten = useMemo(() => {
    const map = new Map()
    bron.forEach(l => {
      const p = projectVan(l)
      const rij = map.get(p.id) || { ...p, aantal: 0 }
      rij.aantal += 1
      map.set(p.id, rij)
    })
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'))
  }, [bron])

  const actiefProject = projectId !== 'alle' && projecten.some(p => p.id === projectId) ? projectId : 'alle'

  const zichtbaar = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    return bron.filter(l => {
      if (actiefProject !== 'alle' && projectVan(l).id !== actiefProject) return false
      if (!q) return true
      return (l.name || '').toLowerCase().includes(q) || (l.phone || '').includes(q) || (l.city || '').toLowerCase().includes(q)
    })
  }, [bron, actiefProject, zoek])

  // Per project een blok (zelfde volgorde als de filterknoppen)
  const groepen = useMemo(() => {
    const map = new Map()
    zichtbaar.forEach(l => {
      const p = projectVan(l)
      if (!map.has(p.id)) map.set(p.id, { ...p, leads: [] })
      map.get(p.id).leads.push(l)
    })
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'))
  }, [zichtbaar])

  function vanWie(lead) {
    if (!lead.assigned_to) return { tekst: 'Vrij', soort: 'vrij' }
    if (lead.assigned_to === user?.id) return { tekst: 'Van jou', soort: 'mij' }
    return { tekst: `Van ${namen[lead.assigned_to] || 'een collega'}`, soort: 'collega' }
  }

  async function belNu(lead) {
    if (isWorking || bezig) return
    const vanCollega = !!lead.assigned_to && lead.assigned_to !== user.id
    // Afspraak van een collega: eerst bevestigen (tweede klik binnen 5 seconden)
    if (vanCollega && bevestig !== lead.id) {
      setBevestig(lead.id)
      clearTimeout(bevestigTimer.current)
      bevestigTimer.current = setTimeout(() => setBevestig(null), 5000)
      return
    }
    clearTimeout(bevestigTimer.current)
    setBezig(lead.id)
    const { data, error } = await supabase.rpc('claim_lead', { p_lead_id: lead.id, p_force: vanCollega })
    setBezig(null)
    setBevestig(null)
    const row = Array.isArray(data) ? data[0] : data
    if (error || !row) {
      toast('Deze lead is nu bij een collega in behandeling', 'error')
      load()
      return
    }
    toggleWorkingMode(row)
  }

  // v174: terugbelafspraken terug in de lijst zetten (alleen admin/manager)
  async function zetTerug(lijst, sleutel) {
    if (terugBezig || !lijst.length) return
    setTerugBezig(sleutel)
    let gedaan = 0
    let foutTekst = null
    for (let i = 0; i < lijst.length; i += 500) {
      const { data, error } = await supabase.rpc('terugbel_terug_in_lijst', { p_leads: lijst.slice(i, i + 500).map(l => l.id) })
      if (error) { foutTekst = error.message; break }
      gedaan += Number(data) || 0
    }
    setTerugBezig(null)
    setAllesBevestig(false)
    if (foutTekst) toast(`Terugzetten mislukt: ${foutTekst}`, 'error')
    else if (gedaan === 0) toast('Niets teruggezet. Een collega belt deze lead nu, of het is niet jouw project.', 'error')
    else toast(gedaan === 1 ? '1 terugbelafspraak staat terug in de lijst' : `${gedaan} terugbelafspraken staan terug in de lijst`, 'success')
    load()
  }

  function klikAllesTerug() {
    if (!allesBevestig) {
      setAllesBevestig(true)
      clearTimeout(allesTimer.current)
      allesTimer.current = setTimeout(() => setAllesBevestig(false), 5000)
      return
    }
    clearTimeout(allesTimer.current)
    zetTerug(zichtbaar, 'alles')
  }

  if (loading) return <LoadingSpinner size="large" />

  const toonKoppen = actiefProject === 'alle' && groepen.length > 1

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="tb-page">
      <Header />

      <main className="container">
        <div className="page-header">
          <h1>Terugbellen</h1>
          <p>
            Je eigen terugbelafspraken zijn van jou. Is een afspraak vrij of meer dan 24 uur te laat?
            Dan is hij openbaar: iedereen in het project mag hem bellen.
            {magTerugzetten && ' Onder "Te laat" zet je afspraken die niet zijn nagekomen terug in de lijst.'}
          </p>
        </div>

        <div className="tb-balk">
          <div className="lb-seg" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'mijn'} className={tab === 'mijn' ? 'is-active' : ''} onClick={() => zet('tab', null)}>
              Van mij ({mijn.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'openbaar'} className={tab === 'openbaar' ? 'is-active' : ''} onClick={() => zet('tab', 'openbaar')}>
              Openbaar ({openbaar.length})
            </button>
            {magTerugzetten && (
              <button type="button" role="tab" aria-selected={tab === 'telaat'} className={tab === 'telaat' ? 'is-active' : ''} onClick={() => zet('tab', 'telaat')}>
                Te laat ({teLaatLijst.length})
              </button>
            )}
          </div>
          <div className="tb-zoek">
            <Search size={16} />
            <input
              type="text"
              className="form-control"
              placeholder="Zoek op naam, nummer of plaats"
              value={zoek}
              onChange={e => setZoek(e.target.value)}
            />
          </div>
        </div>

        {projecten.length > 1 && (
          <div className="lb-pills tb-projecten">
            <button type="button" className={`lb-pill ${actiefProject === 'alle' ? 'is-active' : ''}`} onClick={() => zet('project', null)}>
              Alle projecten ({bron.length})
            </button>
            {projecten.map(p => (
              <button key={p.id} type="button" className={`lb-pill ${actiefProject === p.id ? 'is-active' : ''}`} onClick={() => zet('project', p.id)}>
                {p.name} ({p.aantal})
              </button>
            ))}
          </div>
        )}

        {tab === 'telaat' && zichtbaar.length > 0 && (
          <div className="tb-terug-balk">
            <p>
              Deze terugbelafspraken zijn niet nagekomen. Zet je ze terug in de lijst, dan zijn ze van niemand
              en krijgen de bellers ze in de wachtrij. In een project met "beste leads eerst" komen ze als eerste.
            </p>
            <button type="button" className={`btn ${allesBevestig ? 'btn-secondary' : 'btn-outline'}`} onClick={klikAllesTerug} disabled={!!terugBezig}>
              <Undo2 size={16} />
              {terugBezig === 'alles' ? 'Bezig...' : allesBevestig ? `Klik nog een keer: ${zichtbaar.length} terugzetten` : `Alle ${zichtbaar.length} terug in de lijst`}
            </button>
          </div>
        )}

        {fout && (
          <div className="tb-fout"><AlertTriangle size={16} /> Laden mislukt: {fout}</div>
        )}

        {zichtbaar.length === 0 ? (
          <EmptyState
            icon="calendar"
            title={tab === 'openbaar' ? 'Geen openbare terugbelafspraken' : tab === 'telaat' ? 'Geen terugbelafspraken te laat' : 'Geen terugbelafspraken'}
            message={zoek
              ? 'Niets gevonden met deze zoekterm.'
              : tab === 'openbaar'
                ? 'Alle terugbelafspraken hebben een eigenaar en zijn op tijd.'
                : tab === 'telaat'
                ? 'Alles is op tijd gebeld of staat al terug in de lijst.'
                : 'Je hebt nu geen terugbelafspraken staan.'}
          />
        ) : (
          groepen.map(g => (
            <section key={g.id} className="tb-groep">
              {(toonKoppen || projecten.length === 1) && (
                <h2 className="tb-groep-kop"><FolderOpen size={16} /> {g.name} <span>{g.leads.length}</span></h2>
              )}
              <div className="tb-lijst">
                {g.leads.map(lead => {
                  const wie = vanWie(lead)
                  const teLaat = lead.next_contact_date && new Date(lead.next_contact_date).getTime() < nu
                  const vraagt = bevestig === lead.id
                  return (
                    <div key={lead.id} className={`tb-kaart card ${teLaat ? 'is-telaat' : ''}`}>
                      <div className="tb-tijd">
                        <Clock size={14} />
                        <div>
                          <strong>{lead.next_contact_date ? formatDateTime(lead.next_contact_date) : 'Zodra mogelijk'}</strong>
                          {lead.next_contact_date && <span>{relativeDue(lead.next_contact_date, new Date(nu))}</span>}
                        </div>
                      </div>
                      <div className="tb-info">
                        <h3>{lead.name || 'Lead zonder naam'}</h3>
                        <div className="tb-meta">
                          {lead.phone && <a href={`tel:${lead.phone}`}><Phone size={13} /> {lead.phone}</a>}
                          {lead.city && <span>{lead.city}</span>}
                          {lead.lead_lists?.name && <span>Lijst: {lead.lead_lists.name}</span>}
                          {tab !== 'mijn' && <span className={`tb-chip is-${wie.soort}`}>{wie.tekst}</span>}
                          {lead.voorrang_op && !lead.assigned_to && <span className="tb-chip is-voorrang">Voorrang</span>}
                        </div>
                      </div>
                      {tab === 'telaat' && (
                        <button
                          type="button"
                          className="btn btn-outline tb-terug"
                          onClick={() => zetTerug([lead], lead.id)}
                          disabled={!!terugBezig}
                        >
                          <Undo2 size={16} />
                          {terugBezig === lead.id ? 'Bezig...' : 'Terug in de lijst'}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn ${vraagt ? 'btn-secondary' : 'btn-success'} tb-bel`}
                        onClick={() => belNu(lead)}
                        disabled={isWorking || bezig === lead.id}
                      >
                        <Phone size={16} />
                        {bezig === lead.id ? 'Bezig...' : vraagt ? `Klik nog een keer: overnemen van ${namen[lead.assigned_to] || 'collega'}` : 'Bel nu'}
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          ))
        )}
      </main>
    </motion.div>
  )
}
