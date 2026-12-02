import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { motion } from 'framer-motion'
import {
  Users, PhoneCall, CheckCircle, Download, Clock, Filter, Calendar,
  TrendingUp, Phone, UserPlus, Layers, Upload, Zap, Euro, BarChart3, FastForward,
  BookOpen, Sparkles, KeyRound, Trash2, UserCheck
} from 'lucide-react'
import EnrichResultsModal from '../components/EnrichResultsModal'
import { getStatusDetails } from '../utils/statusUtils'
import { effectiveSeconds, isCapped } from '../utils/callTimeUtils'
import { exportToCSV } from '../utils/exportUtils'
import Header from '../components/Header'
import LoadingSpinner from '../components/LoadingSpinner'
import EmptyState from '../components/EmptyState'
import EmployeeModal from '../components/EmployeeModal'
import ResetPasswordModal from '../components/ResetPasswordModal'
import ImportLeadsModal from '../components/ImportLeadsModal'
import MoveCopyLeadsModal from '../components/MoveCopyLeadsModal'
import CampaignBriefingModal from '../components/CampaignBriefingModal'
import FlowSettingsEditor from '../components/FlowSettingsEditor'
import { useToast } from '../components/Toast'
import { maakAccount } from '../lib/accounts' // v107
import PersonSelect, { roleLabel } from '../components/PersonSelect' // v102
import PersoneelOverzicht from '../components/PersoneelOverzicht' // v155

// Seconden -> "1u 11m 22s"
function fmtDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}u ${m}m ${sec}s`
  if (m > 0) return `${m}m ${sec}s`
  return `${sec}s`
}

function fmtEuro(n) {
  return '\u20ac ' + (n || 0).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function todayStr(offsetDays = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return d.toISOString().split('T')[0]
}

function ResultBadge({ status }) {
  const d = getStatusDetails(status)
  return (
    <span style={{ background: d.bg, color: d.color, padding: '3px 10px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
      {d.label}
    </span>
  )
}

export default function Manager() {
  const { user, profile, isDemoMode } = useAuth()
  const toast = useToast()

  const [managedLists, setManagedLists] = useState([])
  const [callLogs, setCallLogs] = useState([])
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('overzicht') // 'overzicht' | 'gesprekken' | 'team'
  const [showEmployee, setShowEmployee] = useState(false)
  const [resettingUser, setResettingUser] = useState(null) // v35: wachtwoord resetten voor deze beller
  const [showImport, setShowImport] = useState(false)
  const [importMode, setImportMode] = useState('import') // v32.1: 'import' of 'enrich'
  const [rules, setRules] = useState(null) // payout_rules (standaardtarieven)
  const [granularity, setGranularity] = useState('dag') // trends: 'uur' | 'dag' | 'week' | 'maand'
  const [filterAgent, setFilterAgent] = useState('all')
  const [filterResult, setFilterResult] = useState('all')
  const [filterList, setFilterList] = useState('all')
  const [startDate, setStartDate] = useState(() => todayStr())
  const [endDate, setEndDate] = useState(() => todayStr())

  const listIdsRef = useRef([])

  const isAdmin = profile?.role === 'admin'
  // Rechten per manager (instelbaar door de admin, migration v20). Admin mag alles.
  const canManageLeads = isAdmin || !!profile?.can_manage_leads
  const canViewRates = isAdmin || !!profile?.can_view_rates
  const canManageTeam = isAdmin || profile?.can_manage_team !== false
  const canExport = isAdmin || profile?.can_export_data !== false
  const canEditFlows = isAdmin || !!profile?.can_edit_flows
  const canManageQueue = isAdmin || !!profile?.can_manage_queue // v29
  const kpiOnly = !isAdmin && !!profile?.kpi_only

  // v29: campagnes van deze manager (RLS filtert op wat hij mag zien) -
  // voor de briefing-editor en de wachtrij-instelling per project
  const [campaigns, setCampaigns] = useState([])
  const [briefingCampaign, setBriefingCampaign] = useState(null)
  async function fetchCampaigns() {
    if (isDemoMode) { setCampaigns([]); return }
    const { data } = await supabase
      .from('campaigns')
      .select('id, name, queue_mode, is_active')
      .is('deleted_at', null)
      .order('name')
    setCampaigns(data || [])
  }

  async function setQueueMode(campaign, mode) {
    const { error } = await supabase.rpc('set_campaign_queue_mode', { p_campaign_id: campaign.id, p_mode: mode })
    if (error) { toast(error.message, 'error'); return }
    setCampaigns(prev => prev.map(c => c.id === campaign.id ? { ...c, queue_mode: mode } : c))
    toast(mode === 'score'
      ? 'Wachtrij aangepast: warme leads en beslissers eerst'
      : 'Wachtrij aangepast: volgorde van import', 'success')
  }

  // v27: resultaten-overzicht (deals, afspraken, geen interesse, blacklist)
  const [resultLeads, setResultLeads] = useState([])
  const [resultFilter, setResultFilter] = useState('afspraak_gemaakt')
  const [selectedResultIds, setSelectedResultIds] = useState([]) // v39: bulk verplaatsen/kopieren
  const [showResultMoveCopy, setShowResultMoveCopy] = useState(false)
  const [confirmDeleteResultLeads, setConfirmDeleteResultLeads] = useState(false) // v49: klik-nogmaals bevestiging
  const [deletingResultLeads, setDeletingResultLeads] = useState(false)

  // ===== Projectlijsten van deze manager laden =====
  async function fetchManagedLists() {
    if (isDemoMode) { setManagedLists([]); return [] }
    try {
      let lists = []
      if (isAdmin) {
        const { data, error } = await supabase
          .from('lead_lists')
          .select('id, name, assigned_to, deleted_at, rate_per_appointment, rate_per_deal, rate_per_hour')
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
        if (error) throw error
        lists = data || []
      } else {
        // v23: koppeling loopt via campagnes (campaign_managers) + legacy
        // lijst-koppelingen; my_managed_list_ids() dekt allebei
        const { data: ids, error: idErr } = await supabase.rpc('my_managed_list_ids')
        if (idErr) throw idErr
        if (!ids || ids.length === 0) {
          lists = []
        } else {
          const { data, error } = await supabase
            .from('lead_lists')
            .select('id, name, assigned_to, deleted_at, rate_per_appointment, rate_per_deal, rate_per_hour')
            .in('id', ids)
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
          if (error) throw error
          lists = data || []
        }
      }
      setManagedLists(lists)
      listIdsRef.current = lists.map(l => l.id)
      return lists
    } catch (err) {
      console.error('Projecten laden mislukt:', err)
      setManagedLists([])
      return []
    }
  }

  async function fetchRules() {
    if (isDemoMode || !canViewRates) { setRules(null); return }
    const { data } = await supabase.from('payout_rules').select('*').limit(1)
    setRules(data?.[0] || null)
  }

  // v39: los getrokken uit de useEffect zodat we na verplaatsen/kopieren
  // handmatig kunnen verversen zonder op een dependency-wissel te wachten
  function fetchResultLeads() {
    if (isDemoMode || kpiOnly || managedLists.length === 0) { setResultLeads([]); return }
    supabase
      .from('leads')
      .select('id, name, phone, status, lead_list_id, updated_at, cancel_reason, assigned:profiles!leads_assigned_to_fkey(full_name)')
      .in('lead_list_id', managedLists.map(l => l.id))
      .in('status', ['afspraak_gemaakt', 'deal', 'bruto_deal', 'geen_interesse', 'blacklist', 'monteur_ingepland', 'wil_annuleren'])
      .is('deleted_at', null)
      .order('updated_at', { ascending: false })
      .limit(500)
      .then(({ data }) => setResultLeads(data || []))
  }

  useEffect(() => {
    fetchResultLeads()
  }, [managedLists, isDemoMode, kpiOnly])

  useEffect(() => { setConfirmDeleteResultLeads(false) }, [selectedResultIds])

  // v49: geselecteerde leads handmatig verwijderen uit de leadlijst (soft
  // delete via RPC delete_leads - zelfde autorisatiepatroon als v39
  // move_or_copy_leads).
  async function deleteSelectedResultLeads() {
    if (selectedResultIds.length === 0) return
    if (!confirmDeleteResultLeads) {
      setConfirmDeleteResultLeads(true)
      toast(`Klik nogmaals om ${selectedResultIds.length} lead(s) definitief te verwijderen`, 'info')
      return
    }
    setConfirmDeleteResultLeads(false)
    setDeletingResultLeads(true)
    try {
      const { data, error } = await supabase.rpc('delete_leads', { p_lead_ids: selectedResultIds })
      if (error) throw error
      toast(`${data ?? selectedResultIds.length} lead(s) verwijderd`, 'success')
      setSelectedResultIds([])
      fetchResultLeads()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setDeletingResultLeads(false)
    }
  }

  // v27: manager (met leadbeheer-recht) of admin zet een geen-interesse-lead
  // terug in de belwachtrij voor een nieuwe poging
  async function reactivateLead(lead) {
    const { error } = await supabase
      .from('leads')
      .update({ status: 'new', next_contact_date: null, contact_attempts: 0, assigned_to: null, updated_at: new Date().toISOString() })
      .eq('id', lead.id)
    if (error) { toast(error.message, 'error'); return }
    toast(`${lead.name} staat weer in de belwachtrij`, 'success')
    setResultLeads(prev => prev.filter(l => l.id !== lead.id))
  }

  // v38: een annulering terugzetten in de backoffice-wachtrij (status 'deal')
  // voor een nieuwe poging om de klant alsnog te behouden
  async function reactivateToBackoffice(lead) {
    const { error } = await supabase
      .from('leads')
      .update({ status: 'bruto_deal', cancel_reason: null, updated_at: new Date().toISOString() })
      .eq('id', lead.id)
    if (error) { toast(error.message, 'error'); return }
    toast(`${lead.name} staat weer in de backoffice-wachtrij`, 'success')
    setResultLeads(prev => prev.filter(l => l.id !== lead.id))
  }

  // v143: teams op mijn projecten - manager mag bellers toevoegen/verwijderen
  // (RLS: i_manage_team + team_lid_toevoegbaar, alleen rol employee)
  const [myTeams, setMyTeams] = useState([])
  const [teamPeople, setTeamPeople] = useState({}) // id -> { full_name, role }
  const [teamBusy, setTeamBusy] = useState(null)
  async function fetchMyTeams() {
    if (isDemoMode || !user?.id) { setMyTeams([]); return }
    try {
      const { data: cm } = await supabase.from('campaign_managers').select('campaign_id').eq('manager_id', user.id)
      const campIds = [...new Set((cm || []).map(r => r.campaign_id))]
      if (campIds.length === 0) { setMyTeams([]); return }
      const { data: ct } = await supabase.from('campaign_teams').select('campaign_id, team_id').in('campaign_id', campIds)
      const teamIds = [...new Set((ct || []).map(r => r.team_id))]
      if (teamIds.length === 0) { setMyTeams([]); return }
      const [{ data: t }, { data: c }] = await Promise.all([
        supabase.from('teams').select('id, name, team_members(profile_id)').in('id', teamIds).order('name'),
        supabase.from('campaigns').select('id, name').in('id', campIds).is('deleted_at', null),
      ])
      const campName = Object.fromEntries((c || []).map(x => [x.id, x.name]))
      const teams = (t || []).map(team => ({
        id: team.id,
        name: team.name,
        projects: (ct || []).filter(r => r.team_id === team.id && campName[r.campaign_id]).map(r => campName[r.campaign_id]),
        memberIds: (team.team_members || []).map(m => m.profile_id),
      })).filter(team => team.projects.length > 0)
      setMyTeams(teams)
      const ids = [...new Set(teams.flatMap(team => team.memberIds))]
      if (ids.length) {
        const { data: ppl } = await supabase.from('profiles').select('id, full_name, role').in('id', ids)
        setTeamPeople(Object.fromEntries((ppl || []).map(x => [x.id, x])))
      }
    } catch (err) {
      console.error('fetchMyTeams', err)
    }
  }

  async function addToTeam(teamId, profileId) {
    if (!profileId) return
    setTeamBusy(teamId)
    const { error } = await supabase.from('team_members').insert({ team_id: teamId, profile_id: profileId })
    setTeamBusy(null)
    if (error) { toast(error.code === '23505' ? 'Deze beller zit al in het team' : 'Toevoegen lukt niet: ' + error.message, 'error'); return }
    toast('Beller toegevoegd aan het team', 'success')
    fetchMyTeams()
  }

  async function removeFromTeam(teamId, profileId) {
    setTeamBusy(teamId)
    const { data, error } = await supabase.from('team_members').delete().eq('team_id', teamId).eq('profile_id', profileId).select('id')
    setTeamBusy(null)
    if (error || !data?.length) { toast('Verwijderen lukt niet' + (error ? ': ' + error.message : ' (geen rechten)'), 'error'); return }
    toast('Beller uit het team gehaald', 'success')
    fetchMyTeams()
  }

  async function fetchEmployees() {
    if (isDemoMode) { setEmployees([]); return }
    // v31: inactieve bellers horen niet meer in de toewijzen-lijsten
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, is_active')
      .in('role', ['employee'])
      .eq('is_active', true)
      .order('full_name')
    if (!error) setEmployees(data || [])
  }

  async function fetchCallLogs(listIds) {
    const ids = listIds ?? listIdsRef.current
    if (isDemoMode || !ids.length) { setCallLogs([]); setLoading(false); return }
    try {
      const start = new Date(`${startDate}T00:00:00`)
      const end = new Date(`${endDate}T23:59:59.999`)

      const { data, error } = await supabase
        .from('call_logs')
        .select('*, lead:leads(name, phone, status), agent:profiles!agent_id(full_name), list:lead_lists(name)')
        .in('lead_list_id', ids)
        .gte('disposed_at', start.toISOString())
        .lte('disposed_at', end.toISOString())
        .order('disposed_at', { ascending: false })
        .limit(1000)

      if (error) throw error
      setCallLogs(data || [])
    } catch (err) {
      console.error('Gesprekken laden mislukt:', err)
      setCallLogs([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    async function init() {
      setLoading(true)
      const lists = await fetchManagedLists()
      await fetchEmployees()
      await fetchRules()
      await fetchCampaigns()
      await fetchMyTeams()
      await fetchCallLogs(lists.map(l => l.id))
    }
    init()
  }, [isDemoMode, user?.id])

  useEffect(() => {
    setLoading(true)
    fetchCallLogs()
  }, [startDate, endDate])

  // Live: nieuw gesprek in één van mijn projecten -> meteen verversen
  useEffect(() => {
    if (isDemoMode) return
    const channel = supabase
      .channel('manager-call-logs')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_logs' }, payload => {
        if (payload.new?.lead_list_id && listIdsRef.current.includes(payload.new.lead_list_id)) {
          fetchCallLogs()
        }
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [isDemoMode])

  // ===== Nieuwe beller aanmaken (zelfde flow als admin) =====
  // v107: loopt via src/lib/accounts.js, zodat het account ook meteen in de
  // organisatie van de manager komt (dat ging hier eerder mis: het nieuwe
  // account bleef in "Mijn eigen omgeving" staan).
  async function handleAddEmployee(employeeData) {
    if (isDemoMode) { toast('Niet beschikbaar in demo-modus', 'error'); return }
    try {
      const { waarschuwing } = await maakAccount({
        naam: employeeData.name,
        email: employeeData.email,
        wachtwoord: employeeData.password,
        rol: 'employee'
      })
      toast(waarschuwing || 'Beller aangemaakt! Wijs hem hieronder toe aan een projectlijst.', waarschuwing ? 'error' : 'success')
      fetchEmployees()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  // v33: AI-verrijken per project (alleen met recht 'Leads beheren') -
  // werkt in blokken van 10 door de lijst (max 100), gratis website-scan
  // eerst en daarna pas AI; toont na afloop per lead wat er gevonden is.
  const [aiBusyId, setAiBusyId] = useState(null)
  const [aiConfirmId, setAiConfirmId] = useState(null)
  const [aiProgress, setAiProgress] = useState(null) // { listId, done, total }
  const [aiResults, setAiResults] = useState(null)
  async function aiEnrichList(listId) {
    if (aiConfirmId !== listId) {
      setAiConfirmId(listId)
      toast('Klik nogmaals om de leads van dit project te verrijken (gratis website-scan + AI, alleen lege velden, bron in de notities)', 'info')
      setTimeout(() => setAiConfirmId(c => (c === listId ? null : c)), 6000)
      return
    }
    setAiConfirmId(null)
    setAiBusyId(listId)
    const all = []
    try {
      const { data: listLeads, error: lErr } = await supabase
        .from('leads')
        .select('id, contact_person, email')
        .eq('lead_list_id', listId)
        .is('deleted_at', null)
        .limit(500)
      if (lErr) throw lErr
      const candidates = (listLeads || [])
        .filter(l => !(l.contact_person || '').trim() || !(l.email || '').trim())
        .slice(0, 100)
      if (!candidates.length) { toast('Alle leads in dit project hebben al een contactpersoon en e-mailadres', 'info'); return }

      for (let i = 0; i < candidates.length; i += 10) {
        setAiProgress({ listId, done: i, total: candidates.length })
        const chunk = candidates.slice(i, i + 10)
        const { data, error } = await supabase.functions.invoke('enrich-lead', {
          body: { leadIds: chunk.map(l => l.id) }
        })
        if (error) {
          let msg = error.message
          try {
            const body = await error.context?.json?.()
            if (body?.error) msg = body.error
          } catch { /* geen json */ }
          throw new Error(msg)
        }
        if (data?.error) throw new Error(data.error)
        all.push(...(data?.results || []))
      }
      setAiResults(all)
    } catch (err) {
      toast(err.message, 'error')
      if (all.length) setAiResults(all)
    } finally {
      setAiProgress(null)
      setAiBusyId(null)
    }
  }

  async function assignAgentToList(listId, agentId) {
    try {
      const { error } = await supabase
        .from('lead_lists')
        .update({ assigned_to: agentId || null })
        .eq('id', listId)
      if (error) throw error
      setManagedLists(prev => prev.map(l => l.id === listId ? { ...l, assigned_to: agentId || null } : l))
      toast(agentId ? 'Beller toegewezen aan project' : 'Toewijzing verwijderd', 'success')
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  // Tarief per project met fallback op de standaardtarieven (payout_rules)
  const rateFor = (listId) => {
    const l = managedLists.find(x => x.id === listId)
    return {
      appointment: Number(l?.rate_per_appointment ?? rules?.rate_per_appointment ?? 0),
      deal: Number(l?.rate_per_deal ?? rules?.rate_per_deal ?? 0),
      hour: Number(l?.rate_per_hour ?? rules?.rate_per_hour ?? 0)
    }
  }

  // ===== Statistieken per beller =====
  const agentStats = useMemo(() => {
    const byAgent = {}
    callLogs.forEach(log => {
      const id = log.agent_id
      if (!byAgent[id]) {
        byAgent[id] = {
          id,
          name: log.agent?.full_name || 'Onbekend',
          calls: 0, seconds: 0, deals: 0, afspraken: 0, tba: 0,
          geenInteresse: 0, geenGehoor: 0, cost: 0
        }
      }
      const a = byAgent[id]
      a.calls++
      // v24: effectieve beltijd (gemaximeerd per afboeking) is leidend
      a.seconds += effectiveSeconds(log.disposition, log.duration_seconds)
      // Statuskaart per lead (join hierboven): een teruggedraaide afboeking (bv.
      // "Terug in wachtrij" bij Manager > Resultaten) telt niet meer mee als
      // afspraak/deal zodra de lead een andere status heeft. Zie Admin.jsx fetchData.
      const nogSteedsActueel = log.lead?.status === log.disposition
      if ((log.disposition === 'deal' || log.disposition === 'bruto_deal') && nogSteedsActueel) a.deals++
      if (log.disposition === 'afspraak_gemaakt' && nogSteedsActueel) a.afspraken++
      if (log.disposition === 'terugbelafspraak') a.tba++
      if (log.disposition === 'geen_interesse') a.geenInteresse++
      if (log.disposition === 'geen_gehoor') a.geenGehoor++
      if (canViewRates) {
        const r = rateFor(log.lead_list_id)
        a.cost += ((log.disposition === 'deal' || log.disposition === 'bruto_deal') && nogSteedsActueel ? r.deal : 0)
          + (log.disposition === 'afspraak_gemaakt' && nogSteedsActueel ? r.appointment : 0)
          + (effectiveSeconds(log.disposition, log.duration_seconds) / 3600) * r.hour
      }
    })
    return Object.values(byAgent).map(a => ({
      ...a,
      avgSeconds: a.calls ? a.seconds / a.calls : 0,
      callsPerHour: a.seconds > 0 ? a.calls / (a.seconds / 3600) : 0,
      successRate: a.calls ? ((a.deals + a.afspraken) / a.calls) * 100 : 0
    })).sort((x, y) => y.calls - x.calls)
  }, [callLogs, managedLists, rules, canViewRates])

  const totals = useMemo(() => {
    const t = { calls: 0, seconds: 0, deals: 0, afspraken: 0, cost: 0 }
    agentStats.forEach(a => { t.calls += a.calls; t.seconds += a.seconds; t.deals += a.deals; t.afspraken += a.afspraken; t.cost += a.cost })
    return t
  }, [agentStats])

  // ===== Trends: resultaten per uur / dag / week / maand =====
  const trendRows = useMemo(() => {
    const buckets = {}
    const pad = (n) => String(n).padStart(2, '0')
    callLogs.forEach(log => {
      const d = new Date(log.disposed_at)
      let key, label
      if (granularity === 'uur') {
        key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}`
        label = `${d.toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit' })} ${pad(d.getHours())}:00\u2013${pad((d.getHours() + 1) % 24)}:00`
      } else if (granularity === 'dag') {
        key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
        label = d.toLocaleDateString('nl-NL', { weekday: 'short', day: '2-digit', month: '2-digit' })
      } else if (granularity === 'week') {
        const monday = new Date(d)
        monday.setDate(d.getDate() - ((d.getDay() + 6) % 7))
        key = `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`
        label = `Week van ${monday.toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit' })}`
      } else {
        key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
        label = d.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
      }
      if (!buckets[key]) buckets[key] = { key, label, calls: 0, seconds: 0, deals: 0, afspraken: 0, tba: 0 }
      const b = buckets[key]
      b.calls++
      b.seconds += effectiveSeconds(log.disposition, log.duration_seconds)
      if (log.disposition === 'deal' || log.disposition === 'bruto_deal') b.deals++
      if (log.disposition === 'afspraak_gemaakt') b.afspraken++
      if (log.disposition === 'terugbelafspraak') b.tba++
    })
    return Object.values(buckets).sort((a, b) => b.key.localeCompare(a.key))
  }, [callLogs, granularity])

  const uniqueResults = useMemo(() => {
    const r = new Set()
    callLogs.forEach(l => r.add(l.disposition))
    return [...r].sort()
  }, [callLogs])

  const filteredLogs = callLogs.filter(l =>
    (filterAgent === 'all' || l.agent_id === filterAgent) &&
    (filterResult === 'all' || l.disposition === filterResult) &&
    (filterList === 'all' || l.lead_list_id === filterList)
  )

  const handleExport = () => {
    exportToCSV(agentStats.map(a => ({
      Beller: a.name, Gesprekken: a.calls, Beltijd: fmtDuration(a.seconds),
      'Gem. per gesprek': fmtDuration(a.avgSeconds),
      'Pogingen per uur': a.callsPerHour.toFixed(1),
      Deals: a.deals, Afspraken: a.afspraken, "TBA's": a.tba,
      'Slagingspercentage': `${a.successRate.toFixed(1)}%`,
      ...(canViewRates ? { 'Kosten (EUR)': a.cost.toFixed(2) } : {})
    })), `ReachConnect_Manager_${startDate}_${endDate}`)
  }

  const setRange = (days) => {
    setStartDate(todayStr(-days))
    setEndDate(todayStr())
  }

  const totalCallsPerHour = totals.seconds > 0 ? (totals.calls / (totals.seconds / 3600)).toFixed(1) : '0.0'

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <Header />

      <main className="container">
        <div className="page-header flex justify-between items-end" style={{ flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h1>Mijn Projecten</h1>
            <p>
              {managedLists.length
                ? `Live overzicht van ${managedLists.length} project${managedLists.length === 1 ? '' : 'en'}${managedLists.length <= 3 ? `: ${managedLists.map(l => l.name).join(', ')}` : ` - o.a. ${managedLists.slice(0, 3).map(l => l.name).join(', ')}`}`
                : 'Er zijn nog geen projecten aan jou gekoppeld. Vraag de admin om je te koppelen.'}
            </p>
            <div className="flex gap-2 mt-2" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
                style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8rem' }} />
              <span className="text-muted">tot</span>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
                style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8rem' }} />
              <button className="btn btn-sm btn-outline" onClick={() => setRange(0)}>Vandaag</button>
              <button className="btn btn-sm btn-outline" onClick={() => setRange(7)}>7 dagen</button>
              <button className="btn btn-sm btn-outline" onClick={() => setRange(30)}>30 dagen</button>
            </div>
          </div>
          <div className="flex gap-2">
            {canManageLeads && !kpiOnly && (
              <>
                <button className="btn btn-primary btn-sm" onClick={() => { setImportMode('import'); setShowImport(true) }}><Upload size={16} /> Leads importeren</button>
                <button className="btn btn-primary btn-sm" onClick={() => { setImportMode('enrich'); setShowImport(true) }} title="Plak nieuwe info en die wordt bij de juiste bestaande leads gezet"><Sparkles size={16} /> Leads verrijken</button>
              </>
            )}
            {canExport && (
              <button className="btn btn-outline btn-sm" onClick={handleExport}><Download size={16} /> Export CSV</button>
            )}
            <button className="btn btn-secondary btn-sm" onClick={() => fetchCallLogs()}><TrendingUp size={16} /> Verversen</button>
          </div>
        </div>

        {/* Totalen */}
        <div className="stats-grid">
          {[
            { label: 'Gesprekken', val: totals.calls, icon: PhoneCall, color: 'var(--primary)' },
            { label: 'Effectieve beltijd', val: fmtDuration(totals.seconds), icon: Clock, color: 'var(--secondary)' },
            { label: 'Pogingen per uur (gem.)', val: totalCallsPerHour, icon: Zap, color: 'var(--info)' },
            { label: 'Afspraken + Deals', val: totals.afspraken + totals.deals, icon: CheckCircle, color: 'var(--success)' },
            ...(canViewRates ? [{ label: 'Kosten (indicatie)', val: fmtEuro(totals.cost), icon: Euro, color: 'var(--secondary)' }] : [])
          ].map((item, i) => (
            <motion.div key={i} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.08 }} className="stat-card glass-panel">
              <div className="flex justify-between items-start">
                <div>
                  <div className="number">{item.val}</div>
                  <div className="label">{item.label}</div>
                </div>
                <item.icon size={24} style={{ color: item.color, opacity: 0.25 }} />
              </div>
            </motion.div>
          ))}
        </div>

        {/* Tabs */}
        <div className="tab-bar mb-4">
          {[
            { id: 'overzicht', label: 'Statistieken per beller', icon: <Users size={15} /> },
            { id: 'trends', label: 'Trends', icon: <BarChart3 size={15} /> },
            ...(!kpiOnly ? [
              { id: 'gesprekken', label: 'Alle gesprekken', icon: <Phone size={15} /> },
              { id: 'resultaten', label: 'Resultaten', icon: <CheckCircle size={15} /> },
              { id: 'team', label: 'Team & projecten', icon: <Layers size={15} /> },
              { id: 'personeel', label: 'Personeel', icon: <UserCheck size={15} /> }
            ] : []),
            ...(canEditFlows && !kpiOnly ? [{ id: 'flows', label: 'Flows', icon: <FastForward size={15} /> }] : [])
          ].map(t => (
            <button key={t.id} onClick={() => setActiveTab(t.id)}
              className={`tab-btn ${activeTab === t.id ? 'active' : ''}`}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div style={{ padding: '80px 0', display: 'flex', justifyContent: 'center' }}><LoadingSpinner /></div>
        ) : activeTab === 'overzicht' ? (
          <div className="card">
            <div className="card-header">
              <span className="card-title"><Users size={20} /> Statistieken per beller</span>
              <span className="text-muted" style={{ fontSize: '0.8rem' }}>Pogingen per uur = gesprekken gedeeld door effectieve beltijd</span>
            </div>
            {agentStats.length === 0 ? (
              <EmptyState title="Nog geen gesprekken" message="In deze periode is er in jouw projecten niet gebeld." />
            ) : (
              <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Beller</th>
                      <th>Gesprekken</th>
                      <th>Beltijd</th>
                      <th>Gem. per gesprek</th>
                      <th>Pogingen p/u</th>
                      <th>Deals</th>
                      <th>Afspraken</th>
                      <th>TBA's</th>
                      <th>Slagings­percentage</th>
                      {canViewRates && <th>Kosten</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {agentStats.map(a => (
                      <tr key={a.id}>
                        <td><strong>{a.name}</strong></td>
                        <td>{a.calls}</td>
                        <td style={{ fontWeight: 700, color: 'var(--secondary)' }}>{fmtDuration(a.seconds)}</td>
                        <td>{fmtDuration(a.avgSeconds)}</td>
                        <td style={{ fontWeight: 800, color: 'var(--info)' }}>{a.callsPerHour.toFixed(1)}</td>
                        <td style={{ color: 'var(--success)', fontWeight: 700 }}>{a.deals}</td>
                        <td>{a.afspraken}</td>
                        <td>{a.tba}</td>
                        <td>
                          <span style={{
                            padding: '3px 10px', borderRadius: '6px', fontWeight: 800, fontSize: '0.8rem',
                            background: a.successRate >= 4 ? 'var(--success-bg)' : 'var(--danger-bg)',
                            color: a.successRate >= 4 ? 'var(--success)' : 'var(--danger)'
                          }}>
                            {a.successRate.toFixed(1)} %
                          </span>
                        </td>
                        {canViewRates && <td style={{ fontWeight: 800, color: 'var(--secondary)' }}>{fmtEuro(a.cost)}</td>}
                      </tr>
                    ))}
                    <tr style={{ background: 'rgba(59,130,246,0.12)', fontWeight: 800 }}>
                      <td>TOTAAL</td>
                      <td>{totals.calls}</td>
                      <td style={{ color: 'var(--secondary)' }}>{fmtDuration(totals.seconds)}</td>
                      <td>{fmtDuration(totals.calls ? totals.seconds / totals.calls : 0)}</td>
                      <td style={{ color: 'var(--info)' }}>{totalCallsPerHour}</td>
                      <td style={{ color: 'var(--success)' }}>{totals.deals}</td>
                      <td>{totals.afspraken}</td>
                      <td></td>
                      <td>{totals.calls ? (((totals.deals + totals.afspraken) / totals.calls) * 100).toFixed(1) : '0.0'} %</td>
                      {canViewRates && <td style={{ color: 'var(--secondary)' }}>{fmtEuro(totals.cost)}</td>}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeTab === 'trends' ? (
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
              <span className="card-title"><BarChart3 size={20} /> Trends per periode</span>
              <div className="tab-bar" style={{ padding: '4px' }}>
                {[['uur', 'Per uur'], ['dag', 'Per dag'], ['week', 'Per week'], ['maand', 'Per maand']].map(([id, label]) => (
                  <button key={id} className={`tab-btn ${granularity === id ? 'active' : ''}`}
                    style={{ padding: '6px 14px', fontSize: '0.78rem' }}
                    onClick={() => setGranularity(id)}>{label}</button>
                ))}
              </div>
            </div>
            {trendRows.length === 0 ? (
              <EmptyState title="Nog geen gesprekken" message="In deze periode is er in jouw projecten niet gebeld. Pas eventueel de datums bovenaan aan." />
            ) : (
              <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Periode</th>
                      <th>Belletjes</th>
                      <th>Beltijd</th>
                      <th>Pogingen p/u</th>
                      <th>Afspraken</th>
                      <th>Deals</th>
                      <th>TBA's</th>
                      <th style={{ width: '30%' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {trendRows.map(row => {
                      const maxCalls = Math.max(...trendRows.map(r => r.calls), 1)
                      return (
                        <tr key={row.key}>
                          <td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{row.label}</td>
                          <td style={{ fontWeight: 800 }}>{row.calls}</td>
                          <td style={{ color: 'var(--secondary)', fontWeight: 700, whiteSpace: 'nowrap' }}>{fmtDuration(row.seconds)}</td>
                          <td style={{ color: 'var(--info)', fontWeight: 800 }}>{row.seconds > 0 ? (row.calls / (row.seconds / 3600)).toFixed(1) : '-'}</td>
                          <td style={{ fontWeight: 700 }}>{row.afspraken}</td>
                          <td style={{ color: 'var(--success)', fontWeight: 700 }}>{row.deals}</td>
                          <td>{row.tba}</td>
                          <td>
                            <div style={{ background: 'var(--bg-elevated)', borderRadius: '4px', height: '8px', overflow: 'hidden' }}>
                              <div style={{ width: `${(row.calls / maxCalls) * 100}%`, height: '100%', background: 'var(--primary)', borderRadius: '4px' }} />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                <p className="text-muted" style={{ fontSize: '0.8rem', padding: '12px 16px' }}>
                  De balk toont het aantal belletjes ten opzichte van de drukste periode. Kies de periode met de datums bovenaan de pagina.
                </p>
              </div>
            )}
          </div>
        ) : activeTab === 'gesprekken' ? (
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
              <span className="card-title"><Phone size={20} /> Alle gesprekken ({filteredLogs.length})</span>
              <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                <Filter size={16} className="text-muted" />
                <PersonSelect people={agentStats} value={filterAgent} onChange={id => setFilterAgent(id)} extraOptions={[{ value: 'all', label: 'Alle bellers' }]} showEmail={false} className=""
                  style={{ padding: '6px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', minWidth: 160 }} />
                <select value={filterList} onChange={e => setFilterList(e.target.value)}
                  style={{ padding: '6px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>
                  <option value="all">Alle projecten</option>
                  {managedLists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
                <select value={filterResult} onChange={e => setFilterResult(e.target.value)}
                  style={{ padding: '6px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>
                  <option value="all">Alle resultaten</option>
                  {uniqueResults.map(r => <option key={r} value={r}>{getStatusDetails(r).label}</option>)}
                </select>
              </div>
            </div>
            {filteredLogs.length === 0 ? (
              <EmptyState title="Geen gesprekken" message="Geen gesprekken gevonden in deze periode met deze filters." />
            ) : (
              <div className="table-container" style={{ maxHeight: '600px', overflowY: 'auto' }}>
                <table className="table">
                  <thead style={{ position: 'sticky', top: 0, background: 'var(--bg-card)', zIndex: 5 }}>
                    <tr>
                      <th>Datum en tijd</th>
                      <th>Beller</th>
                      <th>Lead</th>
                      <th>Nummer</th>
                      <th>Project</th>
                      <th>Duur</th>
                      <th>Resultaat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map(log => (
                      <tr key={log.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {new Date(log.disposed_at).toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td><strong>{log.agent?.full_name || 'Onbekend'}</strong></td>
                        <td>{log.lead?.name || '- verwijderd -'}</td>
                        <td style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>{log.lead?.phone || ''}</td>
                        <td className="text-muted" style={{ fontSize: '0.85rem' }}>{log.list?.name || '-'}</td>
                        <td style={{ fontWeight: 700 }}>
                          {fmtDuration(effectiveSeconds(log.disposition, log.duration_seconds))}
                          {isCapped(log.disposition, log.duration_seconds) && (
                            <span className="text-muted" style={{ fontWeight: 400, fontSize: '0.75rem' }} title="Kloktijd lag boven het maximum voor deze afboeking; alleen de effectieve tijd telt mee voor uren en uitbetaling">
                              {' '}(klok {fmtDuration(log.duration_seconds)})
                            </span>
                          )}
                        </td>
                        <td><ResultBadge status={log.disposition} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeTab === 'resultaten' ? (
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
              <span className="card-title"><CheckCircle size={20} /> Resultaten per project</span>
              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                {[
                  { id: 'afspraak_gemaakt', label: 'Afspraken' },
                  { id: 'deal', label: 'Deals' },
                  { id: 'bruto_deal', label: 'Bruto deal' },
                  { id: 'monteur_ingepland', label: 'Monteur ingepland' },
                  { id: 'wil_annuleren', label: 'Annuleringen' },
                  { id: 'geen_interesse', label: 'Geen interesse' },
                  { id: 'blacklist', label: 'Blacklist' }
                ].map(f => {
                  const count = resultLeads.filter(l => l.status === f.id).length
                  return (
                    <button
                      key={f.id}
                      onClick={() => { setResultFilter(f.id); setSelectedResultIds([]) }}
                      className={`btn btn-sm ${resultFilter === f.id ? 'btn-primary' : 'btn-outline'}`}
                    >{f.label} ({count})</button>
                  )
                })}
              </div>
            </div>
            {canManageLeads && selectedResultIds.length > 0 && (
              <div style={{ padding: '12px 24px', background: 'var(--bg-elevated, rgba(99,102,241,0.08))', borderBottom: '1px solid var(--border-color, #262b3d)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>{selectedResultIds.length} lead(s) geselecteerd</span>
                <div className="flex gap-2">
                  <button className="btn btn-sm btn-primary" onClick={() => setShowResultMoveCopy(true)}>
                    Verplaatsen / kopieren naar andere lijst
                  </button>
                  <button
                    className="btn btn-sm btn-outline text-error hover:bg-error/10"
                    onClick={deleteSelectedResultLeads}
                    disabled={deletingResultLeads}
                    title="Verwijdert de geselecteerde leads (soft delete, direct onzichtbaar overal)"
                  >
                    <Trash2 size={14} /> {confirmDeleteResultLeads ? 'Zeker weten? Klik nogmaals' : 'Verwijderen'}
                  </button>
                  <button className="btn btn-sm btn-outline" onClick={() => { setSelectedResultIds([]); setConfirmDeleteResultLeads(false) }}>Selectie wissen</button>
                </div>
              </div>
            )}
            {resultLeads.filter(l => l.status === resultFilter).length === 0 ? (
              <p className="text-muted" style={{ padding: '24px' }}>Nog niets met deze status in jouw projecten.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      {canManageLeads && (
                        <th style={{ width: '32px' }}>
                          <input
                            type="checkbox"
                            checked={resultLeads.filter(l => l.status === resultFilter).length > 0 && selectedResultIds.length === resultLeads.filter(l => l.status === resultFilter).length}
                            onChange={e => setSelectedResultIds(e.target.checked ? resultLeads.filter(l => l.status === resultFilter).map(l => l.id) : [])}
                            style={{ width: '15px', height: '15px' }}
                            title="Alles selecteren"
                          />
                        </th>
                      )}
                      <th>Lead</th>
                      <th>Telefoon</th>
                      <th>Project / lijst</th>
                      <th>Beller</th>
                      {resultFilter === 'wil_annuleren' && <th>Reden</th>}
                      <th>Laatst bijgewerkt</th>
                      {(resultFilter === 'geen_interesse' || resultFilter === 'wil_annuleren') && canManageLeads && <th></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {resultLeads.filter(l => l.status === resultFilter).map(lead => (
                      <tr key={lead.id}>
                        {canManageLeads && (
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedResultIds.includes(lead.id)}
                              onChange={e => setSelectedResultIds(prev => e.target.checked ? [...prev, lead.id] : prev.filter(id => id !== lead.id))}
                              style={{ width: '15px', height: '15px' }}
                            />
                          </td>
                        )}
                        <td><strong>{lead.name}</strong></td>
                        <td style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>{lead.phone}</td>
                        <td className="text-muted" style={{ fontSize: '0.85rem' }}>{managedLists.find(l => l.id === lead.lead_list_id)?.name || '-'}</td>
                        <td>{lead.assigned?.full_name || '-'}</td>
                        {resultFilter === 'wil_annuleren' && <td style={{ fontSize: '0.85rem' }}>{lead.cancel_reason || '-'}</td>}
                        <td style={{ whiteSpace: 'nowrap', fontSize: '0.85rem' }}>
                          {new Date(lead.updated_at).toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </td>
                        {resultFilter === 'geen_interesse' && canManageLeads && (
                          <td>
                            <button className="btn btn-sm btn-outline" onClick={() => reactivateLead(lead)} title="Zet deze lead terug in de belwachtrij voor een nieuwe poging">
                              Opnieuw bellen
                            </button>
                          </td>
                        )}
                        {resultFilter === 'wil_annuleren' && canManageLeads && (
                          <td>
                            <button className="btn btn-sm btn-outline" onClick={() => reactivateToBackoffice(lead)} title="Zet deze sale terug in de backoffice-wachtrij voor een nieuwe poging">
                              Terug naar backoffice
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {resultFilter === 'geen_interesse' && !canManageLeads && (
              <p className="text-muted" style={{ padding: '0 24px 16px', fontSize: '0.8rem' }}>
                Terugzetten in de wachtrij vereist het recht "Leads beheren" - vraag de admin.
              </p>
            )}
          </div>
        ) : activeTab === 'personeel' ? (
          <PersoneelOverzicht canEarnings={isAdmin} isManager={!isAdmin} canDeactivate />
        ) : activeTab === 'flows' ? (
          <FlowSettingsEditor />
        ) : (
          <>
          {campaigns.length > 0 && (
            <div className="card mb-4">
              <div className="card-header">
                <span className="card-title"><BookOpen size={20} /> Briefing & wachtrij per project</span>
                <span className="text-muted" style={{ fontSize: '0.8rem' }}>De briefing ziet de beller als tabs in het belscherm</span>
              </div>
              <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Briefing</th>
                      <th>Wachtrij-volgorde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.map(c => (
                      <tr key={c.id} style={c.is_active === false ? { opacity: 0.55 } : undefined}>
                        <td><strong>{c.name}</strong>{c.is_active === false && <span className="text-muted" style={{ fontSize: '0.75rem' }}> (gepauzeerd)</span>}</td>
                        <td>
                          <button className="btn btn-outline btn-sm" onClick={() => setBriefingCampaign(c)}>
                            <BookOpen size={14} /> Belscript & projectinfo
                          </button>
                        </td>
                        <td>
                          {canManageQueue ? (
                            <select
                              value={c.queue_mode || 'fifo'}
                              onChange={e => setQueueMode(c, e.target.value)}
                              style={{ padding: '8px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
                            >
                              <option value="fifo">Volgorde van import</option>
                              <option value="score">Beste leads eerst (warm + beslisser)</option>
                            </select>
                          ) : (
                            <span className="text-muted" style={{ fontSize: '0.85rem' }}>
                              {(c.queue_mode || 'fifo') === 'score' ? 'Beste leads eerst' : 'Volgorde van import'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {canManageTeam && myTeams.length > 0 && (
            <div className="card" style={{ marginBottom: '16px' }}>
              <div className="card-header">
                <span className="card-title"><Users size={20} /> Teams op mijn projecten</span>
              </div>
              <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {myTeams.map(team => {
                  const candidates = employees.filter(e => !team.memberIds.includes(e.id))
                  const members = team.memberIds
                    .map(id => ({ id, ...(teamPeople[id] || {}) }))
                    .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''))
                  return (
                    <div key={team.id} style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '12px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '8px', marginBottom: '8px' }}>
                        <strong>{team.name}</strong>
                        <span className="text-muted" style={{ fontSize: '0.8rem' }}>Project: {team.projects.join(', ')} · {members.length} {members.length === 1 ? 'lid' : 'leden'}</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                        {members.length === 0 && <span className="text-muted" style={{ fontSize: '0.85rem' }}>Nog niemand in dit team</span>}
                        {members.map(m => {
                          const removable = m.role === 'employee'
                          return (
                            <span key={m.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', borderRadius: '999px', background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: '0.85rem' }}>
                              {m.full_name || 'Onbekend'}
                              {m.role && m.role !== 'employee' && <span className="text-muted" style={{ fontSize: '0.75rem' }}>({roleLabel(m.role)})</span>}
                              {removable && (
                                <button type="button" title="Uit dit team halen" disabled={teamBusy === team.id}
                                  onClick={() => removeFromTeam(team.id, m.id)}
                                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'inline-flex' }}>
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </span>
                          )
                        })}
                      </div>
                      <div style={{ maxWidth: '360px' }}>
                        <PersonSelect
                          people={candidates}
                          value=""
                          onChange={id => addToTeam(team.id, id)}
                          placeholder="+ Beller toevoegen aan dit team"
                          disabled={teamBusy === team.id || candidates.length === 0}
                          className=""
                          style={{ padding: '8px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', width: '100%' }} />
                      </div>
                    </div>
                  )
                })}
                <p className="text-muted" style={{ fontSize: '0.8rem', margin: 0 }}>
                  Een beller die je hier toevoegt, kan meteen bellen in de projecten van dat team.
                </p>
              </div>
            </div>
          )}
          <div className="card">
            <div className="card-header">
              <span className="card-title"><Layers size={20} /> Mijn projecten & bellers</span>
              {canManageTeam && (
                <button className="btn btn-primary btn-sm" onClick={() => setShowEmployee(true)}><UserPlus size={16} /> Nieuwe beller</button>
              )}
            </div>
            {managedLists.length === 0 ? (
              <EmptyState title="Geen projecten" message="Er zijn nog geen projecten aan jou gekoppeld. Vraag de admin om je aan een project te koppelen." />
            ) : (
              <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Project (leadlijst)</th>
                      <th>Toegewezen beller</th>
                      {canViewRates && <th>Tarieven</th>}
                      {canManageTeam && <th style={{ width: '260px' }}>Beller toewijzen</th>}
                      {canManageLeads && <th style={{ width: '150px' }}>Verrijken</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {managedLists.map(list => {
                      const assigned = employees.find(e => e.id === list.assigned_to)
                      return (
                        <tr key={list.id}>
                          <td><strong>{list.name}</strong></td>
                          <td>
                            {assigned ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontWeight: 700 }}>{assigned.full_name}</span>
                                {canManageTeam && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline"
                                    style={{ padding: '4px 8px' }}
                                    onClick={() => setResettingUser(assigned)}
                                    title="Wachtwoord van deze beller resetten"
                                  >
                                    <KeyRound size={13}/>
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted">Niet toegewezen</span>
                            )}
                          </td>
                          {canViewRates && (() => {
                            const r = rateFor(list.id)
                            return (
                              <td style={{ whiteSpace: 'nowrap', fontSize: '0.82rem' }}>
                                <span style={{ fontWeight: 700 }}>{fmtEuro(r.appointment)}</span><span className="text-muted"> /afspraak</span><br />
                                <span style={{ fontWeight: 700 }}>{fmtEuro(r.deal)}</span><span className="text-muted"> /deal</span>
                                {r.hour > 0 && <><br /><span style={{ fontWeight: 700 }}>{fmtEuro(r.hour)}</span><span className="text-muted"> /uur beltijd</span></>}
                              </td>
                            )
                          })()}
                          {canManageTeam && (
                            <td>
                              <PersonSelect
                                people={employees}
                                value={list.assigned_to || ''}
                                onChange={id => assignAgentToList(list.id, id || null)}
                                emptyLabel="- Geen beller -"
                                className=""
                                style={{ padding: '8px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', width: '100%' }} />
                            </td>
                          )}
                          {canManageLeads && (
                            <td>
                              <button
                                className={`btn btn-sm ${aiConfirmId === list.id ? 'btn-primary' : 'btn-outline'}`}
                                disabled={aiBusyId === list.id}
                                onClick={() => aiEnrichList(list.id)}
                                title="Gratis website-scan + AI: contactpersoon, functie, e-mail, branche. Alleen lege velden worden gevuld."
                                style={{ whiteSpace: 'nowrap' }}
                              >
                                <Sparkles size={14} /> {aiBusyId === list.id
                                  ? (aiProgress?.listId === list.id ? `Bezig ${aiProgress.done}/${aiProgress.total}` : 'Bezig...')
                                  : aiConfirmId === list.id ? 'Bevestig' : 'Verrijken'}
                              </button>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                <p className="text-muted" style={{ fontSize: '0.8rem', padding: '12px 16px' }}>
                  Een nieuwe beller verschijnt in de lijst zodra het account is aangemaakt. Wijs hem daarna toe aan een projectlijst - pas dan ziet hij de leads en kan hij bellen.
                </p>
              </div>
            )}
          </div>
          </>
        )}
      </main>

      <EmployeeModal isOpen={showEmployee} onClose={() => setShowEmployee(false)} onAdd={handleAddEmployee} fixedRole="employee" title="Nieuwe Beller" />
      <ResetPasswordModal isOpen={!!resettingUser} onClose={() => setResettingUser(null)} targetUser={resettingUser} />
      <ImportLeadsModal isOpen={showImport} initialMode={importMode} onClose={() => setShowImport(false)} onImported={() => fetchCallLogs()} />
      {/* v39: geselecteerde resultaten-leads handmatig verplaatsen/kopieren naar een andere lijst */}
      <MoveCopyLeadsModal
        isOpen={showResultMoveCopy}
        onClose={() => setShowResultMoveCopy(false)}
        leadIds={selectedResultIds}
        targetLists={managedLists.map(l => ({ id: l.id, name: l.name, groupLabel: campaigns.find(c => c.id === l.campaign_id)?.name }))}
        campaigns={campaigns}
        onDone={() => { setSelectedResultIds([]); fetchResultLeads() }}
      />
      {aiResults && <EnrichResultsModal results={aiResults} onClose={() => setAiResults(null)} />}
      <CampaignBriefingModal isOpen={!!briefingCampaign} campaign={briefingCampaign} onClose={() => setBriefingCampaign(null)} />
    </motion.div>
  )
}
