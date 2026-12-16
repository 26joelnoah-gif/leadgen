// v186: het blok van de belvloer. 1 onderdeel voor alle plekken: popup in het
// belscherm, los venster en de pagina. Het past zich aan zijn eigen breedte aan
// (zie src/styles/belvloer.css). Bewust GEEN cijfers per persoon: de teller is
// van het team, wie-is-er toont alleen de stand.
import { useEffect, useRef, useState } from 'react'
import { ExternalLink, X, Settings, Timer, Pin, Trash2, Send, Coffee, Video, ChevronDown, ChevronUp, LifeBuoy, ThumbsUp } from 'lucide-react'
import '../../styles/belvloer.css'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../Toast'
import { useBelvloer, useBelvloerHartslag, usePauze } from '../../hooks/useBelvloer'
import { STAND_INFO, BELBLOK_MINUTEN, klokTekst, duurTekst, initialen, voornaam, tijd, systeemTekst, isSysteem, zetPauze, openBelvloerVenster } from '../../lib/belvloer'

function BlokKlok({ eindAt }) {
  const [nu, setNu] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNu(Date.now()), 1000); return () => clearInterval(t) }, [])
  const sec = Math.max(0, Math.round((new Date(eindAt).getTime() - nu) / 1000))
  return <span className="bv-klok">{String(Math.floor(sec / 60)).padStart(2, '0')}:{String(sec % 60).padStart(2, '0')}</span>
}

// v190: like met een duimpje. Zet je hem aan, dan springt de duim op en vliegen
// er stipjes weg. Alleen jij ziet dat; collega's zien het getal oplopen.
const CONFETTI = ['#FF2D6F', '#FFC800', '#00E08A', '#2AA3FF', '#B44DFF', '#FF7A00']
const CONFETTI_AANTAL = 16
const CONFETTI_MS = 1100
// Stipjes en reepjes in een kring; om en om dichtbij en ver, met een kleine
// vertraging per stuk, zodat het als een knal uit elkaar spat en dan zakt.
function maakStipjes() {
  return Array.from({ length: CONFETTI_AANTAL }, (_, i) => {
    const hoek = (Math.PI * 2 * i) / CONFETTI_AANTAL + (Math.random() - 0.5) * 0.35
    const ver = (i % 2 === 0 ? 30 : 19) + Math.round(Math.random() * 10)
    return {
      kleur: CONFETTI[i % CONFETTI.length],
      x: Math.round(Math.cos(hoek) * ver),
      y: Math.round(Math.sin(hoek) * ver - 8),
      reep: i % 3 === 0,
      wacht: Math.round(Math.random() * 90),
      draai: Math.round(180 + Math.random() * 360) * (i % 2 === 0 ? 1 : -1),
    }
  })
}
function LikeKnop({ reactie, onKlik }) {
  const [stipjes, setStipjes] = useState(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  function klik() {
    if (!reactie?.ik) {
      setStipjes(maakStipjes())
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setStipjes(null), CONFETTI_MS)
    }
    onKlik()
  }
  return (
    <button type="button" className={`bv-top ${reactie?.ik ? 'is-aan' : ''} ${stipjes ? 'is-knal' : ''}`} onClick={klik}
      title="Laat zien dat je dit goed vindt" aria-label={reactie?.ik ? 'Vind ik niet meer goed' : 'Vind ik goed'} aria-pressed={reactie?.ik === true}>
      <ThumbsUp size={14} className="bv-duim" aria-hidden="true" />
      {reactie?.n ? <span>{reactie.n}</span> : null}
      {stipjes && stipjes.map((st, i) => (
        <span key={i} className={`bv-stipje ${st.reep ? 'is-reep' : ''}`} aria-hidden="true"
          style={{ background: st.kleur, '--x': `${st.x}px`, '--y': `${st.y}px`, '--r': `${st.draai}deg`, animationDelay: `${st.wacht}ms` }} />
      ))}
    </button>
  )
}

function Bericht({ b, naam, eigen, beheer, reactie, onTop, onTip, onWeg }) {
  const [open, setOpen] = useState(false)
  const top = <LikeKnop reactie={reactie} onKlik={() => onTop(b.id)} />
  // v192: een afspraak of deal is een kaartje: wie, en de hoeveelste van het team
  // deze week (het nummer staat in b.tekst; oude regels hebben dat niet).
  if (b.soort === 'afspraak' || b.soort === 'deal') {
    const deal = b.soort === 'deal'
    const n = parseInt(b.tekst, 10)
    const stand = !(n > 0) ? ''
      : deal ? (n === 1 ? 'Eerste deal van deze week' : `Deal ${n} van het team deze week`)
        : (n === 1 ? 'Eerste van het team deze week' : `Nummer ${n} van het team deze week`)
    return (
      <div className={`bv-kaart ${deal ? 'is-deal' : ''}`}>
        <span className="bv-kaart-av" aria-hidden="true">{initialen(naam)}</span>
        <span className="bv-kaart-tekst">
          <strong>{deal ? 'Deal' : 'Afspraak'} voor {voornaam(naam)}</strong>
          <span className="bv-kaart-sub">{stand ? `${stand} · ` : ''}{tijd(b.created_at)}</span>
        </span>
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
          {beheer && <button type="button" className="bv-link" onClick={() => onWeg(b.id)} aria-label="Regel verwijderen" title="Regel verwijderen"><Trash2 size={12} /></button>}
          {top}
        </span>
      </div>
    )
  }
  if (isSysteem(b)) {
    const soort = b.soort === 'hulp' ? 'is-hulp' : ['blok', 'blok_klaar', 'belletjes'].includes(b.soort) ? 'is-neutraal' : ''
    return (
      <div className={`bv-sys ${soort}`}>
        <span style={{ minWidth: 0 }}>{systeemTekst(b, voornaam(naam))} <span style={{ opacity: 0.7 }}>· {tijd(b.created_at)}</span></span>
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
          {/* v190: een automatische regel (belblok, afspraak, deal) kan beheer weghalen */}
          {beheer && <button type="button" className="bv-link" onClick={() => onWeg(b.id)} aria-label="Regel verwijderen" title="Regel verwijderen"><Trash2 size={12} /></button>}
          {b.soort !== 'hulp' && top}
        </span>
      </div>
    )
  }
  const lang = (b.tekst || '').length > 160 || (b.tekst || '').split('\n').length > 3
  return (
    <div>
      <div className="bv-bericht-kop">
        <strong>{voornaam(naam)}</strong>
        <span className="bv-zacht" style={{ fontSize: '0.72rem' }}>{tijd(b.created_at)}</span>
        {b.soort === 'tip' && <span className="bv-zacht" style={{ fontSize: '0.72rem' }}><Pin size={11} /> tip</span>}
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          {(eigen || beheer) && <button type="button" className="bv-link" onClick={() => onTip(b.id, b.soort !== 'tip')}>{b.soort === 'tip' ? 'Geen tip meer' : 'Bewaar als tip'}</button>}
          {(eigen || beheer) && <button type="button" className="bv-link" onClick={() => onWeg(b.id)} aria-label="Bericht verwijderen"><Trash2 size={12} /></button>}
          {top}
        </span>
      </div>
      <div className={`bv-tekst ${lang && !open ? 'is-kort' : ''}`}>{b.tekst}</div>
      {lang && <button type="button" className="bv-link" onClick={() => setOpen(o => !o)}>{open ? 'minder' : 'meer'}</button>}
    </div>
  )
}

// v188: open hulpvragen. De vrager kan intrekken, beheer meldt af als opgelost.
// De tijd loopt mee, zodat je ziet hoe lang iemand al wacht.
export function Hulpvragen({ bv, userId, onDoe, bezig }) {
  const [nu, setNu] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNu(Date.now()), 30000); return () => clearInterval(t) }, [])
  const lijst = bv.hulpvragen || []
  if (lijst.length === 0) return null
  return (
    <div className="bv-rij bv-hulplijst">
      {lijst.map(h => {
        const eigen = h.profile_id === userId
        return (
          <div key={h.id} className="bv-hulpregel">
            <LifeBuoy size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={{ minWidth: 0, flex: 1 }}>
              <strong>{eigen ? 'Jij vraagt hulp' : `${voornaam(bv.namen[h.profile_id])} vraagt hulp`}</strong>
              {h.tekst ? `: ${h.tekst}` : ''}
              <span className="bv-hulptijd"> · {tijd(h.gevraagd_at)}, wacht {duurTekst((nu - new Date(h.gevraagd_at).getTime()) / 1000)}</span>
            </span>
            {eigen
              ? <button type="button" className="bv-knop" disabled={bezig} onClick={() => onDoe(h.id, 'intrekken')}>Intrekken</button>
              : bv.beheer && <button type="button" className="bv-knop is-accent" disabled={bezig} onClick={() => onDoe(h.id, 'opgelost')}>Opgelost</button>}
          </div>
        )
      })}
    </div>
  )
}

// bv = resultaat van useBelvloer. Zo kan de strook in het belscherm dezelfde
// data delen met de popup (1 verbinding in plaats van 2).
// Loopt op zolang de pauze duurt: 00:07, 12:40, 1:02:15
function PauzeKlok({ sinds }) {
  const [nu, setNu] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNu(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800 }}>{klokTekst((nu - new Date(sinds).getTime()) / 1000)}</span>
}

export function BelvloerInhoud({ bv, aanwezigStand = 'online', onSluit, toonLosVenster = true }) {
  const { user } = useAuth()
  const toast = useToast()
  const pauzeSinds = usePauze()
  useBelvloerHartslag(bv.campaignId, aanwezigStand)
  const [tekst, setTekst] = useState('')
  const [bezig, setBezig] = useState(false)
  const [namenOpen, setNamenOpen] = useState(false)
  const [tipsOpen, setTipsOpen] = useState(false)
  const [paneel, setPaneel] = useState(null) // 'instellen' | 'blok' | null
  const [vorm, setVorm] = useState({ focus: '', dagdoel: '', belkamer: '' })
  const [wegId, setWegId] = useState(null)
  const feedRef = useRef(null)
  const onderaan = useRef(true)

  const { project, teller, blok, mensen, berichten, beheer, chatAan } = bv
  // v186b: staan berichten uit, dan toont de feed alleen de automatische regels
  // hulpvragen staan in hun eigen blok bovenaan (v188), niet meer in de feed
  const feed = berichten.filter(b => b.soort !== 'tip' && b.soort !== 'hulp' && (chatAan || isSysteem(b)))
  const tips = chatAan ? berichten.filter(b => b.soort === 'tip').slice(-5).reverse() : []

  // nieuwe berichten: mee naar beneden, behalve als je zelf omhoog hebt gescrold
  useEffect(() => {
    const el = feedRef.current
    if (el && onderaan.current) el.scrollTop = el.scrollHeight
  }, [feed.length, bv.laden])
  function opScroll() {
    const el = feedRef.current
    if (el) onderaan.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
  }

  async function verstuur(e) {
    e?.preventDefault()
    if (bezig || !tekst.trim()) return
    setBezig(true)
    const { error } = await bv.stuur(tekst)
    setBezig(false)
    if (error) { toast(`Bericht niet verstuurd: ${error.message}`, 'error'); return }
    setTekst('')
    onderaan.current = true
  }
  async function doe(actie, goed) {
    if (bezig) return
    setBezig(true)
    const { error } = await actie()
    setBezig(false)
    if (error) { toast(error.message || 'Dat lukte niet', 'error'); return false }
    if (goed) toast(goed, 'success')
    return true
  }
  function openInstellen() {
    setVorm({ focus: project?.focus || '', dagdoel: project?.dagdoel ? String(project.dagdoel) : '', belkamer: project?.belkamer_url || '' })
    setPaneel(p => p === 'instellen' ? null : 'instellen')
  }
  async function bewaarInstellen() {
    const doel = vorm.dagdoel.trim() === '' ? null : parseInt(vorm.dagdoel, 10)
    if (doel !== null && !(doel >= 1 && doel <= 500)) { toast('Het teamdoel is een getal van 1 tot 500', 'error'); return }
    const ok = await doe(() => bv.instellen({ focus: vorm.focus, dagdoel: doel, belkamer: vorm.belkamer }), 'Opgeslagen')
    if (ok) setPaneel(null)
  }
  function klikWeg(id) {
    if (wegId !== id) { setWegId(id); setTimeout(() => setWegId(w => (w === id ? null : w)), 4000); toast('Klik nog een keer om het bericht te verwijderen', 'info'); return }
    setWegId(null)
    doe(() => bv.verwijder(id))
  }

  if (bv.laden && !bv.stand) return <div className="bv"><div className="bv-rij bv-zacht">Belvloer laden...</div></div>
  if (bv.fout && !bv.stand) return <div className="bv"><div className="bv-rij bv-fout">{bv.fout}</div></div>

  const afspraken = teller?.afspraken || 0 // vandaag: voor het teamdoel per dag
  const afsprakenWeek = teller?.afspraken_week ?? afspraken // v190: het grote cijfer is deze week (ma t/m nu)
  const doel = project?.dagdoel || null
  const aantal = { belt: 0, online: 0, pauze: 0, weg: 0 }
  for (const m of mensen) aantal[m.stand] += 1
  const erZijn = mensen.filter(m => m.stand !== 'weg')
  const samenvatting = [aantal.belt && `${aantal.belt} ${aantal.belt === 1 ? 'belt' : 'bellen'}`, aantal.online && `${aantal.online} online`, aantal.pauze && `${aantal.pauze} pauze`].filter(Boolean).join(', ') || 'Nog niemand online'

  const wieIsEr = (
    <div className="bv-rij">
      <button type="button" className="bv-mensen" onClick={() => setNamenOpen(o => !o)} aria-expanded={namenOpen}>
        {erZijn.slice(0, 8).map(m => (
          <span key={m.id} className="bv-bol" style={{ borderColor: STAND_INFO[m.stand].kleur }} title={`${m.naam}: ${STAND_INFO[m.stand].label}`}>{initialen(m.naam)}</span>
        ))}
        <span className="bv-zacht" style={{ marginLeft: 2 }}>{samenvatting}</span>
        <span className="bv-zacht" style={{ marginLeft: 'auto' }}>{namenOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
      </button>
      {namenOpen && (
        <div className="bv-naamlijst">
          {/* Alleen wie er nu is. Wie weg is tonen we niet, ook niet als aantal. */}
          {erZijn.length === 0 && <div className="bv-naam bv-zacht">Nog niemand online</div>}
          {erZijn.map(m => (
            <div key={m.id} className="bv-naam">
              <span className="bv-stip" style={{ background: STAND_INFO[m.stand].kleur }} />
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.naam}{m.id === user?.id ? ' (jij)' : ''}</span>
              <span className="bv-zacht" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                {STAND_INFO[m.stand].label}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div className="bv">
      <div className="bv-kop">
        <span className="bv-kop-titel">Belvloer · {project?.naam}</span>
        <span className="bv-kop-knoppen">
          {beheer && <button type="button" className="bv-ik" onClick={() => setPaneel(p => p === 'blok' ? null : 'blok')} title="Belblok" aria-label="Belblok"><Timer size={16} /></button>}
          {beheer && <button type="button" className="bv-ik" onClick={openInstellen} title="Instellen" aria-label="Instellen"><Settings size={16} /></button>}
          {toonLosVenster && <button type="button" className="bv-ik" onClick={() => openBelvloerVenster(bv.campaignId)} title="Los venster" aria-label="Open in een los venster"><ExternalLink size={16} /></button>}
          {onSluit && <button type="button" className="bv-ik" onClick={onSluit} title="Sluiten" aria-label="Sluiten"><X size={16} /></button>}
        </span>
      </div>

      {paneel === 'instellen' && beheer && (
        <div className="bv-form">
          <label htmlFor="bv-focus">Focus van vandaag (staat bovenaan voor iedereen)</label>
          <input id="bv-focus" className="bv-veld" maxLength={200} value={vorm.focus} onChange={e => setVorm(v => ({ ...v, focus: e.target.value }))} placeholder="Bijvoorbeeld: dakdekkers in regio Arnhem" />
          <label htmlFor="bv-doel">Teamdoel: afspraken per dag</label>
          <input id="bv-doel" className="bv-veld" inputMode="numeric" value={vorm.dagdoel} onChange={e => setVorm(v => ({ ...v, dagdoel: e.target.value.replace(/[^0-9]/g, '') }))} placeholder="Leeg = geen doel" />
          <label htmlFor="bv-kamer">Link van de belkamer (Google Meet of Discord)</label>
          <input id="bv-kamer" className="bv-veld" value={vorm.belkamer} onChange={e => setVorm(v => ({ ...v, belkamer: e.target.value }))} placeholder="https://..." />
          <div className="bv-acties">
            <button type="button" className="bv-knop is-accent" disabled={bezig} onClick={bewaarInstellen}>Opslaan</button>
            <button type="button" className="bv-knop" onClick={() => setPaneel(null)}>Annuleren</button>
          </div>
        </div>
      )}
      {paneel === 'blok' && beheer && (
        <div className="bv-form">
          <label>{blok ? 'Er loopt een belblok' : 'Start een belblok: samen bellen met een klok'}</label>
          <div className="bv-acties">
            {blok
              ? <button type="button" className="bv-knop" disabled={bezig} onClick={async () => { if (await doe(() => bv.blokStop(), 'Belblok gestopt')) setPaneel(null) }}>Stop het belblok</button>
              : BELBLOK_MINUTEN.map(m => (
                <button key={m} type="button" className="bv-knop" disabled={bezig} onClick={async () => { if (await doe(() => bv.blokStart(m), `Belblok van ${m} min gestart`)) setPaneel(null) }}>{m} min</button>
              ))}
          </div>
        </div>
      )}

      <div className="bv-rij">
        <div className="bv-teller-kop">
          <span>Team</span>
          {doel && <span>{afspraken >= doel ? 'Teamdoel van vandaag gehaald' : `vandaag ${afspraken} van ${doel} afspraken`}</span>}
        </div>
        <div className="bv-cijfers">
          <div className="bv-cijfer is-hoofd">
            <span className="bv-getal">{afsprakenWeek}</span>
            <span className="bv-cijfer-naam">{afsprakenWeek === 1 ? 'afspraak deze week' : 'afspraken deze week'}</span>
          </div>
          <div className="bv-cijfer">
            <span className="bv-getal">{teller?.belletjes || 0}</span>
            <span className="bv-cijfer-naam">belletjes vandaag</span>
          </div>
          <div className="bv-cijfer">
            <span className="bv-getal">{teller?.deals || 0}</span>
            <span className="bv-cijfer-naam">{teller?.deals === 1 ? 'deal vandaag' : 'deals vandaag'}</span>
          </div>
        </div>
        {doel && <div className="bv-balk" aria-hidden="true"><div style={{ width: `${Math.min(100, Math.round((afspraken / doel) * 100))}%` }} /></div>}
      </div>

      <Hulpvragen bv={bv} userId={user?.id} bezig={bezig}
        onDoe={(id, actie) => doe(() => bv.hulpAfhandelen(id, actie), actie === 'intrekken' ? 'Hulpvraag ingetrokken' : 'Afgemeld als opgelost')} />

      {blok && (
        <div className="bv-rij bv-blok">
          <span><Timer size={14} style={{ verticalAlign: '-2px' }} /> Belblok: {blok.belletjes} belletjes, {blok.afspraken} {blok.afspraken === 1 ? 'afspraak' : 'afspraken'}</span>
          <BlokKlok eindAt={blok.eind_at} />
        </div>
      )}

      <div className="bv-lijf">
        <div className="bv-zij">{wieIsEr}</div>
        <div className="bv-hoofd">
          {/* v190: focus staat vast boven de berichten, scrolt niet mee */}
          {project?.focus && <div className="bv-focus is-vast"><strong>Focus:</strong> {project.focus}</div>}
          <div className="bv-feed" ref={feedRef} onScroll={opScroll}>
            {tips.length > 0 && (
              <div className="bv-tips">
                <button type="button" className="bv-link" style={{ textAlign: 'left', fontWeight: 700 }} onClick={() => setTipsOpen(o => !o)}>
                  <Pin size={11} /> Wat werkte ({tips.length}) {tipsOpen ? 'verbergen' : 'tonen'}
                </button>
                {tipsOpen && tips.map(b => (
                  <Bericht key={b.id} b={b} naam={bv.namen[b.profile_id]} eigen={b.profile_id === user?.id} beheer={beheer} reactie={bv.reactiePer[b.id]} onTop={bv.reageer} onTip={(id, aan) => doe(() => bv.zetTip(id, aan))} onWeg={klikWeg} />
                ))}
              </div>
            )}
            {feed.length === 0 && <div className="bv-zacht">Nog niets vandaag. Een afspraak of deal komt hier vanzelf te staan.</div>}
            {feed.map(b => (
              <Bericht key={b.id} b={b} naam={b.profile_id ? bv.namen[b.profile_id] : ''} eigen={b.profile_id === user?.id} beheer={beheer} reactie={bv.reactiePer[b.id]} onTop={bv.reageer} onTip={(id, aan) => doe(() => bv.zetTip(id, aan), aan ? 'Bewaard als tip' : null)} onWeg={klikWeg} />
            ))}
          </div>
          <div className="bv-voet">
            {chatAan && (
              <form className="bv-invoer" onSubmit={verstuur}>
                <input value={tekst} onChange={e => setTekst(e.target.value)} maxLength={1000} placeholder="Bericht aan het team..." aria-label="Bericht aan het team" />
                <button type="submit" className="bv-knop is-accent" disabled={bezig || !tekst.trim()} aria-label="Verstuur"><Send size={14} /></button>
              </form>
            )}
            <div className="bv-acties">
              {pauzeSinds
                ? <button type="button" className="bv-knop is-waarschuwing" onClick={() => zetPauze(false)}><Coffee size={14} /> Pauze stoppen <PauzeKlok sinds={pauzeSinds} /></button>
                : <button type="button" className="bv-knop" onClick={() => zetPauze(true)}><Coffee size={14} /> Pauze</button>}
              {project?.belkamer_url && (
                <a className={`bv-knop ${chatAan ? '' : 'is-accent'}`} href={project.belkamer_url} target="_blank" rel="noopener noreferrer"><Video size={14} /> {chatAan ? 'Belkamer' : 'Praat mee in de belkamer'}</a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Belvloer({ campaignId, ...rest }) {
  const bv = useBelvloer(campaignId)
  return <BelvloerInhoud bv={bv} {...rest} />
}
