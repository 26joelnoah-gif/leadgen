import { applyDesign, designVoor, applySkin, skinVoor, glasVoor } from '../lib/design' // v105, v148, v163, v164
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext({})

// Demo users for mock mode
const DEMO_USERS = {
  'employee@demo.nl': { id: '1', email: 'employee@demo.nl', full_name: 'Jan de Vries', role: 'employee', show_appointments_in_earnings: true, show_deals_in_earnings: true },
  'admin@demo.nl': { id: '2', email: 'admin@demo.nl', full_name: 'Maria Admin', role: 'admin', show_appointments_in_earnings: true, show_deals_in_earnings: true }
}


function sanitizeText(str) {
  return String(str || '').replace(/[<>"'&]/g, c => ({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#x27;','&':'&amp;'}[c]))
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isDemoMode, setIsDemoMode] = useState(false)
  const [isWorking, setIsWorking] = useState(false) // Whether global work modal is open
  const [workingListId, setWorkingListId] = useState(null) // Which list they selected
  const [workingLead, setWorkingLead] = useState(null) // For calling a single lead (e.g. from TBA)
  const [sessionCallCount, setSessionCallCount] = useState(0)
  const pingClickCountRef = useRef(0) // v43: klik-teller voor intensiteit/ingelogde-tijd (Admin)

  // v94: rol-switcher voor admin (kan werken als admin, beller of accountmanager)
  const [effectiveRoleState, setEffectiveRoleState] = useState(() => {
    try { return localStorage.getItem('reachconnect-effective-role') || null } catch { return null }
  })
  const [projectRoles, setProjectRoles] = useState(() => {
    try { return JSON.parse(localStorage.getItem('reachconnect-project-roles') || '{}') } catch { return {} }
  })

  // Check if Supabase is configured, otherwise use demo mode
  useEffect(() => {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
    const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

    if (!supabaseUrl || !supabaseKey || supabaseUrl === 'your_supabase_url') {
      // Demo mode - use mock authentication
      setIsDemoMode(true)
      setLoading(false)
      return
    }

    // Real Supabase mode
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      if (session?.user) fetchProfile(session.user.id)
      else setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      if (session?.user) fetchProfile(session.user.id)
      else { setProfile(null); setLoading(false) }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function fetchProfile(userId) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()
      
      if (error) {
        console.error('fetchProfile error:', error.message)
      }
      // v31: inactieve accounts komen er niet in - sessie direct beëindigen
      if (data && data.is_active === false) {
        await supabase.auth.signOut()
        setUser(null)
        setProfile(null)
        return
      }
      setProfile(data || null)
    } catch (err) {
      console.error('fetchProfile catch:', err)
      setProfile(null)
    } finally {
      setLoading(false)
    }
  }

  async function signIn(email, password) {
    // Check for demo mode login
    if (isDemoMode) {
      if (DEMO_USERS[email] && password === 'demo123') {
        const demoUser = DEMO_USERS[email]
        setUser({ id: demoUser.id, email: demoUser.email })
        setProfile(demoUser)
        return { data: { user: demoUser }, error: null }
      }
      throw new Error('Ongeldige demo inloggegevens. Gebruik admin@demo.nl of employee@demo.nl met demo123')
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    // v31: inactief gezette accounts mogen niet meer inloggen
    if (data?.user?.id) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('is_active, payment_status, signup_source')
        .eq('id', data.user.id)
        .single()
      if (prof && prof.is_active === false) {
        await supabase.auth.signOut()
        setUser(null)
        setProfile(null)
        // v88: zelfregistratie-account dat nog op de EUR 50-betaling wacht
        // krijgt een ander bericht dan een door de beheerder inactief gezet account.
        if (prof.signup_source === 'self_service' && prof.payment_status === 'pending') {
          throw new Error('Je account wacht nog op de bevestiging van je eerste maandbetaling van €50. Nog niet betaald? Rond de betaling af via de link die je net kreeg, of neem contact op met de beheerder.')
        }
        throw new Error('Dit account is inactief gezet. Vraag je beheerder om je weer te activeren.')
      }
    }
    return data
  }

  // v94-fix: de rol-switcher (effectiveRole/projectRoles) stond in localStorage
  // zonder ooit gewist te worden, dus een admin die 1x "Beller" of
  // "Accountmanager" had gekozen bleef daar - ook na uitloggen en weer
  // inloggen (of voor een andere admin op hetzelfde apparaat) - in staan.
  // Wissen bij signOut zodat een nieuwe sessie altijd met de echte rol start.
  function clearEffectiveRoleStorage() {
    try {
      localStorage.removeItem('reachconnect-effective-role')
      localStorage.removeItem('reachconnect-project-roles')
    } catch { /* private browsing */ }
    setEffectiveRoleState(null)
    setProjectRoles({})
  }

  async function signOut() {
    if (isDemoMode) {
      setUser(null)
      setProfile(null)
      clearEffectiveRoleStorage()
      return
    }
    await supabase.auth.signOut()
    setUser(null)
    setProfile(null)
    clearEffectiveRoleStorage()
  }

  function toggleWorkingMode(lead = null) {
    setIsWorking(prev => {
      if (prev) {
        setWorkingListId(null)
        setWorkingLead(null)
      } else if (lead) {
        setWorkingLead(lead)
      }
      return !prev
    })
  }

  function startWorkingWithList(listId) {
    setWorkingListId(listId)
    setWorkingLead(null)
    setIsWorking(true)
  }

  async function logCall(leadId, leadName) {
    setSessionCallCount(prev => prev + 1)
    
    if (!isDemoMode && user) {
      await supabase.from('activities').insert({
        user_id: user.id,
        lead_id: leadId,
        action: 'call',
        notes: `Gebeld naar ${sanitizeText(leadName)}`
      })
    }
  }

  // v43: lichte "heartbeat" voor het intensiteit/ingelogde-tijd-overzicht in
  // Admin > Team. Telt clicks lokaal (geen DB-round-trip per klik) en
  // schrijft elke 60s (en bij het verbergen van het tabblad) 1 rij weg met
  // het aantal clicks in dat venster - alleen als er ook echt geklikt is,
  // zodat een vergeten openstaand tabblad de tabel niet vervuilt.
  // Admin bepaalt zelf de drempel ("minimaal X acties per Y minuten") bij
  // het bekijken van het overzicht - hier wordt alleen ruwe data verzameld.
  useEffect(() => {
    if (isDemoMode || !user?.id) return

    const onClick = () => { pingClickCountRef.current += 1 }
    window.addEventListener('click', onClick, true)

    const flushPing = async () => {
      if (document.visibilityState !== 'visible') return
      const count = pingClickCountRef.current
      if (count <= 0) return
      pingClickCountRef.current = 0
      try {
        await supabase.from('activity_pings').insert({
          user_id: user.id,
          organization_id: profile?.organization_id ?? null,
          click_count: count
        })
      } catch (err) {
        console.error('activity_pings insert mislukt:', err)
      }
    }

    const interval = setInterval(flushPing, 60000)
    const onVisibilityChange = () => { if (document.visibilityState === 'hidden') flushPing() }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      window.removeEventListener('click', onClick, true)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      clearInterval(interval)
    }
  }, [isDemoMode, user?.id, profile?.organization_id])

  // v44: optimistische lokale update van het profiel - gebruikt door
  // FeatureAwareness zodra de tutorial gesloten wordt of een "nieuwe functie"
  // gezien is, zodat de melding niet opnieuw verschijnt vóórdat de wijziging
  // via een volgende fetchProfile() binnenkomt.
  function updateProfileLocal(patch) {
    setProfile(prev => (prev ? { ...prev, ...patch } : prev))
  }

  // v105: design-schakelaar volgt het profiel (profiles.ui_design). Geen
  // profiel (uitgelogd) = altijd het huidige design v1.
  useEffect(() => {
    applyDesign(designVoor(profile)) // v148: v2 voor iedereen
    applySkin(skinVoor(profile), glasVoor(profile)) // v164: Glas dicht voor iedereen, admin kan wisselen
  }, [profile?.ui_design, profile?.role])

  // v94: rol-switcher helpers
  const isOwner = user?.email === 'noah.ando1@icloud.com' || profile?.email === 'noah.ando1@icloud.com'
  const isAdmin = profile?.role === 'admin' || isOwner
  const effectiveRole = (isAdmin && effectiveRoleState) ? effectiveRoleState : (profile?.role || 'employee')

  function setEffectiveRole(role) {
    setEffectiveRoleState(role)
    try {
      if (role) localStorage.setItem('reachconnect-effective-role', role)
      else localStorage.removeItem('reachconnect-effective-role')
    } catch { /* private browsing */ }
  }

  function setProjectRole(projectId, role) {
    setProjectRoles(prev => {
      const next = { ...prev, [projectId]: role }
      try { localStorage.setItem('reachconnect-project-roles', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }

  function getProjectRole(projectId) {
    if (projectId && projectRoles[projectId]) return projectRoles[projectId]
    return effectiveRole
  }

  return (
    <AuthContext.Provider value={{ 
      user, profile, loading, signIn, signOut, isDemoMode, 
      isWorking, toggleWorkingMode, startWorkingWithList, workingListId, setWorkingListId, workingLead, setWorkingLead, sessionCallCount, logCall,
      updateProfileLocal,
      effectiveRole,
      setEffectiveRole,
      projectRoles,
      setProjectRole,
      getProjectRole,
      isEffectiveAdmin: effectiveRole === 'admin',
      isEffectiveAccountmanager: effectiveRole === 'accountmanager',
      isEffectiveEmployee: effectiveRole === 'employee',
      isEffectiveManager: effectiveRole === 'manager',
      isEffectiveRecruiter: effectiveRole === 'recruiter'
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)