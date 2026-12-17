import api from './config'

// Movimientos con una empresa de resguardo (BBR) con los datos de la "Solicitud de citas".
// datos = { idDireccionDestino, fechaRequerida, horaCita, autoriza, compania, placasCaja, placasTracto, chofer,
//           transporte, factura, observaciones, detalles: [{ idUbicacionOrigen | codigoProducto+lote+caducidad+precioKilo,
//           cajasPorTarima, tarimas, cajas, kilos, almacenaje }] }
export const crearSalidaResguardo = (idEmpresa, datos) => api.post(`/Resguardo/${idEmpresa}/salida`, datos)
export const crearEntradaResguardo = (idEmpresa, datos) => api.post(`/Resguardo/${idEmpresa}/entrada`, datos)
export const crearCompraResguardo = (idEmpresa, datos) => api.post(`/Resguardo/${idEmpresa}/compra`, datos)
// Empresas a las que se les puede comprar (y las que ya no, si conservan compras): [{ id, nombre, tipo, esProveedor }].
export const getProveedores = () => api.get('/Resguardo/proveedores')
export const cancelarMovimientoResguardo = (id) => api.post(`/Resguardo/movimientos/${id}/cancelar`)

// Bitácora: { empresa, movimientos: [...] } del más reciente al más viejo. filtros = { desde, hasta, tipo }.
export const getBitacoraResguardo = (idEmpresa, filtros = {}) => api.get(`/Resguardo/${idEmpresa}/bitacora`, { params: filtros })

// Datos fijos del formato: { cliente, autoriza }.
export const getFormatoResguardo = () => api.get('/Resguardo/formato')
