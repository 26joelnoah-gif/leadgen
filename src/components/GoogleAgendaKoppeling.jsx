// ReachConnect v114 - Google Agenda koppelen vanuit de agendapagina.
//
// Wat de koppeling doet, in gewone taal:
//  - ReachConnect maakt in jouw Google-account een eigen agenda aan met de
//    naam "ReachConnect afspraken". Daar komen jouw afspraken in te staan.
//    ReachConnect kan alleen bij die ene agenda, nooit bij je privé-agenda.
//  - Andersom vraagt ReachConnect alleen op wanneer je bezet bent (dus geen
//    titels of details). Die tijd komt hier als blokkade in de agenda, zodat
//    bellers er geen afspraak overheen kunnen plannen.
//
// v173: je kunt MEERDERE Google-accounts koppelen (bv. werk en privé).
//  - Precies 1 account is het hoofdaccount: daar gaan je afspraken heen.
//  - Van elk gekoppeld account wordt je bezette tijd opgehaald (per account
//    aan of uit te zetten).
//
// De tokens staan alleen in de database achter service_role; de browser
// leest zijn accounts via de RPC google_agenda_accounts_lijst().
import { useState, useEffect, useCallback } from 'react'
import { Calendar, Link2, Unlink, RefreshCw, AlertTriangle, Check, Plus, ArrowRightLeft } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToast } from './Toast'

function geleden(iso) {
  if (!iso) return 'nog niet'
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'net'
  if (min < 60) return `${min} min geleden`
  const uur = Math.round(min / 60)
  if (uur < 24) return `${uur} uur geleden`
  return `${Math.round(uur / 24)} dagen geleden`
}

const MAX_ACCOUNTS = 5 // gelijk aan MAX_ACCOUNTS in google-agenda-oauth

export default function GoogleAgendaKoppeling({ onVeranderd }) {
  const toast = useToast()
  const [accounts, setAccounts] = useState([])
  const [laden, setLaden] = useState(true)
  const [bezig, setBezig] = useState(false)
  const [open, setOpen] = useState(false)
  // "klik nogmaals"-bevestiging: { soort: 'los' | 'hoofd', id }
  const [bevestig, setBevestig] = useState(null)

  const haalAccounts = useCallback(async () => {
    setLaden(true)
    try {
      const { data, error } = await supabase.rpc('google_agenda_accounts_lijst')
      if (error) throw error
      const lijst = Array.isArray(data) ? data : []
      setAccounts(lijst)
      if (lijst.some(a => a.opnieuw_koppelen)) setOpen(true) // verlopen: meteen laten zien
    } catch (err) {
      console.error('google_agenda_accounts_lijst', err)
      setAccounts([])
    } finally {
      setLaden(false)
    }
  }, [])

  useEffect(() => { haalAccounts() }, [haalAccounts])

  // Terug van Google? Dan staat het resultaat in de adresbalk.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const uitkomst = params.get('google')
    if (!uitkomst) return
    if (uitkomst === 'gekoppeld') {
      toast('Google Agenda gekoppeld', 'success')
      setOpen(true)
      haalAccounts()
      if (onVeranderd) onVeranderd()
    } else if (uitkomst === 'geannuleerd') {
      toast('Koppelen geannuleerd', 'info')
    } else {
      toast(params.get('melding') || 'Koppelen met Google is niet gelukt', 'error')
      setOpen(true)
    }
    params.delete('google')
    params.delete('melding')
    const rest = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (rest ? `?${rest}` : ''))
  }, [toast, haalAccounts, onVeranderd])

  async function roepFunctie(body) {
    const { data, error } = await supabase.functions.invoke('google-agenda-oauth', { body })
    if (error) {
      // de functie geeft bij een fout een nette melding mee in de body
      let melding = null
      try { melding = (await error.context?.json())?.error } catch { /* geen body */ }
      throw new Error(melding || error.message)
    }
    if (data?.error) throw new Error(data.error)
    return data
  }

  async function koppel() {
    setBezig(true)
    try {
      const data = await roepFunctie({ actie: 'start' })
      if (!data?.url) throw new Error('Geen koppel-link ontvangen')
      window.location.assign(data.url)
    } catch (err) {
      toast(err.message || 'Kon het koppelen niet starten', 'error')
      setBezig(false)
    }
  }

  // Eerste klik vraagt om bevestiging, tweede klik binnen 4 s voert uit.
  function eerstBevestigen(soort, id) {
    if (bevestig && bevestig.soort === soort && bevestig.id === id) return true
    setBevestig({ soort, id })
    setTimeout(() => setBevestig(b => (b && b.soort === soort && b.id === id ? null : b)), 4000)
    return false
  }

  async function ontkoppel(account) {
    if (!eerstBevestigen('los', account.id)) return
    setBezig(true)
    try {
      const data = await roepFunctie({ actie: 'ontkoppelen', account_id: account.id })
      toast(
        data?.nieuw_hoofd
          ? `Ontkoppeld. Je afspraken gaan nu naar ${data.nieuw_hoofd}.`
          : 'Google-account ontkoppeld',
        'success'
      )
      setBevestig(null)
      await haalAccounts()
      if (onVeranderd) onVeranderd()
    } catch (err) {
      toast(err.message || 'Kon niet ontkoppelen', 'error')
    } finally {
      setBezig(false)
    }
  }

  async function maakHoofd(account) {
    if (!eerstBevestigen('hoofd', account.id)) return
    setBezig(true)
    try {
      await roepFunctie({ actie: 'hoofd', account_id: account.id })
      toast(`Je afspraken gaan nu naar ${account.google_email}`, 'success')
      setBevestig(null)
      await haalAccounts()
      if (onVeranderd) onVeranderd()
    } catch (err) {
      toast(err.message || 'Wisselen is niet gelukt', 'error')
    } finally {
      setBezig(false)
    }
  }

  async function zetInstelling(account, veld, waarde) {
    setBezig(true)
    try {
      const { error } = await supabase.rpc('google_agenda_account_instellen', {
        p_id: account.id,
        p_push: veld === 'push' ? waarde : null,
        p_busy: veld === 'busy' ? waarde : null,
      })
      if (error) throw error
      await haalAccounts()
      if (onVeranderd) onVeranderd()
    } catch (err) {
      toast(err.message || 'Kon de instelling niet opslaan', 'error')
    } finally {
      setBezig(false)
    }
  }

  const gekoppeld = accounts.length > 0
  const hoofd = accounts.find(a => a.is_hoofd) || null
  // v134: Google accepteert de toegang niet meer (verlopen of ingetrokken).
  const verlopen = accounts.some(a => a.opnieuw_koppelen)
  const letOp = !verlopen && accounts.some(a => a.last_error)
  const isBevestig = (soort, id) => !!bevestig && bevestig.soort === soort && bevestig.id === id

  if (laden) return null

  const kopTekst = !gekoppeld
    ? 'niet gekoppeld'
    : accounts.length === 1
      ? `gekoppeld${accounts[0].google_email ? ` (${accounts[0].google_email})` : ''}`
      : `${accounts.length} accounts gekoppeld`

  return (
    <div className="glass-panel p-3 mb-4 border border-border">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 w-full text-left"
        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
      >
        <Calendar size={16} className={gekoppeld ? 'text-primary' : 'text-muted'} />
        <span className="font-bold text-sm text-body">Google Agenda</span>
        <span
          className="text-xs font-semibold"
          style={{ color: gekoppeld ? 'var(--primary)' : 'var(--text-muted)' }}
        >
          {kopTekst}
        </span>
        {verlopen ? (
          <span className="text-xs font-semibold flex items-center gap-1" style={{ color: 'var(--danger)' }}>
            <AlertTriangle size={13} /> verlopen, opnieuw koppelen
          </span>
        ) : letOp && (
          <span className="text-xs font-semibold flex items-center gap-1" style={{ color: 'var(--danger)' }}>
            <AlertTriangle size={13} /> let op
          </span>
        )}
        <span className="text-xs text-muted" style={{ marginLeft: 'auto' }}>{open ? 'verbergen' : 'instellen'}</span>
      </button>

      {open && (
        <div className="mt-3 pt-3" style={{ borderTop: '1px solid var(--border)' }}>
          {!gekoppeld ? (
            <>
              <p className="text-xs text-muted" style={{ lineHeight: 1.6, marginBottom: 10 }}>
                Koppel je Google Agenda en je afspraken staan ook op je telefoon. ReachConnect maakt
                daarvoor een aparte agenda aan met de naam &quot;ReachConnect afspraken&quot; en kan
                alleen bij die agenda, niet bij je privé-afspraken. Andersom ziet ReachConnect alleen
                wanneer je bezet bent, zonder te zien waarmee, zodat bellers er niets overheen plannen.
              </p>
              <button type="button" onClick={koppel} disabled={bezig} className="btn btn-primary btn-sm" style={{ fontWeight: 800 }}>
                <Link2 size={14} /> {bezig ? 'Bezig...' : 'Koppel Google Agenda'}
              </button>
            </>
          ) : (
            <>
              {accounts.map(account => (
                <div
                  key={account.id}
                  className="p-2 mb-2"
                  style={{ border: '1px solid var(--border)', borderRadius: 8 }}
                >
                  <div className="flex items-center gap-2 mb-2" style={{ flexWrap: 'wrap' }}>
                    <span className="text-sm font-bold text-body" style={{ wordBreak: 'break-all' }}>
                      {account.google_email || 'Google-account'}
                    </span>
                    {account.is_hoofd && (
                      <span
                        className="text-xs font-semibold"
                        style={{ color: 'var(--primary)', border: '1px solid var(--primary)', borderRadius: 999, padding: '1px 8px' }}
                      >
                        Afspraken komen hier
                      </span>
                    )}
                  </div>

                  {account.opnieuw_koppelen ? (
                    <div
                      className="text-xs p-2 mb-2"
                      style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 8, color: 'var(--danger)', lineHeight: 1.5 }}
                    >
                      <strong>De koppeling met dit account is verlopen.</strong>{' '}
                      {account.is_hoofd
                        ? 'Je afspraken gaan nu niet naar Google en je bezette tijd wordt niet opgehaald.'
                        : 'Je bezette tijd uit dit account wordt niet opgehaald.'}{' '}
                      Klik op Opnieuw koppelen en kies bij Google dit account.
                      <div className="mt-2">
                        <button type="button" onClick={koppel} disabled={bezig} className="btn btn-primary btn-sm" style={{ fontWeight: 800 }}>
                          <Link2 size={14} /> {bezig ? 'Bezig...' : 'Opnieuw koppelen'}
                        </button>
                      </div>
                    </div>
                  ) : account.last_error && (
                    <div
                      className="text-xs p-2 mb-2"
                      style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 8, color: 'var(--danger)' }}
                    >
                      {account.last_error}
                    </div>
                  )}

                  {account.is_hoofd && (
                    <label className="flex items-start gap-2 mb-2" style={{ cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={!!account.push_enabled}
                        disabled={bezig}
                        onChange={e => zetInstelling(account, 'push', e.target.checked)}
                        style={{ marginTop: 3 }}
                      />
                      <span className="text-xs text-body">
                        <strong>Afspraken in deze Google Agenda zetten</strong>
                        <br />
                        <span className="text-muted">Laatste keer: {geleden(account.last_push_at)}</span>
                      </span>
                    </label>
                  )}

                  <label className="flex items-start gap-2 mb-2" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={!!account.busy_import_enabled}
                      disabled={bezig}
                      onChange={e => zetInstelling(account, 'busy', e.target.checked)}
                      style={{ marginTop: 3 }}
                    />
                    <span className="text-xs text-body">
                      <strong>Bezette tijd uit deze Google Agenda blokkeren</strong>
                      <br />
                      <span className="text-muted">
                        Wordt elk kwartier opgehaald. Laatste keer: {geleden(account.last_busy_sync_at)}
                      </span>
                    </span>
                  </label>

                  <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                    {!account.is_hoofd && !account.opnieuw_koppelen && (
                      <button
                        type="button"
                        onClick={() => maakHoofd(account)}
                        disabled={bezig}
                        className={`btn btn-sm ${isBevestig('hoofd', account.id) ? 'btn-primary' : 'btn-outline'}`}
                      >
                        {isBevestig('hoofd', account.id)
                          ? <><Check size={13} /> Klik nogmaals om te wisselen</>
                          : <><ArrowRightLeft size={13} /> Afspraken hierheen</>}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => ontkoppel(account)}
                      disabled={bezig}
                      className="btn btn-sm"
                      style={{
                        background: isBevestig('los', account.id) ? 'var(--danger)' : 'transparent',
                        color: isBevestig('los', account.id) ? '#fff' : 'var(--danger)',
                        border: '1px solid var(--danger)',
                        fontWeight: 700,
                      }}
                    >
                      {isBevestig('los', account.id)
                        ? <><Check size={13} /> Klik nogmaals om te ontkoppelen</>
                        : <><Unlink size={13} /> Ontkoppelen</>}
                    </button>
                  </div>
                </div>
              ))}

              <div className="flex items-center gap-2 mt-3" style={{ flexWrap: 'wrap' }}>
                {accounts.length < MAX_ACCOUNTS && (
                  <button type="button" onClick={koppel} disabled={bezig} className="btn btn-primary btn-sm" style={{ fontWeight: 800 }}>
                    <Plus size={14} /> {bezig ? 'Bezig...' : 'Nog een Google-account koppelen'}
                  </button>
                )}
                <button type="button" onClick={haalAccounts} disabled={bezig} className="btn btn-outline btn-sm">
                  <RefreshCw size={13} /> Status verversen
                </button>
              </div>
              <p className="text-xs text-muted mt-2" style={{ lineHeight: 1.5 }}>
                Je afspraken komen in 1 Google-account{hoofd?.google_email ? ` (${hoofd.google_email})` : ''}.
                Uit elk gekoppeld account haalt ReachConnect alleen op wanneer je bezet bent, zodat
                bellers daar niets overheen plannen. Bij ontkoppelen trekt ReachConnect de toegang
                tot dat account in.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
