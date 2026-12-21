import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import AgregarBoton from '../../components/AgregarBoton'
import BuscadorProducto from '../../components/BuscadorProducto'
import { useToast } from '../../context/ToastContext'
import { getUbicaciones, getProductos } from '../../api/inventario'
import { getEmpresas, getDirecciones } from '../../api/destinos'
import { crearSalidaResguardo, crearEntradaResguardo, crearCompraResguardo, getFormatoResguardo } from '../../api/resguardo'
import { avisar } from '../../utils/avisoCarga'
import { nombreLote } from '../../utils/ubicaciones'
import { fechaHoy } from '../../utils/fecha'
import { nombreProducto } from '../../utils/producto'

// Captura de un movimiento con la empresa de resguardo (BBR) con los mismos datos de su "Solicitud de citas":
//   salida  — producto nuestro que sale del resguardo y entra a Conpaq (queda también en Entradas).
//   entrada — producto de Conpaq que se manda a guardar al resguardo.
//   compra  — producto que es del resguardo (no nuestro) y se les compra: entra directo a Conpaq con su nota de compra.

const kg = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const esInterna = (e) => e?.tipo?.toLowerCase() === 'interna' || /granjamar/i.test(e?.nombre || '')

const FILA = {
  codigoProducto: '',
  idUbicacionOrigen: '',
  lote: '',
  caducidad: '',
  precioKilo: '',
  cajasPorTarima: '',
  tarimas: '',
  cajas: '',
  kilos: '',
  almacenaje: 'Congelado',
}

const TEXTOS = {
  salida: {
    titulo: (e) => `Salida de ${e} a Conpaq`,
    ayuda: (e) =>
      `Producto nuestro que sale de ${e} y entra a Conpaq. Se descuenta de ${e} y queda registrado como entrada en Entradas.`,
    destino: 'Bodega de Conpaq que recibe',
  },
  entrada: {
    titulo: (e) => `Entrada a ${e}`,
    ayuda: (e) => `Producto de Conpaq que se manda a guardar a ${e}. Se descuenta de Conpaq y se suma a ${e}.`,
    destino: (e) => `Bodega de ${e} que recibe`,
  },
  compra: {
    titulo: (e) => `Compra de producto a ${e}`,
    ayuda: (e) =>
      `Producto que es de ${e} (no nuestro) y se les compra. No pasa por el inventario de ${e}: se genera la nota de compra y entra directo a Conpaq.`,
    destino: 'Bodega de Conpaq que recibe',
  },
}

// vendedor: la compra se abrió desde Inventario → Vendedores y regresa ahí (la empresa puede no ser de resguardo).
export default function ResguardoMovimiento({ modo, vendedor = false }) {
  const { IdEmpresa } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const esCompra = modo === 'compra'
  const esSalida = modo === 'salida'

  const [empresa, setEmpresa] = useState(null)
  const [empresas, setEmpresas] = useState([])
  const [direcciones, setDirecciones] = useState([])
  const [ubicaciones, setUbicaciones] = useState([])
  const [productos, setProductos] = useState([])
  const [guardando, setGuardando] = useState(false)
  const [cab, setCab] = useState({
    idDireccionDestino: '',
    fechaRequerida: fechaHoy(),
    horaCita: '',
    autoriza: '',
    compania: '',
    placasCaja: '',
    placasTracto: '',
    chofer: '',
    transporte: '',
    factura: '',
    observaciones: '',
  })
  const [filas, setFilas] = useState([{ ...FILA }])

  useEffect(() => {
    Promise.all([getEmpresas(), getDirecciones(), getProductos()])
      .then(([emps, dirs, prods]) => {
        const lista = emps.data || []
        setEmpresas(lista)
        setEmpresa(lista.find((e) => String(e.id) === String(IdEmpresa)) || null)
        setDirecciones(dirs.data || [])
        setProductos(prods.data || [])
      })
      .catch(avisar('No se pudieron cargar los catálogos'))
    if (!esCompra) getUbicaciones().then((r) => setUbicaciones(r.data || [])).catch(avisar('No se pudo cargar el inventario'))
    getFormatoResguardo()
      .then((r) => setCab((c) => ({ ...c, autoriza: c.autoriza || r.data?.autoriza || '' })))
      .catch(() => {})
  }, [IdEmpresa, esCompra])

  const nombre = empresa?.nombre || (vendedor ? 'vendedor' : 'resguardo')
  const textos = TEXTOS[modo]
  const idsInternas = useMemo(() => new Set(empresas.filter(esInterna).map((e) => String(e.id))), [empresas])

  // Bodegas que reciben: las de Conpaq (salida y compra) o las del resguardo (entrada).
  const destinos = useMemo(
    () =>
      direcciones.filter((d) =>
        modo === 'entrada' ? String(d.idEmpresa) === String(IdEmpresa) : idsInternas.has(String(d.idEmpresa)),
      ),
    [direcciones, modo, IdEmpresa, idsInternas],
  )
  // Bodega propuesta: si solo hay una, o la de Granjamar en Ensenada.
  useEffect(() => {
    if (cab.idDireccionDestino || destinos.length === 0) return
    const propuesta =
      destinos.length === 1 ? destinos[0] : destinos.find((d) => /ensenada/i.test(d.municipio || '')) || null
    if (propuesta) setCab((c) => ({ ...c, idDireccionDestino: String(propuesta.id) }))
  }, [destinos, cab.idDireccionDestino])

  // Lotes de donde sale el producto: del resguardo (salida) o de Conpaq (entrada), con kilos.
  const origenes = useMemo(
    () =>
      ubicaciones.filter(
        (u) =>
          Number(u.cantidadKilos) > 0.0005 &&
          (esSalida ? String(u.idEmpresa) === String(IdEmpresa) : idsInternas.has(String(u.idEmpresa))),
      ),
    [ubicaciones, esSalida, IdEmpresa, idsInternas],
  )
  const productosDisponibles = useMemo(() => {
    if (esCompra) return productos
    const codigos = new Set(origenes.map((u) => u.codigoProducto))
    return productos.filter((p) => codigos.has(p.codigo))
  }, [productos, origenes, esCompra])
  const productoDe = (codigo) => productos.find((p) => p.codigo === codigo)

  const setFila = (i, cambios) =>
    setFilas((p) =>
      p.map((f, k) => {
        if (k !== i) return f
        const n = { ...f, ...cambios }
        // Cajas = cajas por tarima × tarimas; kilos = cajas × peso de la caja (se pueden corregir a mano).
        if (('cajasPorTarima' in cambios || 'tarimas' in cambios) && n.cajasPorTarima !== '' && n.tarimas !== '')
          n.cajas = String(Math.round(Number(n.cajasPorTarima) * Number(n.tarimas) * 100) / 100)
        if ('cajasPorTarima' in cambios || 'tarimas' in cambios || 'cajas' in cambios || 'codigoProducto' in cambios) {
          const peso = Number(productoDe(n.codigoProducto)?.pesoCaja) || 0
          if (peso > 0 && n.cajas !== '') n.kilos = String(Math.round(Number(n.cajas) * peso * 1000) / 1000)
        }
        return n
      }),
    )

  // Kilos pedidos por lote en todo el formulario (para avisar si dos renglones del mismo lote pasan lo disponible).
  const pedidosPorLote = useMemo(() => {
    const m = {}
    for (const f of filas) if (f.idUbicacionOrigen) m[f.idUbicacionOrigen] = (m[f.idUbicacionOrigen] || 0) + Number(f.kilos || 0)
    return m
  }, [filas])

  const totales = useMemo(
    () => ({
      tarimas: filas.reduce((s, f) => s + Number(f.tarimas || 0), 0),
      cajas: filas.reduce((s, f) => s + Number(f.cajas || 0), 0),
      kilos: filas.reduce((s, f) => s + Number(f.kilos || 0), 0),
      importe: filas.reduce((s, f) => s + Number(f.kilos || 0) * Number(f.precioKilo || 0), 0),
    }),
    [filas],
  )

  // Las cajas y los kilos se pueden corregir a mano: se avisa cuando ya no cuadran entre sí (con peso fijo por caja).
  const noCuadra = (f) => {
    const peso = Number(productoDe(f.codigoProducto)?.pesoCaja) || 0
    if (f.cajasPorTarima !== '' && f.tarimas !== '' && f.cajas !== '' &&
        Math.abs(Number(f.cajasPorTarima) * Number(f.tarimas) - Number(f.cajas)) > 0.005)
      return `${f.cajasPorTarima} × ${f.tarimas} tarimas = ${Number(f.cajasPorTarima) * Number(f.tarimas)} cajas`
    if (peso > 0 && f.cajas !== '' && f.kilos !== '' && Math.abs(Number(f.cajas) * peso - Number(f.kilos)) > 0.0005)
      return `${f.cajas} cajas × ${peso} kg = ${Math.round(Number(f.cajas) * peso * 1000) / 1000} kg`
    return ''
  }

  const guardar = async () => {
    if (!cab.idDireccionDestino) return toast.advertencia('Elige la bodega que recibe')
    const validas = filas.filter((f) => f.codigoProducto || f.idUbicacionOrigen || Number(f.kilos) > 0)
    if (validas.length === 0) return toast.advertencia('Agrega al menos un producto')
    for (const [i, f] of validas.entries()) {
      const n = `Renglón ${i + 1}`
      if (!f.codigoProducto) return toast.advertencia(`${n}: elige el producto`)
      if (esCompra && !f.lote.trim()) return toast.advertencia(`${n}: escribe el lote`)
      if (!esCompra && !f.idUbicacionOrigen) return toast.advertencia(`${n}: elige el lote`)
      if (!(Number(f.kilos) > 0)) return toast.advertencia(`${n}: escribe los kilos`)
    }
    for (const [id, kilos] of Object.entries(pedidosPorLote)) {
      const u = origenes.find((o) => String(o.id) === String(id))
      if (u && kilos > Number(u.cantidadKilos) + 0.0005)
        return toast.advertencia(`Del lote ${u.lote} solo hay ${kg(u.cantidadKilos)} kg disponibles`)
    }
    const num = (v) => (v === '' || v == null ? null : Number(v))
    const datos = {
      ...cab,
      idDireccionDestino: Number(cab.idDireccionDestino),
      fechaRequerida: cab.fechaRequerida || null,
      detalles: validas.map((f) => ({
        idUbicacionOrigen: esCompra ? null : Number(f.idUbicacionOrigen),
        codigoProducto: esCompra ? f.codigoProducto : null,
        lote: esCompra ? f.lote.trim() : null,
        caducidad: esCompra && f.caducidad ? f.caducidad : null,
        precioKilo: esCompra ? num(f.precioKilo) : null,
        cajasPorTarima: num(f.cajasPorTarima),
        tarimas: num(f.tarimas),
        cajas: num(f.cajas),
        kilos: Number(f.kilos),
        almacenaje: f.almacenaje || null,
      })),
    }
    setGuardando(true)
    try {
      const enviar = esCompra ? crearCompraResguardo : esSalida ? crearSalidaResguardo : crearEntradaResguardo
      const { data } = await enviar(IdEmpresa, datos)
      toast.exito(
        esCompra
          ? `Compra registrada (folio ${data.id}): entró a Conpaq`
          : esSalida
            ? `Salida registrada (folio ${data.id}): ${kg(totales.kilos)} kg de ${nombre} a Conpaq`
            : `Entrada registrada (folio ${data.id}): ${kg(totales.kilos)} kg a ${nombre}`,
      )
      navigate(vendedor ? `/inventario/vendedores/${IdEmpresa}` : `/inventario/resguardo/${IdEmpresa}/bitacora`, { state: { nuevo: data.id } })
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  const campo = (clave, etiqueta, props = {}) => (
    <label className="block text-sm font-semibold text-teal">
      {etiqueta}
      <input
        className="gm-input mt-1"
        value={cab[clave]}
        onChange={(e) => setCab({ ...cab, [clave]: e.target.value })}
        {...props}
      />
    </label>
  )
  const destinoTexto = typeof textos.destino === 'function' ? textos.destino(nombre) : textos.destino

  return (
    <Layout>
      <PageHeader titulo={textos.titulo(nombre)} />
      <div className="px-6 md:px-10">
        <p className="mb-5 max-w-3xl text-sm text-gray-500">{textos.ayuda(nombre)}</p>

        <h2 className="mb-3 text-xl font-bold text-marca">Datos de la cita</h2>
        <div className="mb-6 grid max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {campo('fechaRequerida', 'Fecha requerida', { type: 'date' })}
          {campo('horaCita', 'Hora de la cita', { type: 'time' })}
          {campo('autoriza', 'Autoriza', { maxLength: 100 })}
          <label className="block text-sm font-semibold text-teal">
            {destinoTexto}
            <select
              className="gm-input mt-1"
              value={cab.idDireccionDestino}
              onChange={(e) => setCab({ ...cab, idDireccionDestino: e.target.value })}
            >
              <option value="">Selecciona…</option>
              {destinos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.direccion} {d.municipio ? `— ${d.municipio}` : ''}
                </option>
              ))}
            </select>
            {direcciones.length > 0 && destinos.length === 0 && (
              <span className="gm-error">
                {modo === 'entrada' ? nombre : 'Conpaq'} no tiene bodegas. Agrégalas en Empresas o en Otros → Destinos.
              </span>
            )}
          </label>
          {esCompra && campo('factura', 'Factura o nota de compra', { maxLength: 50, placeholder: 'Número (opcional)' })}
        </div>

        <h2 className="mb-3 text-xl font-bold text-marca">Datos del transporte</h2>
        <div className="mb-6 grid max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {campo('compania', 'Compañía', { maxLength: 100 })}
          {campo('placasCaja', 'Placas caja', { maxLength: 30 })}
          {campo('placasTracto', 'Placas tracto', { maxLength: 30 })}
          {campo('chofer', 'Nombre del chofer', { maxLength: 100 })}
          {campo('transporte', 'Transporte', { maxLength: 100, placeholder: 'Línea' })}
        </div>

        <h2 className="mb-3 text-xl font-bold text-marca">Producto</h2>
        <div className="overflow-x-auto">
          <table className="gm-tabla-grid">
            <thead>
              <tr>
                <th>Código</th>
                <th>Descripción</th>
                <th>{esCompra ? 'Lote' : `Lote (en ${esSalida ? nombre : 'Conpaq'})`}</th>
                {esCompra && <th>Caducidad</th>}
                {esCompra && <th>Precio x kg</th>}
                <th>Cajas por tarima</th>
                <th>Tarimas</th>
                <th>Total cajas</th>
                <th>Total kg</th>
                <th>Almacenaje</th>
                <th aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {filas.map((f, i) => {
                const p = productoDe(f.codigoProducto)
                const lotes = origenes.filter((u) => u.codigoProducto === f.codigoProducto)
                const lote = lotes.find((u) => String(u.id) === String(f.idUbicacionOrigen))
                const excede = lote && (pedidosPorLote[f.idUbicacionOrigen] || 0) > Number(lote.cantidadKilos) + 0.0005
                const numero = (clave, extra = {}) => (
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="w-24 bg-transparent text-right text-sm outline-none"
                    value={f[clave]}
                    onChange={(e) => setFila(i, { [clave]: e.target.value })}
                    {...extra}
                  />
                )
                return (
                  <tr key={i}>
                    <td>
                      <BuscadorProducto
                        className="w-full min-w-28 bg-transparent text-sm outline-none"
                        productos={productosDisponibles}
                        value={f.codigoProducto}
                        onChange={(codigo) => setFila(i, { codigoProducto: codigo, idUbicacionOrigen: '' })}
                      />
                    </td>
                    <td className="min-w-40 text-sm">
                      {p ? nombreProducto(p) : '—'}
                    </td>
                    <td>
                      {esCompra ? (
                        <input
                          className="w-28 bg-transparent text-sm outline-none"
                          value={f.lote}
                          maxLength={100}
                          placeholder="Lote"
                          onChange={(e) => setFila(i, { lote: e.target.value })}
                        />
                      ) : (
                        <>
                          <select
                            className="w-56 bg-transparent text-sm outline-none"
                            value={f.idUbicacionOrigen}
                            disabled={!f.codigoProducto}
                            onChange={(e) => setFila(i, { idUbicacionOrigen: e.target.value })}
                          >
                            <option value="">{f.codigoProducto ? 'Selecciona…' : 'Elige el producto'}</option>
                            {lotes.map((u) => (
                              <option key={u.id} value={u.id}>
                                {nombreLote(u)} · {u.direccion} ({kg(u.cantidadKilos)} kg)
                              </option>
                            ))}
                          </select>
                          {lote && (
                            <span className={`block text-xs ${excede ? 'text-cancelar' : 'text-gray-400'}`}>
                              Disponible: {kg(lote.cantidadKilos)} kg
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    {esCompra && (
                      <td>
                        <input
                          type="date"
                          className="bg-transparent text-sm outline-none"
                          value={f.caducidad}
                          onChange={(e) => setFila(i, { caducidad: e.target.value })}
                        />
                      </td>
                    )}
                    {esCompra && <td>{numero('precioKilo')}</td>}
                    <td>{numero('cajasPorTarima')}</td>
                    <td>{numero('tarimas')}</td>
                    <td>{numero('cajas')}</td>
                    <td>
                      {numero('kilos', { className: `w-28 bg-transparent text-right text-sm font-semibold outline-none ${excede ? 'text-cancelar' : ''}` })}
                      {noCuadra(f) && (
                        <span className="block text-right text-xs font-semibold text-amber-700" title="Revisa las cajas o los kilos">
                          {noCuadra(f)}
                        </span>
                      )}
                    </td>
                    <td>
                      <select
                        className="bg-transparent text-sm outline-none"
                        value={f.almacenaje}
                        onChange={(e) => setFila(i, { almacenaje: e.target.value })}
                      >
                        <option value="Congelado">Congelado</option>
                        <option value="Secos">Secos</option>
                      </select>
                    </td>
                    <td>
                      <button
                        aria-label="Quitar renglón"
                        onClick={() => setFilas((x) => (x.length === 1 ? [{ ...FILA }] : x.filter((_, k) => k !== i)))}
                      >
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                          <circle cx="12" cy="12" r="10" stroke="var(--color-cancelar)" strokeWidth="2" fill="white" />
                          <path d="M7.5 12h9" stroke="var(--color-cancelar)" strokeWidth="2.2" strokeLinecap="round" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!esCompra && origenes.length === 0 && ubicaciones.length > 0 && (
          <p className="gm-error">{esSalida ? `No hay producto con kilos en ${nombre}.` : 'No hay producto con kilos en Conpaq.'}</p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-6">
          <AgregarBoton onClick={() => setFilas((p) => [...p, { ...FILA, almacenaje: p[p.length - 1]?.almacenaje || 'Congelado' }])}>
            Producto
          </AgregarBoton>
          <span className="ml-auto text-sm text-gray-500">
            Tarimas <b className="text-black">{totales.tarimas.toLocaleString('es-MX')}</b>
          </span>
          <span className="text-sm text-gray-500">
            Cajas <b className="text-black">{totales.cajas.toLocaleString('es-MX')}</b>
          </span>
          <span className="text-lg font-bold text-teal">
            Total <span className="text-black">{kg(totales.kilos)} kg</span>
          </span>
          {esCompra && (
            <span className="text-lg font-bold text-teal">
              Importe{' '}
              <span className="text-black">
                {totales.importe.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}
              </span>
            </span>
          )}
        </div>

        <label className="mt-6 block max-w-5xl text-sm font-semibold text-teal">
          Observaciones
          <textarea
            className="gm-input mt-1 min-h-20"
            maxLength={1000}
            value={cab.observaciones}
            onChange={(e) => setCab({ ...cab, observaciones: e.target.value })}
          />
        </label>

        <div className="mt-8 flex justify-end gap-4">
          <button className="gm-btn-cancelar" onClick={() => navigate(-1)} disabled={guardando}>
            Cancelar
          </button>
          <button className="gm-btn-guardar" onClick={guardar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </Layout>
  )
}
