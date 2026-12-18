import { useMemo, useState } from 'react'
import Autocompletar, { normalizar } from './Autocompletar'
import { nombreProducto } from '../utils/producto'

const MAX = 8

// Lo que se busca de cada producto: código y su nombre completo (especie, presentación, marca, talla y peso).
const textoDe = (p) => normalizar([p.codigo, nombreProducto(p), p.especie, p.talla, p.marca].filter(Boolean).join(' '))

// Elige un producto escribiendo: conforme se teclea sale una lista corta con los que coinciden (por código, especie,
// talla o marca; varias palabras se buscan todas). Reemplaza al desplegable de códigos. Si se sale del campo sin elegir,
// regresa al producto que ya estaba (o se elige solo si se escribió el código exacto).
export default function BuscadorProducto({ productos, value, onChange, disabled, className = '', placeholder = 'Buscar…' }) {
  const [editando, setEditando] = useState(null) // lo que se está tecleando; null = mostrar el código elegido

  const indice = useMemo(() => (productos || []).map((p) => ({ p, t: textoDe(p), c: normalizar(p.codigo) })), [productos])

  const texto = editando ?? (value || '')
  const opciones = useMemo(() => {
    const q = normalizar(editando ?? '')
    if (!q) return indice.slice(0, MAX).map((x) => x.p)
    const palabras = q.split(/\s+/)
    return indice
      .filter((x) => palabras.every((w) => x.t.includes(w)))
      // Primero los que empiezan con lo escrito en el código, luego el resto.
      .sort((a, b) => (b.c.startsWith(q) ? 1 : 0) - (a.c.startsWith(q) ? 1 : 0))
      .slice(0, MAX)
      .map((x) => x.p)
  }, [indice, editando])

  return (
    <Autocompletar
      texto={texto}
      onTexto={setEditando}
      opciones={opciones}
      claveDe={(p) => p.codigo}
      onElegir={(p) => {
        setEditando(null)
        if (p.codigo !== value) onChange(p.codigo)
      }}
      onCerrar={() => {
        const exacto = editando && indice.find((x) => x.c === normalizar(editando))
        setEditando(null)
        if (exacto && exacto.p.codigo !== value) onChange(exacto.p.codigo)
      }}
      renderOpcion={(p) => (
        <>
          <span className="font-semibold">{p.codigo}</span>
          <span className="ml-2 text-xs text-gray-500">
            {nombreProducto(p)}
          </span>
        </>
      )}
      disabled={disabled}
      placeholder={placeholder}
      className={className}
      sinResultados="Ningún producto coincide"
    />
  )
}
