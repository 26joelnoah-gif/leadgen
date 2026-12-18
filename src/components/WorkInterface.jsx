import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, Phone, Mail, MapPin, User, Building2,
  Calendar, Clock, AlertCircle, CheckCircle2,
  ChevronRight, ChevronDown, Copy, Save, Users, Target, Ban,
  BookOpen, Info, History, Tag, Maximize2, Minimize2, FileSignature,
  RefreshCw, AlertTriangle, ExternalLink, CalendarClock, Globe, Navigation, FileWarning, StickyNote, Home
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useLeads } from '../hooks/useLeads'
import { supabase } from '../lib/supabase'
import { normalizeWebsite, displayWebsite } from '../utils/urlUtils'
import { getStatusDetails, RECRUITMENT_LABELS } from '../utils/statusUtils'
import { OfferteBriefing } from './OfferteStatus'
import { MailStatusBriefing } from './MailStatus'
import OvergenomenBanner from './OvergenomenBanner' // v145
import { KlantBlok } from './Klanten' // v162
import { designVoor } from '../lib/design' // v148
import LeadPaneel from './belscherm/LeadPaneel' // v181
import BelHero from './belscherm/BelHero' // v149
import DoelChip from './belscherm/DoelChip' // v150
import BereikChip from './belscherm/BereikChip' // v150
import { useDagdoel } from '../hooks/useDagdoel' // v150

// v149: afboekingen zonder gesprek (eigen groep in het nieuwe belscherm)
// v166: vaste indeling afboekknoppen in design v2 (zie knoppenvoorstel 01-12)
const V2_NIET_IDS = ['geen_gehoor', 'voicemail', 'verkeerd_nummer']
const V2_TERUG_IDS = ['terugbelafspraak', 'later_bellen', 'onjuiste_timing', 'nieuw_kwartaal']
const V2_GEVAAR_IDS = ['blacklist']
const V2_VOORRANG = ['afspraak_gemaakt', 'monteur_ingepland', 'deal', 'bruto_deal', 'geen_interesse', 'wil_annuleren', 'remote_thuis']
const V2_LABELS = {
  geen_gehoor: 'Geen gehoor', voicemail: 'Voicemail', verkeerd_nummer: 'Verkeerd nummer',
  afspraak_gemaakt: 'Afspraak', deal: 'Deal', bruto_deal: 'Deal', geen_interesse: 'Geen interesse',
  monteur_ingepland: 'Monteur ingepland', wil_annuleren: 'Wil annuleren',
  terugbelafspraak: 'Afgesproken tijd', later_bellen: 'Later nog eens',
  onjuiste_timing: 'Slechte timing', nieuw_kwartaal: 'Volgend kwartaal',
  blacklist: 'Niet meer bellen', remote_thuis: 'Wil remote werken',
}
const zinsTekst = t => (t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : t)
import { useProjectTools, offerteHrefForLead, verduurzamingHrefForLead, vrijeOfferteHrefForLead } from '../hooks/useProjectTools'
import { useProjectMailService } from '../hooks/useProjectMailService'
import { mailSourceLabel, mailTypeLabel, bronKentAfspraken } from '../lib/mailSources'
import BronAfspraakModal from './BronAfspraakModal' // v154
import { CalendarCheck as CalendarCheckIcon } from 'lucide-react' // v154
import MailingserviceModal from './MailingserviceModal'
import MailOptInModal from './MailOptInModal' // v175
import { MailCheck } from 'lucide-react' // v175
import AgendaPickerModal from './AgendaPickerModal'
import { ComplianceLeadBlok, ComplianceMeldingModal } from './Compliance'
import { leadBelstatus, useProjectCompliance } from '../lib/compliance'
import { SENTIMENTS, bezetteAccountmanagers } from '../lib/appointments'
import { useToast } from './Toast'
import BelvloerStrook from './belvloer/BelvloerStrook' // v186
import { foutTekst } from '../lib/retry'
import { logAppError } from '../lib/errorLog'
import { APPOINTMENT_TYPES, DEFAULT_APPOINTMENT_TYPE, appointmentMinutes, appointmentLabel, duurTekst } from '../lib/appointmentConfig'
import PersonSelect from './PersonSelect' // v102
import VrijeMomenten from './agenda/VrijeMomenten' // v171
import { dispositionKey } from '../lib/dispositions' // v104
import { laadAfboekredenen, redenGeldtIn } from '../lib/afboekredenen' // v182
import { useSetterTool, legeKaart } from '../hooks/useSetterTool' // v159
import SetterScript from './settertool/SetterScript' // v159
import SetterAfspraakVelden, { setterAfspraakCompleet } from './settertool/SetterAfspraakVelden' // v159
import { bewaarSetterGesprek, setterNotitie } from '../lib/setterGesprekken' // v159

// v125: velden die de app zelf aan een lead toevoegt en die NIET in public.leads staan
const CLIENT_ONLY_LEAD_FIELDS = ['lead_score', 'lead_lists']

// v96: Date -> waarde voor een <input type="datetime-local">, in lokale tijd
// (niet UTC, anders schuift het gekozen moment een paar uur op).
function toDatetimeLocalValue(date) {
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// v170: snelle keuzes voor het terugbelmoment (terugbelafspraak en later bellen).
// Houdt de tijd aan die al in het veld staat; valt het in het weekend, dan maandag.
const SNEL_TERUG = [
  { label: 'Morgen', dagen: 1 },
  { label: 'Over 3 dagen', dagen: 3 },
  { label: 'Over een week', dagen: 7 },
  { label: 'Over 2 weken', dagen: 14 },
  { label: 'Over een maand', dagen: 30 },
]
function snelTerugMoment(dagen, huidig) {
  const d = new Date()
  d.setDate(d.getDate() + dagen)
  const basis = huidig ? new Date(huidig) : null
  if (basis && !isNaN(basis.getTime())) d.setHours(basis.getHours(), basis.getMinutes(), 0, 0)
  else d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0)
  if (d.getDay() === 6) d.setDate(d.getDate() + 2)
  if (d.getDay() === 0) d.setDate(d.getDate() + 1)
  return toDatetimeLocalValue(d)
}

// v36: labels van de dispositie-knoppen (footer) voor recruitment-projecten.
// Zelfde status-keys/logica als sales, alleen de tekst op de knop wijkt af.
const RECRUITMENT_BUTTON_LABELS = {
  deal: 'AANGENOMEN',
  afspraak_gemaakt: 'GESPREK GEPLAND',
  geen_interesse: 'AFGEWEZEN',
  blacklist: 'NIET MEER BENADEREN',
  remote_thuis: 'WIL REMOTE WERKEN'
}

// v36: veldlabels in de contactkaart die voor sollicitanten anders heten
// (bv. het 'name'-veld heet in sales "Bedrijfsnaam", voor recruitment "Naam sollicitant")
const RECRUITMENT_FIELD_LABELS = {
  Bedrijfsnaam: 'Naam sollicitant',
  Contactpersoon: 'Referentie / contactpersoon',
  Functie: 'Functie / vacature',
  'Extra info 1': 'CV / LinkedIn-link',
  'Extra info 2': 'Ervaring',
  'Extra info 3': 'Beschikbaarheid'
}

// v38: backoffice belt particuliere klanten om de monteur in te plannen -
// dit zijn geen bedrijven, dus het 'name'-veld heet hier "Naam klant".
const BACKOFFICE_FIELD_LABELS = {
  Bedrijfsnaam: 'Naam klant'
}

const CopyButton = ({ text, label }) => {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    if (!text) return
    navigator.clipboard.writeText(text)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      })
      .catch(err => {
        console.error('Kopiëren mislukt:', err)
      })
  }

  return (
    <button
      onClick={handleCopy}
      title={label}
      style={{
        background: 'var(--bg-elevated)',
        border: 'none',
        color: copied ? 'var(--success)' : 'var(--text-primary)',
        padding: '6px',
        borderRadius: '4px',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'all 0.2s'
      }}
    >
      {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
    </button>
  )
}

// v181: aantal belbare leads in een lijst, alleen geteld (head: true).
async function telWachtrij({ listId, backoffice, userId, eindStatussen }) {
  try {
    const nu = new Date().toISOString()
    let q = supabase.from('leads').select('id', { count: 'exact', head: true })
      .eq('lead_list_id', listId)
      .is('deleted_at', null)
      .is('klant_id', null)
    q = backoffice ? q.eq('status', 'bruto_deal') : q.not('status', 'in', `(${eindStatussen.join(',')})`)
    q = q.or(`and(or(next_contact_date.is.null,next_contact_date.lte."${nu}"),or(geen_gehoor_reeks.is.null,geen_gehoor_reeks.lt.5),or(locked_by.is.null,locked_by.eq.${userId}))`)
    const { count, error } = await q
    if (error) return null
    return count ?? null
  } catch { return null }
}

export default function WorkInterface() {
  const { isWorking, toggleWorkingMode, workingLead, workingListId, sessionCallCount, profile, user } = useAuth()
  // v181: autoFetch uit - het belscherm haalt niet meer alle leads op (wachtrij via claim_next_lead, teller via telWachtrij)
  const { logActivity, handleLeadDisposition, claimNextLead, claimNextBackofficeLead, releaseMyLeads, releaseLead } = useLeads({ autoFetch: false })
  const toast = useToast()

  // v71: een mislukte afboeking blijft hier staan tot hij gelukt is. Vroeger
  // ging de beller gewoon door naar de volgende lead en was het gesprek weg.
  const [afboekFout, setAfboekFout] = useState(null)
  const laatstePogingRef = useRef(null)

  // v29: briefing van het project (belscript + projectinfo) als inklapbare tabs.
  // De open/dicht-stand blijft staan tijdens de hele belsessie.
  const [briefing, setBriefing] = useState(null)
  const [briefingTab, setBriefingTab] = useState(null) // null | 'script' | 'info'
  // v95: campaign_id van het huidige project, om het script in een apart
  // browsertabblad te kunnen openen (/briefing/:campaignId)
  const [briefingCampaignId, setBriefingCampaignId] = useState(null)
  // v36: type van de campagne ('sales' | 'recruitment') - bepaalt of de
  // dispositie-knoppen en veldlabels als sollicitant-tekst getoond worden.
  const [isRecruitmentCampaign, setIsRecruitmentCampaign] = useState(false)
  // v47: type van de campagne bepaalt of een live-gesloten 'DEAL' meteen
  // moet doorstromen naar bruto_deal (backoffice moet de monteur nog
  // inplannen) i.p.v. de gewone eindstatus 'deal'.
  const [isBackofficeCampaign, setIsBackofficeCampaign] = useState(false)
  // v91: campaigns.appointment_scheduling_enabled - projecten waar "Afspraak
  // gemaakt" een echt moment met datum/tijd is (bv. accountmanager-agenda),
  // niet alleen recruitment-gesprekken. Vraagt hetzelfde datumveld uit als
  // bij recruitment, maar dan voor elk project met deze vlag aan.
  const [appointmentSchedulingEnabled, setAppointmentSchedulingEnabled] = useState(false)
  // v99: campaigns.kwartaal_bellen_enabled - knop "NIEUW KWARTAAL": lead gaat
  // naar lijst "Q<n> <jaar>" in hetzelfde project en komt terug op de eerste
  // werkdag van dat kwartaal (RPC lead_naar_kwartaal).
  const [kwartaalBellenEnabled, setKwartaalBellenEnabled] = useState(false)
  const [gekozenKwartaal, setGekozenKwartaal] = useState(null)
  // v175: campaigns.mail_optin_enabled - knop "OPT-IN MAIL": een kopie van de
  // lead gaat naar de maillijst van het project (RPC lead_opt_in_mail). Geen
  // afboeking: de lead blijft in de bellijst en de beller boekt daarna gewoon af.
  const [mailOptinEnabled, setMailOptinEnabled] = useState(false)
  const [showOptIn, setShowOptIn] = useState(false)
  const [optInGedaan, setOptInGedaan] = useState(() => new Set())
  // v104: per project uitgezette afboekknoppen (campaigns.hidden_dispositions)
  const [hiddenDispositions, setHiddenDispositions] = useState([])
  const [projectGeladen, setProjectGeladen] = useState(false) // v182
  useEffect(() => {
    const listId = workingListId || workingLead?.lead_list_id
    setProjectGeladen(!isWorking || !listId)
    if (!isWorking || !listId) { setBriefing(null); setBriefingCampaignId(null); setIsRecruitmentCampaign(false); setIsBackofficeCampaign(false); setAppointmentSchedulingEnabled(false); setKwartaalBellenEnabled(false); setMailOptinEnabled(false); setHiddenDispositions([]); return }
    let cancelled = false
    supabase.from('lead_lists').select('campaign_id, campaigns(type, appointment_scheduling_enabled, kwartaal_bellen_enabled, mail_optin_enabled, hidden_dispositions)').eq('id', listId).maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        setProjectGeladen(true)
        setIsRecruitmentCampaign(data?.campaigns?.type === 'recruitment')
        setIsBackofficeCampaign(data?.campaigns?.type === 'backoffice')
        setAppointmentSchedulingEnabled(data?.campaigns?.appointment_scheduling_enabled === true)
        setKwartaalBellenEnabled(data?.campaigns?.kwartaal_bellen_enabled === true)
        setMailOptinEnabled(data?.campaigns?.mail_optin_enabled === true)
        setHiddenDispositions(Array.isArray(data?.campaigns?.hidden_dispositions) ? data.campaigns.hidden_dispositions : [])
        setBriefingCampaignId(data?.campaign_id || null)
        if (!data?.campaign_id) { setBriefing(null); return }
        supabase.from('campaign_briefings')
          .select('call_script, project_info')
          .eq('campaign_id', data.campaign_id)
          .maybeSingle()
          .then(({ data: b }) => { if (!cancelled) setBriefing(b || null) })
      })
    return () => { cancelled = true }
  }, [isWorking, workingListId, workingLead?.lead_list_id])

  // v38/v50: backoffice-gedrag (wachtrij, claim-functie, knoppenset) volgt
  // sinds v50 het PROJECTTYPE waarin je op dit moment belt, niet meer de
  // rol van je account - zo kan een gewone beller die aan een backoffice-
  // project is gekoppeld daar gewoon bellen, zonder rolwissel. Rol
  // 'backoffice' blijft daarnaast ook werken (dedicated backoffice-account).
  const isBackofficeMode = isBackofficeCampaign || profile?.role === 'backoffice'

  // v66: offerte-tool aan in dit project? Dan een "Offerte maken"-knop bij de
  // lead, voorgevuld (?lead=). Nieuw tabblad, zodat het belscherm blijft staan.
  const { hasTool } = useProjectTools(workingListId || workingLead?.lead_list_id)
  const canMakeOfferte = hasTool('offerte_bestelplatform')
  const canMakeVerduurzaming = hasTool('offerte_verduurzaming') // v76
  const canMakeVrij = hasTool('offerte_vrij') // v112: offerte op maat

  // v69: Mailingservice aan in dit project? Dan een extra knop bij de
  // afboekingen. De bron van het project verstuurt de mail; daarna boeken we
  // af op 'mail_verstuurd' met opvolgdatum (standaard +5 dagen).
  const { mailService } = useProjectMailService(workingListId || workingLead?.lead_list_id)
  const [showMailModal, setShowMailModal] = useState(false)
  // v154: kennismakingsgesprek bij de closer van de bron (BeautyInfo / cal.com)
  const [showBronAfspraak, setShowBronAfspraak] = useState(false)
  const bronAfspraken = !!mailService && bronKentAfspraken(mailService.source)
  // v105: nieuw design - afboekknoppen boven het maximum onder "Meer ..."
  const [meerOpen, setMeerOpen] = useState(false)
  // v166: Terugbellen-menu, tweede klik bij gevaarlijke knoppen, sneltoetsen 1-9
  const [terugOpen, setTerugOpen] = useState(false)
  const [bevestigId, setBevestigId] = useState(null)
  // v166: "Ongedaan maken" na een snelle afboeking (8 s in beeld, database staat 3 min toe)
  const [terugdraai, setTerugdraai] = useState(null)
  const [terugBezig, setTerugBezig] = useState(false)
  const terugTimerRef = useRef(null)
  useEffect(() => () => clearTimeout(terugTimerRef.current), [])
  const bevestigTimerRef = useRef(null)
  const sneltoetsRef = useRef(null)
  sneltoetsRef.current = null
  useEffect(() => {
    const h = e => sneltoetsRef.current?.(e)
    window.addEventListener('keydown', h)
    return () => { window.removeEventListener('keydown', h); clearTimeout(bevestigTimerRef.current) }
  }, [])

  // Belwachtrij: leads uit de projectlijst die nu belbaar zijn.
  // Afgeronde statussen vallen eruit, en leads met een terugbelmoment
  // in de toekomst (TBA / later bellen / geen gehoor) wachten tot hun datum.
  // Leads die een collega in behandeling heeft tellen niet mee in de wachtrij.
  // v75: dat slot verloopt niet meer vanzelf; overnemen kan bewust via het bord
  // (pagina Leads), en dan krijgen allebei een melding.
  // v107: 'remote_thuis' (sollicitant wil thuiswerken) is hier ook een eindstatus -
  // zelfde regel als claim_next_lead in de database.
  const DONE_STATUSES = ['deal', 'bruto_deal', 'afspraak_gemaakt', 'geen_interesse', 'onjuiste_timing', 'verkeerd_nummer', 'cold', 'terugbelafspraak', 'remote_thuis']
  // v181: de teller "Nog n in wachtrij" komt uit een telling in de database
  // (alleen het aantal, geen rijen). Zelfde regels als hierboven.
  const [wachtrijAantal, setWachtrijAantal] = useState(null)

  // v21: de volgende lead wordt ATOMISCH geclaimd in de database
  // (claim_next_lead). Twee bellers op dezelfde lijst krijgen daardoor
  // nooit dezelfde lead - ook niet als ze exact tegelijk klikken.
  const [claimedLead, setClaimedLead] = useState(null)
  const [claiming, setClaiming] = useState(false)
  // v63: liveLead = de meest recente versie van de lead uit de database
  // (verse fetch bij openen + realtime-updates, bv. na AI-verrijking of
  // een aanpassing door een collega). Zolang die bij dezelfde lead hoort,
  // wint hij van de (mogelijk verouderde) cache-versie.
  const [liveLead, setLiveLead] = useState(null)
  const baseLead = workingLead || claimedLead || null
  const currentLead = (liveLead && baseLead && liveLead.id === baseLead.id) ? liveLead : baseLead
  const [listDisplayName, setListDisplayName] = useState('')

  // v98: mag deze lead gebeld worden? (art. 11.7 Tw, zie src/lib/compliance.js)
  // Zelfde regel als claim_next_lead in de database. Bij 'kvk_check' moet de
  // beller eerst de rechtsvorm kiezen; tot die tijd blijft het nummer verborgen.
  const complianceProject = useProjectCompliance(workingListId || currentLead?.lead_list_id)
  const belStatus = isBackofficeMode ? 'ok' : complianceProject === undefined ? 'laden' : leadBelstatus(currentLead, complianceProject)
  const magBellen = belStatus === 'ok'
  const [overslaanBezig, setOverslaanBezig] = useState(false)

  // Claim de eerste lead zodra de belmodus in lijstmodus opent
  useEffect(() => {
    if (!isWorking || !workingListId || workingLead) return
    let cancelled = false
    setClaiming(true)
    const claimFn = isBackofficeMode ? claimNextBackofficeLead : claimNextLead
    claimFn(workingListId).then(lead => {
      if (cancelled) return
      setClaimedLead(lead)
      setClaiming(false)
    })
    return () => { cancelled = true }
  }, [isWorking, workingListId, isBackofficeMode])

  // v181: wachtrij tellen bij elke nieuwe lead (geen hele leadlijst meer ophalen)
  useEffect(() => {
    if (!isWorking || !workingListId || workingLead) { setWachtrijAantal(null); return }
    let weg = false
    telWachtrij({ listId: workingListId, backoffice: isBackofficeMode, userId: user?.id, eindStatussen: DONE_STATUSES })
      .then(n => { if (!weg) setWachtrijAantal(n) })
    return () => { weg = true }
  }, [isWorking, workingListId, workingLead, isBackofficeMode, claimedLead?.id])

  // Bij het sluiten van de belmodus: alle eigen locks vrijgeven,
  // zodat collega's de niet-afgehandelde lead direct kunnen oppakken
  useEffect(() => {
    if (!isWorking) return
    return () => {
      setClaimedLead(null)
      releaseMyLeads()
    }
  }, [isWorking])

  const [editableLead, setEditableLead] = useState({})
  const [isMobile, setIsMobile] = useState(window.innerWidth < 1024)
  const [showMobileDetails, setShowMobileDetails] = useState(false)
  const [dispositionNotes, setDispositionNotes] = useState('')
  const [notesExpanded, setNotesExpanded] = useState(false)
  // v103: Compliance-melding als knop in de kopregel i.p.v. een eigen regel
  const [meldingOpen, setMeldingOpen] = useState(false)
  const [showDispositionModal, setShowDispositionModal] = useState(false)
  const [selectedDisposition, setSelectedDisposition] = useState(null)
  // Zichtbare terugkoppeling op de knop Opslaan: null | 'bezig' | 'ok' | 'niets'
  const [opslaanStatus, setOpslaanStatus] = useState(null)
  const opslaanTimerRef = useRef(null)
  const [nextContactDate, setNextContactDate] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // v94: Accountmanager selectie & conflictpreventie bij afspraak inplannen
  const [accountmanagers, setAccountmanagers] = useState([])
  const [selectedAmId, setSelectedAmId] = useState(null)
  // Wie is op het gekozen moment bezet? null = geen moment gekozen of nog niet bekend (dan staat iedereen in de lijst)
  const [amBezet, setAmBezet] = useState(null)
  const [conflictWarning, setConflictWarning] = useState(null)
  const [checkingConflict, setCheckingConflict] = useState(false)
  // v96: "Zet in agenda" - i.p.v. blind een datum/tijd typen, kiest de
  // beller de accountmanager en het moment visueel in diens weekagenda
  // (zelfde data als /agenda). Bevestigen vult gewoon selectedAmId +
  // nextContactDate, de rest van de flow hieronder blijft ongewijzigd.
  const [showAgendaPicker, setShowAgendaPicker] = useState(false)
  // v97: bij het inplannen van een afspraak geeft de beller ook op hoe de
  // klant erin staat (positief/neutraal/negatief) - verplicht.
  const [appointmentSentiment, setAppointmentSentiment] = useState(null)
  // v124: soort afspraak (shoot 2,5 uur / bezoek 1 uur) - bepaalt de duur in
  // de conflictcheck, de agenda en Google Agenda. Gaat in leads.appointment_type.
  const [appointmentType, setAppointmentType] = useState(DEFAULT_APPOINTMENT_TYPE)
  // v170: terugbelafspraak op naam van een collega zetten (leeg = voor mijzelf)
  const [tbaCollegas, setTbaCollegas] = useState([])
  const [tbaVoorId, setTbaVoorId] = useState('')
  const tbaVoorRef = useRef(null)
  // v171: lege extra-info-velden staan dicht tot de beller ze nodig heeft
  const [extraOpen, setExtraOpen] = useState(false)

  // Call tracking: wanneer kwam deze lead in beeld + teller van vandaag
  const leadStartRef = useRef(new Date().toISOString())
  const [todayCalls, setTodayCalls] = useState(0)
  const [dailyTarget, setDailyTarget] = useState(0)
  // v150: eigen dagdoel van de beller; stoppen onder je doel vraagt een tweede klik
  const { doel: eigenDoel } = useDagdoel()
  const doelVandaag = eigenDoel || dailyTarget
  const [stopVraag, setStopVraag] = useState(false)
  const doelGemeldRef = useRef(false)
  useEffect(() => {
    if (!doelVandaag || doelGemeldRef.current) return
    if (todayCalls >= doelVandaag && todayCalls > 0) {
      doelGemeldRef.current = true
      toast(`Dagdoel gehaald: ${todayCalls} gesprekken. Sterk werk!`, 'success', 6000)
    }
  }, [todayCalls, doelVandaag]) // eslint-disable-line react-hooks/exhaustive-deps
  function klikStoppen() {
    if (doelVandaag && todayCalls < doelVandaag && !stopVraag) {
      setStopVraag(true)
      setTimeout(() => setStopVraag(false), 6000)
      toast(`Nog ${doelVandaag - todayCalls} gesprekken tot je doel van ${doelVandaag}. Klik nog een keer op Stoppen om toch te stoppen.`, 'info', 6000)
      return
    }
    setStopVraag(false)
    toggleWorkingMode()
  }

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 1024)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // v97: sentiment hoort bij één afspraak - bij een nieuwe lead weer leeg
  useEffect(() => { setAppointmentSentiment(null); setAppointmentType(currentLead?.appointment_type || DEFAULT_APPOINTMENT_TYPE) }, [currentLead?.id])

  // v159: settertool (campaigns.setter_tool). Script, haak, bezwaren en de
  // gesprekskaart; bij afboeken gaat de kaart naar setter_gesprekken.
  const { key: setterToolKey, tool: setterToolDef } = useSetterTool(briefingCampaignId)
  const setterActief = !!setterToolDef && !isRecruitmentCampaign && !isBackofficeMode
  const [setterKaart, setSetterKaart] = useState(legeKaart)
  useEffect(() => { setSetterKaart(legeKaart()) }, [currentLead?.id])
  // Bij de settertool is een afspraak fysiek (bezoek) of online (videocall)
  const SETTER_VORMEN = [
    { id: 'bezoek', label: 'Fysiek', uitleg: 'De adviseur komt langs' },
    { id: 'videocall', label: 'Online', uitleg: 'Via video' },
  ]
  useEffect(() => {
    if (setterActief && selectedDisposition === 'afspraak_gemaakt' && !SETTER_VORMEN.some(v => v.id === appointmentType)) setAppointmentType('videocall')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setterActief, selectedDisposition, appointmentType])

  // v94: Haal accountmanagers op zodra 'afspraak_gemaakt' wordt gekozen
  useEffect(() => {
    if (selectedDisposition !== 'afspraak_gemaakt' || !appointmentSchedulingEnabled) return
    let alive = true
    supabase
      .from('profiles')
      .select('id, full_name, role')
      .in('role', ['accountmanager', 'admin'])
      .is('deleted_at', null)
      .order('full_name')
      .then(({ data }) => {
        if (!alive || !data) return
        setAccountmanagers(data)
        if (currentLead?.assigned_to && data.some(d => d.id === currentLead.assigned_to)) {
          setSelectedAmId(currentLead.assigned_to)
        } else if (data.length > 0) {
          setSelectedAmId(data[0].id)
        }
      })
    return () => { alive = false }
  }, [selectedDisposition, appointmentSchedulingEnabled, currentLead?.assigned_to])

  // v170: collega's van dit project ophalen zodra 'terugbelafspraak' wordt gekozen
  useEffect(() => {
    if (selectedDisposition !== 'terugbelafspraak' || !currentLead?.id) return
    let alive = true
    setTbaVoorId('')
    supabase.rpc('terugbel_collegas', { p_lead: currentLead.id })
      .then(({ data, error }) => { if (alive) setTbaCollegas(error ? [] : (data || [])) })
    return () => { alive = false }
  }, [selectedDisposition, currentLead?.id])

  // Is er al een moment gekozen, dan staan alleen de accountmanagers in de
  // lijst die dan vrij zijn (blokkades + andere afspraken, duur van de gekozen
  // soort). Lukt ophalen niet, dan staat iedereen erin: de conflictcheck
  // hieronder en bij het afronden blijft de bewaking.
  const amIdsKey = accountmanagers.map(a => a.id).join(',')
  useEffect(() => {
    setAmBezet(null)
    if (selectedDisposition !== 'afspraak_gemaakt' || !appointmentSchedulingEnabled || !nextContactDate || !amIdsKey) return
    const start = new Date(nextContactDate)
    if (isNaN(start.getTime())) return
    let weg = false
    const t = setTimeout(async () => {
      try {
        const set = await bezetteAccountmanagers({ amIds: amIdsKey.split(','), start, type: appointmentType, excludeLeadId: currentLead?.id })
        if (!weg) setAmBezet(set)
      } catch {
        if (!weg) setAmBezet(null)
      }
    }, 200)
    return () => { weg = true; clearTimeout(t) }
  }, [selectedDisposition, appointmentSchedulingEnabled, nextContactDate, appointmentType, currentLead?.id, amIdsKey])

  // v94: Realtime conflict-check voor gekozen tijdstip tegen agenda_blocks en bestaande afspraken
  useEffect(() => {
    if (selectedDisposition !== 'afspraak_gemaakt' || !appointmentSchedulingEnabled || !nextContactDate || !selectedAmId) {
      setConflictWarning(null)
      return
    }
    let cancelled = false
    const checkAvailability = async () => {
      setCheckingConflict(true)
      try {
        const targetDate = new Date(nextContactDate)
        if (isNaN(targetDate.getTime())) {
          setConflictWarning(null)
          return
        }
        // v124: de duur hangt af van de gekozen soort (shoot 2,5 uur, bezoek
        // 1 uur). Bestaande afspraken hebben elk hun eigen soort/duur, dus
        // kijken we zo ver terug als de langste soort en toetsen de echte
        // overlap per afspraak in JS.
        const maxMs = Math.max(...APPOINTMENT_TYPES.map(t => t.minutes)) * 60 * 1000
        const targetEnd = new Date(targetDate.getTime() + appointmentMinutes(appointmentType) * 60 * 1000)

        // 1. Check tijdsblokkades in agenda_blocks
        const { data: blocks } = await supabase
          .from('agenda_blocks')
          .select('*')
          .eq('user_id', selectedAmId)
          .lt('start_at', targetEnd.toISOString())
          .gt('end_at', targetDate.toISOString())

        if (cancelled) return
        if (blocks && blocks.length > 0) {
          const b = blocks[0]
          const amName = accountmanagers.find(a => a.id === selectedAmId)?.full_name || 'Accountmanager'
          setConflictWarning(`⚠️ ${amName} heeft dit tijdvak geblokkeerd ("${b.title || 'Niet beschikbaar'}"). Kies een ander moment.`)
          setCheckingConflict(false)
          return
        }

        // 2. Check bestaande afspraken van dezelfde accountmanager.
        const conflictMarginStart = new Date(targetDate.getTime() - maxMs).toISOString()
        const conflictMarginEnd = targetEnd.toISOString()
        const { data: nearbyAppts } = await supabase
          .from('leads')
          .select('id, name, appointment_at, appointment_type')
          .eq('assigned_to', selectedAmId)
          .eq('status', 'afspraak_gemaakt')
          .neq('id', currentLead?.id || '')
          .gte('appointment_at', conflictMarginStart)
          .lte('appointment_at', conflictMarginEnd)
          .is('deleted_at', null)

        if (cancelled) return
        const overlapping = (nearbyAppts || []).find(a => {
          const aStart = new Date(a.appointment_at)
          const aEnd = new Date(aStart.getTime() + appointmentMinutes(a) * 60 * 1000)
          return aStart < targetEnd && aEnd > targetDate
        })
        if (overlapping) {
          const amName = accountmanagers.find(a => a.id === selectedAmId)?.full_name || 'Accountmanager'
          setConflictWarning(`⚠️ ${amName} heeft rond dit tijdstip al een afspraak staan (${overlapping.name}). Kies een ander moment.`)
          setCheckingConflict(false)
          return
        }

        setConflictWarning(null)
      } catch (err) {
        console.error('Fout bij controleren beschikbaarheid:', err)
      } finally {
        if (!cancelled) setCheckingConflict(false)
      }
    }
    checkAvailability()
    return () => { cancelled = true }
  }, [selectedDisposition, appointmentSchedulingEnabled, nextContactDate, selectedAmId, accountmanagers, currentLead?.id, appointmentType])

  // v63: baseline = laatst bekende databaseversie van de lead. Wordt
  // gebruikt om (a) alleen de door de beller GEWIJZIGDE velden op te slaan
  // en (b) verse data alleen te mergen in velden die de beller nog niet
  // zelf heeft aangepast.
  const baselineRef = useRef(null)
  // Velden die de afboek-popup zelf al heeft opgeslagen (soort afspraak,
  // sentiment, accountmanager). saveLeadEdits draait daarna nog met de oude
  // editableLead en zette ze anders terug naar de oude (lege) waarde:
  // een Bezoek werd zo weer een Shoot en het sentiment ging verloren.
  const popupOpgeslagenRef = useRef({ id: null, velden: null })
  const applyFreshLead = (fresh) => {
    if (!fresh) return
    const prevBase = baselineRef.current || {}
    baselineRef.current = fresh
    setLiveLead(fresh)
    setEditableLead(prev => {
      if (!prev || prev.id !== fresh.id) return fresh
      const next = { ...prev }
      Object.keys(fresh).forEach(key => {
        const untouched = (prev[key] ?? '') === (prevBase[key] ?? '')
        if (untouched) next[key] = fresh[key]
      })
      return next
    })
  }

  useEffect(() => {
    if (currentLead) {
      baselineRef.current = currentLead
      setEditableLead(currentLead)
    }
    // Start de timer voor deze lead: tijd tot dispositie = afhandeltijd
    leadStartRef.current = new Date().toISOString()
  }, [currentLead?.id])

  // v63: bij openen van een lead de verse rij ophalen en daarna live
  // meeluisteren op wijzigingen (realtime, tabel leads staat in de publicatie).
  useEffect(() => {
    const leadId = baseLead?.id
    if (!isWorking || !leadId) { setLiveLead(null); return }
    let cancelled = false
    supabase.from('leads').select('*').eq('id', leadId).maybeSingle()
      .then(({ data }) => { if (!cancelled && data) applyFreshLead(data) })
    const channel = supabase
      .channel('work-lead-' + leadId)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'leads', filter: `id=eq.${leadId}` }, payload => {
        if (!cancelled && payload.new) applyFreshLead(payload.new)
      })
      .subscribe()
    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [isWorking, baseLead?.id])

  // Haal calls-van-vandaag + dagtarget op zodra de belmodus opent
  useEffect(() => {
    if (!user?.id || !isWorking) return
    let cancelled = false
    async function fetchTodayStats() {
      try {
        const start = new Date()
        start.setHours(0, 0, 0, 0)
        const { count } = await supabase
          .from('call_logs')
          .select('id', { count: 'exact', head: true })
          .eq('agent_id', user.id)
          .gte('disposed_at', start.toISOString())
        if (!cancelled && typeof count === 'number') setTodayCalls(count)

        const { data: rules } = await supabase
          .from('payout_rules')
          .select('min_calls_per_day')
          .limit(1)
        if (!cancelled && rules?.[0]?.min_calls_per_day) setDailyTarget(rules[0].min_calls_per_day)
      } catch (err) {
        console.error('Kon dagstats niet laden:', err)
      }
    }
    fetchTodayStats()
    return () => { cancelled = true }
  }, [user?.id, isWorking])

  // Haal de echte lijstnaam op (voor de projectbalk bovenin)
  useEffect(() => {
    if (!workingListId) { setListDisplayName(''); return }
    let cancelled = false
    supabase.from('lead_lists').select('name').eq('id', workingListId).maybeSingle()
      .then(({ data }) => { if (!cancelled && data?.name) setListDisplayName(data.name) })
    return () => { cancelled = true }
  }, [workingListId])

  // v29: gespreksgeschiedenis van deze lead (ook gesprekken van collega's),
  // zodat de beller kan aanknopen bij het vorige gesprek
  const [callHistory, setCallHistory] = useState([])
  useEffect(() => {
    const leadId = (workingLead || claimedLead)?.id
    if (!isWorking || !leadId) { setCallHistory([]); return }
    let cancelled = false
    supabase.rpc('lead_call_history', { p_lead_id: leadId })
      .then(({ data }) => { if (!cancelled) setCallHistory(data || []) })
    return () => { cancelled = true }
  }, [isWorking, workingLead?.id, claimedLead?.id])

  // v28: admin kan afboekredenen aan/uit zetten (flow_settings.is_active);
  // uitgezette redenen verdwijnen uit de knoppenbalk.
  // (Hook staat bewust VOOR de early returns - anders klapt React over
  // een wisselend aantal hooks tussen renders.)
  const [disabledDispositions, setDisabledDispositions] = useState([])
  const [customReasons, setCustomReasons] = useState([]) // v41: eigen afboekredenen
  // v182: de afboekknoppen pas tonen als alles geladen is. Anders verspringen
  // de knoppen en de sneltoetsen in de eerste seconde (verkeerde klik).
  const [flowsGeladen, setFlowsGeladen] = useState(false)
  const [redenenGeladen, setRedenenGeladen] = useState(false)
  useEffect(() => {
    if (!isWorking) return
    supabase.from('flow_settings').select('disposition_type, is_active')
      .then(({ data }) => { setDisabledDispositions((data || []).filter(f => f.is_active === false).map(f => f.disposition_type)); setFlowsGeladen(true) })
    // v182: eigen redenen met hun projecten (lib/afboekredenen.js)
    laadAfboekredenen({ alleenActief: true }).then(({ redenen }) => { setCustomReasons(redenen); setRedenenGeladen(true) })
  }, [isWorking])

  // Don't render if not working
  if (!isWorking) return null

  const listName = listDisplayName || (workingListId ? 'Lijst' : 'Direct')
  const isListMode = !!workingListId && !workingLead
  const progress = isListMode && wachtrijAantal != null ? { remaining: wachtrijAantal } : null

  // Bezig met claimen van de volgende lead
  if (!currentLead && claiming) {
    return (
      <div style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        background: 'var(--bg-dark)', zIndex: 9999,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: 'var(--text-muted)', fontSize: '1.1rem', fontWeight: 700
      }}>
        Volgende lead ophalen…
      </div>
    )
  }

  // Empty state when no leads available
  if (!currentLead) {
    return (
      <div style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        background: 'var(--bg-dark)', zIndex: 9999,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        color: 'var(--text-main)', padding: '20px'
      }}>
        <div style={{ textAlign: 'center', maxWidth: '400px' }}>
          <CheckCircle2 size={56} style={{ color: 'var(--success)', marginBottom: '16px', opacity: 0.7 }} />
          <h2 style={{ color: 'var(--text-primary)', marginBottom: '8px' }}>Wachtrij leeg</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>
            Alle belbare leads in deze lijst zijn afgehandeld. Leads met een terugbelmoment komen vanzelf terug in de wachtrij.
          </p>
          <button
            onClick={toggleWorkingMode}
            style={{
              background: 'var(--primary)', color: 'var(--text-on-accent)',
              border: 'none', padding: '12px 24px', borderRadius: '8px',
              fontWeight: 700, cursor: 'pointer'
            }}
          >
            Terug naar Dashboard
          </button>
        </div>
      </div>
    )
  }

  // v181: overrides = waarden die nog niet in de state staan (bv. een nieuwe
  // notitie uit het notitievenster, net gezet met setEditableLead)
  const saveLeadEdits = async (overrides = null) => {
    const vast = popupOpgeslagenRef.current.id === currentLead?.id ? popupOpgeslagenRef.current.velden : null
    const bron = (overrides || vast) ? { ...editableLead, ...(vast || {}), ...(overrides || {}) } : editableLead
    // Website altijd opgeschoond opslaan (kort en klikbaar)
    const cleaned = bron.website
      ? { ...bron, website: normalizeWebsite(bron.website) }
      : bron
    // v63: alleen de velden meesturen die de beller zelf heeft gewijzigd,
    // zodat intussen verrijkte/aangepaste velden niet worden overschreven.
    const base = baselineRef.current || currentLead || {}
    const changed = {}
    Object.keys(cleaned).forEach(key => {
      // 'status' bewust ook uitgesloten: dit veld slaat alleen VRIJE
      // veldwijzigingen (o.a. notities) op, geen dispositie. Via
      // updateLeadStatus liep dit eerder mee met de later_bellen/
      // geen_gehoor-herkansingslogica, puur omdat de status toevallig al
      // die waarde had - dat kon contact_attempts/next_contact_date dubbel
      // ophogen zodra dit vlak vóór een afboeking wordt aangeroepen.
      if (['id', 'created_at', 'updated_at', 'lead_lists', 'status'].includes(key)) return
      // v125: velden die alleen in de browser bestaan nooit meesturen.
      // lead_score rekent useLeads zelf uit en staat niet in de tabel; de
      // verse DB-rij (v63) heeft hem niet, dus hij leek altijd "gewijzigd"
      // en de update faalde met "Could not find the 'lead_score' column".
      if (CLIENT_ONLY_LEAD_FIELDS.includes(key)) return
      // Gejoinde rijen (objecten/arrays) zijn ook geen kolommen van leads.
      if (cleaned[key] !== null && typeof cleaned[key] === 'object') return
      if ((cleaned[key] ?? '') !== (base[key] ?? '')) changed[key] = cleaned[key]
    })
    if (Object.keys(changed).length === 0) return 'niets'
    const { error } = await supabase.from('leads').update({ ...changed, updated_at: new Date().toISOString() }).eq('id', currentLead.id)
    if (!error) {
      baselineRef.current = { ...base, ...changed }
      setLiveLead(prev => (prev && prev.id === currentLead.id) ? { ...prev, ...changed } : prev)
      logActivity(currentLead.id, 'edit', 'Lead gegevens gewijzigd')
      return 'ok'
    } else {
      // v71: hiervoor verdween een mislukte wijziging geruisloos
      toast(`Wijziging niet opgeslagen: ${foutTekst(error)}`, 'error', 8000)
      return 'fout'
    }
  }

  // Knop Opslaan: laat zien dat het gelukt is (voorheen gebeurde er
  // zichtbaar niets, ook als het wel was opgeslagen)
  const klikOpslaan = async () => {
    if (opslaanStatus === 'bezig') return
    setOpslaanStatus('bezig')
    let uitkomst = 'fout'
    try { uitkomst = await saveLeadEdits() } catch (err) { toast(`Wijziging niet opgeslagen: ${foutTekst(err)}`, 'error', 8000) }
    setOpslaanStatus(uitkomst === 'fout' ? null : uitkomst)
    clearTimeout(opslaanTimerRef.current)
    opslaanTimerRef.current = setTimeout(() => setOpslaanStatus(null), 2500)
  }
  const opslaanTekst = opslaanStatus === 'bezig' ? 'Bezig...' : opslaanStatus === 'ok' ? 'Opgeslagen' : opslaanStatus === 'niets' ? 'Al opgeslagen' : 'Opslaan'
  const opslaanKleur = (opslaanStatus === 'ok' || opslaanStatus === 'niets') ? 'var(--success, #10B981)' : 'var(--primary)'


  // quick: true = direct afboeken met 1 klik, geen modal en geen verplichte notitie
  // v36: label wijkt af voor recruitment-projecten (zelfde id/logica, andere tekst)
  const dLabel = (id, fallback) => (isRecruitmentCampaign && RECRUITMENT_BUTTON_LABELS[id]) || fallback
  // v38: backoffice-medewerkers bellen al gemaakte sales om de monteur in te
  // plannen - eigen, kleinere knoppenset i.p.v. de sales-dispositielijst.
  const dispositions = isBackofficeMode ? [
    { id: 'monteur_ingepland', label: 'MONTEUR INGEPLAND', color: '#10B981', icon: <CheckCircle2 size={18} /> },
    { id: 'wil_annuleren', label: 'WIL ANNULEREN', color: '#EF4444', icon: <Ban size={18} /> },
    { id: 'terugbelafspraak', label: 'TBA (Terugbel)', color: '#8B5CF6', icon: <Clock size={18} /> },
    { id: 'later_bellen', label: 'LATER BELLEN', color: '#F59E0B', icon: <Clock size={18} /> },
    { id: 'geen_gehoor', label: 'GEEN GEHOOR', color: '#64748B', icon: <Phone size={18} />, quick: true },
    { id: 'verkeerd_nummer', label: 'FOUTIEVE INFO', color: '#EF4444', icon: <AlertCircle size={18} />, quick: true },
  ] : [
    { id: isBackofficeCampaign ? 'bruto_deal' : 'deal', label: dLabel('deal', 'DEAL'), color: '#10B981', icon: <CheckCircle2 size={18} /> },
    { id: 'afspraak_gemaakt', label: dLabel('afspraak_gemaakt', 'AFSPRAAK'), color: '#3B82F6', icon: <Calendar size={18} /> },
    { id: 'terugbelafspraak', label: 'TBA (Terugbel)', color: '#8B5CF6', icon: <Clock size={18} /> },
    { id: 'later_bellen', label: 'LATER BELLEN', color: '#F59E0B', icon: <Clock size={18} /> },
    ...(kwartaalBellenEnabled ? [{ id: 'nieuw_kwartaal', label: 'NIEUW KWARTAAL', color: '#14B8A6', icon: <CalendarClock size={18} /> }] : []),
    { id: 'geen_gehoor', label: 'GEEN GEHOOR', color: '#64748B', icon: <Phone size={18} />, quick: true },
    { id: 'verkeerd_nummer', label: 'FOUTIEVE INFO', color: '#EF4444', icon: <AlertCircle size={18} />, quick: true },
    { id: 'geen_interesse', label: dLabel('geen_interesse', 'GEEN INTERESSE'), color: '#334155', icon: <X size={18} />, quick: true },
    { id: 'onjuiste_timing', label: 'ONJUISTE TIMING', color: '#0EA5E9', icon: <Clock size={18} />, quick: true },
    { id: 'blacklist', label: dLabel('blacklist', 'BLACKLIST'), color: '#991B1B', icon: <Ban size={18} />, quick: true },
    // v107: alleen bij sollicitatieprojecten - sollicitant wil vanuit huis werken.
    ...(isRecruitmentCampaign ? [{ id: 'remote_thuis', label: 'WIL REMOTE WERKEN', color: '#F59E0B', icon: <Home size={18} />, quick: true }] : []),
  ]

  // v41: eigen afboekredenen worden extra quick-knoppen naast de vaste set -
  // alleen in de sales/recruitment-knoppenset (niet backoffice), en verborgen
  // zodra de onderliggende basisreden zelf is uitgezet.
  // v182: een reden geldt in alle projecten of alleen in de gekoppelde projecten.
  const customButtons = isBackofficeMode ? [] : customReasons
    .filter(c => redenGeldtIn(c, briefingCampaignId))
    .filter(c => !disabledDispositions.includes(c.base_status))
    .map(c => ({
      id: `custom:${c.id}`,
      label: c.label.toUpperCase(),
      rawLabel: c.label,
      color: dispositions.find(d => d.id === c.base_status)?.color || '#64748B',
      icon: <Tag size={18} />,
      quick: true,
      custom: true,
      baseStatus: c.base_status,
      customId: c.id
    }))
  const allButtons = [...dispositions, ...customButtons]
  const knoppenKlaar = projectGeladen && flowsGeladen && redenenGeladen

  // Veiligheidsklep: als alles uitgezet zou zijn, toon dan toch alle knoppen
  // v104: plus de knoppen die in DIT project uit staan (projectinstellingen).
  // Backoffice-modus heeft een eigen vaste set en doet hier niet aan mee.
  const visibleDispositions = (() => {
    const v = allButtons
      .filter(d => d.custom ? true : !disabledDispositions.includes(d.id))
      .filter(d => isBackofficeMode || !hiddenDispositions.includes(d.custom ? d.id : dispositionKey(d.id)))
    return v.length > 0 ? v : allButtons
  })()

  // v105: nieuw design toont max 8 knoppen (telefoon 5), de rest onder "Meer ...".
  // Oud design (v1): alles zoals het was, geen "Meer".
  const isV2 = designVoor(profile) === 'v2' // v148: v2 voor iedereen
  // v166: in v2 een vaste indeling (computer en telefoon gelijk), zodat de
  // vaakst gebruikte knoppen altijd in beeld zijn. Statussleutels blijven gelijk.
  //   Niet gesproken: geen gehoor, verkeerd nummer
  //   Gesprek gehad:  afspraak, deal, geen interesse, ... + Terugbellen (menu)
  //   Meer:           eigen afboekredenen + Niet meer bellen (blacklist, 2x klikken)
  const directDispositions = visibleDispositions // v1: alles zoals het was
  const v2Groepen = (() => {
    const vast = d => !d.custom
    const niet = visibleDispositions.filter(d => vast(d) && V2_NIET_IDS.includes(d.id))
    const terug = visibleDispositions.filter(d => vast(d) && V2_TERUG_IDS.includes(d.id))
    const gevaar = visibleDispositions.filter(d => vast(d) && V2_GEVAAR_IDS.includes(d.id))
    const rang = d => { const i = V2_VOORRANG.indexOf(d.id); return i === -1 ? 99 : i }
    const gesproken = visibleDispositions
      .filter(d => vast(d) && ![...V2_NIET_IDS, ...V2_TERUG_IDS, ...V2_GEVAAR_IDS].includes(d.id))
      .sort((a, b) => rang(a) - rang(b))
    const eigen = visibleDispositions.filter(d => d.custom)
    // 1 terugbel-soort = gewone knop, meer = 1 knop met menu
    return terug.length > 1
      ? { niet, gesproken, terug, meer: [...eigen, ...gevaar] }
      : { niet, gesproken: [...gesproken, ...terug], terug: [], meer: [...eigen, ...gevaar] }
  })()
  const meerDispositions = isV2 ? v2Groepen.meer : []
  // Volgorde van de sneltoetsen = volgorde op het scherm ('terug' = het menu)
  const sneltoetsen = isV2
    ? [...v2Groepen.niet, ...v2Groepen.gesproken, ...(v2Groepen.terug.length ? ['terug'] : [])].slice(0, 9)
    : []
  const knopTekst = d => {
    if (!isV2) return d.label
    if (d.custom) return d.rawLabel
    if (isRecruitmentCampaign && RECRUITMENT_BUTTON_LABELS[d.id]) return zinsTekst(RECRUITMENT_BUTTON_LABELS[d.id])
    return V2_LABELS[d.id] || zinsTekst(d.label)
  }
  // Gevaarlijke knop (blacklist): eerste klik vraagt bevestiging, tweede klik binnen 5 s boekt af
  const isGevaar = d => !d.custom && V2_GEVAAR_IDS.includes(d.id)
  const klikGevaar = (d, naAfboeken) => {
    if (bevestigId !== d.id) {
      setBevestigId(d.id)
      clearTimeout(bevestigTimerRef.current)
      bevestigTimerRef.current = setTimeout(() => setBevestigId(null), 5000)
      return
    }
    clearTimeout(bevestigTimerRef.current)
    setBevestigId(null)
    naAfboeken?.()
    kiesAfboeking(d)
  }

  // Zelfde afhandeling als voorheen in de onClick van elke knop (alleen verplaatst,
  // zodat de knoppen onder "Meer ..." precies hetzelfde doen).
  const kiesAfboeking = (d) => {
    tbaVoorRef.current = null // v170: nooit een oude collega-keuze meenemen
    if (d.custom) {
      // v41: eigen reden - 1 klik, telt als de gekoppelde basisreden,
      // de eigen tekst gaat mee als notitie zodat hij herleidbaar blijft
      submitDisposition(d.baseStatus, `Reden: ${d.rawLabel}`, null, d.customId)
    } else if (d.quick) {
      // 1 klik = direct afgeboekt, geen notitie nodig
      submitDisposition(d.id)
    } else {
      if (d.id === 'nieuw_kwartaal') setGekozenKwartaal(komendeKwartalen()[0].start)
      setSelectedDisposition(d.id)
      setShowDispositionModal(true)
    }
  }

  // v166: sneltoetsen 1-9 (alleen computer, niet tijdens typen of in een popup)
  sneltoetsRef.current = (e) => {
    if (!isV2 || isMobile || !knoppenKlaar) return
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
    const t = e.target
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
    if (isSubmitting || showDispositionModal || showMailModal || showBronAfspraak || showOptIn) return
    if (document.querySelector('.modal-overlay, [role="dialog"], [aria-modal="true"]')) return
    if (e.key === 'Escape') { setTerugOpen(false); setMeerOpen(false); setBevestigId(null); return }
    if (!/^[1-9]$/.test(e.key)) return
    const n = Number(e.key)
    if (terugOpen) {
      const d = v2Groepen.terug[n - 1]
      if (d) { e.preventDefault(); setTerugOpen(false); kiesAfboeking(d) }
      return
    }
    const item = sneltoetsen[n - 1]
    if (!item) return
    e.preventDefault()
    if (item === 'terug') { setMeerOpen(false); setTerugOpen(v => !v); return }
    kiesAfboeking(item)
  }

  const submitDisposition = async (dispositionType, notes = '', nextDate = null, customDispositionId = null) => {
    if (isSubmitting) return
    setIsSubmitting(true)
    // onthouden wat we probeerden, zodat "opnieuw proberen" exact hetzelfde doet
    laatstePogingRef.current = { dispositionType, notes, nextDate, customDispositionId }
    try {
      // Bugfix: notities/velden die de beller direct in het belscherm typt
      // (editableLead) werden nooit opgeslagen tenzij eerst expliciet op
      // "Opslaan" werd geklikt - bij de 1-klik dispositieknoppen (quick)
      // ging zo'n notitie stilletjes verloren. Eerst de openstaande
      // wijzigingen opslaan, dan pas afboeken.
      await saveLeadEdits()
      // v159: settertool - haak/interesse/bezwaar ook als regel in de notitie
      const setterRegel = setterActief ? setterNotitie(setterToolDef, setterKaart) : ''
      const notesMetSetter = setterRegel ? (notes ? `${notes} | ${setterRegel}` : setterRegel) : notes
      const resultaat = await handleLeadDisposition(
        currentLead.id,
        listName,
        dispositionType,
        notesMetSetter,
        nextDate || null,
        { startedAt: leadStartRef.current },
        customDispositionId
      )

      // v71: niet opgeslagen betekent hier stoppen. De lead blijft in beeld,
      // de notitie blijft staan en de beller krijgt het te zien.
      if (resultaat && resultaat.ok === false) {
        const melding = foutTekst(resultaat.fout)
        setAfboekFout(melding)
        toast(`Niet opgeslagen: ${melding}`, 'error', 9000)
        return
      }
      setAfboekFout(null)
      if (resultaat?.waarschuwing) toast(resultaat.waarschuwing, 'info', 7000)
      // v170: terugbelafspraak op naam van de gekozen collega zetten. De
      // afboeking staat al; lukt dit niet, dan blijft hij op naam van de beller.
      if (dispositionType === 'terugbelafspraak' && tbaVoorRef.current) {
        const voor = tbaVoorRef.current
        tbaVoorRef.current = null
        const { error: voorError } = await supabase.rpc('terugbel_voor_collega', { p_lead: currentLead.id, p_collega: voor.id })
        if (voorError) {
          logAppError('afboeken.terugbelVoorCollega', voorError, { leadId: currentLead.id })
          toast(`Afgeboekt, maar niet op naam van ${voor.naam} gezet: ${foutTekst(voorError)}`, 'error', 9000)
        } else {
          toast(`Terugbelafspraak staat op naam van ${voor.naam}`, 'success', 4000)
        }
      }
      // v166: alleen in de lijst-wachtrij (niet bij een losse lead vanaf het bord)
      clearTimeout(terugTimerRef.current)
      if (isV2 && resultaat?.terug && !workingLead) {
        setTerugdraai({ ...resultaat.terug, naam: currentLead.name, label: V2_LABELS[dispositionType] || dispositionType, soort: dispositionType })
        terugTimerRef.current = setTimeout(() => setTerugdraai(null), 8000)
      } else {
        setTerugdraai(null)
      }

      // v159: gesprek van de settertool vastleggen. De afboeking staat al;
      // lukt dit niet, dan alleen een melding (en een regel in het foutlogboek).
      if (setterActief) {
        const g = await bewaarSetterGesprek({
          toolKey: setterToolKey, campaignId: briefingCampaignId, lead: currentLead,
          status: dispositionType, kaart: setterKaart, closerId: selectedAmId,
          afspraakOp: nextDate, afspraakType: appointmentType, notitie: notes,
        })
        if (!g.ok) toast('Afgeboekt, maar de gesprekskaart (haak, interesse) is niet bewaard.', 'info', 6000)
      }

      setTodayCalls(prev => prev + 1)

      setShowDispositionModal(false)
      setShowMailModal(false)
      setDispositionNotes('')
      setNextContactDate('')
      setSelectedDisposition(null)

      if (workingLead) {
        toggleWorkingMode()
      } else {
        // Lijstmodus: claim atomisch de volgende lead - de database
        // slaat leads over die een collega net heeft geclaimd
        setClaimedLead(null)
        setClaiming(true)
        const claimFn = isBackofficeMode ? claimNextBackofficeLead : claimNextLead
        try {
          const nextLead = await claimFn(workingListId)
          setClaimedLead(nextLead)
        } catch (err) {
          // De afboeking staat al. Alleen de volgende lead ophalen lukte niet.
          logAppError('belscherm.volgendeLead', err, { listId: workingListId })
          toast('De volgende lead kon niet geladen worden. Probeer het zo nog eens.', 'error', 7000)
        } finally {
          setClaiming(false)
        }
      }
    } catch (err) {
      // Onverwachte fout: nooit stil laten verdwijnen.
      logAppError('belscherm.afboeken', err, { leadId: currentLead?.id, dispositionType })
      setAfboekFout(foutTekst(err))
      toast(`Niet opgeslagen: ${foutTekst(err)}`, 'error', 9000)
    } finally {
      setIsSubmitting(false)
    }
  }

  // v98: lead mag niet gebeld worden (toestemming nodig / afgemeld). Niet
  // afboeken, alleen loslaten en door naar de volgende. De wachtrij
  // (claim_next_lead) slaat hem vanaf nu vanzelf over.
  async function slaNietBelbaarOver() {
    if (!currentLead || overslaanBezig) return
    setOverslaanBezig(true)
    try {
      await releaseLead(currentLead.id)
      if (workingLead) { toggleWorkingMode(); return }
      setClaimedLead(null)
      setClaiming(true)
      const claimFn = isBackofficeMode ? claimNextBackofficeLead : claimNextLead
      const nextLead = await claimFn(workingListId)
      setClaimedLead(nextLead)
    } catch (err) {
      logAppError('belscherm.overslaan', err, { leadId: currentLead?.id })
      toast('De volgende lead kon niet geladen worden. Probeer het zo nog eens.', 'error', 7000)
    } finally {
      setClaiming(false)
      setOverslaanBezig(false)
    }
  }

  // v166: laatste snelle afboeking terugdraaien. De database (afboeking_terugdraaien)
  // controleert eigenaar, tijd (3 min), soort en of er intussen niets anders gebeurde.
  async function doeTerugdraai() {
    const t = terugdraai
    if (!t || terugBezig) return
    setTerugBezig(true)
    clearTimeout(terugTimerRef.current)
    try {
      const { error } = await supabase.rpc('afboeking_terugdraaien', { p_call_log: t.callLogId, p_lead: t.lead })
      if (error) {
        const nietAan = error.code === 'PGRST202' || /afboeking_terugdraaien/.test(error.message || '')
        toast(nietAan ? 'Ongedaan maken staat nog niet aan. Vraag de beheerder.' : `Niet teruggedraaid: ${foutTekst(error)}`, 'error', 7000)
        if (!nietAan) logAppError('belscherm.terugdraaien', error, { leadId: t.leadId })
        return
      }
      // de volgende lead die al klaarstond weer vrijgeven, de oude lead terug in beeld
      const volgende = claimedLead
      if (volgende && volgende.id !== t.leadId) await releaseLead(volgende.id)
      const { data: oud } = await supabase.from('leads').select('*').eq('id', t.leadId).maybeSingle()
      if (oud) setClaimedLead(oud)
      const mailNoot = t.soort === 'geen_interesse' && mailService ? ' Mails bij de bron blijven wel gestopt.' : ''
      toast(`Teruggezet: ${t.naam || 'lead'} staat weer in beeld.${mailNoot}`, 'success', mailNoot ? 6000 : 3000)
    } catch (err) {
      logAppError('belscherm.terugdraaien', err, { leadId: t.leadId })
      toast(`Niet teruggedraaid: ${foutTekst(err)}`, 'error', 7000)
    } finally {
      setTerugdraai(null)
      setTerugBezig(false)
    }
  }

  // v71: herhaalt exact de laatste mislukte afboeking
  const probeerAfboekenOpnieuw = () => {
    const p = laatstePogingRef.current
    if (!p || isSubmitting) return
    setAfboekFout(null)
    submitDisposition(p.dispositionType, p.notes, p.nextDate, p.customDispositionId)
  }

  // v69: mail is verstuurd door de bron. Nu pas afboeken (via de gewone
  // dispositie-flow), en e-mail/contactpersoon op de lead zetten als die nieuw
  // of anders zijn, zodat de volgende beller ze ziet.
  // v93: staat de lead al op een terugbelafspraak (TBA), dan is deze mail een
  // HERINNERING erbovenop - geen nieuwe dispositie. Anders overschreef de
  // gewone afboek-flow (submitDisposition) de TBA-status en het
  // terugbelmoment met 'mail_verstuurd' en de opvolgdatum van de mail, en was
  // de TBA nergens meer terug te vinden.
  const handleMailSent = async ({ email, contactpersoon, followUpDays, source, mailType }) => {
    const changes = {}
    if (email && email !== (currentLead.email || '').trim().toLowerCase()) changes.email = email
    if (contactpersoon && contactpersoon !== (currentLead.contact_person || '').trim()) changes.contact_person = contactpersoon
    if (Object.keys(changes).length) {
      const { error } = await supabase.from('leads').update(changes).eq('id', currentLead.id)
      if (error) {
        logAppError('mailingservice.leadUpdate', error, { leadId: currentLead.id })
        toast(`E-mailadres niet opgeslagen: ${foutTekst(error)}`, 'error', 7000)
      }
    }
    const regel = `Mailingservice (${mailSourceLabel(source)}): ${mailTypeLabel(mailType).toLowerCase()} verstuurd naar ${email}`
    setShowMailModal(false)
    if (currentLead.status === 'terugbelafspraak') {
      await logActivity(currentLead.id, 'mail_verstuurd', `${regel} - terugbelafspraak blijft staan`)
      toast(`${mailTypeLabel(mailType)} verstuurd naar ${email} - de terugbelafspraak blijft staan`, 'success')
      return
    }
    const next = new Date()
    next.setDate(next.getDate() + (Number(followUpDays) || 5))
    const notes = dispositionNotes.trim() ? `${regel}. ${dispositionNotes.trim()}` : regel
    await submitDisposition('mail_verstuurd', notes, next.toISOString())
  }

  // v154: kennismakingsgesprek ingepland bij de bron. De database heeft de lead
  // al op 'afspraak_gemaakt' gezet op naam van deze beller (met call_log), dus
  // hier NIET nog eens afboeken: alleen melden en door naar de volgende lead.
  const openBronAfspraak = async () => {
    try { await saveLeadEdits() } catch { /* opslaan van notities mag inplannen niet blokkeren */ }
    setShowBronAfspraak(true)
  }
  const handleBronGeboekt = async (data) => {
    const wanneer = data?.start ? new Date(data.start).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
    if (!data?.lead_bijgewerkt) {
      setShowBronAfspraak(false)
      toast(`Gesprek staat bij ${mailSourceLabel(mailService?.source)} (${wanneer}), maar de lead is niet bijgewerkt. Boek hem zelf af als Afspraak gemaakt.`, 'error', 12000)
      return
    }
    setShowBronAfspraak(false)
    setShowDispositionModal(false)
    setDispositionNotes('')
    setNextContactDate('')
    setSelectedDisposition(null)
    setTodayCalls(prev => prev + 1)
    toast(`Gesprek ingepland: ${wanneer}${data?.closer ? ` met ${data.closer}` : ''}`, 'success', 7000)
    if (workingLead) { toggleWorkingMode(); return }
    setClaimedLead(null)
    setClaiming(true)
    const claimFn = isBackofficeMode ? claimNextBackofficeLead : claimNextLead
    try {
      setClaimedLead(await claimFn(workingListId))
    } catch (err) {
      logAppError('belscherm.volgendeLead', err, { listId: workingListId })
      toast('De volgende lead kon niet geladen worden. Probeer het zo nog eens.', 'error', 7000)
    } finally {
      setClaiming(false)
    }
  }

  // v78: mail bewaard in de Mailinglijst, nog niet weg. Lead op 'mail_gepland'
  // zonder opvolgdatum; die komt pas als de mail echt verstuurd is.
  // v93: zelfde regel als bij handleMailSent - staat de lead al op een TBA,
  // dan blijft die gewoon staan; dit plant alleen een extra herinneringsmail.
  const handleMailQueued = async ({ email, contactpersoon, source, mailType, sendAt }) => {
    const changes = {}
    if (email && email !== (currentLead.email || '').trim().toLowerCase()) changes.email = email
    if (contactpersoon && contactpersoon !== (currentLead.contact_person || '').trim()) changes.contact_person = contactpersoon
    if (Object.keys(changes).length) {
      const { error } = await supabase.from('leads').update(changes).eq('id', currentLead.id)
      if (error) {
        logAppError('mailingservice.leadUpdate', error, { leadId: currentLead.id })
        toast(`E-mailadres niet opgeslagen: ${foutTekst(error)}`, 'error', 7000)
      }
    }
    // v83: met sendAt gaat de mail vanzelf weg (mailqueue-runner), anders handmatig
    const wanneer = sendAt ? ` (gaat automatisch op ${new Date(sendAt).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''
    const regel = `Mailingservice (${mailSourceLabel(source)}): ${mailTypeLabel(mailType).toLowerCase()} bewaard in de mailinglijst voor ${email}${wanneer}`
    setShowMailModal(false)
    if (currentLead.status === 'terugbelafspraak') {
      await logActivity(currentLead.id, 'mail_gepland', `${regel} - terugbelafspraak blijft staan`)
      toast(`${mailTypeLabel(mailType)} bewaard in de mailinglijst - de terugbelafspraak blijft staan`, 'success')
      return
    }
    const notes = dispositionNotes.trim() ? `${regel}. ${dispositionNotes.trim()}` : regel
    await submitDisposition('mail_gepland', notes, null)
  }

  // v87: bij een terugbelafspraak (TBA) moet vastliggen MET WIE we dat hebben
  // afgesproken - naam is verplicht, en als de contactpersoon een (ander)
  // rechtstreeks nummer achterlaat mag dat er meteen bij. Beide gaan direct
  // en automatisch in de lead zelf (niet alleen in de notities), zodat de
  // volgende beller ze meteen ziet - en apart van de afboeking zelf
  // opgeslagen, zodat die niet vastloopt als dit misgaat.
  // v152: bij een videocall is er geen bezoek, dus straat en plaats zijn niet nodig
  const isVideocall = appointmentType === 'videocall'
  const afspraakDetailsCompleet = !!(
    (editableLead.contact_person || '').trim() &&
    (isVideocall || (editableLead.address || '').trim()) &&
    (isVideocall || (editableLead.city || '').trim()) &&
    appointmentSentiment
  )

  // v177: wat moet er nog ingevuld worden voor deze afboeking? De knop
  // "Afronden" was grijs zonder uitleg en lag over de onderste velden heen,
  // dus een beller zag niet dat "beslisser" of de tekst bij "Anders" nog miste.
  const afboekOntbreekt = (() => {
    const uit = []
    const d = selectedDisposition
    if (d === 'wil_annuleren' && !dispositionNotes.trim()) uit.push('reden van annulering')
    if (d === 'nieuw_kwartaal' && !gekozenKwartaal) uit.push('kwartaal')
    if (d === 'terugbelafspraak' && !(editableLead.contact_person || '').trim()) uit.push('naam contactpersoon')
    // v178: zonder moment gaf de wachtrij (claim_next_lead) dezelfde lead meteen
    // weer terug aan de beller. Het leek dan alsof er niet was afgeboekt.
    if (d === 'terugbelafspraak' && !nextContactDate) uit.push('datum en tijd van terugbellen')
    if (d === 'afspraak_gemaakt' && (appointmentSchedulingEnabled || setterActief)) {
      if (setterActief && !selectedAmId) uit.push(setterToolDef?.rolCloser || 'accountmanager')
      if (!nextContactDate) uit.push('datum en tijd')
      else if (appointmentSchedulingEnabled && conflictWarning) uit.push('een ander moment (dit moment is bezet)')
    }
    if (d === 'afspraak_gemaakt' && appointmentSchedulingEnabled) {
      if (!(editableLead.contact_person || '').trim()) uit.push('contactpersoon')
      if (!isVideocall && !(editableLead.address || '').trim()) uit.push('straat')
      if (!isVideocall && !(editableLead.city || '').trim()) uit.push('plaats')
      if (!appointmentSentiment) uit.push('hoe de klant erin staat')
    }
    if (d === 'afspraak_gemaakt' && setterActief) {
      const k = setterKaart || {}
      if (!k.interesse?.length) uit.push('interesse')
      else if (k.interesse.includes('anders') && !k.interesseAnders?.trim()) uit.push('waar de klant interesse in heeft (bij Anders)')
      if (k.beslisser !== true && k.beslisser !== false) uit.push('beslisser bij de afspraak: ja of nee')
      else if (k.beslisser === false && !k.medeBeslisser?.trim()) uit.push('naam mede-beslisser')
    }
    return uit
  })()
  const klikAfronden = () => {
    if (afboekOntbreekt.length > 0) {
      toast(`Nog invullen: ${afboekOntbreekt.join(', ')}`, 'error', 7000)
      return
    }
    handleFinalDisposition()
  }

  const handleFinalDisposition = async () => {
    if (!selectedDisposition) return
    // v99: eerst naar de kwartaallijst verplaatsen (database rekent de
    // opvolgdatum uit), dan gewoon afboeken als 'later_bellen'.
    if (selectedDisposition === 'nieuw_kwartaal') {
      if (isSubmitting || !gekozenKwartaal) return
      const { data, error } = await supabase.rpc('lead_naar_kwartaal', { p_lead_id: currentLead.id, p_kwartaal_start: gekozenKwartaal })
      if (error || !data) {
        logAppError('afboeken.nieuwKwartaal', error, { leadId: currentLead.id })
        toast(`Niet verplaatst: ${foutTekst(error)}`, 'error', 8000)
        return
      }
      const notitie = `Nieuw kwartaal: bellen in ${data.list_name}${dispositionNotes.trim() ? ` - ${dispositionNotes.trim()}` : ''}`
      toast(`Lead staat nu in lijst ${data.list_name}`, 'success', 4000)
      submitDisposition('later_bellen', notitie, data.next_contact_date)
      return
    }
    if (selectedDisposition === 'terugbelafspraak') {
      const contactpersoon = (editableLead.contact_person || '').trim()
      if (!contactpersoon) return
      if (!nextContactDate) {
        toast('Kies wanneer je terugbelt (datum en tijd)', 'error', 6000)
        return
      }
      const telefoonnummer = (editableLead.phone || '').trim()
      const changes = {}
      if (contactpersoon !== (currentLead.contact_person || '').trim()) changes.contact_person = contactpersoon
      if (telefoonnummer && telefoonnummer !== (currentLead.phone || '').trim()) changes.phone = telefoonnummer
      if (Object.keys(changes).length > 0) {
        const { error } = await supabase.from('leads').update(changes).eq('id', currentLead.id)
        if (error) {
          logAppError('afboeken.contactpersoonOpslaan', error, { leadId: currentLead.id })
          toast(`Contactgegevens niet opgeslagen: ${foutTekst(error)}`, 'error', 7000)
          return
        }
        baselineRef.current = { ...(baselineRef.current || {}), ...changes }
        setLiveLead(prev => (prev && prev.id === currentLead.id) ? { ...prev, ...changes } : prev)
      }
    }
    if (selectedDisposition === 'afspraak_gemaakt' && setterActief) {
      if (!nextContactDate || !selectedAmId || !setterAfspraakCompleet(setterKaart)) {
        toast(`Vul datum en tijd, ${setterToolDef.rolCloser}, interesse en beslisser in`, 'error', 6000)
        return
      }
    }
    if (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) {
      if (conflictWarning) {
        toast(conflictWarning, 'error', 7000)
        return
      }
      // v97: contactpersoon, adres en sentiment zijn verplicht en gaan direct
      // in de lead zelf, zodat de accountmanager ze in de agenda ziet.
      if (!afspraakDetailsCompleet) {
        toast(isVideocall ? 'Vul contactpersoon en hoe de klant erin staat in' : 'Vul contactpersoon, adres, plaats en hoe de klant erin staat in', 'error', 6000)
        return
      }
      const changes = {
        contact_person: (editableLead.contact_person || '').trim(),
        address: (editableLead.address || '').trim() || null,
        house_number: (editableLead.house_number || '').trim() || null,
        postal_code: (editableLead.postal_code || '').trim() || null,
        city: (editableLead.city || '').trim() || null,
        appointment_sentiment: appointmentSentiment,
        appointment_type: appointmentType, // v124
        appointment_outcome: null,
        appointment_outcome_at: null,
        appointment_outcome_by: null,
      }
      if (selectedAmId) changes.assigned_to = selectedAmId
      const { error } = await supabase.from('leads').update(changes).eq('id', currentLead.id)
      if (error) {
        logAppError('afboeken.afspraakDetailsOpslaan', error, { leadId: currentLead.id })
        toast(`Afspraakgegevens niet opgeslagen: ${foutTekst(error)}`, 'error', 7000)
        return
      }
      baselineRef.current = { ...(baselineRef.current || {}), ...changes }
      popupOpgeslagenRef.current = { id: currentLead.id, velden: changes }
      setLiveLead(prev => (prev && prev.id === currentLead.id) ? { ...prev, ...changes } : prev)
    }
    // v170: terugbelafspraak voor een collega - naam in de notitie; na het
    // afboeken zet de database de lead op naam van die collega.
    let eindNotitie = dispositionNotes
    tbaVoorRef.current = null
    if (selectedDisposition === 'terugbelafspraak' && tbaVoorId) {
      const collega = tbaCollegas.find(c => c.id === tbaVoorId)
      if (collega) {
        tbaVoorRef.current = { id: collega.id, naam: collega.full_name || 'collega' }
        eindNotitie = `Terugbellen door ${tbaVoorRef.current.naam}${dispositionNotes.trim() ? ` - ${dispositionNotes.trim()}` : ''}`
      }
    }
    submitDisposition(selectedDisposition, eindNotitie, nextContactDate || null)
  }

  // v29: vorige gesprekken op deze lead (ook van collega's) - compacte lijst
  // v149: offerte-knoppen, compliance-melding en lijstnaam; gedeeld door de oude
  // subkop (v1) en de nieuwe belscherm-kop (BelHero, v2).
  const renderSubActies = () => (
    <>
              {canMakeOfferte && !isRecruitmentCampaign && (
                <a href={offerteHrefForLead(currentLead.id)} target="_blank" rel="noopener" className="btn btn-outline btn-sm"
                   title="Opent de offerte-tool, voorgevuld met de gegevens van deze lead"
                   style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', whiteSpace: 'nowrap' }}>
                  <FileSignature size={14} /> {canMakeVerduurzaming ? 'Offerte bestelplatform' : 'Offerte maken'}
                </a>
              )}
              {canMakeVerduurzaming && !isRecruitmentCampaign && (
                <a href={verduurzamingHrefForLead(currentLead.id)} target="_blank" rel="noopener" className="btn btn-outline btn-sm"
                   title="Opent de verduurzaming-offerte, voorgevuld met de gegevens van deze lead"
                   style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', whiteSpace: 'nowrap' }}>
                  <FileSignature size={14} /> {canMakeOfferte ? 'Offerte verduurzaming' : 'Offerte maken'}
                </a>
              )}
              {canMakeVrij && !isRecruitmentCampaign && (
                <a href={vrijeOfferteHrefForLead(currentLead.id)} target="_blank" rel="noopener" className="btn btn-outline btn-sm"
                   title="Opent de offerte op maat, voorgevuld met de gegevens van deze lead"
                   style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', whiteSpace: 'nowrap' }}>
                  <FileSignature size={14} /> {(canMakeOfferte || canMakeVerduurzaming) ? 'Offerte op maat' : 'Offerte maken'}
                </a>
              )}
              {!isRecruitmentCampaign && !isBackofficeMode && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setMeldingOpen(true)}
                  title="Klacht, bezwaar, AVG-verzoek of ACM-melding bij deze lead vastleggen"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                  <FileWarning size={14} /> Compliance-melding
                </button>
              )}
              {listName !== 'Direct' && <div title="Lijst" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', padding: '4px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', whiteSpace: 'nowrap', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                 {listName}
              </div>}
              {meldingOpen && (
                <ComplianceMeldingModal lead={currentLead} onClose={() => setMeldingOpen(false)}
                  onSaved={(nieuw) => { setMeldingOpen(false); if (nieuw) setLiveLead(nieuw) }} />
              )}
    </>
  )

  const renderCallHistory = (vrij = false) => {
    if (callHistory.length === 0) return null
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', ...(vrij ? { marginTop: 10 } : { maxHeight: isMobile ? '160px' : '140px', overflowY: 'auto' }) }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>
          <History size={12} /> Vorige gesprekken ({callHistory.length})
        </div>
        {callHistory.map((h, i) => {
          const d = getStatusDetails(h.disposition)
          return (
            <div key={i} style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: '8px', padding: '7px 10px', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ background: d.bg, color: d.color, padding: '1px 8px', borderRadius: '5px', fontWeight: 800, fontSize: '0.7rem' }}>{d.label}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>
                  {new Date(h.disposed_at).toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit' })} {new Date(h.disposed_at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', fontWeight: 700 }}>{h.agent_name}</span>
              </div>
              {h.notes && <div style={{ marginTop: '3px', color: 'var(--text-primary)', lineHeight: 1.4 }}>{h.notes}</div>}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <AnimatePresence>
      {isWorking && currentLead && (
        <motion.div
          className="wi-shell" // v163: haakje voor de laag Glas (skin-glas.css)
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'var(--bg-dark)',
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            color: 'var(--text-main)',
            overflow: 'hidden'
          }}
        >
          {/* v71: waarschuwing als het afboeken niet is opgeslagen. De lead
              blijft staan, dus de beller kan het gewoon opnieuw proberen. */}
          {afboekFout && (
            <div style={{
              background: '#B91C1C', color: '#fff', padding: '10px 16px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: '12px', flexWrap: 'wrap', fontWeight: 700, fontSize: '0.88rem'
            }}>
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span style={{ textAlign: 'center' }}>
                Niet opgeslagen: {afboekFout} De lead blijft staan.
              </span>
              <button
                onClick={probeerAfboekenOpnieuw}
                disabled={isSubmitting}
                style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  background: '#fff', color: '#B91C1C', border: 'none',
                  borderRadius: '6px', padding: '6px 12px', fontWeight: 800,
                  cursor: isSubmitting ? 'default' : 'pointer', fontSize: '0.85rem'
                }}
              >
                <RefreshCw size={14} /> {isSubmitting ? 'Bezig...' : 'Opnieuw proberen'}
              </button>
            </div>
          )}

          {/* Top Header */}
          <header className="wi-topbar" style={{ background: 'var(--primary-dark)', color: 'var(--text-on-accent)', padding: isMobile ? '8px 12px' : '8px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div className="flex items-center gap-4 wi-top-links">
               <h2 className="wi-top-title" style={{ margin: 0, fontSize: '1.2rem', display: 'flex', gap: '8px', alignItems: 'center', fontWeight: 700 }}>
                 <Phone size={18} />
                 <span className="wi-top-tekst">{isBackofficeMode ? 'Backoffice - Monteur inplannen' : 'Belmodus'}</span>
               </h2>
               <span className="wi-top-chip" style={{ background: 'var(--secondary)', color: 'var(--primary-dark)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold' }}>Vandaag: {todayCalls}</span>
               {/* v150: eigen dagdoel (klik om te zetten) en live bereik */}
               <DoelChip gedaan={todayCalls} standaard={dailyTarget} />
               <BereikChip />
               {progress && (
                 <span className="wi-top-chip" style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', padding: '2px 10px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                   Nog {progress.remaining} in wachtrij
                 </span>
               )}
            </div>
            <button className="wi-top-close" onClick={klikStoppen} style={{ background: 'transparent', border: '1px solid var(--border-strong)', color: 'var(--text-primary)', padding: '4px 12px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}><X size={16} /> <span className="wi-top-tekst">Sluiten</span></button>
          </header>

          {/* Sub Header */}
          {isV2 ? (
            <BelHero
              lead={{ ...currentLead, ...editableLead, status: currentLead.status, next_contact_date: currentLead.next_contact_date, geen_gehoor_reeks: currentLead.geen_gehoor_reeks }}
              magBellen={magBellen}
              isMobile={isMobile}
              kopieKnop={<CopyButton text={currentLead.phone} label="Telefoonnummer Kopiëren" />}
              acties={renderSubActies()}
              onNotitie={() => window.dispatchEvent(new Event('reachconnect:notitie'))}
            />
          ) : (
          <div style={{ background: 'var(--bg-card)', borderBottom: '1px solid var(--border)', padding: isMobile ? '10px 14px' : '10px 24px', display: 'flex', gap: '10px', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', minWidth: 0 }}>
               <h1 style={{ margin: 0, fontSize: isMobile ? '1.05rem' : '1.2rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentLead.name}</h1>
               <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                 {magBellen ? (
                   <>
                     <p style={{ margin: 0, fontSize: isMobile ? '0.95rem' : '1rem', fontWeight: 700, color: 'var(--primary)' }}>{currentLead.phone}</p>
                     {currentLead.phone && <CopyButton text={currentLead.phone} label="Telefoonnummer Kopiëren" />}
                   </>
                 ) : (
                   <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, color: 'var(--danger)' }} title="Zie het blok hieronder">Nummer verborgen</p>
                 )}
               </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {isV2 && !isMobile && magBellen && currentLead.phone && (
                <a href={`tel:${currentLead.phone}`} className="wi-bel-groot" title={`Bel ${currentLead.phone}`} style={{ order: 99 }}>
                  <Phone size={16} /> Bellen
                </a>
              )}
              {renderSubActies()}
            </div>
          </div>
          )}

          {/* v171: alles tussen de kop en de afboekknoppen scrollt als 1 geheel.
              Voorheen stonden meldingen, script en settertool vast boven <main>,
              waardoor de contactkaart en notities op een laag scherm of telefoon
              geen ruimte meer hadden. */}
          <div className="wi-midden" style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
          {/* v186: strook van de belvloer (blijft bovenaan plakken) + popup. Toont
              niets als dit project geen belvloer heeft. */}
          <BelvloerStrook campaignId={briefingCampaignId} leadId={currentLead?.id} />
          {/* v65: open of getekende offerte van deze lead, live uit public.offertes
              v70: en hoe ver de bron komt met een verstuurde mail (lead_mail_status) */}
          {!isRecruitmentCampaign && (
            <div className="wi-briefings" style={{ padding: isMobile ? '8px 12px 0' : '8px 24px 0' }}>
              {!isBackofficeMode && (
                <div className="wi-briefing-item" style={{ marginBottom: 8 }}>
                  <ComplianceLeadBlok
                    lead={currentLead}
                    project={complianceProject}
                    compact={isMobile}
                    losseKnop={false}
                    onChanged={(nieuw) => setLiveLead(nieuw)}
                  />
                  {(belStatus === 'toestemming_nodig' || belStatus === 'afgemeld') && (
                    <button type="button" className="btn btn-sm btn-secondary" disabled={overslaanBezig} onClick={slaNietBelbaarOver} style={{ marginTop: 8 }}>
                      {overslaanBezig ? 'Bezig...' : workingLead ? 'Niet bellen, sluiten' : 'Niet bellen, volgende lead'}
                    </button>
                  )}
                </div>
              )}
              <OvergenomenBanner lead={currentLead} />
              <KlantBlok lead={currentLead} />
              <OfferteBriefing leadId={currentLead.id} />
              <MailStatusBriefing leadId={currentLead.id} compact={!isMobile} />
            </div>
          )}

          {/* v29: briefing-tabs - belscript en projectinfo, inklapbaar
              v95: + link om hetzelfde script in een apart browsertabblad te
              openen/bewerken (/briefing/:campaignId), ook als er nog niets
              staat - zo kan een beller er zelf een aanmaken. */}
          {(briefing?.call_script || briefing?.project_info || briefingCampaignId) && (
            <div className="wi-scriptrij" style={{ background: 'var(--bg-card)', borderBottom: '1px solid var(--border)', padding: isMobile ? '8px 12px' : '8px 24px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {[
                  briefing?.call_script && { id: 'script', label: 'Belscript', icon: <BookOpen size={14} /> },
                  briefing?.project_info && { id: 'info', label: 'Projectinfo', icon: <Info size={14} /> }
                ].filter(Boolean).map(t => {
                  const open = briefingTab === t.id
                  return (
                    <button
                      key={t.id}
                      onClick={() => setBriefingTab(open ? null : t.id)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '6px',
                        background: open ? 'var(--primary)' : 'var(--bg-elevated)',
                        color: open ? 'var(--text-on-accent)' : 'var(--text-primary)',
                        border: '1px solid ' + (open ? 'var(--primary)' : 'var(--border)'),
                        padding: '6px 14px', borderRadius: '8px', fontWeight: 700,
                        fontSize: '0.78rem', cursor: 'pointer', transition: 'all 0.15s'
                      }}
                    >
                      {t.icon} {t.label} <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                    </button>
                  )
                })}
                {briefingCampaignId && (
                  <a
                    href={`/briefing/${briefingCampaignId}?venster=1`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Script in een apart venster openen, naast het belscherm"
                    onClick={e => {
                      // v171: klein los venster dat je naast het belscherm zet; lukt dat niet, dan een gewoon tabblad
                      const w = window.open(`/briefing/${briefingCampaignId}?venster=1`, 'reachconnect-script', 'popup,width=560,height=860')
                      if (w) { e.preventDefault(); w.focus() }
                    }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '6px',
                      background: 'var(--bg-elevated)', color: 'var(--text-muted)',
                      border: '1px solid var(--border)', padding: '6px 12px', borderRadius: '8px',
                      fontWeight: 700, fontSize: '0.78rem', textDecoration: 'none', marginLeft: 'auto'
                    }}
                  >
                    <ExternalLink size={13} /> Script in apart venster
                  </a>
                )}
              </div>
              {briefingTab && (
                <div style={{
                  marginTop: '8px', padding: '12px 14px', background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)', borderRadius: '10px',
                  maxHeight: isMobile ? '35vh' : '28vh', overflowY: 'auto',
                  whiteSpace: 'pre-wrap', fontSize: '0.9rem', lineHeight: 1.55,
                  color: 'var(--text-primary)'
                }}>
                  {briefingTab === 'script' ? briefing?.call_script : briefing?.project_info}
                </div>
              )}
            </div>
          )}

          {setterActief && (
            <SetterScript tool={setterToolDef} kaart={setterKaart} setKaart={setSetterKaart}
              lead={currentLead} setterNaam={profile?.full_name} isMobile={isMobile} />
          )}

          <main className={isV2 ? 'wi-main-v2' : undefined} style={isV2 ? undefined : { flex: '1 0 auto', padding: isMobile ? '12px' : '14px 24px', display: 'flex', flexDirection: 'column' }}>

            {isV2 ? (
              /* v181: rustig middenstuk zonder scrollen. Notitie = knop. */
              <LeadPaneel
                lead={editableLead}
                isMobile={isMobile}
                magBellen={magBellen}
                pogingen={currentLead.contact_attempts || 0}
                labelVoor={label => isRecruitmentCampaign ? (RECRUITMENT_FIELD_LABELS[label] || label) : (isBackofficeMode ? (BACKOFFICE_FIELD_LABELS[label] || label) : label)}
                onVeld={(veld, waarde) => setEditableLead(prev => ({ ...prev, [veld]: waarde }))}
                onOpslaan={async (overrides) => {
                  try { return await saveLeadEdits(overrides) } catch (err) { toast(`Wijziging niet opgeslagen: ${foutTekst(err)}`, 'error', 8000); return 'fout' }
                }}
                geschiedenis={renderCallHistory(true)}
                aantalGesprekken={callHistory.length}
                naamBeller={profile?.full_name}
              />
            ) : isMobile ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Mobiel: grote belknop bovenaan - opent direct de telefoon-app.
                    v171: in v2 staat hij in de kop (BelHero), die blijft altijd in beeld. */}
                {!isV2 && currentLead.phone && magBellen && (
                  <a
                    href={`tel:${currentLead.phone}`}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
                      background: 'linear-gradient(90deg, var(--success) 0%, #059669 100%)',
                      color: '#fff', padding: '16px', borderRadius: '14px',
                      fontWeight: 900, fontSize: '1.1rem', letterSpacing: '0.5px',
                      textDecoration: 'none', boxShadow: '0 6px 20px rgba(16,185,129,0.35)'
                    }}
                  >
                    <Phone size={22} /> BEL
                  </a>
                )}

                {/* Notities voorop - dat is waar de beller mee werkt */}
                <div style={{ background: 'var(--bg-card)', padding: '12px', borderRadius: '12px', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '0 0 6px' }}>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.7rem', margin: 0, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>Notities</p>
                    <button type="button" onClick={() => setNotesExpanded(v => !v)} style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 700, fontSize: '0.7rem', cursor: 'pointer', padding: '2px 4px' }}>
                      {notesExpanded ? <><Minimize2 size={13} /> Inklappen</> : <><Maximize2 size={13} /> Uitklappen</>}
                    </button>
                  </div>
                  <textarea value={editableLead.notes || ''} onChange={e => setEditableLead({ ...editableLead, notes: e.target.value })} rows={notesExpanded ? 14 : 6} style={{ width: '100%', padding: '10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.95rem', lineHeight: 1.4, resize: 'vertical' }} placeholder="Notities en bijzonderheden..." />
                  <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                    <button onClick={klikOpslaan} disabled={opslaanStatus === 'bezig'} style={{ flex: 1, background: opslaanKleur, color: 'var(--text-on-accent)', border: 'none', padding: '10px', borderRadius: '8px', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer', transition: 'background 0.2s' }}>
                      {opslaanStatus === 'ok' || opslaanStatus === 'niets' ? <CheckCircle2 size={14} style={{ verticalAlign: '-2px', marginRight: '6px' }} /> : <Save size={14} style={{ verticalAlign: '-2px', marginRight: '6px' }} />}{opslaanTekst}
                    </button>
                    <button onClick={() => setShowMobileDetails(v => !v)} style={{ flex: 1, background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border)', padding: '10px', borderRadius: '8px', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer' }}>
                      {showMobileDetails ? 'Verberg gegevens' : 'Alle gegevens'}
                    </button>
                  </div>
                </div>

                {editableLead.website && (
                  <a href={normalizeWebsite(editableLead.website) || editableLead.website} target="_blank" rel="nofollow noopener noreferrer" referrerPolicy="no-referrer" style={{ padding: '10px', borderRadius: '10px', background: 'var(--primary)', color: 'var(--text-on-accent)', fontWeight: 700, fontSize: '0.85rem', textDecoration: 'none', textAlign: 'center' }}>
                    {displayWebsite(editableLead.website)} openen ↗
                  </a>
                )}

                {callHistory.length > 0 && (
                  <div style={{ background: 'var(--bg-card)', padding: '12px', borderRadius: '12px', border: '1px solid var(--border)' }}>
                    {renderCallHistory()}
                  </div>
                )}

                {showMobileDetails && (
                  <div style={{ background: 'var(--bg-card)', padding: '12px', borderRadius: '12px', border: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 10px' }}>
                    {[
                      ['Bedrijfsnaam', 'name'], ['Contactpersoon', 'contact_person'],
                      ['Functie', 'function'], ['Email', 'email'],
                      ['Telefoonnummer', 'phone'], ['Website', 'website'],
                      ['Straat', 'address'], ['Huisnr.', 'house_number'],
                      ['Postcode', 'postal_code'], ['Plaats', 'city'],
                      ['Extra info 1', 'extra_info1'], ['Extra info 2', 'extra_info2'], ['Extra info 3', 'extra_info3']
                    ].map(([label, field]) => (
                      <div key={field}>
                        <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{isRecruitmentCampaign ? (RECRUITMENT_FIELD_LABELS[label] || label) : (isBackofficeMode ? (BACKOFFICE_FIELD_LABELS[label] || label) : label)}</label>
                        <input type="text" value={editableLead[field] || ''} onChange={e => setEditableLead({ ...editableLead, [field]: e.target.value })} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* Desktop: alles in één oogopslag. Op een laag scherm (veel
                 blokken erboven) krimpt het raster niet meer tot onder zijn
                 inhoud, maar scrollt <main> zodat Telefoonnummer/Website
                 altijd bereikbaar blijven (fix 23-09, melding Lily). */
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)', gap: '14px', alignItems: 'stretch', flex: '1 0 auto' }}>

                {/* Contactkaart */}
                <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  {/* v103: rustige kop + snelle acties (bellen, mailen, route, website) */}
                  <div className="wi-card-head">
                    <span className="wi-card-title"><Users size={15} style={{ color: 'var(--success)' }} /> Contactkaart</span>
                    <div className="wi-quick">
                      {magBellen && editableLead.phone && (
                        <a href={`tel:${editableLead.phone}`} className="wi-quick-btn is-call" title={`Bel ${editableLead.phone}`}><Phone size={13} /> Bellen</a>
                      )}
                      {editableLead.email && (
                        <a href={`mailto:${editableLead.email}`} className="wi-quick-btn" title={editableLead.email}><Mail size={13} /> Mail</a>
                      )}
                      {(editableLead.address || editableLead.city) && (
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([editableLead.address, editableLead.house_number, editableLead.postal_code, editableLead.city].filter(Boolean).join(' '))}`}
                          target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
                          className="wi-quick-btn" title="Route in Google Maps"
                        ><Navigation size={13} /> Route</a>
                      )}
                      {editableLead.website && (
                        <a
                          href={normalizeWebsite(editableLead.website) || editableLead.website}
                          target="_blank" rel="nofollow noopener noreferrer" referrerPolicy="no-referrer"
                          className="wi-quick-btn" title={editableLead.website}
                        ><Globe size={13} /> Website</a>
                      )}
                    </div>
                  </div>
                  <div style={{ padding: '14px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 14px', alignContent: 'start' }}>
                    <div>
                      <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{isRecruitmentCampaign ? RECRUITMENT_FIELD_LABELS.Bedrijfsnaam : (isBackofficeMode ? BACKOFFICE_FIELD_LABELS.Bedrijfsnaam : 'Bedrijfsnaam')}</label>
                      <input type="text" value={editableLead.name || ''} onChange={e => setEditableLead({...editableLead, name: e.target.value})} style={{ ...{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }, fontWeight: 600 }}/>
                    </div>
                    <div>
                      <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Telefoonnummer</label>
                      {magBellen ? (
                        <input type="text" value={editableLead.phone || ''} onChange={e => setEditableLead({...editableLead, phone: e.target.value})} style={{ ...{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }, fontWeight: 700, fontSize: '1rem' }}/>
                      ) : (
                        <div style={{ padding: '7px 10px', border: '1px dashed var(--danger)', borderRadius: '8px', color: 'var(--danger)', fontSize: '0.85rem', fontWeight: 700 }}>Verborgen (zie compliance-blok)</div>
                      )}
                    </div>
                    <div>
                      <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{isRecruitmentCampaign ? RECRUITMENT_FIELD_LABELS.Contactpersoon : 'Contactpersoon'}</label>
                      <input type="text" value={editableLead.contact_person || ''} onChange={e => setEditableLead({...editableLead, contact_person: e.target.value})} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}/>
                    </div>
                    <div>
                      <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Email</label>
                      <input type="text" value={editableLead.email || ''} onChange={e => setEditableLead({...editableLead, email: e.target.value})} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}/>
                    </div>
                    <div>
                      <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{isRecruitmentCampaign ? RECRUITMENT_FIELD_LABELS.Functie : 'Functie'}</label>
                      <input type="text" value={editableLead.function || ''} onChange={e => setEditableLead({...editableLead, function: e.target.value})} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}/>
                    </div>
                    <div>
                      <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Website</label>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <input type="text" value={editableLead.website || ''} onChange={e => setEditableLead({...editableLead, website: e.target.value})} placeholder="..." style={{ ...{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }, flex: 1, minWidth: 0, width: 'auto' }}/>
                        {editableLead.website && (
                          <a
                            href={normalizeWebsite(editableLead.website) || editableLead.website}
                            target="_blank" rel="nofollow noopener noreferrer" referrerPolicy="no-referrer"
                            title={editableLead.website}
                            aria-label="Website openen"
                            style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: '8px', background: 'var(--accent-soft)', color: 'var(--accent)', textDecoration: 'none' }}
                          >
                            <ExternalLink size={15} />
                          </a>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px' }}>
                      <div>
                        <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Straat</label>
                        <input type="text" value={editableLead.address || ''} onChange={e => setEditableLead({...editableLead, address: e.target.value})} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}/>
                      </div>
                      <div>
                        <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Huisnr.</label>
                        <input type="text" value={editableLead.house_number || ''} onChange={e => setEditableLead({...editableLead, house_number: e.target.value})} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}/>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px' }}>
                      <div>
                        <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Postcode</label>
                        <input type="text" value={editableLead.postal_code || ''} onChange={e => setEditableLead({...editableLead, postal_code: e.target.value})} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}/>
                      </div>
                      <div>
                        <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginBottom: '3px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Plaats</label>
                        <input type="text" value={editableLead.city || ''} onChange={e => setEditableLead({...editableLead, city: e.target.value})} placeholder="..." style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}/>
                      </div>
                    </div>
                  </div>
                  {/* v103: extra info in dezelfde kaart (was een los blok rechts) */}
                  <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', borderTop: '1px solid var(--border)', paddingTop: 12 }}><StickyNote size={12} /> Extra informatie</label>
                    {['extra_info1', 'extra_info2', 'extra_info3'].map((field, idx) => (extraOpen || (editableLead[field] || '').trim()) && (
                      <input
                        key={field}
                        type="text"
                        value={editableLead[field] || ''}
                        onChange={e => setEditableLead({ ...editableLead, [field]: e.target.value })}
                        placeholder={isRecruitmentCampaign
                          ? (RECRUITMENT_FIELD_LABELS[`Extra info ${idx + 1}`] || `Extra info ${idx + 1}`)
                          : `Extra info ${idx + 1}`}
                        style={{ width: '100%', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                      />
                    ))}
                    {!extraOpen && ['extra_info1', 'extra_info2', 'extra_info3'].some(f => !(editableLead[f] || '').trim()) && (
                      <button type="button" className="wi-quick-btn" onClick={() => setExtraOpen(true)} style={{ alignSelf: 'flex-start' }}>
                        + Extra info toevoegen
                      </button>
                    )}
                  </div>
                </div>

                {/* Rechts: notities (rekt mee) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minHeight: 0 }}>
                  <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                    <div className="wi-card-head">
                      <span className="wi-card-title"><StickyNote size={15} style={{ color: 'var(--secondary)' }} /> Notities & geschiedenis</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="wi-chip">Pogingen: {currentLead.contact_attempts || 0}</span>
                        <button type="button" className="wi-quick-btn" onClick={() => setNotesExpanded(v => !v)} title={notesExpanded ? 'Notitieveld inklappen' : 'Notitieveld uitklappen'}>
                          {notesExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                        </button>
                      </span>
                    </div>
                    <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1, minHeight: 0 }}>
                      <textarea
                        value={editableLead.notes || ''}
                        onChange={e => setEditableLead({...editableLead, notes: e.target.value})}
                        style={{ width: '100%', flex: 1, minHeight: notesExpanded ? '340px' : '150px', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: '1.5', resize: 'vertical', transition: 'min-height 0.15s ease' }}
                        placeholder="Voer hier alle relevante gespreksnotities in..."
                      />
                      <button onClick={klikOpslaan} disabled={opslaanStatus === 'bezig'} style={{ alignSelf: 'flex-end', background: opslaanKleur, color: 'var(--text-on-accent)', border: 'none', padding: '8px 18px', borderRadius: '6px', cursor: 'pointer', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', transition: 'background 0.2s' }}>
                        {opslaanStatus === 'ok' || opslaanStatus === 'niets' ? <CheckCircle2 size={15} /> : <Save size={15} />} {opslaanTekst}
                      </button>
                      {renderCallHistory()}
                    </div>
                  </div>

                </div>
              </div>
            )}
          </main>
          </div>

          {/* Action Bar (Footer) */}
          {terugdraai && (
            <div className="wi-terugdraai" role="status">
              <span>Afgeboekt: <strong>{terugdraai.label}</strong>{terugdraai.naam ? ` bij ${terugdraai.naam}` : ''}.</span>
              <button type="button" onClick={doeTerugdraai} disabled={terugBezig || claiming} className="wi-terugdraai-knop">
                {terugBezig ? 'Bezig...' : 'Ongedaan maken'}
              </button>
            </div>
          )}
          <footer className="wi-footer" style={{ 
            position: 'relative',
            background: 'var(--bg-card)', 
            borderTop: '1px solid var(--border)', 
            padding: isMobile ? '10px' : '10px 24px', 
            display: 'flex', 
            justifyContent: 'center', 
            gap: '8px', 
            flexWrap: 'wrap',
            maxHeight: isMobile ? (isV2 ? '48vh' : '30vh') : 'auto', // v166: v2 heeft een vaste, korte indeling
            overflowY: isMobile ? 'auto' : 'visible'
          }}>
            {!knoppenKlaar ? (
              <span className="wi-knoppen-laden" role="status">Knoppen laden...</span>
            ) : (<>
            {(() => {
              const knop = d => (
                <button
                  key={d.id}
                  disabled={isSubmitting}
                  onClick={() => kiesAfboeking(d)}
                  className="wi-dispo"
                  style={{
                    '--c': d.color,
                    minWidth: isMobile ? '110px' : undefined,
                    flex: isMobile ? '1 1 120px' : '0 1 auto'
                  }}
                >
                  {d.icon} {d.label}
                </button>
              )
              // v1 (noodknop admin): alles zoals het was
              if (!isV2) return directDispositions.map(knop)
              // v166: vaste indeling, op computer en telefoon gelijk
              const toets = d => { const i = sneltoetsen.indexOf(d); return i === -1 || isMobile ? null : i + 1 }
              const knopV2 = d => (
                <button
                  key={d.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => { setTerugOpen(false); setMeerOpen(false); kiesAfboeking(d) }}
                  className="wi-dispo"
                  style={{ '--c': d.color, ...(isMobile ? { flex: '1 1 30%', minWidth: 0 } : {}) }}
                  title={toets(d) ? `Sneltoets ${toets(d)}` : undefined}
                >
                  {toets(d) && <span className="wi-key" aria-hidden="true">{toets(d)}</span>}
                  {!isMobile && d.icon} {knopTekst(d)}
                </button>
              )
              const terugToets = sneltoetsen.indexOf('terug')
              const terugKnop = v2Groepen.terug.length > 0 && (
                <div style={{ position: 'relative', display: 'flex', ...(isMobile ? { flex: '1 1 30%', minWidth: 0 } : {}) }}>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => { setMeerOpen(false); setTerugOpen(v => !v) }}
                    className="wi-dispo"
                    aria-expanded={terugOpen}
                    style={{ '--c': '#8B5CF6', width: '100%' }}
                    title={terugToets !== -1 && !isMobile ? `Sneltoets ${terugToets + 1}` : undefined}
                  >
                    {terugToets !== -1 && !isMobile && <span className="wi-key" aria-hidden="true">{terugToets + 1}</span>}
                    {!isMobile && <Clock size={16} />} Terugbellen {terugOpen ? '▾' : '▴'}
                  </button>
                  {terugOpen && (
                    <>
                      <div onClick={() => setTerugOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                      <div className="wi-meer-menu wi-terug-menu" role="menu">
                        <span className="wi-dgroep-label" style={{ padding: '2px 4px' }}>Wanneer bel je terug?</span>
                        {v2Groepen.terug.map((d, i) => (
                          <button
                            key={d.id}
                            type="button"
                            role="menuitem"
                            disabled={isSubmitting}
                            onClick={() => { setTerugOpen(false); kiesAfboeking(d) }}
                            className="wi-dispo"
                            style={{ '--c': d.color, width: '100%', justifyContent: 'flex-start' }}
                          >
                            {!isMobile && <span className="wi-key" aria-hidden="true">{i + 1}</span>}
                            {knopTekst(d)}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )
              return (
                <div className="wi-dv2">
                  {v2Groepen.niet.length > 0 && (
                    <div className="wi-dgroep"><span className="wi-dgroep-label">Niet gesproken</span>{v2Groepen.niet.map(knopV2)}</div>
                  )}
                  {(v2Groepen.gesproken.length > 0 || terugKnop) && (
                    <div className="wi-dgroep"><span className="wi-dgroep-label">Gesprek gehad</span>{v2Groepen.gesproken.map(knopV2)}{terugKnop}</div>
                  )}
                </div>
              )
            })()}
            {/* v105: nieuw design - de rest onder "Meer ..." */}
            {meerDispositions.length > 0 && (
              <div style={{ position: 'relative', flex: isMobile ? '1 1 120px' : '0 1 auto', display: 'flex' }}>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => { setTerugOpen(false); setBevestigId(null); setMeerOpen(v => !v) }}
                  className="wi-dispo"
                  aria-expanded={meerOpen}
                  style={{ '--c': 'var(--text-secondary)', width: '100%' }}
                >
                  Meer {meerOpen ? '▾' : '▴'}
                </button>
                {meerOpen && (
                  <>
                    <div onClick={() => setMeerOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                    <div className="wi-meer-menu" role="menu">
                      {meerDispositions.map(d => (
                        <button
                          key={d.id}
                          type="button"
                          role="menuitem"
                          disabled={isSubmitting}
                          onClick={() => {
                            // v166: Niet meer bellen (blacklist) vraagt een tweede klik
                            if (isGevaar(d)) { klikGevaar(d, () => setMeerOpen(false)); return }
                            setMeerOpen(false); kiesAfboeking(d)
                          }}
                          className={`wi-dispo${isGevaar(d) ? ' wi-gevaar' : ''}${bevestigId === d.id ? ' is-bevestig' : ''}`}
                          style={{ '--c': d.color, width: '100%', justifyContent: 'flex-start' }}
                        >
                          {d.icon} {bevestigId === d.id ? 'Klik nog een keer: niet meer bellen' : knopTekst(d)}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            {/* v182: extra acties staan rechts in een eigen groep. Komen ze later
                binnen (mailservice laadt apart), dan verspringen de afboekknoppen niet. */}
            <div className="wi-extra">
            {bronAfspraken && !isBackofficeMode && !isRecruitmentCampaign && (
              <button
                disabled={isSubmitting}
                onClick={openBronAfspraak}
                title={`Kennismakingsgesprek inplannen bij de closer van ${mailSourceLabel(mailService.source)} en afboeken op Afspraak gemaakt`}
                className="glow-hover"
                style={{
                  background: 'var(--bg-elevated)', border: '1px solid var(--accent)', color: 'var(--accent)',
                  padding: isMobile ? '8px 10px' : '8px 14px', borderRadius: '8px', fontWeight: 700, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '8px', minWidth: isMobile ? '110px' : '118px',
                  fontSize: isMobile ? '0.75rem' : '0.78rem', flex: isMobile ? '1 1 120px' : '0 1 auto',
                  justifyContent: 'center', transition: 'all 0.2s'
                }}
              >
                <CalendarCheckIcon size={18} /> {isV2 ? 'Gesprek inplannen' : 'GESPREK INPLANNEN'}
              </button>
            )}
            {mailOptinEnabled && !isBackofficeMode && !isRecruitmentCampaign && (() => {
              const gedaan = !!currentLead.mail_opt_in_at || optInGedaan.has(currentLead.id)
              return (
                <button
                  disabled={isSubmitting}
                  onClick={() => setShowOptIn(true)}
                  title={gedaan ? 'Opt-in staat vast. Klik om het e-mailadres aan te passen.' : 'De klant zei dat mailen mag: kopie van de lead naar de maillijst van dit project'}
                  className="glow-hover"
                  style={{
                    background: gedaan ? 'var(--success-bg)' : 'var(--bg-elevated)', border: '1px solid var(--success)', color: 'var(--success)',
                    padding: isMobile ? '8px 10px' : '8px 14px', borderRadius: '8px', fontWeight: 700, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '8px', minWidth: isMobile ? '110px' : '118px',
                    fontSize: isMobile ? '0.75rem' : '0.78rem', flex: isMobile ? '1 1 120px' : '0 1 auto',
                    justifyContent: 'center', transition: 'all 0.2s'
                  }}
                >
                  <MailCheck size={18} /> {isV2 ? (gedaan ? 'Opt-in staat vast' : 'Opt-in mail') : (gedaan ? 'OPT-IN STAAT VAST' : 'OPT-IN MAIL')}
                </button>
              )
            })()}
            {mailService && !isBackofficeMode && !isRecruitmentCampaign && (
              <button
                disabled={isSubmitting}
                onClick={() => setShowMailModal(true)}
                title={`Mail via ${mailSourceLabel(mailService.source)} en afboeken op Mail verstuurd (opvolgen over ${mailService.follow_up_days || 5} dagen)`}
                className="glow-hover"
                style={{
                  background: 'var(--bg-elevated)', border: '1px solid #0EA5E9', color: '#0EA5E9',
                  padding: isMobile ? '8px 10px' : '8px 14px', borderRadius: '8px', fontWeight: 700, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '8px', minWidth: isMobile ? '110px' : '118px',
                  fontSize: isMobile ? '0.75rem' : '0.78rem', flex: isMobile ? '1 1 120px' : '0 1 auto',
                  justifyContent: 'center', transition: 'all 0.2s', boxShadow: '0 4px 12px #0EA5E920'
                }}
                onMouseEnter={e => { e.currentTarget.style.background = '#0EA5E9'; e.currentTarget.style.color = 'white' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-elevated)'; e.currentTarget.style.color = '#0EA5E9' }}
              >
                <Mail size={18} /> {isV2 ? 'Mailingservice' : 'MAILINGSERVICE'}
              </button>
            )}
            </div>
            </>)}
          </footer>

          {showMailModal && mailService && (
            <MailingserviceModal
              key={currentLead.id}
              lead={currentLead}
              defaults={{
                email: editableLead.email ?? currentLead.email,
                contactpersoon: editableLead.contact_person ?? currentLead.contact_person
              }}
              mailService={mailService}
              listId={workingListId || currentLead.lead_list_id}
              onClose={() => setShowMailModal(false)}
              onSent={handleMailSent}
              onQueued={handleMailQueued}
            />
          )}

          {showOptIn && mailOptinEnabled && (
            <MailOptInModal
              key={`optin-${currentLead.id}`}
              lead={currentLead}
              defaults={{
                email: editableLead.email ?? currentLead.email,
                contactpersoon: editableLead.contact_person ?? currentLead.contact_person
              }}
              onClose={() => setShowOptIn(false)}
              onKlaar={(r) => {
                setOptInGedaan(prev => new Set(prev).add(currentLead.id))
                setShowOptIn(false)
                toast(r?.bestond ? `Opt-in bijgewerkt in ${r.list_name || 'de maillijst'}.` : `Opt-in vastgelegd. Kopie staat in ${r?.list_name || 'de maillijst'}. Boek het gesprek nu gewoon af.`, 'success')
              }}
            />
          )}

          {showBronAfspraak && bronAfspraken && (
            <BronAfspraakModal
              key={`bron-${currentLead.id}`}
              lead={currentLead}
              bron={mailService.source}
              notitie={dispositionNotes.trim()}
              onClose={() => setShowBronAfspraak(false)}
              onGeboekt={handleBronGeboekt}
            />
          )}

          {showAgendaPicker && (
            <AgendaPickerModal
              accountmanagers={accountmanagers}
              defaultAmId={selectedAmId}
              excludeLeadId={currentLead?.id}
              type={appointmentType}
              onClose={() => setShowAgendaPicker(false)}
              onConfirm={({ amId, date }) => {
                setSelectedAmId(amId)
                setNextContactDate(toDatetimeLocalValue(date))
                setShowAgendaPicker(false)
              }}
            />
          )}

          {/* Disposition Modal */}
          {showDispositionModal && (
            <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.85)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px' }}>
               {/* Popup past altijd in het scherm: max. schermhoogte, scrollt zelf en de afrondknop blijft onderaan staan */}
               <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '24px', width: '100%', maxWidth: '500px', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', padding: (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) ? '18px 22px 0' : '30px 30px 0', position: 'relative' }}>
                  <button onClick={() => setShowDispositionModal(false)} style={{ position: 'absolute', top: '15px', right: '15px', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={24} /></button>

                  <h2 style={{ color: 'var(--text-primary)', marginBottom: (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) ? '12px' : '20px', fontSize: (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) ? '1.15rem' : undefined, display: 'flex', alignItems: 'center', gap: '12px', paddingRight: '28px' }}>
                    {dispositions.find(d => d.id === selectedDisposition)?.icon}
                    {dispositions.find(d => d.id === selectedDisposition)?.label} AFHANDELEN
                  </h2>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) ? '10px' : '16px' }}>
                    {(selectedDisposition === 'terugbelafspraak' || selectedDisposition === 'later_bellen' || ((isRecruitmentCampaign || appointmentSchedulingEnabled) && selectedDisposition === 'afspraak_gemaakt')) && (
                      <div>
                        {/* v57/v91/v94: bij appointmentSchedulingEnabled ook accountmanager tonen + conflictwaarschuwing */}
                        {selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled && accountmanagers.length > 0 && (
                          <div style={{ marginBottom: '10px' }}>
                            <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '4px', fontSize: '0.85rem' }}>
                              {setterActief ? `Met welke ${setterToolDef.rolCloser}? (verplicht)` : 'Met welke accountmanager is de afspraak?'}
                            </label>
                            <PersonSelect
                              people={amBezet ? accountmanagers.filter(a => !amBezet.has(a.id) || a.id === selectedAmId) : accountmanagers}
                              value={selectedAmId || ''}
                              onChange={id => setSelectedAmId(id)}
                              placeholder="Kies een accountmanager"
                              showRole
                              className=""
                              style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                            />
                            {amBezet && amBezet.size > 0 && (() => {
                              const vrij = accountmanagers.filter(a => !amBezet.has(a.id)).length
                              return (
                                <div style={{ marginTop: '6px', fontSize: '0.78rem', color: vrij === 0 ? 'var(--error, #EF4444)' : 'var(--text-muted)', fontWeight: vrij === 0 ? 700 : 400 }}>
                                  {vrij === 0
                                    ? 'Niemand is vrij op het gekozen moment. '
                                    : `${vrij} van ${accountmanagers.length} vrij op het gekozen moment. Wie bezet is staat er niet bij. `}
                                  <button type="button" onClick={() => setNextContactDate('')} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--primary)', fontWeight: 700, cursor: 'pointer', fontSize: 'inherit', textDecoration: 'underline' }}>
                                    Ander moment kiezen
                                  </button>
                                </div>
                              )
                            })()}
                          </div>
                        )}

                        {/* v124: soort afspraak - bepaalt hoe lang de agenda geblokkeerd wordt */}
                        {selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled && !isRecruitmentCampaign && (
                          <div style={{ marginBottom: '10px' }}>
                            <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '4px', fontSize: '0.85rem' }}>
                              {setterActief ? 'Fysiek of online?' : 'Wat voor afspraak is het?'}
                            </label>
                            <div style={{ display: 'flex', gap: '8px' }}>
                              {(setterActief ? SETTER_VORMEN.map(v => ({ ...APPOINTMENT_TYPES.find(t => t.id === v.id), ...v })) : APPOINTMENT_TYPES).map(t => {
                                const actief = appointmentType === t.id
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setAppointmentType(t.id)}
                                    title={t.uitleg}
                                    style={{
                                      flex: 1, padding: '8px 6px', borderRadius: '8px', cursor: 'pointer', fontWeight: 800, fontSize: '0.85rem',
                                      border: `2px solid ${actief ? 'var(--primary)' : 'var(--border)'}`,
                                      background: actief ? 'var(--accent-soft)' : 'transparent',
                                      color: actief ? 'var(--primary)' : 'var(--text-primary)'
                                    }}
                                  >
                                    {t.label} <span style={{ fontWeight: 500, opacity: 0.8 }}>({duurTekst(t.minutes)})</span>
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )}
                        {/* v171: eerst de accountmanager, dan meteen zijn vrije dagen en tijden */}
                        {selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled && !isRecruitmentCampaign && accountmanagers.length > 0 && selectedAmId && (
                          <VrijeMomenten
                            amId={selectedAmId}
                            type={appointmentType}
                            value={nextContactDate}
                            excludeLeadId={currentLead.id}
                            onPick={d => setNextContactDate(toDatetimeLocalValue(d))}
                          />
                        )}
                        <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '8px', fontSize: '0.9rem' }}>
                          {selectedDisposition === 'afspraak_gemaakt' ? (isRecruitmentCampaign ? 'Wanneer is het gesprek?' : (appointmentSchedulingEnabled && accountmanagers.length > 0 ? 'Gekozen moment (of typ zelf)' : 'Wanneer is de afspraak?')) : 'Wanneer moet er teruggebeld worden?'}
                          {selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled && !isRecruitmentCampaign && (
                            <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> ({appointmentLabel(appointmentType)}, duurt {duurTekst(appointmentMinutes(appointmentType))})</span>
                          )}
                        </label>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch' }}>
                        <input
                          type="datetime-local"
                          step="900"
                          value={nextContactDate}
                          onChange={e => setNextContactDate(e.target.value)}
                          style={{ flex: 1, minWidth: 0, width: '100%', padding: '9px 12px', borderRadius: '8px', border: conflictWarning ? '1px solid var(--error, #EF4444)' : '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                        />

                        {/* v96: visuele agendakeuze i.p.v. blind typen - toont
                            meteen de agenda (afspraken + blokkades) van de
                            gekozen accountmanager */}
                        {selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled && accountmanagers.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowAgendaPicker(true)}
                            style={{
                              display: 'flex', alignItems: 'center', gap: '8px',
                              padding: '0 12px', borderRadius: '8px', whiteSpace: 'nowrap', flexShrink: 0,
                              border: '1px solid var(--primary)', background: 'transparent',
                              color: 'var(--primary)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer'
                            }}
                          >
                            <CalendarClock size={16} />
                            Hele week
                          </button>
                        )}
                        </div>

                        {/* v170: snelle keuzes, bijvoorbeeld over een week */}
                        {(selectedDisposition === 'terugbelafspraak' || selectedDisposition === 'later_bellen') && (
                          <div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                              {SNEL_TERUG.map(k => {
                                const waarde = snelTerugMoment(k.dagen, nextContactDate)
                                const actief = !!nextContactDate && nextContactDate.slice(0, 10) === waarde.slice(0, 10)
                                return (
                                  <button key={k.dagen} type="button" onClick={() => setNextContactDate(waarde)}
                                    style={{ padding: '7px 11px', borderRadius: '999px', cursor: 'pointer', fontWeight: 700, fontSize: '0.8rem',
                                      border: `1px solid ${actief ? 'var(--primary)' : 'var(--border)'}`,
                                      background: actief ? 'var(--accent-soft)' : 'transparent',
                                      color: actief ? 'var(--primary)' : 'var(--text-primary)' }}>
                                    {k.label}
                                  </button>
                                )
                              })}
                            </div>
                            {selectedDisposition === 'later_bellen' && !nextContactDate && (
                              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                                Kies je niets, dan komt de lead morgen terug.
                              </div>
                            )}
                          </div>
                        )}

                        {checkingConflict && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                            Beschikbaarheid controleren...
                          </div>
                        )}

                        {conflictWarning && (
                          <div style={{
                            background: 'rgba(239, 68, 68, 0.12)', border: '1px solid var(--error, #EF4444)',
                            color: 'var(--error, #EF4444)', borderRadius: '8px', padding: '10px 14px',
                            fontSize: '0.82rem', fontWeight: 600, marginTop: '8px'
                          }}>
                            {conflictWarning}
                          </div>
                        )}
                      </div>
                    )}

                    {/* v97: afspraakdetails voor de accountmanager - contactpersoon,
                        adres (met navigatie in de agenda) en hoe de klant erin staat */}
                    {selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled && (() => {
                      const inputStyle = { width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)', fontSize: '0.9rem' }
                      const labelStyle = { display: 'block', color: 'var(--text-muted)', marginBottom: '4px', fontSize: '0.85rem' }
                      const set = (k) => (e) => setEditableLead({ ...editableLead, [k]: e.target.value })
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                          <div>
                            <label style={labelStyle}>Contactpersoon (verplicht)</label>
                            <input type="text" value={editableLead.contact_person || ''} onChange={set('contact_person')} placeholder="Met wie is de afspraak?" style={inputStyle} />
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: '8px' }}>
                            <div>
                              <label style={labelStyle}>Straat{isVideocall ? '' : ' (verplicht)'}</label>
                              <input type="text" value={editableLead.address || ''} onChange={set('address')} placeholder="Straatnaam" style={inputStyle} />
                            </div>
                            <div>
                              <label style={labelStyle}>Nr.</label>
                              <input type="text" value={editableLead.house_number || ''} onChange={set('house_number')} placeholder="12" style={inputStyle} />
                            </div>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '8px' }}>
                            <div>
                              <label style={labelStyle}>Postcode</label>
                              <input type="text" value={editableLead.postal_code || ''} onChange={set('postal_code')} placeholder="1234 AB" style={inputStyle} />
                            </div>
                            <div>
                              <label style={labelStyle}>Plaats{isVideocall ? '' : ' (verplicht)'}</label>
                              <input type="text" value={editableLead.city || ''} onChange={set('city')} placeholder="Plaats" style={inputStyle} />
                            </div>
                          </div>
                          <div>
                            <label style={labelStyle}>Hoe staat de klant erin? (verplicht)</label>
                            <div style={{ display: 'flex', gap: '8px' }}>
                              {SENTIMENTS.map(s => {
                                const actief = appointmentSentiment === s.id
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => setAppointmentSentiment(s.id)}
                                    style={{
                                      flex: 1, padding: '8px 6px', borderRadius: '8px', cursor: 'pointer', fontWeight: 800, fontSize: '0.85rem',
                                      border: `2px solid ${actief ? s.color : 'var(--border)'}`,
                                      background: actief ? `${s.color}22` : 'transparent',
                                      color: actief ? s.color : 'var(--text-primary)'
                                    }}
                                  >
                                    {s.emoji} {s.label}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        </div>
                      )
                    })()}

                    {selectedDisposition === 'afspraak_gemaakt' && setterActief && (
                      <SetterAfspraakVelden tool={setterToolDef} kaart={setterKaart} setKaart={setSetterKaart} />
                    )}

                    {/* v170: terugbelafspraak voor een collega maken */}
                    {selectedDisposition === 'terugbelafspraak' && tbaCollegas.length > 0 && (
                      <div>
                        <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '8px', fontSize: '0.9rem' }}>
                          Wie belt terug?
                        </label>
                        <PersonSelect
                          people={tbaCollegas}
                          value={tbaVoorId}
                          onChange={id => setTbaVoorId(id || '')}
                          emptyLabel="Ikzelf"
                          showRole
                          showEmail={false}
                          className=""
                          style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                        />
                        {tbaVoorId && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                            De lead komt op naam van deze collega. Hij of zij krijgt een melding.
                          </div>
                        )}
                      </div>
                    )}

                    {selectedDisposition === 'terugbelafspraak' && (
                      <div>
                        <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '8px', fontSize: '0.9rem' }}>
                          {setterActief && setterKaart.nietEigenaar ? 'Naam eigenaar (verplicht)' : 'Naam contactpersoon (verplicht)'}
                        </label>
                        <input
                          type="text"
                          value={editableLead.contact_person || ''}
                          onChange={e => setEditableLead({ ...editableLead, contact_person: e.target.value })}
                          placeholder="Met wie is dit terugbelmoment afgesproken?"
                          style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                        />
                      </div>
                    )}

                    {selectedDisposition === 'terugbelafspraak' && (
                      <div>
                        <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '8px', fontSize: '0.9rem' }}>
                          Telefoonnummer (optioneel)
                        </label>
                        <input
                          type="tel"
                          value={editableLead.phone || ''}
                          onChange={e => setEditableLead({ ...editableLead, phone: e.target.value })}
                          placeholder="Laat de contactpersoon een ander nummer achter, vul het hier in"
                          style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                        />
                      </div>
                    )}

                    {selectedDisposition === 'nieuw_kwartaal' && (
                      <div>
                        <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '8px', fontSize: '0.9rem' }}>
                          In welk kwartaal bellen we terug?
                        </label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                          {komendeKwartalen().map(k => {
                            const actief = gekozenKwartaal === k.start
                            return (
                              <button key={k.start} type="button" onClick={() => setGekozenKwartaal(k.start)}
                                style={{ padding: '10px 4px', borderRadius: '8px', cursor: 'pointer', fontWeight: 800, fontSize: '0.85rem',
                                  border: `2px solid ${actief ? '#14B8A6' : 'var(--border)'}`, background: actief ? 'rgba(20,184,166,0.13)' : 'transparent',
                                  color: actief ? '#14B8A6' : 'var(--text-primary)' }}>
                                {k.label}
                              </button>
                            )
                          })}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                          De lead gaat naar de lijst {komendeKwartalen().find(k => k.start === gekozenKwartaal)?.label || ''} en komt op de eerste werkdag van dat kwartaal terug.
                        </div>
                      </div>
                    )}

                    <div>
                      <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '8px', fontSize: '0.9rem' }}>
                        {selectedDisposition === 'wil_annuleren' ? 'Reden van annulering (verplicht)' : 'Gespreksverslag / Toelichting'}
                      </label>
                      <textarea
                        value={dispositionNotes}
                        onChange={e => setDispositionNotes(e.target.value)}
                        placeholder={selectedDisposition === 'wil_annuleren' ? 'Waarom wil de klant annuleren?' : 'Wat is er besproken? Waarom deze status?'}
                        rows={(selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) ? 2 : 4}
                        style={{ width: '100%', padding: (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) ? '10px 12px' : '15px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                      />
                    </div>

                    {/* v177: knop + uitleg blijven samen onderin staan, op een dichte ondergrond */}
                    <div className="wi-afronden" style={{ position: 'sticky', bottom: 0, zIndex: 2, marginTop: '4px', paddingTop: '10px', background: 'var(--bg-card-solid, var(--bg-card))', boxShadow: '0 -10px 14px var(--bg-card)' }}>
                    {afboekOntbreekt.length > 0 && (
                      <div role="status" style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--warning, #F59E0B)', marginBottom: '8px', lineHeight: 1.35 }}>
                        Nog invullen: {afboekOntbreekt.join(', ')}
                      </div>
                    )}
                    <button
                      onClick={klikAfronden}
                      disabled={isSubmitting || (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled && checkingConflict)}
                      style={{
                        background: dispositions.find(d => d.id === selectedDisposition)?.color,
                        color: 'var(--text-on-accent)',
                        padding: '15px',
                        borderRadius: '8px',
                        border: 'none',
                        fontWeight: 800,
                        fontSize: '1.1rem',
                        cursor: isSubmitting ? 'not-allowed' : 'pointer',
                        width: '100%',
                        opacity: isSubmitting ? 0.7 : (afboekOntbreekt.length > 0 ? 0.5 : 1),
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px'
                      }}
                    >
                      {isSubmitting ? (
                        <>
                          <div className="spinner-small" style={{ width: '18px', height: '18px', border: '2px solid rgba(255,255,255,0.35)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }}></div>
                          AFHANDELEN...
                        </>
                      ) : (
                        'AFRONDEN & VOLGENDE'
                      )}
                    </button>
                    </div>
                    <div style={{ height: (selectedDisposition === 'afspraak_gemaakt' && appointmentSchedulingEnabled) ? '14px' : '24px', flexShrink: 0 }} />
                  </div>
               </motion.div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// v99: de komende 4 kwartalen (volgend kwartaal eerst), start als YYYY-MM-DD
function komendeKwartalen() {
  const nu = new Date()
  let jaar = nu.getFullYear()
  let q = Math.floor(nu.getMonth() / 3) + 1
  const uit = []
  for (let i = 0; i < 4; i++) {
    q += 1
    if (q > 4) { q = 1; jaar += 1 }
    const maand = String((q - 1) * 3 + 1).padStart(2, '0')
    uit.push({ start: `${jaar}-${maand}-01`, label: `Q${q} ${jaar}` })
  }
  return uit
}
