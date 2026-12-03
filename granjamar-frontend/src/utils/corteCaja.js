import { diaLocal } from './fecha'
import plantillaUrl from '../assets/formato-corte-caja.xlsx?url'
import logoUrl from '../assets/logo-granjamar.png'

// Corte de caja con el formato de depósitos a bancos: un renglón por cobro (venta de contado o pago/abono de un
// crédito) con su tipo de pago, factura, remisión, CTA, dólares, parcial, depósito y saldo acumulado. Lo usan la
// pantalla, el PDF y el Excel, así los tres dicen lo mismo.

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// "2026-11-30" (o una fecha con hora de la API) → "30-nov-26", el día de Ensenada.
export const fechaCorta = (f) => {
  if (!f) return ''
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : diaLocal(f)
  const [a, m, d] = dia.split('-')
  return `${d}-${MESES[Number(m) - 1]}-${a.slice(-2)}`
}

// Columnas de "Tipo de pago" del formato. Los dólares no llevan punto: van en su propia columna.
export const TIPOS = [
  { clave: 'CH', rotulo: 'Cheques' },
  { clave: 'EFE', rotulo: 'Efectivo' },
  { clave: 'TC', rotulo: 'Tarjeta crédito' },
  { clave: 'TD', rotulo: 'Tarjeta débito' },
  { clave: 'SPEI', rotulo: 'SPEI' },
]

const normal = (t) =>
  String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()

export const tipoDe = (formaPago) => {
  const n = normal(formaPago)
  if (n.startsWith('efectivo')) return 'EFE'
  if (n.startsWith('cheque')) return 'CH'
  if (n.startsWith('tarjeta deb')) return 'TD'
  if (n.startsWith('tarjeta')) return 'TC'
  if (n.startsWith('spei') || n.startsWith('transfer')) return 'SPEI'
  if (n.startsWith('dolar')) return 'DLS'
  return 'OTRO'
}

// cobros = GET /Ventas/corte. anticipos = "Anticipos anteriores" escritos en el corte.
export function armarCorte(cobros, anticipos = 0) {
  const filas = []
  const totales = { CH: 0, EFE: 0, TC: 0, TD: 0, SPEI: 0, DLS: 0, OTRO: 0, dolares: 0, total: 0 }
  let saldo = 0
  for (const c of cobros) {
    const tipo = tipoDe(c.formaPago)
    const monto = Number(c.monto || 0)
    totales[tipo] += monto
    totales.total += monto
    if (tipo === 'DLS') totales.dolares += Number(c.montoDolares || 0)
    saldo += monto
    const facturas = c.facturas?.length
      ? c.facturas
      : [{ serieFactura: c.serieFacturaDefault, factura: '', serieRemision: c.serieRemisionDefault, remision: '', importe: null }]
    facturas.forEach((f, i) => {
      filas.push({
        clave: `${c.idPago}-${i}`,
        idPago: c.idPago,
        idVenta: c.idVenta,
        primera: i === 0,
        fecha: c.fecha,
        cliente: c.cliente,
        tipo,
        serieFactura: f.serieFactura || '',
        factura: f.factura || '',
        serieRemision: f.serieRemision || '',
        remision: f.remision || '',
        cuenta: c.cuenta || '',
        dolares: i === 0 && tipo === 'DLS' ? Number(c.montoDolares || 0) : null,
        tipoCambio: c.tipoCambio,
        parcial: f.importe != null ? Number(f.importe) : null,
        deposito: i === 0 ? monto : null,
        saldo,
      })
    })
  }
  const anticiposNum = Number(anticipos || 0)
  const totalDepositos = totales.total - anticiposNum
  return {
    filas,
    totales,
    anticipos: anticiposNum,
    totalDepositos,
    diferencia: totalDepositos - totales.total,
  }
}


const redondo = (n) => Math.round(Number(n || 0) * 100) / 100
const miles = (n, dec = 2) =>
  Number(n).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })

export const nombreArchivoCorte = (info) =>
  `Corte de caja ${info.desde === info.hasta ? info.desde : `${info.desde} al ${info.hasta}`}${info.sucursal ? ` - ${info.sucursal}` : ''}`
    .replace(/[\\/:*?"<>|]/g, '')
    .trim()

// ── Documento: Excel, PDF e impresión ───────────────────────────────────────────────────────────────────────────────
// Se llena el formato de depósitos a bancos (src/assets/formato-corte-caja.xlsx, hecho a partir de
// "FORMATO DEP BANCOS.xlsx") celda por celda. El PDF y la impresión dibujan esa misma hoja ya llena, así los tres
// documentos son idénticos al formato. info = { titulo, sucursal, desde, hasta, supervisor, tipoCambio }.

const PRIMERA = 15 // primer renglón de cobros del formato
const RENGLONES = 15 // renglones de cobros que trae el formato (15 al 29); si hay más cobros se insertan
const FMT_PESOS = '_-$* #,##0.00_-;"-$"* #,##0.00_-;_-$* -??_-;_-@_-'
const FMT_DLS = '"US$"#,##0.00'
const COLUMNA_TIPO = { CH: 'G', EFE: 'H', TC: 'I', TD: 'J', SPEI: 'K' }
// Logo a la derecha del título, como en el corte impreso. col/row empiezan en 0 y aceptan fracción; ext en pixeles.
const LOGO = { col: 14.4, row: 1.15, width: 85, height: 76 }

const colNum = (l) => [...l].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
const colLetra = (n) => {
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}
const leerRango = (txt) => {
  const [a, b = a] = txt.split(':')
  const p = (x) => {
    const m = /^([A-Z]+)(\d+)$/.exec(x)
    return [colNum(m[1]), Number(m[2])]
  }
  const [l, t] = p(a)
  const [r, b2] = p(b)
  return { t, l, b: b2, r }
}
const textoRango = ({ t, l, b, r }) => `${colLetra(l)}${t}:${colLetra(r)}${b}`

// "2026-11-30" (o fecha con hora de la API) → fecha de Excel (sin hora).
const fechaExcel = (f) => {
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : diaLocal(f)
  const [a, m, d] = dia.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d))
}
// Folios y cuentas solo con dígitos van como número (como en el formato); lo demás como texto.
const numeroOTexto = (s) => {
  const t = String(s ?? '').trim()
  if (!t) return null
  return /^[1-9]\d{0,14}$/.test(t) ? Number(t) : t
}
const leerComoDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = reject
    r.readAsDataURL(blob)
  })

// Un estilo nuevo por celda: las celdas del formato comparten objetos de estilo y no se deben tocar entre sí.
const poner = (ws, dir, valor, estilo) => {
  const c = ws.getCell(dir)
  if (estilo) c.style = { ...c.style, ...estilo }
  c.value = valor
  return c
}

// Inserta renglones de cobros antes del renglón de total, recorriendo las celdas combinadas de abajo.
function insertarRenglones(ws, extra) {
  const ultimo = PRIMERA + RENGLONES - 1
  const abajo = ws.model.merges.map(leerRango).filter((m) => m.t > ultimo)
  abajo.forEach((m) => ws.unMergeCells(textoRango(m)))
  ws.duplicateRow(ultimo, extra, true)
  abajo.forEach((m) => ws.mergeCells(textoRango({ ...m, t: m.t + extra, b: m.b + extra })))
}

async function llenarFormato(corte, info) {
  const { default: ExcelJS } = await import('exceljs')
  const [plantilla, logo] = await Promise.all([
    fetch(plantillaUrl).then((r) => {
      if (!r.ok) throw new Error('No se pudo cargar el formato del corte')
      return r.arrayBuffer()
    }),
    fetch(logoUrl)
      .then((r) => r.blob())
      .then(leerComoDataUrl)
      .catch(() => null),
  ])
  const libro = new ExcelJS.Workbook()
  await libro.xlsx.load(plantilla)
  const ws = libro.worksheets[0]
  ws.name = 'Corte de caja'

  const extra = Math.max(0, corte.filas.length - RENGLONES)
  if (extra) insertarRenglones(ws, extra)
  const ultimo = PRIMERA + RENGLONES + extra - 1
  const filaTotal = ultimo + 1
  for (let r = PRIMERA; r <= filaTotal; r++) {
    ws.getRow(r).height = 15
    if (!ws.getCell(`C${r}`).isMerged) ws.mergeCells(`C${r}:F${r}`)
    if (!ws.getCell(`Q${r}`).isMerged) ws.mergeCells(`Q${r}:R${r}`)
  }

  // Encabezado
  const t = corte.totales
  ws.getCell('D2').value = info.titulo || 'GRANJAMAR'
  ws.getCell('C3').value = info.sucursal || null
  ws.getCell('C6').value = info.supervisor || null
  ws.getCell('T3').value =
    info.desde === info.hasta ? fechaExcel(info.desde) : `${fechaCorta(info.desde)} al ${fechaCorta(info.hasta)}`
  const arriba = [t.EFE, t.CH, t.TC, t.TD, t.SPEI, t.DLS].map(redondo)
  arriba.forEach((v, i) => (ws.getCell(`T${6 + i}`).value = v))
  poner(ws, 'U11', { formula: 'SUM(T6:T11)', result: redondo(arriba.reduce((a, b) => a + b, 0)) }, { numFmt: FMT_PESOS })
  ws.getCell('R14').value = Number(info.tipoCambio || 0)

  // Un renglón por cobro (o por factura, cuando un depósito cubre varias)
  const fuenteDolares = { ...ws.getCell(`Q${PRIMERA}`).font }
  corte.filas.forEach((f, i) => {
    const r = PRIMERA + i
    ws.getCell(`B${r}`).value = fechaExcel(f.fecha)
    ws.getCell(`C${r}`).value = String(f.cliente || '').toUpperCase()
    if (COLUMNA_TIPO[f.tipo]) ws.getCell(`${COLUMNA_TIPO[f.tipo]}${r}`).value = '•'
    ws.getCell(`L${r}`).value = f.serieFactura || null
    ws.getCell(`M${r}`).value = numeroOTexto(f.factura)
    ws.getCell(`N${r}`).value = f.serieRemision || null
    ws.getCell(`O${r}`).value = numeroOTexto(f.remision)
    ws.getCell(`P${r}`).value = numeroOTexto(f.cuenta)
    if (f.dolares != null) poner(ws, `Q${r}`, redondo(f.dolares), { numFmt: FMT_DLS, font: fuenteDolares })
    if (f.parcial != null) ws.getCell(`S${r}`).value = redondo(f.parcial)
    if (f.deposito != null) ws.getCell(`T${r}`).value = redondo(f.deposito)
  })
  // Saldo acumulado en todos los renglones (también los vacíos, como en el formato) y total abajo.
  let saldo = 0
  for (let r = PRIMERA; r <= ultimo; r++) {
    saldo = redondo(saldo + Number(corte.filas[r - PRIMERA]?.deposito || 0))
    ws.getCell(`U${r}`).value = { formula: r === PRIMERA ? `T${r}` : `U${r - 1}+T${r}`, result: saldo }
  }
  ws.getCell(`U${filaTotal}`).value = { formula: `U${ultimo}`, result: saldo }

  // Recuadro informativo de abajo
  const fila = (texto) => {
    for (let r = filaTotal + 1; r <= ws.rowCount; r++) if (normal(ws.getCell(`D${r}`).value).startsWith(texto)) return r
    throw new Error(`El formato del corte no tiene el renglón "${texto}"`)
  }
  const R = {
    ventas: fila('total ventas'),
    efe: fila('deposito en efectivo'),
    ch: fila('cheques'),
    tc: fila('tarjeta de credito'),
    td: fila('tarjeta de debito'),
    spei: fila('transferencias'),
    dls: fila('dolares'),
    ant: fila('anticipos'),
    dep: fila('total depositos'),
    dif: fila('diferencia'),
  }
  const pesos = (dir, valor) => poner(ws, dir, valor, { numFmt: FMT_PESOS })
  pesos(`P${R.ventas}`, { formula: `U${filaTotal}`, result: saldo })
  ;['efe', 'ch', 'tc', 'td', 'spei', 'dls'].forEach((k, i) => pesos(`P${R[k]}`, { formula: `T${6 + i}`, result: arriba[i] }))
  pesos(`P${R.ant}`, redondo(corte.anticipos))
  const depositos = redondo(arriba.reduce((a, b) => a + b, 0) - redondo(corte.anticipos))
  pesos(`P${R.dep}`, {
    formula: `P${R.efe}+P${R.ch}+P${R.tc}+P${R.td}+P${R.spei}+P${R.dls}-P${R.ant}`,
    result: depositos,
  })
  pesos(`P${R.dif}`, { formula: `P${R.dep}-P${R.ventas}`, result: redondo(depositos - saldo) })

  if (logo) {
    const id = libro.addImage({ base64: logo, extension: 'png' })
    ws.addImage(id, { tl: { col: LOGO.col, row: LOGO.row }, ext: { width: LOGO.width, height: LOGO.height } })
  }
  libro.calcProperties = { ...libro.calcProperties, fullCalcOnLoad: true }
  ws.pageSetup = {
    ...ws.pageSetup,
    paperSize: 1,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    printArea: `A1:V${R.dif}`,
  }
  return { libro, ws, ultimaFila: R.dif, logo }
}

export async function descargarCorteExcel(corte, info) {
  const { libro } = await llenarFormato(corte, info)
  const buffer = await libro.xlsx.writeBuffer()
  const nombre = `${nombreArchivoCorte(info)}.xlsx`
  const url = URL.createObjectURL(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return nombre
}

// ── PDF: dibuja la hoja llena tal como se imprime en Excel (carta vertical, una hoja de ancho) ─────────────────────
const anchoPx = (w) => (w == null ? 64 : w < 1 ? Math.round(w * 12) : Math.round(w * 7 + 5))
const colorDe = (c, porDefecto) => {
  if (!c) return porDefecto
  if (c.argb) {
    const h = c.argb.slice(-6)
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  }
  // Colores del tema del formato: 0 blanco, 1 negro, 3 azul (con tinte 0.8 es el azul claro de los encabezados).
  if (c.theme === 0) return [255, 255, 255]
  if (c.theme === 1) return [0, 0, 0]
  if (c.theme === 3) return c.tint > 0.5 ? [184, 213, 240] : [14, 40, 65]
  return porDefecto
}
const valorDe = (v) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v || 'formula' in v) return v.result ?? 0 // ExcelJS no guarda el resultado cuando es 0
    if (v.richText) return v.richText.map((x) => x.text).join('')
  }
  return v
}
// Texto como lo muestra Excel con el formato de número de la celda.
function mostrar(valor, fmt = '') {
  const v = valorDe(valor)
  if (v == null || v === '') return null
  if (v instanceof Date) return { texto: fechaCorta(v.toISOString().slice(0, 10)) }
  if (typeof v === 'number') {
    if (fmt.includes('$*')) return { pesos: true, texto: Math.abs(v) < 0.005 ? '-' : (v < 0 ? '-' : '') + miles(Math.abs(v)) }
    if (fmt.includes('US$')) return { texto: 'US$' + miles(v), numero: true }
    if (fmt === '0.0000') return { texto: v.toFixed(4), numero: true }
    if (/0\.00/.test(fmt)) return { texto: miles(v), numero: true }
    return { texto: String(v), numero: true }
  }
  return { texto: String(v) }
}

async function construirPdf(corte, info) {
  const { ws, ultimaFila, logo } = await llenarFormato(corte, info)
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' })
  const ANCHO = doc.internal.pageSize.getWidth()
  const ALTO = doc.internal.pageSize.getHeight()
  const MARGEN = 0.315 * 72
  const NC = 22 // A … V
  const anchos = Array.from({ length: NC }, (_, i) => anchoPx(ws.getColumn(i + 1).width) * 0.75)
  const esc = Math.min(1, (ANCHO - 2 * MARGEN) / anchos.reduce((a, b) => a + b, 0))
  const xs = [null, (ANCHO - anchos.reduce((a, b) => a + b, 0) * esc) / 2]
  for (let c = 1; c <= NC; c++) xs[c + 1] = xs[c] + anchos[c - 1] * esc
  const alto = (r) => (ws.getRow(r).height || 15) * esc

  // Renglones por página
  const ys = []
  const pagina = []
  let y = MARGEN
  let p = 0
  for (let r = 1; r <= ultimaFila; r++) {
    if (y + alto(r) > ALTO - MARGEN && r > 1) {
      p++
      y = MARGEN
    }
    ys[r] = y
    pagina[r] = p
    y += alto(r)
  }

  // Celdas combinadas
  const combinada = {}
  for (const m of ws.model.merges.map(leerRango))
    for (let r = m.t; r <= m.b; r++) for (let c = m.l; c <= m.r; c++) combinada[`${r},${c}`] = m
  const caja = (r, c) => {
    const m = combinada[`${r},${c}`]
    if (!m) return { x: xs[c], y: ys[r], w: xs[c + 1] - xs[c], h: alto(r) }
    let h = 0
    for (let k = m.t; k <= Math.min(m.b, ultimaFila) && pagina[k] === pagina[m.t]; k++) h += alto(k)
    return { x: xs[m.l], y: ys[m.t], w: xs[m.r + 1] - xs[m.l], h }
  }
  const esPrincipal = (r, c) => {
    const m = combinada[`${r},${c}`]
    return !m || (m.t === r && m.l === c)
  }

  const linea = (x1, y1, x2, y2, lado) => {
    const estilo = lado.style
    doc.setDrawColor(...colorDe(lado.color, [0, 0, 0]))
    doc.setLineDashPattern(estilo === 'dotted' || estilo === 'hair' ? [0.6, 0.8] : estilo?.startsWith('dash') ? [2, 1] : [], 0)
    doc.setLineWidth({ hair: 0.3, thin: 0.45, medium: 1.1, thick: 1.6, double: 0.35 }[estilo] ?? 0.45)
    doc.line(x1, y1, x2, y2)
  }

  const paginas = Math.max(...pagina.slice(1))
  for (let pg = 0; pg <= paginas; pg++) {
    if (pg > 0) doc.addPage()
    const filas = []
    for (let r = 1; r <= ultimaFila; r++) if (pagina[r] === pg) filas.push(r)

    // 1) Rellenos
    for (const r of filas)
      for (let c = 1; c <= NC; c++) {
        if (!esPrincipal(r, c)) continue
        const f = ws.getCell(r, c).fill
        if (f?.type !== 'pattern' || f.pattern !== 'solid') continue
        const color = colorDe(f.fgColor, null)
        if (!color || color.every((x) => x === 255)) continue
        const b = caja(r, c)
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
        const b = caja(r, c)
        const fuente = celda.font || {}
        let tam = (fuente.size || 11) * esc
        doc.setFont('helvetica', fuente.bold ? 'bold' : 'normal')
        doc.setFontSize(tam)
        doc.setTextColor(...colorDe(fuente.color, [0, 0, 0]))
        const al = celda.alignment || {}
        const vert = al.vertical || 'bottom'
        const base = () =>
          vert === 'top' ? b.y + tam * 0.9 : vert === 'middle' || vert === 'center' ? b.y + b.h / 2 + tam * 0.35 : b.y + b.h - tam * 0.25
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
        while (doc.getTextWidth(v.texto) > disponible && tam > 3) doc.setFontSize((tam -= 0.2))
        const yb = base()
        if (v.pesos) {
          doc.text('$', b.x + pad, yb)
          doc.text(v.texto, b.x + b.w - pad - (v.texto === '-' ? doc.getTextWidth('00') : 0), yb, { align: 'right' })
        } else if (horiz === 'center' || horiz === 'centerContinuous' || horiz === 'fill' || horiz === 'justify')
          doc.text(v.texto, b.x + b.w / 2, yb, { align: 'center' })
        else if (horiz === 'right') doc.text(v.texto, b.x + b.w - pad, yb, { align: 'right' })
        else doc.text(v.texto, b.x + pad, yb)
      }

    // 3) Bordes (sin las líneas internas de las celdas combinadas)
    for (const r of filas)
      for (let c = 1; c <= NC; c++) {
        const borde = ws.getCell(r, c).border
        if (!borde) continue
        const m = combinada[`${r},${c}`]
        const x1 = xs[c]
        const x2 = xs[c + 1]
        const y1 = ys[r]
        const y2 = ys[r] + alto(r)
        const d = 1.1 * esc + 0.4
        const lados = [
          ['top', !m || r === m.t, (o) => [x1, y1 + o, x2, y1 + o]],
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

    if (pg === 0 && logo) {
      const cx = (col) => xs[Math.floor(col) + 1] + (col % 1) * anchos[Math.floor(col)] * esc
      const ry = (row) => ys[Math.floor(row) + 1] + (row % 1) * alto(Math.floor(row) + 1)
      doc.addImage(logo, 'PNG', cx(LOGO.col), ry(LOGO.row), LOGO.width * 0.75 * esc, LOGO.height * 0.75 * esc)
    }
  }
  doc.setLineDashPattern([], 0)
  return doc
}

export async function descargarCortePdf(corte, info) {
  const doc = await construirPdf(corte, info)
  const nombre = `${nombreArchivoCorte(info)}.pdf`
  doc.save(nombre)
  return nombre
}

// Imprime el mismo PDF (en un marco oculto, sin abrir otra pestaña).
export async function imprimirCorte(corte, info) {
  const doc = await construirPdf(corte, info)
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
