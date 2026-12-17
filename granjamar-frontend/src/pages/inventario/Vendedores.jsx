import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import Cargando from '../../components/Cargando'
import { useAuth } from '../../context/AuthContext'
import { getVendedores } from '../../api/resguardo'
import { avisar } from '../../utils/avisoCarga'

// Empresas a las que se les compra producto (casilla "Es vendedor" en Admin → Empresas). La que deja de ser vendedor
// sigue aquí si tiene compras, solo para consultar su historial.
export default function Vendedores() {
  const navigate = useNavigate()
  const { puede } = useAuth()
  const [vendedores, setVendedores] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(false)

  useEffect(() => {
    getVendedores()
      .then((r) => setVendedores(r.data || []))
      .catch(avisar('No se pudieron cargar los vendedores', () => setErrorCarga(true)))
      .finally(() => setCargando(false))
  }, [])

  return (
    <Layout>
      <PageHeader titulo="Vendedores" subtitulo="Compras de producto que entran directo a Conpaq" />
      <div className="px-6 md:px-10">
        {cargando ? (
          <Cargando />
        ) : (
          <div className="overflow-x-auto">
            <table className="gm-tabla">
              <thead>
                <tr>
                  <th className="italic">Empresa</th>
                  <th>Tipo</th>
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {vendedores.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold">
                      {p.nombre}
                      {!p.esVendedor && <span className="ml-2 text-xs font-normal text-gray-500">Ya no es vendedor</span>}
                    </td>
                    <td>{p.tipo || '—'}</td>
                    <td className="whitespace-nowrap text-right">
                      <button className="gm-pill" onClick={() => navigate(`/inventario/vendedores/${p.id}`)}>
                        Historial de compras
                      </button>
                      {p.esVendedor && puede('compras', 'crear') && (
                        <button className="gm-pill ml-2" onClick={() => navigate(`/inventario/vendedores/${p.id}/compra`)}>
                          Comprar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {vendedores.length === 0 && (
                  <tr>
                    <td colSpan={3} className="!py-12 text-center text-gray-400">
                      {errorCarga
                        ? 'No se pudo cargar la información. Recarga la página para intentar de nuevo.'
                        : 'Ninguna empresa está marcada como vendedor. Se marca en Admin → Empresas.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  )
}
