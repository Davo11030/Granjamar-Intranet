import api from './config'
// Precios por sucursal (solo administrador): { locaciones, productos: [{ codigo, nombre, precioGeneral, precios }] }
export const getPrecios = () => api.get('/Precios')
// Lista de { codigo, idDireccion (null = general), precioKilo (null = quitar) }
export const guardarPrecios = (cambios) => api.put('/Precios', cambios)
export const getLocacionesPrecio = () => api.get('/Precios/locaciones')
