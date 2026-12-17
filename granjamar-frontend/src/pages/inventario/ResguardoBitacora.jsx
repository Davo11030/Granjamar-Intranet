import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import AgregarBoton from '../../components/AgregarBoton'
import Buscador from '../../components/Buscador'
import Paginacion from '../../components/Paginacion'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import usePaginacion from '../../hooks/usePaginacion'
import { getBitacoraResguardo, getFormatoResguardo, cancelarMovimientoResguardo } from '../../api/resguardo'
import { avisar } from '../../utils/avisoCarga'
import { diaLocal, fechaHoy, formatearFecha, formatearFechaHora } from '../../utils/fecha'
import {
  COLUMNAS_BITACORA,
  COLUMNAS_COMPRA,
  descargarSolicitudExcel,
  descargarSolicitudPdf,
  renglonesDe,
} from '../../utils/solicitudCitas'

const kg = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const cantidad = (n) => (n == null ? '—' : Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 }))
const fechaDia = (dia) => (dia ? dia.split('-').reverse().join('/') : '—')

const TIPOS = (empresa) => [
  { valor: '', texto: 'Todos' },
  { valor: 'Salida', texto: `Salidas a Conpaq` },
  { valor: 'Entrada', texto: `Entradas a ${empresa}` },
  { valor: 'Compra', texto: 'Compras de producto' },
]
const ETIQUETA = { Salida: 'Salida a Conpaq', Entrada: 'Entrada', Compra: 'Compra' }
const CLASE = {
  Salida: 'bg-amber-100 text-amber-700',
  Entrada: 'bg-blue-100 text-blue-700',
  Compra: 'bg-green-100 text-green-700',
}

// Bitácora de una empresa de resguardo (BBR): todas las salidas a Conpaq, entradas y compras de producto, con sus datos
// de cita y transporte. Cada movimiento se descarga en el formato de "Solicitud de citas" y la bitácora completa (con
// los filtros que estén puestos) en PDF o Excel con ese mismo formato.
// proveedor: solo las compras que se le hicieron a un proveedor (sea o no de resguardo).
export default function ResguardoBitacora({ proveedor = false }) {
  const { IdEmpresa } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const { puede } = useAuth()
  const nuevo = location.state?.nuevo ?? null

  const [datos, setDatos] = useState(null)
  const [formato, setFormato] = useState({ cliente: '', autoriza: '' })
  const [cargando, setCargando] = useState(true)
  const [filtros, setFiltros] = useState({ desde: '', hasta: '', tipo: proveedor ? 'Compra' : '' })
  const [busqueda, setBusqueda] = useState('')
  const [verCancelados, setVerCancelados] = useState(false)
  const [detalle, setDetalle] = useState(null)
  const [cancelar, setCancelar] = useState(null)
  const [cancelando, setCancelando] = useState(false)
  const [exportando, setExportando] = useState('')

  const rangoInvalido = filtros.desde && filtros.hasta && filtros.desde > filtros.hasta
  const cargar = () => {
    if (rangoInvalido) return
    setCargando(true)
    const params = Object.fromEntries(Object.entries(filtros).filter(([, v]) => v))
    getBitacoraResguardo(IdEmpresa, params)
      .then((r) => setDatos(r.data))
      .catch(avisar('No se pudo cargar la bitácora'))
      .finally(() => setCargando(false))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [IdEmpresa, filtros.desde, filtros.hasta, filtros.tipo])
  useEffect(() => {
    getFormatoResguardo().then((r) => setFormato(r.data || {})).catch(() => {})
  }, [])

  const empresa = datos?.empresa || (proveedor ? 'proveedor' : 'resguardo')
  const movimientos = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return (datos?.movimientos || []).filter((m) => {
      if (!verCancelados && !m.activo) return false
      if (!q) return true
      const texto = [
        m.id, m.registro, m.usuario, m.compania, m.chofer, m.transporte, m.placasCaja, m.placasTracto, m.factura,
        m.observaciones, ...(m.detalles || []).flatMap((d) => [d.codigoProducto, d.descripcion, d.lote]),
      ]
        .filter((x) => x != null)
        .join(' ')
        .toLowerCase()
      return texto.includes(q)
    })
  }, [datos, busqueda, verCancelados])
  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(movimientos, 20)
  // Kilos por tipo (sin cancelados): salidas, entradas y compras no se suman entre sí.
  const kilosPorTipo = useMemo(() => {
    const t = {}
    for (const m of movimientos)
      if (m.activo) t[m.tipo] = (t[m.tipo] || 0) + m.detalles.reduce((a, d) => a + Number(d.kilos || 0), 0)
    return t
  }, [movimientos])
  const movNuevo = nuevo != null ? (datos?.movimientos || []).find((m) => m.id === nuevo) : null

  // ── Descargas ──
  const infoDe = (m) => ({
    titulo: m.tipo === 'Compra' ? 'NOTA DE COMPRA' : 'SOLICITUD DE CITAS',
    cliente: formato.cliente,
    autoriza: m.autoriza || formato.autoriza,
    fecha: diaLocal(m.fechaRegistro),
    observaciones: [
      m.id != null ? `Folio ${m.id}` : `Registro ${m.registro}`,
      m.factura ? `Factura ${m.factura}` : null,
      m.activo ? null : 'CANCELADO',
      m.observaciones,
    ]
      .filter(Boolean)
      .join(' · '),
    columnas: m.tipo === 'Compra' ? COLUMNAS_COMPRA : [],
  })
  const nombreDe = (m) =>
    `${m.tipo === 'Compra' ? 'Nota de compra' : 'Solicitud de citas'} ${empresa} folio ${m.id ?? `R-${m.registro}`}`

  const descargarUno = async (m, tipo) => {
    setExportando(`${tipo}-${m.id ?? m.registro}`)
    try {
      const filas = renglonesDe([m])
      const archivo =
        tipo === 'pdf'
          ? await descargarSolicitudPdf(filas, infoDe(m), nombreDe(m))
          : await descargarSolicitudExcel(filas, infoDe(m), nombreDe(m))
      toast.exito(`Se descargó ${archivo}`)
    } catch {
      toast.error('No se pudo generar el documento')
    } finally {
      setExportando('')
    }
  }

  const descargarBitacora = async (tipo) => {
    if (movimientos.length === 0) return toast.advertencia('No hay movimientos con esos filtros')
    setExportando(tipo)
    try {
      // Del más viejo al más reciente, como se llena una bitácora.
      const filas = renglonesDe([...movimientos].reverse())
      const rango =
        filtros.desde || filtros.hasta
          ? `${filtros.desde ? fechaDia(filtros.desde) : 'inicio'} al ${filtros.hasta ? fechaDia(filtros.hasta) : fechaDia(fechaHoy())}`
          : ''
      const tipoTexto = TIPOS(empresa).find((t) => t.valor === filtros.tipo)?.texto
      const info = {
        titulo: proveedor ? `COMPRAS A ${empresa.toUpperCase()}` : `BITÁCORA DE CITAS ${empresa.toUpperCase()}`,
        cliente: formato.cliente,
        autoriza: formato.autoriza,
        fecha: fechaHoy(),
        observaciones: [filtros.tipo ? tipoTexto : null, rango ? `Del ${rango}` : null, busqueda ? `Búsqueda: ${busqueda}` : null]
          .filter(Boolean)
          .join(' · '),
        columnas: COLUMNAS_BITACORA,
        hoja: 'BITACORA',
      }
      const nombre = `Bitacora ${empresa}${filtros.tipo ? ` ${tipoTexto}` : ''}${rango ? ` ${rango.replaceAll('/', '-')}` : ''}`
      const archivo =
        tipo === 'pdf' ? await descargarSolicitudPdf(filas, info, nombre) : await descargarSolicitudExcel(filas, info, nombre)
      toast.exito(`Se descargó ${archivo}`)
    } catch {
      toast.error('No se pudo generar la bitácora')
    } finally {
      setExportando('')
    }
  }

  const confirmarCancelacion = async () => {
    setCancelando(true)
    try {
      await cancelarMovimientoResguardo(cancelar.id)
      toast.exito(`Folio ${cancelar.id} cancelado`)
      setCancelar(null)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo cancelar')
    } finally {
      setCancelando(false)
    }
  }
  const puedeCancelar = (m) =>
    m.id != null && m.activo && (m.tipo === 'Compra' ? puede('compras', 'eliminar') : puede('inventario', 'editar'))

  const kilosDe = (m) => m.detalles.reduce((s, d) => s + Number(d.kilos || 0), 0)
  const cajasDe = (m) => (m.detalles.some((d) => d.cajas != null) ? m.detalles.reduce((s, d) => s + Number(d.cajas || 0), 0) : null)

  return (
    <Layout>
      <PageHeader
        titulo={proveedor ? `Compras a ${empresa}` : `Bitácora de ${empresa}`}
        subtitulo={proveedor ? 'Producto que se le ha comprado' : 'Salidas a Conpaq, entradas y compras de producto'}
      />
      <div className="px-6 md:px-10">
        {proveedor && datos && (
          <div className="mb-4 flex justify-end">
            {!datos.esProveedor ? (
              <span className="text-sm text-gray-500">Ya no es proveedor: solo se conserva su historial.</span>
            ) : (
              puede('compras', 'crear') && (
                <AgregarBoton onClick={() => navigate(`/inventario/proveedores/${IdEmpresa}/compra`)}>Compra</AgregarBoton>
              )
            )}
          </div>
        )}
        {movNuevo && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-teal/30 bg-teal/5 px-4 py-3 text-sm">
            <span>
              Se registró el <b>folio {movNuevo.id}</b> ({ETIQUETA[movNuevo.tipo]}). Descarga su{' '}
              {movNuevo.tipo === 'Compra' ? 'nota de compra' : 'solicitud de citas'}:
            </span>
            <button className="gm-pill py-1" onClick={() => descargarUno(movNuevo, 'pdf')} disabled={!!exportando}>
              PDF
            </button>
            <button className="gm-pill py-1" onClick={() => descargarUno(movNuevo, 'excel')} disabled={!!exportando}>
              Excel
            </button>
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-sm font-semibold text-teal">
            Del
            <input
              type="date"
              className="gm-input mt-1 w-40"
              value={filtros.desde}
              onChange={(e) => {
                setFiltros({ ...filtros, desde: e.target.value })
                setPagina(1)
              }}
            />
          </label>
          <label className="flex flex-col text-sm font-semibold text-teal">
            Al
            <input
              type="date"
              className="gm-input mt-1 w-40"
              value={filtros.hasta}
              onChange={(e) => {
                setFiltros({ ...filtros, hasta: e.target.value })
                setPagina(1)
              }}
            />
          </label>
          {!proveedor && <label className="flex flex-col text-sm font-semibold text-teal">
            Tipo
            <select
              className="gm-input mt-1 w-52"
              value={filtros.tipo}
              onChange={(e) => {
                setFiltros({ ...filtros, tipo: e.target.value })
                setPagina(1)
              }}
            >
              {TIPOS(empresa).map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.texto}
                </option>
              ))}
            </select>
          </label>}
          <Buscador
            valor={busqueda}
            onChange={(v) => {
              setBusqueda(v)
              setPagina(1)
            }}
            placeholder="Folio, producto, lote, chofer…"
            className="w-64 max-w-full"
          />
          <label className="flex items-center gap-2 pb-2 text-sm text-gray-600">
            <input type="checkbox" checked={verCancelados} onChange={(e) => setVerCancelados(e.target.checked)} />
            Ver cancelados
          </label>
          <div className="ml-auto flex items-center gap-2 pb-1">
            {['Salida', 'Entrada', 'Compra'].filter((t) => kilosPorTipo[t]).map((t) => (
              <span key={t} className="mr-2 text-sm font-semibold text-teal">
                {t === 'Salida' ? 'Salidas' : t === 'Entrada' ? 'Entradas' : 'Compras'}: {kg(kilosPorTipo[t])} kg
              </span>
            ))}
            <button className="gm-pill py-1.5" onClick={() => descargarBitacora('pdf')} disabled={!!exportando || cargando}>
              {exportando === 'pdf' ? 'Generando…' : 'PDF'}
            </button>
            <button className="gm-pill py-1.5" onClick={() => descargarBitacora('excel')} disabled={!!exportando || cargando}>
              {exportando === 'excel' ? 'Generando…' : 'Excel'}
            </button>
          </div>
        </div>
        {rangoInvalido && <p className="gm-error mb-3">La fecha "Del" no puede ser después de "Al".</p>}

        {cargando && !datos ? (
          <Cargando />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th>Folio</th>
                    <th>Fecha</th>
                    <th>Tipo</th>
                    <th>Cita</th>
                    <th>Productos</th>
                    <th className="text-right">Cajas</th>
                    <th className="text-right">Kg</th>
                    <th>Transporte</th>
                    <th>Usuario</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((m) => {
                    const clave = m.id ?? `r${m.registro}`
                    return (
                      <tr key={clave} className={`${!m.activo ? 'opacity-60' : ''} ${m.id === nuevo ? 'bg-teal/5' : ''}`}>
                        <td className="font-semibold">
                          {m.id ?? <span className="text-gray-400" title="Registrado antes de la bitácora">R-{m.registro}</span>}
                        </td>
                        <td className="whitespace-nowrap text-sm">{formatearFecha(m.fechaRegistro)}</td>
                        <td>
                          <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${CLASE[m.tipo]}`}>
                            {ETIQUETA[m.tipo]}
                          </span>
                          {!m.activo && <span className="ml-1 text-xs font-semibold text-cancelar">Cancelado</span>}
                        </td>
                        <td className="whitespace-nowrap text-sm">
                          {m.fechaRequerida ? fechaDia(m.fechaRequerida) : '—'}
                          {m.horaCita ? ` ${m.horaCita}` : ''}
                        </td>
                        <td className="text-sm">
                          {m.detalles.slice(0, 3).map((d, i) => (
                            <div key={i} className="whitespace-nowrap">
                              <b>{d.codigoProducto}</b> <span className="text-gray-500">lote {d.lote}</span> · {kg(d.kilos)} kg
                            </div>
                          ))}
                          {m.detalles.length > 3 && <div className="text-xs text-gray-400">y {m.detalles.length - 3} más…</div>}
                        </td>
                        <td className="text-right text-sm">{cantidad(cajasDe(m))}</td>
                        <td className="text-right font-semibold">{kg(kilosDe(m))}</td>
                        <td className="text-sm">
                          {[m.compania || m.transporte, m.chofer].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="text-sm">{m.usuario || '—'}</td>
                        <td>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <button className="gm-pill py-1 text-xs" onClick={() => setDetalle(m)}>
                              Ver
                            </button>
                            <button className="gm-pill py-1 text-xs" onClick={() => descargarUno(m, 'pdf')} disabled={!!exportando}>
                              PDF
                            </button>
                            <button className="gm-pill py-1 text-xs" onClick={() => descargarUno(m, 'excel')} disabled={!!exportando}>
                              Excel
                            </button>
                            {puedeCancelar(m) && (
                              <button className="gm-pill py-1 text-xs text-red-600" onClick={() => setCancelar(m)}>
                                Cancelar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {movimientos.length === 0 && (
                    <tr>
                      <td colSpan={10} className="!py-12 text-center text-gray-400">
                        Sin movimientos {filtros.desde || filtros.hasta || (filtros.tipo && !proveedor) || busqueda ? 'con esos filtros' : 'registrados'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Paginacion total={total} porPagina={porPagina} paginaActual={pagina} onCambiar={setPagina} />
          </>
        )}

        <div className="mt-8">
          <button className="gm-btn-guardar" onClick={() => navigate(proveedor ? '/inventario/proveedores' : `/inventario/resguardo/${IdEmpresa}`)}>
            ← Regresar a {proveedor ? 'Proveedores' : empresa}
          </button>
        </div>
      </div>

      <Modal
        abierto={!!detalle}
        onCerrar={() => setDetalle(null)}
        ancho="max-w-4xl"
        titulo={detalle ? `${ETIQUETA[detalle.tipo]} — folio ${detalle.id ?? `R-${detalle.registro}`}` : ''}
      >
        {detalle && (
          <>
            {detalle.legado && (
              <p className="mb-3 text-sm text-gray-500">
                Se registró antes de la bitácora: no tiene datos de cita ni de transporte.
              </p>
            )}
            <div className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {[
                ['Registrado', `${formatearFechaHora(detalle.fechaRegistro)} — ${detalle.usuario || ''}`],
                ['Fecha requerida', `${fechaDia(detalle.fechaRequerida)}${detalle.horaCita ? ` ${detalle.horaCita}` : ''}`],
                ['Autoriza', detalle.autoriza],
                [detalle.tipo === 'Entrada' ? `Bodega de ${empresa}` : 'Bodega de Conpaq', detalle.bodegaDestino],
                ['Compañía', detalle.compania],
                ['Placas caja', detalle.placasCaja],
                ['Placas tracto', detalle.placasTracto],
                ['Chofer', detalle.chofer],
                ['Transporte', detalle.transporte],
                ...(detalle.tipo === 'Compra' ? [['Factura', detalle.factura]] : []),
                ...(!detalle.activo
                  ? [['Cancelado', `${formatearFechaHora(detalle.fechaCancelacion)} — ${detalle.canceladoPor || ''}`]]
                  : []),
              ].map(([t, v]) => (
                <div key={t}>
                  <span className="block text-xs text-gray-400">{t}</span>
                  {v || '—'}
                </div>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="gm-tabla-grid w-full">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Descripción</th>
                    <th>Lote</th>
                    {detalle.tipo !== 'Compra' && <th>Sale de</th>}
                    <th>Cajas x tarima</th>
                    <th>Tarimas</th>
                    <th>Cajas</th>
                    <th>Kg</th>
                    <th>Almacenaje</th>
                    {detalle.tipo === 'Compra' && <th>Precio x kg</th>}
                  </tr>
                </thead>
                <tbody>
                  {detalle.detalles.map((d, i) => (
                    <tr key={i}>
                      <td className="text-sm font-semibold">{d.codigoProducto}</td>
                      <td className="text-sm">{d.descripcion}</td>
                      <td className="whitespace-nowrap text-sm">{d.lote}</td>
                      {detalle.tipo !== 'Compra' && <td className="text-sm">{d.bodegaOrigen || '—'}</td>}
                      <td className="text-sm">{cantidad(d.cajasPorTarima)}</td>
                      <td className="text-sm">{cantidad(d.tarimas)}</td>
                      <td className="text-sm">{cantidad(d.cajas)}</td>
                      <td className="text-sm font-semibold">{kg(d.kilos)}</td>
                      <td className="text-sm">{d.almacenaje || '—'}</td>
                      {detalle.tipo === 'Compra' && (
                        <td className="text-sm">
                          {d.precioKilo != null
                            ? Number(d.precioKilo).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
                            : '—'}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detalle.observaciones && (
              <p className="mt-3 whitespace-pre-line text-sm">
                <span className="block text-xs text-gray-400">Observaciones</span>
                {detalle.observaciones}
              </p>
            )}
          </>
        )}
        <div className="mt-6 flex justify-end gap-3">
          {detalle && (
            <>
              <button className="gm-pill" onClick={() => descargarUno(detalle, 'pdf')} disabled={!!exportando}>
                PDF
              </button>
              <button className="gm-pill" onClick={() => descargarUno(detalle, 'excel')} disabled={!!exportando}>
                Excel
              </button>
            </>
          )}
          <button className="gm-btn-guardar" onClick={() => setDetalle(null)}>
            Cerrar
          </button>
        </div>
      </Modal>

      <Modal abierto={!!cancelar} onCerrar={() => !cancelando && setCancelar(null)} titulo="" ancho="max-w-md">
        <p className="text-center text-lg">¿Deseas cancelar el folio</p>
        <p className="mb-2 text-center text-xl font-bold text-marca">
          {cancelar?.id} ({cancelar && ETIQUETA[cancelar.tipo]})?
        </p>
        <p className="mb-6 text-center text-sm text-gray-500">
          {cancelar?.tipo === 'Compra'
            ? 'Sus kilos salen de Conpaq y su entrada se cancela. Solo se puede si ese producto no se ha vendido, embarcado ni usado.'
            : cancelar?.tipo === 'Salida'
              ? `Los kilos regresan de Conpaq a ${empresa} y su entrada en Conpaq se cancela. Solo se puede si siguen en la bodega de Conpaq.`
              : `Los kilos regresan de ${empresa} a Conpaq. Solo se puede si siguen en la bodega de ${empresa}.`}{' '}
          Queda en la bitácora como cancelado. No se puede deshacer.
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
    </Layout>
  )
}
