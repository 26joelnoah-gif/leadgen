import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import {
  ChevronLeft, ChevronRight,
  Lock, Trash2, User,
  RefreshCw, Filter, List, Grid, CalendarDays, CalendarPlus, Users
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../components/Toast'
import Header from '../components/Header'
import LoadingSpinner from '../components/LoadingSpinner'
import BlockTimeModal from '../components/BlockTimeModal'
import LeadDetailModal from '../components/LeadDetailModal'
import { appointmentMinutes, appointmentLabel, WERKTIJDEN } from '../lib/appointmentConfig'
import AppointmentModal from '../components/AppointmentModal'
import { findAppointmentConflict, outcomeInfo, sentimentInfo, leadAddressText, navigationUrl } from '../lib/appointments'
import PersonSelect from '../components/PersonSelect' // v102
import GoogleAgendaKoppeling from '../components/GoogleAgendaKoppeling' // v114
import AfspraakInplannenModal from '../components/agenda/AfspraakInplannenModal' // v165
import { kleurVoor } from '../lib/agendaKleuren' // v165

function startOfWeek(date) {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1) // Maandag als begin
  d.setDate(diff)
  d.setHours(0, 0, 0, 0)
  return d
}

function addDays(d, days) {
  const next = new Date(d)
  next.setDate(next.getDate() + days)
  return next
}

function pad(n) { return String(n).padStart(2, '0') }

function formatTime(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatDateNl(d) {
  return d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
}

// Google Calendar-achtige weekgrid: uren op de y-as, dagen op de x-as.
// v165: de hele dag past in 1 scherm. Standaard 08:00-19:00; ligt er iets
// buiten, dan rekt het bereik mee. De hoogte per uur rekent zich uit naar de
// ruimte op het scherm (minimaal MIN_UUR_PX, daarna scrollt de grid).
const STD_START_UUR = 8
const STD_EIND_UUR = 20 // v177: werktijd loopt tot 20:00 // exclusief - laatste getekende lijn
const MIN_UUR_PX = 26
const MAX_UUR_PX = 72
const SNAP_MIN = 15

function minutesSinceMidnight(d) {
  return d.getHours() * 60 + d.getMinutes()
}

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)) }

// Verdeelt items van 1 dag over kolommen zodat overlappende afspraken/
// blokkades naast elkaar komen te staan i.p.v. over elkaar heen (zoals
// Google Calendar dat ook doet).
function layoutDayItems(items) {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
  const clusters = []
  let current = []
  let clusterEnd = -Infinity
  sorted.forEach(it => {
    if (current.length && it.startMin >= clusterEnd) {
      clusters.push(current)
      current = []
      clusterEnd = -Infinity
    }
    current.push(it)
    clusterEnd = Math.max(clusterEnd, it.endMin)
  })
  if (current.length) clusters.push(current)

  const positioned = []
  clusters.forEach(cluster => {
    const columnEnds = []
    const colOf = new Map()
    cluster.forEach(it => {
      let placed = false
      for (let c = 0; c < columnEnds.length; c++) {
        if (columnEnds[c] <= it.startMin) { columnEnds[c] = it.endMin; colOf.set(it.id, c); placed = true; break }
      }
      if (!placed) { columnEnds.push(it.endMin); colOf.set(it.id, columnEnds.length - 1) }
    })
    const numCols = columnEnds.length
    cluster.forEach(it => positioned.push({ ...it, col: colOf.get(it.id), numCols }))
  })
  return positioned
}

export default function Agenda() {
  const { user, profile, effectiveRole } = useAuth()
  const toast = useToast()

  const [currentWeekStart, setCurrentWeekStart] = useState(() => startOfWeek(new Date()))
  const [viewMode, setViewMode] = useState('week') // 'week' | 'list'
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(() => new Date())

  const [accountmanagers, setAccountmanagers] = useState([])
  const [selectedAmId, setSelectedAmId] = useState('all')

  const [appointments, setAppointments] = useState([])
  const [blockedSlots, setBlockedSlots] = useState([])

  const [showBlockModal, setShowBlockModal] = useState(false)
  const [blockModalDate, setBlockModalDate] = useState(null)
  const [detailLead, setDetailLead] = useState(null)
  // v97: afspraakpopup (navigatie, afboeken, verplaatsen, verwijderen)
  const [apptLead, setApptLead] = useState(null)
  // Project-conventie: geen window.confirm, klik nogmaals om te bevestigen (zelfde patroon als Admin > Prullenbak)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  // v165: afspraak inplannen door op een tijd te klikken (admin/manager)
  const [klikKeuze, setKlikKeuze] = useState(null) // { x, y, date, amId }
  const [planDatum, setPlanDatum] = useState(null)
  const [planAmId, setPlanAmId] = useState(null)
  // v165: meerdere agenda's over elkaar (admin/manager). null = nog niet gezet = iedereen
  const [zichtbaar, setZichtbaar] = useState(null)
  const [vrijModus, setVrijModus] = useState('iedereen') // 'uit' | 'iedereen' | 'iemand'
  const [uurPx, setUurPx] = useState(40)
  const scrollRef = useRef(null)

  const isRealAdmin = profile?.role === 'admin'
  const isAm = profile?.role === 'accountmanager' || effectiveRole === 'accountmanager'
  // v97: alleen admin en manager mogen afspraken verplaatsen of verwijderen
  const canManage = profile?.role === 'admin' || profile?.role === 'manager'
  // v165: over elkaar leggen kan alleen admin/manager, niet in werkmodus accountmanager
  const overlay = canManage && !isAm

  // Klok voor de rode "nu"-lijn, elke minuut bijgewerkt
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  // Haal accountmanagers op
  const fetchAccountmanagers = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, role')
        .in('role', ['accountmanager', 'admin'])
        .is('deleted_at', null)
        .order('full_name')

      if (!error && data) {
        setAccountmanagers(data)
      }
    } catch (err) {
      console.error('Fout bij ophalen accountmanagers:', err)
    }
  }, [])

  // v94-fix: een accountmanager (ook een admin die via de rol-pill "werkt als"
  // accountmanager) ziet standaard ALLEEN zijn eigen agenda, nooit die van
  // collega's - dat kon eerder omdat de select-query van bovenstaande lijst
  // soms later klaar was dan de eerste keer laden, waardoor selectedAmId op
  // 'all' bleef staan. Nu zet dit los effect het altijd meteen goed, ook bij
  // het wisselen van werkmodus. Via het "AM:"-filter hierboven kan een
  // accountmanager zelf nog altijd naar een collega's agenda schakelen; een
  // gewone beller of admin ziet standaard gewoon iedereen (nodig om voor
  // meerdere accountmanagers een afspraak te kunnen inplannen).
  useEffect(() => {
    setSelectedAmId(isAm ? (user?.id || 'all') : 'all')
  }, [isAm, user?.id])

  // Haal afspraken en blokkades op voor de huidige week (met ruime marge)
  const fetchData = useCallback(async () => {
    setLoading(true)
    const rangeStart = addDays(currentWeekStart, -1).toISOString()
    const rangeEnd = addDays(currentWeekStart, 8).toISOString()

    try {
      // 1. Leads met afspraak
      // Alleen projecten met campaigns.appointment_scheduling_enabled horen in
      // deze accountmanager-agenda thuis (v91). Sollicitanten uit recruitment-
      // projecten (type 'recruitment') krijgen ook appointment_at + status
      // 'afspraak_gemaakt' voor hun gesprek, maar horen NIET in deze agenda -
      // elk project heeft zijn eigen agenda. Daarom hier een !inner-join op
      // lead_lists/campaigns zodat we op die vlag kunnen filteren.
      let leadsQuery = supabase
        .from('leads')
        .select(`
          id, name, contact_person, phone, email, status, appointment_at, notes,
          assigned_to, lead_list_id, sale_date,
          address, house_number, postal_code, city,
          appointment_sentiment, appointment_outcome, appointment_outcome_at,
          appointment_by, appointment_commission, appointment_type, appointment_meet_link, appointment_approved,
          lead_lists!inner(id, name, campaign_id, campaigns!inner(id, name, appointment_scheduling_enabled))
        `)
        .in('status', ['afspraak_gemaakt', 'deal'])
        .eq('lead_lists.campaigns.appointment_scheduling_enabled', true)
        .gte('appointment_at', rangeStart)
        .lte('appointment_at', rangeEnd)
        .is('deleted_at', null)

      if (!overlay && selectedAmId !== 'all') {
        leadsQuery = leadsQuery.eq('assigned_to', selectedAmId)
      }

      const { data: leadsData, error: leadsErr } = await leadsQuery
      if (leadsErr) throw leadsErr

      // 2. Tijdsblokkades
      let blocksQuery = supabase
        .from('agenda_blocks')
        .select('*')
        .gte('start_at', rangeStart)
        .lte('start_at', rangeEnd)

      if (!overlay && selectedAmId !== 'all') {
        blocksQuery = blocksQuery.eq('user_id', selectedAmId)
      }

      const { data: blocksData, error: blocksErr } = await blocksQuery
      if (blocksErr) throw blocksErr

      setAppointments(leadsData || [])
      setBlockedSlots(blocksData || [])
    } catch (err) {
      console.error('Fout bij ophalen agenda:', err)
      toast('Kon agenda niet verversen', 'error')
    } finally {
      setLoading(false)
    }
  }, [currentWeekStart, selectedAmId, toast, overlay])

  useEffect(() => {
    fetchAccountmanagers()
  }, [fetchAccountmanagers])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Realtime subscription voor agenda_blocks
  useEffect(() => {
    const channel = supabase.channel('agenda-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agenda_blocks' }, () => {
        fetchData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => {
        fetchData()
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [fetchData])

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => addDays(currentWeekStart, i))
  }, [currentWeekStart])

  // Blokkade verwijderen
  async function handleDeleteBlock(blockId) {
    try {
      const { error } = await supabase.from('agenda_blocks').delete().eq('id', blockId)
      if (error) throw error
      toast('Tijdsblokkade verwijderd', 'success')
      setBlockedSlots(prev => prev.filter(b => b.id !== blockId))
    } catch (err) {
      toast(err.message || 'Kon blokkade niet verwijderen', 'error')
    } finally {
      setConfirmDeleteId(null)
    }
  }

  // v165: welke agenda's staan aan (alleen in overlay-modus)
  const isZichtbaar = useCallback((personId) => {
    if (!overlay || zichtbaar === null) return true
    return zichtbaar.has(personId)
  }, [overlay, zichtbaar])
  const zichtbareAppointments = useMemo(() => appointments.filter(l => isZichtbaar(l.assigned_to)), [appointments, isZichtbaar])
  const zichtbareBlocks = useMemo(() => blockedSlots.filter(b => isZichtbaar(b.user_id)), [blockedSlots, isZichtbaar])
  const kleurVanPersoon = useMemo(() => {
    const m = {}
    accountmanagers.forEach((am, i) => { m[am.id] = kleurVoor(i) })
    return m
  }, [accountmanagers])
  const zichtbareMensen = useMemo(() => (
    accountmanagers.filter(am => (overlay ? isZichtbaar(am.id) : (selectedAmId === 'all' || am.id === selectedAmId)))
  ), [accountmanagers, overlay, isZichtbaar, selectedAmId])

  // Items per dag indelen (voor de weekgrid, met start/eind in minuten)
  const itemsByDay = useMemo(() => {
    const map = weekDays.map(() => [])
    weekDays.forEach((day, dayIdx) => {
      const dayStr = day.toDateString()

      zichtbareAppointments.forEach(l => {
        if (!l.appointment_at) return
        const at = new Date(l.appointment_at)
        if (at.toDateString() !== dayStr) return
        const startMin = minutesSinceMidnight(at)
        map[dayIdx].push({
          kind: 'appointment',
          id: `a-${l.id}`,
          leadId: l.id,
          at,
          startMin,
          endMin: startMin + appointmentMinutes(l), // v124: duur per soort
          lead: l
        })
      })

      zichtbareBlocks.forEach(b => {
        if (!b.start_at) return
        const at = new Date(b.start_at)
        if (at.toDateString() !== dayStr) return
        const end = new Date(b.end_at)
        map[dayIdx].push({
          kind: 'block',
          id: `b-${b.id}`,
          blockId: b.id,
          at,
          end,
          startMin: minutesSinceMidnight(at),
          endMin: minutesSinceMidnight(at) + Math.max(15, (end - at) / 60000),
          block: b
        })
      })
    })
    return map.map(layoutDayItems)
  }, [weekDays, zichtbareAppointments, zichtbareBlocks])

  // v165: bereik van de grid (standaard 08-19, rekt mee met wat er staat)
  const { gridStartMin, gridEndMin } = useMemo(() => {
    let startUur = STD_START_UUR
    let eindUur = STD_EIND_UUR
    itemsByDay.forEach(items => items.forEach(it => {
      startUur = Math.min(startUur, Math.floor(it.startMin / 60))
      eindUur = Math.max(eindUur, Math.ceil(Math.min(it.endMin, 24 * 60) / 60))
    }))
    return { gridStartMin: Math.max(0, startUur) * 60, gridEndMin: Math.min(24, eindUur) * 60 }
  }, [itemsByDay])
  const gridTotalMin = gridEndMin - gridStartMin
  const pxPerMin = uurPx / 60
  const gridHeight = gridTotalMin * pxPerMin
  const urenLijst = useMemo(() => Array.from({ length: gridTotalMin / 60 }, (_, i) => gridStartMin / 60 + i), [gridStartMin, gridTotalMin])

  // v165: hoogte per uur = vrije ruimte op het scherm / aantal uren
  useEffect(() => {
    function meet() {
      const el = scrollRef.current
      if (!el) return
      const top = el.getBoundingClientRect().top
      const ruimte = window.innerHeight - top - 16
      const uren = gridTotalMin / 60
      setUurPx(clamp(Math.floor(ruimte / uren), MIN_UUR_PX, MAX_UUR_PX))
    }
    meet()
    window.addEventListener('resize', meet)
    return () => window.removeEventListener('resize', meet)
  }, [gridTotalMin, loading, viewMode, overlay])

  // v165: bezette tijd per persoon (afspraken + blokkades), voor de vrije-tijdbanden
  const bezetPerDag = useMemo(() => weekDays.map(day => {
    const dayStr = day.toDateString()
    const m = {}
    const voeg = (id, s, e) => { (m[id] ||= []).push([s, e]) }
    zichtbareAppointments.forEach(l => {
      if (!l.appointment_at) return
      const at = new Date(l.appointment_at)
      if (at.toDateString() !== dayStr) return
      const s = minutesSinceMidnight(at)
      voeg(l.assigned_to, s, s + appointmentMinutes(l))
    })
    zichtbareBlocks.forEach(b => {
      const at = new Date(b.start_at)
      if (at.toDateString() !== dayStr) return
      const s = minutesSinceMidnight(at)
      voeg(b.user_id, s, s + Math.max(15, (new Date(b.end_at) - at) / 60000))
    })
    return m
  }), [weekDays, zichtbareAppointments, zichtbareBlocks])

  const vrijeMensenOp = useCallback((dayIdx, startMin, eindMin) => {
    const bezet = bezetPerDag[dayIdx] || {}
    return zichtbareMensen.filter(p => !(bezet[p.id] || []).some(([s, e]) => s < eindMin && e > startMin))
  }, [bezetPerDag, zichtbareMensen])

  const vrijeBanden = useMemo(() => {
    if (!overlay || vrijModus === 'uit' || zichtbareMensen.length === 0) return weekDays.map(() => [])
    const nuMs = now.getTime()
    return weekDays.map((day, dayIdx) => {
      if (!WERKTIJDEN.dagen.includes(day.getDay())) return []
      const banden = []
      let open = null
      for (let t = WERKTIJDEN.startMin; t < WERKTIJDEN.eindMin; t += SNAP_MIN) {
        const slot = new Date(day); slot.setHours(0, t, 0, 0)
        const vrij = vrijeMensenOp(dayIdx, t, t + SNAP_MIN).length
        const ok = slot.getTime() + SNAP_MIN * 60000 > nuMs &&
          (vrijModus === 'iedereen' ? vrij === zichtbareMensen.length : vrij >= 1)
        if (ok && !open) open = { s: t, e: t + SNAP_MIN }
        else if (ok && open) open.e = t + SNAP_MIN
        else if (!ok && open) { banden.push(open); open = null }
      }
      if (open) banden.push(open)
      return banden
    })
  }, [overlay, vrijModus, zichtbareMensen, weekDays, vrijeMensenOp, now])

  function toggleZichtbaar(id) {
    setZichtbaar(prev => {
      const basis = prev === null ? new Set(accountmanagers.map(a => a.id)) : new Set(prev)
      if (basis.has(id)) basis.delete(id); else basis.add(id)
      return basis
    })
  }

  // Simpele lijst per dag (voor de lijstweergave, ongewijzigd)
  function getItemsForDay(date) {
    const dayStr = date.toDateString()

    const dayAppointments = appointments.filter(l => {
      if (!l.appointment_at) return false
      return new Date(l.appointment_at).toDateString() === dayStr
    }).map(l => ({
      kind: 'appointment',
      id: l.id,
      at: new Date(l.appointment_at),
      lead: l
    }))

    const dayBlocks = blockedSlots.filter(b => {
      if (!b.start_at) return false
      return new Date(b.start_at).toDateString() === dayStr
    }).map(b => ({
      kind: 'block',
      id: b.id,
      at: new Date(b.start_at),
      end: new Date(b.end_at),
      block: b
    }))

    return [...dayAppointments, ...dayBlocks].sort((a, b) => a.at - b.at)
  }

  const amMap = useMemo(() => {
    const map = {}
    accountmanagers.forEach(am => { map[am.id] = am.full_name })
    return map
  }, [accountmanagers])

  // ---- Drag & drop: een afspraak of blokkade verslepen naar een ander
  // moment (dag + tijd), zoals in Google Calendar. Muis-gebaseerd (geen
  // externe library nodig): mousedown start het slepen pas na een kleine
  // beweging, zodat een gewone klik nog steeds de leadkaart/detail opent.
  const gridBodyRef = useRef(null)
  const dragStateRef = useRef(null)
  const [dragPreview, setDragPreview] = useState(null) // { itemId, dayIdx, startMin }
  const [savingDragId, setSavingDragId] = useState(null)

  const handleItemMouseDown = useCallback((e, item, dayIdx) => {
    if (e.button !== 0) return
    // v97: afspraken slepen mag alleen admin/manager; anderen klikken alleen (popup)
    const mayDrag = item.kind !== 'appointment' || canManage
    const gridEl = gridBodyRef.current
    if (!gridEl) return
    const gridRect = gridEl.getBoundingClientRect()
    dragStateRef.current = {
      item,
      startDayIdx: dayIdx,
      pointerStartX: e.clientX,
      pointerStartY: e.clientY,
      grabOffsetMin: (e.clientY - gridRect.top) / pxPerMin - (item.startMin - gridStartMin),
      moved: false,
      gridRect
    }

    const handleMove = (ev) => {
      const ds = dragStateRef.current
      if (!ds) return
      const dx = ev.clientX - ds.pointerStartX
      const dy = ev.clientY - ds.pointerStartY
      if (!ds.moved && Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      if (!mayDrag) return
      ds.moved = true

      const colWidth = ds.gridRect.width / 7
      const dayIdxNew = clamp(Math.floor((ev.clientX - ds.gridRect.left) / colWidth), 0, 6)
      const rawMin = ((ev.clientY - ds.gridRect.top) / pxPerMin - ds.grabOffsetMin)
      const snapped = clamp(Math.round(rawMin / SNAP_MIN) * SNAP_MIN, 0, gridTotalMin - SNAP_MIN)
      setDragPreview({ itemId: ds.item.id, dayIdx: dayIdxNew, startMin: gridStartMin + snapped })
    }

    const handleUp = async (ev) => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      const ds = dragStateRef.current
      dragStateRef.current = null
      setDragPreview(null)
      if (!ds) return

      if (!ds.moved) {
        // Geen sleep, gewone klik - open het detail
        if (ds.item.kind === 'appointment') setApptLead(ds.item.lead)
        return
      }

      const colWidth = ds.gridRect.width / 7
      const dayIdxNew = clamp(Math.floor((ev.clientX - ds.gridRect.left) / colWidth), 0, 6)
      const rawMin = ((ev.clientY - ds.gridRect.top) / pxPerMin - ds.grabOffsetMin)
      const snapped = clamp(Math.round(rawMin / SNAP_MIN) * SNAP_MIN, 0, gridTotalMin - SNAP_MIN)
      const newStartMin = gridStartMin + snapped

      const newDate = addDays(currentWeekStart, dayIdxNew)
      newDate.setHours(0, newStartMin, 0, 0)

      // Niets veranderd? Dan niets opslaan.
      if (dayIdxNew === ds.startDayIdx && newStartMin === ds.item.startMin) return

      setSavingDragId(ds.item.id)
      try {
        if (ds.item.kind === 'appointment') {
          // v97: niet slepen op een moment waar de accountmanager al bezet is
          const conflict = await findAppointmentConflict({ amId: ds.item.lead.assigned_to, start: newDate, excludeLeadId: ds.item.leadId, type: ds.item.lead.appointment_type })
          if (conflict) {
            toast(`${conflict}. Afspraak niet verplaatst.`, 'error', 7000)
            return
          }
          const { error } = await supabase
            .from('leads')
            .update({ appointment_at: newDate.toISOString() })
            .eq('id', ds.item.leadId)
          if (error) throw error
          setAppointments(prev => prev.map(a => a.id === ds.item.leadId ? { ...a, appointment_at: newDate.toISOString() } : a))
          toast(`Afspraak verplaatst naar ${formatDateNl(newDate)} ${formatTime(newDate.toISOString())}`, 'success')
        } else {
          const durationMs = ds.item.end.getTime() - ds.item.at.getTime()
          const newEnd = new Date(newDate.getTime() + durationMs)
          const { error } = await supabase
            .from('agenda_blocks')
            .update({ start_at: newDate.toISOString(), end_at: newEnd.toISOString() })
            .eq('id', ds.item.blockId)
          if (error) throw error
          setBlockedSlots(prev => prev.map(b => b.id === ds.item.blockId ? { ...b, start_at: newDate.toISOString(), end_at: newEnd.toISOString() } : b))
          toast('Blokkade verplaatst', 'success')
        }
      } catch (err) {
        console.error('Verplaatsen mislukt:', err)
        toast(err.message || 'Kon niet verplaatsen', 'error')
        fetchData()
      } finally {
        setSavingDragId(null)
      }
    }

    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
  }, [currentWeekStart, toast, fetchData, canManage, pxPerMin, gridStartMin, gridTotalMin])

  // Klikken op een leeg stuk van de grid. v165: admin/manager kiest dan
  // tussen afspraak inplannen en tijd blokkeren; anderen blokkeren direct.
  function handleGridClick(e, dayIdx) {
    if (dragStateRef.current?.moved) return // was een sleep, geen klik
    const gridEl = gridBodyRef.current
    if (!gridEl) return
    const gridRect = gridEl.getBoundingClientRect()
    const rawMin = (e.clientY - gridRect.top) / pxPerMin
    const snapped = clamp(Math.floor(rawMin / SNAP_MIN) * SNAP_MIN, 0, gridTotalMin - SNAP_MIN)
    const startMin = gridStartMin + snapped
    const clickDate = addDays(currentWeekStart, dayIdx)
    clickDate.setHours(0, startMin, 0, 0)
    if (!canManage) {
      setBlockModalDate(clickDate)
      setShowBlockModal(true)
      return
    }
    // Voorstel accountmanager: wie op dat moment vrij is (eerste in de lijst)
    const vrij = vrijeMensenOp(dayIdx, startMin, startMin + 60)
    const amId = vrij[0]?.id || zichtbareMensen[0]?.id || null
    setKlikKeuze({ x: e.clientX, y: e.clientY, date: clickDate, amId, vrij: vrij.map(p => p.full_name) })
  }

  const nowMin = minutesSinceMidnight(now)
  const showNowLine = nowMin >= gridStartMin && nowMin <= gridEndMin
  const nowLineTop = (nowMin - gridStartMin) * pxPerMin

  return (
    <>
      <Header />
      <main className="container pb-12" style={{ maxWidth: '1440px' }}>
        {/* Header & Titel */}
        <div className="flex justify-between items-center mb-3 pt-3" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 className="page-title flex items-center gap-2" style={{ margin: 0 }}>
              <CalendarDays size={26} className="text-primary" /> Agenda &amp; Afspraken
            </h1>
            <p className="page-subtitle text-xs" style={{ margin: '4px 0 0' }}>
              Klik op een afspraak om hem te openen.{canManage ? ' Klik op een lege tijd om een afspraak in te plannen. Sleep om te verzetten.' : ' Klik op een lege tijd om die te blokkeren.'}
            </p>
          </div>

          <div className="flex gap-2 items-center" style={{ flexWrap: 'wrap' }}>
            {/* Accountmanager filter */}
            {!overlay && (isRealAdmin || accountmanagers.length > 1) && (
              <div className="flex items-center gap-2 bg-elevated px-3 py-1.5 rounded-lg border border-border">
                <Filter size={14} className="text-muted" />
                <span className="text-xs text-muted font-bold uppercase">AM:</span>
                <PersonSelect
                  people={accountmanagers}
                  value={selectedAmId}
                  onChange={id => setSelectedAmId(id)}
                  extraOptions={[{ value: 'all', label: `Alle accountmanagers (${accountmanagers.length})` }]}
                  className="form-dark text-xs"
                  style={{ padding: '2px 6px', border: 'none', background: 'transparent', minWidth: 160 }}
                />
              </div>
            )}

            {/* Weergave toggle */}
            <div className="flex bg-elevated rounded-lg p-0.5 border border-border">
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`btn btn-sm ${viewMode === 'week' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '5px 10px', fontSize: '0.75rem', borderRadius: '6px' }}
                title="Weekoverzicht"
              >
                <Grid size={14} /> Week
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`btn btn-sm ${viewMode === 'list' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '5px 10px', fontSize: '0.75rem', borderRadius: '6px' }}
                title="Lijstweergave"
              >
                <List size={14} /> Lijst
              </button>
            </div>

            {/* v165: nieuwe afspraak (admin/manager) */}
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  const d = new Date()
                  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0)
                  setPlanAmId(zichtbareMensen.length === 1 ? zichtbareMensen[0].id : null)
                  setPlanDatum(d)
                }}
                className="btn btn-primary btn-sm"
                style={{ fontWeight: 800, padding: '7px 14px' }}
              >
                <CalendarPlus size={15} /> Afspraak
              </button>
            )}

            {/* Tijd blokkeren knop */}
            <button
              type="button"
              onClick={() => {
                const d = new Date()
                d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0)
                setBlockModalDate(d)
                setShowBlockModal(true)
              }}
              className="btn btn-secondary btn-sm"
              style={{ fontWeight: 800, padding: '7px 14px' }}
            >
              <Lock size={15} /> Tijd blokkeren
            </button>

            <button
              type="button"
              onClick={fetchData}
              disabled={loading}
              className="btn btn-outline btn-sm"
              title="Vernieuwen"
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </div>


        {/* Weeknavigatie balk */}
        <div className="glass-panel p-2 mb-3 flex justify-between items-center border border-border" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentWeekStart(prev => addDays(prev, -7))}
              className="btn btn-outline btn-sm"
              style={{ padding: '6px 10px' }}
            >
              <ChevronLeft size={16} /> Vorige week
            </button>
            <button
              type="button"
              onClick={() => setCurrentWeekStart(startOfWeek(new Date()))}
              className="btn btn-outline btn-sm"
              style={{ padding: '6px 12px', fontWeight: 700 }}
            >
              Vandaag
            </button>
            <button
              type="button"
              onClick={() => setCurrentWeekStart(prev => addDays(prev, 7))}
              className="btn btn-outline btn-sm"
              style={{ padding: '6px 10px' }}
            >
              Volgende week <ChevronRight size={16} />
            </button>
          </div>

          <div className="font-bold text-sm text-body">
            {formatDateNl(currentWeekStart)} &mdash; {formatDateNl(addDays(currentWeekStart, 6))}
          </div>

          <div className="flex gap-4 text-xs font-semibold">
            <span className="flex items-center gap-1.5 text-primary">
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--primary)' }} />
              {zichtbareAppointments.length} {zichtbareAppointments.length === 1 ? 'afspraak' : 'afspraken'}
            </span>
            <span className="flex items-center gap-1.5 text-warning">
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--warning)' }} />
              {zichtbareBlocks.length} {zichtbareBlocks.length === 1 ? 'blokkade' : 'blokkades'}
            </span>
          </div>
        </div>

        {/* v165: agenda's over elkaar leggen (admin/manager) */}
        {overlay && viewMode === 'week' && accountmanagers.length > 0 && (
          <div className="flex items-center mb-3" style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className="text-xs text-muted font-bold flex items-center gap-1" style={{ marginRight: 4 }}><Users size={14} /> Agenda's:</span>
            {accountmanagers.map(am => {
              const aan = isZichtbaar(am.id)
              const kleur = kleurVanPersoon[am.id]
              return (
                <button key={am.id} type="button" onClick={() => toggleZichtbaar(am.id)}
                  title={aan ? 'Klik om te verbergen' : 'Klik om te tonen'}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                    border: `1px solid ${aan ? kleur : 'var(--border)'}`, background: aan ? `color-mix(in srgb, ${kleur} 14%, transparent)` : 'transparent',
                    color: aan ? 'var(--text-primary)' : 'var(--text-muted)'
                  }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: aan ? kleur : 'transparent', border: `2px solid ${kleur}` }} />
                  {am.full_name || am.email}
                </button>
              )
            })}
            <button type="button" className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem', padding: '3px 8px' }}
              onClick={() => setZichtbaar(null)}>Iedereen</button>
            <button type="button" className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem', padding: '3px 8px' }}
              onClick={() => setZichtbaar(new Set())}>Niemand</button>
            <div className="flex bg-elevated rounded-lg p-0.5 border border-border" style={{ marginLeft: 'auto' }} title="Groen = vrije tijd binnen werktijden">
              {[['iedereen', 'Iedereen vrij'], ['iemand', 'Iemand vrij'], ['uit', 'Geen']].map(([k, lbl]) => (
                <button key={k} type="button" onClick={() => setVrijModus(k)}
                  className={`btn btn-sm ${vrijModus === k ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ padding: '3px 9px', fontSize: '0.72rem', borderRadius: 6 }}>{lbl}</button>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="p-12 text-center">
            <LoadingSpinner size="lg" />
            <div className="text-muted text-xs mt-3">Agenda laden...</div>
          </div>
        ) : viewMode === 'week' ? (
          /* WEEK WEERGAVE - GOOGLE CALENDAR-ACHTIGE TIJDGRID */
          <div className="glass-panel border border-border" style={{ borderRadius: '12px', overflow: 'hidden' }}>
            {/* Dagkoppen */}
            <div style={{ display: 'grid', gridTemplateColumns: '56px repeat(7, 1fr)', borderBottom: '1px solid var(--border)' }}>
              <div />
              {weekDays.map(day => {
                const isToday = day.toDateString() === new Date().toDateString()
                return (
                  <div
                    key={day.toISOString()}
                    style={{
                      padding: '8px 6px',
                      textAlign: 'center',
                      background: isToday ? 'rgba(59, 130, 246, 0.15)' : 'var(--bg-elevated)',
                      borderLeft: '1px solid var(--border)'
                    }}
                  >
                    <div style={{
                      fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px',
                      color: isToday ? 'var(--primary)' : 'var(--text-main)'
                    }}>
                      {day.toLocaleDateString('nl-NL', { weekday: 'short' })}
                    </div>
                    <div className="text-muted text-xs">
                      {day.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Scrollbare tijdgrid */}
            <div ref={scrollRef} style={{ maxHeight: `calc(100vh - 120px)`, overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '56px repeat(7, 1fr)', position: 'relative' }}>
                {/* Uur-labels kolom */}
                <div style={{ position: 'relative', height: gridHeight }}>
                  {urenLijst.map(h => (
                    <div
                      key={h}
                      style={{
                        position: 'absolute', top: Math.max(0, (h * 60 - gridStartMin) * pxPerMin - 7), right: 8,
                        fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 600
                      }}
                    >
                      {pad(h)}:00
                    </div>
                  ))}
                </div>

                {/* 7 dagkolommen, samen de sleep/klik-grid */}
                <div
                  ref={gridBodyRef}
                  style={{
                    gridColumn: '2 / span 7', display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)',
                    position: 'relative', height: gridHeight
                  }}
                >
                  {/* Urenlijnen (horizontaal, over alle dagen heen) */}
                  {urenLijst.map(h => (
                    <div
                      key={h}
                      style={{
                        position: 'absolute', left: 0, right: 0, top: (h * 60 - gridStartMin) * pxPerMin,
                        borderTop: '1px solid var(--border)', opacity: 0.6
                      }}
                    />
                  ))}

                  {/* Rode "nu"-lijn */}
                  {showNowLine && (
                    <div style={{ position: 'absolute', left: 0, right: 0, top: nowLineTop, zIndex: 5, pointerEvents: 'none' }}>
                      <div style={{ position: 'absolute', left: -4, top: -4, width: 8, height: 8, borderRadius: '50%', background: '#EF4444' }} />
                      <div style={{ borderTop: '2px solid #EF4444' }} />
                    </div>
                  )}

                  {weekDays.map((day, dayIdx) => (
                    <div
                      key={day.toISOString()}
                      onClick={e => handleGridClick(e, dayIdx)}
                      style={{
                        position: 'relative', borderLeft: '1px solid var(--border)', cursor: 'copy',
                        background: day.toDateString() === new Date().toDateString() ? 'rgba(59, 130, 246, 0.04)' : 'transparent'
                      }}
                      title={canManage ? 'Klik om een afspraak in te plannen of tijd te blokkeren' : 'Klik om een tijdvak te blokkeren op dit moment'}
                    >
                      {/* v165: banden met vrije tijd (iedereen / minstens 1 vrij) */}
                      {vrijeBanden[dayIdx].map(b => (
                        <div key={`v-${b.s}`} style={{
                          position: 'absolute', left: 1, right: 1, top: (b.s - gridStartMin) * pxPerMin, height: (b.e - b.s) * pxPerMin,
                          background: 'color-mix(in srgb, var(--success, #10B981) 13%, transparent)',
                          borderLeft: '3px solid color-mix(in srgb, var(--success, #10B981) 60%, transparent)',
                          pointerEvents: 'none', zIndex: 0
                        }} />
                      ))}
                      {itemsByDay[dayIdx].map(item => {
                        const isDragPreviewSource = dragPreview?.itemId === item.id
                        const displayDayIdx = isDragPreviewSource ? dragPreview.dayIdx : dayIdx
                        if (isDragPreviewSource && displayDayIdx !== dayIdx) return null // wordt in de doelkolom getekend

                        const top = ((isDragPreviewSource ? dragPreview.startMin : item.startMin) - gridStartMin) * pxPerMin
                        const height = Math.max(16, (item.endMin - item.startMin) * pxPerMin)
                        const widthPct = 100 / item.numCols
                        const leftPct = item.col * widthPct
                        const isSaving = savingDragId === item.id

                        if (item.kind === 'appointment') {
                          const l = item.lead
                          const amName = amMap[l.assigned_to] || 'Onbekend'
                          const oc = outcomeInfo(l.appointment_outcome)
                          const snt = sentimentInfo(l.appointment_sentiment)
                          // v165: over elkaar = kleur van de persoon, anders kleur van de uitkomst
                          const kleur = overlay ? (kleurVanPersoon[l.assigned_to] || '#3B82F6') : (oc ? oc.color : '#3B82F6')
                          const startLabel = isDragPreviewSource
                            ? `${pad(Math.floor(dragPreview.startMin / 60))}:${pad(dragPreview.startMin % 60)}`
                            : formatTime(l.appointment_at)
                          return (
                            <div
                              key={item.id}
                              onMouseDown={e => handleItemMouseDown(e, item, dayIdx)}
                              onClick={e => e.stopPropagation()}
                              style={{
                                position: 'absolute', top, height, left: `calc(${leftPct}% + 2px)`, width: `calc(${widthPct}% - 4px)`,
                                background: kleur,
                                border: `1px solid ${kleur}`,
                                borderRadius: '6px', padding: '4px 6px', overflow: 'hidden',
                                cursor: isSaving ? 'wait' : (canManage ? 'grab' : 'pointer'), color: '#fff', zIndex: isDragPreviewSource ? 20 : 2,
                                opacity: isSaving ? 0.6 : 1, boxShadow: isDragPreviewSource ? '0 4px 14px rgba(0,0,0,0.4)' : 'none',
                                transition: isDragPreviewSource ? 'none' : 'top 0.12s ease'
                              }}
                              title={`${appointmentLabel(l)} · ${l.name}${canManage ? ' · sleep om te verzetten' : ''}, klik om te openen`}
                            >
                              {height < 34 ? (
                                <div style={{ fontSize: '0.68rem', fontWeight: 800, lineHeight: 1.2 }} className="truncate">{startLabel} {l.name}</div>
                              ) : (<>
                              <div style={{ fontSize: '0.68rem', fontWeight: 800 }} className="truncate">{snt ? `${snt.emoji} ` : ''}{startLabel} · {oc ? oc.label : appointmentLabel(l)}</div>
                              <div style={{ fontSize: '0.72rem', fontWeight: 700 }} className="truncate">{l.name}</div>
                              </>)}
                              {height > 44 && l.contact_person && (
                                <div style={{ fontSize: '0.65rem', opacity: 0.9 }} className="truncate">
                                  <User size={9} style={{ verticalAlign: -1, marginRight: 2 }} />{l.contact_person}
                                </div>
                              )}
                              {height > 60 && (l.city || l.address) && (
                                <div style={{ fontSize: '0.62rem', opacity: 0.9 }} className="truncate">📍 {l.city || l.address}</div>
                              )}
                              {height > 76 && (overlay || selectedAmId === 'all') && (
                                <div style={{ fontSize: '0.6rem', opacity: 0.85, fontWeight: 700, marginTop: 2 }} className="truncate">👤 {amName}</div>
                              )}
                            </div>
                          )
                        }

                        // Geblokkeerd tijdvak
                        const b = item.block
                        const amName = amMap[b.user_id] || 'Accountmanager'
                        // v114: blokkades uit Google zijn een spiegel van de
                        // eigen agenda - hier niet te verzetten of te wissen.
                        const uitGoogle = b.bron === 'google'
                        return (
                          <div
                            key={item.id}
                            onMouseDown={e => { if (!uitGoogle) handleItemMouseDown(e, item, dayIdx) }}
                            onClick={e => e.stopPropagation()}
                            style={{
                              position: 'absolute', top, height, left: `calc(${leftPct}% + 2px)`, width: `calc(${widthPct}% - 4px)`,
                              background: uitGoogle
                                ? 'repeating-linear-gradient(45deg, rgba(148, 163, 184, 0.22), rgba(148, 163, 184, 0.22) 6px, rgba(148, 163, 184, 0.32) 6px, rgba(148, 163, 184, 0.32) 12px)'
                                : 'repeating-linear-gradient(45deg, rgba(245, 158, 11, 0.25), rgba(245, 158, 11, 0.25) 6px, rgba(245, 158, 11, 0.35) 6px, rgba(245, 158, 11, 0.35) 12px)',
                              border: uitGoogle ? '1px solid rgba(148, 163, 184, 0.7)' : '1px solid rgba(245, 158, 11, 0.7)',
                              ...(overlay && kleurVanPersoon[b.user_id] ? { borderLeft: `4px solid ${kleurVanPersoon[b.user_id]}` } : {}),
                              borderRadius: '6px', padding: '4px 6px', overflow: 'hidden',
                              cursor: uitGoogle ? 'default' : (isSaving ? 'wait' : 'grab'), zIndex: isDragPreviewSource ? 20 : 1,
                              opacity: isSaving ? 0.6 : 1, boxShadow: isDragPreviewSource ? '0 4px 14px rgba(0,0,0,0.4)' : 'none',
                              transition: isDragPreviewSource ? 'none' : 'top 0.12s ease'
                            }}
                            title={uitGoogle ? 'Bezet volgens je Google Agenda · pas dit aan in Google' : 'Geblokkeerd · sleep om te verzetten'}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                              <span style={{ fontSize: '0.65rem', fontWeight: 800, color: uitGoogle ? 'var(--text-muted)' : 'var(--warning)', display: 'flex', alignItems: 'center', gap: 3 }}>
                                <Lock size={10} /> {formatTime(b.start_at)}
                              </span>
                              {!uitGoogle && (
                              <button
                                type="button"
                                onMouseDown={e => e.stopPropagation()}
                                onClick={e => {
                                  e.stopPropagation()
                                  if (confirmDeleteId === b.id) { handleDeleteBlock(b.id) }
                                  else { setConfirmDeleteId(b.id) }
                                }}
                                className={confirmDeleteId === b.id ? 'text-error' : 'text-muted hover:text-error'}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: '0.6rem', fontWeight: 800 }}
                                title={confirmDeleteId === b.id ? 'Klik nogmaals om te bevestigen' : 'Blokkade opheffen'}
                              >
                                <Trash2 size={11} />
                              </button>
                              )}
                            </div>
                            {height > 30 && (
                              <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-main)', marginTop: 1 }} className="truncate">
                                {b.title || 'Geblokkeerd'}
                              </div>
                            )}
                            {height > 48 && (overlay || selectedAmId === 'all') && (
                              <div style={{ fontSize: '0.58rem', color: 'var(--text-muted)', fontWeight: 700, marginTop: 1 }} className="truncate">👤 {amName}</div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* LIJSTWEERGAVE */
          <div className="glass-panel p-6 border border-border">
            <h3 className="font-bold text-sm mb-4 uppercase tracking-wider text-muted">
              Overzicht deze week
            </h3>

            {appointments.length === 0 && blockedSlots.length === 0 ? (
              <div className="text-center py-12 text-muted italic text-sm">
                Geen afspraken of blokkades gevonden voor deze periode.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {[
                  ...appointments.map(a => ({ kind: 'appointment', at: new Date(a.appointment_at), data: a })),
                  ...blockedSlots.map(b => ({ kind: 'block', at: new Date(b.start_at), data: b }))
                ]
                  .sort((a, b) => a.at - b.at)
                  .map(item => {
                    if (item.kind === 'appointment') {
                      const l = item.data
                      const amName = amMap[l.assigned_to] || 'Onbekend'
                      const endLabel = formatTime(new Date(item.at.getTime() + appointmentMinutes(l) * 60000).toISOString())
                      return (
                        <div
                          key={`l-${l.id}`}
                          onClick={() => setApptLead(l)}
                          className="card glow-hover p-4 flex justify-between items-center cursor-pointer"
                          style={{ borderLeft: `4px solid ${outcomeInfo(l.appointment_outcome)?.color || 'var(--primary)'}`, gap: '12px', flexWrap: 'wrap' }}
                        >
                          <div className="flex items-center gap-4">
                            <div className="text-center min-w-[70px]">
                              <div className="text-xs font-bold text-primary">{formatDateNl(item.at)}</div>
                              <div className="text-base font-black text-body">{formatTime(l.appointment_at)}&ndash;{endLabel}</div>
                            </div>

                            <div>
                              <div className="font-bold text-body text-base flex items-center gap-2">
                                {l.name}
                                <span className="badge badge-info text-[10px]">{outcomeInfo(l.appointment_outcome)?.label || appointmentLabel(l)}</span>
                                {sentimentInfo(l.appointment_sentiment) && <span title={`Klant ${sentimentInfo(l.appointment_sentiment).label.toLowerCase()}`}>{sentimentInfo(l.appointment_sentiment).emoji}</span>}
                              </div>
                              <div className="text-xs text-muted mt-0.5 flex gap-3">
                                {l.contact_person && <span>👤 {l.contact_person}</span>}
                                {l.phone && <span>📞 {l.phone}</span>}
                                {l.lead_lists?.campaigns?.name && <span>🏷️ {l.lead_lists.campaigns.name}</span>}
                              </div>
                              {navigationUrl(l) && (
                                <a
                                  href={navigationUrl(l)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={e => e.stopPropagation()}
                                  className="text-xs text-primary font-bold"
                                  style={{ display: 'inline-block', marginTop: 4, textDecoration: 'none' }}
                                >
                                  📍 {leadAddressText(l)} · navigeer
                                </a>
                              )}
                            </div>
                          </div>

                          <div className="text-right">
                            <span className="text-xs text-muted block">Toegewezen aan:</span>
                            <span className="text-xs font-bold text-body">{amName}</span>
                          </div>
                        </div>
                      )
                    } else {
                      const b = item.data
                      const amName = amMap[b.user_id] || 'Accountmanager'
                      const uitGoogle = b.bron === 'google' // v114
                      return (
                        <div
                          key={`b-${b.id}`}
                          className="card p-4 flex justify-between items-center"
                          style={uitGoogle
                            ? { borderLeft: '4px solid rgba(148, 163, 184, 0.8)', background: 'rgba(148, 163, 184, 0.06)' }
                            : { borderLeft: '4px solid var(--warning)', background: 'rgba(245, 158, 11, 0.05)' }}
                        >
                          <div className="flex items-center gap-4">
                            <div className="text-center min-w-[70px]">
                              <div className="text-xs font-bold" style={{ color: uitGoogle ? 'var(--text-muted)' : 'var(--warning)' }}>{formatDateNl(item.at)}</div>
                              <div className="text-xs font-black text-body">{formatTime(b.start_at)} - {formatTime(b.end_at)}</div>
                            </div>

                            <div>
                              <div className="font-bold text-body flex items-center gap-2">
                                <Lock size={14} style={{ color: uitGoogle ? 'var(--text-muted)' : 'var(--warning)' }} /> {b.title || 'Geblokkeerd'}
                                <span className={uitGoogle ? 'badge text-[10px]' : 'badge badge-warning text-[10px]'}>
                                  {uitGoogle ? 'Google Agenda' : 'Blokkade'}
                                </span>
                              </div>
                              <div className="text-xs text-muted mt-0.5">
                                {uitGoogle
                                  ? 'Bezet volgens de eigen Google Agenda. Aanpassen doe je in Google.'
                                  : 'Geen afspraken mogelijk tijdens dit tijdvak'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <span className="text-xs text-muted block">Accountmanager:</span>
                              <span className="text-xs font-bold text-body">{amName}</span>
                            </div>
                            {!uitGoogle && (
                            <button
                              type="button"
                              onClick={() => {
                                if (confirmDeleteId === b.id) { handleDeleteBlock(b.id) }
                                else { setConfirmDeleteId(b.id) }
                              }}
                              className="btn btn-outline btn-sm text-error border-error/40 hover:bg-error/10"
                              title={confirmDeleteId === b.id ? 'Klik nogmaals om te bevestigen' : 'Blokkade opheffen'}
                            >
                              <Trash2 size={14} /> {confirmDeleteId === b.id ? 'Zeker? Klik nogmaals' : ''}
                            </button>
                            )}
                          </div>
                        </div>
                      )
                    }
                  })}
              </div>
            )}
          </div>
        )}

        {/* v114: Google Agenda koppelen (persoonlijk, per medewerker). v165: onder de agenda */}
        <div style={{ marginTop: 12 }}>
          <GoogleAgendaKoppeling onVeranderd={fetchData} />
        </div>

        {/* v165: keuze na klik op een lege tijd (admin/manager) */}
        {klikKeuze && (
          <div onClick={() => setKlikKeuze(null)} style={{ position: 'fixed', inset: 0, zIndex: 10500 }}>
            <div onClick={e => e.stopPropagation()} className="glass-panel" style={{
              position: 'fixed', left: Math.min(klikKeuze.x, window.innerWidth - 240), top: Math.min(klikKeuze.y, window.innerHeight - 170),
              width: 228, padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-card)', boxShadow: '0 8px 24px rgba(0,0,0,0.18)'
            }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, marginBottom: 2 }}>{formatDateNl(klikKeuze.date)} · {formatTime(klikKeuze.date.toISOString())}</div>
              <div className="text-muted" style={{ fontSize: '0.68rem', marginBottom: 8 }} title={klikKeuze.vrij.join(', ')}>
                {klikKeuze.vrij.length ? `Vrij: ${klikKeuze.vrij.join(', ')}` : 'Niemand van de getoonde agenda\'s is vrij'}
              </div>
              <button type="button" className="btn btn-primary btn-sm" style={{ width: '100%', marginBottom: 6, justifyContent: 'center' }}
                onClick={() => { setPlanAmId(klikKeuze.amId); setPlanDatum(klikKeuze.date); setKlikKeuze(null) }}>
                <CalendarPlus size={14} /> Afspraak inplannen
              </button>
              <button type="button" className="btn btn-outline btn-sm" style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => { setBlockModalDate(klikKeuze.date); setShowBlockModal(true); setKlikKeuze(null) }}>
                <Lock size={14} /> Tijd blokkeren
              </button>
            </div>
          </div>
        )}

        <AfspraakInplannenModal
          isOpen={!!planDatum}
          onClose={() => setPlanDatum(null)}
          onSaved={fetchData}
          initialDate={planDatum}
          people={accountmanagers}
          defaultAmId={planAmId}
        />

        {/* Modal voor blokkeren */}
        <BlockTimeModal
          isOpen={showBlockModal}
          onClose={() => setShowBlockModal(false)}
          onSaved={fetchData}
          initialDate={blockModalDate}
          accountmanagers={accountmanagers}
          defaultUserId={selectedAmId !== 'all' ? selectedAmId : user?.id}
        />

        {/* v97: afspraakpopup */}
        {apptLead && (
          <AppointmentModal
            lead={apptLead}
            accountmanagers={accountmanagers}
            canManage={canManage}
            onClose={() => setApptLead(null)}
            onOpenContactCard={(l) => { setApptLead(null); setDetailLead(l) }}
            onChanged={(id, updates, opts) => {
              if (opts?.removed) {
                setAppointments(prev => prev.filter(a => a.id !== id))
              } else {
                setAppointments(prev => prev.map(a => a.id === id ? { ...a, ...updates } : a))
                setApptLead(prev => prev && prev.id === id ? { ...prev, ...updates } : prev)
              }
            }}
          />
        )}

        {/* Contactkaart LeadDetailModal */}
        <LeadDetailModal
          isOpen={!!detailLead}
          onClose={() => setDetailLead(null)}
          lead={detailLead}
          assignedName={detailLead?.assigned_to ? (amMap[detailLead.assigned_to] || 'Collega') : ''}
          onUpdated={(id, updates) => {
            setAppointments(prev => prev.map(a => a.id === id ? { ...a, ...updates } : a))
          }}
        />
      </main>
    </>
  )
}
