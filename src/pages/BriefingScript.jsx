import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { BookOpen, Info, Save, Pencil, MessageCircleQuestion } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../components/Toast'
import Header from '../components/Header'
import LoadingSpinner from '../components/LoadingSpinner'
import { setterTool } from '../content/settertool'

// v171: leesweergave voor het losse scriptvenster (?venster=1). Grote tekst,
// geen menu, zodat je het naast het belscherm kunt zetten. Bij een project met
// de settertool staat het hele script (alle stappen, haken, bezwaren) erbij.
function LeesBlok({ titel, icon, children }) {
  return (
    <section style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px' }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 8px', fontSize: '1rem' }}>{icon} {titel}</h2>
      {children}
    </section>
  )
}
const leesTekst = { whiteSpace: 'pre-wrap', fontSize: '1rem', lineHeight: 1.6, color: 'var(--text-primary)', margin: 0, overflowWrap: 'anywhere' }

function SetterLees({ tool }) {
  return (
    <>
      <LeesBlok titel={`Belscript ${tool.naam}`} icon={<BookOpen size={16} />}>
        {tool.stappen.map((st, i) => (
          <div key={st.id} style={{ borderTop: i ? '1px solid var(--border)' : 'none', paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0 }}>
            <div style={{ fontWeight: 800, marginBottom: 4 }}>
              {i + 1}. {st.titel}{st.duur ? <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.8rem' }}> ({st.duur})</span> : null}
            </div>
            {st.haakStap
              ? tool.haken.map(h => (
                  <div key={h.id} style={{ borderLeft: '3px solid var(--border)', paddingLeft: 10, margin: '8px 0' }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)' }}>{h.label}{h.wanneer ? ` - ${h.wanneer}` : ''}</div>
                    {(h.tekst || []).map((r, k) => <p key={k} style={{ ...leesTekst, marginTop: 4 }}>{r}</p>)}
                  </div>
                ))
              : (st.tekst || []).map((r, k) => <p key={k} style={{ ...leesTekst, marginBottom: 6 }}>{r}</p>)}
            {(st.varianten || []).map(v => (
              <div key={v.label} style={{ borderLeft: '3px solid var(--border)', paddingLeft: 10, margin: '6px 0' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)' }}>{v.label}</div>
                <div style={{ fontSize: '0.92rem', lineHeight: 1.5 }}>{v.tekst}</div>
              </div>
            ))}
            {(st.tips || []).map((t, k) => <div key={k} style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 4 }}>{t}</div>)}
          </div>
        ))}
      </LeesBlok>
      {tool.bezwaren?.length > 0 && (
        <LeesBlok titel="Bezwaren" icon={<MessageCircleQuestion size={16} />}>
          {tool.bezwarenUitleg && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 8px' }}>{tool.bezwarenUitleg}</p>}
          {tool.bezwaren.map(b => (
            <div key={b.id} style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 800 }}>{b.label}</div>
              <p style={leesTekst}>{b.antwoord}</p>
            </div>
          ))}
        </LeesBlok>
      )}
    </>
  )
}

// v95: los tabblad met het belscript + projectinfo van 1 project, om vanuit
// het belscherm in een NIEUW browsertabblad te openen (naast bellen open
// laten staan). In tegenstelling tot CampaignBriefingModal (admin/manager-
// only) mag een beller die aan dit project werkt hier ZELF in schrijven -
// zie de verruimde RLS-policy campaign_briefings_write (migration_v95).
export default function BriefingScript() {
  const { campaignId } = useParams()
  // v171: ?venster=1 = los leesvenster naast het belscherm (geen menu, grote tekst)
  const [searchParams] = useSearchParams()
  const venster = searchParams.get('venster') === '1'
  const [bewerken, setBewerken] = useState(!venster)
  const [tool, setTool] = useState(null)
  const { user } = useAuth()
  const toast = useToast()

  const [campaignName, setCampaignName] = useState('')
  const [callScript, setCallScript] = useState('')
  const [projectInfo, setProjectInfo] = useState('')
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!campaignId) return
    let cancelled = false
    setLoading(true)
    Promise.all([
      supabase.from('campaigns').select('id, name').eq('id', campaignId).maybeSingle(),
      supabase.from('campaign_briefings').select('call_script, project_info').eq('campaign_id', campaignId).maybeSingle()
    ]).then(([{ data: campaign }, { data: briefing }]) => {
      if (cancelled) return
      if (!campaign) { setNotFound(true); setLoading(false); return }
      setCampaignName(campaign.name || '')
      setCallScript(briefing?.call_script || '')
      setProjectInfo(briefing?.project_info || '')
      setDirty(false)
      setLoading(false)
    })
    // settertool van dit project (losse query: een fout hier raakt het script niet)
    supabase.from('campaigns').select('setter_tool').eq('id', campaignId).maybeSingle()
      .then(({ data, error }) => { if (!cancelled) setTool(!error && data?.setter_tool ? setterTool(data.setter_tool) : null) })
    return () => { cancelled = true }
  }, [campaignId])

  async function handleSave() {
    setSaving(true)
    try {
      const { error } = await supabase
        .from('campaign_briefings')
        .upsert({
          campaign_id: campaignId,
          call_script: callScript,
          project_info: projectInfo,
          updated_by: user?.id || null,
          updated_at: new Date().toISOString()
        }, { onConflict: 'campaign_id' })
      if (error) throw error
      toast('Script opgeslagen - collega\'s zien dit direct', 'success')
      setDirty(false)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const areaStyle = {
    width: '100%', padding: '14px', borderRadius: '10px',
    border: '1px solid var(--border)', background: 'var(--bg-elevated)',
    color: 'var(--text-primary)', fontSize: '0.95rem', lineHeight: 1.55, resize: 'vertical',
    fontFamily: 'inherit'
  }

  return (
    <>
      {!venster && <Header />}
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ maxWidth: '820px', margin: '0 auto', padding: venster ? '14px 14px 40px' : '24px 20px 60px' }}>
        {loading ? (
          <div style={{ padding: '60px 0', display: 'flex', justifyContent: 'center' }}><LoadingSpinner /></div>
        ) : notFound ? (
          <p className="text-muted">Project niet gevonden (of je hebt er geen toegang toe).</p>
        ) : !bewerken ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <h1 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: '1.2rem', flex: '1 1 auto', minWidth: 0 }}>
                <BookOpen size={18} /> Script - {campaignName}
              </h1>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setBewerken(true)}>
                <Pencil size={14} /> Aanpassen
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {tool && <SetterLees tool={tool} />}
              {callScript.trim() && (
                <LeesBlok titel="Belscript" icon={<BookOpen size={16} />}><p style={leesTekst}>{callScript}</p></LeesBlok>
              )}
              {projectInfo.trim() && (
                <LeesBlok titel="Projectinfo" icon={<Info size={16} />}><p style={leesTekst}>{projectInfo}</p></LeesBlok>
              )}
              {!tool && !callScript.trim() && !projectInfo.trim() && (
                <p className="text-muted">Er staat nog geen script voor dit project. Klik op Aanpassen om er een te maken.</p>
              )}
            </div>
          </>
        ) : (
          <>
            {venster && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setBewerken(false)} style={{ marginBottom: 12 }}>
                Terug naar lezen
              </button>
            )}
            <h1 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <BookOpen size={20} /> Belscript - {campaignName}
            </h1>
            <p className="text-muted" style={{ fontSize: '0.85rem', marginBottom: '20px' }}>
              Dit script staat los van het belscherm, zodat je het naast elkaar open kan
              houden. Iedereen die aan dit project werkt mag het hier aanpassen -
              wijzigingen zijn meteen zichtbaar voor je collega's.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <BookOpen size={14} /> Belscript
                </label>
                <textarea
                  value={callScript}
                  onChange={e => { setCallScript(e.target.value); setDirty(true) }}
                  placeholder={'Bijv.\nOpening: "Goedemiddag, u spreekt met ... van ..."\nPitch: ...\nBezwaar "geen tijd": ...'}
                  rows={16}
                  style={areaStyle}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Info size={14} /> Projectinfo
                </label>
                <textarea
                  value={projectInfo}
                  onChange={e => { setProjectInfo(e.target.value); setDirty(true) }}
                  placeholder={'Bijv. over de opdrachtgever, de doelgroep, wat een goede afspraak is en praktische afspraken.'}
                  rows={8}
                  style={areaStyle}
                />
              </div>
            </div>

            <div style={{ position: 'sticky', bottom: 0, background: 'var(--bg-dark)', paddingTop: '16px', marginTop: '20px' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSave}
                disabled={saving || !dirty}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                <Save size={16} /> {saving ? 'Opslaan...' : dirty ? 'Opslaan' : 'Opgeslagen'}
              </button>
            </div>
          </>
        )}
      </motion.div>
    </>
  )
}
