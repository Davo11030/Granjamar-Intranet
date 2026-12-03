import { useEffect, useState } from 'react'
import Modal from '../Modal'
import { useToast } from '../../context/ToastContext'
import { registrarPagoVenta, getConfiguracionCorte } from '../../api/ventas'
import { fechaHoy, diaLocal } from '../../utils/fecha'

const dinero = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`

// Formas en que se puede pagar o abonar una venta a crédito o pendiente (las mismas columnas del corte de caja).
const FORMAS_COBRO = [
  { valor: 'Efectivo', rotulo: 'Efectivo' },
  { valor: 'Cheque', rotulo: 'Cheque' },
  { valor: 'Tarjeta Credito', rotulo: 'Tarjeta crédito' },
  { valor: 'Tarjeta Debito', rotulo: 'Tarjeta débito' },
  { valor: 'SPEI', rotulo: 'SPEI' },
  { valor: 'Dolares', rotulo: 'Dólares' },
]

// Registrar el pago o un abono de una venta con saldo pendiente. Entra al corte de caja del día del pago.
// venta: { id, cliente, total, pagado, saldo, fechaRegistro }
export default function ModalPagoVenta({ venta, onCerrar, onRegistrado }) {
  const toast = useToast()
  const [forma, setForma] = useState('Efectivo')
  const [monto, setMonto] = useState('')
  const [dolares, setDolares] = useState('')
  const [tipoCambio, setTipoCambio] = useState('')
  const [fecha, setFecha] = useState(fechaHoy())
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  const saldo = Math.round(Number(venta?.saldo || 0) * 100) / 100

  useEffect(() => {
    if (!venta) return
    setForma('Efectivo')
    setMonto(String(saldo))
    setDolares('')
    setFecha(fechaHoy())
    setError('')
    getConfiguracionCorte()
      .then((r) => setTipoCambio(String(Number(r.data.tipoCambio || 0) || '')))
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venta?.id])

  const tc = Number(tipoCambio || 0)
  const enDolares = forma === 'Dolares'
  const importe = enDolares ? Math.round(Number(dolares || 0) * tc * 100) / 100 : Number(monto || 0)
  const diaVenta = venta?.fechaRegistro ? diaLocal(venta.fechaRegistro) : undefined

  const registrar = async () => {
    setError('')
    if (enDolares && !(tc > 0)) return setError('Captura el tipo de cambio')
    if (!(importe > 0)) return setError('El importe del pago debe ser mayor a 0')
    if (importe > saldo + 0.01) return setError(`El pago no puede ser mayor a lo que falta (${dinero(saldo)})`)
    if (!fecha) return setError('Elige la fecha del pago')
    setGuardando(true)
    try {
      const { data } = await registrarPagoVenta(venta.id, {
        formaPago: forma,
        monto: enDolares ? null : Number(monto),
        montoDolares: enDolares ? Number(dolares) : null,
        tipoCambio: enDolares ? tc : null,
        fecha,
      })
      toast.exito(Number(data.saldo) > 0.005 ? `Abono registrado. Falta ${dinero(data.saldo)}` : 'Venta pagada por completo')
      onRegistrado?.()
    } catch (e) {
      setError(e.response?.data?.mensaje || 'No se pudo registrar el pago')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal abierto={!!venta} onCerrar={() => !guardando && onCerrar()} titulo="Registrar pago o abono" ancho="max-w-md">
      {venta && (
        <>
          <div className="mb-5 grid grid-cols-3 gap-2 rounded-xl bg-gray-50 p-3 text-center text-sm">
            <div>
              <p className="text-xs text-gray-500">Total</p>
              <p className="font-bold">{dinero(venta.total)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Pagado</p>
              <p className="font-bold text-green-700">{dinero(venta.pagado)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Falta</p>
              <p className="font-bold text-red-600">{dinero(saldo)}</p>
            </div>
          </div>
          <p className="mb-4 text-sm text-gray-600">
            Venta <strong>#{venta.id}</strong> de <strong>{venta.cliente || 'Público en general'}</strong>
          </p>

          <div className="space-y-4">
            <label className="block">
              <span className="text-sm font-semibold text-teal">Forma de pago</span>
              <select className="gm-input mt-1" value={forma} onChange={(e) => setForma(e.target.value)}>
                {FORMAS_COBRO.map((f) => (
                  <option key={f.valor} value={f.valor}>
                    {f.rotulo}
                  </option>
                ))}
              </select>
            </label>

            {enDolares ? (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-sm font-semibold text-teal">Dólares (US$)</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="gm-input mt-1 text-right"
                    value={dolares}
                    onChange={(e) => setDolares(e.target.value)}
                    autoFocus
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-teal">Tipo de cambio</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="gm-input mt-1 text-right"
                    value={tipoCambio}
                    onChange={(e) => setTipoCambio(e.target.value)}
                  />
                </label>
                <p className="col-span-2 text-sm text-gray-600">
                  Equivale a <strong>{dinero(importe)}</strong>
                  {tc > 0 && (
                    <button
                      type="button"
                      className="ml-2 text-xs font-semibold text-teal hover:underline"
                      onClick={() => setDolares(String(Math.round((saldo / tc) * 100) / 100))}
                    >
                      Pagar todo (US${(Math.round((saldo / tc) * 100) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2 })})
                    </button>
                  )}
                </p>
              </div>
            ) : (
              <label className="block">
                <span className="text-sm font-semibold text-teal">Importe</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="gm-input mt-1 text-right"
                  value={monto}
                  onChange={(e) => setMonto(e.target.value)}
                  autoFocus
                />
              </label>
            )}

            <label className="block">
              <span className="text-sm font-semibold text-teal">Fecha del pago</span>
              <input
                type="date"
                className="gm-input mt-1"
                value={fecha}
                min={diaVenta}
                max={fechaHoy()}
                onChange={(e) => setFecha(e.target.value)}
              />
              <span className="mt-1 block text-xs text-gray-500">El pago entra al corte de caja de este día.</span>
            </label>
          </div>

          {error && (
            <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-600">
              {error}
            </p>
          )}

          <div className="mt-8 flex justify-between">
            <button className="gm-btn-cancelar" onClick={onCerrar} disabled={guardando}>
              Cancelar
            </button>
            <button className="gm-btn-guardar" onClick={registrar} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Registrar pago'}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
