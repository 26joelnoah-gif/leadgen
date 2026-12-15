// v186: data van 1 belvloer. Laadt de stand (teller, leden, belblok via RPC
// belvloer_stand), de feed, reacties en wie er is, en houdt alles bij via
// realtime. De teller ververst ook elke minuut, maar alleen als het tabblad
// in beeld is (snelheid: geen verzoeken van vergeten tabbladen).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { haalBelvloerProjecten, stuurHartslag, standVan, STAND_INFO, HARTSLAG_MS, volgPauze, leesPauzeSinds } from '../lib/belvloer'

const FEED_MAX = 80
// v188: een bericht blijft 24 uur staan (tips langer). De database ruimt elk
// uur op; dit filter zorgt dat het scherm niet op die ronde hoeft te wachten.
const BERICHT_MAX_MS = 24 * 3600000

export function useBelvloerProjecten() {
  const { user } = useAuth()
  const [projecten, setProjecten] = useState([])
  const [laden, setLaden] = useState(true)
  useEffect(() => {
    let alive = true
    if (!user?.id) { setProjecten([]); setLaden(false); return }
    haalBelvloerProjecten(user.id)
      .then(r => { if (alive) { setProjecten(r); setLaden(false) } })
      .catch(() => { if (alive) { setProjecten([]); setLaden(false) } })
    return () => { alive = false }
  }, [user?.id])
  return { projecten, laden, heeftBelvloer: projecten.length > 0 }
}

// Ik ben er: elke minuut een teken van leven zolang het tabblad in beeld is.
export function useBelvloerHartslag(campaignId, stand = 'online') {
  const { user } = useAuth()
  useEffect(() => {
    if (!user?.id || !campaignId) return
    const slag = () => { if (document.visibilityState === 'visible') stuurHartslag(user.id, campaignId, stand) }
    slag()
    const t = setInterval(slag, HARTSLAG_MS)
    const stop = volgPauze(slag)
    document.addEventListener('visibilitychange', slag)
    return () => { clearInterval(t); stop(); document.removeEventListener('visibilitychange', slag) }
  }, [user?.id, campaignId, stand])
}

// Sinds wanneer ik pauze heb (ISO) of null
export function usePauze() {
  const [tot, setTot] = useState(() => leesPauzeSinds())
  useEffect(() => {
    const bij = () => setTot(leesPauzeSinds())
    const stop = volgPauze(bij)
    const t = setInterval(bij, 30000)
    return () => { stop(); clearInterval(t) }
  }, [])
  return tot
}

export function useBelvloer(campaignId) {
  const { user } = useAuth()
  const [stand, setStand] = useState(null)
  const [berichten, setBerichten] = useState([])
  const [reacties, setReacties] = useState([]) // [{ bericht_id, profile_id }]
  const [aanwezig, setAanwezig] = useState([])
  const [hulpvragen, setHulpvragen] = useState([]) // open hulpvragen (v188)
  const [extraNamen, setExtraNamen] = useState({})
  // v186b: berichten van het team staan per project aan of uit (standaard uit:
  // praten gaat in Discord, de belvloer toont alleen wat Discord niet weet)
  const [chatAan, setChatAan] = useState(false)
  const [laden, setLaden] = useState(true)
  const [fout, setFout] = useState(null)
  const [nu, setNu] = useState(() => Date.now())
  const standTimer = useRef(null)
  const reactieTimer = useRef(null)
  const berichtIds = useRef([])

  const laadStand = useCallback(async () => {
    if (!campaignId) return
    const { data, error } = await supabase.rpc('belvloer_stand', { p_campaign: campaignId })
    if (error) { setFout(error.message || 'Belvloer laden mislukt'); return }
    setFout(null)
    setStand(data)
  }, [campaignId])

  const laadReacties = useCallback(async () => {
    const ids = berichtIds.current
    if (ids.length === 0) { setReacties([]); return }
    const { data } = await supabase.from('belvloer_reacties').select('bericht_id, profile_id').in('bericht_id', ids)
    setReacties(data || [])
  }, [])

  // v188: open hulpvragen. De beller ziet alleen zijn eigen, beheer ziet alles (RLS).
  const laadHulp = useCallback(async () => {
    if (!campaignId) return
    const { data, error } = await supabase.from('belvloer_hulpvragen')
      .select('id, profile_id, tekst, gevraagd_at')
      .eq('campaign_id', campaignId).eq('status', 'open')
      .gt('gevraagd_at', new Date(Date.now() - BERICHT_MAX_MS).toISOString())
      .order('gevraagd_at', { ascending: true })
    if (!error) setHulpvragen(data || [])
  }, [campaignId])

  const standStraks = useCallback(() => {
    clearTimeout(standTimer.current)
    standTimer.current = setTimeout(laadStand, 1200)
  }, [laadStand])
  const reactiesStraks = useCallback(() => {
    clearTimeout(reactieTimer.current)
    reactieTimer.current = setTimeout(laadReacties, 800)
  }, [laadReacties])

  // eerste keer laden
  useEffect(() => {
    let alive = true
    setStand(null); setBerichten([]); setReacties([]); setAanwezig([]); setHulpvragen([]); setFout(null)
    if (!campaignId || !user?.id) { setLaden(false); return }
    setLaden(true)
    ;(async () => {
      const [, feed, wie, inst] = await Promise.all([
        laadStand(),
        supabase.from('belvloer_berichten').select('id, campaign_id, profile_id, soort, tekst, created_at')
          .eq('campaign_id', campaignId)
          .or(`soort.eq.tip,created_at.gte.${new Date(Date.now() - BERICHT_MAX_MS).toISOString()}`)
          .order('created_at', { ascending: false }).limit(FEED_MAX),
        supabase.from('belvloer_aanwezig').select('profile_id, campaign_id, stand, pauze_tot, gezien_at')
          .eq('campaign_id', campaignId).gt('gezien_at', new Date(Date.now() - 10 * 60000).toISOString()),
        supabase.from('campaigns').select('belvloer_chat').eq('id', campaignId).maybeSingle(),
        laadHulp(),
      ])
      if (!alive) return
      setChatAan(inst.data?.belvloer_chat === true)
      const rijen = (feed.data || []).slice().reverse()
      berichtIds.current = rijen.map(r => r.id)
      setBerichten(rijen)
      setAanwezig(wie.data || [])
      await laadReacties()
      if (alive) setLaden(false)
    })()
    return () => { alive = false }
  }, [campaignId, user?.id, laadStand, laadReacties, laadHulp])

  // realtime
  useEffect(() => {
    if (!campaignId || !user?.id) return
    const filter = `campaign_id=eq.${campaignId}`
    const kanaal = supabase.channel(`belvloer-${campaignId}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'belvloer_berichten', filter }, p => {
        if (p.eventType === 'DELETE') {
          setBerichten(prev => prev.filter(b => b.id !== p.old?.id))
          return
        }
        const rij = p.new
        setBerichten(prev => {
          const zonder = prev.filter(b => b.id !== rij.id)
          const lijst = [...zonder, rij].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).slice(-FEED_MAX)
          berichtIds.current = lijst.map(b => b.id)
          return lijst
        })
        if (p.eventType === 'INSERT' && rij.soort !== 'chat' && rij.soort !== 'tip') standStraks()
      })
      // Verwijderd door een collega: dat seintje heeft alleen het id en gaat
      // niet door het projectfilter, dus apart luisteren en op id weghalen.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'belvloer_berichten' }, p => {
        const id = p.old?.id
        if (id) setBerichten(prev => (prev.some(b => b.id === id) ? prev.filter(b => b.id !== id) : prev))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'belvloer_aanwezig', filter }, p => {
        if (p.eventType === 'DELETE') return
        setAanwezig(prev => [...prev.filter(a => a.profile_id !== p.new.profile_id), p.new])
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'belvloer_blokken', filter }, standStraks)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'belvloer_hulpvragen', filter }, () => { laadHulp() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'belvloer_reacties' }, reactiesStraks)
      .subscribe()
    return () => { supabase.removeChannel(kanaal); clearTimeout(standTimer.current); clearTimeout(reactieTimer.current) }
  }, [campaignId, user?.id, standStraks, reactiesStraks, laadHulp])

  // teller elke minuut verversen + klok voor "wie is er"
  useEffect(() => {
    if (!campaignId) return
    const t = setInterval(() => {
      setNu(Date.now())
      if (document.visibilityState === 'visible') laadStand()
    }, 60000)
    const zicht = () => { if (document.visibilityState === 'visible') { setNu(Date.now()); laadStand() } }
    document.addEventListener('visibilitychange', zicht)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', zicht) }
  }, [campaignId, laadStand])

  // namen van afzenders die niet (meer) in de ledenlijst staan
  const namen = useMemo(() => {
    const m = { ...extraNamen }
    for (const l of stand?.leden || []) m[l.id] = l.naam
    return m
  }, [stand?.leden, extraNamen])
  useEffect(() => {
    const onbekend = [...new Set(berichten.map(b => b.profile_id).filter(id => id && !namen[id]))]
    if (onbekend.length === 0) return
    let alive = true
    supabase.from('profiles').select('id, full_name').in('id', onbekend).then(({ data }) => {
      if (!alive) return
      const m = {}
      for (const id of onbekend) m[id] = 'Collega'
      for (const p of data || []) m[p.id] = p.full_name || 'Collega'
      setExtraNamen(prev => ({ ...prev, ...m }))
    })
    return () => { alive = false }
  }, [berichten, namen])

  // wie is er: leden + hun stand, gesorteerd op belt > online > pauze > weg
  const mensen = useMemo(() => {
    const perId = {}
    for (const a of aanwezig) perId[a.profile_id] = a
    return (stand?.leden || []).map(l => {
      const rij = perId[l.id]
      const s = standVan(rij, nu)
      return { ...l, stand: s, pauzeTot: s === 'pauze' ? rij?.pauze_tot : null }
    }).sort((a, b) => STAND_INFO[a.stand].volgorde - STAND_INFO[b.stand].volgorde || String(a.naam).localeCompare(String(b.naam)))
  }, [stand?.leden, aanwezig, nu])

  // alleen wat nog geen 24 uur oud is (tips blijven); `nu` tikt elke minuut
  const berichtenNu = useMemo(
    () => berichten.filter(b => b.soort === 'tip' || nu - new Date(b.created_at).getTime() < BERICHT_MAX_MS),
    [berichten, nu])

  const reactiePer = useMemo(() => {
    const m = {}
    for (const r of reacties) {
      const x = m[r.bericht_id] || (m[r.bericht_id] = { n: 0, ik: false })
      x.n += 1
      if (r.profile_id === user?.id) x.ik = true
    }
    return m
  }, [reacties, user?.id])

  // ---- acties ----
  async function stuur(tekst, soort = 'chat') {
    const t = String(tekst || '').trim().slice(0, 1000)
    if (!t) return { error: null }
    const { error } = await supabase.from('belvloer_berichten').insert({ campaign_id: campaignId, profile_id: user.id, soort, tekst: t })
    return { error }
  }
  async function reageer(berichtId) {
    const heeft = reactiePer[berichtId]?.ik
    setReacties(prev => heeft
      ? prev.filter(r => !(r.bericht_id === berichtId && r.profile_id === user.id))
      : [...prev, { bericht_id: berichtId, profile_id: user.id }])
    const q = heeft
      ? supabase.from('belvloer_reacties').delete().eq('bericht_id', berichtId).eq('profile_id', user.id)
      : supabase.from('belvloer_reacties').insert({ bericht_id: berichtId, profile_id: user.id })
    const { error } = await q
    if (error) laadReacties()
  }
  const zetTip = (berichtId, aan) => supabase.from('belvloer_berichten').update({ soort: aan ? 'tip' : 'chat' }).eq('id', berichtId)
  // Meteen zelf van het scherm halen: het realtime-seintje voor een verwijderd
  // bericht komt niet aan op een kanaal met een filter op het project.
  async function verwijder(berichtId) {
    const { error } = await supabase.from('belvloer_berichten').delete().eq('id', berichtId)
    if (!error) setBerichten(prev => prev.filter(b => b.id !== berichtId))
    return { error }
  }
  async function instellen({ focus, dagdoel, belkamer }) {
    const { error } = await supabase.rpc('belvloer_instellen', { p_campaign: campaignId, p_focus: focus ?? '', p_dagdoel: dagdoel || null, p_belkamer: belkamer ?? '' })
    if (!error) await laadStand()
    return { error }
  }
  async function blokStart(minuten) {
    const { error } = await supabase.rpc('belvloer_blok_start', { p_campaign: campaignId, p_minuten: minuten })
    if (!error) await laadStand()
    return { error }
  }
  async function blokStop() {
    const { error } = await supabase.rpc('belvloer_blok_stop', { p_campaign: campaignId })
    if (!error) await laadStand()
    return { error }
  }
  async function hulp(leadId, tekst) {
    const r = await supabase.rpc('belvloer_hulp', { p_campaign: campaignId, p_lead: leadId || null, p_tekst: tekst || null })
    if (!r.error) laadHulp()
    return r
  }
  // actie: 'intrekken' (de vrager zelf) of 'opgelost' (admin/manager van het project)
  async function hulpAfhandelen(id, actie) {
    const { error } = await supabase.rpc('belvloer_hulp_afhandelen', { p_id: id, p_actie: actie })
    if (!error) setHulpvragen(prev => prev.filter(h => h.id !== id))
    else laadHulp()
    return { error }
  }

  return {
    campaignId, laden, fout, stand, project: stand?.project || null, beheer: stand?.beheer === true,
    teller: stand?.teller || null, blok: stand?.blok || null, mensen, namen, berichten: berichtenNu, hulpvragen, reactiePer, chatAan,
    stuur, reageer, zetTip, verwijder, instellen, blokStart, blokStop, hulp, hulpAfhandelen, herlaad: laadStand,
  }
}
