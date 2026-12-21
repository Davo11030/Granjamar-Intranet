import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import AgregarBoton from '../../components/AgregarBoton'
import BuscadorProducto from '../../components/BuscadorProducto'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import Paginacion from '../../components/Paginacion'
import usePaginacion from '../../hooks/usePaginacion'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getProductos } from '../../api/inventario'
import { getEmpresas, getDirecciones } from '../../api/destinos'
import { getIngresosRendimientos, crearIngresoRendimientos, cancelarIngresoRendimientos } from '../../api/rendimientos'
import { avisar } from '../../utils/avisoCarga'
import { formatearFechaHora } from '../../utils/fecha'
import { esEmpresaInterna } from '../../utils/ubicaciones'
import { nombreProducto } from '../../utils/producto'

const kg = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 3 })
let contador = 0
const FILA = () => ({ key: ++contador, codigo: '', lote: '', kilos: '', caducidad: '' })

// Ingresos a voluntad al inventario de Rendimientos: no dependen de un reporte de producción y el lote se escribe a mano.
export default function IngresoRendimientos() {
  const navigate = useNavigate()
  const toast = useToast()
  const { puede } = useAuth()
  const puedeCrear = puede('produccion', 'crear')

  const [productos, setProductos] = useState([])
  const [bodegas, setBodegas] = useState([])
  const [idDireccion, setIdDireccion] = useState('')
  const [observaciones, setObservaciones] = useState('')
  const [filas, setFilas] = useState(() => [FILA()])
  const [guardando, setGuardando] = useState(false)
  const [ingresos, setIngresos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(false)
  const [cancelar, setCancelar] = useState(null)

  const cargar = () =>
    getIngresosRendimientos()
      .then((r) => {
        setIngresos(r.data || [])
        setErrorCarga(false)
      })
      .catch(avisar('No se pudieron cargar los ingresos', () => setErrorCarga(true)))
      .finally(() => setCargando(false))

  useEffect(() => {
    cargar()
    getProductos().then((r) => setProductos(r.data || [])).catch(avisar('No se pudieron cargar los productos'))
    Promise.all([getEmpresas(), getDirecciones()])
      .then(([emps, dirs]) => {
        const propias = (dirs.data || []).filter((d) => esEmpresaInterna(emps.data, d.idEmpresa))
        setBodegas(propias)
        // Bodega propuesta: si solo hay una, o la de Ensenada.
        const propuesta = propias.length === 1 ? propias[0] : propias.find((d) => /ensenada/i.test(d.municipio || ''))
        if (propuesta) setIdDireccion(String(propuesta.id))
      })
      .catch(avisar('No se pudieron cargar las bodegas'))
  }, [])

  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(ingresos, 20)
  const setFila = (key, cambio) => setFilas((p) => p.map((f) => (f.key === key ? { ...f, ...cambio } : f)))
  const totalKilos = filas.reduce((s, f) => s + Number(f.kilos || 0), 0)

  const guardar = async () => {
    const validas = filas.filter((f) => f.codigo || f.lote.trim() || f.kilos !== '')
    if (validas.length === 0) return toast.advertencia('Agrega al menos un producto')
    for (const [i, f] of validas.entries()) {
      if (!f.codigo) return toast.advertencia(`Renglón ${i + 1}: elige el producto`)
      if (!f.lote.trim()) return toast.advertencia(`Renglón ${i + 1}: escribe el lote`)
      if (!(Number(f.kilos) > 0)) return toast.advertencia(`Renglón ${i + 1}: escribe los kilos`)
    }
    if (!idDireccion) return toast.advertencia('Elige la bodega a la que entra')
    setGuardando(true)
    try {
      const { data } = await crearIngresoRendimientos({
        idDireccion: Number(idDireccion),
        observaciones: observaciones.trim() || null,
        detalles: validas.map((f) => ({
          codigoProducto: f.codigo,
          lote: f.lote.trim(),
          kilos: Number(f.kilos),
          caducidad: f.caducidad || null,
        })),
      })
      toast.exito(`Ingreso #${data.id} registrado: ${kg(totalKilos)} kg a Rendimientos`)
      setFilas([FILA()])
      setObservaciones('')
      setPagina(1)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo registrar el ingreso')
    } finally {
      setGuardando(false)
    }
  }

  const confirmarCancelacion = async () => {
    setGuardando(true)
    try {
      await cancelarIngresoRendimientos(cancelar.id)
      toast.exito(`Ingreso #${cancelar.id} cancelado`)
      setCancelar(null)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo cancelar el ingreso')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Layout>
      <PageHeader titulo="Ingreso a Rendimientos" subtitulo="Entradas a mano, sin reporte de producción" />
      <div className="px-6 md:px-10">
        <div className="mb-4 flex justify-end">
          {puede('inventario', 'ver') && (
            <button className="gm-pill" onClick={() => navigate('/inventario/rendimientos')}>
              Ver inventario de Rendimientos
            </button>
          )}
        </div>

        {puedeCrear && (
          <>
            <div className="mb-5 grid max-w-4xl grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-teal">
                Bodega *
                <select className="gm-input mt-1" value={idDireccion} onChange={(e) => setIdDireccion(e.target.value)}>
                  <option value="">Selecciona…</option>
                  {bodegas.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.direccion} {d.municipio ? `— ${d.municipio}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-semibold text-teal">
                Observaciones
                <input className="gm-input mt-1" maxLength={500} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="gm-tabla-grid !overflow-visible">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Descripción</th>
                    <th>Lote</th>
                    <th>Kilos</th>
                    <th>Caducidad</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f) => {
                    const p = productos.find((x) => x.codigo === f.codigo)
                    return (
                      <tr key={f.key}>
                        <td>
                          <BuscadorProducto
                            className="w-full min-w-28 bg-transparent text-sm outline-none"
                            productos={productos}
                            value={f.codigo}
                            onChange={(codigo) => setFila(f.key, { codigo })}
                          />
                        </td>
                        <td className="min-w-40 text-sm">{p ? nombreProducto(p) : '—'}</td>
                        <td>
                          <input
                            className="w-36 bg-transparent text-sm outline-none"
                            placeholder="Escribe el lote"
                            aria-label="Lote"
                            maxLength={100}
                            value={f.lote}
                            onChange={(e) => setFila(f.key, { lote: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            aria-label="Kilos"
                            className="w-28 bg-transparent text-right text-sm font-semibold outline-none"
                            value={f.kilos}
                            onChange={(e) => setFila(f.key, { kilos: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type="date"
                            aria-label="Caducidad"
                            className="bg-transparent text-sm outline-none"
                            value={f.caducidad}
                            onChange={(e) => setFila(f.key, { caducidad: e.target.value })}
                          />
                        </td>
                        <td>
                          <button
                            className="text-xl text-cancelar"
                            aria-label="Quitar renglón"
                            onClick={() => setFilas((x) => (x.length === 1 ? [FILA()] : x.filter((y) => y.key !== f.key)))}
                          >
                            −
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 mb-10 flex flex-wrap items-center gap-6">
              <AgregarBoton onClick={() => setFilas((p) => [...p, FILA()])}>Producto</AgregarBoton>
              <span className="ml-auto text-lg font-bold text-teal">
                Total <span className="text-black">{kg(totalKilos)} kg</span>
              </span>
              <button className="gm-btn-guardar" onClick={guardar} disabled={guardando}>
                {guardando ? 'Guardando…' : 'Registrar ingreso'}
              </button>
            </div>
          </>
        )}

        <h2 className="mb-3 text-xl font-bold text-marca">Ingresos registrados</h2>
        {cargando ? (
          <Cargando />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Fecha</th>
                    <th>Productos</th>
                    <th className="text-right">Kg</th>
                    <th>Bodega</th>
                    <th>Observaciones</th>
                    <th>Usuario</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((m) => (
                    <tr key={m.id}>
                      <td className="font-semibold">{m.id}</td>
                      <td className="text-sm">{formatearFechaHora(m.fechaRegistro)}</td>
                      <td className="text-sm">
                        {m.detalles.map((d, i) => (
                          <div key={i}>
                            <b>{d.codigoProducto}</b> <span className="text-gray-500">lote {d.lote}</span> · {kg(d.kilos)} kg
                          </div>
                        ))}
                      </td>
                      <td className="text-right font-semibold">{kg(m.detalles.reduce((s, d) => s + Number(d.kilos), 0))}</td>
                      <td className="text-sm">{m.bodega || '—'}</td>
                      <td className="text-sm">{m.observaciones || '—'}</td>
                      <td className="text-sm">{m.usuario || '—'}</td>
                      <td className="text-right">
                        {puede('produccion', 'eliminar') && (
                          <button className="gm-pill py-1 text-xs text-red-600" onClick={() => setCancelar(m)}>
                            Cancelar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {ingresos.length === 0 && (
                    <tr>
                      <td colSpan={8} className="!py-12 text-center text-gray-400">
                        {errorCarga ? 'No se pudo cargar la información. Recarga la página para intentar de nuevo.' : 'Sin ingresos registrados'}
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

      <Modal abierto={!!cancelar} onCerrar={() => !guardando && setCancelar(null)} ancho="max-w-md" titulo={cancelar ? `Cancelar ingreso #${cancelar.id}` : ''}>
        <p className="text-sm text-gray-600">
          Sus kilos salen de Rendimientos. Solo se puede si ninguno de sus lotes se ha vendido, embarcado ni usado. No se puede
          deshacer; queda registrado en Movimientos.
        </p>
        <div className="mt-8 flex justify-between">
          <button className="gm-btn-guardar" onClick={() => setCancelar(null)} disabled={guardando}>
            Regresar
          </button>
          <button className="gm-btn-cancelar" onClick={confirmarCancelacion} disabled={guardando}>
            {guardando ? 'Cancelando…' : 'Sí, cancelar'}
          </button>
        </div>
      </Modal>
    </Layout>
  )
}
