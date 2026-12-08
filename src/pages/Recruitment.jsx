import { useState, useMemo, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Navigate, Link, useSearchParams } from 'react-router-dom'
import {
  Plus, Phone, Search, X, UserPlus, Users, Clock, RefreshCw, ExternalLink,
  LayoutGrid, List as ListIcon, Download, Upload, AlertTriangle, Filter, Tag,
  CalendarDays, ChevronLeft, ChevronRight, Gift, UserCog, MapPin
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useLeads } from '../hooks/useLeads'
import { useLeadLists } from '../hooks/useLeadLists'
import { useLeadSources } from '../hooks/useLeadSources'
import { SourceSelect, ManageSourcesModal } from '../components/LeadSources'
import ReferralOverview from '../components/ReferralOverview'
import { supabase } from '../lib/supabase'
import { getStatusDetails } from '../utils/statusUtils'
import { formatDateTime, formatTime } from '../utils/dateUtils'
import { exportToCSV } from '../utils/exportUtils'
import { parseApplicantCSV, normalizePhoneForDedup } from '../utils/importUtils'
import Header from '../components/Header'
import LoadingSpinner from '../components/LoadingSpinner'
import EmptyState from '../components/EmptyState'
import { useToast } from '../components/Toast'
import PersonSelect from '../components/PersonSelect' // v102
import { logBoardAction } from '../lib/boardLog' // v103
import EmployeeModal from '../components/EmployeeModal' // v107
import { maakAccount, magAccountsAanmaken, rollenVoorMaker, magFunctiesWijzigen } from '../lib/accounts' // v107, v125
import AccountFuncties from '../components/AccountFuncties' // v125
import Plaatsingen from '../components/Plaatsingen' // v153

// v36: recruiter-thuisbasis. Een sollicitant is gewoon een lead in het
// (automatisch aangemaakte) recruitment-project van deze recruiter -
// zelfde belwachtrij/TBA/call_logs-infrastructuur als sales, alleen
// hier verpakt met sollicitant-taal, een kanban-bord, beheerde bronnen
// (v56: tabel lead_sources - aanmaken/hernoemen/verwijderen + filter met
// aantallen) en een eigen import/export.
const EMPTY_FORM = { name: '', phone: '', email: '', function: '', lead_source: '', notes: '', cv_link: '', appointment_at: '', referred_by: '' }

// Kanban-kolommen. dropStatus = status die gezet wordt als je een kaart hier
// op laat vallen; needsDate = vraagt eerst om een datum: het terugbelmoment
// (TBA -> next_contact_date) of het gesprek zelf (v57 -> appointment_at).
const BOARD_COLUMNS = [
  { id: 'new', label: 'Nieuw', statuses: ['new'], dropStatus: 'new', color: 'var(--info)' },
  { id: 'followup', label: 'Opvolgen', statuses: ['later_bellen', 'geen_gehoor', 'mailbox', 'onjuiste_timing'], dropStatus: 'later_bellen', color: 'var(--warning)' },
  { id: 'tba', label: 'TBA', statuses: ['terugbelafspraak'], dropStatus: 'terugbelafspraak', color: 'var(--secondary)', needsDate: true, dateField: 'next_contact_date', dateTitle: 'Terugbelmoment', dateLabel: 'Wanneer terugbellen?', dateButton: 'TBA instellen' },
  { id: 'interview', label: 'Gesprek gepland', statuses: ['afspraak_gemaakt'], dropStatus: 'afspraak_gemaakt', color: 'var(--primary)', needsDate: true, dateField: 'appointment_at', dateTitle: 'Gesprek inplannen', dateLabel: 'Wanneer is het gesprek?', dateButton: 'Gesprek inplannen' },
  { id: 'hired', label: 'Aangenomen', statuses: ['deal'], dropStatus: 'deal', color: 'var(--success)' },
  // v107: sollicitanten die vanuit huis willen werken. Eigen kolom zodat ze
  // niet tussen de kantoor-sollicitanten verdwijnen; sleep ze hierheen of
  // boek af met de knop "Wil remote werken" in het belscherm.
  { id: 'remote', label: 'Remote', statuses: ['remote_thuis'], dropStatus: 'remote_thuis', color: 'var(--secondary)' },
  { id: 'cold', label: 'Koud', statuses: ['cold'], dropStatus: 'cold', color: 'var(--text-muted)' },
  { id: 'rejected', label: 'Afgewezen', statuses: ['geen_interesse', 'verkeerd_nummer', 'blacklist'], dropStatus: 'geen_interesse', color: 'var(--danger)' }
]

function defaultTbaDateTimeLocal() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(10, 0, 0, 0)
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

// ISO (UTC) -> waarde voor een <input type="datetime-local"> in lokale tijd
function toLocalInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d)) return ''
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

// v57: agenda-helpers (weekweergave, maandag t/m zondag)
function startOfWeek(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const day = (d.getDay() + 6) % 7 // ma = 0
  d.setDate(d.getDate() - day)
  return d
}
function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}
function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}
const DAY_NAMES = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
// Statussen waarbij een ooit geplande gespreksdatum niet meer in de agenda hoort
const AGENDA_HIDDEN_STATUSES = ['geen_interesse', 'verkeerd_nummer', 'blacklist', 'cold']

export default function Recruitment() {
  const { user, profile, toggleWorkingMode, startWorkingWithList, logCall } = useAuth()
  const { leads, loading: leadsLoading, fetchLeads, updateLeadStatus, logActivity } = useLeads()
  const { leadLists, loading: listsLoading } = useLeadLists()
  const toast = useToast()

  // v57: 'agenda' is de derde weergave; via ?view=agenda direct te openen
  // (nav-link "Agenda" in de header).
  const [searchParams] = useSearchParams()
  // v58: 'referrals' is de vierde weergave (?view=referrals, nav-link "Referrals").
  // v125: 'accounts' is de vijfde weergave (?view=accounts): planning-accounts
  // een functie geven. Alleen voor wie accounts mag aanmaken.
  // v153: 'plaatsingen' (?view=plaatsingen): wie werkt waar.
  const VIEW_PARAMS = ['agenda', 'referrals', 'accounts', 'plaatsingen']
  const initialView = VIEW_PARAMS.includes(searchParams.get('view')) ? searchParams.get('view') : 'board'
  const [view, setView] = useState(initialView) // 'board' | 'list' | 'agenda' | 'referrals' | 'accounts'
  useEffect(() => {
    const v = searchParams.get('view')
    if (VIEW_PARAMS.includes(v)) setView(v)
  }, [searchParams])
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [showSources, setShowSources] = useState(false)
  const { sources: managedSources, addSource, renameSource, removeSource } = useLeadSources()

  // v58: referrals. Verwijzer = bestaande medewerker (profiel in de org);
  // roosterdagen van aangenomen referrals via RPC referral_roster_days.
  const [orgProfiles, setOrgProfiles] = useState([])
  const [rosterDays, setRosterDays] = useState(() => new Map())
  const [rosterLoading, setRosterLoading] = useState(false)
  // v125: als losse functie zodat de Accounts-weergave hem na een
  // functiewijziging opnieuw kan aanroepen.
  async function laadOrgProfiles() {
    const { data } = await supabase.from('profiles').select('id, full_name, email, role, is_active').is('deleted_at', null).order('full_name')
    setOrgProfiles(data || [])
  }
  useEffect(() => { laadOrgProfiles() }, [])

  // v107: recruiter met het recht "Accounts aanmaken" (profiles.can_create_users)
  // maakt hier meteen een account voor een aangenomen sollicitant.
  // v125: voor een recruiter is dat altijd een planning-account.
  const isAdminRole = profile?.role === 'admin'
  const [showNewAccount, setShowNewAccount] = useState(false)
  async function handleNieuwAccount(data) {
    try {
      const { waarschuwing } = await maakAccount({
        naam: data.name, email: data.email, wachtwoord: data.password, rol: data.role
      })
      const planning = data.role === 'planning'
      toast(waarschuwing || (planning
        ? 'Planning-account aangemaakt. Zodra deze persoon begint geef je hem een functie via "Accounts".'
        : 'Account aangemaakt! De beheerder koppelt het aan een project of team.'), waarschuwing ? 'error' : 'success')
      laadOrgProfiles()
    } catch (err) {
      toast(err.message, 'error')
    }
  }
  // v125: recruiter (of iemand anders met het recht) mag planning-accounts
  // een functie geven; admin doet dat gewoon in Admin > Team.
  const kanAccounts = !isAdminRole && magFunctiesWijzigen(profile)

  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [importSource, setImportSource] = useState('')
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef(null)

  const [draggingId, setDraggingId] = useState(null)
  const [dragOverColumn, setDragOverColumn] = useState(null)
  // Datum-prompt bij slepen naar TBA of Gesprek gepland: { leadId, value, column }
  const [datePrompt, setDatePrompt] = useState(null)

  const [editLead, setEditLead] = useState(null)
  const [editForm, setEditForm] = useState(EMPTY_FORM)
  const [savingEdit, setSavingEdit] = useState(false)

  // v167: manager ziet (net als admin) alle sollicitatielijsten waar hij bij kan, gepoold
  const isAdmin = profile?.role === 'admin' || profile?.role === 'manager'
  const [selectedListId, setSelectedListId] = useState('all')

  // De recruiter heeft precies één lijst nodig om in te werken: die met
  // assigned_to = zichzelf (zo gezet bij het aanmaken van het account).
  // Admin ziet standaard ALLE recruitment-lijsten gepoold, en kan met de
  // dropdown hieronder filteren op één specifieke lijst.
  const recruitmentLists = useMemo(
    () => leadLists.filter(l => l.campaigns?.type === 'recruitment'),
    [leadLists]
  )
  const recruitmentListIds = useMemo(() => new Set(recruitmentLists.map(l => l.id)), [recruitmentLists])

  const homeList = useMemo(() => {
    if (isAdmin && selectedListId !== 'all') {
      return recruitmentLists.find(l => l.id === selectedListId) || null
    }
    return recruitmentLists.find(l => l.assigned_to === user?.id) || recruitmentLists[0] || null
  }, [recruitmentLists, selectedListId, isAdmin, user?.id])

  // v94: admin ziet standaard ALLE sollicitanten van alle recruitment-lijsten
  // van de organisatie gepoold (voorheen viel dit terug op maar 1 lijst),
  // tenzij hij met de dropdown een specifieke lijst kiest. `leads` komt uit
  // useLeads(), die voor een admin altijd VOLLEDIG gepagineerd alle leads van
  // de organisatie ophaalt (zie src/hooks/useLeads.js) - dus geen aparte,
  // ongepagineerde query hier nodig (die liep tegen Supabase's 1000-rijen-
  // limiet aan zodra de organisatie meer dan 1000 leads had).
  const baseApplicants = useMemo(() => {
    if (isAdmin) {
      if (selectedListId !== 'all') {
        return leads.filter(l => l.lead_list_id === selectedListId)
      }
      return leads.filter(l => recruitmentListIds.has(l.lead_list_id))
    }
    return homeList
      ? leads.filter(l => l.lead_list_id === homeList.id)
      : leads.filter(l => recruitmentListIds.has(l.lead_list_id))
  }, [leads, isAdmin, selectedListId, homeList, recruitmentListIds])

  const hiredProfileKey = useMemo(
    () => [...new Set(baseApplicants.filter(l => l.referred_by && l.hired_profile_id).map(l => l.hired_profile_id))].sort().join(','),
    [baseApplicants]
  )
  useEffect(() => {
    if (!hiredProfileKey) { setRosterDays(new Map()); return }
    let alive = true
    setRosterLoading(true)
    supabase.rpc('referral_roster_days', { p_profile_ids: hiredProfileKey.split(',') })
      .then(({ data, error }) => {
        if (!alive) return
        if (error) { console.error('referral_roster_days', error); return }
        setRosterDays(new Map((data || []).map(r => [r.profile_id, r.days])))
      })
      .finally(() => { if (alive) setRosterLoading(false) })
    return () => { alive = false }
  }, [hiredProfileKey])

  const referralCount = useMemo(() => baseApplicants.filter(l => l.referred_by).length, [baseApplicants])
  const canApproveReferral = profile?.role === 'recruiter' || profile?.role === 'admin'

  async function handleLinkHiredProfile(lead, profileId) {
    const { error } = await supabase.from('leads').update({ hired_profile_id: profileId }).eq('id', lead.id)
    if (error) { toast(error.message, 'error'); return }
    const p = orgProfiles.find(x => x.id === profileId)
    toast(profileId ? `Gekoppeld aan ${p?.full_name || 'account'}` : 'Koppeling verwijderd', 'success')
    logActivity(lead.id, 'edit', profileId ? `Gekoppeld aan medewerkersaccount ${p?.full_name || ''}`.trim() : 'Koppeling met medewerkersaccount verwijderd')
    fetchLeads()
  }

  async function handleApproveReferralBonus(lead) {
    const { error } = await supabase.from('leads')
      .update({ referral_bonus_approved_at: new Date().toISOString(), referral_bonus_approved_by: user.id })
      .eq('id', lead.id)
    if (error) { toast(error.message, 'error'); return }
    toast('Referralbonus goedgekeurd', 'success')
    logActivity(lead.id, 'edit', 'Referralbonus goedgekeurd')
    fetchLeads()
  }

  // v57: de agenda kijkt over ALLE recruitment-lijsten die deze gebruiker mag
  // zien - voor de recruiter is dat zijn eigen lijst, voor admin die van alle
  // recruiters. Gesprekken (appointment_at) zijn voor iedereen met toegang
  // zichtbaar; terugbelmomenten blijven prive van de beller (v27/v36f), dus
  // alleen de eigen TBA's staan in de agenda.
  const agendaItems = useMemo(() => {
    const listIds = new Set(recruitmentLists.map(l => l.id))
    const items = []
    leads.forEach(l => {
      if (!listIds.has(l.lead_list_id) && l.lead_lists?.campaigns?.type !== 'recruitment') return
      if (l.appointment_at && !AGENDA_HIDDEN_STATUSES.includes(l.status)) {
        items.push({ id: `i-${l.id}`, kind: 'interview', at: new Date(l.appointment_at), lead: l })
      }
      if (l.status === 'terugbelafspraak' && l.next_contact_date && l.assigned_to === user?.id) {
        items.push({ id: `t-${l.id}`, kind: 'tba', at: new Date(l.next_contact_date), lead: l })
      }
    })
    return items.filter(i => !isNaN(i.at)).sort((a, b) => a.at - b.at)
  }, [leads, recruitmentLists, user?.id])

  // "Gesprek gepland" zonder datum: staat op het bord maar nog niet in de agenda
  const unscheduledInterviews = useMemo(
    () => baseApplicants.filter(l => l.status === 'afspraak_gemaakt' && !l.appointment_at),
    [baseApplicants]
  )

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])
  const weekItems = useMemo(() => {
    const end = addDays(weekStart, 7)
    return agendaItems.filter(i => i.at >= weekStart && i.at < end)
  }, [agendaItems, weekStart])
  const upcomingCount = useMemo(() => {
    const now = new Date()
    return agendaItems.filter(i => i.kind === 'interview' && i.at >= now).length
  }, [agendaItems])

  // Aantal sollicitanten per bron (hoofdletter-ongevoelig) - voor het filter
  // en de beheer-modal.
  const sourceCounts = useMemo(() => {
    const m = new Map()
    baseApplicants.forEach(l => {
      const k = (l.lead_source || '').trim().toLowerCase()
      if (k) m.set(k, (m.get(k) || 0) + 1)
    })
    return m
  }, [baseApplicants])

  // Filter-opties: de beheerde bronnen, aangevuld met bron-teksten die nog
  // op sollicitanten staan maar (niet meer) in de beheerde lijst zitten -
  // anders kun je die sollicitanten niet meer terugvinden via het filter.
  const filterSources = useMemo(() => {
    const seen = new Set()
    const out = []
    managedSources.forEach(s => {
      const k = s.name.trim().toLowerCase()
      if (!seen.has(k)) { seen.add(k); out.push({ name: s.name, count: sourceCounts.get(k) || 0, managed: true }) }
    })
    baseApplicants.forEach(l => {
      const v = (l.lead_source || '').trim()
      const k = v.toLowerCase()
      if (v && !seen.has(k)) { seen.add(k); out.push({ name: v, count: sourceCounts.get(k) || 0, managed: false }) }
    })
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }, [managedSources, baseApplicants, sourceCounts])
  const legacySourceValues = useMemo(() => filterSources.filter(f => !f.managed).map(f => f.name), [filterSources])

  const applicants = useMemo(() => {
    let list = baseApplicants
    if (sourceFilter) {
      list = list.filter(l => (l.lead_source || '').toLowerCase() === sourceFilter.toLowerCase())
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter(l =>
        (l.name || '').toLowerCase().includes(q) ||
        (l.phone || '').includes(q) ||
        (l.function || '').toLowerCase().includes(q) ||
        (l.email || '').toLowerCase().includes(q)
      )
    }
    return list
  }, [baseApplicants, sourceFilter, search])

  const stats = useMemo(() => ({
    totaal: baseApplicants.length,
    nieuw: baseApplicants.filter(l => l.status === 'new').length,
    gesprek: baseApplicants.filter(l => l.status === 'terugbelafspraak' || l.status === 'afspraak_gemaakt').length,
    aangenomen: baseApplicants.filter(l => l.status === 'deal').length,
    afgewezen: baseApplicants.filter(l => l.status === 'geen_interesse').length,
    remote: baseApplicants.filter(l => l.status === 'remote_thuis').length
  }), [baseApplicants])

  // v167b: manager mag hier ook in (v167 gaf hem de data en het menu-item,
  // maar deze poort stuurde hem nog terug naar Vandaag).
  if (profile && !['recruiter', 'admin', 'manager'].includes(profile.role)) {
    return <Navigate to="/" replace />
  }

  async function handleCreateApplicant(e) {
    e.preventDefault()
    if (!form.name.trim() || !form.phone.trim() || !homeList) return
    setCreating(true)
    try {
      const { error } = await supabase.from('leads').insert({
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || null,
        function: form.function.trim() || null,
        notes: form.notes.trim() || '',
        lead_source: form.lead_source.trim() || 'sollicitatie',
        extra_info1: form.cv_link.trim() || null,
        referred_by: form.referred_by || null,
        status: 'new',
        // v57: de sollicitant hoort bij de eigenaar van de lijst (de recruiter),
        // niet bij wie hem toevallig invoert. Anders ziet de recruiter zijn
        // eigen sollicitant niet als een admin hem toevoegt.
        assigned_to: homeList.assigned_to || user.id,
        created_by: user.id,
        lead_list_id: homeList.id,
        organization_id: profile?.organization_id || null
      })
      if (error) throw error
      toast('Sollicitant toegevoegd', 'success')
      setForm(EMPTY_FORM)
      setShowNew(false)
      fetchLeads()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setCreating(false)
    }
  }

  // ---------- Sollicitant bewerken (klik op kaartje/naam) ----------
  function openEdit(lead) {
    setEditForm({
      name: lead.name || '',
      phone: lead.phone || '',
      email: lead.email || '',
      function: lead.function || '',
      lead_source: lead.lead_source || '',
      notes: lead.notes || '',
      cv_link: lead.extra_info1 || '',
      appointment_at: toLocalInput(lead.appointment_at),
      referred_by: lead.referred_by || ''
    })
    setEditLead(lead)
  }

  async function handleSaveEdit(e) {
    e.preventDefault()
    if (!editLead || !editForm.name.trim() || !editForm.phone.trim()) return
    setSavingEdit(true)
    try {
      // v57: gespreksdatum. Wordt er voor het eerst een datum gezet terwijl
      // de sollicitant nog niet op "Gesprek gepland"/"Aangenomen" staat, dan
      // schuift hij mee naar Gesprek gepland - een datum plannen IS inplannen.
      const appointmentIso = editForm.appointment_at ? new Date(editForm.appointment_at).toISOString() : null
      const updates = {
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        email: editForm.email.trim() || null,
        function: editForm.function.trim() || null,
        notes: editForm.notes.trim() || '',
        lead_source: editForm.lead_source.trim() || null,
        extra_info1: editForm.cv_link.trim() || null,
        appointment_at: appointmentIso,
        referred_by: editForm.referred_by || null
      }
      const becomesScheduled = !!appointmentIso && !editLead.appointment_at && !['afspraak_gemaakt', 'deal'].includes(editLead.status)
      if (becomesScheduled) updates.status = 'afspraak_gemaakt'
      const { error } = await supabase.from('leads').update(updates).eq('id', editLead.id)
      if (error) throw error
      toast(becomesScheduled ? 'Gesprek ingepland' : 'Sollicitant bijgewerkt', 'success')
      logActivity(editLead.id, becomesScheduled ? 'status_change' : 'edit', becomesScheduled ? `Gesprek ingepland op ${formatDateTime(appointmentIso)}` : 'Gegevens bijgewerkt')
      setEditLead(null)
      fetchLeads()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setSavingEdit(false)
    }
  }

  async function handleCall(lead) {
    await logCall(lead.id, lead.name)
    toggleWorkingMode(lead)
  }

  function handleExportCSV() {
    if (!applicants.length) return
    const rows = applicants.map(l => ({
      Naam: l.name,
      Telefoon: l.phone,
      Email: l.email || '',
      Functie: l.function || '',
      Bron: l.lead_source || '',
      Status: getStatusDetails(l.status, true).label,
      Toegevoegd: formatDateTime(l.created_at),
      Terugbelmoment: l.status === 'terugbelafspraak' ? formatDateTime(l.next_contact_date) : '',
      Gesprek: l.appointment_at ? formatDateTime(l.appointment_at) : '',
      Notities: (l.notes || '').replace(/\n/g, ' | ')
    }))
    const suffix = sourceFilter ? sourceFilter.toLowerCase().replace(/[^a-z0-9]+/g, '_') : 'alle_bronnen'
    exportToCSV(rows, `sollicitanten_${suffix}`)
  }

  // ---------- Kanban drag & drop ----------
  async function moveApplicant(leadId, status, extra = {}) {
    const error = await updateLeadStatus(leadId, status, extra)
    if (error) { toast(error.message || 'Verplaatsen mislukt', 'error'); return }
    const label = getStatusDetails(status, true).label
    logActivity(leadId, 'status_change', `Verplaatst naar "${label}" (bord)`)
    // v103: slepen telt mee als werkzaamheid van de recruiter (Rapportage), 0 sec beltijd
    const lead = baseApplicants.find(l => l.id === leadId)
    logBoardAction({ lead: lead || { id: leadId }, status, userId: user?.id, organizationId: profile?.organization_id, notes: 'Via bord' })
  }

  function handleDrop(column, leadId) {
    setDragOverColumn(null)
    if (!leadId) return
    const lead = baseApplicants.find(l => l.id === leadId)
    if (!lead || column.statuses.includes(lead.status)) return
    if (column.needsDate) {
      openDatePrompt(lead, column)
      return
    }
    moveApplicant(leadId, column.dropStatus)
  }

  function openDatePrompt(lead, column) {
    const existing = toLocalInput(lead[column.dateField])
    setDatePrompt({ leadId: lead.id, value: existing || defaultTbaDateTimeLocal(), column })
  }

  function confirmDatePrompt() {
    if (!datePrompt?.value) return
    const { leadId, column } = datePrompt
    const iso = new Date(datePrompt.value).toISOString()
    const extra = { [column.dateField]: iso }
    // Gesprek plannen: een eventueel nog openstaand terugbelmoment vervalt
    if (column.dateField === 'appointment_at') extra.next_contact_date = null
    moveApplicant(leadId, column.dropStatus, extra)
    setDatePrompt(null)
  }

  // ---------- Import ----------
  const existingPhones = useMemo(
    () => new Set(baseApplicants.map(l => normalizePhoneForDedup(l.phone)).filter(Boolean)),
    [baseApplicants]
  )

  const importPreview = useMemo(() => {
    if (!importText.trim()) return []
    const parsed = parseApplicantCSV(importText)
    const seen = new Set()
    return parsed.map(row => {
      const problems = []
      if (!row.name) problems.push('naam ontbreekt')
      if (!row.phone) problems.push('telefoon ontbreekt')
      const phoneKey = normalizePhoneForDedup(row.phone)
      let duplicate = false
      if (phoneKey) {
        if (existingPhones.has(phoneKey) || seen.has(phoneKey)) duplicate = true
        seen.add(phoneKey)
      }
      return { ...row, problems, duplicate, valid: problems.length === 0 && !duplicate }
    })
  }, [importText, existingPhones])

  const importValidRows = importPreview.filter(r => r.valid)

  function handleFileUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => setImportText(String(ev.target?.result || ''))
    reader.readAsText(file)
    e.target.value = ''
  }

  async function handleImport() {
    if (!importValidRows.length || !homeList) return
    setImporting(true)
    try {
      const payload = importValidRows.map(r => ({
        name: r.name,
        phone: r.phone,
        email: r.email || null,
        function: r.function || null,
        notes: r.notes || '',
        lead_source: (r.lead_source || importSource || 'import').trim(),
        extra_info1: r.cv_link || null,
        status: 'new',
        // v57: de sollicitant hoort bij de eigenaar van de lijst (de recruiter),
        // niet bij wie hem toevallig invoert. Anders ziet de recruiter zijn
        // eigen sollicitant niet als een admin hem toevoegt.
        assigned_to: homeList.assigned_to || user.id,
        created_by: user.id,
        lead_list_id: homeList.id,
        organization_id: profile?.organization_id || null
      }))
      const { error } = await supabase.from('leads').insert(payload)
      if (error) throw error
      // v56: bronnen uit de import-rijen die nog niet bestaan worden meteen
      // beheerde bronnen, zodat ze direct in het filter en de dropdowns staan.
      const newNames = new Set(payload.map(r => r.lead_source).filter(Boolean))
      for (const n of newNames) { try { await addSource(n) } catch { /* best effort */ } }
      toast(`${payload.length} sollicitant${payload.length === 1 ? '' : 'en'} geïmporteerd`, 'success')
      setImportText('')
      setImportSource('')
      setShowImport(false)
      fetchLeads()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setImporting(false)
    }
  }

  const loading = leadsLoading || listsLoading

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="recruitment-page">
      <Header />

      <main className="container">
        <div className="page-header flex justify-between items-end" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div className="flex items-center gap-3">
              <h1>Sollicitanten</h1>
              {isAdmin && recruitmentLists.length > 0 && (
                <select
                  value={selectedListId}
                  onChange={e => setSelectedListId(e.target.value)}
                  className="form-dark text-xs font-bold"
                  style={{
                    padding: '5px 12px',
                    borderRadius: '8px',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    cursor: 'pointer'
                  }}
                  title="Filter sollicitanten op project of bekijk alles tegelijk"
                >
                  <option value="all">Alle sollicitatielijsten ({recruitmentLists.length})</option>
                  {recruitmentLists.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.name} {l.campaigns?.name ? `(${l.campaigns.name})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <p>Voeg sollicitanten toe of laad ze in, houd het bord bij, bel na en plan gesprekken in de agenda.</p>
          </div>
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-outline btn-sm" onClick={fetchLeads}>
              <RefreshCw size={16} /> Vernieuwen
            </button>
            <Link to="/tba" className="btn btn-outline btn-sm">
              <Clock size={16} /> Mijn TBA's
            </Link>
            <button className="btn btn-outline btn-sm" onClick={() => setShowImport(true)} disabled={!homeList && !isAdmin}>
              <Upload size={16} /> Importeren
            </button>
            {/* v107: recruiter met het recht "Accounts aanmaken" maakt hier
                direct een medewerkersaccount voor iemand die is aangenomen. */}
            {!isAdminRole && profile?.can_create_users === true && magAccountsAanmaken(profile) && (
              <button className="btn btn-outline btn-sm" onClick={() => setShowNewAccount(true)} title="Maak een medewerkersaccount aan voor een aangenomen sollicitant">
                <UserPlus size={16} /> Nieuw account
              </button>
            )}
            <button className="btn btn-secondary btn-sm" onClick={() => setShowNew(true)} disabled={!homeList && !isAdmin}>
              <Plus size={16} /> Nieuwe sollicitant
            </button>
          </div>
        </div>

        {!loading && !homeList && recruitmentLists.length === 0 && (
          <div className="card mb-4" style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {isAdmin 
              ? 'Er is nog geen sollicitatieproject aangemaakt. Maak een recruiter aan in Admin of stel een campagne in van type "recruitment".'
              : 'Er is nog geen sollicitatieproject aan jouw account gekoppeld. Vraag de beheerder om dit in te stellen.'}
          </div>
        )}

        {(homeList || baseApplicants.length > 0 || recruitmentLists.length > 0 || isAdmin) && (
          <>
            <div className="stats-grid mb-4" style={{ marginTop: '16px' }}>
              {[
                { label: 'Totaal', val: stats.totaal, icon: '🗂️', color: 'var(--primary)' },
                { label: 'Nieuw', val: stats.nieuw, icon: '🆕', color: 'var(--info)' },
                { label: 'Gesprek / TBA', val: stats.gesprek, icon: '📞', color: 'var(--secondary)' },
                { label: 'Aangenomen', val: stats.aangenomen, icon: '✅', color: 'var(--success)' },
                { label: 'Remote', val: stats.remote, icon: '🏠', color: 'var(--secondary)' },
                { label: 'Afgewezen', val: stats.afgewezen, icon: '✖️', color: 'var(--danger)' }
              ].map(s => (
                <div key={s.label} className="stat-card" style={{ padding: '14px 16px', borderLeft: `3px solid ${s.color}` }}>
                  <div className="label" style={{ marginTop: 0, fontSize: '0.78rem', fontWeight: 700 }}>{s.label}</div>
                  <div className="number" style={{ fontSize: '1.6rem', color: s.color, marginTop: 4 }}>{s.val}</div>
                </div>
              ))}
            </div>

            <div className="card mb-4 flex justify-between items-center" style={{ padding: '20px', gap: '16px', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Belwachtrij</h3>
                <p style={{ margin: '2px 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  Start de wachtrij en bel je sollicitanten één voor één na, met dispositie-knoppen (incl. TBA) per gesprek.
                </p>
              </div>
              <button className="btn btn-primary" onClick={() => startWorkingWithList(homeList.id)} style={{ padding: '12px 24px', fontWeight: 800 }}>
                <Phone size={18} /> Start bellen
              </button>
            </div>

            <div className="filter-bar glass-panel flex items-center mb-3" style={{ gap: '14px', flexWrap: 'wrap' }}>
              <div className="search-input" style={{ flex: '1 1 220px', position: 'relative', minWidth: '220px' }}>
                <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  placeholder="Zoek sollicitant..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="form-control"
                  style={{ paddingLeft: '40px', width: '100%' }}
                />
              </div>

              <div className="flex items-center gap-2" style={{ flex: '0 0 auto' }}>
                <Filter size={16} style={{ color: 'var(--text-muted)' }} />
                <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)} style={{ padding: '9px 12px', minWidth: '160px' }}>
                  <option value="">Alle bronnen ({baseApplicants.length})</option>
                  {filterSources.map(s => <option key={s.name} value={s.name}>{s.name} ({s.count})</option>)}
                </select>
                <button className="btn btn-outline btn-sm" onClick={() => setShowSources(true)} title="Bronnen aanmaken, hernoemen of verwijderen">
                  <Tag size={15} /> Bronnen
                </button>
              </div>

              <div className="flex" style={{ background: 'var(--bg-elevated)', borderRadius: '8px', padding: '3px', gap: '2px' }}>
                <button
                  onClick={() => setView('board')}
                  className="btn btn-sm"
                  style={{ background: view === 'board' ? 'var(--primary)' : 'transparent', color: view === 'board' ? 'var(--text-on-accent)' : 'var(--text-muted)' }}
                  title="Bord-weergave"
                >
                  <LayoutGrid size={15} /> Bord
                </button>
                <button
                  onClick={() => setView('list')}
                  className="btn btn-sm"
                  style={{ background: view === 'list' ? 'var(--primary)' : 'transparent', color: view === 'list' ? 'var(--text-on-accent)' : 'var(--text-muted)' }}
                  title="Lijst-weergave"
                >
                  <ListIcon size={15} /> Lijst
                </button>
                <button
                  onClick={() => setView('agenda')}
                  className="btn btn-sm"
                  style={{ background: view === 'agenda' ? 'var(--primary)' : 'transparent', color: view === 'agenda' ? 'var(--text-on-accent)' : 'var(--text-muted)' }}
                  title="Agenda: ingeplande gesprekken en terugbelmomenten"
                >
                  <CalendarDays size={15} /> Agenda{upcomingCount > 0 ? ` (${upcomingCount})` : ''}
                </button>
                <button
                  onClick={() => setView('referrals')}
                  className="btn btn-sm"
                  style={{ background: view === 'referrals' ? 'var(--primary)' : 'transparent', color: view === 'referrals' ? 'var(--text-on-accent)' : 'var(--text-muted)' }}
                  title="Referrals: aangedragen sollicitanten, roosterdagen en bonus-goedkeuring"
                >
                  <Gift size={15} /> Referrals{referralCount > 0 ? ` (${referralCount})` : ''}
                </button>
                <button
                  onClick={() => setView('plaatsingen')}
                  className="btn btn-sm"
                  style={{ background: view === 'plaatsingen' ? 'var(--primary)' : 'transparent', color: view === 'plaatsingen' ? 'var(--text-on-accent)' : 'var(--text-muted)' }}
                  title="Plaatsingen: waar werkt iedereen (callcenter, opdrachtgever, buitendienst)"
                >
                  <MapPin size={15} /> Plaatsingen
                </button>
                {kanAccounts && (
                  <button
                    onClick={() => setView('accounts')}
                    className="btn btn-sm"
                    style={{ background: view === 'accounts' ? 'var(--primary)' : 'transparent', color: view === 'accounts' ? 'var(--text-on-accent)' : 'var(--text-muted)' }}
                    title="Accounts: planning-accounts een functie geven (beller, backoffice, accountmanager)"
                  >
                    <UserCog size={15} /> Accounts
                  </button>
                )}
              </div>

              <button className="btn btn-outline btn-sm" onClick={handleExportCSV} disabled={!applicants.length}>
                <Download size={16} /> CSV {sourceFilter ? `(${sourceFilter})` : ''}
              </button>
            </div>

            {loading ? (
              <LoadingSpinner size="large" />
            ) : view === 'plaatsingen' ? (
              <Plaatsingen profiles={orgProfiles} applicants={baseApplicants} onOpenLead={openEdit} />
            ) : view === 'accounts' && kanAccounts ? (
              <AccountFuncties profiles={orgProfiles} me={profile} onChanged={laadOrgProfiles} />
            ) : view === 'referrals' ? (
              <ReferralOverview
                applicants={applicants}
                profiles={orgProfiles}
                rosterDays={rosterDays}
                rosterLoading={rosterLoading}
                canApprove={canApproveReferral}
                onLinkProfile={handleLinkHiredProfile}
                onApprove={handleApproveReferralBonus}
                onOpenLead={openEdit}
              />
            ) : view === 'agenda' ? (
              <div>
                <div className="card flex items-center justify-between mb-3" style={{ padding: '12px 16px', gap: '12px', flexWrap: 'wrap' }}>
                  <div className="flex items-center gap-2">
                    <button className="btn btn-outline btn-sm" onClick={() => setWeekStart(addDays(weekStart, -7))} title="Vorige week"><ChevronLeft size={16} /></button>
                    <button className="btn btn-outline btn-sm" onClick={() => setWeekStart(startOfWeek(new Date()))}>Vandaag</button>
                    <button className="btn btn-outline btn-sm" onClick={() => setWeekStart(addDays(weekStart, 7))} title="Volgende week"><ChevronRight size={16} /></button>
                    <strong style={{ marginLeft: '8px', fontSize: '0.95rem' }}>
                      {weekDays[0].toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} - {weekDays[6].toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </strong>
                    <span className="text-muted" style={{ fontSize: '0.8rem' }}>· {weekItems.length} item{weekItems.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="flex items-center gap-3" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
                    <span className="flex items-center gap-1"><span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--primary)', display: 'inline-block' }} /> Gesprek</span>
                    <span className="flex items-center gap-1"><span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--secondary)', display: 'inline-block' }} /> Terugbellen (alleen eigen TBA's)</span>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(120px, 1fr))', gap: '8px', overflowX: 'auto', paddingBottom: '8px' }}>
                  {weekDays.map(day => {
                    const isToday = sameDay(day, new Date())
                    const dayItems = weekItems.filter(i => sameDay(i.at, day))
                    return (
                      <div
                        key={day.toISOString()}
                        style={{
                          minWidth: 0, background: 'var(--bg-card)', border: `1px solid ${isToday ? 'var(--primary)' : 'var(--border)'}`,
                          borderRadius: '10px', padding: '7px', minHeight: '220px', display: 'flex', flexDirection: 'column'
                        }}
                      >
                        <div style={{ padding: '3px 4px 8px', borderBottom: `2px solid ${isToday ? 'var(--primary)' : 'var(--border)'}`, marginBottom: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                          <span style={{ fontWeight: 800, fontSize: '0.72rem', color: isToday ? 'var(--primary)' : 'var(--text-muted)', textTransform: 'uppercase' }}>
                            {DAY_NAMES[(day.getDay() + 6) % 7]}
                          </span>
                          <span style={{ fontWeight: 800, fontSize: '0.95rem', color: isToday ? 'var(--primary)' : 'var(--text-primary)' }}>{day.getDate()}</span>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
                          {dayItems.map(item => {
                            const color = item.kind === 'interview' ? 'var(--primary)' : 'var(--secondary)'
                            const past = item.at < new Date()
                            return (
                              <div
                                key={item.id}
                                onClick={() => openEdit(item.lead)}
                                title={item.kind === 'interview' ? 'Gesprek - klik om te bewerken' : 'Terugbelmoment - klik om te bewerken'}
                                style={{
                                  background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderLeft: `3px solid ${color}`,
                                  borderRadius: '7px', padding: '6px 7px', cursor: 'pointer', opacity: past ? 0.6 : 1
                                }}
                              >
                                <div style={{ fontWeight: 800, fontSize: '0.7rem', color }}>
                                  {formatTime(item.at)} · {item.kind === 'interview' ? 'Gesprek' : 'Terugbellen'}
                                </div>
                                <div style={{ fontWeight: 700, fontSize: '0.74rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.lead.name}</div>
                                {item.lead.function && <div className="text-muted" style={{ fontSize: '0.62rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.lead.function}</div>}
                                {item.kind === 'interview' && item.lead.status === 'deal' && (
                                  <div style={{ fontSize: '0.6rem', color: 'var(--success)', fontWeight: 700, marginTop: '2px' }}>Aangenomen</div>
                                )}
                                <button
                                  onClick={e => { e.stopPropagation(); handleCall(item.lead) }}
                                  className="btn btn-success btn-sm"
                                  style={{ marginTop: '5px', width: '100%', padding: '3px', fontSize: '0.62rem' }}
                                >
                                  <Phone size={10} /> Bel
                                </button>
                              </div>
                            )
                          })}
                          {dayItems.length === 0 && (
                            <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', textAlign: 'center', padding: '14px 4px', opacity: 0.5 }}>-</div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {unscheduledInterviews.length > 0 && (
                  <div className="card mt-3" style={{ padding: '14px 16px' }}>
                    <div className="flex items-center gap-2" style={{ fontWeight: 800, fontSize: '0.85rem', marginBottom: '8px' }}>
                      <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                      Gesprek gepland, maar nog zonder datum ({unscheduledInterviews.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {unscheduledInterviews.map(l => (
                        <div key={l.id} className="flex items-center justify-between" style={{ gap: '10px', fontSize: '0.82rem', flexWrap: 'wrap' }}>
                          <span><strong>{l.name}</strong>{l.function ? ` · ${l.function}` : ''} · {l.phone}</span>
                          <button className="btn btn-outline btn-sm" onClick={() => openDatePrompt(l, BOARD_COLUMNS.find(c => c.id === 'interview'))}>
                            <CalendarDays size={13} /> Datum kiezen
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : applicants.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Nog geen sollicitanten"
                message={sourceFilter || search ? 'Geen sollicitanten gevonden met dit filter.' : 'Voeg je eerste sollicitant toe of importeer een lijst om te kunnen bellen.'}
              />
            ) : view === 'board' ? (
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${BOARD_COLUMNS.length}, minmax(120px, 1fr))`, gap: '8px', overflowX: 'auto', paddingBottom: '8px' }}>
                {BOARD_COLUMNS.map(col => {
                  const items = applicants.filter(l => col.statuses.includes(l.status))
                  const isOver = dragOverColumn === col.id
                  return (
                    <div
                      key={col.id}
                      onDragOver={e => { e.preventDefault(); setDragOverColumn(col.id) }}
                      onDragLeave={() => setDragOverColumn(prev => (prev === col.id ? null : prev))}
                      onDrop={e => { e.preventDefault(); handleDrop(col, e.dataTransfer.getData('text/plain')) }}
                      style={{
                        minWidth: 0, background: isOver ? 'var(--accent-soft)' : 'var(--bg-card)',
                        border: `1px solid ${isOver ? col.color : 'var(--border)'}`, borderRadius: '10px', padding: '7px',
                        transition: 'background 0.15s, border-color 0.15s', maxHeight: 'max(420px, calc(100vh - 240px))', minHeight: '160px',
                        display: 'flex', flexDirection: 'column'
                      }}
                    >
                      <div className="flex items-center justify-between" style={{ padding: '3px 4px 8px', borderBottom: `2px solid ${col.color}`, marginBottom: '6px', gap: '4px' }}>
                        <span style={{ fontWeight: 800, fontSize: '0.72rem', color: col.color, lineHeight: 1.2 }}>{col.label}</span>
                        <span style={{ background: 'var(--bg-elevated)', padding: '1px 6px', borderRadius: '10px', fontSize: '0.68rem', fontWeight: 700, flexShrink: 0 }}>{items.length}</span>
                      </div>
                      <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
                        {items.map(lead => (
                          <div
                            key={lead.id}
                            draggable
                            onDragStart={e => { e.dataTransfer.setData('text/plain', lead.id); setDraggingId(lead.id) }}
                            onDragEnd={() => setDraggingId(null)}
                            onClick={() => openEdit(lead)}
                            title="Klik om te bewerken"
                            style={{
                              background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: '7px',
                              padding: '6px 7px', cursor: 'grab', opacity: draggingId === lead.id ? 0.4 : 1
                            }}
                          >
                            <div style={{ fontWeight: 700, fontSize: '0.74rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lead.name}</div>
                            {lead.function && <div className="text-muted" style={{ fontSize: '0.62rem', marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lead.function}</div>}
                            <div className="text-muted" style={{ fontSize: '0.62rem', marginTop: '1px' }}>{lead.phone}</div>
                            {lead.lead_source && (
                              <span style={{ display: 'inline-block', marginTop: '4px', background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)', padding: '0px 5px', borderRadius: '5px', fontSize: '0.58rem', fontWeight: 700 }}>
                                {lead.lead_source}
                              </span>
                            )}
                            {lead.status === 'terugbelafspraak' && lead.next_contact_date && (
                              <div style={{ fontSize: '0.6rem', marginTop: '3px', color: 'var(--secondary)', fontWeight: 700 }}>
                                <Clock size={9} style={{ verticalAlign: '-1px', marginRight: '2px' }} />{formatDateTime(lead.next_contact_date)}
                              </div>
                            )}
                            {lead.status === 'afspraak_gemaakt' && (
                              <div style={{ fontSize: '0.6rem', marginTop: '3px', color: lead.appointment_at ? 'var(--primary)' : 'var(--warning)', fontWeight: 700 }}>
                                <CalendarDays size={9} style={{ verticalAlign: '-1px', marginRight: '2px' }} />{lead.appointment_at ? formatDateTime(lead.appointment_at) : 'Nog geen datum'}
                              </div>
                            )}
                            <button
                              onClick={e => { e.stopPropagation(); handleCall(lead) }}
                              className="btn btn-success btn-sm"
                              style={{ marginTop: '5px', width: '100%', padding: '3px', fontSize: '0.62rem' }}
                            >
                              <Phone size={10} /> Bel
                            </button>
                          </div>
                        ))}
                        {items.length === 0 && (
                          <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', textAlign: 'center', padding: '14px 4px', opacity: 0.6 }}>
                            Sleep hier naartoe
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <AnimatePresence>
                  {applicants.map((lead, i) => {
                    const status = getStatusDetails(lead.status, true)
                    return (
                      <motion.div
                        key={lead.id}
                        initial={{ y: 10, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ delay: Math.min(i * 0.02, 0.2) }}
                        className="card glow-hover"
                        style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}
                      >
                        <div style={{ flex: 1, minWidth: '220px' }}>
                          <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                            <strong
                              onClick={() => openEdit(lead)}
                              title="Klik om te bewerken"
                              style={{ fontSize: '1rem', cursor: 'pointer', textDecoration: 'underline', textDecorationColor: 'transparent', textUnderlineOffset: '3px' }}
                              onMouseEnter={e => { e.currentTarget.style.textDecorationColor = 'var(--text-muted)' }}
                              onMouseLeave={e => { e.currentTarget.style.textDecorationColor = 'transparent' }}
                            >
                              {lead.name}
                            </strong>
                            <span style={{ background: status.bg, color: status.color, padding: '2px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 800 }}>{status.label}</span>
                            {lead.lead_source && (
                              <span style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-muted)', padding: '2px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700 }}>
                                {lead.lead_source}
                              </span>
                            )}
                          </div>
                          <div className="text-muted" style={{ fontSize: '0.82rem', marginTop: '2px' }}>
                            {lead.function ? `${lead.function} · ` : ''}{lead.phone}{lead.email ? ` · ${lead.email}` : ''}
                          </div>
                          {lead.notes && (
                            <div className="text-muted" style={{ fontSize: '0.78rem', marginTop: '4px', maxWidth: '520px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {lead.notes.split('\n').pop()}
                            </div>
                          )}
                          {lead.next_contact_date && lead.status === 'terugbelafspraak' && (
                            <div style={{ fontSize: '0.78rem', marginTop: '4px', color: 'var(--secondary)', fontWeight: 700 }}>
                              <Clock size={12} style={{ verticalAlign: '-1px', marginRight: '4px' }} />
                              Terugbellen: {formatDateTime(lead.next_contact_date)}
                            </div>
                          )}
                          {lead.appointment_at && !AGENDA_HIDDEN_STATUSES.includes(lead.status) && (
                            <div style={{ fontSize: '0.78rem', marginTop: '4px', color: 'var(--primary)', fontWeight: 700 }}>
                              <CalendarDays size={12} style={{ verticalAlign: '-1px', marginRight: '4px' }} />
                              Gesprek: {formatDateTime(lead.appointment_at)}
                            </div>
                          )}
                        </div>
                        <div className="text-muted" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                          Toegevoegd {formatDateTime(lead.created_at)}
                        </div>
                        {lead.extra_info1 && (
                          <a href={lead.extra_info1} target="_blank" rel="nofollow noopener noreferrer" referrerPolicy="no-referrer" className="btn btn-outline btn-sm" title="CV / LinkedIn">
                            <ExternalLink size={14} /> CV
                          </a>
                        )}
                        <button className="btn btn-success btn-sm" onClick={() => handleCall(lead)}>
                          <Phone size={16} /> Bel
                        </button>
                      </motion.div>
                    )
                  })}
                </AnimatePresence>
              </div>
            )}
          </>
        )}
      </main>

      {/* Datum vragen bij slepen naar TBA (terugbelmoment) of Gesprek gepland (v57: gespreksdatum) */}
      <AnimatePresence>
        {datePrompt && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="modal-overlay" onClick={() => setDatePrompt(null)}>
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="modal" style={{ maxWidth: '380px' }} onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h2>{datePrompt.column.dateField === 'appointment_at' ? <CalendarDays size={18} /> : <Clock size={18} />} {datePrompt.column.dateTitle}</h2>
                <button className="modal-close" onClick={() => setDatePrompt(null)}><X size={18} /></button>
              </div>
              <div className="form-group">
                <label>{datePrompt.column.dateLabel}</label>
                <input
                  type="datetime-local"
                  step="900"
                  value={datePrompt.value}
                  onChange={e => setDatePrompt(prev => ({ ...prev, value: e.target.value }))}
                />
              </div>
              <div className="flex gap-2" style={{ marginTop: '16px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setDatePrompt(null)} style={{ flex: 1 }}>Annuleren</button>
                <button type="button" className="btn btn-secondary" onClick={confirmDatePrompt} style={{ flex: 1 }}>{datePrompt.column.dateButton}</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Nieuwe sollicitant */}
      <AnimatePresence>
        {showNew && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="modal-overlay" onClick={() => setShowNew(false)}>
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="modal" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h2><UserPlus size={18} /> Nieuwe sollicitant</h2>
                <button className="modal-close" onClick={() => setShowNew(false)}><X size={18} /></button>
              </div>
              <form onSubmit={handleCreateApplicant} autoComplete="off">
                <div className="form-group">
                  <label>Naam *</label>
                  <input type="text" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Volledige naam" required />
                </div>
                <div className="form-group">
                  <label>Telefoonnummer *</label>
                  <input type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="06-12345678" required />
                </div>
                <div className="form-group">
                  <label>Email</label>
                  <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="email@voorbeeld.nl" />
                </div>
                <div className="form-group">
                  <label>Functie / vacature</label>
                  <input type="text" value={form.function} onChange={e => setForm({ ...form, function: e.target.value })} placeholder="Waar heeft hij/zij op gesolliciteerd?" />
                </div>
                <div className="grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label>Bron</label>
                    <SourceSelect
                      value={form.lead_source}
                      onChange={v => setForm({ ...form, lead_source: v })}
                      sources={managedSources}
                      onAdd={addSource}
                      allowEmpty
                      emptyLabel="Kies een bron..."
                    />
                  </div>
                  <div className="form-group">
                    <label>CV / LinkedIn-link</label>
                    <input type="text" value={form.cv_link} onChange={e => setForm({ ...form, cv_link: e.target.value })} placeholder="https://..." />
                  </div>
                </div>
                <div className="form-group">
                  <label>Aangedragen door (referral)</label>
                  <PersonSelect people={orgProfiles.filter(p => p.is_active !== false)} value={form.referred_by} onChange={id => setForm({ ...form, referred_by: id })} emptyLabel="Niet via een medewerker" className="" style={{ width: '100%' }} />
                </div>
                <div className="form-group">
                  <label>Motivatie / notities</label>
                  <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Extra informatie over deze sollicitant..." rows={4} />
                </div>
                <div className="flex gap-2" style={{ marginTop: '20px' }}>
                  <button type="button" className="btn btn-outline" onClick={() => setShowNew(false)} style={{ flex: 1 }}>Annuleren</button>
                  <button type="submit" className="btn btn-secondary" disabled={creating} style={{ flex: 1 }}>
                    {creating ? 'Toevoegen...' : 'Sollicitant toevoegen'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sollicitant bewerken (klik op kaartje in het bord, of op naam in de lijst) */}
      <AnimatePresence>
        {editLead && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="modal-overlay" onClick={() => setEditLead(null)}>
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="modal" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h2><UserPlus size={18} /> Sollicitant bewerken</h2>
                <button className="modal-close" onClick={() => setEditLead(null)}><X size={18} /></button>
              </div>
              <form onSubmit={handleSaveEdit} autoComplete="off">
                <div className="form-group">
                  <label>Naam *</label>
                  <input type="text" value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} placeholder="Volledige naam" required />
                </div>
                <div className="form-group">
                  <label>Telefoonnummer *</label>
                  <input type="tel" value={editForm.phone} onChange={e => setEditForm({ ...editForm, phone: e.target.value })} placeholder="06-12345678" required />
                </div>
                <div className="form-group">
                  <label>Email</label>
                  <input type="email" value={editForm.email} onChange={e => setEditForm({ ...editForm, email: e.target.value })} placeholder="email@voorbeeld.nl" />
                </div>
                <div className="form-group">
                  <label>Functie / vacature</label>
                  <input type="text" value={editForm.function} onChange={e => setEditForm({ ...editForm, function: e.target.value })} placeholder="Waar heeft hij/zij op gesolliciteerd?" />
                </div>
                <div className="grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label>Bron</label>
                    <SourceSelect
                      value={editForm.lead_source}
                      onChange={v => setEditForm({ ...editForm, lead_source: v })}
                      sources={managedSources}
                      onAdd={addSource}
                      allowEmpty
                      emptyLabel="Geen bron"
                      extraValues={legacySourceValues}
                    />
                  </div>
                  <div className="form-group">
                    <label>CV / LinkedIn-link</label>
                    <input type="text" value={editForm.cv_link} onChange={e => setEditForm({ ...editForm, cv_link: e.target.value })} placeholder="https://..." />
                  </div>
                </div>
                <div className="form-group">
                  <label>Gesprek op (datum/tijd)</label>
                  <input
                    type="datetime-local"
                    step="900"
                    value={editForm.appointment_at}
                    onChange={e => setEditForm({ ...editForm, appointment_at: e.target.value })}
                  />
                  <small className="text-muted" style={{ fontSize: '0.72rem' }}>Zichtbaar in de agenda. Datum kiezen zet de sollicitant op "Gesprek gepland"; leegmaken haalt hem uit de agenda.</small>
                </div>
                <div className="form-group">
                  <label>Aangedragen door (referral)</label>
                  <PersonSelect people={orgProfiles.filter(p => p.is_active !== false || p.id === editForm.referred_by)} value={editForm.referred_by} onChange={id => setEditForm({ ...editForm, referred_by: id })} emptyLabel="Niet via een medewerker" className="" style={{ width: '100%' }} />
                </div>
                <div className="form-group">
                  <label>Motivatie / notities</label>
                  <textarea value={editForm.notes} onChange={e => setEditForm({ ...editForm, notes: e.target.value })} placeholder="Extra informatie over deze sollicitant..." rows={4} />
                </div>
                <div className="flex gap-2" style={{ marginTop: '20px' }}>
                  <button type="button" className="btn btn-outline" onClick={() => setEditLead(null)} style={{ flex: 1 }}>Annuleren</button>
                  <button type="submit" className="btn btn-secondary" disabled={savingEdit} style={{ flex: 1 }}>
                    {savingEdit ? 'Opslaan...' : 'Wijzigingen opslaan'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sollicitanten inladen (plak/upload CSV) */}
      <AnimatePresence>
        {showImport && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="modal-overlay" onClick={() => setShowImport(false)}>
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="modal" style={{ maxWidth: '640px' }} onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h2><Upload size={18} /> Sollicitanten inladen</h2>
                <button className="modal-close" onClick={() => setShowImport(false)}><X size={18} /></button>
              </div>

              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: 0 }}>
                Plak een lijst (bv. vanuit Excel/Sheets of een export van een vacaturesite) of upload een CSV-bestand.
                Eerste rij = kolomnamen. Herkend: naam, telefoon, email, functie, bron, cv/linkedin, notities.
              </p>

              <div className="flex gap-2 mb-3">
                <button type="button" className="btn btn-outline btn-sm" onClick={() => fileInputRef.current?.click()}>
                  <Upload size={14} /> CSV-bestand kiezen
                </button>
                <input ref={fileInputRef} type="file" accept=".csv,.tsv,.txt" onChange={handleFileUpload} style={{ display: 'none' }} />
              </div>

              <div className="form-group">
                <textarea
                  value={importText}
                  onChange={e => setImportText(e.target.value)}
                  placeholder={'naam,telefoon,email,functie,bron\nJan Jansen,0612345678,jan@mail.nl,Sales,Indeed'}
                  rows={6}
                  style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}
                />
              </div>

              <div className="form-group">
                <label>Standaardbron (als een rij geen bron heeft)</label>
                <SourceSelect
                  value={importSource}
                  onChange={setImportSource}
                  sources={managedSources}
                  onAdd={addSource}
                  allowEmpty
                  emptyLabel="Geen standaardbron (wordt 'import')"
                />
              </div>

              {importText.trim() && (
                <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: '10px', padding: '12px', marginTop: '8px' }}>
                  <div className="flex items-center gap-2" style={{ fontSize: '0.85rem', fontWeight: 700 }}>
                    {importValidRows.length} van {importPreview.length} rijen klaar om te importeren
                  </div>
                  {importPreview.length > importValidRows.length && (
                    <div className="flex items-center gap-1" style={{ fontSize: '0.75rem', color: 'var(--warning)', marginTop: '4px' }}>
                      <AlertTriangle size={12} /> {importPreview.length - importValidRows.length} overgeslagen (ontbrekende gegevens of al bestaand telefoonnummer)
                    </div>
                  )}
                  <div style={{ maxHeight: '160px', overflowY: 'auto', marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {importPreview.slice(0, 25).map((r, i) => (
                      <div key={i} style={{ fontSize: '0.75rem', display: 'flex', justifyContent: 'space-between', gap: '8px', opacity: r.valid ? 1 : 0.5 }}>
                        <span>{r.name || '(geen naam)'} · {r.phone || '(geen telefoon)'}</span>
                        <span style={{ color: r.valid ? 'var(--success)' : 'var(--danger)' }}>
                          {r.valid ? 'ok' : r.duplicate ? 'dubbel' : r.problems.join(', ')}
                        </span>
                      </div>
                    ))}
                    {importPreview.length > 25 && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>+ {importPreview.length - 25} meer...</div>}
                  </div>
                </div>
              )}

              <div className="flex gap-2" style={{ marginTop: '20px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowImport(false)} style={{ flex: 1 }}>Annuleren</button>
                <button type="button" className="btn btn-secondary" onClick={handleImport} disabled={importing || !importValidRows.length} style={{ flex: 1 }}>
                  {importing ? 'Importeren...' : `Importeer ${importValidRows.length || ''} sollicitant${importValidRows.length === 1 ? '' : 'en'}`}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* v107: medewerkersaccount aanmaken */}
      <EmployeeModal
        isOpen={showNewAccount}
        onClose={() => setShowNewAccount(false)}
        onAdd={handleNieuwAccount}
        title={profile?.role === 'recruiter' ? 'Nieuw planning-account' : 'Nieuw account'}
        allowedRoles={rollenVoorMaker(profile)}
      />

      {/* v56: bronnen beheren */}
      <ManageSourcesModal
        isOpen={showSources}
        onClose={() => setShowSources(false)}
        sources={managedSources}
        counts={sourceCounts}
        onAdd={addSource}
        onRename={async (id, name) => { await renameSource(id, name); fetchLeads() }}
        onRemove={removeSource}
      />
    </motion.div>
  )
}
