import api from './config'

export const getVentas = (params) => api.get('/Ventas', { params })
export const getVenta = (id) => api.get(`/Ventas/${id}`)
export const getNotaVenta = (id) => api.get(`/Ventas/${id}/nota-documento`)
export const crearVenta = (datos) => api.post('/Ventas', datos)
export const actualizarVenta = (id, datos) => api.put(`/Ventas/${id}`, datos)
export const cambiarEstadoVenta = (id, datos) => api.put(`/Ventas/${id}/estado`, datos)
export const eliminarVenta = (id, idUsuario) => api.delete(`/Ventas/${id}?idUsuario=${idUsuario}`)

// Catálogos de venta
export const getFormasPago = () => api.get('/CatalogosVenta/formas-pago')
export const crearFormaPago = (nombre) => api.post('/CatalogosVenta/formas-pago', { nombre })
export const getLugaresEntrega = () => api.get('/CatalogosVenta/lugares-entrega')
export const crearLugarEntrega = (nombre) => api.post('/CatalogosVenta/lugares-entrega', { nombre })
export const getEstadosRecoleccion = () => api.get('/CatalogosVenta/estados-recoleccion')
export const crearEstadoRecoleccion = (nombre) =>
  api.post('/CatalogosVenta/estados-recoleccion', { nombre })

// Devuelve el id de un catálogo por nombre; si no existe, lo crea.
export async function idCatalogo(lista, nombre, crearFn, campo = 'nombre') {
  const encontrado = lista.find(
    (x) => (x[campo] || x.nombre || x.descripcion || '').toLowerCase() === nombre.toLowerCase(),
  )
  if (encontrado) return encontrado.id
  const { data } = await crearFn(nombre)
  return data.id
}

// Manda la nota de venta (PDF en base64) al correo del cliente de la venta. Responde { para }.
export const enviarNotaVentaCorreo = (id, pdfBase64) => api.post(`/Ventas/${id}/enviar-nota`, { pdfBase64 })

// Genera la nota de venta PDF de la venta y la envía al correo de su cliente. El generador (jspdf) se carga solo aquí.
export async function enviarNotaPorCorreo(id) {
  const [{ data }, { notaVentaPdfBase64 }] = await Promise.all([getNotaVenta(id), import('../utils/notaVentaPdf')])
  const pdf = await notaVentaPdfBase64(data)
  const r = await enviarNotaVentaCorreo(id, pdf)
  return r.data.para
}

// Cobros: pagos/abonos de ventas a crédito o pendientes y corte de caja.
export const registrarPagoVenta = (id, datos) => api.post(`/Ventas/${id}/pagos`, datos)
export const cancelarPagoVenta = (idPago) => api.delete(`/Ventas/pagos/${idPago}`)
export const getCorteCaja = (params) => api.get('/Ventas/corte', { params })
export const getConfiguracionCorte = () => api.get('/Ventas/corte/configuracion')
export const guardarFacturasPago = (idPago, datos) => api.put(`/Ventas/pagos/${idPago}/facturas`, datos)
