import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import Buscador from '../../components/Buscador'
import Paginacion from '../../components/Paginacion'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import IconoMas from '../../components/IconoMas'
import usePaginacion from '../../hooks/usePaginacion'
import {
  getVentas,
  getVenta,
  getNotaVenta,
  cambiarEstadoVenta,
  eliminarVenta,
  enviarNotaPorCorreo,
  cancelarPagoVenta,
} from '../../api/ventas'
import ModalPagoVenta from '../../components/venta/ModalPagoVenta'
import { formatearFecha, formatearHora, formatearFechaHora, formatearFechaHoraLocal } from '../../utils/fecha'
import { imprimirReporteVentas } from '../../utils/impresionVentas'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { avisar } from '../../utils/avisoCarga'

// Guardado por ahora (no se aplica todavía): para volver a mostrarlo basta ponerlo en true.
const MOSTRAR_ESTADO_RECOLECCION = false // columna "Estado recoleccion"
const MOSTRAR_DETALLES = true // botón "Detalles": abre la venta con lo que se vendió
const MOSTRAR_ESTADO = false // columna "Estado" (Programada / Pendiente entrega / Entregada) y botón "Marcar entregada"
const MOSTRAR_ACCIONES = MOSTRAR_ESTADO || MOSTRAR_DETALLES

const dinero = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`
// Folio de la nota de venta: el número de la venta a 6 dígitos (igual que en el PDF y el correo).
const folio = (id) => String(id ?? '').padStart(6, '0')
// Venta con saldo por cobrar (a crédito o pendiente de pago, o con abonos que no la completan).
const pendienteDePago = (v) => Number(v?.saldo || 0) > 0.005
const ROTULO_FORMA = { Credito: 'Crédito', 'Tarjeta Credito': 'Tarjeta crédito', 'Tarjeta Debito': 'Tarjeta débito', Dolares: 'Dólares' }
const kilos = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 3 })

const estadoClase = (estado = '') => {
  const e = estado.toLowerCase()
  if (e.includes('pend')) return 'bg-[color:var(--color-pendiente-bg)] text-red-700'
  if (e.includes('proceso')) return 'text-amber-600'
  return 'text-green-700'
}

const ESTADO_VENTA_CLASE = {
  Programada: 'bg-blue-100 text-blue-700',
  'Pendiente entrega': 'bg-amber-100 text-amber-700',
  Entregada: 'bg-green-100 text-green-700',
}

export default function Ventas() {
  const [errorCarga, setErrorCarga] = useState(false)
  const navigate = useNavigate()
  const { usuario, puede, puedeAlguno } = useAuth()
  const toast = useToast()
  const [datos, setDatos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [menu, setMenu] = useState(false)
  const [reporte, setReporte] = useState(false)
  const [rango, setRango] = useState({ desde: '', hasta: '' })
  const [detalle, setDetalle] = useState(null) // la venta abierta en "Detalles"
  const [abriendo, setAbriendo] = useState(false)
  const [cancelar, setCancelar] = useState(null) // la venta que se va a cancelar (pide confirmación)
  const [cancelando, setCancelando] = useState(false)
  const [soloPendientes, setSoloPendientes] = useState(false)
  const [pagar, setPagar] = useState(null) // la venta a la que se le registra un pago o abono
  const [quitandoPago, setQuitandoPago] = useState(null)
  const puedeCobrar = puedeAlguno([['ventas', 'crear'], ['ventas', 'editar']])
  const menuRef = useRef(null)

  const cargar = () => {
    getVentas().then((r) => setDatos(r.data)).catch(avisar('No se pudieron cargar las ventas', () => setErrorCarga(true))).finally(() => setCargando(false))
  }

  useEffect(cargar, [])

  const marcarEntregada = async (id) => {
    try {
      await cambiarEstadoVenta(id, { estado: 'Entregada', idUsuario: usuario?.id })
      toast.exito('Venta marcada como entregada')
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo actualizar el estado')
    }
  }

  const verDetalle = async (id) => {
    setAbriendo(true)
    try {
      const { data } = await getVenta(id)
      setDetalle(data)
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo cargar la venta')
    } finally {
      setAbriendo(false)
    }
  }

  // Cancela la venta: sus kilos regresan al inventario y deja de contar en reportes y en el corte de caja.
  const confirmarCancelacion = async () => {
    setCancelando(true)
    try {
      await eliminarVenta(cancelar.id, usuario?.id)
      toast.exito(`Venta #${cancelar.id} cancelada; los kilos regresaron al inventario`)
      setCancelar(null)
      setDetalle(null)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo cancelar la venta')
    } finally {
      setCancelando(false)
    }
  }

  // Después de registrar un pago: se recarga la lista y, si estaba abierto, el detalle de esa venta.
  const pagoRegistrado = () => {
    const id = pagar?.id
    setPagar(null)
    cargar()
    if (detalle && detalle.id === id) verDetalle(id)
  }

  const quitarPago = async (p) => {
    setQuitandoPago(p.id)
    try {
      await cancelarPagoVenta(p.id)
      toast.exito('Pago cancelado: sale del corte de caja')
      cargar()
      verDetalle(detalle.id)
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo cancelar el pago')
    } finally {
      setQuitandoPago(null)
    }
  }

  // Nota de venta formal (PDF tamaño carta). El generador (con jspdf) se carga solo al pedir la nota, no con la lista.
  const [generandoNota, setGenerandoNota] = useState(null)
  const descargarNota = async (id) => {
    setGenerandoNota(id)
    try {
      const [{ data }, { descargarNotaVentaPdf }] = await Promise.all([getNotaVenta(id), import('../../utils/notaVentaPdf')])
      const nombre = await descargarNotaVentaPdf(data)
      toast.exito(`Se descargó ${nombre}`)
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo generar la nota de venta')
    } finally {
      setGenerandoNota(null)
    }
  }

  // Reenviar la nota de venta al correo del cliente (p. ej. después de una corrección o si falló al cerrar la venta).
  const [enviandoCorreo, setEnviandoCorreo] = useState(null)
  const enviarNota = async (id) => {
    setEnviandoCorreo(id)
    try {
      const para = await enviarNotaPorCorreo(id)
      toast.exito(`Nota de venta enviada a ${para}`)
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo enviar la nota por correo')
    } finally {
      setEnviandoCorreo(null)
    }
  }

  const generarReporte = async () => {
    if (!rango.desde || !rango.hasta) return toast.advertencia('Elige la fecha de inicio y la de fin')
    if (rango.desde > rango.hasta) return toast.advertencia('La fecha de inicio no puede ser posterior a la de fin')
    try {
      await imprimirReporteVentas(
        () => getVentas({ desde: rango.desde, hasta: rango.hasta }).then((r) => r.data),
        rango.desde,
        rango.hasta,
      )
      setReporte(false)
    } catch (e) {
      toast.error(e.response?.data?.mensaje || e.message || 'No se pudo generar el reporte')
    }
  }

  useEffect(() => {
    const cerrar = (e) => menuRef.current && !menuRef.current.contains(e.target) && setMenu(false)
    document.addEventListener('mousedown', cerrar)
    return () => document.removeEventListener('mousedown', cerrar)
  }, [])

  // Subtotal de la venta abierta (antes del descuento): la suma de sus renglones; si alguno no trae precio (ventas
  // anteriores), se saca del total y el descuento.
  const subtotalDetalle = !detalle
    ? 0
    : (detalle.detalles || []).length > 0 && (detalle.detalles || []).every((d) => d.importe != null)
      ? detalle.detalles.reduce((acc, d) => acc + Number(d.importe), 0)
      : Number(detalle.total) / (1 - Number(detalle.descuento || 0) / 100)

  // Se busca por nombre de cliente o por folio ("123", "000123" o "#123" encuentran la venta 123).
  const texto = busqueda.trim().toLowerCase()
  const digitos = texto.replace(/\D/g, '')
  const pendientes = datos.filter(pendienteDePago)
  const filtrados = (soloPendientes ? pendientes : datos).filter(
    (d) =>
      (d.cliente || 'Público en general').toLowerCase().includes(texto) ||
      (digitos !== '' && folio(d.id).includes(digitos)),
  )
  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(filtrados, 20)

  return (
    <Layout>
      <PageHeader titulo="Ventas" />

      <div className="px-6 md:px-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <button className="gm-btn-guardar" onClick={() => setReporte(true)}>
              Reporte
            </button>
            {puedeAlguno([['ventas', 'corte'], ['ventas', 'ver']]) && (
              <button className="gm-pill" onClick={() => navigate('/salidas/ventas/corte')}>
                Corte de caja
              </button>
            )}
            {(pendientes.length > 0 || soloPendientes) && (
              <button
                className={`gm-pill ${soloPendientes ? '!bg-orange-500 !text-white' : '!text-orange-700'}`}
                onClick={() => {
                  setSoloPendientes((v) => !v)
                  setPagina(1)
                }}
                title="Ventas a crédito o pendientes con saldo por cobrar"
              >
                {soloPendientes ? 'Ver todas' : `Pendientes de pago (${pendientes.length})`}
              </button>
            )}
          </div>
          <Buscador
            valor={busqueda}
            onChange={(v) => {
              setBusqueda(v)
              setPagina(1)
            }}
            placeholder="Cliente o folio de venta"
            className="w-72 max-w-full"
          />
          <div className="relative" ref={menuRef}>
            {puede('ventas', 'crear') && (
              <button className="gm-agregar" onClick={() => setMenu((v) => !v)}>
                Venta <IconoMas />
              </button>
            )}
            {menu && (
              <div className="absolute right-0 z-20 mt-1 w-40 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                <button
                  className="block w-full px-4 py-2 text-left hover:bg-gray-50"
                  onClick={() => navigate('/salidas/ventas/mostrador')}
                >
                  Mostrador
                </button>
                <button
                  className="block w-full px-4 py-2 text-left hover:bg-gray-50"
                  onClick={() => navigate('/salidas/ventas/mayoreo')}
                >
                  Mayoreo
                </button>
              </div>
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
                    <th aria-hidden="true" className="w-10" />
                    <th>Folio</th>
                    <th>Fecha</th>
                    <th>Hora</th>
                    <th>Nombre cliente</th>
                    <th>Forma de pago</th>
                    <th className="text-right">Total</th>
                    {MOSTRAR_ESTADO_RECOLECCION && <th>Estado recoleccion</th>}
                    {MOSTRAR_ESTADO && <th>Estado</th>}
                    {MOSTRAR_ACCIONES && <th aria-hidden="true" />}
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <button
                          onClick={() => descargarNota(v.id)}
                          disabled={generandoNota === v.id}
                          className="text-gray-400 hover:text-teal disabled:opacity-40"
                          aria-label="Descargar nota de venta (PDF)"
                          title="Nota de venta (PDF carta)"
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                            <path
                              d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinejoin="round"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </td>
                      <td className="font-mono text-sm">{folio(v.id)}</td>
                      <td>{formatearFecha(v.fechaRegistro)}</td>
                      <td>{formatearHora(v.fechaRegistro)}</td>
                      <td>
                        {v.cliente || 'Público en general'}
                        {v.fechaEntrega && (
                          <div className="text-xs font-semibold text-teal-700">Entrega: {formatearFechaHoraLocal(v.fechaEntrega)}</div>
                        )}
                      </td>
                      <td>
                        {ROTULO_FORMA[v.formaPago] || v.formaPago || '—'}
                        {pendienteDePago(v) && (
                          <span
                            className="ml-2 inline-block rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-700"
                            title={Number(v.pagado) > 0 ? `Abonado ${dinero(v.pagado)}` : 'Sin pagos registrados'}
                          >
                            Pendiente de pago · falta {dinero(v.saldo)}
                          </span>
                        )}
                      </td>
                      <td className="text-right font-semibold">
                        {`$${Number(v.total || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`}
                      </td>
                      {MOSTRAR_ESTADO_RECOLECCION && (
                        <td>
                          {v.estadoRecoleccion ? (
                            <span className={`rounded px-3 py-1 text-sm font-medium ${estadoClase(v.estadoRecoleccion)}`}>
                              {v.estadoRecoleccion}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      {MOSTRAR_ESTADO && (
                        <td>
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              ESTADO_VENTA_CLASE[v.estado] || 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {v.estado || '—'}
                          </span>
                        </td>
                      )}
                      {MOSTRAR_ACCIONES && (
                        <td className="text-right whitespace-nowrap">
                          {MOSTRAR_ESTADO && v.estado !== 'Entregada' && puede('ventas', 'editar') && (
                            <button className="gm-pill mr-2" onClick={() => marcarEntregada(v.id)}>
                              Marcar entregada
                            </button>
                          )}
                          {pendienteDePago(v) && puedeCobrar && (
                            <button className="gm-pill mr-2 !text-orange-700" onClick={() => setPagar(v)}>
                              Registrar pago
                            </button>
                          )}
                          {MOSTRAR_DETALLES && (
                            <button className="gm-pill" onClick={() => verDetalle(v.id)} disabled={abriendo}>
                              Detalles
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {filtrados.length === 0 && (
                    <tr>
                      <td colSpan={7 +(MOSTRAR_ESTADO_RECOLECCION ? 1 : 0) + (MOSTRAR_ESTADO ? 1 : 0) + (MOSTRAR_ACCIONES ? 1 : 0)} className="text-center !py-12 text-gray-400">
                        {errorCarga ? 'No se pudo cargar la información. Recarga la página para intentar de nuevo.' : 'Sin ventas registradas'}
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

      <Modal abierto={!!detalle} onCerrar={() => setDetalle(null)} titulo={`Venta #${detalle?.id ?? ''}`} ancho="max-w-2xl">
        {detalle && (
          <>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <div>
                <dt className="text-xs font-semibold text-gray-500">Fecha y hora</dt>
                <dd>{formatearFechaHora(detalle.fechaRegistro)}</dd>
              </div>
              {detalle.fechaEntrega && (
                <div>
                  <dt className="text-xs font-semibold text-gray-500">Entrega</dt>
                  <dd className="font-semibold">{formatearFechaHoraLocal(detalle.fechaEntrega)}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs font-semibold text-gray-500">Registró</dt>
                <dd>{detalle.usuario || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-gray-500">Cliente</dt>
                <dd>{detalle.cliente || 'Público en general'}</dd>
                {detalle.correoCliente && <dd className="text-xs text-gray-400">{detalle.correoCliente}</dd>}
              </div>
              <div>
                <dt className="text-xs font-semibold text-gray-500">Forma de pago</dt>
                <dd>
                  {ROTULO_FORMA[detalle.formaPago] || detalle.formaPago || '—'}
                  {detalle.formaPago === 'Dolares' && detalle.tipoCambio && (
                    <span className="text-xs text-gray-500"> (T.C. {Number(detalle.tipoCambio).toFixed(4)})</span>
                  )}
                </dd>
              </div>
              {detalle.lugarEntrega && (
                <div>
                  <dt className="text-xs font-semibold text-gray-500">Lugar de entrega</dt>
                  <dd>{detalle.lugarEntrega}</dd>
                </div>
              )}
              {detalle.efectivoRecibido != null && Number(detalle.efectivoRecibido) > 0 && (
                <>
                  <div>
                    <dt className="text-xs font-semibold text-gray-500">Efectivo recibido</dt>
                    <dd>{dinero(detalle.efectivoRecibido)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-gray-500">Cambio</dt>
                    <dd>{dinero(Math.max(0, Number(detalle.efectivoRecibido) - Number(detalle.total)))}</dd>
                  </div>
                </>
              )}
            </dl>

            <div className="mt-5 max-h-72 overflow-auto rounded-xl border border-gray-100">
              <table className="gm-tabla">
                <thead className="sticky top-0">
                  <tr>
                    <th>Codigo</th>
                    <th>Descripcion</th>
                    <th>Lote</th>
                    <th className="text-right">Kilos</th>
                    <th className="text-right">Precio x kilo</th>
                    <th className="text-right">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {(detalle.detalles || []).map((d) => (
                    <tr key={d.id}>
                      <td className="font-mono text-sm">{d.producto || '—'}</td>
                      <td>{d.descripcion || '—'}</td>
                      <td className="font-mono text-sm">{d.lote || '—'}</td>
                      <td className="text-right">{kilos(d.kilos)}</td>
                      <td className="text-right">{d.precioKilo != null ? dinero(d.precioKilo) : '—'}</td>
                      <td className="text-right font-semibold">{d.importe != null ? dinero(d.importe) : '—'}</td>
                    </tr>
                  ))}
                  {(detalle.detalles || []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="!py-8 text-center text-gray-400">
                        Esta venta no tiene productos registrados
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-end justify-between gap-4 text-sm">
              <span className="text-gray-500">
                Total de kilos: <strong className="text-gray-800">{kilos((detalle.detalles || []).reduce((acc, d) => acc + Number(d.kilos || 0), 0))}</strong>
              </span>
              <div className="text-right">
                {Number(detalle.descuento) > 0 && (
                  <>
                    <p className="text-gray-500">
                      Subtotal: <strong className="text-gray-800">{dinero(subtotalDetalle)}</strong>
                    </p>
                    <p className="text-gray-500">
                      Descuento {Number(detalle.descuento)}%:{' '}
                      <strong className="text-red-600">−{dinero(subtotalDetalle - Number(detalle.total))}</strong>
                    </p>
                  </>
                )}
                <p className="text-lg font-bold text-teal">Total: {dinero(detalle.total)}</p>
              </div>
            </div>

            {/* Cobros de la venta: lo que entró al corte de caja y lo que falta. */}
            <div className="mt-5 rounded-xl border border-gray-100 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-marca">Pagos</p>
                {pendienteDePago(detalle) ? (
                  <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-700">
                    Pendiente de pago · falta {dinero(detalle.saldo)}
                  </span>
                ) : (
                  <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">Pagada</span>
                )}
              </div>
              {(detalle.pagos || []).length === 0 ? (
                <p className="text-sm text-gray-400">Sin pagos registrados.</p>
              ) : (
                <table className="w-full text-sm">
                  <tbody>
                    {detalle.pagos.map((p) => (
                      <tr key={p.id} className="border-t border-gray-100 first:border-0">
                        <td className="py-1.5">{formatearFechaHora(p.fecha)}</td>
                        <td>
                          {ROTULO_FORMA[p.formaPago] || p.formaPago}
                          {p.montoDolares != null && (
                            <span className="text-xs text-gray-500">
                              {' '}
                              (US${Number(p.montoDolares).toLocaleString('es-MX', { minimumFractionDigits: 2 })} × {Number(p.tipoCambio).toFixed(2)})
                            </span>
                          )}
                          {p.deContado && <span className="text-xs text-gray-400"> · de contado</span>}
                        </td>
                        <td className="text-xs text-gray-500">{p.usuario}</td>
                        <td className="text-right font-semibold">{dinero(p.monto)}</td>
                        <td className="w-24 text-right">
                          {!p.deContado && puede('ventas', 'editar') && (
                            <button
                              className="text-xs font-semibold text-cancelar hover:underline disabled:opacity-40"
                              onClick={() => quitarPago(p)}
                              disabled={quitandoPago === p.id}
                            >
                              {quitandoPago === p.id ? 'Cancelando…' : 'Cancelar'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {pendienteDePago(detalle) && puedeCobrar && (
                <button className="gm-pill mt-3 !text-orange-700" onClick={() => setPagar(detalle)}>
                  Registrar pago o abono
                </button>
              )}
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                {puede('ventas', 'eliminar') && (
                  <button className="gm-pill text-red-600" onClick={() => setCancelar(detalle)}>
                    Cancelar venta
                  </button>
                )}
                {puede('ventas', 'editar') && (
                  <button className="gm-pill" onClick={() => navigate(`/salidas/ventas/${detalle.id}/editar`)}>
                    Corregir
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button className="gm-pill" onClick={() => descargarNota(detalle.id)} disabled={generandoNota === detalle.id}>
                  {generandoNota === detalle.id ? 'Generando…' : 'Nota de venta (PDF)'}
                </button>
                {detalle.correoCliente && (
                  <button
                    className="gm-pill"
                    onClick={() => enviarNota(detalle.id)}
                    disabled={enviandoCorreo === detalle.id}
                    title={`Enviar la nota a ${detalle.correoCliente}`}
                  >
                    {enviandoCorreo === detalle.id ? 'Enviando…' : 'Enviar por correo'}
                  </button>
                )}
                <button className="gm-btn-cancelar" onClick={() => setDetalle(null)}>
                  Cerrar
                </button>
              </div>
            </div>
          </>
        )}
      </Modal>

      <Modal abierto={!!cancelar} onCerrar={() => !cancelando && setCancelar(null)} titulo="" ancho="max-w-sm">
        <p className="text-center text-lg">¿Deseas cancelar la venta #{cancelar?.id} de</p>
        <p className="mb-1 text-center text-xl font-bold text-marca">{cancelar?.cliente || 'Público en general'}?</p>
        <p className="mb-4 text-center text-sm text-gray-500">
          {cancelar && `${formatearFechaHora(cancelar.fechaRegistro)} · ${dinero(cancelar.total)}`}
        </p>
        <p className="mb-6 text-center text-sm text-gray-400">
          Los{' '}
          {kilos((cancelar?.detalles || []).reduce((acc, d) => acc + Number(d.kilos || 0), 0))} kg regresan al inventario
          y la venta deja de contar en los reportes y en el corte de caja. No se puede deshacer.
        </p>
        <div className="flex justify-center gap-4">
          <button className="gm-btn-guardar whitespace-nowrap !px-6" onClick={() => setCancelar(null)} disabled={cancelando}>
            Regresar
          </button>
          <button className="gm-btn-cancelar whitespace-nowrap !px-6" onClick={confirmarCancelacion} disabled={cancelando}>
            {cancelando ? 'Cancelando…' : 'Sí, cancelar'}
          </button>
        </div>
      </Modal>

      <ModalPagoVenta venta={pagar} onCerrar={() => setPagar(null)} onRegistrado={pagoRegistrado} />

      <Modal abierto={reporte} onCerrar={() => setReporte(false)} titulo="Reporte de ventas" ancho="max-w-md">
        <div className="space-y-4">
          <label className="block">
            <span className="text-sm font-semibold text-gray-700">Fecha inicio</span>
            <input
              type="date"
              className="gm-input mt-1"
              value={rango.desde}
              onChange={(e) => setRango({ ...rango, desde: e.target.value })}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-gray-700">Fecha fin</span>
            <input
              type="date"
              className="gm-input mt-1"
              value={rango.hasta}
              onChange={(e) => setRango({ ...rango, hasta: e.target.value })}
            />
          </label>
        </div>
        <div className="mt-8 flex justify-end gap-4">
          <button className="gm-btn-cancelar" onClick={() => setReporte(false)}>
            Cancelar
          </button>
          <button className="gm-btn-guardar" onClick={generarReporte}>
            Generar
          </button>
        </div>
      </Modal>
    </Layout>
  )
}
