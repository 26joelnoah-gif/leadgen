import { useState, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { Zap, Settings, LogOut, Phone, Sun, Moon, HelpCircle, Palette, Layers, Home, Clock, Calendar, Video, Users, BarChart3, LayoutList, UserPlus, MapPin, MoreHorizontal, CalendarDays } from 'lucide-react'
import { supabase } from '../lib/supabase' // v105
import Logo from './Logo'
import NotificationBell from './NotificationBell'
import AccountSettingsModal from './AccountSettingsModal'
import { useToolAccess } from '../hooks/useToolAccess'
import { useLeadBoardAccess } from '../hooks/useLeadBoardAccess'
import { useAccountManagementAccess } from '../hooks/useAccountManagement'
import { useLeadLists } from '../hooks/useLeadLists'
import { useToast } from './Toast'
import { leesSkin, leesGlas, volgendeSkin } from '../lib/design' // v163

// v140: tools die offertes maken; alleen dan staat Offertes in het menu
const OFFERTE_TOOL_KEYS = ['offerte_bestelplatform', 'offerte_verduurzaming', 'offerte_vrij']

// v168: icoon per knop in de telefoonbalk
function BalkIcoon({ path }) {
  const p = path.split('?')[0]
  const q = path.split('?')[1] || ''
  const I = q.includes('agenda') ? Calendar
    : q.includes('plaatsingen') ? MapPin
    : p === '/' ? Home
    : p === '/tba' ? Clock
    : p === '/agenda' ? Calendar
    : p === '/videocalls' ? Video
    : p === '/leads' ? LayoutList
    : p === '/recruitment' ? UserPlus
    : p === '/manager' ? Users
    : p === '/admin/reports' ? BarChart3
    : p === '/roosters' ? CalendarDays
    : LayoutList
  return <I size={20} aria-hidden="true" />
}

export default function Header({ onOpenSettings }) {
  const { user, profile, signOut, sessionCallCount, toggleWorkingMode, startWorkingWithList, isWorking, effectiveRole, setEffectiveRole, updateProfileLocal } = useAuth()
  const designToast = useToast() // v105
  const [skinStand, setSkinStand] = useState(() => (leesSkin() === 'glas' ? leesGlas() : 'uit')) // v163
  const { theme, toggleTheme } = useTheme()
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  // v87: de lijsten die deze medewerker mag bellen, om de knop "Werk" hieronder
  // altijd een lijst te laten kiezen voordat de belmodus opent.
  const { leadLists } = useLeadLists()
  // v35: "Mijn account" (o.a. eigen wachtwoord wijzigen) - overal beschikbaar
  // via het tandwiel, ongeacht of een pagina zelf nog onOpenSettings gebruikt.
  const [showAccount, setShowAccount] = useState(false)
  // v60: tab Tools alleen als er via een project tools aan je hangen (admin altijd)
  const { hasTools, toolKeys } = useToolAccess()
  // v140: Offertes alleen als een project van jou echt een offerte-tool heeft
  const hasOfferteTool = (toolKeys || []).some(k => OFFERTE_TOOL_KEYS.includes(k))
  // v62: tab Leads (gedeelde leadlijst) zodra je minimaal 1 bellijst kunt zien
  const { hasLeadBoard } = useLeadBoardAccess()
  // v68: tab Klanten zodra je in het team van een accountmanagement-project zit
  const { hasAccountManagement } = useAccountManagementAccess()

  const isRealAdmin = profile?.role === 'admin' || user?.email === 'noah.ando1@icloud.com' || profile?.email === 'noah.ando1@icloud.com'
  const activeRole = isRealAdmin ? (effectiveRole || 'admin') : (profile?.role || 'employee')

  const isAdmin = activeRole === 'admin'
  const isAccountmanager = activeRole === 'accountmanager'
  const isManager = activeRole === 'manager'
  const isRecruiter = activeRole === 'recruiter'
  const isBackoffice = activeRole === 'backoffice'
  const isPlanning = activeRole === 'planning'
  const isExtern = activeRole === 'extern'
  const isAanbrenger = activeRole === 'aanbrenger' // v127

  // v87: "Werk" opende voorheen de belmodus zonder ooit een lijst te kiezen
  // (toggleWorkingMode zet workingListId niet), waardoor WorkInterface nooit
  // een lead claimde en meteen "Wachtrij leeg" toonde - leek een lege lead.
  // Dashboard/Recruitment kiezen wel altijd eerst een lijst (startWorkingWithList);
  // deze knop doet dat nu ook, op dezelfde manier als die pagina's.
  function handleWerkClick() {
    if (isWorking) { toggleWorkingMode(); return }
    if (isRecruiter) {
      const recruitmentLists = leadLists.filter(l => l.campaigns?.type === 'recruitment')
      const homeList = recruitmentLists.find(l => l.assigned_to === profile?.id) || recruitmentLists[0]
      if (!homeList) { toast('Geen sollicitatieproject gekoppeld aan je account.', 'error'); return }
      startWorkingWithList(homeList.id)
      return
    }
    const belLists = leadLists.filter(l => l.soort !== 'mail' && l.campaigns?.type !== 'accountmanagement' && l.campaigns?.type !== 'recruitment')
    if (belLists.length === 0) { toast('Geen belproject gekoppeld aan je account.', 'error'); return }
    if (belLists.length === 1) { startWorkingWithList(belLists[0].id); return }
    // Meerdere projecten: net als op het Dashboard laten we daar kiezen
    // i.p.v. zelf te gokken welke lijst bedoeld is.
    navigate('/')
  }

  // v36: recruiter krijgt een eigen, kleine nav - geen sales-dashboard/verdiensten
  // v51: admin kan de Verdiensten-tab per medewerker uitzetten
  // (profiles.can_view_earnings, default true).
  const canViewEarnings = profile?.can_view_earnings !== false
  // v140: Agenda en Mijn afspraken alleen met het vinkje "Agenda tonen"
  // (profiles.can_view_agenda, Admin > Team). Admin altijd.
  const canViewAgenda = isRealAdmin || profile?.can_view_agenda === true
  // v168: menu in vaste groepen per rol (knoppenvoorstel 01-12):
  // Beheer (manager) / Werk / Overzicht / Meer, en voor de echte admin de
  // beheerblokken Mensen / Leads en klanten / Cijfers / Systeem.
  // Zelfde lijst voor de zijbalk (computer) en het Meer-blad (telefoon).
  const L = (path, label, show = true) => (show ? [{ path, label }] : [])
  const offerteEnTools = [...L('/offertes', 'Offertes', hasOfferteTool), ...L('/tools', 'Tools', hasTools)]
  const rolGroepen = isAanbrenger
    ? [{ titel: null, items: L('/aanbrengen', 'Aanbrengen') }]
    : isExtern
    ? [{ titel: null, items: L('/tools', 'Tools') }]
    : isPlanning
    ? [
        { titel: 'Werk', items: L('/roosters', 'Rooster') },
        { titel: 'Meer', inklap: true, items: [...L('/leads', 'Leads', hasLeadBoard), ...L('/tools', 'Tools', hasTools)] },
      ]
    : isRecruiter
    ? [
        { titel: 'Werk', items: [
          ...L('/recruitment', 'Sollicitanten'),
          ...L('/recruitment?view=agenda', 'Agenda'), // v57
          ...L('/recruitment?view=plaatsingen', 'Plaatsingen'), // v153
        ] },
        { titel: 'Overzicht', items: [
          ...L('/recruitment?view=referrals', 'Referrals'), // v58
          ...L('/tba', 'Terugbellen'),
          ...L('/belgeschiedenis', 'Belgeschiedenis'), // v170
          ...L('/roosters', 'Rooster'),
        ] },
        { titel: 'Meer', inklap: true, items: [
          ...L('/recruitment?view=accounts', 'Accounts', profile?.can_create_users === true), // v125
          ...L('/overeenkomsten', 'Verklaringen', profile?.can_send_overeenkomsten === true), // v136
          ...L('/leads', 'Leads', hasLeadBoard),
          ...L('/tools', 'Tools', hasTools),
        ] },
      ]
    : isAccountmanager
    ? [
        { titel: 'Werk', items: [...L('/agenda', 'Agenda'), ...L('/leads', 'Leads'), ...L('/videocalls', 'Videocalls')] }, // v152
        { titel: 'Overzicht', items: [...L('/offertes', 'Offertes', hasOfferteTool), ...L('/roosters', 'Rooster')] }, // v112
        { titel: 'Meer', inklap: true, items: [...L('/tba', 'Terugbellen'), ...L('/belgeschiedenis', 'Belgeschiedenis'), ...L('/tools', 'Tools', hasTools)] },
      ]
    : [
        ...(isManager ? [{ titel: 'Beheer', items: [
          ...L('/manager', 'Mijn projecten'),
          ...L('/admin/reports', 'Rapportage'),
          ...L('/recruitment', 'Sollicitanten'), // v167
          ...L('/admin/payouts', 'Payouts', profile?.can_view_payouts === true), // v167
          ...L('/klanten', 'Klanten', profile?.can_manage_klanten === true), // v167
        ] }] : []),
        { titel: 'Werk', items: [
          ...L('/', 'Vandaag'),
          ...L('/leads', 'Leads', hasLeadBoard), // v62
          ...L('/tba', 'Terugbellen'),
          ...L('/agenda', 'Agenda', canViewAgenda), // v140
          ...L('/videocalls', 'Videocalls', canViewAgenda || isManager), // v152
          ...L('/accountmanagement', 'Accountbeheer', hasAccountManagement), // v68
        ] },
        { titel: 'Overzicht', items: [
          ...L('/belgeschiedenis', 'Belgeschiedenis'), // v170
          ...L('/mijn-afspraken', 'Mijn afspraken', canViewAgenda), // v110
          ...L('/earnings', 'Verdiensten', canViewEarnings), // v51
          ...L('/roosters', 'Rooster'),
        ] },
        { titel: 'Meer', inklap: true, items: [
          ...offerteEnTools, // v59/v60/v112
          ...L('/overeenkomsten', 'Verklaringen', profile?.can_send_overeenkomsten === true), // v136
        ] },
      ]

  // Beheer voor de echte admin, ongeacht de werkmodus (v94-fix).
  // v168c: simpeler - 3 ingeklapte kopjes, max 5 per kopje.
  const beheerMensen = { titel: 'Mensen', inklap: true, items: [
    ...L('/admin?tab=medewerkers', 'Team'),
    ...L('/recruitment', 'Sollicitanten'),
    ...L('/admin?tab=personeel', 'Personeel'),
    ...L('/overeenkomsten', 'Verklaringen'), // v136
    ...L('/admin/payouts', 'Uitbetaling'),
  ] }
  const beheerLeads = { titel: 'Leads en cijfers', inklap: true, items: [
    ...L('/admin?tab=data', 'Projecten'),
    ...L('/admin/management', 'Lead beheer'),
    ...L('/admin?tab=klanten', 'Klanten'),
    ...L('/admin/reports', 'Rapportage'),
    ...L('/belgeschiedenis', 'Belgeschiedenis'), // v170
    ...L('/admin?tab=dashboard', 'Live'),
  ] }
  const beheerOverig = [
    ...L('/admin?tab=verdiensten', 'Tarieven'),
    ...L('/admin?tab=compliance', 'Compliance'),
    ...L('/admin?tab=nieuws', 'Nieuws'),
    ...L('/admin/telemetry', 'Telemetrie'),
    ...L('/admin/fouten', 'Foutlogboek'),
    ...L('/kanban', 'Kanban'),
  ]
  // Admin in werkmodus Admin: alleen Werk open, de rest ingeklapt
  const adminModusGroepen = [
    { titel: 'Werk', items: [...L('/', 'Vandaag'), ...L('/leads', 'Leads', hasLeadBoard), ...L('/agenda', 'Agenda')] },
    beheerMensen,
    beheerLeads,
    { titel: 'Meer', inklap: true, items: [
      ...L('/tba', 'Terugbellen'),
      ...L('/videocalls', 'Videocalls'),
      ...L('/mijn-afspraken', 'Mijn afspraken'),
      ...L('/accountmanagement', 'Accountbeheer', hasAccountManagement),
      ...L('/roosters', 'Rooster'),
      ...L('/offertes', 'Offertes'),
      ...L('/tools', 'Tools'),
      ...beheerOverig,
    ] },
  ]
  // Admin in werkmodus Beller/Accountmanager: menu van die rol + beheer ingeklapt
  const adminGroepen = isRealAdmin
    ? [beheerMensen, beheerLeads, { titel: 'Systeem', inklap: true, items: beheerOverig }]
    : []
  const menuBron = (isRealAdmin && isAdmin) ? adminModusGroepen : [...rolGroepen, ...adminGroepen]

  // Niets dubbel: de eerste plek wint (v103). Lege groepen vallen weg.
  const menuGroepen = (() => {
    const gezien = new Set()
    return menuBron
      .map(g => ({ ...g, items: g.items.filter(i => (gezien.has(i.path) ? false : (gezien.add(i.path), true))) }))
      .filter(g => g.items.length > 0)
  })()
  const navLinks = menuGroepen.flatMap(g => g.items)

  // Links met een query (?view=, ?tab=) zijn alleen actief als die query in de URL
  // staat; de kale variant is dan juist niet actief. /admin zonder tab = Projecten.
  const isActive = (path) => {
    const [p, q] = path.split('?')
    if (location.pathname !== p) return false
    if (q) {
      if (q === 'tab=data' && !location.search.includes('tab=')) return true
      return location.search.includes(q)
    }
    const sibling = navLinks.some(l => l.path.startsWith(`${p}?`) && location.search.includes(l.path.split('?')[1]))
    return !sibling
  }

  // Ingeklapte groepen (Meer, Systeem): open als je er nu iets uit gebruikt,
  // of als je hem zelf openklapte (onthouden in de browser).
  const [openGroepen, setOpenGroepen] = useState(() => {
    try { return JSON.parse(localStorage.getItem('reachconnect-menu-open') || '{}') } catch { return {} }
  })
  const groepOpen = g => !g.inklap || openGroepen[g.titel] || g.items.some(i => isActive(i.path))
  const wisselGroep = titel => setOpenGroepen(prev => {
    const nieuw = { ...prev, [titel]: !prev[titel] }
    try { localStorage.setItem('reachconnect-menu-open', JSON.stringify(nieuw)) } catch { /* privé-modus */ }
    return nieuw
  })

  // v168: telefoon - vaste balk onderin met 3 knoppen + Meer
  const [meerOpen, setMeerOpen] = useState(false)
  useEffect(() => { setMeerOpen(false) }, [location.pathname, location.search])
  const balkItems = (isAanbrenger || isExtern)
    ? navLinks.slice(0, 1)
    : isPlanning ? [{ path: '/roosters', label: 'Rooster' }, ...L('/leads', 'Leads', hasLeadBoard)]
    : isRecruiter ? [{ path: '/recruitment', label: 'Sollicitanten' }, { path: '/recruitment?view=agenda', label: 'Agenda' }, { path: '/recruitment?view=plaatsingen', label: 'Plaatsingen' }]
    : isAccountmanager ? [{ path: '/agenda', label: 'Agenda' }, { path: '/leads', label: 'Leads' }, { path: '/videocalls', label: 'Videocalls' }]
    : isManager ? [{ path: '/', label: 'Vandaag' }, { path: '/manager', label: 'Team' }, { path: '/admin/reports', label: 'Rapportage' }]
    : (isRealAdmin && activeRole === 'admin') ? [{ path: '/', label: 'Vandaag' }, ...L('/leads', 'Leads', hasLeadBoard), { path: '/admin/reports', label: 'Rapportage' }]
    : [{ path: '/', label: 'Vandaag' }, { actie: 'bellen', label: isWorking ? 'Stoppen' : 'Bellen' }, { path: '/tba', label: 'Terugbellen' }]

  // Sidebar-navigatie links (v140: voor iedereen, Beheer-blok alleen voor de
  // echte admin, ongeacht de werkmodus). body-class zorgt dat de
  // paginacontent (elke pagina heeft zijn eigen <main>/wrapper) automatisch
  // opschuift voor de vaste sidebar, zonder dat elke pagina aangepast hoeft.
  // v140: de sidebar links staat er nu voor iedereen, niet alleen voor admin.
  useEffect(() => {
    document.body.classList.add('has-admin-sidebar')
    return () => { document.body.classList.remove('has-admin-sidebar') }
  }, [])

  return (
    <>
    <header className="header">
      <div className="container header-content">
        <div className="header-brand" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <Logo size="medium" />
          
        </div>

        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          {/* v94: Admin Rol-Switcher Pill */}
          {isRealAdmin && (
            <div
              className="role-switcher-pill"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '2px',
                background: 'var(--bg-elevated)',
                border: '1.5px solid var(--primary)',
                boxShadow: '0 0 12px rgba(59, 130, 246, 0.25)',
                borderRadius: '20px',
                padding: '2px 4px',
                flexShrink: 0
              }}
            >
              <button
                type="button"
                onClick={() => { setEffectiveRole('admin'); toast('Werkmodus: Admin', 'info') }}
                style={{
                  background: activeRole === 'admin' ? 'var(--secondary)' : 'transparent',
                  color: activeRole === 'admin' ? '#000' : 'var(--text-muted)',
                  fontWeight: activeRole === 'admin' ? 800 : 600,
                  fontSize: '0.72rem',
                  border: 'none',
                  borderRadius: '16px',
                  padding: '4px 9px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
                title="Admin beheer-interface"
              >
                🛡️ Admin
              </button>
              <button
                type="button"
                onClick={() => { setEffectiveRole('employee'); toast('Werkmodus: Beller', 'info') }}
                style={{
                  background: activeRole === 'employee' ? 'var(--primary)' : 'transparent',
                  color: activeRole === 'employee' ? '#fff' : 'var(--text-muted)',
                  fontWeight: activeRole === 'employee' ? 800 : 600,
                  fontSize: '0.72rem',
                  border: 'none',
                  borderRadius: '16px',
                  padding: '4px 9px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
                title="Beller interface (dialer, dashboard)"
              >
                📞 Beller
              </button>
              <button
                type="button"
                onClick={() => { setEffectiveRole('accountmanager'); toast('Werkmodus: Accountmanager', 'info') }}
                style={{
                  background: activeRole === 'accountmanager' ? '#8B5CF6' : 'transparent',
                  color: activeRole === 'accountmanager' ? '#fff' : 'var(--text-muted)',
                  fontWeight: activeRole === 'accountmanager' ? 800 : 600,
                  fontSize: '0.72rem',
                  border: 'none',
                  borderRadius: '16px',
                  padding: '4px 9px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
                title="Accountmanager interface (leadbord & agenda)"
              >
                💼 AM
              </button>
            </div>
          )}

          {/* v75: meldingen, o.a. als een collega een lead van je overneemt */}
          <NotificationBell />
          {(activeRole === 'employee' || isRecruiter || isBackoffice) && (
            <button
              onClick={handleWerkClick}
              className="btn btn-sm"
              style={{
                background: isWorking ? 'var(--warning-bg)' : 'var(--accent)',
                color: isWorking ? 'var(--warning)' : 'var(--text-on-accent)',
                padding: '8px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontWeight: 600
              }}
            >
              <Phone size={14} /> {isWorking ? 'Stoppen' : 'Werk'}
            </button>
          )}

          {(profile?.role === 'employee' || isBackoffice) && (
            <div className="flex items-center gap-2" style={{ background: 'var(--bg-elevated)', padding: '6px 14px', borderRadius: '20px', border: '1px solid var(--border)', whiteSpace: 'nowrap' }}>
              <Zap size={14} className="text-secondary" />
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {sessionCallCount} <span style={{ opacity: 0.6, fontWeight: 400 }}>calls</span>
              </span>
            </div>
          )}

          {/* v105: admin kan het nieuwe design voor zichzelf aan/uit zetten (DESIGN_UITROL_PLAN fase 0) */}
          {isRealAdmin && (
            <button
              onClick={async () => {
                const nieuw = profile?.ui_design === 'v1' ? 'v2' : 'v1'
                const { error } = await supabase.from('profiles').update({ ui_design: nieuw }).eq('id', profile.id)
                if (error) { designToast(error.message || 'Wisselen mislukt', 'error'); return }
                updateProfileLocal({ ui_design: nieuw })
                designToast(nieuw === 'v2' ? 'Nieuw design staat weer aan' : 'Oud design (alleen voor jou, als noodknop)', 'success')
              }}
              className="btn btn-sm btn-outline"
              style={{ padding: '8px', minWidth: 'auto', ...(profile?.ui_design !== 'v1' ? { color: 'var(--accent)', borderColor: 'var(--accent)' } : {}) }}
              title={profile?.ui_design !== 'v1' ? 'Nieuw design staat aan voor iedereen. Klik om alleen voor jezelf het oude design te zien.' : 'Je ziet het oude design. Klik voor het nieuwe.'}
            >
              <Palette size={16} />
            </button>
          )}

          {/* v164: Glas staat voor iedereen aan; admin wisselt voor zichzelf (deze browser): dicht -> helder -> uit */}
          {isRealAdmin && profile?.ui_design !== 'v1' && (
            <button
              onClick={() => {
                const stand = volgendeSkin()
                setSkinStand(stand)
                designToast(stand === 'uit' ? 'Glas staat uit (alleen voor jou)' : stand === 'dicht' ? 'Glas dicht staat aan (zoals iedereen)' : 'Glas helder staat aan (alleen voor jou)', 'success')
              }}
              className="btn btn-sm btn-outline"
              style={{ padding: '8px', minWidth: 'auto', ...(skinStand !== 'uit' ? { color: 'var(--accent)', borderColor: 'var(--accent)' } : {}) }}
              title={skinStand === 'uit' ? 'Glas staat uit (alleen voor jou). Klik voor Glas dicht.' : skinStand === 'dicht' ? 'Glas dicht (standaard voor iedereen). Klik voor Glas helder.' : 'Glas helder (alleen voor jou). Klik om Glas uit te zetten.'}
              aria-label="Glas-stijl wisselen"
            >
              <Layers size={16} />
            </button>
          )}

          <button
            onClick={toggleTheme}
            className="btn btn-sm btn-outline"
            style={{ padding: '8px', minWidth: 'auto' }}
            title={theme === 'dark' ? 'Lichte weergave' : 'Donkere weergave'}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <button
            onClick={() => window.dispatchEvent(new Event('reachconnect:open-tutorial'))}
            className="btn btn-sm btn-outline"
            style={{ padding: '8px', minWidth: 'auto' }}
            title="Uitleg / tutorial"
          >
            <HelpCircle size={16} />
          </button>

          <button
            onClick={() => (onOpenSettings ? onOpenSettings() : setShowAccount(true))}
            className="btn btn-sm btn-outline"
            style={{ padding: '8px', minWidth: 'auto' }}
            title="Mijn account"
          >
            <Settings size={16} />
          </button>

          <button onClick={signOut} className="btn btn-sm btn-outline" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <LogOut size={16} /> <span className="hide-mobile">Uitloggen</span>
          </button>
        </div>
      </div>

    </header>

    {/* Linker sidebar met alle navigatieknoppen, alleen voor de echte admin.
        Andere rollen behouden de horizontale nav in de header hierboven. */}
    {(
      <aside className="admin-sidebar">
        <div className="admin-sidebar-logo">
          <Logo size="small" />
        </div>
        <nav className="admin-sidebar-nav" aria-label="Menu">
          {menuGroepen.map(g => (
            <div key={g.titel || 'menu'} className="menu-groep">
              {g.titel && (g.inklap ? (
                <button type="button" className="admin-sidebar-label menu-groep-knop" aria-expanded={groepOpen(g)} onClick={() => wisselGroep(g.titel)}>
                  {g.titel} <span aria-hidden="true">{groepOpen(g) ? '▾' : '▸'}</span>
                </button>
              ) : (
                <div className="admin-sidebar-label">{g.titel}</div>
              ))}
              {groepOpen(g) && g.items.map(link => (
                <Link key={link.path} to={link.path} className={isActive(link.path) ? 'active' : ''}>
                  {link.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </aside>
    )}

      {/* v168: telefoon - balk onderin met 3 knoppen + Meer (verborgen tijdens bellen) */}
      {!isWorking && (
        <nav className="onder-balk" aria-label="Menu telefoon">
          {balkItems.map(item => item.actie === 'bellen' ? (
            <button key="bellen" type="button" className="onder-knop is-bellen" onClick={handleWerkClick}>
              <Phone size={20} aria-hidden="true" /><span>{item.label}</span>
            </button>
          ) : (
            <Link key={item.path} to={item.path} className={`onder-knop${isActive(item.path) && !meerOpen ? ' active' : ''}`}>
              <BalkIcoon path={item.path} /><span>{item.label}</span>
            </Link>
          ))}
          <button type="button" className={`onder-knop${meerOpen ? ' active' : ''}`} aria-expanded={meerOpen} onClick={() => setMeerOpen(v => !v)}>
            <MoreHorizontal size={20} aria-hidden="true" /><span>Meer</span>
          </button>
        </nav>
      )}
      {meerOpen && !isWorking && (
        <div className="meer-blad-achter" onClick={() => setMeerOpen(false)}>
          <div className="meer-blad" role="dialog" aria-label="Meer" onClick={e => e.stopPropagation()}>
            <span className="meer-blad-greep" aria-hidden="true" />
            {menuGroepen.map(g => (
              <div key={g.titel || 'menu'} className="meer-groep">
                {g.titel && <div className="meer-groep-titel">{g.titel}</div>}
                {g.items.map(link => (
                  <Link key={link.path} to={link.path} className={`meer-link${isActive(link.path) ? ' active' : ''}`}>
                    {link.label}
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      <AccountSettingsModal isOpen={showAccount} onClose={() => setShowAccount(false)} profile={profile} />
      <style>{`
        .nav a {
          color: var(--text-muted); text-decoration: none; transition: color 0.15s, background 0.15s;
          white-space: nowrap; font-size: 0.85rem; font-weight: 600;
          padding: 8px 12px; border-radius: 8px;
        }
        .nav a:hover { color: var(--text-primary); background: var(--bg-elevated); }
        .nav a.active { color: var(--accent) !important; background: var(--accent-soft); }
        .nav a.active::after { display: none; }
        .nav-divider { width: 1px; align-self: stretch; background: var(--border-strong); margin: 2px 4px; }
        .mobile-menu-btn { display: none !important; }

        /* ===== Admin-sidebar (linkerkant), alleen desktop (>900px) ===== */
        .admin-sidebar { display: none; }
        @media (min-width: 901px) {
          .nav.admin-has-sidebar { display: none !important; }
          body.has-admin-sidebar { padding-left: 220px; }
          .admin-sidebar {
            display: flex;
            flex-direction: column;
            position: fixed;
            top: 0;
            left: 0;
            bottom: 0;
            width: 220px;
            background: var(--bg-surface);
            border-right: 1px solid var(--border);
            z-index: 1001;
            overflow-y: auto;
            padding: 16px 12px 24px;
          }
          .admin-sidebar-logo { padding: 4px 8px 16px; }
          .admin-sidebar-nav { display: flex; flex-direction: column; gap: 2px; }
          .admin-sidebar-nav a {
            color: var(--text-muted); text-decoration: none; font-weight: 600;
            font-size: 0.85rem; padding: 9px 12px; border-radius: 8px;
            transition: color 0.15s, background 0.15s;
          }
          .admin-sidebar-nav a:hover { color: var(--text-primary); background: var(--bg-elevated); }
          .admin-sidebar-nav a.active { color: var(--accent); background: var(--accent-soft); }
          .admin-sidebar-label {
            margin: 14px 12px 4px; font-size: 0.72rem; font-weight: 700;
            text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); opacity: 0.7;
          }
        }

        @media (max-width: 900px) {
          .header-content { flex-direction: column; align-items: stretch; gap: 16px; padding: 12px 0; }
          .header-brand { width: 100%; }
          .mobile-menu-btn { display: block !important; }
          .nav { display: none !important; flex-direction: column; gap: 12px; margin-left: 0 !important; width: 100%; }
          .nav.mobile-open { display: flex !important; }
          .nav a.active::after { display: none; }
          .nav a { padding: 12px 16px; background: var(--bg-elevated); border-radius: 8px; width: 100%; text-align: center; }
          .nav-divider { display: none; }
          .hide-mobile { display: none; } 
          .header-actions { justify-content: space-between; overflow-x: auto; padding-bottom: 8px; }
        }

        /* ===== v168: menugroepen in de zijbalk ===== */
        .menu-groep { display: flex; flex-direction: column; gap: 2px; }
        .menu-groep:first-child .admin-sidebar-label { margin-top: 2px; }
        .menu-groep-knop {
          background: none; border: 0; cursor: pointer; text-align: left;
          display: flex; justify-content: space-between; align-items: center; width: calc(100% - 24px);
          font-family: inherit;
        }
        .menu-groep-knop:hover { color: var(--text-primary); }

        /* ===== v168: telefoon - balk onderin + Meer-blad ===== */
        .onder-balk, .meer-blad-achter { display: none; }
        @media (max-width: 900px) {
          body.has-admin-sidebar { padding-bottom: calc(68px + env(safe-area-inset-bottom, 0px)); }
          .onder-balk {
            display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr);
            position: fixed; left: 0; right: 0; bottom: 0; z-index: 1002;
            padding: 6px 6px calc(6px + env(safe-area-inset-bottom, 0px));
            background: var(--bg-surface); border-top: 1px solid var(--border);
          }
          .onder-knop {
            display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
            min-height: 52px; border-radius: 12px; border: 0; background: none; cursor: pointer;
            color: var(--text-muted); font: 600 0.7rem/1.1 inherit; text-decoration: none; font-family: inherit;
          }
          .onder-knop.active { color: var(--accent); background: var(--accent-soft); }
          .onder-knop.is-bellen { color: var(--text-on-accent); background: var(--accent); }
          .meer-blad-achter {
            display: flex; align-items: flex-end; position: fixed; inset: 0; z-index: 1003;
            background: rgba(0, 0, 0, 0.45);
          }
          .meer-blad {
            width: 100%; max-height: 78vh; overflow-y: auto; box-sizing: border-box;
            padding: 10px 14px calc(84px + env(safe-area-inset-bottom, 0px));
            background: var(--bg-card); border-radius: 20px 20px 0 0; border-top: 1px solid var(--border-strong);
          }
          .meer-blad-greep { display: block; width: 40px; height: 4px; border-radius: 4px; background: var(--border-strong); margin: 0 auto 8px; }
          .meer-groep { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
          .meer-groep-titel { font-size: 0.7rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); margin: 6px 4px 2px; }
          .meer-link {
            display: flex; align-items: center; min-height: 46px; padding: 0 14px; border-radius: 12px;
            background: var(--bg-elevated); color: var(--text-primary); text-decoration: none; font-weight: 500;
          }
          .meer-link.active { color: var(--accent); background: var(--accent-soft); }
        }
      `}</style>
    </>
  )
}
