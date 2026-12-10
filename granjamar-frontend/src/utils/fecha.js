const ZONA = 'America/Tijuana'

export const formatearFecha = (fecha) => {
  if (!fecha) return '—'
  return new Date(fecha).toLocaleDateString('es-MX', {
    timeZone: ZONA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  })
}

export const formatearHora = (fecha) => {
  if (!fecha) return '—'
  return new Date(fecha).toLocaleTimeString('es-MX', {
    timeZone: ZONA,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true, // siempre con a.m./p.m. (algunas computadoras usan 24 h por defecto en es-MX)
  })
}

export const formatearFechaHora = (fecha) => {
  if (!fecha) return '—'
  return new Date(fecha).toLocaleString('es-MX', {
    timeZone: ZONA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true, // siempre con a.m./p.m. (algunas computadoras usan 24 h por defecto en es-MX)
  })
}

// Fecha y hora "de pared" que ya viene en hora de Ensenada (sin zona, p. ej. la entrega de mayoreo): se muestra tal cual,
// sin convertir, para que no cambie aunque la computadora tenga otra zona horaria.
export const formatearFechaHoraLocal = (texto) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(texto || ''))
  if (!m) return formatearFechaHora(texto)
  const [, a, mes, d, h, min] = m
  const h12 = Number(h) % 12 || 12
  return `${d}/${mes}/${a}, ${String(h12).padStart(2, '0')}:${min} ${Number(h) < 12 ? 'a.m.' : 'p.m.'}`
}

export const fechaISO = () => {
  return new Date().toISOString()
}

export const fechaHoy = () => {
  return new Date().toLocaleDateString('es-MX', {
    timeZone: ZONA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).split('/').reverse().join('-')
}
// El día (AAAA-MM-DD) en Ensenada de una fecha con hora que manda la API en UTC; sirve para comparar con un <input type="date">.
export const diaLocal = (fecha) => {
  if (!fecha) return ''
  return new Date(fecha).toLocaleDateString('en-CA', { timeZone: ZONA })
}
