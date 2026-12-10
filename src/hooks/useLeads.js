import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { DEMO_LEADS } from '../lib/demoData'
import { metRetry } from '../lib/retry'
import { logAppError } from '../lib/errorLog'
// v72: de dagdeel-regel staat nu in een util, zodat het bord op /leads dezelfde
// opvolgdatum zet als het belscherm.
import { nextContactOnOtherDaypart } from '../utils/followUpUtils'
import { stopMailsVoorLead } from '../lib/mailStop'

// v166: deze 1-klik afboekingen kunnen 3 minuten lang ongedaan worden gemaakt
export const TERUGDRAAIBAAR = ['geen_gehoor', 'verkeerd_nummer', 'onjuiste_timing', 'geen_interesse']

// v131: is deze lijst van een bordproject? (gecached per lijst)
export const GEEN_GEHOOR_MAX = 5
const bordCache = new Map()
async function isBordLijst(listId) {
  if (!listId) return false
  if (bordCache.has(listId)) return bordCache.get(listId)
  const { data, error } = await supabase.from('lead_lists').select('campaigns(board_view_enabled)').eq('id', listId).maybeSingle()
  if (error) return false
  const bord = data?.campaigns?.board_view_enabled === true
  bordCache.set(listId, bord)
  return bord
}

// v181: autoFetch=false = haal NIET alle leads op bij het laden. Het belscherm
// en het Dashboard hebben de hele lijst niet nodig (belscherm werkt via
// claim_next_lead, Dashboard via RPC dashboard_tellers). Dat scheelt bij elke
// pagina 1-4 grote verzoeken, vooral merkbaar op de telefoon.
export function useLeads({ autoFetch = true } = {}) {
  const { user, profile, isDemoMode } = useAuth()
  const [leads, setLeads] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  function calculateLeadScore(lead) {
    let score = 0
    if (lead.lead_source === 'referral') score += 15
    else if (lead.lead_source === 'linkedin') score += 10
    else if (lead.lead_source === 'cold') score += 5

    if (lead.decision_maker) score += 20

    // v34: verrijkte data telt mee - zelfde weging als claim_next_lead in de
    // database, zodat het bliksem-badge en "Beste leads eerst" hetzelfde zeggen
    if ((lead.contact_person || '').trim()) score += 15
    if ((lead.function || '').trim()) score += 5
    if ((lead.email || '').trim()) score += 5

    if (lead.company_size === '51+') score += 20
    else if (lead.company_size === '11-50') score += 10
    else if (lead.company_size === '1-10') score += 5

    score += (lead.contact_attempts || 0) * 2

    return score
  }

  async function fetchLeads() {
    setLoading(true)
    setError(null)

    if (isDemoMode) {
      let demoLeads = [...DEMO_LEADS].map(l => ({
        ...l,
        lead_score: calculateLeadScore(l)
      }))
      if (profile?.role !== 'admin') {
        demoLeads = demoLeads.filter(l => l.assigned_to === user?.id)
      }
      setLeads(demoLeads)
      setLoading(false)
      return
    }

    try {
      let filteredLeads = []
      
      const isUserAdmin = profile?.role === 'admin'
      const PAGE = 1000

      if (isUserAdmin) {
        // v93/v94: pagineer in blokken van 1000 zodat organisaties met >1000 leads compleet worden opgehaald
        const all = []
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await supabase
            .from('leads')
            .select('*, lead_lists(assigned_team_id, campaigns(type))')
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .range(from, from + PAGE - 1)
          if (error) throw error
          all.push(...(data || []))
          if (!data || data.length < PAGE) break
        }
        filteredLeads = all
      } else {
        const me = user?.id
        // 1. Get user's teams
        const { data: memberships } = await supabase.from('team_members').select('team_id').eq('profile_id', me)
        const teamIds = memberships?.map(m => m.team_id) || []
        
        // 2. v23: team-route loopt via campaign_teams — een campagne kan
        // meerdere teams hebben; een team belt alleen op lijsten van
        // actieve campagnes waar het aan gekoppeld is
        let teamListIds = []
        if (teamIds.length > 0) {
          const { data: ctRows } = await supabase.from('campaign_teams').select('campaign_id').in('team_id', teamIds)
          const linkedIds = [...new Set((ctRows || []).map(r => r.campaign_id))]
          let campaignIds = []
          if (linkedIds.length > 0) {
            const { data: camps } = await supabase.from('campaigns').select('id').in('id', linkedIds).is('deleted_at', null).eq('is_active', true)
            campaignIds = camps?.map(c => c.id) || []
          }
          if (campaignIds.length > 0) {
            const { data: lists } = await supabase.from('lead_lists').select('id').in('campaign_id', campaignIds)
            teamListIds = lists?.map(l => l.id) || []
          }
        }

        // 2b. v57: lijsten die van mij zijn (of die ik heb aangemaakt) tellen ook mee
        let ownListIds = []
        {
          const { data: ownLists } = await supabase
            .from('lead_lists')
            .select('id')
            .or(`assigned_to.eq.${me},created_by.eq.${me}`)
            .is('deleted_at', null)
          ownListIds = ownLists?.map(l => l.id) || []
        }

        // 2c. v94: accountmanager heeft ook toegang tot actieve accountmanagement-projecten
        let amListIds = []
        if (profile?.role === 'accountmanager') {
          const { data: amLists } = await supabase
            .from('lead_lists')
            .select('id, campaigns(type)')
            .is('deleted_at', null)
          amListIds = (amLists || []).filter(l => l.campaigns?.type === 'accountmanagement').map(l => l.id)
        }

        // 2d. v167: manager ziet de sollicitanten van recruitment-projecten
        // waar hij manager van is (campaign_managers). Alleen recruitment, zodat
        // de andere manager-schermen niets anders gaan tellen.
        let mgrRecruitListIds = []
        if (profile?.role === 'manager') {
          const { data: cm } = await supabase.from('campaign_managers').select('campaign_id').eq('manager_id', me)
          const cIds = (cm || []).map(r => r.campaign_id)
          if (cIds.length > 0) {
            const { data: rl } = await supabase
              .from('lead_lists')
              .select('id, campaigns!inner(type)')
              .in('campaign_id', cIds)
              .eq('campaigns.type', 'recruitment')
              .is('deleted_at', null)
            mgrRecruitListIds = (rl || []).map(l => l.id)
          }
        }

        // 3. Build OR filter: assigned to me OR in my team's lists OR in my own lists
        let query = supabase.from('leads').select('*, lead_lists(assigned_team_id, campaigns(type))').is('deleted_at', null)

        const visibleListIds = [...new Set([...teamListIds, ...ownListIds, ...amListIds, ...mgrRecruitListIds])]
        if (visibleListIds.length > 0) {
          query = query.or(`assigned_to.eq.${me},lead_list_id.in.(${visibleListIds.join(',')})`)
        } else {
          query = query.eq('assigned_to', me)
        }
        
        const all = []
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await query
            .order('created_at', { ascending: false })
            .range(from, from + PAGE - 1)
          if (error) throw error
          all.push(...(data || []))
          if (!data || data.length < PAGE) break
        }
        filteredLeads = all
      }

      const scoredLeads = filteredLeads.map(l => ({
        ...l,
        lead_score: calculateLeadScore(l)
      }))
      setLeads(scoredLeads)
    } catch (err) {
      console.error('fetchLeads error:', err)
      setError(err.message)
      setLeads([])
    } finally {
      setLoading(false)
    }
  }

  async function updateLeadStatus(leadId, status, additionalFields = {}) {
    const currentLead = leads.find(l => l.id === leadId)
    let updates = { status, ...additionalFields, updated_at: new Date().toISOString() }

    // v27: later bellen = morgen opnieuw; geen gehoor = max 2 pogingen
    // v29: herkansing op het andere dagdeel
    if (status === 'later_bellen') {
      updates.next_contact_date = nextContactOnOtherDaypart(1)
    }
    if (status === 'geen_gehoor') {
      const nextAttempt = (currentLead?.contact_attempts || 0) + 1
      updates.contact_attempts = nextAttempt
      if (nextAttempt >= 2) {
        updates.status = 'cold'
        updates.next_contact_date = null
      } else {
        updates.next_contact_date = nextContactOnOtherDaypart(2)
      }
    }

    if (isDemoMode) {
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...updates } : l))
      return null
    }

    const { error } = await metRetry(() => supabase.from('leads').update(updates).eq('id', leadId))
    if (error) logAppError('lead.update', error, { leadId })
    if (!error) {
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...updates } : l))
    }
    return error
  }

  async function assignLead(leadId, assignedTo) {
    if (isDemoMode) {
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, assigned_to: assignedTo } : l))
      return null
    }
    const { error } = await supabase.from('leads').update({ assigned_to: assignedTo || null }).eq('id', leadId)
    if (!error) {
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, assigned_to: assignedTo } : l))
    }
    return error
  }

  async function logActivity(leadId, action, notes) {
    if (isDemoMode || !user?.id) return
    await supabase.from('activities').insert({ lead_id: leadId, user_id: user.id, action, notes })
  }

  async function callLead(leadId) {
    await logActivity(leadId, 'call', 'Gebeld')
  }

  // v21: atomisch de volgende belbare lead uit een lijst claimen (RPC).
  // De database garandeert dat twee bellers nooit dezelfde lead krijgen.
  async function claimNextLead(listId) {
    if (isDemoMode || !listId) return null
    const { data, error } = await supabase.rpc('claim_next_lead', { p_list_id: listId })
    if (error) {
      console.error('claim_next_lead mislukt:', error)
      return null
    }
    const lead = Array.isArray(data) ? data[0] : data
    return lead || null
  }

  // v38: backoffice-wachtrij - alleen leads met status 'deal' (al gemaakte
  // sales), FIFO op sale_date (verkoopmoment) i.p.v. created_at. Gebruikt
  // door WorkInterface wanneer profile.role === 'backoffice'.
  async function claimNextBackofficeLead(listId) {
    if (isDemoMode || !listId) return null
    const { data, error } = await supabase.rpc('claim_next_backoffice_lead', { p_list_id: listId })
    if (error) {
      console.error('claim_next_backoffice_lead mislukt:', error)
      return null
    }
    const lead = Array.isArray(data) ? data[0] : data
    return lead || null
  }

  // Lock van één lead vrijgeven (bijv. bij overslaan)
  async function releaseLead(leadId) {
    if (isDemoMode) return { error: null }
    const { error } = await supabase.rpc('release_lead', { p_lead_id: leadId })
    return { error }
  }

  // Alle eigen locks vrijgeven (bij sluiten van de belmodus)
  async function releaseMyLeads() {
    if (isDemoMode) return
    await supabase.rpc('release_my_leads')
  }

  async function createLead(leadData) {
    const newLead = {
      name: leadData.name, phone: leadData.phone, email: leadData.email || null, notes: leadData.notes || '',
      status: 'new', assigned_to: leadData.assigned_to || user?.id, created_by: user?.id,
      lead_source: leadData.lead_source || 'cold', decision_maker: leadData.decision_maker || false,
      address: leadData.address || null, house_number: leadData.house_number || null,
      postal_code: leadData.postal_code || null, city: leadData.city || null,
      contact_person: leadData.contact_person || null, function: leadData.function || null, website: leadData.website || null,
      organization_id: profile?.organization_id
    }

    if (isDemoMode) {
      const demoLead = { ...newLead, id: `demo-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), lead_score: calculateLeadScore(newLead) }
      setLeads(prev => [demoLead, ...prev])
      return demoLead
    }

    const { data, error } = await supabase.from('leads').insert(newLead).select()
    if (!error && data) {
      const createdLead = Array.isArray(data) ? data[0] : data
      setLeads(prev => [{ ...createdLead, lead_score: calculateLeadScore(createdLead) }, ...prev])
      await logActivity(createdLead.id, 'lead_created', 'Lead aangemaakt')
      return createdLead
    }
    return null
  }

  useEffect(() => {
    if (!autoFetch) { setLoading(false); return }
    fetchLeads()
  }, [isDemoMode, profile?.role, user?.id, autoFetch])

  // Schrijft één rij per behandelde lead naar call_logs (basis voor telemetrie, targets en payouts)
  // v29: de gespreksnotitie gaat mee, zodat collega's de historie van een lead kunnen zien
  async function logCallToDatabase(currentLead, dispositionType, callMeta, notes = '', customDispositionId = null) {
    if (isDemoMode || !user?.id) return { ok: true }
    try {
      const disposedAt = new Date().toISOString()
      const startedAt = callMeta?.startedAt || disposedAt
      const duration = Math.max(0, Math.round((new Date(disposedAt) - new Date(startedAt)) / 1000))
      // v71: met retry. Een verloren call_log betekent verloren beltijd en dus
      // een verkeerde uitbetaling, dus dit mag niet stilletjes wegvallen.
      // v166: id zelf maken, zodat "Ongedaan maken" precies deze rij kan terugdraaien
      const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : null
      const { error } = await metRetry(() => supabase.from('call_logs').insert({
        ...(id ? { id } : {}),
        agent_id: user.id,
        organization_id: profile?.organization_id ?? null,
        lead_id: currentLead.id,
        lead_list_id: currentLead.lead_list_id || null,
        disposition: dispositionType,
        started_at: startedAt,
        disposed_at: disposedAt,
        duration_seconds: duration,
        notes: notes || null,
        custom_disposition_id: customDispositionId || null
      }))
      if (error) throw error
      return { ok: true, id }
    } catch (err) {
      // Call logging mag de dispositie-flow nooit blokkeren: de status op de
      // lead is belangrijker voor de wachtrij. We melden het wel, zodat de
      // beltijd hersteld kan worden.
      logAppError('call_logs.insert', err, { leadId: currentLead?.id, dispositionType })
      return { ok: false, fout: err }
    }
  }

  // ==========================================================
  // DISPOSITIE-LOGICA (v17)
  // Eén simpele regel: de lead BLIJFT in zijn projectlijst.
  // De uitkomst is de status op de lead + een rij in call_logs.
  // Er worden dus nooit meer automatisch lijsten aangemaakt.
  // flow_settings bepaalt alleen nog: toewijzing + notitie-tag.
  // ==========================================================
  // v41: customDispositionId - wanneer de beller een eigen afboekreden koos
  // (WorkInterface), zodat call_logs herleidbaar blijft naar de eigen reden.
  async function handleLeadDisposition(leadId, currentListName, dispositionType, notes, nextDate = null, callMeta = null, customDispositionId = null) {
    // v63: altijd de VERSE rij uit de database gebruiken, niet de cache.
    // Tussen het laden van de lijst en het afboeken kan de lead verrijkt
    // of door een collega aangepast zijn (o.a. notities); met de cache
    // zouden die wijzigingen hier worden overschreven.
    let currentLead = leads.find(l => l.id === leadId)
    if (!isDemoMode) {
      const { data: fresh, error: freshError } = await metRetry(
        () => supabase.from('leads').select('*').eq('id', leadId).maybeSingle()
      )
      // v71: lukt het ophalen niet, dan ligt de verbinding eruit en zou de
      // update hierna toch mislukken. Meteen stoppen met een duidelijke fout,
      // zodat de beller zijn afboeking niet kwijtraakt.
      if (freshError) {
        logAppError('afboeken.leadOphalen', freshError, { leadId })
        return { ok: false, fout: freshError, stap: 'ophalen' }
      }
      if (fresh) currentLead = fresh
    }
    if (!currentLead) return { ok: false, fout: { message: 'Lead niet gevonden' }, stap: 'ophalen' }
    const agentName = profile?.full_name || user?.email || 'Onbekend'

    // v106: het datumveld in het belscherm (datetime-local) geeft "2026-09-28T16:28"
    // zonder tijdzone. Postgres las dat als UTC, waardoor elke terugbelafspraak
    // en afspraak uit het belscherm 2 uur (zomertijd) te laat kwam te staan.
    // Hier altijd omzetten naar een echte ISO-tijd in de tijdzone van de beller.
    if (nextDate && typeof nextDate === 'string' && !/(Z|[+-]\d{2}:?\d{2})$/.test(nextDate)) {
      const d = new Date(nextDate)
      nextDate = isNaN(d.getTime()) ? null : d.toISOString()
    }

    let newNotes = currentLead.notes || ''
    if (notes) newNotes = `${newNotes}\n[${new Date().toLocaleDateString('nl-NL')}] ${notes}`

    // Basis-update: status = de afboekreden zelf, lijst blijft ongewijzigd.
    // Lock wordt vrijgegeven zodat de lead (na een evt. terugbelmoment)
    // weer voor iedereen beschikbaar is.
    const updates = {
      status: dispositionType,
      notes: newNotes,
      // v145: een collega heeft hem opgepakt, het label 'overgenomen' mag weg
      ...(currentLead.overgenomen_van ? { overgenomen_van: null, overgenomen_op: null } : {}),
      // v174: de teruggezette terugbelafspraak is gebeld, de voorrang mag weg
      ...(currentLead.voorrang_op ? { voorrang_op: null, voorrang_door: null } : {}),
      next_contact_date: nextDate,
      locked_by: null,
      locked_at: null,
      call_status: 'available',
      updated_at: new Date().toISOString()
    }

    // v57: bij "afspraak/gesprek gepland" is de meegegeven datum het moment
    // van het gesprek zelf, niet een terugbelmoment. Die gaat naar
    // appointment_at (voedt de recruitment-agenda) en next_contact_date
    // blijft leeg, zodat de wachtrij-logica er niets mee doet.
    if (dispositionType === 'afspraak_gemaakt') {
      updates.appointment_at = nextDate || currentLead.appointment_at || null
      updates.next_contact_date = null
      // v110: wie de afspraak inplant blijft de eigenaar van die afspraak, ook
      // als de accountmanager de lead daarna overneemt. Dit voedt de pagina
      // "Mijn afspraken" en bepaalt wie de uitbetaling krijgt.
      if (user?.id) updates.appointment_by = user.id
    }

    // Herbel-logica (v27):
    // - later bellen: het kwam gewoon niet uit -> morgen opnieuw proberen
    //   (tenzij de beller zelf een datum koos)
    // - geen gehoor: maximaal 2 pogingen, daarna gaat de lead uit de wachtrij (cold)
    // v29: de automatische herkansing valt op het andere dagdeel
    if (dispositionType === 'later_bellen' && !nextDate) {
      updates.next_contact_date = nextContactOnOtherDaypart(1)
    }
    // v131: in bordprojecten blijft een vrije lead bij geen gehoor vrij (kolom
    // Nieuw), een eigen lead blijft van de beller (kolom Opvolgen), en telt geen_gehoor_reeks hoe vaak achter elkaar.
    // Vanaf 5 op een rij: kolom "Niet bereikbaar", niet meer in de wachtrij
    // (claim_next_lead). Andere projecten houden de oude regel.
    let geenGehoorBord = false
    if (dispositionType === 'geen_gehoor') {
      const nextAttempt = (currentLead.contact_attempts || 0) + 1
      updates.contact_attempts = nextAttempt
      // Alleen als de kolom bestaat (migratie v131 gedraaid); anders oude regel.
      geenGehoorBord = ('geen_gehoor_reeks' in currentLead) && await isBordLijst(currentLead.lead_list_id)
      if (geenGehoorBord) {
        const reeks = (currentLead.geen_gehoor_reeks || 0) + 1
        updates.geen_gehoor_reeks = reeks
        updates.next_contact_date = reeks >= GEEN_GEHOOR_MAX ? null : (nextDate || nextContactOnOtherDaypart(1))
      } else if (nextAttempt >= 2) {
        updates.status = 'cold'
        updates.next_contact_date = null
      } else if (!nextDate) {
        updates.next_contact_date = nextContactOnOtherDaypart(2)
      }
    }

    // v38: backoffice - sale doorgezet / klant wil annuleren
    // - deal krijgt (indien nog niet gezet) een sale_date: het moment dat de
    //   sale IS gemaakt, gebruikt voor FIFO in de backoffice-wachtrij.
    // - wil_annuleren legt de reden apart vast (cancel_reason) zodat die
    //   los van de vrije notities getoond kan worden in het Annuleringen-overzicht.
    if ((dispositionType === 'deal' || dispositionType === 'bruto_deal') && !currentLead.sale_date) {
      updates.sale_date = new Date().toISOString()
    }
    if (dispositionType === 'wil_annuleren') {
      updates.cancel_reason = notes || null
    }

    if (isDemoMode) {
      setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...updates } : l))
      return { ok: true }
    }

    const logResultaat = await logCallToDatabase(currentLead, dispositionType, callMeta, notes, customDispositionId)

    // Instellingen per afboekreden (alleen toewijzing + notitie-tag).
    // Lukt dit niet, dan gaan we door met de standaardregels: het is een
    // verfijning, geen voorwaarde om te kunnen afboeken.
    const { data: rule, error: ruleError } = await metRetry(
      () => supabase.from('flow_settings').select('auto_assign_to, append_agent_note, cooldown_days').eq('disposition_type', dispositionType).eq('is_active', true).maybeSingle()
    )
    if (ruleError) logAppError('afboeken.flowSettings', ruleError, { dispositionType })
    if (rule) {
      if (rule.auto_assign_to === 'agent') updates.assigned_to = user?.id
      else if (rule.auto_assign_to === 'none') updates.assigned_to = null
      if (rule.append_agent_note) updates.notes = `${updates.notes}\n— Afgeboekt door ${agentName}`
    }
    // v144: geen gehoor = terug in de leadlijst als nieuw, van niemand. De
    // DB-trigger leads_owner_on_status doet hetzelfde, dit houdt het scherm gelijk.
    if (geenGehoorBord) updates.assigned_to = null

    // v27: onjuiste timing krijgt een instelbare cooldown; daarna komt de
    // lead automatisch terug in de belwachtrij
    if (dispositionType === 'onjuiste_timing' && !updates.next_contact_date) {
      const days = Math.max(1, Number(rule?.cooldown_days) || 30)
      const d = new Date()
      d.setDate(d.getDate() + days)
      updates.next_contact_date = d.toISOString()
    }

    // v71: DE kern van het afboeken. Mislukt dit, dan is er niets vastgelegd
    // en moet de beller dat weten - vroeger ging hij gewoon door naar de
    // volgende lead en was het gesprek weg.
    const { error: updateError } = await metRetry(
      () => supabase.from('leads').update(updates).eq('id', leadId)
    )
    if (updateError) {
      logAppError('afboeken.leadUpdate', updateError, { leadId, dispositionType })
      return { ok: false, fout: updateError, stap: 'opslaan' }
    }

    // Vanaf hier is het afboeken geslaagd. Wat hierna misgaat mag de beller
    // niet blokkeren, maar wordt wel gemeld.
    try {
      await logActivity(leadId, dispositionType, `Afboeking: ${dispositionType}`)
    } catch (err) {
      logAppError('afboeken.logActivity', err, { leadId })
    }
    // v73: geen interesse of klant geworden -> bij de bron de herinneringsmail
    // afzetten. Faalt stil; de afboeking zelf staat al vast.
    try {
      await stopMailsVoorLead(leadId, dispositionType)
    } catch (err) {
      logAppError('afboeken.mailstop', err, { leadId, dispositionType })
    }
    // v181: alleen verversen als deze hook de lijst ook echt toont
    if (autoFetch) {
      try {
        await fetchLeads()
      } catch (err) {
        logAppError('afboeken.fetchLeads', err, { leadId })
      }
    }

    // v166: snelle afboekingen kunnen 3 minuten lang terug (RPC afboeking_terugdraaien).
    // We geven de oude stand mee; de database controleert zelf wat er mag.
    const terug = TERUGDRAAIBAAR.includes(dispositionType) && logResultaat?.ok && logResultaat?.id
      ? {
          callLogId: logResultaat.id,
          leadId,
          lead: {
            status: currentLead.status,
            next_contact_date: currentLead.next_contact_date,
            notes: currentLead.notes,
            assigned_to: currentLead.assigned_to,
            contact_attempts: currentLead.contact_attempts,
            geen_gehoor_reeks: currentLead.geen_gehoor_reeks,
          },
        }
      : null

    return {
      ok: true,
      terug,
      // de afboeking staat, maar de beltijd van dit gesprek is niet vastgelegd
      waarschuwing: logResultaat?.ok === false
        ? 'Afboeking opgeslagen, maar de beltijd van dit gesprek is niet vastgelegd.'
        : null
    }
  }

  return {
    leads, loading, error, fetchLeads, updateLeadStatus, assignLead, logActivity, callLead, claimNextLead, claimNextBackofficeLead, releaseLead, releaseMyLeads, createLead, handleLeadDisposition
  }
}