// v186: pagina Belvloer. /belvloer of /belvloer/<project>. Met ?venster=1 is
// het een los, smal venster zonder menu (naast het belscherm of op een tweede
// scherm). Welke projecten je ziet bepaalt de database (mijn_belvloer_projecten):
// admin = alle projecten met een belvloer, manager en beller = hun eigen projecten.
import { useEffect } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Users } from 'lucide-react'
import '../styles/belvloer.css'
import { useAuth } from '../context/AuthContext'
import Header from '../components/Header'
import LoadingSpinner from '../components/LoadingSpinner'
import Belvloer from '../components/belvloer/Belvloer'
import { useBelvloerProjecten } from '../hooks/useBelvloer'
import { gekozenProject, kiesProject } from '../lib/belvloer'

export default function BelvloerPagina() {
  const { campaignId } = useParams()
  const [zoek] = useSearchParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const venster = zoek.get('venster') === '1'
  const { projecten, laden } = useBelvloerProjecten()

  const gekozen = projecten.find(p => p.id === campaignId)
    || projecten.find(p => p.id === gekozenProject())
    || projecten[0] || null

  useEffect(() => { if (gekozen?.id) kiesProject(gekozen.id) }, [gekozen?.id])
  useEffect(() => { if (venster && gekozen) document.title = `Belvloer ${gekozen.naam}` }, [venster, gekozen])

  const leeg = (
    <div className="card" style={{ padding: 18, maxWidth: 560 }}>
      <div style={{ fontWeight: 800, marginBottom: 4 }}>Er staat nog geen belvloer aan</div>
      <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
        {profile?.role === 'admin'
          ? 'Zet de belvloer aan per project: Projecten > instellingen van het project > Belvloer.'
          : 'De belvloer staat nog niet aan voor jouw projecten. Vraag het aan je manager.'}
      </div>
    </div>
  )

  if (venster) {
    return (
      <div className="bv-venster">
        {laden ? <LoadingSpinner /> : gekozen ? <Belvloer key={gekozen.id} campaignId={gekozen.id} toonLosVenster={false} /> : leeg}
      </div>
    )
  }

  return (
    <>
      <Header />
      <main className="container pb-12" style={{ maxWidth: '1100px' }}>
        <div className="flex justify-between items-center mb-4 pt-4" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <h1 className="page-title flex items-center gap-2" style={{ margin: 0 }}>
            <Users size={26} className="text-primary" /> Belvloer
          </h1>
          {projecten.length > 1 && (
            <select className="form-dark text-xs" value={gekozen?.id || ''} onChange={e => navigate(`/belvloer/${e.target.value}`)} aria-label="Kies een project">
              {projecten.map(p => <option key={p.id} value={p.id}>{p.naam}</option>)}
            </select>
          )}
        </div>
        {laden ? <LoadingSpinner /> : gekozen ? (
          <div className="bv-pagina"><Belvloer key={gekozen.id} campaignId={gekozen.id} /></div>
        ) : leeg}
      </main>
    </>
  )
}
