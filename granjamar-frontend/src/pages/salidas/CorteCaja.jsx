import { Fragment, useEffect, useMemo, useState } from 'react'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getCorteCaja, getConfiguracionCorte, guardarFacturasPago } from '../../api/ventas'
import { getUsuarios, getPerfil } from '../../api/usuarios'
import { getEmpresas, getDirecciones } from '../../api/destinos'
import { idsEmpresaPermitidos } from '../../utils/ubicaciones'
import { fechaHoy } from '../../utils/fecha'
import { avisar } from '../../utils/avisoCarga'
import {
  armarCorte,
  fechaCorta,
  descargarCortePdf,
  descargarCorteExcel,
  imprimirCorte,
} from '../../utils/corteCaja'

const money = (n) => (n == null ? '' : `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`)
const usd = (n) => (n == null ? '' : `US$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`)
const ROTULO_FORMA = { Dolares: 'Dólares', Credito: 'Crédito', 'Tarjeta Credito': 'Tarjeta crédito', 'Tarjeta Debito': 'Tarjeta débito' }
const LINEA_VACIA = { serieFactura: '', factura: '', serieRemision: '', remision: '', importe: '' }

export default function CorteCaja() {
  const { esAdmin, puedeAlguno } = useAuth()
  const toast = useToast()
  const puedeCapturar = puedeAlguno([['ventas', 'corte'], ['ventas', 'editar']])

  // Por default el corte es de hoy; se puede elegir un rango de días (del … al …).
  const [desde, setDesde] = useState(fechaHoy())
  const [hasta, setHasta] = useState(fechaHoy())
  const rangoInvalido = !desde || !hasta || desde > hasta
  const [usuarios, setUsuarios] = useState([])
  const [idUsuario, setIdUsuario] = useState('')
  const [locaciones, setLocaciones] = useState([])
  const [idDireccion, setIdDireccion] = useState('')
  const [misLocaciones, setMisLocaciones] = useState(null) // [{ id, nombre }] del usuario; [] = todas
  const [config, setConfig] = useState({ titulo: 'GRANJAMAR', tipoCambio: 20 })
  const [supervisor, setSupervisor] = useState('')
  const [anticipos, setAnticipos] = useState('')
  const [cobros, setCobros] = useState([])
  const [cargando, setCargando] = useState(true)
  const [recarga, setRecarga] = useState(0)
  const [exportando, setExportando] = useState('')
  // Captura de factura / remisión / CTA de un cobro.
  const [editar, setEditar] = useState(null) // { cobro, cuenta, lineas }
  const [guardando, setGuardando] = useState(false)


  useEffect(() => {
    getConfiguracionCorte()
      .then((r) => setConfig({ titulo: r.data.titulo || 'GRANJAMAR', tipoCambio: r.data.tipoCambio }))
      .catch(() => {})
    getPerfil()
      .then((r) => {
        const mias = r.data.locaciones || []
        setMisLocaciones(mias)
        if (mias.length === 1) setIdDireccion((v) => v || String(mias[0].id))
      })
      .catch(() => setMisLocaciones([]))
    Promise.all([getEmpresas(), getDirecciones()])
      .then(([e, d]) => {
        const internas = idsEmpresaPermitidos(e.data, { interna: true })
        setLocaciones(d.data.filter((x) => internas.has(Number(x.idEmpresa))))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (esAdmin) getUsuarios().then((r) => setUsuarios(r.data)).catch(avisar('No se pudieron cargar los usuarios'))
  }, [esAdmin])

  useEffect(() => {
    if (rangoInvalido) {
      setCobros([])
      setCargando(false)
      return
    }
    setCargando(true)
    const params = { desde, hasta }
    if (idUsuario) params.idUsuario = idUsuario
    if (idDireccion) params.idDireccion = idDireccion
    getCorteCaja(params)
      .then((r) => setCobros(r.data))
      .catch(avisar('No se pudo cargar el corte de caja'))
      .finally(() => setCargando(false))
  }, [desde, hasta, idUsuario, idDireccion, rangoInvalido, recarga])

  const corte = useMemo(() => armarCorte(cobros, anticipos), [cobros, anticipos])

  // Quien tiene locaciones asignadas solo elige entre ellas; sin locaciones (p. ej. el admin) elige cualquiera.
  const opcionesLocacion = misLocaciones?.length
    ? misLocaciones.map((l) => ({ id: l.id, direccion: l.nombre }))
    : locaciones
  const locacionSel = opcionesLocacion.find((l) => String(l.id) === String(idDireccion))
  const sucursal = locacionSel
    ? locacionSel.direccion
    : misLocaciones?.length
      ? misLocaciones.map((l) => l.nombre).join(', ')
      : 'Todas'
  const info = { titulo: config.titulo, sucursal, desde, hasta, supervisor: supervisor.trim(), tipoCambio: config.tipoCambio }
  const fechaTitulo = desde === hasta ? fechaCorta(desde) : `${fechaCorta(desde)} al ${fechaCorta(hasta)}`

  const exportar = async (tipo) => {
    if (descuadrados)
      return toast.advertencia(
        `${descuadrados === 1 ? 'Hay un cobro' : `Hay ${descuadrados} cobros`} cuyos parciales no suman el depósito. Corrígelos antes de sacar el corte.`,
      )
    setExportando(tipo)
    try {
      if (tipo === 'pdf') toast.exito(`Se descargó ${await descargarCortePdf(corte, info)}`)
      else if (tipo === 'excel') toast.exito(`Se descargó ${await descargarCorteExcel(corte, info)}`)
      else await imprimirCorte(corte, info)
    } catch (e) {
      toast.error(e.message || 'No se pudo generar el corte')
    } finally {
      setExportando('')
    }
  }

  const abrirCaptura = (idPago) => {
    const c = cobros.find((x) => x.idPago === idPago)
    if (!c) return
    setEditar({
      cobro: c,
      cuenta: c.cuenta || '',
      lineas: c.facturas?.length
        ? c.facturas.map((f) => ({
            serieFactura: f.serieFactura || '',
            factura: f.factura || '',
            serieRemision: f.serieRemision || '',
            remision: f.remision || '',
            importe: f.importe != null ? String(Number(f.importe)) : '',
          }))
        : [{ ...LINEA_VACIA, serieFactura: c.serieFacturaDefault || '', serieRemision: c.serieRemisionDefault || '' }],
    })
  }

  const setLinea = (i, cambio) =>
    setEditar((e) => ({ ...e, lineas: e.lineas.map((l, k) => (k === i ? { ...l, ...cambio } : l)) }))

  // Lo depositado tiene que cuadrar: con varias facturas cada una lleva su parcial y entre todas suman el depósito.
  const lineasLlenas = editar
    ? editar.lineas.filter((l) => [l.factura, l.remision, l.importe].some((x) => String(x).trim() !== ''))
    : []
  const sumaParciales = lineasLlenas.reduce((s, l) => s + Number(l.importe || 0), 0)
  const faltaParcial = lineasLlenas.length > 1 && lineasLlenas.some((l) => l.importe === '')
  const parcialesDescuadrados =
    !!editar && lineasLlenas.some((l) => l.importe !== '') && Math.abs(sumaParciales - Number(editar.cobro.monto)) > 0.005
  const descuadrados = cobros.filter((c) => c.descuadrado).length

  const guardarCaptura = async () => {
    if (editar.lineas.some((l) => l.importe !== '' && Number(l.importe) < 0))
      return toast.advertencia('El importe parcial no puede ser negativo')
    if (faltaParcial) return toast.advertencia('Con varias facturas, cada una lleva su importe parcial')
    if (parcialesDescuadrados)
      return toast.advertencia(`Los parciales suman ${money(sumaParciales)} y el depósito es ${money(editar.cobro.monto)}: deben cuadrar`)
    setGuardando(true)
    try {
      await guardarFacturasPago(editar.cobro.idPago, {
        cuenta: editar.cuenta.trim() || null,
        facturas: editar.lineas.map((l) => ({
          serieFactura: l.serieFactura.trim() || null,
          factura: l.factura.trim() || null,
          serieRemision: l.serieRemision.trim() || null,
          remision: l.remision.trim() || null,
          importe: l.importe === '' ? null : Number(l.importe),
        })),
      })
      toast.exito('Factura y remisión guardadas')
      setEditar(null)
      setRecarga((n) => n + 1)
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  const filtro = 'mt-1 block rounded border border-gray-300 px-3 py-1.5 text-sm outline-none'

  return (
    <Layout>
      <PageHeader titulo="Corte de caja" />

      <div className="px-6 md:px-10">
        <div className="mb-6 flex flex-wrap items-end gap-4 rounded-xl bg-gray-50 p-4">
          <label className="text-xs text-gray-500">
            Del
            <input
              type="date"
              className={filtro}
              value={desde}
              onChange={(e) => {
                setDesde(e.target.value)
                // Si el inicio queda después del fin, el fin se mueve al mismo día.
                if (e.target.value && hasta && e.target.value > hasta) setHasta(e.target.value)
              }}
            />
          </label>
          <label className="text-xs text-gray-500">
            Al
            <input type="date" className={filtro} value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} />
          </label>
          <button
            className="gm-pill py-1.5"
            onClick={() => {
              setDesde(fechaHoy())
              setHasta(fechaHoy())
            }}
          >
            Hoy
          </button>
          <label className="text-xs text-gray-500">
            Locación
            <select className={filtro} value={idDireccion} onChange={(e) => setIdDireccion(e.target.value)}>
              {opcionesLocacion.length !== 1 && <option value="">{misLocaciones?.length ? 'Todas mis locaciones' : 'Todas'}</option>}
              {opcionesLocacion.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.direccion}
                </option>
              ))}
            </select>
          </label>
          {esAdmin && (
            <label className="text-xs text-gray-500">
              Cajero
              <select className={filtro} value={idUsuario} onChange={(e) => setIdUsuario(e.target.value)}>
                <option value="">Todos</option>
                {usuarios.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="text-xs text-gray-500">
            Supervisor
            <input className={`${filtro} w-44`} value={supervisor} onChange={(e) => setSupervisor(e.target.value)} placeholder="Nombre" />
          </label>
          <label className="text-xs text-gray-500">
            Anticipos anteriores
            <input
              type="number"
              min="0"
              step="any"
              className={`${filtro} w-32 text-right`}
              value={anticipos}
              onChange={(e) => setAnticipos(e.target.value)}
              placeholder="0.00"
            />
          </label>
          <div className="ml-auto flex gap-2">
            <button className="gm-btn-guardar py-1.5" onClick={() => exportar('imprimir')} disabled={!!exportando || rangoInvalido}>
              {exportando === 'imprimir' ? 'Preparando…' : 'Imprimir'}
            </button>
            <button className="gm-pill py-1.5" onClick={() => exportar('pdf')} disabled={!!exportando || rangoInvalido}>
              {exportando === 'pdf' ? 'Generando…' : 'PDF'}
            </button>
            <button className="gm-pill py-1.5" onClick={() => exportar('excel')} disabled={!!exportando || rangoInvalido}>
              {exportando === 'excel' ? 'Generando…' : 'Excel'}
            </button>
          </div>
        </div>

        {rangoInvalido ? (
          <p className="mb-4 text-sm font-semibold text-gray-600">
            Elige un rango válido: la fecha "Del" no puede ser posterior a la fecha "Al".
          </p>
        ) : cargando ? (
          <Cargando />
        ) : (
          <>
            <p className="mb-4 text-sm font-semibold text-gray-600">
              Corte del {fechaTitulo}
              {sucursal && sucursal !== 'Todas' ? ` · ${sucursal}` : ''}
            </p>
            <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
                <p className="text-xs text-gray-400">Cobros</p>
                <p className="text-2xl font-extrabold text-teal">{cobros.length}</p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
                <p className="text-xs text-gray-400">Total general</p>
                <p className="text-2xl font-extrabold text-marca">{money(corte.totales.total)}</p>
              </div>
              <div className="rounded-xl border border-green-100 bg-green-50 p-5 shadow-sm">
                <p className="text-xs text-green-700">Efectivo esperado en caja</p>
                <p className="text-2xl font-extrabold text-green-700">{money(corte.totales.EFE)}</p>
              </div>
            </div>

            {descuadrados > 0 && (
              <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {descuadrados === 1 ? 'Un cobro tiene' : `${descuadrados} cobros tienen`} parciales que ya no suman el depósito (por
                ejemplo, porque se corrigió la venta). Edítalos para que cuadren antes de imprimir el corte.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Cliente</th>
                    <th>Cajero</th>
                    <th>Forma de pago</th>
                    <th>Factura</th>
                    <th>Remisión</th>
                    <th>CTA</th>
                    <th className="text-right">Total</th>
                    {puedeCapturar && <th />}
                  </tr>
                </thead>
                <tbody>
                  {cobros.map((c) => {
                    const facturas = c.facturas || []
                    const varias = facturas.length > 1
                    return (
                      <tr key={c.idPago} className={c.descuadrado ? 'bg-red-50' : ''}>
                        <td className="whitespace-nowrap">{fechaCorta(c.fecha)}</td>
                        <td>
                          {c.cliente}
                          {!c.deContado && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">Abono</span>}
                        </td>
                        <td>{c.usuario || '—'}</td>
                        <td className="whitespace-nowrap">
                          {ROTULO_FORMA[c.formaPago] || c.formaPago}
                          {c.montoDolares != null && <span className="block text-xs text-gray-500">{usd(c.montoDolares)} × {Number(c.tipoCambio || 0).toFixed(2)}</span>}
                        </td>
                        <td className="whitespace-nowrap">
                          {facturas.filter((f) => f.factura).map((f, k) => (
                            <span key={k} className="block">
                              {[f.serieFactura, f.factura].filter(Boolean).join(' ')}
                              {varias && f.importe != null && <span className="ml-1 text-xs text-gray-500">({money(f.importe)})</span>}
                            </span>
                          ))}
                          {!facturas.some((f) => f.factura) && <span className="text-gray-300">—</span>}
                          {c.descuadrado && (
                            <span className="mt-1 block text-xs font-semibold text-red-600">Los parciales no suman el depósito</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">
                          {[...new Set(facturas.filter((f) => f.remision).map((f) => [f.serieRemision, f.remision].filter(Boolean).join(' ')))].map((r) => (
                            <span key={r} className="block">{r}</span>
                          ))}
                          {!facturas.some((f) => f.remision) && <span className="text-gray-300">—</span>}
                        </td>
                        <td>{c.cuenta || <span className="text-gray-300">—</span>}</td>
                        <td className="text-right font-semibold whitespace-nowrap">{money(c.monto)}</td>
                        {puedeCapturar && (
                          <td className="text-right">
                            <button className="gm-pill py-1 text-xs" onClick={() => abrirCaptura(c.idPago)}>
                              {facturas.some((f) => f.factura || f.remision) ? 'Editar' : 'Capturar'}
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                  {cobros.length === 0 && (
                    <tr>
                      <td colSpan={puedeCapturar ? 9 : 8} className="!py-8 text-center text-gray-400">
                        Sin cobros en este rango
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <Modal abierto={!!editar} onCerrar={() => !guardando && setEditar(null)} titulo="Factura y remisión" ancho="max-w-3xl">
        {editar && (
          <>
            <p className="mb-1 text-sm text-gray-600">
              {fechaCorta(editar.cobro.fecha)} · <strong className="uppercase">{editar.cobro.cliente}</strong> · venta #
              {String(editar.cobro.idVenta).padStart(6, '0')}
            </p>
            <p className="mb-4 text-sm text-gray-600">
              Depósito: <strong>{money(editar.cobro.monto)}</strong>
              {editar.cobro.montoDolares != null && <> ({usd(editar.cobro.montoDolares)})</>}
            </p>

            <label className="mb-4 block w-40">
              <span className="text-sm font-semibold text-teal">CTA</span>
              <input className="gm-input mt-1" value={editar.cuenta} onChange={(e) => setEditar({ ...editar, cuenta: e.target.value })} />
            </label>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500">
                    <th className="pb-1 font-semibold">Serie factura</th>
                    <th className="pb-1 font-semibold">Factura</th>
                    <th className="pb-1 font-semibold">Serie remisión</th>
                    <th className="pb-1 font-semibold">Remisión</th>
                    <th className="pb-1 font-semibold">Parcial</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {editar.lineas.map((l, i) => (
                    <Fragment key={i}>
                      <tr>
                        <td className="pr-2 pb-2">
                          <input className="gm-input py-1.5 uppercase" value={l.serieFactura} maxLength={20} onChange={(e) => setLinea(i, { serieFactura: e.target.value })} />
                        </td>
                        <td className="pr-2 pb-2">
                          <input className="gm-input py-1.5" value={l.factura} maxLength={30} onChange={(e) => setLinea(i, { factura: e.target.value })} autoFocus={i === 0} />
                        </td>
                        <td className="pr-2 pb-2">
                          <input className="gm-input py-1.5 uppercase" value={l.serieRemision} maxLength={20} onChange={(e) => setLinea(i, { serieRemision: e.target.value })} />
                        </td>
                        <td className="pr-2 pb-2">
                          <input className="gm-input py-1.5" value={l.remision} maxLength={30} onChange={(e) => setLinea(i, { remision: e.target.value })} />
                        </td>
                        <td className="pr-2 pb-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="gm-input py-1.5 text-right"
                            placeholder={editar.lineas.length > 1 ? '0.00' : 'opcional'}
                            value={l.importe}
                            onChange={(e) => setLinea(i, { importe: e.target.value })}
                          />
                        </td>
                        <td className="pb-2">
                          {editar.lineas.length > 1 && (
                            <button
                              className="text-cancelar"
                              aria-label="Quitar factura"
                              onClick={() => setEditar({ ...editar, lineas: editar.lineas.filter((_, k) => k !== i) })}
                            >
                              ✕
                            </button>
                          )}
                        </td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="text-sm font-semibold text-teal"
              onClick={() =>
                setEditar({
                  ...editar,
                  lineas: [
                    ...editar.lineas,
                    {
                      ...LINEA_VACIA,
                      serieFactura: editar.lineas[0]?.serieFactura || editar.cobro.serieFacturaDefault || '',
                      serieRemision: editar.lineas[0]?.serieRemision || editar.cobro.serieRemisionDefault || '',
                      remision: editar.lineas[0]?.remision || '',
                    },
                  ],
                })
              }
            >
              + Agregar factura (pago parcial)
            </button>
            <p className="mt-2 text-xs text-gray-500">
              Si un depósito cubre varias facturas, agrega una por renglón con su importe parcial.
            </p>
            {parcialesDescuadrados && (
              <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                Los parciales suman {money(sumaParciales)} y el depósito es {money(editar.cobro.monto)}: deben cuadrar para guardar.
              </p>
            )}

            <div className="mt-8 flex justify-between">
              <button className="gm-btn-cancelar" onClick={() => setEditar(null)} disabled={guardando}>
                Cancelar
              </button>
              <button className="gm-btn-guardar" onClick={guardarCaptura} disabled={guardando}>
                {guardando ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </>
        )}
      </Modal>
    </Layout>
  )
}
