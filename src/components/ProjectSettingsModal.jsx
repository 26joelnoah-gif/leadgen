import { WERKWIJZEN } from '../lib/werkwijze' // v152
import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { X, Settings, Check, Trash2, Pause, Play, Layers } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToast } from './Toast'
import { TOOLS } from '../lib/tools'
import { MAIL_SOURCES, mailTypesVanBron } from '../lib/mailSources'
import ComplianceChecklist, { checklistCompleet } from './ComplianceChecklist'
import { useChecklistSearch } from './PersonSelect' // v102
import { SALES_DISPOSITION_KEYS } from '../lib/dispositions' // v104
import AfboekredenenBeheer from './AfboekredenenBeheer' // v182
import { laadAfboekredenen } from '../lib/afboekredenen' // v182

// Uitgebreid instellingenpaneel per project (campagne) - vervangt de krappe
// inline chip-rijtjes op de projectkaart in Projecten & Leads. Hier kan een
// admin alles in één overzicht regelen: naam, actief/pauze, wachtrij-modus,
// managers en teams (vrij toevoegen én weer verwijderen), en verwijderen.
// Alleen bereikbaar voor admins (LeadManagement.jsx is requireAdmin).
function CheckList({ items: allItems, selected, onToggle, emptyText }) {
  const { items, input, empty } = useChecklistSearch(allItems, selected) // v102
  if (allItems.length === 0) return <p className="text-muted" style={{ fontSize: '0.85rem', padding: '8px 0' }}>{emptyText}</p>
  return (
    <>
    {input}
    {empty && <p className="text-muted" style={{ fontSize: '0.8rem', padding: '4px 0' }}>Niets gevonden</p>}
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
      {items.map(it => {
        const checked = selected.includes(it.id)
        return (
          <button
            key={it.id}
            type="button"
            onClick={() => onToggle(it.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px',
              borderRadius: '10px', cursor: 'pointer', textAlign: 'left', width: '100%',
              background: checked ? 'rgba(59,130,246,0.15)' : 'var(--bg-elevated)',
              border: checked ? '1px solid var(--primary)' : '1px solid var(--border)',
              color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.85rem'
            }}
          >
            <span style={{
              width: '18px', height: '18px', borderRadius: '5px', flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: checked ? 'var(--primary)' : 'transparent',
              border: checked ? 'none' : '1px solid var(--border-strong)'
            }}>
              {checked && <Check size={12} />}
            </span>
            <span className="break-words">{it.label}</span>
          </button>
        )
      })}
    </div>
    </>
  )
}

export default function ProjectSettingsModal({ isOpen, onClose, campaign, agents, teams, leadLists, onSaved }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [queueMode, setQueueMode] = useState('fifo')
  // v42: projectsoort - bepaalt in ImportLeadsModal automatisch het naamveld-label
  // (Bedrijfsnaam/Naam klant) en of nieuwe leads als 'new' of als 'deal' binnenkomen.
  // Recruitment-projecten (sollicitanten) blijven via hun eigen pagina lopen - niet hier wijzigen.
  const [projectType, setProjectType] = useState('sales')
  const [selectedManagers, setSelectedManagers] = useState([])
  const [selectedAanbrengers, setSelectedAanbrengers] = useState([]) // v127
  const [selectedTeams, setSelectedTeams] = useState([])
  // v60: tools per project (campaign_tools) - wie aan het project hangt ziet ze in de tab Tools
  const [selectedTools, setSelectedTools] = useState([])
  // v69: Mailingservice per project (campaign_mail_services)
  const [mailEnabled, setMailEnabled] = useState(false)
  const [mailSource, setMailSource] = useState(MAIL_SOURCES[0]?.key || '')
  const [mailFollowUpDays, setMailFollowUpDays] = useState(5)
  // v118: welke mailsoorten dit project mag versturen (campaign_mail_services.mail_types).
  // Alleen soorten die de gekozen bron kent; de eerste is de standaardkeuze (mail_type).
  const [mailTypes, setMailTypes] = useState([])
  // v119: webhook, token en body-template per project. De token staat in
  // campaign_mail_secrets (alleen admin mag die tabel lezen/schrijven) en wordt
  // nooit teruggelezen in dit scherm: leeg laten = ongewijzigd.
  const [mailWebhookUrl, setMailWebhookUrl] = useState('')
  const [mailStopUrl, setMailStopUrl] = useState('')
  const [mailTemplate, setMailTemplate] = useState('')
  const [mailToken, setMailToken] = useState('')
  const [mailTokenBestaat, setMailTokenBestaat] = useState(false)
  // v120: koppeling testen zonder eerst op te slaan
  const [testEmail, setTestEmail] = useState('')
  const [testBezig, setTestBezig] = useState(false)
  const [testUitslag, setTestUitslag] = useState(null)
  const [mailRowExists, setMailRowExists] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // v62: planning-accounts (alleen rooster) mogen in DIT project toch leads
  // zien en verwerken via de Leadlijst-pagina, als hun team eraan hangt.
  const [planningLeads, setPlanningLeads] = useState(false)
  // v72: bordweergave (kanban) als extra manier om de leads van dit project te
  // bekijken op /leads. Geen aparte data: dezelfde leads, andere weergave.
  const [boardView, setBoardView] = useState(false)
  // v152: werkwijze bellers - bord (zelf kiezen) of lead voor lead (LVL)
  const [werkwijze, setWerkwijze] = useState('bord')
  const [autoEnrich, setAutoEnrich] = useState(false) // v82
  // v91: afspraken met een echt datum/tijd-moment (accountmanager-agenda),
  // niet alleen bij recruitment. Beller vult bij "Afspraak gemaakt" een
  // moment in (leads.appointment_at), zichtbaar op het bord/de agenda.
  const [appointmentScheduling, setAppointmentScheduling] = useState(false)
  const [kwartaalBellen, setKwartaalBellen] = useState(false) // v99
  const [mailOptin, setMailOptin] = useState(false) // v175
  // v186: belvloer per project
  const [belvloerAan, setBelvloerAan] = useState(false)
  const [belkamerUrl, setBelkamerUrl] = useState('')
  const [belvloerDoel, setBelvloerDoel] = useState('')
  const [belvloerChat, setBelvloerChat] = useState(false) // v186b
  // v104: afboekknoppen die in dit project NIET in het belscherm staan
  const [hiddenDisp, setHiddenDisp] = useState([])
  const [customReasons, setCustomReasons] = useState([])
  // v140: nieuwe afboekreden die alleen in dit project geldt
  // v98: compliance-checklist (doelgroep, rechtsvorm-modus, afspraken met het team)
  const [compliance, setCompliance] = useState({ doelgroep: null, rechtsvorm_modus: 'waarschuwen', checklist: {} })
  const [complianceOrig, setComplianceOrig] = useState(null)

  const allManagers = (agents || []).filter(a => a.role === 'manager')
  // v127: klanten met de rol aanbrenger die voor dit project bedrijven mogen aanbrengen
  const allAanbrengers = (agents || []).filter(a => a.role === 'aanbrenger' && a.is_active !== false)

  // v112: namens welk merk (organisatie) de offertes van dit project uitgaan.
  // Bepaalt afzendernaam, afzendmail, logo, voorwaarden en akkoordtekst op de
  // offerte en op de tekenpagina. Leeg = de standaard ReachConnect-tekst.
  const [merken, setMerken] = useState([])
  const [offerteOrgId, setOfferteOrgId] = useState('')

  useEffect(() => {
    if (!isOpen || !campaign) return
    setName(campaign.name || '')
    setQueueMode(campaign.queue_mode || 'fifo')
    setProjectType(campaign.type || 'sales')
    setPlanningLeads(campaign.planning_can_view_leads === true)
    setBoardView(campaign.board_view_enabled === true)
    setWerkwijze(campaign.werkwijze === 'lvl' ? 'lvl' : 'bord')
    setAutoEnrich(campaign.auto_enrich === true)
    setAppointmentScheduling(campaign.appointment_scheduling_enabled === true)
    setKwartaalBellen(campaign.kwartaal_bellen_enabled === true)
    setMailOptin(campaign.mail_optin_enabled === true)
    setBelvloerAan(campaign.belvloer_enabled === true)
    setBelkamerUrl(campaign.belkamer_url || '')
    setBelvloerDoel(campaign.belvloer_dagdoel ? String(campaign.belvloer_dagdoel) : '')
    setBelvloerChat(campaign.belvloer_chat !== false)
    setHiddenDisp(Array.isArray(campaign.hidden_dispositions) ? campaign.hidden_dispositions : [])
    setOfferteOrgId(campaign.offerte_org_id || '')
    supabase.from('organizations').select('id, name, afzender_naam, afzender_email').order('name')
      .then(({ data }) => setMerken(data || []))
    laadRedenen()
    setConfirmDelete(false)
    setLoading(true)
    Promise.all([
      supabase.from('campaign_managers').select('manager_id').eq('campaign_id', campaign.id),
      supabase.from('campaign_aanbrengers').select('profile_id').eq('campaign_id', campaign.id), // v127
      supabase.from('campaign_teams').select('team_id').eq('campaign_id', campaign.id),
      supabase.from('campaign_tools').select('tool_key').eq('campaign_id', campaign.id),
      supabase.from('campaign_mail_services').select('enabled, source, mail_type, mail_types, follow_up_days, webhook_url, stop_url, body_template').eq('campaign_id', campaign.id).maybeSingle(),
      supabase.from('campaign_mail_secrets').select('campaign_id').eq('campaign_id', campaign.id).maybeSingle(),
      supabase.from('campaigns').select('doelgroep, rechtsvorm_modus, compliance_checklist, compliance_ok_at').eq('id', campaign.id).maybeSingle()
    ]).then(([mRes, abRes, tRes, toolRes, mailRes, secretRes, compRes]) => {
      const comp = {
        doelgroep: compRes.data?.doelgroep || null,
        rechtsvorm_modus: compRes.data?.rechtsvorm_modus || 'waarschuwen',
        checklist: compRes.data?.compliance_checklist || {},
      }
      setCompliance(comp)
      setComplianceOrig({ ...comp, ok_at: compRes.data?.compliance_ok_at || null })
      setSelectedManagers((mRes.data || []).map(r => r.manager_id))
      setSelectedAanbrengers((abRes.data || []).map(r => r.profile_id)) // v127
      setSelectedTeams((tRes.data || []).map(r => r.team_id))
      setSelectedTools((toolRes.data || []).map(r => r.tool_key))
      const svc = mailRes.data
      setMailRowExists(!!svc)
      setMailEnabled(svc?.enabled === true)
      const bron = svc?.source || MAIL_SOURCES[0]?.key || ''
      setMailSource(bron)
      setMailFollowUpDays(svc?.follow_up_days || 5)
      const kent = mailTypesVanBron(bron).map(t => t.key)
      const opgeslagen = (Array.isArray(svc?.mail_types) ? svc.mail_types : [svc?.mail_type].filter(Boolean)).filter(k => kent.includes(k))
      setMailTypes(opgeslagen.length ? opgeslagen : kent)
      setMailWebhookUrl(svc?.webhook_url || '')
      setMailStopUrl(svc?.stop_url || '')
      setMailTemplate(svc?.body_template ? JSON.stringify(svc.body_template, null, 2) : '')
      setMailToken('')
      setMailTokenBestaat(!!secretRes.data)
      setTestUitslag(null)
      setLoading(false)
    })
  }, [isOpen, campaign?.id])

  if (!isOpen || !campaign) return null

  const projectLists = (leadLists || []).filter(l => l.campaign_id === campaign.id)

  function toggleManager(id) {
    setSelectedManagers(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }
  function toggleAanbrenger(id) { // v127
    setSelectedAanbrengers(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }
  function toggleTeam(id) {
    setSelectedTeams(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }
  // v120: stuurt echt een verzoek naar de webhook van dit project en laat zien
  // wat eruit komt. Velden die nog niet zijn opgeslagen gaan mee, zodat je kan
  // proberen voordat je bewaart. Lukt het, dan komt er ook echt een testmail.
  async function testKoppeling() {
    if (testBezig) return
    setTestBezig(true)
    setTestUitslag(null)
    try {
      let template
      if ((mailTemplate || '').trim()) {
        try {
          template = JSON.parse(mailTemplate)
        } catch {
          throw new Error('De body-template is geen geldige JSON, dus testen heeft nog geen zin')
        }
      }
      const { data, error: fnError } = await supabase.functions.invoke('mailservice-test', {
        body: {
          campaign_id: campaign.id,
          email: (testEmail || '').trim() || undefined,
          mail: mailTypes[0] || undefined,
          webhook_url: (mailWebhookUrl || '').trim() || undefined,
          token: (mailToken || '').trim() || undefined,
          body_template: template
        }
      })
      if (fnError) {
        let msg = 'Testen mislukt'
        try { msg = (await fnError.context?.json())?.error || msg } catch { /* geen json */ }
        throw new Error(msg)
      }
      setTestUitslag(data)
    } catch (e) {
      setTestUitslag({ ok: false, uitleg: e.message || 'Testen mislukt' })
    } finally {
      setTestBezig(false)
    }
  }

  function toggleMailType(key) {
    setMailTypes(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])
  }

  function toggleTool(key) {
    setSelectedTools(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key])
  }

  async function handleSave() {
    if (!name.trim()) { toast('Projectnaam mag niet leeg zijn', 'error'); return }
    setSaving(true)
    try {
      if (name.trim() !== campaign.name) {
        const { error } = await supabase.from('campaigns').update({ name: name.trim() }).eq('id', campaign.id)
        if (error) throw error
      }
      if (queueMode !== (campaign.queue_mode || 'fifo')) {
        const { error } = await supabase.rpc('set_campaign_queue_mode', { p_campaign_id: campaign.id, p_mode: queueMode })
        if (error) throw error
      }
      if (campaign.type !== 'recruitment' && projectType !== (campaign.type || 'sales')) {
        const { error } = await supabase.from('campaigns').update({ type: projectType }).eq('id', campaign.id)
        if (error) throw error
      }
      if (planningLeads !== (campaign.planning_can_view_leads === true)) {
        const { error } = await supabase.from('campaigns').update({ planning_can_view_leads: planningLeads }).eq('id', campaign.id)
        if (error) throw error
      }
      if (boardView !== (campaign.board_view_enabled === true)) {
        const { error } = await supabase.from('campaigns').update({ board_view_enabled: boardView }).eq('id', campaign.id)
        if (error) throw error
      }
      if (werkwijze !== (campaign.werkwijze === 'lvl' ? 'lvl' : 'bord')) {
        const { error } = await supabase.from('campaigns').update({ werkwijze }).eq('id', campaign.id)
        if (error) throw error
      }
      if (autoEnrich !== (campaign.auto_enrich === true)) {
        const { error } = await supabase.from('campaigns').update({ auto_enrich: autoEnrich }).eq('id', campaign.id)
        if (error) throw error
      }
      if (appointmentScheduling !== (campaign.appointment_scheduling_enabled === true)) {
        const { error } = await supabase.from('campaigns').update({ appointment_scheduling_enabled: appointmentScheduling }).eq('id', campaign.id)
        if (error) throw error
      }
      if ((offerteOrgId || null) !== (campaign.offerte_org_id || null)) {
        const { error } = await supabase.from('campaigns').update({ offerte_org_id: offerteOrgId || null }).eq('id', campaign.id)
        if (error) throw error
      }
      if (kwartaalBellen !== (campaign.kwartaal_bellen_enabled === true)) {
        const { error } = await supabase.from('campaigns').update({ kwartaal_bellen_enabled: kwartaalBellen }).eq('id', campaign.id)
        if (error) throw error
      }
      if (mailOptin !== (campaign.mail_optin_enabled === true)) {
        const { error } = await supabase.from('campaigns').update({ mail_optin_enabled: mailOptin }).eq('id', campaign.id)
        if (error) throw error
      }
      // v186: belvloer aan/uit, belkamer en teamdoel
      {
        const url = belkamerUrl.trim() || null
        const doel = belvloerDoel.trim() === '' ? null : parseInt(belvloerDoel, 10)
        if (url && !/^https:\/\/\S+$/.test(url)) throw new Error('De link van de belkamer moet beginnen met https://')
        if (doel !== null && !(doel >= 1 && doel <= 500)) throw new Error('Het teamdoel van de belvloer is een getal van 1 tot 500')
        if (belvloerAan !== (campaign.belvloer_enabled === true) || url !== (campaign.belkamer_url || null) || doel !== (campaign.belvloer_dagdoel ?? null) || belvloerChat !== (campaign.belvloer_chat !== false)) {
          const { error } = await supabase.from('campaigns').update({ belvloer_enabled: belvloerAan, belkamer_url: url, belvloer_dagdoel: doel, belvloer_chat: belvloerChat }).eq('id', campaign.id)
          if (error) throw error
        }
      }
      // v104: afboekknoppen per project
      const oudHidden = Array.isArray(campaign.hidden_dispositions) ? campaign.hidden_dispositions : []
      if ([...hiddenDisp].sort().join('|') !== [...oudHidden].sort().join('|')) {
        const { error } = await supabase.from('campaigns').update({ hidden_dispositions: hiddenDisp }).eq('id', campaign.id)
        if (error) throw error
      }

      // v98: compliance-checklist
      if (complianceOrig && JSON.stringify({ d: compliance.doelgroep, m: compliance.rechtsvorm_modus, c: compliance.checklist })
          !== JSON.stringify({ d: complianceOrig.doelgroep, m: complianceOrig.rechtsvorm_modus, c: complianceOrig.checklist })) {
        const compleet = checklistCompleet(compliance, mailEnabled)
        const { data: { user: ik } } = await supabase.auth.getUser()
        const { error } = await supabase.from('campaigns').update({
          doelgroep: compliance.doelgroep,
          rechtsvorm_modus: compliance.rechtsvorm_modus || 'waarschuwen',
          compliance_checklist: compliance.checklist || {},
          compliance_ok_at: compleet ? (complianceOrig.ok_at || new Date().toISOString()) : null,
          compliance_ok_by: compleet ? (ik?.id || null) : null,
        }).eq('id', campaign.id)
        if (error) throw error
      }

      // Managers: verschil met huidige koppelingen wegschrijven
      const { data: curM } = await supabase.from('campaign_managers').select('manager_id').eq('campaign_id', campaign.id)
      const curManagerIds = new Set((curM || []).map(r => r.manager_id))
      const addManagers = selectedManagers.filter(id => !curManagerIds.has(id))
      const removeManagers = [...curManagerIds].filter(id => !selectedManagers.includes(id))
      if (addManagers.length) {
        const { error } = await supabase.from('campaign_managers').insert(addManagers.map(id => ({ campaign_id: campaign.id, manager_id: id })))
        if (error) throw error
      }
      if (removeManagers.length) {
        const { error } = await supabase.from('campaign_managers').delete().eq('campaign_id', campaign.id).in('manager_id', removeManagers)
        if (error) throw error
        // Legacy: ook oude lijst-koppelingen opruimen, anders houdt de manager alsnog toegang
        const listIds = projectLists.map(l => l.id)
        if (listIds.length) {
          await supabase.from('project_managers').delete().in('manager_id', removeManagers).in('lead_list_id', listIds)
        }
      }

      // v127: aanbrengers - zelfde verschil-logica
      const { data: curAb } = await supabase.from('campaign_aanbrengers').select('profile_id').eq('campaign_id', campaign.id)
      const curAbIds = new Set((curAb || []).map(r => r.profile_id))
      const addAb = selectedAanbrengers.filter(id => !curAbIds.has(id))
      const removeAb = [...curAbIds].filter(id => !selectedAanbrengers.includes(id))
      if (addAb.length) {
        const { error } = await supabase.from('campaign_aanbrengers').insert(addAb.map(id => ({ campaign_id: campaign.id, profile_id: id })))
        if (error) throw error
      }
      if (removeAb.length) {
        const { error } = await supabase.from('campaign_aanbrengers').delete().eq('campaign_id', campaign.id).in('profile_id', removeAb)
        if (error) throw error
      }

      // Teams: zelfde verschil-logica
      const { data: curT } = await supabase.from('campaign_teams').select('team_id').eq('campaign_id', campaign.id)
      const curTeamIds = new Set((curT || []).map(r => r.team_id))
      const addTeams = selectedTeams.filter(id => !curTeamIds.has(id))
      const removeTeams = [...curTeamIds].filter(id => !selectedTeams.includes(id))
      if (addTeams.length) {
        const { error } = await supabase.from('campaign_teams').insert(addTeams.map(id => ({ campaign_id: campaign.id, team_id: id })))
        if (error) throw error
      }
      if (removeTeams.length) {
        const { error } = await supabase.from('campaign_teams').delete().eq('campaign_id', campaign.id).in('team_id', removeTeams)
        if (error) throw error
      }

      // v60: tools - zelfde verschil-logica
      const { data: curTools } = await supabase.from('campaign_tools').select('tool_key').eq('campaign_id', campaign.id)
      const curToolKeys = new Set((curTools || []).map(r => r.tool_key))
      const addTools = selectedTools.filter(k => !curToolKeys.has(k))
      const removeTools = [...curToolKeys].filter(k => !selectedTools.includes(k))
      if (addTools.length) {
        const { error } = await supabase.from('campaign_tools').insert(addTools.map(k => ({ campaign_id: campaign.id, tool_key: k })))
        if (error) throw error
      }
      if (removeTools.length) {
        const { error } = await supabase.from('campaign_tools').delete().eq('campaign_id', campaign.id).in('tool_key', removeTools)
        if (error) throw error
      }

      // v69: Mailingservice - alleen wegschrijven als hij aan staat of al bestond
      if (mailEnabled || mailRowExists) {
        if (mailEnabled && !mailSource) throw new Error('Kies een bron voor de Mailingservice')
        const bron = mailSource || MAIL_SOURCES[0]?.key
        const kent = mailTypesVanBron(bron).map(t => t.key)
        const gekozenSoorten = kent.filter(k => (mailTypes || []).includes(k)) // vaste volgorde: eerste = standaardkeuze
        if (mailEnabled && !gekozenSoorten.length) throw new Error('Kies minstens een mailsoort voor de Mailingservice')
        const soorten = gekozenSoorten.length ? gekozenSoorten : kent
        const days = Math.min(60, Math.max(1, Number(mailFollowUpDays) || 5))
        const webhookUrl = (mailWebhookUrl || '').trim()
        const stopUrl = (mailStopUrl || '').trim()
        for (const [label, u] of [['Webhook-URL', webhookUrl], ['Stop-URL', stopUrl]]) {
          if (u && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(u)) throw new Error(`${label} moet beginnen met https:// en een gewone domeinnaam hebben`)
        }
        let template = null
        if ((mailTemplate || '').trim()) {
          try {
            template = JSON.parse(mailTemplate)
          } catch {
            throw new Error('De body-template is geen geldige JSON')
          }
          if (!template || typeof template !== 'object' || Array.isArray(template)) throw new Error('De body-template moet een JSON-object zijn, dus beginnen met {')
        }
        const { data: { user } } = await supabase.auth.getUser()
        const { error } = await supabase.from('campaign_mail_services').upsert({
          campaign_id: campaign.id,
          enabled: mailEnabled,
          source: bron,
          mail_type: soorten[0],
          mail_types: soorten,
          webhook_url: webhookUrl || null,
          stop_url: stopUrl || null,
          body_template: template,
          follow_up_days: days,
          updated_at: new Date().toISOString(),
          updated_by: user?.id || null
        }, { onConflict: 'campaign_id' })
        if (error) throw error

        // Token alleen wegschrijven als er een nieuwe is ingevuld; leeg = laten staan.
        const token = (mailToken || '').trim()
        if (token) {
          const { error: tokenFout } = await supabase.from('campaign_mail_secrets').upsert({
            campaign_id: campaign.id,
            token,
            updated_at: new Date().toISOString(),
            updated_by: user?.id || null
          }, { onConflict: 'campaign_id' })
          if (tokenFout) throw tokenFout
          setMailToken('')
          setMailTokenBestaat(true)
        }
      }

      toast('Projectinstellingen opgeslagen', 'success')
      onSaved?.()
      onClose()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive() {
    const nieuweStatus = campaign.is_active === false
    const { error } = await supabase.from('campaigns').update({ is_active: nieuweStatus }).eq('id', campaign.id)
    if (error) { toast(error.message, 'error'); return }
    toast(nieuweStatus ? 'Project geactiveerd' : 'Project gepauzeerd', 'success')
    onSaved?.()
  }

  async function handleDelete() {
    if (projectLists.length > 0) {
      toast('Dit project heeft nog lijsten. Verwijder of verplaats die eerst.', 'error')
      return
    }
    if (!confirmDelete) {
      setConfirmDelete(true)
      toast('Klik nogmaals om dit project definitief te verwijderen', 'info')
      return
    }
    const { error } = await supabase.from('campaigns').update({ deleted_at: new Date().toISOString() }).eq('id', campaign.id)
    if (error) { toast(error.message, 'error'); return }
    toast('Project verwijderd', 'success')
    onSaved?.()
    onClose()
  }

  // v182: in de lijst met afboekknoppen staan alleen de eigen redenen die in ALLE
  // projecten gelden (die kan je hier per project verbergen). Redenen per project
  // vink je aan in het blok "Eigen afboekredenen" eronder.
  function laadRedenen() {
    if (!campaign?.id) return
    laadAfboekredenen({ alleenActief: true })
      .then(({ redenen }) => setCustomReasons(redenen.filter(r => r.alle_projecten)))
  }

  const labelStyle = 'text-[10px] font-black uppercase text-muted tracking-widest mb-2 block'

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="modal-overlay" onClick={onClose}>
      <motion.div
        initial={{ scale: 0.95, y: 10 }}
        animate={{ scale: 1, y: 0 }}
        className="modal glass-panel"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: '540px', width: '100%' }}
      >
        <div className="modal-header">
          <h2><Settings size={18} /> Projectinstellingen</h2>
          <button className="modal-close" onClick={onClose}><X size={18} /></button>
        </div>

        {loading ? (
          <p className="text-muted" style={{ padding: '20px 0' }}>Laden...</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div>
              <label className={labelStyle}>Projectnaam</label>
              <input className="form-dark w-full" value={name} onChange={e => setName(e.target.value)} placeholder="Projectnaam" />
            </div>

            <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-elevated">
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{campaign.is_active === false ? 'Gepauzeerd' : 'Actief'}</div>
                <div className="text-muted" style={{ fontSize: '0.75rem' }}>Gepauzeerd betekent: bellers zien de lijsten van dit project niet meer.</div>
              </div>
              <button type="button" className="btn btn-sm btn-outline" onClick={handleToggleActive}>
                {campaign.is_active === false ? <><Play size={14} /> Activeren</> : <><Pause size={14} /> Pauzeren</>}
              </button>
            </div>

            <div>
              <label className={labelStyle}>Wachtrij-volgorde</label>
              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setQueueMode('fifo')} className={`btn btn-sm ${queueMode === 'fifo' ? 'btn-primary' : 'btn-outline'}`}>Import-volgorde</button>
                <button type="button" onClick={() => setQueueMode('score')} className={`btn btn-sm ${queueMode === 'score' ? 'btn-primary' : 'btn-outline'}`}>Beste leads eerst</button>
              </div>
            </div>

            <div>
              <label className={labelStyle}>Projectsoort</label>
              {campaign.type === 'recruitment' ? (
                <p className="text-muted" style={{ fontSize: '0.8rem', margin: 0 }}>Recruitment-project (sollicitanten) - loopt via de wervingspagina, hier niet te wijzigen.</p>
              ) : (
                <>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => setProjectType('sales')} className={`btn btn-sm ${projectType === 'sales' ? 'btn-primary' : 'btn-outline'}`}>Uitbellen / acquisitie</button>
                    <button type="button" onClick={() => setProjectType('backoffice')} className={`btn btn-sm ${projectType === 'backoffice' ? 'btn-primary' : 'btn-outline'}`}>Backoffice (al gemaakte sales)</button>
                    <button type="button" onClick={() => setProjectType('accountmanagement')} className={`btn btn-sm ${projectType === 'accountmanagement' ? 'btn-primary' : 'btn-outline'}`}>Accountmanagement (eigen leads opvolgen)</button>
                  </div>
                  <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>Bepaalt bij het importeren automatisch het naamveld-label en of nieuwe leads als "Nieuw" of meteen als "Deal" (backoffice) binnenkomen. Bij accountmanagement (v68) werken teamleden als accountmanager: geen belwachtrij, maar eigen leads met pipeline, opvolgdatum en "Offerte sturen"; leads zonder actie vallen na een instelbaar aantal dagen terug in de pool.</p>
                </>
              )}
            </div>

            {/* v98: AVG / art. 11.7 Tw - per project doorlopen */}
            <ComplianceChecklist value={compliance} onChange={setCompliance} campaignId={campaign.id} mailEnabled={mailEnabled} />

            <div>
              <label className={labelStyle}>Leadlijst voor planning-accounts</label>
              <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={planningLeads} onChange={e => setPlanningLeads(e.target.checked)} />
                Planning-accounts in de gekoppelde teams mogen de leads van dit project zien en verwerken
              </label>
              <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>Standaard uit: planning-accounts zien alleen hun rooster. Aan = iedereen in het project ziet alle leads op de pagina Leads; wie een lead opent, vergrendelt hem tijdelijk voor de rest.</p>
            </div>

            {projectType !== 'recruitment' && (
              <div>
                <label className={labelStyle}>Hoe werken de bellers?</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {WERKWIJZEN.map(w => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setWerkwijze(w.id)}
                      className={werkwijze === w.id ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
                      title={w.uitleg}
                    >
                      {w.label}{w.id === 'lvl' ? ' (LVL)' : ''}
                    </button>
                  ))}
                </div>
                <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>
                  {werkwijze === 'lvl'
                    ? 'Lead voor lead: bellers zien op de pagina Leads geen bord of lijst, maar een knop "Start bellen". Ze krijgen steeds de volgende lead (eigen terugbelafspraken eerst). Jij en de managers houden het bord. Per medewerker kun je dit overrulen in Admin > Team.'
                    : 'Bord: bellers kiezen zelf welke lead ze pakken op het bord, in de lijst of op de kaart.'}
                </p>
              </div>
            )}

            <div>
              <label className={labelStyle}>Bordweergave voor de leads</label>
              <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={boardView} onChange={e => setBoardView(e.target.checked)} />
                Leads van dit project zijn ook als bord (kanban) te bekijken op de pagina Leads
              </label>
              <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>Zelfde soort bord als bij sollicitanten: kolommen van nieuw tot klant, slepen zet de status. Staat de Mailingservice aan, dan opent de kolom "Mail verstuurd" de mailpopup - de mail gaat pas weg als je hem bevestigt.</p>
            </div>

            <div>
              <label className={labelStyle}>Afspraken met datum en tijd</label>
              <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={appointmentScheduling} onChange={e => setAppointmentScheduling(e.target.checked)} />
                Bij de afboekreden "Afspraak gemaakt" vraagt het belscherm om een datum en tijd
              </label>
              <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>Zelfde datumveld als bij sollicitatiegesprekken, maar dan voor een afspraak met de klant. Die momenten zijn te zien op het bord in de kolom Agenda, zodat degene die de afspraken nabelt of nakomt weet wanneer.</p>
            </div>

            {/* v112: merk/afzender van de offertes van dit project */}
            <div>
              <label className={labelStyle}>Offertes gaan uit namens</label>
              <select
                value={offerteOrgId}
                onChange={e => setOfferteOrgId(e.target.value)}
                style={{ width: '100%' }}
              >
                <option value="">ReachConnect (standaard)</option>
                {merken.map(m => (
                  <option key={m.id} value={m.id}>{m.afzender_naam || m.name}{m.afzender_email ? ` (${m.afzender_email})` : ''}</option>
                ))}
              </select>
              <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>
                Bepaalt de naam, het logo, het afzenderadres, de voorwaarden en de akkoordtekst op de offerte, in de mail en op de tekenpagina. Die gegevens vul je in bij Admin &rsaquo; Organisaties.
              </p>
            </div>

            <div>
              <label className={labelStyle}>In nieuw kwartaal bellen</label>
              <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={kwartaalBellen} onChange={e => setKwartaalBellen(e.target.checked)} />
                Knop "Nieuw kwartaal" in het belscherm
              </label>
              <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>De beller kiest een kwartaal. De lead gaat dan naar de lijst "Q1 2027" (of Q2, Q3, Q4) in dit project. Bestaat die lijst nog niet, dan wordt hij gemaakt. Op de eerste werkdag van dat kwartaal komt de lead vanzelf terug om te bellen.</p>
            </div>

            {/* v175: opt-in voor de mail -> kopie naar de maillijst */}
            {projectType !== 'backoffice' && projectType !== 'recruitment' && (
              <div>
                <label className={labelStyle}>Opt-in voor de mail</label>
                <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                  <input type="checkbox" checked={mailOptin} onChange={e => setMailOptin(e.target.checked)} />
                  Knop "Opt-in mail" in het belscherm
                </label>
                <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>De beller klikt als de klant zegt dat mailen mag. Een kopie van de lead gaat dan naar de lijst "Maillijst" in dit project. Bestaat die lijst nog niet, dan wordt hij gemaakt. Een maillijst is geen bellijst: niemand krijgt die leads in de belwachtrij. De lead zelf blijft in zijn bellijst.</p>
              </div>
            )}

            {/* v186: digitale belvloer */}
            {projectType !== 'recruitment' && (
              <div>
                <label className={labelStyle}>Belvloer</label>
                <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                  <input type="checkbox" checked={belvloerAan} onChange={e => setBelvloerAan(e.target.checked)} />
                  Belvloer aan voor dit project
                </label>
                <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 8px' }}>Bellers en managers van dit project zien wie er belt, de teller van het team en een feed met afspraken, deals en berichten van het team. In het belscherm staat een strook met een popup. Er staan geen cijfers per persoon in.</p>
                {belvloerAan && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <input className="form-dark w-full" value={belkamerUrl} onChange={e => setBelkamerUrl(e.target.value)} placeholder="Link van de belkamer (Google Meet of Discord), https://..." aria-label="Link van de belkamer" />
                    <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                      <input type="checkbox" checked={belvloerChat} onChange={e => setBelvloerChat(e.target.checked)} />
                      Berichten van het team aan (zet uit als jullie alleen in Discord praten)
                    </label>
                    <input className="form-dark w-full" inputMode="numeric" value={belvloerDoel} onChange={e => setBelvloerDoel(e.target.value.replace(/[^0-9]/g, ''))} placeholder="Teamdoel: afspraken per dag (leeg = geen doel)" aria-label="Teamdoel afspraken per dag" />
                  </div>
                )}
              </div>
            )}

            {/* v104: per project kiezen welke afboekknoppen de beller ziet */}
            {projectType !== 'backoffice' && projectType !== 'recruitment' && (
              <div>
                <label className={labelStyle}>Afboekknoppen in het belscherm</label>
                <p className="text-muted" style={{ fontSize: '0.72rem', margin: '0 0 8px' }}>Vinkje uit = de beller ziet die knop niet in dit project. Zo blijft het belscherm rustig. Staat alles uit, dan toont het belscherm toch alle knoppen.</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '6px 12px' }}>
                  {[...SALES_DISPOSITION_KEYS, ...customReasons.map(c => ({ key: `custom:${c.id}`, label: c.label, note: 'eigen reden' }))]
                    .filter(d => d.key !== 'nieuw_kwartaal' || kwartaalBellen)
                    .map(d => {
                      const aan = !hiddenDisp.includes(d.key)
                      return (
                        <label key={d.key} className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem', opacity: aan ? 1 : 0.6 }} title={d.note || undefined}>
                          <input
                            type="checkbox"
                            checked={aan}
                            onChange={e => setHiddenDisp(prev => e.target.checked ? prev.filter(k => k !== d.key) : [...new Set([...prev, d.key])])}
                          />
                          {d.label}{d.note === 'eigen reden' && <span className="text-muted" style={{ fontSize: '0.7rem' }}>(eigen, alle projecten)</span>}
                        </label>
                      )
                    })}
                </div>
              </div>
            )}

            {/* v182: eigen afboekredenen aanvinken voor dit project, of een nieuwe maken */}
            {projectType !== 'backoffice' && (
              <div>
                <label className={labelStyle}>Eigen afboekredenen in dit project</label>
                <AfboekredenenBeheer campaignId={campaign.id} onChanged={laadRedenen} />
              </div>
            )}

            <div>
              <label className={labelStyle}>Website-scan na import</label>
              <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={autoEnrich} onChange={e => setAutoEnrich(e.target.checked)} />
                Na een import automatisch de website van elke lead scannen op een e-mailadres
              </label>
              <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>Gratis. Alleen voor leads met een website en zonder e-mail of contactpersoon; vult alleen lege velden. Zo hoeven bellers minder zelf op te zoeken voordat ze kunnen mailen.</p>
            </div>

            <div>
              <label className={labelStyle}>Managers - meerdere per project kan</label>
              <CheckList
                items={allManagers.map(m => ({ id: m.id, label: m.full_name || m.email }))}
                selected={selectedManagers}
                onToggle={toggleManager}
                emptyText="Nog geen manager-accounts. Maak er een aan via Admin of de projectwizard."
              />
            </div>

            {projectType !== 'recruitment' && (
              <div>
                <label className={labelStyle}>Aanbrengers - klanten die bedrijven aanbrengen</label>
                <CheckList
                  items={allAanbrengers.map(a => ({ id: a.id, label: a.full_name || a.email }))}
                  selected={selectedAanbrengers}
                  onToggle={toggleAanbrenger}
                  emptyText="Nog geen aanbrenger-accounts. Maak er een aan via Admin > Team met de rol Aanbrenger."
                />
                <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>Wat zij aanbrengen komt als lead in de lijst "Aangebracht" van dit project (wordt vanzelf aangemaakt) en loopt daarna gewoon in de belwachtrij.</p>
              </div>
            )}

            <div>
              <label className={labelStyle}>Teams - meerdere per project kan</label>
              <CheckList
                items={(teams || []).map(t => ({ id: t.id, label: t.name }))}
                selected={selectedTeams}
                onToggle={toggleTeam}
                emptyText="Nog geen teams aangemaakt."
              />
            </div>

            <div>
              <label className={labelStyle}>Tools - zichtbaar in de tab Tools voor iedereen aan dit project</label>
              <CheckList
                items={TOOLS.map(t => ({ id: t.key, label: t.label }))}
                selected={selectedTools}
                onToggle={toggleTool}
                emptyText="Nog geen tools beschikbaar."
              />
              <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>Geldt voor de managers en de teamleden van dit project; admin ziet altijd alle tools.</p>
            </div>

            {campaign.type !== 'recruitment' && (
              <div>
                <label className={labelStyle}>Mailingservice - knop bij de afboekingen</label>
                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => setMailEnabled(false)} className={`btn btn-sm ${!mailEnabled ? 'btn-primary' : 'btn-outline'}`}>Uit</button>
                  <button type="button" onClick={() => setMailEnabled(true)} className={`btn btn-sm ${mailEnabled ? 'btn-primary' : 'btn-outline'}`}>Aan</button>
                </div>
                {mailEnabled && (
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '10px' }}>
                    <div style={{ flex: '1 1 200px' }}>
                      <span className="text-muted" style={{ fontSize: '0.75rem', display: 'block', marginBottom: '4px' }}>Bron (waar de mail vandaan komt)</span>
                      <select value={mailSource} onChange={e => { setMailSource(e.target.value); setMailTypes(mailTypesVanBron(e.target.value).map(t => t.key)) }} className="form-dark w-full">
                        {MAIL_SOURCES.map(src => <option key={src.key} value={src.key}>{src.label}</option>)}
                      </select>
                    </div>
                    <div style={{ flex: '0 1 140px' }}>
                      <span className="text-muted" style={{ fontSize: '0.75rem', display: 'block', marginBottom: '4px' }}>Opvolgen na (dagen)</span>
                      <input type="number" min={1} max={60} value={mailFollowUpDays} onChange={e => setMailFollowUpDays(e.target.value)} className="form-dark w-full" />
                    </div>
                    <div style={{ flex: '1 1 100%' }}>
                      <span className="text-muted" style={{ fontSize: '0.75rem', display: 'block', marginBottom: '4px' }}>Welke mails mag de beller sturen?</span>
                      <CheckList
                        items={mailTypesVanBron(mailSource).map(t => ({ id: t.key, label: t.label }))}
                        selected={mailTypes}
                        onToggle={toggleMailType}
                        emptyText="Deze bron heeft geen mailsoorten."
                      />
                      <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>De bovenste aangevinkte soort in deze lijst is de standaardkeuze in de popup.</p>
                    </div>

                    <div style={{ flex: '1 1 100%', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                      <span className="text-muted" style={{ fontSize: '0.75rem', display: 'block', marginBottom: '6px' }}>
                        Webhook van de bron (leeg = de oude instelling uit Supabase secrets)
                      </span>
                      <input
                        type="url"
                        value={mailWebhookUrl}
                        onChange={e => setMailWebhookUrl(e.target.value)}
                        placeholder="https://bron.nl/api/mail"
                        className="form-dark w-full"
                        style={{ marginBottom: '8px' }}
                      />
                      <input
                        type="url"
                        value={mailStopUrl}
                        onChange={e => setMailStopUrl(e.target.value)}
                        placeholder="Stop-URL, leeg = dezelfde URL met /stop"
                        className="form-dark w-full"
                        style={{ marginBottom: '8px' }}
                      />
                      <input
                        type="password"
                        value={mailToken}
                        onChange={e => setMailToken(e.target.value)}
                        autoComplete="new-password"
                        placeholder={mailTokenBestaat ? 'Token staat ingesteld - vul alleen in om hem te vervangen' : 'Token (gaat mee als Authorization: Bearer ...)'}
                        className="form-dark w-full"
                      />
                      <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>
                        De token wordt na opslaan nooit meer getoond en is alleen voor admins. Alleen https-adressen.
                      </p>
                    </div>

                    <div style={{ flex: '1 1 100%' }}>
                      <span className="text-muted" style={{ fontSize: '0.75rem', display: 'block', marginBottom: '4px' }}>Body-template (JSON die naar de webhook gaat)</span>
                      <textarea
                        value={mailTemplate}
                        onChange={e => setMailTemplate(e.target.value)}
                        rows={10}
                        spellCheck={false}
                        placeholder={'{\n  "mail": "{{mail}}",\n  "email": "{{email}}"\n}'}
                        className="form-dark w-full"
                        style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.78rem' }}
                      />
                      <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>
                        Te gebruiken velden: {'{{mail}} {{lead_id}} {{email}} {{bedrijfsnaam}} {{contactpersoon}} {{stad}} {{website}} {{telefoon}} {{beller_naam}} {{beller_telefoon}} {{bron}}'}.
                        Een veld dat leeg is bij deze lead valt automatisch uit de body. Leeg laten = de standaard body.
                      </p>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        style={{ marginTop: '8px' }}
                        onClick={() => setMailTemplate(JSON.stringify({
                          mail: '{{mail}}',
                          lead_id: '{{lead_id}}',
                          email: '{{email}}',
                          bedrijfsnaam: '{{bedrijfsnaam}}',
                          contactpersoon: '{{contactpersoon}}',
                          stad: '{{stad}}',
                          website: '{{website}}',
                          beller: { naam: '{{beller_naam}}', telefoon: '{{beller_telefoon}}' }
                        }, null, 2))}
                      >
                        Standaard template terugzetten
                      </button>
                    </div>

                    <div style={{ flex: '1 1 100%', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                      <span className="text-muted" style={{ fontSize: '0.75rem', display: 'block', marginBottom: '4px' }}>Koppeling testen</span>
                      <div className="flex gap-2" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                        <input
                          type="email"
                          value={testEmail}
                          onChange={e => setTestEmail(e.target.value)}
                          placeholder="E-mailadres voor de test (standaard je eigen adres)"
                          className="form-dark"
                          style={{ flex: '1 1 240px' }}
                        />
                        <button type="button" className="btn btn-sm btn-outline" onClick={testKoppeling} disabled={testBezig}>
                          {testBezig ? 'Bezig met testen...' : 'Testen'}
                        </button>
                      </div>
                      <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>
                        Dit is een echte aanroep: lukt hij, dan stuurt de bron ook echt een mail naar dat adres. Er wordt geen lead afgeboekt. Velden die je hierboven hebt gewijzigd maar nog niet hebt opgeslagen gaan mee in de test.
                      </p>

                      {testUitslag && (
                        <div
                          style={{
                            marginTop: '10px', padding: '10px', borderRadius: '8px',
                            border: `1px solid ${testUitslag.ok ? 'var(--primary)' : 'var(--danger)'}`,
                            background: testUitslag.ok ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)'
                          }}
                        >
                          <strong style={{ fontSize: '0.85rem' }}>
                            {testUitslag.ok ? 'Gelukt' : 'Mislukt'}
                            {testUitslag.status ? ` - HTTP ${testUitslag.status}` : ''}
                            {testUitslag.duur_ms != null ? ` - ${testUitslag.duur_ms} ms` : ''}
                          </strong>
                          {testUitslag.uitleg && <p style={{ fontSize: '0.8rem', margin: '6px 0 0' }}>{testUitslag.uitleg}</p>}
                          {testUitslag.antwoord_van_de_bron && (
                            <>
                              <span className="text-muted" style={{ fontSize: '0.72rem', display: 'block', margin: '8px 0 2px' }}>Antwoord van de bron</span>
                              <pre style={{ fontSize: '0.72rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0, maxHeight: '140px', overflow: 'auto' }}>{testUitslag.antwoord_van_de_bron}</pre>
                            </>
                          )}
                          {(testUitslag.verzoek || testUitslag.verstuurde_body) && (
                            <>
                              <span className="text-muted" style={{ fontSize: '0.72rem', display: 'block', margin: '8px 0 2px' }}>Dit stuurden wij</span>
                              <pre style={{ fontSize: '0.72rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0, maxHeight: '220px', overflow: 'auto' }}>
{testUitslag.verzoek
  ? [
      `POST ${testUitslag.verzoek.url}`,
      ...Object.entries(testUitslag.verzoek.headers || {}).map(([k, v]) => `${k}: ${v}`),
      '',
      JSON.stringify(testUitslag.verzoek.body, null, 2)
    ].join('\n')
  : `POST ${testUitslag.url}\n\n${JSON.stringify(testUitslag.verstuurde_body, null, 2)}`}
                              </pre>
                            </>
                          )}
                          {Array.isArray(testUitslag.opmerkingen) && testUitslag.opmerkingen.length > 0 && (
                            <ul style={{ fontSize: '0.72rem', margin: '8px 0 0', paddingLeft: '16px' }}>
                              {testUitslag.opmerkingen.map((o, i) => <li key={i}>{o}</li>)}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <p className="text-muted" style={{ fontSize: '0.72rem', margin: '6px 0 0' }}>
                  {mailEnabled
                    ? `${MAIL_SOURCES.find(m => m.key === mailSource)?.description || ''} De beller vult het e-mailadres in; de lead gaat daarna op Mail verstuurd en komt na het aantal dagen terug in de wachtrij.`
                    : 'Aan = bellers in dit project zien bij de afboekingen een knop Mailingservice.'}
                </p>
              </div>
            )}

            <div className="text-muted" style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Layers size={12} /> Tarieven per project stel je in bij Uitbetaling - dit paneel raakt ze niet aan.
            </div>

            <div className="flex gap-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
              <button
                type="button"
                onClick={handleDelete}
                disabled={projectLists.length > 0}
                title={projectLists.length > 0 ? 'Kan pas verwijderd worden als het project geen lijsten meer heeft' : 'Project verwijderen'}
                className={`btn btn-sm ${confirmDelete ? '' : 'btn-outline'}`}
                style={{
                  color: projectLists.length > 0 ? undefined : 'var(--danger)',
                  background: confirmDelete ? 'rgba(239,68,68,0.15)' : undefined,
                  border: confirmDelete ? '1px solid var(--danger)' : undefined
                }}
              >
                <Trash2 size={14} /> {confirmDelete ? 'Klik nogmaals om te bevestigen' : 'Project verwijderen'}
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-2" style={{ marginTop: '20px' }}>
          <button type="button" className="btn btn-outline" onClick={onClose} style={{ flex: 1 }}>Annuleren</button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving || loading} style={{ flex: 1 }}>
            {saving ? 'Opslaan...' : 'Opslaan'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
