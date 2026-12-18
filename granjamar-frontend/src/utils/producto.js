// Nombre con el que se muestra un producto: el que arma el sistema (especie + presentación + marca + talla + peso por
// caja). Si todavía no lo tiene, se arma aquí con lo que haya.
export function nombreProducto(p, codigo = '') {
  if (!p) return codigo
  if (p.nombre) return p.nombre
  const partes = [p.especie, ...(p.presentaciones || []), p.marca, p.talla, Number(p.pesoCaja) > 0 ? `${Number(p.pesoCaja)} kg` : null]
  return partes.filter(Boolean).join(' ') || p.codigo || codigo
}

// Precio por kilo del producto en una sucursal (locación = dirección de Granjamar): el de esa sucursal o, si no tiene,
// el general. null = sin precio (no se puede vender ahí).
export function precioEnSucursal(p, idDireccion) {
  if (!p) return null
  const propio = (p.preciosSucursal || []).find((x) => Number(x.idDireccion) === Number(idDireccion))
  const precio = propio ? Number(propio.precioKilo) : p.precioKilo != null ? Number(p.precioKilo) : null
  return precio > 0 ? precio : null
}
