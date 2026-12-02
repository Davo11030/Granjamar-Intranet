// Folio de una venta tal como sale en la nota de venta: el número de la venta con ceros a la izquierda (000123).
// Va en un archivo aparte para que la lista de ventas lo use sin cargar el generador del PDF.
export const folioNota = (id) => String(id ?? '').padStart(6, '0')
