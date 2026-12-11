// v182: eigen afboekredenen (custom_dispositions) met koppeling aan projecten.
// Een reden geldt in een project als:
//   - alle_projecten aan staat, of
//   - er een rij in custom_disposition_campaigns staat (of de oude kolom campaign_id).
// Alle schermen (belscherm, projectinstellingen, Flows) lezen via dit bestand,
// zodat de regel op 1 plek staat.
import { supabase } from './supabase'

// Waar een eigen reden op mag meetellen. Blacklist staat er bewust niet in:
// "Niet meer bellen" vraagt 2 klikken, een eigen reden is 1 klik.
export const REDEN_BASIS = ['geen_interesse', 'onjuiste_timing', 'geen_gehoor', 'verkeerd_nummer']

function normaliseer(r, oud) {
  const ids = new Set((r.custom_disposition_campaigns || []).map(x => x.campaign_id))
  if (r.campaign_id) ids.add(r.campaign_id)
  return {
    ...r,
    // Oude database (voor v182): zonder project = alle projecten
    alle_projecten: oud ? !r.campaign_id : !!r.alle_projecten,
    projectIds: [...ids],
  }
}

// Geeft { redenen, oud, error }. oud = de database heeft v182 nog niet;
// koppelen aan meerdere projecten kan dan nog niet.
export async function laadAfboekredenen({ alleenActief = false } = {}) {
  const maak = (velden) => {
    let q = supabase.from('custom_dispositions').select(velden).order('sort_order').order('created_at')
    if (alleenActief) q = q.eq('is_active', true)
    return q
  }
  let { data, error } = await maak('*, custom_disposition_campaigns(campaign_id)')
  let oud = false
  if (error) {
    oud = true
    const r = await maak('*')
    data = r.data
    error = r.error
  }
  return { redenen: (data || []).map(r => normaliseer(r, oud)), oud, error }
}

export function redenGeldtIn(reden, campaignId) {
  return !!reden.alle_projecten || (!!campaignId && (reden.projectIds || []).includes(campaignId))
}

// Reden aan of uit zetten voor 1 project.
export async function koppelReden(reden, campaignId, aan) {
  if (aan) {
    const { error } = await supabase.from('custom_disposition_campaigns')
      .upsert({ disposition_id: reden.id, campaign_id: campaignId }, { onConflict: 'disposition_id,campaign_id', ignoreDuplicates: true })
    return error
  }
  const { error } = await supabase.from('custom_disposition_campaigns')
    .delete().eq('disposition_id', reden.id).eq('campaign_id', campaignId)
  if (error) return error
  if (reden.campaign_id === campaignId) {
    // oude koppeling uit v140 (kolom op de reden zelf)
    const r = await supabase.from('custom_dispositions').update({ campaign_id: null }).eq('id', reden.id)
    return r.error
  }
  return null
}
