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
  TIPOS,
  resumenCorte,
  totalesArriba,
  descargarCortePdf,
  descargarCorteExcel,
  imprimirCorte,
} from '../../utils/corteCaja'

const money = (n) => (n == null ? '' : `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`)
const usd = (n) => (n == null ? '' : `US$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`)
const LINEA_VACIA = { serieFactura: '', factura: '', serieRemision: '', remision: '', importe: '' }

export default function CorteCaja() {
  const { esAdmin, puede, puedeAlguno } = useAuth()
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
  const [miLocacion, setMiLocacion] = useState(null) // { id, nombre } del usuario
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

  // Quien solo tiene el permiso de corte ve su propia caja; quien puede ver ventas elige cajero y locación.
  const veTodo = esAdmin || puede('ventas', 'ver')

  useEffect(() => {
    getConfiguracionCorte()
      .then((r) => setConfig({ titulo: r.data.titulo || 'GRANJAMAR', tipoCambio: r.data.tipoCambio }))
      .catch(() => {})
    getPerfil()
      .then((r) => {
        if (r.data.idDireccion) {
          setMiLocacion({ id: r.data.idDireccion, nombre: r.data.locacion })
          setIdDireccion((v) => v || String(r.data.idDireccion))
        }
      })
      .catch(() => {})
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
    if (idDireccion && veTodo) params.idDireccion = idDireccion
    getCorteCaja(params)
      .then((r) => setCobros(r.data))
      .catch(avisar('No se pudo cargar el corte de caja'))
      .finally(() => setCargando(false))
  }, [desde, hasta, idUsuario, idDireccion, rangoInvalido, recarga, veTodo])

  const corte = useMemo(() => armarCorte(cobros, anticipos), [cobros, anticipos])

  const locacionSel = locaciones.find((l) => String(l.id) === String(idDireccion))
  const sucursal = veTodo ? (locacionSel ? locacionSel.direccion : idDireccion ? miLocacion?.nombre || '' : 'Todas') : miLocacion?.nombre || ''
  const info = { titulo: config.titulo, sucursal, desde, hasta, supervisor: supervisor.trim(), tipoCambio: config.tipoCambio }
  const fechaTitulo = desde === hasta ? fechaCorta(desde) : `${fechaCorta(desde)} al ${fechaCorta(hasta)}`

  const exportar = async (tipo) => {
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

  const sumaParciales = editar ? editar.lineas.reduce((s, l) => s + Number(l.importe || 0), 0) : 0
  const parcialesDescuadrados =
    editar && editar.lineas.length > 1 && Math.abs(sumaParciales - Number(editar.cobro.monto)) > 0.01

  const guardarCaptura = async () => {
    if (editar.lineas.some((l) => l.importe !== '' && Number(l.importe) < 0))
      return toast.advertencia('El importe parcial no puede ser negativo')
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
          {veTodo && (
            <label className="text-xs text-gray-500">
              Locación
              <select className={filtro} value={idDireccion} onChange={(e) => setIdDireccion(e.target.value)}>
                <option value="">Todas</option>
                {locaciones.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.direccion}
                  </option>
                ))}
              </select>
            </label>
          )}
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
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            {/* Encabezado del formato */}
            <div className="mb-4 flex flex-wrap items-start justify-between gap-6">
              <div className="space-y-2 text-sm">
                <p>
                  <span className="font-semibold">Sucursal:</span> <span className="border-b border-gray-400 px-2">{sucursal || '—'}</span>
                </p>
                <p>
                  <span className="font-semibold">Supervisor:</span>{' '}
                  <span className="border-b border-gray-400 px-2">{supervisor || ' '.repeat(30)}</span>
                </p>
              </div>
              <p className="text-2xl font-extrabold tracking-wide text-marca">{config.titulo}</p>
              <div className="text-sm">
                <p className="mb-2 text-right">
                  <span className="font-semibold">Fecha:</span> <span className="border-b border-gray-400 px-2">{fechaTitulo}</span>
                </p>
                <table className="ml-auto">
                  <tbody>
                    {totalesArriba(corte).map(([rotulo, valor]) => (
                      <tr key={rotulo}>
                        <td className="pr-3 text-right text-gray-600">{rotulo}:</td>
                        <td className="text-right font-semibold">{money(valor)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td className="pr-3 text-right font-bold">Total:</td>
                      <td className="text-right font-extrabold text-marca">{money(corte.totales.total)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs [&_td]:border [&_td]:border-gray-300 [&_td]:px-1.5 [&_td]:py-1 [&_th]:border [&_th]:border-gray-300 [&_th]:bg-gray-100 [&_th]:px-1.5 [&_th]:py-1">
                <thead>
                  <tr>
                    <th rowSpan={2}>FECHA</th>
                    <th rowSpan={2}>CLIENTE</th>
                    <th colSpan={TIPOS.length}>TIPO DE PAGO</th>
                    <th colSpan={2} rowSpan={2}>
                      FACTURA
                    </th>
                    <th colSpan={2} rowSpan={2}>
                      REMISIÓN
                    </th>
                    <th rowSpan={2}>CTA</th>
                    <th>DÓLARES</th>
                    <th rowSpan={2}>PARCIAL</th>
                    <th rowSpan={2}>DEPÓSITO</th>
                    <th rowSpan={2}>SALDO</th>
                    {puedeCapturar && <th rowSpan={2} aria-label="Capturar" />}
                  </tr>
                  <tr>
                    {TIPOS.map((t) => (
                      <th key={t.clave} title={t.rotulo}>
                        {t.clave}
                      </th>
                    ))}
                    <th className="whitespace-nowrap">TC {Number(config.tipoCambio || 0).toFixed(4)}</th>
                  </tr>
                </thead>
                <tbody>
                  {corte.filas.map((f) => (
                    <tr key={f.clave} className={f.primera ? '' : 'bg-gray-50'}>
                      <td className="whitespace-nowrap">{fechaCorta(f.fecha)}</td>
                      <td className="uppercase">
                        {f.cliente}
                        {f.primera && (
                          <span className="ml-1 font-mono text-[10px] text-gray-400 normal-case">#{String(f.idVenta).padStart(6, '0')}</span>
                        )}
                      </td>
                      {TIPOS.map((t) => (
                        <td key={t.clave} className="text-center">
                          {f.tipo === t.clave ? '●' : ''}
                        </td>
                      ))}
                      <td className="text-center text-[10px] font-bold">{f.serieFactura}</td>
                      <td className="text-center font-bold">{f.factura}</td>
                      <td className="text-center text-[10px] font-bold">{f.serieRemision}</td>
                      <td className="text-center font-bold">{f.remision}</td>
                      <td className="text-center font-bold">{f.cuenta}</td>
                      <td className="text-right whitespace-nowrap">{usd(f.dolares)}</td>
                      <td className="text-right whitespace-nowrap">{money(f.parcial)}</td>
                      <td className="text-right font-bold whitespace-nowrap">{money(f.deposito)}</td>
                      <td className="text-right whitespace-nowrap text-gray-600">{money(f.saldo)}</td>
                      {puedeCapturar && (
                        <td className="text-center">
                          {f.primera && (
                            <button
                              className="text-xs font-semibold text-teal hover:underline"
                              onClick={() => abrirCaptura(f.idPago)}
                              title="Capturar factura, remisión y CTA"
                            >
                              Capturar
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {corte.filas.length === 0 && (
                    <tr>
                      <td colSpan={16 + (puedeCapturar ? 1 : 0)} className="!py-8 text-center text-gray-400">
                        Sin cobros en este rango
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Recuadro informativo */}
            <div className="mt-8 max-w-xl">
              <p className="mb-1 text-xs font-bold">NOTA: ESTE RECUADRO ES SOLO INFORMATIVO, NO LLENAR POR FAVOR!</p>
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {resumenCorte(corte).map(([rotulo, valor, negrita]) => (
                    <tr key={rotulo} className={negrita ? 'bg-gray-100 font-bold' : ''}>
                      <td className="border border-gray-300 px-2 py-1">{rotulo}</td>
                      <td className="w-40 border border-gray-300 px-2 py-1 text-right">{money(valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                Los parciales suman {money(sumaParciales)} y el depósito es {money(editar.cobro.monto)}.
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
