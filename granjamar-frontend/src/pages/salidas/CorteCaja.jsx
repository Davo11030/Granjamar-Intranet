import { useEffect, useMemo, useState } from 'react'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import Cargando from '../../components/Cargando'
import { useAuth } from '../../context/AuthContext'
import { getVentas } from '../../api/ventas'
import { getUsuarios } from '../../api/usuarios'
import { fechaHoy, formatearFecha, formatearHora } from '../../utils/fecha'
import { avisar } from '../../utils/avisoCarga'

// Folio de la nota de venta: el número de la venta a 6 dígitos (igual que en Ventas y en el PDF).
const folioNota = (id) => String(id ?? '').padStart(6, '0')
const money = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`
const esAdmin = (puesto) => ['admin', 'administrador'].includes((puesto || '').toLowerCase())

export default function CorteCaja() {
  const { usuario } = useAuth()
  const admin = esAdmin(usuario?.puesto)

  // Por default el corte es de hoy; se puede elegir un rango de días (del … al …).
  const [desde, setDesde] = useState(fechaHoy())
  const [hasta, setHasta] = useState(fechaHoy())
  const rangoInvalido = !desde || !hasta || desde > hasta
  const variosDias = !rangoInvalido && desde !== hasta
  const [usuarios, setUsuarios] = useState([])
  const [idUsuario, setIdUsuario] = useState(admin ? '' : String(usuario?.id ?? ''))
  const [ventas, setVentas] = useState([])
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    if (admin) getUsuarios().then((r) => setUsuarios(r.data)).catch(avisar('No se pudieron cargar los usuarios'))
  }, [admin])

  useEffect(() => {
    if (rangoInvalido) {
      setVentas([])
      setCargando(false)
      return
    }
    setCargando(true)
    const params = { desde, hasta }
    if (idUsuario) params.idUsuario = idUsuario
    getVentas(params)
      .then((r) => setVentas(r.data))
      .catch(avisar('No se pudieron cargar las ventas'))
      .finally(() => setCargando(false))
  }, [desde, hasta, idUsuario, rangoInvalido])

  const porFormaPago = useMemo(() => {
    const grupos = {}
    for (const v of ventas) {
      const clave = v.formaPago || 'Sin forma de pago'
      if (!grupos[clave]) grupos[clave] = { formaPago: clave, cantidad: 0, total: 0 }
      grupos[clave].cantidad += 1
      grupos[clave].total += Number(v.total || 0)
    }
    return Object.values(grupos).sort((a, b) => b.total - a.total)
  }, [ventas])

  const totalGeneral = useMemo(() => ventas.reduce((s, v) => s + Number(v.total || 0), 0), [ventas])
  const totalEfectivo = useMemo(
    () =>
      ventas
        .filter((v) => (v.formaPago || '').toLowerCase() === 'efectivo')
        .reduce((s, v) => s + Number(v.total || 0), 0),
    [ventas],
  )

  return (
    <Layout>
      <PageHeader titulo="Corte de caja" />

      <div className="px-6 md:px-10">
        <div className="mb-6 flex flex-wrap items-end gap-4 rounded-xl bg-gray-50 p-4">
          <label className="text-xs text-gray-500">
            Del
            <input
              type="date"
              className="mt-1 block rounded border border-gray-300 px-3 py-1.5 text-sm outline-none"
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
            <input
              type="date"
              className="mt-1 block rounded border border-gray-300 px-3 py-1.5 text-sm outline-none"
              value={hasta}
              min={desde || undefined}
              onChange={(e) => setHasta(e.target.value)}
            />
          </label>
          <button
            className="gm-pill no-imprimir py-1.5"
            onClick={() => {
              setDesde(fechaHoy())
              setHasta(fechaHoy())
            }}
          >
            Hoy
          </button>
          {admin && (
            <label className="text-xs text-gray-500">
              Cajero
              <select
                className="mt-1 block rounded border border-gray-300 px-3 py-1.5 text-sm outline-none"
                value={idUsuario}
                onChange={(e) => setIdUsuario(e.target.value)}
              >
                <option value="">Todos</option>
                {usuarios.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="gm-btn-guardar no-imprimir py-1.5" onClick={() => window.print()}>
            Imprimir
          </button>
        </div>

        <p className="mb-4 text-sm font-semibold text-gray-600">
          {rangoInvalido
            ? 'Elige un rango válido: la fecha "Del" no puede ser posterior a la fecha "Al".'
            : variosDias
              ? `Corte del ${formatearFecha(desde + 'T12:00:00')} al ${formatearFecha(hasta + 'T12:00:00')}`
              : `Corte del ${formatearFecha(desde + 'T12:00:00')}`}
        </p>

        {cargando ? (
          <Cargando />
        ) : (
          <>
            <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
                <p className="text-xs text-gray-400">Ventas</p>
                <p className="text-2xl font-extrabold text-teal">{ventas.length}</p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
                <p className="text-xs text-gray-400">Total general</p>
                <p className="text-2xl font-extrabold text-marca">{money(totalGeneral)}</p>
              </div>
              <div className="rounded-xl border border-green-100 bg-green-50 p-5 shadow-sm">
                <p className="text-xs text-green-700">Efectivo esperado en caja</p>
                <p className="text-2xl font-extrabold text-green-700">{money(totalEfectivo)}</p>
              </div>
            </div>

            <h2 className="mb-3 text-lg font-bold text-teal">Desglose por forma de pago</h2>
            <div className="mb-8 overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th>Forma de pago</th>
                    <th className="text-right">Ventas</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {porFormaPago.map((g) => (
                    <tr key={g.formaPago}>
                      <td>{g.formaPago}</td>
                      <td className="text-right">{g.cantidad}</td>
                      <td className="text-right font-semibold">{money(g.total)}</td>
                    </tr>
                  ))}
                  {porFormaPago.length === 0 && (
                    <tr>
                      <td colSpan={3} className="text-center !py-8 text-gray-400">
                        Sin ventas en este rango
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <h2 className="mb-3 text-lg font-bold text-teal">Detalle de ventas</h2>
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th>Folio</th>
                    {variosDias && <th>Fecha</th>}
                    <th>Hora</th>
                    <th>Cliente</th>
                    <th>Cajero</th>
                    <th>Forma de pago</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {ventas.map((v) => (
                    <tr key={v.id}>
                      <td className="font-mono text-sm">{folioNota(v.id)}</td>
                      {variosDias && <td>{formatearFecha(v.fechaRegistro)}</td>}
                      <td>{formatearHora(v.fechaRegistro)}</td>
                      <td>{v.cliente || 'Público en general'}</td>
                      <td>{v.usuario || '—'}</td>
                      <td>{v.formaPago || '—'}</td>
                      <td className="text-right font-semibold">{money(v.total)}</td>
                    </tr>
                  ))}
                  {ventas.length === 0 && (
                    <tr>
                      <td colSpan={variosDias ? 7 : 6} className="text-center !py-8 text-gray-400">
                        Sin ventas en este rango
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Layout>
  )
}
