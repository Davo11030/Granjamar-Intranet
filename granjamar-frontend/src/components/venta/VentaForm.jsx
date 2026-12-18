import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Layout from '../Layout'
import PageHeader from '../PageHeader'
import AgregarBoton from '../AgregarBoton'
import Modal from '../Modal'
import ModalCliente from '../ModalCliente'
import BadgeStock from '../BadgeStock'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getProductos, getUbicaciones } from '../../api/inventario'
import { getClientes } from '../../api/clientes'
import { getEmpresas } from '../../api/destinos'
import { getPerfil } from '../../api/usuarios'
import {
  crearVenta,
  actualizarVenta,
  getFormasPago,
  crearFormaPago,
  getLugaresEntrega,
  crearLugarEntrega,
  getEstadosRecoleccion,
  crearEstadoRecoleccion,
  idCatalogo,
  enviarNotaPorCorreo,
  getConfiguracionCorte,
} from '../../api/ventas'
import { seleccionarUbicaciones, cajasAbiertas, estaCaducado, kilosCaducados } from '../../utils/stock'
import { idsEmpresaPermitidos, filtrarPorEmpresasPermitidas } from '../../utils/ubicaciones'
import { fechaHoy } from '../../utils/fecha'
import { desgloseCambio, sugerenciasEfectivo } from '../../utils/dinero'
import { avisar } from '../../utils/avisoCarga'
import BuscadorProducto from '../BuscadorProducto'
import Autocompletar, { normalizar } from '../Autocompletar'
import { nombreProducto, precioEnSucursal } from '../../utils/producto'

const money = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`
const n3 = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 3 })

// Precio por kilo con el descuento del renglón, en centavos (como se guarda en la venta).
const precioConDescuento = (art) => {
  const precio = Number(art.precioKilo || 0)
  const desc = Number(art.desc || 0)
  return desc > 0 ? Math.round(precio * (1 - desc / 100) * 100) / 100 : precio
}

const FILA_VACIA = {
  codigo: '', descripcion: '', kilosCaja: 0, pesoVariado: false, porKilo: false, kilosSueltos: '', precioKilo: 0, desc: 0,
  cantCajas: 1, cantKilos: 0, precioCaja: 0, importe: 0, stockDisponible: 0,
  rendimiento: false, // de qué inventario sale: Conpaq o Rendimientos (nunca se mezclan en un renglón)
  sinPrecio: false, // el producto no tiene precio en la sucursal (ni general): no se puede vender
}

const ENTREGAS = ['Mostrador', 'Rampa 1', 'Rampa 2', 'Rampa 3', 'Rampa 4 (puerta azul)']
const PAGOS = ['Efectivo', 'Tarjeta', 'SPEI', 'Cheque', 'Dolares', 'Credito', 'Pendiente']

// Iconos simples de cada forma de pago.
const IconoPago = ({ tipo }) => {
  const p = { width: 28, height: 28, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }
  if (tipo === 'Efectivo')
    return (
      <svg {...p}>
        <rect x="2.5" y="6" width="19" height="12" rx="2" />
        <circle cx="12" cy="12" r="2.6" />
        <path d="M6 9.5v.01M18 14.5v.01" />
      </svg>
    )
  if (tipo === 'Tarjeta')
    return (
      <svg {...p}>
        <rect x="2.5" y="5" width="19" height="14" rx="2" />
        <path d="M2.5 10h19M6.5 15h4" />
      </svg>
    )
  if (tipo === 'SPEI')
    return (
      <svg {...p}>
        <path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />
      </svg>
    )
  if (tipo === 'Cheque')
    return (
      <svg {...p}>
        <rect x="2.5" y="6" width="19" height="12" rx="1.5" />
        <path d="M6 10h7M6 14h4M14 14.5c1.2-1.6 2.2-1.6 2.6 0s1.4 1.6 2.4 0" />
      </svg>
    )
  if (tipo === 'Dolares')
    return (
      <svg {...p}>
        <path d="M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3.2c0 4.3 9 2.4 9 6.8 0 1.9-2 3.3-4.5 3.3s-4.5-1.3-4.5-3" />
      </svg>
    )
  if (tipo === 'Credito')
    return (
      <svg {...p}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    )
  return (
    <svg {...p}>
      <path d="M7 3h10M7 21h10M8 3v3.5a4 4 0 0 0 1.6 3.2L12 12l2.4-2.3A4 4 0 0 0 16 6.5V3M8 21v-3.5a4 4 0 0 1 1.6-3.2L12 12l2.4 2.3A4 4 0 0 1 16 17.5V21" />
    </svg>
  )
}
const ROTULO_PAGO = { Credito: 'Crédito', Dolares: 'Dólares' }

// ventaEditar: la venta (tal como la regresa GET /Ventas/{id}) que se está corrigiendo; sin ella se registra una nueva.
export default function VentaForm({ modo, ventaEditar = null }) {
  const esMayoreo = modo === 'mayoreo'
  const editando = !!ventaEditar
  const navigate = useNavigate()
  const { usuario } = useAuth()
  const toast = useToast()

  const [productos, setProductos] = useState([])
  const [ubicacionesTodas, setUbicacionesTodas] = useState([])
  const [empresas, setEmpresas] = useState([])
  const [clientes, setClientes] = useState([])
  const [articulos, setArticulos] = useState([{ ...FILA_VACIA }])

  const [cliente, setCliente] = useState('')
  const [idCliente, setIdCliente] = useState(null)
  // Alta / edición de clientes desde la venta: null = cerrado, 'nuevo' o el cliente que se edita.
  const [modalCliente, setModalCliente] = useState(null)
  const [enviandoNota, setEnviandoNota] = useState(false)

  // Descuento (%) al final de la cuenta (ventas de mostrador): ya no se descuenta renglón por renglón.
  const [descuento, setDescuento] = useState('')
  const [fecha, setFecha] = useState(fechaHoy())
  const [hora, setHora] = useState(new Date().toTimeString().slice(0, 5))
  const [estado, setEstado] = useState(esMayoreo ? 'Programada' : 'Pendiente entrega')

  const [modalDescuento, setModalDescuento] = useState(false) // confirmar el descuento antes de cerrar la venta
  const [modalEntrega, setModalEntrega] = useState(false)
  const [lugarEntrega, setLugarEntrega] = useState('Mostrador')
  const [modalPago, setModalPago] = useState(false)
  const [tipoPago, setTipoPago] = useState('')
  const [subtipoTarjeta, setSubtipoTarjeta] = useState('Credito')
  const [efectivoRecibido, setEfectivoRecibido] = useState('')
  // Pago en dólares: pesos por dólar (por defecto el del sistema, Admin → Documentos → Corte de caja).
  const [tipoCambio, setTipoCambio] = useState('')
  // Locación del usuario: si tiene, solo vende producto de esa dirección.
  // Locaciones del usuario: solo vende producto de esas direcciones. Vacío = todas.
  const [misLocaciones, setMisLocaciones] = useState([])
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    getProductos().then((r) => setProductos(r.data)).catch(avisar('No se pudieron cargar los productos'))
    getUbicaciones().then((r) => setUbicacionesTodas(r.data)).catch(avisar('No se pudieron cargar las existencias por ubicación'))
    getEmpresas().then((r) => setEmpresas(r.data)).catch(avisar('No se pudieron cargar las empresas'))
    getPerfil()
      .then((r) => {
        setMisLocaciones(r.data.locaciones || [])
      })
      .catch(avisar('No se pudo cargar tu locación'))
    getConfiguracionCorte()
      .then((r) => setTipoCambio((tc) => tc || String(Number(r.data.tipoCambio || 0) || '')))
      .catch(() => {})
    // También en mostrador: ahí el cliente es opcional, pero si se elige uno de la lista se le manda la nota por correo.
    getClientes().then((r) => setClientes(r.data)).catch(avisar('No se pudieron cargar los clientes'))
  }, [])

  // Ventas solo puede surtirse del inventario propio (Granjamar/Conpaq), nunca de
  // resguardo o consignación.
  // Al corregir una venta, los kilos que ella misma ya descontó cuentan como disponibles otra vez (el servidor
  // los devuelve antes de aplicar la corrección).
  const ubicaciones = useMemo(() => {
    const permitidas = idsEmpresaPermitidos(empresas, { interna: true })
    const propios = ventaEditar?.detalles || []
    const base = propios.length
      ? ubicacionesTodas.map((u) => {
          const kilosPropios = propios
            .filter(
              (d) =>
                Number(d.idExistencia) === Number(u.idExistencia) &&
                Number(d.idDireccion) === Number(u.idDireccion) &&
                (d.idDepartamento ?? null) === (u.idDepartamento ?? null),
            )
            .reduce((acc, d) => acc + Number(d.kilos || 0), 0)
          return kilosPropios ? { ...u, cantidadKilos: Number(u.cantidadKilos || 0) + kilosPropios } : u
        })
      : ubicacionesTodas
    const propias = filtrarPorEmpresasPermitidas(base, permitidas)
    return misLocaciones.length
      ? propias.filter((u) => misLocaciones.some((l) => Number(l.id) === Number(u.idDireccion)))
      : propias
  }, [ubicacionesTodas, empresas, ventaEditar, misLocaciones])

  const ubicacionesDe = (codigo, rendimiento) =>
    ubicaciones.filter((u) => u.codigoProducto === codigo && !!u.esRendimiento === !!rendimiento)
  const stockDe = (codigo, rendimiento = false) =>
    ubicacionesDe(codigo, rendimiento).reduce((s, u) => s + Number(u.cantidadKilos || 0), 0)

  // Sucursal de la que sale el renglón: la locación del usuario si tiene una sola; si no, la del primer lote que se
  // tomaría (el mismo orden que usa la venta para descontar).
  const locacionDe = (codigo, rendimiento = false) => {
    if (misLocaciones.length === 1) return misLocaciones[0].id
    const ubs = ubicacionesDe(codigo, rendimiento).filter((u) => Number(u.cantidadKilos) > 0)
    if (ubs.length === 0) return null
    const sel = seleccionarUbicaciones(ubs, 0.001)
    return sel?.[0]?.idDireccion ?? ubs[0].idDireccion
  }
  // Precio por kilo con el que se vende: el de esa sucursal o el general; null = sin precio (no se puede vender).
  const precioDe = (p, rendimiento = false) => precioEnSucursal(p, locacionDe(p.codigo, rendimiento))

  // "Por kilo": se venden kilos sueltos (menos de una caja o una cantidad que no es de cajas completas) en vez de cajas.
  // El precio con el descuento del renglón se redondea a centavos aquí mismo, porque así se guarda en la venta: el importe
  // y el total salen de ese precio y no cambian al abrir la venta para corregirla ni en la nota.
  const recalcular = (art) => {
    const precio = precioConDescuento(art)
    const cantKilos = art.porKilo
      ? Number(art.kilosSueltos || 0)
      : Number(art.cantCajas || 0) * Number(art.kilosCaja || 0)
    return {
      ...art,
      cantKilos,
      precioCaja: Number(art.kilosCaja || 0) * precio,
      importe: cantKilos * precio,
    }
  }

  const setFila = (i, cambios) => {
    setArticulos((prev) => prev.map((a, idx) => (idx === i ? recalcular({ ...a, ...cambios }) : a)))
    setError('')
  }

  const elegirProducto = (i, codigo) => {
    const p = productos.find((x) => x.codigo === codigo)
    if (!p) return setFila(i, { ...FILA_VACIA })
    setFila(i, {
      codigo: p.codigo,
      descripcion: nombreProducto(p),
      kilosCaja: Number(p.pesoCaja) || 0,
      porKilo: false,
      kilosSueltos: '',
      // Sin peso por caja en el kardex ("Peso variado"): los kilos de cada caja se capturan al vender.
      pesoVariado: !(Number(p.pesoCaja) > 0),
      precioKilo: precioDe(p) ?? 0,
      sinPrecio: precioDe(p) == null,
      desc: 0,
      cantCajas: 1,
      rendimiento: false,
      stockDisponible: stockDe(codigo),
    })
  }

  // Al corregir: llena el formulario con la venta guardada una vez que hay productos e inventario para calcular el stock.
  const precargada = useRef(false)
  useEffect(() => {
    if (!editando || precargada.current || productos.length === 0 || ubicacionesTodas.length === 0 || empresas.length === 0)
      return
    precargada.current = true
    const v = ventaEditar

    // Un renglón por producto, precio e inventario (una venta guarda un renglón por lote).
    const grupos = new Map()
    for (const d of v.detalles || []) {
      if (!d.producto) continue
      const rendimiento = ubicacionesTodas.some((u) => Number(u.idExistencia) === Number(d.idExistencia) && u.esRendimiento)
      const clave = `${d.producto}|${d.precioKilo ?? ''}|${rendimiento}`
      const g = grupos.get(clave) || { codigo: d.producto, precioKilo: d.precioKilo, rendimiento, kilos: 0 }
      g.kilos += Number(d.kilos || 0)
      grupos.set(clave, g)
    }
    const filas = [...grupos.values()].map((g) => {
      const p = productos.find((x) => x.codigo === g.codigo)
      const pesoCaja = Number(p?.pesoCaja) || 0
      const cajas = pesoCaja > 0 ? g.kilos / pesoCaja : 0
      // Si los kilos no son cajas completas (p. ej. cambió el peso por caja), se toma todo como una sola caja.
      const cajasCompletas = pesoCaja > 0 && Math.abs(cajas - Math.round(cajas)) < 0.0005
      // Kilos que no son cajas completas (se vendió de una caja abierta): el renglón queda "por kilo".
      const porKilo = pesoCaja > 0 && !cajasCompletas
      return recalcular({
        ...FILA_VACIA,
        codigo: g.codigo,
        descripcion: nombreProducto(p, g.codigo),
        kilosCaja: cajasCompletas || porKilo ? pesoCaja : g.kilos,
        porKilo,
        kilosSueltos: porKilo ? g.kilos : '',
        pesoVariado: !(pesoCaja > 0),
        precioKilo: g.precioKilo != null ? Number(g.precioKilo) : Number(p?.precioKilo) || 0,
        cantCajas: cajasCompletas ? Math.round(cajas) : 1,
        rendimiento: g.rendimiento,
        stockDisponible: stockDe(g.codigo, g.rendimiento),
      })
    })
    if (filas.length) setArticulos(filas)

    if (esMayoreo || v.idCliente) {
      setCliente(v.cliente || '')
      setIdCliente(v.idCliente)
    } else {
      setCliente(v.cliente && v.cliente !== 'Público en general' ? v.cliente : '')
    }
    setDescuento(v.descuento ? String(Number(v.descuento)) : '')
    if (v.estado) setEstado(v.estado)
    if (v.lugarEntrega && ENTREGAS.includes(v.lugarEntrega)) setLugarEntrega(v.lugarEntrega)
    const pago = v.formaPago || ''
    if (pago.startsWith('Tarjeta')) {
      setTipoPago('Tarjeta')
      setSubtipoTarjeta(pago.includes('Debito') ? 'Debito' : 'Credito')
    } else if (PAGOS.includes(pago)) setTipoPago(pago)
    if (pago === 'Dolares' && v.tipoCambio) setTipoCambio(String(Number(v.tipoCambio)))
    if (v.efectivoRecibido != null) setEfectivoRecibido(String(Number(v.efectivoRecibido)))
    // Mayoreo: la fecha y hora de entrega que se guardaron (las ventas de antes no la tienen: se muestra la de registro).
    if (v.fechaEntrega || v.fechaRegistro) {
      const f = new Date(v.fechaEntrega || v.fechaRegistro)
      const dos = (n) => String(n).padStart(2, '0')
      setFecha(`${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`)
      setHora(`${dos(f.getHours())}:${dos(f.getMinutes())}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editando, productos, ubicacionesTodas, empresas, ubicaciones])

  const agregarFila = () => setArticulos((p) => [...p, { ...FILA_VACIA }])
  const quitarFila = (i) => setArticulos((p) => (p.length === 1 ? p : p.filter((_, idx) => idx !== i)))

  const subtotal = useMemo(() => articulos.reduce((s, a) => s + (a.importe || 0), 0), [articulos])
  const descuentoPct = esMayoreo ? 0 : Math.min(100, Math.max(0, Number(descuento) || 0))
  const montoDescuento = Math.round(subtotal * descuentoPct) / 100
  const total = Math.round((subtotal - montoDescuento) * 100) / 100
  // Mayoreo: el descuento va por producto. Se juntan los renglones con descuento para confirmarlos antes de cerrar.
  const lineasConDescuento = esMayoreo ? articulos.filter((a) => a.codigo && Number(a.desc) > 0) : []
  const sinDescuentoDe = (a) => Number(a.cantKilos || 0) * Number(a.precioKilo || 0)
  const montoDescLineas = lineasConDescuento.reduce((acc, a) => acc + (sinDescuentoDe(a) - Number(a.importe || 0)), 0)
  const hayDescuento = esMayoreo ? lineasConDescuento.length > 0 : descuentoPct > 0
  const cambio = Number(efectivoRecibido || 0) - total
  // El botón de cerrar solo se habilita con una forma de pago elegida (y, en efectivo, con lo recibido completo).
  const montosSugeridos = useMemo(() => sugerenciasEfectivo(total), [total])
  const tc = Number(tipoCambio || 0)
  const dolares = tc > 0 ? Math.round((total / tc) * 100) / 100 : 0
  const puedeCerrar =
    !!tipoPago &&
    (tipoPago !== 'Efectivo' || Number(efectivoRecibido || 0) >= total) &&
    (tipoPago !== 'Dolares' || tc > 0)
  const piezasCambio = useMemo(() => desgloseCambio(Math.max(0, cambio)), [cambio])

  // Cliente elegido de la lista (con su correo, al que se manda la nota de venta al cerrar).
  const clienteSel = idCliente ? clientes.find((c) => c.id === idCliente) : null

  const clienteGuardado = (c) => {
    setClientes((lista) => [...lista.filter((x) => x.id !== c.id), c])
    setCliente(c.nombre)
    setIdCliente(c.id)
    setModalCliente(null)
  }

  const buscarCliente = (texto) => {
    setCliente(texto)
    setIdCliente(null)
  }

  // Sugerencias de clientes desde la primera letra: por nombre o RFC (sin importar acentos; varias palabras, todas).
  const sugerencias = useMemo(() => {
    const q = normalizar(cliente)
    if (!q || idCliente) return []
    const palabras = q.split(/\s+/)
    return clientes
      .filter((c) => {
        const t = normalizar(`${c.nombre || ''} ${c.rfc || ''}`)
        return palabras.every((w) => t.includes(w))
      })
      .sort((a, b) => (normalizar(b.nombre).startsWith(q) ? 1 : 0) - (normalizar(a.nombre).startsWith(q) ? 1 : 0))
      .slice(0, 8)
  }, [clientes, cliente, idCliente])

  const elegirCliente = (c) => {
    setCliente(c.nombre)
    setIdCliente(c.id)
  }

  const validar = () => {
    const conProducto = articulos.filter((a) => a.codigo)
    if (conProducto.length === 0) return 'Agrega al menos un artículo con producto'
    if (esMayoreo && !idCliente) return 'Selecciona un cliente de la lista'
    for (const a of conProducto) {
      if (a.porKilo) {
        if (!(Number(a.kilosSueltos) > 0)) return `Escribe los kilos de ${a.codigo}`
      } else {
        if (Number(a.cantCajas) <= 0) return `Cantidad de cajas inválida en ${a.codigo}`
        if (!(Number(a.kilosCaja) > 0)) return `Escribe los kilos por caja de ${a.codigo}`
      }
      if (a.cantKilos > a.stockDisponible)
        return `Stock insuficiente para ${a.codigo} (disponible ${n3(a.stockDisponible)} kg)`
      if (a.sinPrecio)
        return `${a.codigo} no tiene precio en esta sucursal. Pide al administrador que lo ponga en Administración › Precios.`
    }
    if (esMayoreo && (!fecha || !hora)) return 'Indica la fecha y hora de entrega del pedido'
    return ''
  }

  const iniciarCierre = () => {
    const msg = validar()
    if (msg) return toast.advertencia(msg)
    if (hayDescuento) setModalDescuento(true) // un descuento siempre se confirma antes de seguir
    else if (esMayoreo) setModalPago(true)
    else setModalEntrega(true)
  }

  const confirmar = async () => {
    if (!tipoPago) return setError('Selecciona la forma de pago')
    if (tipoPago === 'Efectivo' && Number(efectivoRecibido || 0) < total)
      return setError('El efectivo recibido es menor al total')
    setGuardando(true)
    setError('')
    try {
      const detalles = []
      for (const art of articulos.filter((a) => a.codigo && a.cantKilos > 0)) {
        const ubs = ubicacionesDe(art.codigo, art.rendimiento)
        const sel = seleccionarUbicaciones(ubs, art.cantKilos, art.pesoVariado ? 0 : art.kilosCaja)
        if (!sel) {
          setGuardando(false)
          return setError(`Stock insuficiente para ${art.codigo}`)
        }
        // El precio queda guardado en la venta (con el descuento del renglón, si lo hay) para que no cambie si después se
        // modifica el precio del producto.
        const precioKilo = precioConDescuento(art)
        detalles.push(...sel.map((x) => ({ ...x, precioKilo })))
      }

      const [fp, le, er] = await Promise.all([
        getFormasPago(),
        getLugaresEntrega(),
        getEstadosRecoleccion(),
      ])
      const nombrePago = tipoPago === 'Tarjeta' ? `Tarjeta ${subtipoTarjeta}` : tipoPago
      const idFormaPago = await idCatalogo(fp.data, nombrePago, crearFormaPago)
      const idLugarEntrega = esMayoreo
        ? null
        : await idCatalogo(le.data, lugarEntrega, crearLugarEntrega)
      // El estado de recolección no se usa por ahora: las ventas de mostrador ya no lo llevan.
      const idEstadoRecoleccion = esMayoreo
        ? await idCatalogo(er.data, 'Pendiente', crearEstadoRecoleccion, 'descripcion')
        : null

      const datosVenta = {
        idUsuario: usuario?.id,
        // En mostrador el cliente de la lista es opcional; si no se eligió, se guarda el nombre escrito o "Público en general".
        idCliente: idCliente || null,
        nombreCliente: idCliente ? null : cliente.trim() || 'Público en general',
        idFormaPago,
        idLugarEntrega,
        idEstadoRecoleccion,
        total,
        descuento: descuentoPct > 0 ? descuentoPct : null,
        efectivoRecibido: tipoPago === 'Efectivo' ? Number(efectivoRecibido || 0) : null,
        estado,
        fechaEntrega: esMayoreo && fecha && hora ? `${fecha}T${hora}` : null,
        detalles,
      }
      let idNueva = null
      if (editando) await actualizarVenta(ventaEditar.id, datosVenta)
      else idNueva = (await crearVenta(datosVenta)).data?.id

      // Venta nueva de un cliente con correo: se le manda la nota de venta. Si el correo falla, la venta ya quedó
      // guardada; solo se avisa (se puede reenviar desde el detalle en Ventas).
      const correo = !editando && idNueva && clienteSel?.correo
      if (correo) {
        setEnviandoNota(true)
        try {
          const para = await enviarNotaPorCorreo(idNueva)
          toast.exito(`Venta registrada. Nota enviada a ${para}`)
        } catch (e) {
          toast.advertencia(
            `Venta registrada, pero no se envió la nota por correo. ${e.response?.data?.mensaje || ''} Puedes reenviarla desde Ventas.`,
          )
        }
      } else {
        toast.exito(editando ? `Venta #${ventaEditar.id} corregida` : 'Venta registrada correctamente')
      }
      navigate('/salidas/ventas')
    } catch (e) {
      const msg = e.response?.data?.mensaje || 'No se pudo guardar la venta'
      setError(msg)
      toast.error(msg)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Layout>
      <PageHeader
        titulo={
          editando
            ? `Corregir venta #${ventaEditar.id} (${esMayoreo ? 'mayoreo' : 'mostrador'})`
            : esMayoreo
              ? 'Ventas mayoreo'
              : 'Ventas mostrador'
        }
      />

      <div className="px-6 md:px-10">
        {/* Fila superior */}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div className="relative flex items-center gap-3">
            <span className="text-teal font-semibold text-lg">Nombre cliente:</span>
            <div className="relative">
              <Autocompletar
                className="gm-input-amarillo w-56"
                placeholder={esMayoreo ? 'Escribe aqui' : 'Público en general'}
                texto={cliente}
                onTexto={buscarCliente}
                opciones={sugerencias}
                onElegir={elegirCliente}
                // Si se escribió el nombre completo de un cliente y se sale del campo, queda elegido.
                onCerrar={() => {
                  if (idCliente) return
                  const iguales = clientes.filter((c) => normalizar(c.nombre) === normalizar(cliente))
                  if (iguales.length === 1) elegirCliente(iguales[0])
                }}
                renderOpcion={(c) => (
                  <>
                    <span className="font-semibold">{c.nombre}</span>
                    {c.rfc && <span className="ml-2 text-xs text-gray-400">— {c.rfc}</span>}
                  </>
                )}
                sinResultados={esMayoreo ? 'Ningún cliente coincide. Usa "+ Nuevo" para darlo de alta.' : null}
              />
              {/* Correo al que se manda la nota, para confirmarlo de palabra con el cliente. */}
              {clienteSel && (
                <p className="absolute left-1 top-full mt-0.5 whitespace-nowrap text-xs text-gray-400">
                  {clienteSel.correo
                    ? `${editando ? 'Correo' : 'Se enviará a'}: ${clienteSel.correo}`
                    : 'Sin correo: no se enviará la nota'}
                </p>
              )}
            </div>
            {idCliente && <span className="text-green-600 font-bold">✓</span>}
            <span className="flex items-center gap-2 text-xs">
              <button type="button" className="font-semibold text-marca hover:underline" onClick={() => setModalCliente('nuevo')}>
                + Nuevo
              </button>
              {clienteSel && (
                <button type="button" className="font-semibold text-marca hover:underline" onClick={() => setModalCliente(clienteSel)}>
                  Editar
                </button>
              )}
            </span>
          </div>

          {esMayoreo ? (
            <div className="flex items-center gap-4">
              <label className="text-teal font-semibold">
                Entrega:{' '}
                <input
                  type="date"
                  className="gm-input-amarillo inline-block w-40 font-bold text-black"
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                />
              </label>
              <label className="text-teal font-semibold">
                Hora:{' '}
                <input
                  type="time"
                  className="gm-input-amarillo inline-block w-28"
                  value={hora}
                  onChange={(e) => setHora(e.target.value)}
                />
              </label>
              <label className="text-teal font-semibold">
                Estado:{' '}
                <select
                  className="gm-input-amarillo inline-block w-40 font-bold text-black"
                  value={estado}
                  onChange={(e) => setEstado(e.target.value)}
                >
                  <option value="Programada">Programada</option>
                  <option value="Pendiente entrega">Pendiente entrega</option>
                </select>
              </label>
            </div>
          ) : null}

          <AgregarBoton onClick={agregarFila}>Articulo</AgregarBoton>
        </div>

        <p className="mb-2 text-xs text-gray-400">
          {misLocaciones.length
            ? `El stock disponible es únicamente el de ${misLocaciones.length === 1 ? 'tu locación' : 'tus locaciones'} (${misLocaciones.map((l) => l.nombre).join(', ')}).`
            : 'El stock disponible es únicamente el de nuestro inventario (Granjamar/Conpaq).'}
        </p>

        {/* Tabla de artículos */}
        <div className="overflow-x-auto">
          <table className="gm-tabla">
            <thead>
              <tr>
                <th>Cant. Cajas</th>
                <th>Codigo</th>
                <th>Descripcion</th>
                <th className="text-right">Kilos x Caja</th>
                <th className="text-right">Precio x Kilo</th>
                {esMayoreo && <th className="text-right">Desc %</th>}
                <th className="text-right">Precio x caja</th>
                <th className="text-right">Cant. Kilos</th>
                <th className="text-right">Importe</th>
                <th aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {articulos.map((art, i) => {
                const excede = art.codigo && art.cantKilos > art.stockDisponible
                const delProducto = art.codigo ? ubicacionesDe(art.codigo, art.rendimiento) : []
                const abiertas =
                  art.codigo && !art.pesoVariado
                    ? cajasAbiertas(delProducto.filter((u) => !estaCaducado(u)), art.kilosCaja)
                    : []
                const kilosAbiertos = abiertas.reduce((acc, u) => acc + u.sueltos, 0)
                // Los lotes caducados se venden al último: se avisa si esta venta ya alcanza a tomar de ellos.
                const caducados = kilosCaducados(delProducto)
                const tomaCaducado = !excede && caducados > 0 && art.cantKilos > art.stockDisponible - caducados + 0.0005
                return (
                  <tr key={i} className={excede ? 'bg-red-50' : ''}>
                    <td>
                      {art.porKilo ? (
                        <span className="block w-20 text-center text-sm text-gray-500">—</span>
                      ) : (
                        <input
                          type="number"
                          min="1"
                          max={art.codigo && art.kilosCaja > 0 ? Math.floor(art.stockDisponible / art.kilosCaja) : undefined}
                          className="w-20 rounded border border-gray-300 px-2 py-1 text-center"
                          value={art.cantCajas}
                          onChange={(e) => setFila(i, { cantCajas: e.target.value })}
                        />
                      )}
                      {art.codigo && !art.pesoVariado && (
                        <label className="mt-1 flex items-center gap-1 text-xs text-gray-600">
                          <input
                            type="checkbox"
                            checked={art.porKilo}
                            onChange={(e) => setFila(i, { porKilo: e.target.checked, kilosSueltos: '' })}
                          />
                          Por kilo
                        </label>
                      )}
                    </td>
                    <td>
                      <BuscadorProducto
                        className="w-28 rounded border border-gray-300 px-2 py-1 text-sm"
                        productos={productos}
                        value={art.codigo}
                        onChange={(codigo) => elegirProducto(i, codigo)}
                      />
                    </td>
                    <td className="text-sm">
                      {art.descripcion || '—'}
                      {art.codigo && (
                        <div className="mt-1">
                          {(art.rendimiento || stockDe(art.codigo, true) > 0) && (
                            <select
                              className="mb-1 block rounded border border-gray-300 px-1 py-0.5 text-xs font-semibold text-teal"
                              aria-label={`Inventario del que sale ${art.codigo}`}
                              value={art.rendimiento ? 'rendimientos' : 'conpaq'}
                              onChange={(e) => {
                                const rendimiento = e.target.value === 'rendimientos'
                                const p = productos.find((x) => x.codigo === art.codigo)
                                const precio = p ? precioDe(p, rendimiento) : null
                                setFila(i, {
                                  rendimiento,
                                  stockDisponible: stockDe(art.codigo, rendimiento),
                                  // Al corregir una venta se respeta el precio con el que se vendió.
                                  ...(editando ? {} : { precioKilo: precio ?? 0, sinPrecio: precio == null }),
                                })
                              }}
                            >
                              <option value="conpaq">Conpaq ({n3(stockDe(art.codigo))} kg)</option>
                              <option value="rendimientos">Rendimientos ({n3(stockDe(art.codigo, true))} kg)</option>
                            </select>
                          )}
                          <BadgeStock kilos={art.stockDisponible} insuficiente={excede} />
                          {abiertas.length > 0 && (
                            <div className="mt-1 text-xs font-semibold text-amber-700">
                              Caja abierta: {n3(kilosAbiertos)} kg sueltos
                              {abiertas.length > 1 ? ` (${abiertas.length} cajas)` : ''}. Se venden primero.
                            </div>
                          )}
                          {caducados > 0 && (
                            <div className={`mt-1 text-xs font-semibold ${tomaCaducado ? 'text-red-700' : 'text-amber-700'}`}>
                              {tomaCaducado
                                ? `Esta venta incluye ${n3(art.cantKilos - (art.stockDisponible - caducados))} kg de lote caducado.`
                                : `Hay ${n3(caducados)} kg caducados (se venden al último).`}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="text-right text-sm">
                      {art.pesoVariado ? (
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          aria-label={`Kilos por caja de ${art.codigo}`}
                          placeholder="kg"
                          className="w-24 rounded border border-gray-300 px-2 py-1 text-right"
                          value={art.kilosCaja || ''}
                          onChange={(e) => setFila(i, { kilosCaja: e.target.value })}
                        />
                      ) : (
                        n3(art.kilosCaja)
                      )}
                    </td>
                    <td className="text-right text-sm">
                      {art.codigo && art.sinPrecio ? (
                        <span className="font-semibold text-red-700" title="Pide al administrador que le ponga precio en Administración › Precios">
                          Sin precio
                        </span>
                      ) : (
                        money(art.precioKilo)
                      )}
                    </td>
                    {esMayoreo && (
                      <td className="text-right">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          className="w-16 rounded border border-gray-300 px-2 py-1 text-right"
                          value={art.desc}
                          onChange={(e) => setFila(i, { desc: e.target.value })}
                        />
                      </td>
                    )}
                    <td className="text-right text-sm">{money(art.precioCaja)}</td>
                    <td className="text-right text-sm font-medium">
                      {art.porKilo ? (
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          aria-label={`Kilos de ${art.codigo}`}
                          placeholder="kg"
                          className="w-24 rounded border border-gray-300 px-2 py-1 text-right"
                          value={art.kilosSueltos}
                          onChange={(e) => setFila(i, { kilosSueltos: e.target.value })}
                        />
                      ) : (
                        n3(art.cantKilos)
                      )}
                    </td>
                    <td className="text-right font-semibold text-marca">{money(art.importe)}</td>
                    <td className="text-right">
                      <button
                        onClick={() => quitarFila(i)}
                        className="text-cancelar hover:brightness-90 text-xl"
                        aria-label="Quitar"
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

        {/* Total + acciones */}
        <div className="mt-6 flex flex-wrap items-end justify-end gap-x-8 gap-y-4">
          {!esMayoreo && (
            <div className="flex flex-col items-end gap-2 text-sm font-semibold text-gray-600">
              <span>
                Subtotal <span className="ml-2 text-base text-gray-800">{money(subtotal)}</span>
              </span>
              <label className="flex items-center gap-2">
                Descuento %
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  className="w-20 rounded border border-gray-300 px-2 py-1 text-right text-gray-800"
                  value={descuento}
                  onChange={(e) => {
                    setDescuento(e.target.value)
                    setError('')
                  }}
                />
                {descuentoPct > 0 && <span className="text-base text-red-600">−{money(montoDescuento)}</span>}
              </label>
            </div>
          )}
          <span className="text-2xl font-extrabold">
            <span style={{ color: 'var(--color-cancelar)' }}>Total </span>
            <span className="text-teal">{money(total)}</span>
          </span>
          <button
            onClick={iniciarCierre}
            className="rounded-full bg-purple-300 px-6 py-2 font-bold text-gray-800 transition hover:bg-purple-400"
          >
            {editando ? 'Guardar corrección' : 'Cerrar venta'}
          </button>
        </div>
      </div>

      {/* Confirmación del descuento (mostrador: el de la cuenta; mayoreo: el de cada producto) */}
      <Modal abierto={modalDescuento} onCerrar={() => setModalDescuento(false)} ancho="max-w-sm" titulo="Confirmar descuento">
        <p className="text-sm text-gray-600">Vas a cerrar esta venta con un descuento. Revisa que sea correcto:</p>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-gray-500">Subtotal</dt>
            <dd className="font-semibold">{money(esMayoreo ? subtotal + montoDescLineas : subtotal)}</dd>
          </div>
          {esMayoreo ? (
            lineasConDescuento.map((a, i) => (
              <div key={i} className="flex justify-between">
                <dt className="text-gray-500">
                  Descuento {a.codigo} ({Number(a.desc)}%)
                </dt>
                <dd className="font-semibold text-red-600">−{money(sinDescuentoDe(a) - Number(a.importe || 0))}</dd>
              </div>
            ))
          ) : (
            <div className="flex justify-between">
              <dt className="text-gray-500">Descuento ({descuentoPct}%)</dt>
              <dd className="font-semibold text-red-600">−{money(montoDescuento)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-gray-200 pt-2 text-base">
            <dt className="font-bold">Total a cobrar</dt>
            <dd className="font-extrabold text-teal">{money(total)}</dd>
          </div>
        </dl>
        <div className="mt-6 flex gap-3">
          <button className="gm-btn-cancelar flex-1" onClick={() => setModalDescuento(false)}>
            Corregir
          </button>
          <button
            className="gm-btn-guardar flex-1"
            onClick={() => {
              setModalDescuento(false)
              if (esMayoreo) setModalPago(true)
              else setModalEntrega(true)
            }}
          >
            Confirmar descuento
          </button>
        </div>
      </Modal>

      {/* Modal entrega (solo mostrador) */}
      <Modal abierto={modalEntrega} onCerrar={() => setModalEntrega(false)} variante="cyan" ancho="max-w-sm" titulo="Entrega:">
        {ENTREGAS.map((l) => (
          <label key={l} className="mb-3 flex items-center gap-3 cursor-pointer">
            <input type="radio" name="entrega" checked={lugarEntrega === l} onChange={() => setLugarEntrega(l)} />
            {l}
          </label>
        ))}
        <div className="mt-4 flex gap-3">
          <button className="gm-btn-cancelar flex-1" onClick={() => setModalEntrega(false)}>
            Cancelar
          </button>
          <button
            className="gm-btn-guardar flex-1"
            onClick={() => {
              setModalEntrega(false)
              setModalPago(true)
            }}
          >
            Continuar
          </button>
        </div>
      </Modal>

      {/* Modal pago */}
      <Modal abierto={modalPago} onCerrar={() => setModalPago(false)} variante="cyan" ancho="max-w-xl" titulo="Forma de pago">
        {/* Total a cobrar */}
        <div className="mb-5 rounded-2xl bg-white/70 px-5 py-4 text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Total a cobrar</p>
          <p className="text-4xl font-extrabold text-teal">{money(total)}</p>
        </div>

        {/* Formas de pago */}
        <div className="mb-5 grid grid-cols-4 gap-2 sm:grid-cols-7">
          {PAGOS.map((t) => {
            const activo = tipoPago === t
            return (
              <button
                key={t}
                type="button"
                aria-pressed={activo}
                onClick={() => {
                  setTipoPago(t)
                  setError('')
                }}
                className={`flex flex-col items-center gap-1.5 rounded-2xl border-2 px-1 py-3 text-xs font-bold transition ${
                  activo
                    ? 'border-marca-oscuro bg-marca text-white shadow-md'
                    : 'border-transparent bg-white/70 text-marca hover:bg-white hover:shadow-sm'
                }`}
              >
                <IconoPago tipo={t} />
                {ROTULO_PAGO[t] || t}
              </button>
            )
          })}
        </div>

        {tipoPago === '' && <p className="mb-5 text-center text-sm text-gray-500">Selecciona cómo va a pagar el cliente.</p>}

        <div className="mb-5 space-y-3">
          {tipoPago === 'Efectivo' && (
            <>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-gray-700">Efectivo recibido</span>
                <div className="flex items-center rounded-xl px-4 py-2" style={{ backgroundColor: 'var(--color-campo-amarillo)' }}>
                  <span className="mr-2 text-lg font-bold text-gray-500">$</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    autoFocus
                    className="w-full bg-transparent text-right text-2xl font-bold outline-none"
                    placeholder="0.00"
                    value={efectivoRecibido}
                    onChange={(e) => setEfectivoRecibido(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && puedeCerrar && !guardando && confirmar()}
                  />
                </div>
              </label>

              {/* Montos rápidos */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setEfectivoRecibido(String(total))}
                  className="rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-teal transition hover:bg-white"
                >
                  Exacto
                </button>
                {montosSugeridos.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setEfectivoRecibido(String(m))}
                    className="rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-marca transition hover:bg-white"
                  >
                    {money(m)}
                  </button>
                ))}
              </div>

              {/* Cambio */}
              <div
                className={`flex items-center justify-between rounded-xl px-4 py-3 ${
                  efectivoRecibido === '' ? 'bg-white/60 text-gray-500' : cambio >= 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'
                }`}
              >
                <span className="text-sm font-semibold">{efectivoRecibido !== '' && cambio < 0 ? 'Faltan' : 'Cambio'}</span>
                <span className="text-2xl font-extrabold">{money(efectivoRecibido === '' ? 0 : Math.abs(cambio))}</span>
              </div>

              {cambio > 0 && piezasCambio.length > 0 && (
                <div className="rounded-xl bg-white/60 px-3 py-2">
                  <p className="mb-1.5 text-xs font-semibold text-gray-500">Entregar:</p>
                  <div className="flex flex-wrap gap-2">
                    {piezasCambio.map((p) => (
                      <span key={p.valor} className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                        {p.cantidad} × {money(p.valor)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {tipoPago === 'Tarjeta' && (
            <div className="grid grid-cols-2 gap-1 rounded-full bg-white/70 p-1" role="radiogroup" aria-label="Tipo de tarjeta">
              {['Credito', 'Debito'].map((sub) => (
                <button
                  key={sub}
                  type="button"
                  role="radio"
                  aria-checked={subtipoTarjeta === sub}
                  onClick={() => setSubtipoTarjeta(sub)}
                  className={`rounded-full py-2 text-sm font-bold transition ${
                    subtipoTarjeta === sub ? 'bg-marca text-white shadow' : 'text-marca hover:bg-white'
                  }`}
                >
                  {sub === 'Credito' ? 'Crédito' : 'Débito'}
                </button>
              ))}
            </div>
          )}

          {tipoPago === 'Dolares' && (
            <>
              <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ backgroundColor: 'var(--color-campo-amarillo)' }}>
                <span className="text-sm font-semibold text-gray-700">Tipo de cambio</span>
                <span className="text-2xl font-bold text-gray-700">
                  {tc > 0 ? '$' + tc.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-green-100 px-4 py-3 text-green-700">
                <span className="text-sm font-semibold">El cliente paga</span>
                <span className="text-2xl font-extrabold">
                  {tc > 0 ? 'US$' + dolares.toLocaleString('es-MX', { minimumFractionDigits: 2 }) : '—'}
                </span>
              </div>
            </>
          )}

          {tipoPago === 'Cheque' && (
            <p className="rounded-xl bg-white/60 px-4 py-3 text-sm text-gray-600">
              Revisa que el cheque esté a nombre de la empresa y por la cantidad correcta.
            </p>
          )}

          {(tipoPago === 'SPEI' || tipoPago === 'Credito' || tipoPago === 'Pendiente') && (
            <p className="rounded-xl bg-white/60 px-4 py-3 text-sm text-gray-600">
              {tipoPago === 'SPEI'
                ? 'Verifica la transferencia antes de liberar el producto.'
                : tipoPago === 'Credito'
                  ? 'La venta quedará registrada como crédito pendiente de cobro. Entra al corte de caja cuando registres su pago en Ventas.'
                  : 'La venta quedará pendiente de pago. Entra al corte de caja cuando registres su pago en Ventas.'}
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="flex gap-3">
          <button className="gm-btn-cancelar flex-1" onClick={() => setModalPago(false)}>
            Cancelar
          </button>
          <button
            onClick={confirmar}
            disabled={guardando || !puedeCerrar}
            className="flex-1 rounded-full bg-purple-400 py-2.5 font-bold text-white transition hover:bg-purple-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {enviandoNota ? 'Enviando nota…' : guardando ? 'Guardando…' : editando ? 'Guardar corrección' : 'Cerrar venta'}
          </button>
        </div>
      </Modal>

      <ModalCliente
        abierto={!!modalCliente}
        cliente={modalCliente === 'nuevo' ? null : modalCliente}
        onCerrar={() => setModalCliente(null)}
        onGuardado={clienteGuardado}
      />
    </Layout>
  )
}
