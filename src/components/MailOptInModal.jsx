import { useState } from 'react'
import { motion } from 'framer-motion'
import { X, MailCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'

// v175: opt-in voor de mail. De beller legt vast dat de klant aan de telefoon
// zei dat mailen mag. RPC lead_opt_in_mail zet dan een KOPIE van de lead in de
// maillijst van het project (lead_lists.soort = 'mail'). De lead zelf blijft in
// de bellijst staan en de beller boekt het gesprek daarna gewoon af.
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i

export default function MailOptInModal({ lead, defaults, onClose, onKlaar }) {
  const [email, setEmail] = useState((defaults?.email || '').trim())
  const [contact, setContact] = useState((defaults?.contactpersoon || '').trim())
  const [onderwerp, setOnderwerp] = useState('')
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState('')
  const emailOk = EMAIL_RE.test(email.trim())

  async function bewaar() {
    if (bezig || !emailOk) return
    setBezig(true)
    setFout('')
    const { data, error } = await supabase.rpc('lead_opt_in_mail', {
      p_lead: lead.id, p_email: email.trim(), p_contact: contact.trim() || null, p_onderwerp: onderwerp.trim() || null,
    })
    if (error) {
      setFout(error.message || 'Opslaan mislukt')
      setBezig(false)
      return
    }
    onKlaar({ ...(data || {}), email: email.trim().toLowerCase() })
  }

  const inputStyle = { width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text-primary)', fontSize: '16px' }
  const labelStyle = { display: 'block', color: 'var(--text-muted)', marginBottom: '6px', fontSize: '0.85rem' }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '24px', width: '100%', maxWidth: '440px', padding: '28px', position: 'relative', maxHeight: 'calc(100vh - 40px)', overflowY: 'auto' }}>
        <button onClick={onClose} disabled={bezig} aria-label="Sluiten" style={{ position: 'absolute', top: '15px', right: '15px', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={24} /></button>
        <h2 style={{ color: 'var(--text-primary)', margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '1.2rem' }}>
          <MailCheck size={20} /> OPT-IN VOOR DE MAIL
        </h2>
        <p className="text-muted" style={{ margin: '0 0 18px', fontSize: '0.85rem', lineHeight: 1.5 }}>
          Klik alleen als <strong style={{ color: 'var(--text-primary)' }}>{lead?.name}</strong> zelf zei dat mailen mag. Een kopie van de lead gaat naar de maillijst van dit project. De lead blijft ook in de bellijst.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label style={labelStyle}>E-mailadres (verplicht)</label>
            <input type="email" autoComplete="off" autoFocus value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') bewaar() }} placeholder="info@bedrijf.nl" style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>Contactpersoon</label>
            <input type="text" autoComplete="off" value={contact} onChange={e => setContact(e.target.value)} placeholder="Voornaam" style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>Onderwerp / interesse (optioneel)</label>
            <input type="text" autoComplete="off" maxLength={300} value={onderwerp} onChange={e => setOnderwerp(e.target.value)} placeholder="Bijv. nieuwe website, meer aanvragen, offerte" style={inputStyle} />
          </div>
          {fout && (
            <div style={{ background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid var(--danger)', borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>{fout}</div>
          )}
          <button
            onClick={bewaar}
            disabled={bezig || !emailOk}
            style={{ background: 'var(--accent)', color: 'var(--text-on-accent)', padding: '14px', borderRadius: '8px', border: 'none', fontWeight: 800, fontSize: '1rem', cursor: bezig || !emailOk ? 'not-allowed' : 'pointer', opacity: bezig || !emailOk ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}
          >
            <MailCheck size={16} /> {bezig ? 'OPSLAAN...' : 'OPT-IN VASTLEGGEN'}
          </button>
        </div>
      </motion.div>
    </div>
  )
}
