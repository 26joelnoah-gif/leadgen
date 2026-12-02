// v167: losse pagina /klanten voor wie klanten beheert zonder admin te zijn
// (profiles.can_manage_klanten). Admin ziet dezelfde lijst in Admin > Klanten.
import Header from '../components/Header'
import { KlantenOverzicht } from '../components/Klanten'

export default function Klanten() {
  return (
    <>
      <Header />
      <main className="container pb-12" style={{ maxWidth: '1100px' }}>
        <div className="pt-4">
          <KlantenOverzicht />
        </div>
      </main>
    </>
  )
}
