import api from './config'

// Ingresos a mano al inventario de Rendimientos: [{ id, fechaRegistro, usuario, observaciones, bodega, detalles }].
export const getIngresosRendimientos = () => api.get('/Rendimientos/ingresos')
// datos = { idDireccion, observaciones, detalles: [{ codigoProducto, lote, kilos, caducidad }] }
export const crearIngresoRendimientos = (datos) => api.post('/Rendimientos/ingresos', datos)
export const cancelarIngresoRendimientos = (id) => api.post(`/Rendimientos/ingresos/${id}/cancelar`)
