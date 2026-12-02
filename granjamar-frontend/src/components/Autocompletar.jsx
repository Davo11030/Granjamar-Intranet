import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// Quita acentos y mayúsculas para comparar ("camaron" encuentra "Camarón").
export const normalizar = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

// Campo de texto con una lista pequeña de sugerencias que se va filtrando conforme se teclea. La lista se dibuja en
// document.body con posición fija, así no la recortan las tablas con scroll ni las ventanas (modales). Se maneja también
// con el teclado: ↑ ↓ para moverse, Enter para elegir, Esc para cerrar.
//   texto / onTexto: lo escrito en el campo (controlado por quien lo usa).
//   opciones: las sugerencias ya filtradas para ese texto. claveDe(o) da su key; renderOpcion(o) cómo se ve.
//   onElegir(o): al elegir una. onCerrar(): la lista se cerró sin elegir (al salir del campo o con Esc).
//   sinResultados: texto cuando nada coincide (null = no mostrar la lista).
export default function Autocompletar({
  texto,
  onTexto,
  opciones,
  onElegir,
  onCerrar,
  claveDe = (o) => o.id,
  renderOpcion,
  className = '',
  placeholder,
  disabled = false,
  sinResultados = 'Sin coincidencias',
  ancho = 288,
  ...resto
}) {
  const ref = useRef(null)
  const [abierta, setAbierta] = useState(false)
  const [activa, setActiva] = useState(0)
  const [pos, setPos] = useState(null)

  const colocar = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const alto = Math.min(256, Math.max(opciones.length, 1) * 40 + 8)
    const arriba = window.innerHeight - r.bottom < alto + 8 && r.top > alto + 8
    const w = Math.max(r.width, ancho)
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)),
      top: arriba ? r.top - alto - 4 : r.bottom + 4,
      width: w,
    })
  }

  useLayoutEffect(() => {
    if (abierta) colocar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierta, opciones.length, texto])

  // Con posición fija, si la página (o una tabla) se desplaza, la lista deja de coincidir con su campo: se recoloca.
  useEffect(() => {
    if (!abierta) return
    const mover = () => colocar()
    window.addEventListener('scroll', mover, true)
    window.addEventListener('resize', mover)
    return () => {
      window.removeEventListener('scroll', mover, true)
      window.removeEventListener('resize', mover)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierta])

  useEffect(() => setActiva(0), [texto])

  const cerrar = () => {
    setAbierta(false)
    onCerrar?.()
  }

  const elegir = (o) => {
    setAbierta(false)
    onElegir(o)
  }

  const teclas = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!abierta) return setAbierta(true)
      setActiva((a) => Math.min(a + 1, opciones.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiva((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (abierta && opciones[activa]) {
        e.preventDefault()
        elegir(opciones[activa])
      }
    } else if (e.key === 'Escape') {
      if (abierta) {
        e.preventDefault()
        cerrar()
      }
    } else if (e.key === 'Tab') {
      if (abierta) cerrar()
    }
  }

  // Que la opción marcada con el teclado se vea aunque la lista tenga scroll.
  const listaRef = useRef(null)
  useEffect(() => {
    listaRef.current?.children[activa]?.scrollIntoView?.({ block: 'nearest' })
  }, [activa])

  const mostrar = abierta && !disabled && pos && (opciones.length > 0 || (texto.trim() && sinResultados))

  return (
    <>
      <input
        ref={ref}
        className={className}
        placeholder={placeholder}
        disabled={disabled}
        value={texto}
        autoComplete="off"
        role="combobox"
        aria-expanded={!!mostrar}
        onChange={(e) => {
          onTexto(e.target.value)
          setAbierta(true)
        }}
        onFocus={(e) => {
          e.target.select()
          setAbierta(true)
        }}
        onBlur={() => abierta && cerrar()}
        onKeyDown={teclas}
        {...resto}
      />
      {mostrar &&
        createPortal(
          <ul
            ref={listaRef}
            role="listbox"
            className="fixed z-[70] max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
            style={{ left: pos.left, top: pos.top, width: pos.width }}
          >
            {opciones.length === 0 ? (
              <li className="px-4 py-2 text-sm text-gray-400">{sinResultados}</li>
            ) : (
              opciones.map((o, i) => (
                <li
                  key={claveDe(o)}
                  role="option"
                  aria-selected={i === activa}
                  // mousedown (y no click) para elegir antes de que el campo pierda el foco y cierre la lista.
                  onMouseDown={(e) => {
                    e.preventDefault()
                    elegir(o)
                  }}
                  onMouseEnter={() => setActiva(i)}
                  className={`cursor-pointer px-4 py-2 text-left text-sm ${i === activa ? 'bg-[color:var(--color-panel-login)]' : ''}`}
                >
                  {renderOpcion(o)}
                </li>
              ))
            )}
          </ul>,
          document.body,
        )}
    </>
  )
}
