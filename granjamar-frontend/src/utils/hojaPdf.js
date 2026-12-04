// Dibuja en un PDF una hoja de Excel ya llenada con ExcelJS, tal como se imprime en Excel: anchos de columna, alturas,
// celdas combinadas, rellenos, bordes, fuentes y formato de números. La usan los documentos que tienen un formato de
// Excel (corte de caja, solicitud de citas) para que el PDF y el Excel sean idénticos.

export const colNum = (l) => [...l].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
export const colLetra = (n) => {
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}
export const leerRango = (txt) => {
  const [a, b = a] = txt.split(':')
  const p = (x) => {
    const m = /^([A-Z]+)(\d+)$/.exec(x)
    return [colNum(m[1]), Number(m[2])]
  }
  const [l, t] = p(a)
  const [r, b2] = p(b)
  return { t, l, b: b2, r }
}
export const textoRango = ({ t, l, b, r }) => `${colLetra(l)}${t}:${colLetra(r)}${b}`

export const anchoPx = (w) => (w == null ? 64 : w < 1 ? Math.round(w * 12) : Math.round(w * 7 + 5))

// Color de ExcelJS → [r, g, b]. "tema" resuelve los colores del tema del formato ({ theme, tint } → [r, g, b] o null).
export const colorDe = (c, porDefecto, tema) => {
  if (!c) return porDefecto
  if (c.argb) {
    const h = c.argb.slice(-6)
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  }
  if (c.theme != null && tema) {
    const t = tema(c)
    if (t) return t
  }
  if (c.theme === 0) return [255, 255, 255]
  if (c.theme === 1) return [0, 0, 0]
  return porDefecto
}

export const valorDe = (v) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v || 'formula' in v) return v.result ?? 0 // ExcelJS no guarda el resultado cuando es 0
    if (v.richText) return v.richText.map((x) => x.text).join('')
  }
  return v
}

export const leerComoDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = reject
    r.readAsDataURL(blob)
  })

// Inserta "extra" renglones copiando el renglón "ultimo" (con su formato), recorriendo las celdas combinadas de abajo.
export function insertarRenglones(ws, ultimo, extra) {
  const abajo = ws.model.merges.map(leerRango).filter((m) => m.t > ultimo)
  abajo.forEach((m) => ws.unMergeCells(textoRango(m)))
  ws.duplicateRow(ultimo, extra, true)
  abajo.forEach((m) => ws.mergeCells(textoRango({ ...m, t: m.t + extra, b: m.b + extra })))
}

// opciones:
//   ultimaFila, columnas       hasta dónde se dibuja (renglón y número de columnas desde A)
//   orientacion                'portrait' | 'landscape' (tamaño carta)
//   margen                     en puntos
//   mostrar(valor, numFmt)     → null | { texto, numero?, pesos? } — cómo se ve el valor de una celda
//   tema(color)                colores del tema del formato
//   imagenes                   [{ data (dataURL), formato, col, row, width, height }] en la primera hoja (col/row desde 0)
//   repetir                    [desde, hasta] renglones de encabezado que se repiten arriba de cada hoja siguiente
export async function hojaAPdf(ws, opciones) {
  const { ultimaFila, columnas: NC, orientacion = 'portrait', margen = 0.315 * 72, mostrar, tema, imagenes = [], repetir } = opciones
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: orientacion })
  const ANCHO = doc.internal.pageSize.getWidth()
  const ALTO = doc.internal.pageSize.getHeight()
  const MARGEN = margen
  const anchos = Array.from({ length: NC }, (_, i) => anchoPx(ws.getColumn(i + 1).width) * 0.75)
  const esc = Math.min(1, (ANCHO - 2 * MARGEN) / anchos.reduce((a, b) => a + b, 0))
  const xs = [null, (ANCHO - anchos.reduce((a, b) => a + b, 0) * esc) / 2]
  for (let c = 1; c <= NC; c++) xs[c + 1] = xs[c] + anchos[c - 1] * esc
  const alto = (r) => (ws.getRow(r).height || 15) * esc

  // Renglones por hoja: cada hoja es un Map renglón → y. Los renglones de "repetir" se vuelven a poner arriba.
  const hojas = [new Map()]
  let y = MARGEN
  for (let r = 1; r <= ultimaFila; r++) {
    if (y + alto(r) > ALTO - MARGEN && r > 1) {
      hojas.push(new Map())
      y = MARGEN
      if (repetir && r > repetir[1])
        for (let k = repetir[0]; k <= repetir[1]; k++) {
          hojas[hojas.length - 1].set(k, y)
          y += alto(k)
        }
    }
    hojas[hojas.length - 1].set(r, y)
    y += alto(r)
  }

  // Celdas combinadas
  const combinada = {}
  for (const m of ws.model.merges.map(leerRango))
    for (let r = m.t; r <= m.b; r++) for (let c = m.l; c <= m.r; c++) combinada[`${r},${c}`] = m

  const linea = (x1, y1, x2, y2, lado) => {
    const estilo = lado.style
    doc.setDrawColor(...colorDe(lado.color, [0, 0, 0], tema))
    doc.setLineDashPattern(estilo === 'dotted' || estilo === 'hair' ? [0.6, 0.8] : estilo?.startsWith('dash') ? [2, 1] : [], 0)
    doc.setLineWidth({ hair: 0.3, thin: 0.45, medium: 1.1, thick: 1.6, double: 0.35 }[estilo] ?? 0.45)
    doc.line(x1, y1, x2, y2)
  }

  hojas.forEach((ys, pg) => {
    if (pg > 0) doc.addPage()
    const filas = [...ys.keys()]
    const caja = (r, c) => {
      const m = combinada[`${r},${c}`]
      if (!m) return { x: xs[c], y: ys.get(r), w: xs[c + 1] - xs[c], h: alto(r) }
      let h = 0
      for (let k = m.t; k <= Math.min(m.b, ultimaFila) && ys.has(k); k++) h += alto(k)
      return { x: xs[m.l], y: ys.get(m.t), w: xs[m.r + 1] - xs[m.l], h }
    }
    // La celda que dibuja una combinada es su esquina superior izquierda (o su primer renglón en esta hoja).
    const esPrincipal = (r, c) => {
      const m = combinada[`${r},${c}`]
      return !m || (m.l === c && (m.t === r || (!ys.has(m.t) && r === filas.find((k) => k >= m.t))))
    }
    const cajaPrincipal = (r, c) => {
      const m = combinada[`${r},${c}`]
      if (!m || ys.has(m.t)) return caja(r, c)
      let h = 0
      for (let k = r; k <= Math.min(m.b, ultimaFila) && ys.has(k); k++) h += alto(k)
      return { x: xs[m.l], y: ys.get(r), w: xs[m.r + 1] - xs[m.l], h }
    }

    // 1) Rellenos
    for (const r of filas)
      for (let c = 1; c <= NC; c++) {
        if (!esPrincipal(r, c)) continue
        const f = ws.getCell(r, c).fill
        if (f?.type !== 'pattern' || f.pattern !== 'solid') continue
        const color = colorDe(f.fgColor, null, tema)
        if (!color || color.every((x) => x === 255)) continue
        const b = cajaPrincipal(r, c)
        doc.setFillColor(...color)
        doc.rect(b.x, b.y, b.w, b.h, 'F')
      }

    // 2) Texto
    for (const r of filas)
      for (let c = 1; c <= NC; c++) {
        if (!esPrincipal(r, c)) continue
        const celda = ws.getCell(r, c)
        const v = mostrar(celda.value, celda.numFmt || '')
        if (!v) continue
        const b = cajaPrincipal(r, c)
        const fuente = celda.font || {}
        let tam = (fuente.size || 11) * esc
        doc.setFont('helvetica', fuente.bold ? 'bold' : 'normal')
        doc.setFontSize(tam)
        doc.setTextColor(...colorDe(fuente.color, [0, 0, 0], tema))
        const al = celda.alignment || {}
        const vert = al.vertical || 'bottom'
        const pad = 2 * esc
        if (v.texto === '•') {
          doc.setFillColor(0, 0, 0)
          doc.circle(b.x + b.w / 2, b.y + b.h / 2, Math.max(0.8, tam * 0.13), 'F')
          continue
        }
        let horiz = al.horizontal
        if (!horiz || horiz === 'general') horiz = v.numero || v.pesos ? 'right' : 'left'
        // Disponible: el texto alineado a la izquierda se sale a las celdas vacías de la derecha (como en Excel).
        let disponible = b.w - 2 * pad
        if (horiz === 'left' && !combinada[`${r},${c}`] && !v.pesos)
          for (let k = c + 1; k <= NC && !combinada[`${r},${k}`] && valorDe(ws.getCell(r, k).value) == null; k++)
            disponible += xs[k + 1] - xs[k]
        if (v.pesos) disponible -= doc.getTextWidth('$ ')
        // Texto largo con "ajustar texto": se parte en renglones si cabe en la altura; si no, se achica.
        let lineas = [v.texto]
        if (al.wrapText && doc.getTextWidth(v.texto) > disponible) {
          lineas = doc.splitTextToSize(v.texto, disponible)
          while (lineas.length * tam * 1.15 > b.h && tam > 3) {
            doc.setFontSize((tam -= 0.2))
            lineas = doc.splitTextToSize(v.texto, disponible)
          }
        } else while (doc.getTextWidth(v.texto) > disponible && tam > 3) doc.setFontSize((tam -= 0.2))
        const altoTexto = (lineas.length - 1) * tam * 1.15
        const yb =
          vert === 'top'
            ? b.y + tam * 0.9
            : vert === 'middle' || vert === 'center'
              ? b.y + b.h / 2 + tam * 0.35 - altoTexto / 2
              : b.y + b.h - tam * 0.25 - altoTexto
        const texto = lineas.length > 1 ? lineas : v.texto
        const opc = lineas.length > 1 ? { lineHeightFactor: 1.15 } : {}
        if (v.pesos) {
          doc.text('$', b.x + pad, yb)
          doc.text(v.texto, b.x + b.w - pad - (v.texto === '-' ? doc.getTextWidth('00') : 0), yb, { align: 'right' })
        } else if (horiz === 'center' || horiz === 'centerContinuous' || horiz === 'fill' || horiz === 'justify')
          doc.text(texto, b.x + b.w / 2, yb, { align: 'center', ...opc })
        else if (horiz === 'right') doc.text(texto, b.x + b.w - pad, yb, { align: 'right', ...opc })
        else doc.text(texto, b.x + pad, yb, opc)
      }

    // 3) Bordes (sin las líneas internas de las celdas combinadas)
    for (const r of filas)
      for (let c = 1; c <= NC; c++) {
        const borde = ws.getCell(r, c).border
        if (!borde) continue
        const m = combinada[`${r},${c}`]
        const x1 = xs[c]
        const x2 = xs[c + 1]
        const y1 = ys.get(r)
        const y2 = ys.get(r) + alto(r)
        const d = 1.1 * esc + 0.4
        const primero = m && (r === m.t || !ys.has(m.t)) && r === filas.find((k) => k >= m.t)
        const lados = [
          ['top', !m || r === m.t || primero, (o) => [x1, y1 + o, x2, y1 + o]],
          ['bottom', !m || r === m.b, (o) => [x1, y2 - o, x2, y2 - o]],
          ['left', !m || c === m.l, (o) => [x1 + o, y1, x1 + o, y2]],
          ['right', !m || c === m.r, (o) => [x2 - o, y1, x2 - o, y2]],
        ]
        for (const [nombre, exterior, coords] of lados) {
          const lado = borde[nombre]
          if (!lado?.style || !exterior) continue
          linea(...coords(0), lado)
          if (lado.style === 'double') linea(...coords(d), lado)
        }
      }

    if (pg === 0)
      for (const img of imagenes) {
        const cx = (col) => xs[Math.floor(col) + 1] + (col % 1) * anchos[Math.floor(col)] * esc
        const ry = (row) => ys.get(Math.floor(row) + 1) + (row % 1) * alto(Math.floor(row) + 1)
        doc.addImage(img.data, img.formato || 'PNG', cx(img.col), ry(img.row), img.width * 0.75 * esc, img.height * 0.75 * esc)
      }
  })
  doc.setLineDashPattern([], 0)
  return doc
}

// Imprime un PDF (en un marco oculto, sin abrir otra pestaña).
export function imprimirPdf(doc) {
  const url = URL.createObjectURL(doc.output('blob'))
  const marco = document.createElement('iframe')
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  marco.src = url
  marco.onload = () => {
    marco.contentWindow?.focus()
    marco.contentWindow?.print()
    setTimeout(() => {
      URL.revokeObjectURL(url)
      marco.remove()
    }, 60000)
  }
  document.body.appendChild(marco)
}

export function descargarBlob(contenido, nombre, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
