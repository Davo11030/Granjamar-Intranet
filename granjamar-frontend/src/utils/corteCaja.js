import { diaLocal } from './fecha'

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

const miles = (n, dec = 2) =>
  n == null || n === '' ? '' : Number(n).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const pesos = (n) => (n == null ? '' : `$ ${miles(n)}`)

// Renglones del recuadro de abajo (TOTAL VENTAS Y COBRANZA … DIFERENCIA).
export const resumenCorte = (corte) => [
  ['TOTAL VENTAS Y COBRANZA', corte.totales.total, true],
  ['DEPÓSITO EN EFECTIVO', corte.totales.EFE],
  ['CHEQUES', corte.totales.CH],
  ['TARJETA DE CRÉDITO', corte.totales.TC],
  ['TARJETA DE DÉBITO', corte.totales.TD],
  ['TRANSFERENCIAS (SPEI)', corte.totales.SPEI],
  [`DÓLARES${corte.totales.dolares ? ` (US$ ${miles(corte.totales.dolares)})` : ''}`, corte.totales.DLS],
  ...(corte.totales.OTRO ? [['OTRAS FORMAS DE PAGO', corte.totales.OTRO]] : []),
  ['ANTICIPOS ANTERIORES', corte.anticipos ? -corte.anticipos : 0],
  ['TOTAL DEPÓSITOS', corte.totalDepositos, true],
  ['DIFERENCIA', corte.diferencia, true],
]

// Totales de arriba a la derecha (Efectivo, Cheques, TC, TD, SPEI, Dólares).
export const totalesArriba = (corte) => [
  ['Efectivo', corte.totales.EFE],
  ['Cheques', corte.totales.CH],
  ['TC', corte.totales.TC],
  ['TD', corte.totales.TD],
  ['Spei', corte.totales.SPEI],
  ['Dólares', corte.totales.DLS],
  ...(corte.totales.OTRO ? [['Otros', corte.totales.OTRO]] : []),
]

export const nombreArchivoCorte = (info) =>
  `Corte de caja ${info.desde === info.hasta ? info.desde : `${info.desde} al ${info.hasta}`}${info.sucursal ? ` - ${info.sucursal}` : ''}`
    .replace(/[\\/:*?"<>|]/g, '')
    .trim()

// ── PDF ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Carta horizontal. info = { titulo, sucursal, desde, hasta, supervisor, tipoCambio }.
// Columnas: fecha, cliente, CH, EFE, TC, TD, SPEI, serie fac., factura, serie rem., remisión, CTA, dólares, parcial,
// depósito, saldo.
const ANCHOS = [46, 160, 19, 19, 19, 19, 23, 30, 46, 30, 46, 38, 54, 62, 70, 83]

async function construirPdf(corte, info) {
  const { jsPDF } = await import('jspdf')
  const { default: logoUrl } = await import('../assets/logo-granjamar.png')
  const logo = await new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = logoUrl
  })
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' })
  const ANCHO = doc.internal.pageSize.getWidth()
  const ALTO = doc.internal.pageSize.getHeight()
  const X0 = (ANCHO - ANCHOS.reduce((a, b) => a + b, 0)) / 2
  const xs = ANCHOS.reduce((acc, w) => [...acc, acc[acc.length - 1] + w], [X0])
  const RENGLON = 13

  const texto = (t, x, y, { size = 7, bold = false, align = 'left', color = [0, 0, 0], max } = {}) => {
    const v = t == null ? '' : String(t)
    if (!v) return
    doc.setFont('helvetica', bold ? 'bold' : 'normal')
    let tam = size
    doc.setFontSize(tam)
    while (max && tam > 4.5 && doc.getTextWidth(v) > max) doc.setFontSize((tam -= 0.25))
    doc.setTextColor(...color)
    doc.text(v, x, y, { align })
  }
  const caja = (x, y, w, h, relleno) => {
    doc.setDrawColor(0)
    doc.setLineWidth(0.5)
    if (relleno) {
      doc.setFillColor(...relleno)
      doc.rect(x, y, w, h, 'FD')
    } else doc.rect(x, y, w, h)
  }
  const celda = (i, y, valor, opciones = {}) => {
    const w = ANCHOS[i]
    const { align = 'left' } = opciones
    const x = align === 'right' ? xs[i] + w - 2.5 : align === 'center' ? xs[i] + w / 2 : xs[i] + 2.5
    texto(valor, x, y + RENGLON - 3.8, { max: w - 4, ...opciones })
  }

  const fechaTitulo =
    info.desde === info.hasta ? fechaCorta(info.desde) : `${fechaCorta(info.desde)} al ${fechaCorta(info.hasta)}`

  const encabezadoTabla = (y) => {
    const GRIS = [230, 230, 230]
    const alto = RENGLON * 2
    // Celdas que ocupan los dos renglones del encabezado.
    const dobles = [
      [0, 0, 'FECHA'],
      [1, 1, 'CLIENTE'],
      [7, 8, 'FACTURA'],
      [9, 10, 'REMISIÓN'],
      [11, 11, 'CTA'],
      [13, 13, 'PARCIAL'],
      [14, 14, 'DEPÓSITO'],
      [15, 15, 'SALDO'],
    ]
    for (const [a, b, t] of dobles) {
      caja(xs[a], y, xs[b + 1] - xs[a], alto, GRIS)
      texto(t, (xs[a] + xs[b + 1]) / 2, y + alto / 2 + 2.5, { size: 7, bold: true, align: 'center' })
    }
    caja(xs[2], y, xs[7] - xs[2], RENGLON, GRIS)
    texto('TIPO DE PAGO', (xs[2] + xs[7]) / 2, y + RENGLON - 3.8, { size: 6.5, bold: true, align: 'center' })
    TIPOS.forEach((t, k) => {
      caja(xs[2 + k], y + RENGLON, ANCHOS[2 + k], RENGLON, GRIS)
      texto(t.clave, xs[2 + k] + ANCHOS[2 + k] / 2, y + 2 * RENGLON - 3.8, { size: 5.5, bold: true, align: 'center' })
    })
    caja(xs[12], y, ANCHOS[12], RENGLON, GRIS)
    texto('DÓLARES', xs[12] + ANCHOS[12] / 2, y + RENGLON - 3.8, { size: 6.5, bold: true, align: 'center' })
    caja(xs[12], y + RENGLON, ANCHOS[12], RENGLON, GRIS)
    texto(`TC ${info.tipoCambio ? Number(info.tipoCambio).toFixed(4) : ''}`, xs[12] + ANCHOS[12] / 2, y + 2 * RENGLON - 3.8, {
      size: 6,
      bold: true,
      align: 'center',
    })
    return y + alto
  }

  // Encabezado de la primera hoja: título, sucursal, fecha, supervisor y totales por forma de pago.
  let y = 30
  if (logo) doc.addImage(logo, 'PNG', ANCHO / 2 + 70, 18, 50, 45)
  texto(info.titulo || 'GRANJAMAR', ANCHO / 2, 40, { size: 15, bold: true, align: 'center' })
  texto('Sucursal:', X0, 48, { size: 9, bold: true })
  texto(info.sucursal || '', X0 + 48, 48, { size: 9 })
  doc.setLineWidth(0.5)
  doc.line(X0 + 46, 50, X0 + 260, 50)
  texto('Supervisor:', X0, 72, { size: 9, bold: true })
  texto(info.supervisor || '', X0 + 56, 72, { size: 9 })
  doc.line(X0 + 54, 74, X0 + 260, 74)
  const xDer = xs[16]
  texto('Fecha:', xDer - 158, 30, { size: 9, bold: true })
  texto(fechaTitulo, xDer - 120, 30, { size: 9 })
  doc.line(xDer - 122, 32, xDer, 32)
  texto('(dd/mm/aaaa)', xDer - 61, 40, { size: 6, align: 'center', color: [90, 90, 90] })
  const arriba = totalesArriba(corte)
  arriba.forEach(([rotulo, valor], k) => {
    const yy = 54 + k * 10.5
    texto(`${rotulo}:`, xDer - 160, yy, { size: 7.5, align: 'right' })
    texto(pesos(valor), xDer - 75, yy, { size: 7.5, align: 'right' })
  })
  texto(pesos(corte.totales.total), xDer, 54 + (arriba.length - 1) * 10.5, { size: 8.5, bold: true, align: 'right' })
  y = 54 + arriba.length * 10.5 + 6

  y = encabezadoTabla(y)
  const filas = corte.filas.length ? corte.filas : [null]
  for (const f of filas) {
    if (y + RENGLON > ALTO - 30) {
      doc.addPage()
      y = encabezadoTabla(30)
    }
    ANCHOS.forEach((w, i) => caja(xs[i], y, w, RENGLON))
    if (f) {
      celda(0, y, fechaCorta(f.fecha))
      celda(1, y, (f.cliente || '').toUpperCase())
      const k = TIPOS.findIndex((t) => t.clave === f.tipo)
      if (k >= 0) {
        doc.setFillColor(0, 0, 0)
        doc.circle(xs[2 + k] + ANCHOS[2 + k] / 2, y + RENGLON / 2, 1.6, 'F')
      }
      celda(7, y, f.serieFactura, { size: 6, bold: true, align: 'center' })
      celda(8, y, f.factura, { bold: true, align: 'center' })
      celda(9, y, f.serieRemision, { size: 6, bold: true, align: 'center' })
      celda(10, y, f.remision, { bold: true, align: 'center' })
      celda(11, y, f.cuenta, { bold: true, align: 'center' })
      if (f.dolares != null) celda(12, y, `US$ ${miles(f.dolares)}`, { align: 'right' })
      if (f.parcial != null) celda(13, y, pesos(f.parcial), { align: 'right' })
      if (f.deposito != null) celda(14, y, pesos(f.deposito), { bold: true, align: 'right' })
      celda(15, y, pesos(f.saldo), { align: 'right', color: [60, 60, 60] })
    } else {
      celda(1, y, 'Sin cobros en este rango', { color: [120, 120, 120] })
    }
    y += RENGLON
  }
  // Total al pie del saldo.
  caja(xs[15], y, ANCHOS[15], RENGLON)
  celda(15, y, pesos(corte.totales.total), { bold: true, align: 'right' })
  y += RENGLON + 16

  // Recuadro informativo.
  const resumen = resumenCorte(corte)
  const altoResumen = 12 + resumen.length * 14
  if (y + altoResumen > ALTO - 24) {
    doc.addPage()
    y = 36
  }
  const xr = X0 + 150
  const wr = 420
  texto('NOTA: ESTE RECUADRO ES SOLO INFORMATIVO, NO LLENAR POR FAVOR!', xr, y, { size: 7, bold: true })
  y += 4
  resumen.forEach(([rotulo, valor, negrita]) => {
    caja(xr, y, wr - 140, 14, negrita ? [235, 235, 235] : null)
    caja(xr + wr - 140, y, 140, 14, negrita ? [235, 235, 235] : null)
    texto(rotulo, xr + 4, y + 10, { size: 7.5, bold: !!negrita })
    texto(pesos(valor), xr + wr - 4, y + 10, { size: 7.5, bold: !!negrita, align: 'right' })
    y += 14
  })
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

// ── Excel ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function descargarCorteExcel(corte, info) {
  const { default: ExcelJS } = await import('exceljs')
  const libro = new ExcelJS.Workbook()
  const ws = libro.addWorksheet('Corte de caja', {
    pageSetup: {
      paperSize: 1,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
    views: [{ showGridLines: false }],
  })
  const anchos = [11, 38, 5, 5, 5, 5, 6, 7, 10, 7, 10, 9, 13, 14, 15, 16]
  anchos.forEach((w, i) => (ws.getColumn(i + 1).width = w))
  const fino = { style: 'thin', color: { argb: 'FF000000' } }
  const borde = { top: fino, left: fino, bottom: fino, right: fino }
  const GRIS = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6E6E6' } }
  const FORMATO_PESOS = '"$" #,##0.00'

  const fechaTitulo =
    info.desde === info.hasta ? fechaCorta(info.desde) : `${fechaCorta(info.desde)} al ${fechaCorta(info.hasta)}`

  ws.mergeCells('D2:L2')
  ws.getCell('D2').value = info.titulo || 'GRANJAMAR'
  ws.getCell('D2').font = { bold: true, size: 16 }
  ws.getCell('D2').alignment = { horizontal: 'center' }
  ws.getCell('A3').value = 'Sucursal:'
  ws.getCell('A3').font = { bold: true }
  ws.getCell('B3').value = info.sucursal || ''
  ws.getCell('B3').border = { bottom: fino }
  ws.getCell('A5').value = 'Supervisor:'
  ws.getCell('A5').font = { bold: true }
  ws.getCell('B5').value = info.supervisor || ''
  ws.getCell('B5').border = { bottom: fino }
  ws.getCell('N2').value = 'Fecha:'
  ws.getCell('N2').font = { bold: true }
  ws.mergeCells('O2:P2')
  ws.getCell('O2').value = fechaTitulo
  ws.getCell('O2').border = { bottom: fino }

  // Totales por forma de pago (arriba a la derecha).
  let r = 3
  const arriba = totalesArriba(corte)
  arriba.forEach(([rotulo, valor]) => {
    ws.getCell(`N${r}`).value = `${rotulo}:`
    ws.getCell(`N${r}`).alignment = { horizontal: 'right' }
    ws.getCell(`O${r}`).value = Number(valor || 0)
    ws.getCell(`O${r}`).numFmt = FORMATO_PESOS
    r++
  })
  ws.getCell(`P${r - 1}`).value = { formula: `SUM(O3:O${r - 1})`, result: corte.totales.total }
  ws.getCell(`P${r - 1}`).numFmt = FORMATO_PESOS
  ws.getCell(`P${r - 1}`).font = { bold: true }
  r++

  // Encabezado de la tabla (dos renglones).
  const h1 = r
  const h2 = r + 1
  const poner = (celda, valor) => {
    const c = ws.getCell(celda)
    c.value = valor
    c.font = { bold: true, size: 9 }
    c.alignment = { horizontal: 'center', vertical: 'middle' }
    c.fill = GRIS
    c.border = borde
  }
  const unir = (rango, valor) => {
    ws.mergeCells(rango)
    poner(rango.split(':')[0], valor)
    const [a, b] = rango.split(':')
    // Borde en todas las celdas del rango para que el recuadro quede cerrado.
    const col = (x) => x.replace(/\d+/g, '')
    const fil = (x) => Number(x.replace(/\D+/g, ''))
    for (let rr = fil(a); rr <= fil(b); rr++)
      for (let cc = col(a).charCodeAt(0); cc <= col(b).charCodeAt(0); cc++) {
        const c = ws.getCell(`${String.fromCharCode(cc)}${rr}`)
        c.border = borde
        c.fill = GRIS
      }
  }
  unir(`A${h1}:A${h2}`, 'FECHA')
  unir(`B${h1}:B${h2}`, 'CLIENTE')
  unir(`C${h1}:G${h1}`, 'TIPO DE PAGO')
  TIPOS.forEach((t, k) => poner(`${String.fromCharCode(67 + k)}${h2}`, t.clave))
  unir(`H${h1}:I${h2}`, 'FACTURA')
  unir(`J${h1}:K${h2}`, 'REMISIÓN')
  unir(`L${h1}:L${h2}`, 'CTA')
  poner(`M${h1}`, 'DÓLARES')
  poner(`M${h2}`, `TC ${info.tipoCambio ? Number(info.tipoCambio).toFixed(4) : ''}`)
  unir(`N${h1}:N${h2}`, 'PARCIAL')
  unir(`O${h1}:O${h2}`, 'DEPÓSITO')
  unir(`P${h1}:P${h2}`, 'SALDO')

  r = h2 + 1
  const primeraFila = r
  for (const f of corte.filas) {
    const fila = ws.getRow(r)
    const k = TIPOS.findIndex((t) => t.clave === f.tipo)
    fila.values = [
      fechaCorta(f.fecha),
      (f.cliente || '').toUpperCase(),
      ...TIPOS.map((_, i) => (i === k ? '•' : '')),
      f.serieFactura,
      f.factura,
      f.serieRemision,
      f.remision,
      f.cuenta,
      f.dolares,
      f.parcial,
      f.deposito,
      null,
    ]
    // Saldo: el anterior más el depósito de este renglón (fórmula, como en el formato).
    fila.getCell(16).value =
      r === primeraFila
        ? { formula: `N(O${r})`, result: f.saldo }
        : { formula: `P${r - 1}+N(O${r})`, result: f.saldo }
    for (let c = 1; c <= 16; c++) {
      const celda = fila.getCell(c)
      celda.border = borde
      celda.font = { size: 9, bold: [8, 10, 11, 12, 15].includes(c) }
      if (c >= 3 && c <= 12) celda.alignment = { horizontal: 'center' }
    }
    fila.getCell(13).numFmt = '"US$" #,##0.00'
    ;[14, 15, 16].forEach((c) => (fila.getCell(c).numFmt = FORMATO_PESOS))
    r++
  }
  const total = ws.getCell(`P${r}`)
  total.value = { formula: corte.filas.length ? `P${r - 1}` : '0', result: corte.totales.total }
  total.numFmt = FORMATO_PESOS
  total.font = { bold: true }
  total.border = borde
  r += 3

  // Recuadro informativo.
  ws.getCell(`D${r}`).value = 'NOTA: ESTE RECUADRO ES SOLO INFORMATIVO, NO LLENAR POR FAVOR!'
  ws.getCell(`D${r}`).font = { bold: true, size: 9 }
  r++
  for (const [rotulo, valor, negrita] of resumenCorte(corte)) {
    ws.mergeCells(`D${r}:K${r}`)
    ws.getCell(`D${r}`).value = rotulo
    ws.getCell(`D${r}`).font = { bold: !!negrita, size: 9 }
    ws.mergeCells(`L${r}:N${r}`)
    ws.getCell(`L${r}`).value = Number(valor || 0)
    ws.getCell(`L${r}`).numFmt = FORMATO_PESOS
    ws.getCell(`L${r}`).font = { bold: !!negrita, size: 9 }
    for (const c of ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N']) {
      ws.getCell(`${c}${r}`).border = borde
      if (negrita) ws.getCell(`${c}${r}`).fill = GRIS
    }
    r++
  }

  const buffer = await libro.xlsx.writeBuffer()
  const nombre = `${nombreArchivoCorte(info)}.xlsx`
  const url = URL.createObjectURL(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return nombre
}
