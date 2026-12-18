import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import Layout from '../../components/Layout'
import { useAuth } from '../../context/AuthContext'
import PageHeader from '../../components/PageHeader'
import Buscador from '../../components/Buscador'
import Paginacion from '../../components/Paginacion'
import Cargando from '../../components/Cargando'
import AgregarBoton from '../../components/AgregarBoton'
import usePaginacion from '../../hooks/usePaginacion'
import { getUbicacionesPorEmpresa, getProductos } from '../../api/inventario'
import { getEmpresas } from '../../api/destinos'
import { avisar } from '../../utils/avisoCarga'
import { nombreProducto } from '../../utils/producto'

const kg = (n) =>
  Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money = (n) =>
  n == null ? '—' : `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`

export default function InventarioResguardo() {
  const { puede } = useAuth()
  const { IdEmpresa, idEmpresa } = useParams()
  const empresaId = IdEmpresa || idEmpresa
  const navigate = useNavigate()

  const [datos, setDatos] = useState([])
  const [empresa, setEmpresa] = useState(null)
  const [productos, setProductos] = useState({})
  const [cargando, setCargando] = useState(true)
  const [busqueda, setBusqueda] = useState('')

  const cargar = () => {
    setCargando(true)
    Promise.all([getUbicacionesPorEmpresa(empresaId), getEmpresas(), getProductos()])
      .then(([ubs, emps, prods]) => {
        setDatos(ubs.data)
        setEmpresa(emps.data.find((e) => String(e.id) === String(empresaId)))
        setProductos(Object.fromEntries((prods.data || []).map((p) => [p.codigo, p])))
      })
      .catch(avisar('No se pudo cargar el inventario de resguardo'))
      .finally(() => setCargando(false))
  }
  useEffect(cargar, [empresaId])

  // Un solo renglón por producto (suma de todos sus lotes y bodegas): el detalle por lote
  // vive en el Historial del producto.
  const enriquecidos = useMemo(() => {
    const mapa = new Map()
    for (const d of datos) {
      const kilos = Number(d.cantidadKilos || 0)
      const previo = mapa.get(d.codigoProducto)
      if (previo) previo.cantidadKilos += kilos
      else mapa.set(d.codigoProducto, { codigoProducto: d.codigoProducto, cantidadKilos: kilos, lotes: [] })
      mapa.get(d.codigoProducto).lotes.push(d.lote)
    }
    return [...mapa.values()].map((d) => {
      const p = productos[d.codigoProducto] || {}
      const pesoCaja = Number(p.pesoCaja) || 0
      const costoU = Number(p.precioKilo) || 0
      return {
        ...d,
        descripcion: nombreProducto(p, d.codigoProducto),
        cajas: pesoCaja > 0 ? Math.round(d.cantidadKilos / pesoCaja) : null,
        costoUnitario: costoU || null,
        valorTotal: costoU ? costoU * d.cantidadKilos : null,
      }
    })
  }, [datos, productos])

  const filtrados = enriquecidos.filter((d) => {
    const q = busqueda.toLowerCase()
    return (
      d.codigoProducto?.toLowerCase().includes(q) ||
      d.descripcion?.toLowerCase().includes(q) ||
      d.lotes.some((l) => l?.toLowerCase().includes(q))
    )
  })

  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(filtrados, 20)
  const valorTotal = filtrados.reduce((s, d) => s + (d.valorTotal || 0), 0)

  return (
    <Layout>
      <PageHeader
        titulo="Producto resguardado"
        subtitulo={`en ${empresa?.nombre || '…'}`}
      />

      <div className="px-6 md:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <Buscador
              valor={busqueda}
              onChange={(v) => {
                setBusqueda(v)
                setPagina(1)
              }}
              placeholder="Ingresa código producto o descripción"
              className="w-80 max-w-full"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-teal">Valor total: {money(valorTotal)}</span>
            <button className="gm-pill" onClick={() => navigate(`/inventario/resguardo/${empresaId}/bitacora`)}>
              Bitácora
            </button>
            {puede('inventario', 'editar') && datos.some((d) => Number(d.cantidadKilos) > 0) && (
              <button className="gm-pill" onClick={() => navigate(`/inventario/resguardo/${empresaId}/salida`)}>
                Salida a Conpaq
              </button>
            )}
            {empresa?.esVendedor && puede('compras', 'crear') && (
              <button className="gm-pill" onClick={() => navigate(`/inventario/resguardo/${empresaId}/compra`)}>
                Compra de producto
              </button>
            )}
            {puede('inventario', 'editar') && (
              <AgregarBoton onClick={() => navigate(`/inventario/resguardo/${empresaId}/entrada`)}>Producto</AgregarBoton>
            )}
          </div>
        </div>

        {cargando ? (
          <Cargando />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th className="italic">Codigo</th>
                    <th>Descripcion</th>
                    <th className="text-right">Existencia KG</th>
                    <th className="text-right">Existencia Caja</th>
                    <th className="text-right" title="Precio por kilo del Kardex">Precio x kg</th>
                    <th className="text-right">Valor total</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((item) => (
                    <tr key={item.codigoProducto}>
                      <td className="font-mono text-sm">{item.codigoProducto}</td>
                      <td>{item.descripcion}</td>
                      <td className="text-right font-semibold">{kg(item.cantidadKilos)}</td>
                      <td className="text-right">{item.cajas ?? '—'}</td>
                      <td className="text-right">{money(item.costoUnitario)}</td>
                      <td className="text-right">{money(item.valorTotal)}</td>
                      <td className="text-right">
                        <button
                          className="gm-pill"
                          onClick={() => navigate(`/inventario/resguardo/${empresaId}/${encodeURIComponent(item.codigoProducto)}`)}
                        >
                          Historial
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filtrados.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center !py-12 text-gray-400">
                        {busqueda
                          ? 'Sin resultados para esa búsqueda'
                          : `Sin producto resguardado en ${empresa?.nombre || 'esta empresa'}. Agrega uno con "Producto".`}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Paginacion total={total} porPagina={porPagina} paginaActual={pagina} onCambiar={setPagina} />
          </>
        )}
      </div>

    </Layout>
  )
}
