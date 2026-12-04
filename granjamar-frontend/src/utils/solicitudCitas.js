import plantillaUrl from '../assets/formato-solicitud-citas.xlsx?url'
import { diaLocal } from './fecha'
import { anchoPx, colLetra, descargarBlob, hojaAPdf, imprimirPdf, insertarRenglones, valorDe } from './hojaPdf'

// "Solicitud de citas" de la empresa de resguardo (BBR), llenando su propio formato de Excel
// (src/assets/formato-solicitud-citas.xlsx, hecho a partir de "BITACORA DE CITAS 1.xlsx"). Se usa para cada movimiento
// (salida a Conpaq, entrada al resguardo, compra de producto) y para descargar la bitácora completa. El PDF dibuja la
// misma hoja ya llena, así el PDF y el Excel son idénticos.

const PRIMERA = 9 // primer renglón de productos del formato
const RENGLONES = 17 // renglones de productos que trae el formato (9 al 25); si hay más se insertan
const FILA_TOTAL = 26
const FILA_OBS = 28 // OBSERVACIONES: 5 renglones (28 a 32), escritos desde la columna D
const RENGLONES_OBS = 5
const ULTIMA_COLUMNA = 17 // Q

export const TIPO_MOVIMIENTO = { Salida: 'SALIDA', Compra: 'SALIDA', Entrada: 'ENTRADA' }

// Los renglones del formato a partir de los movimientos de la bitácora (GET /Resguardo/{id}/bitacora).
export function renglonesDe(movimientos) {
  const filas = []
  for (const m of movimientos)
    for (const d of m.detalles || [])
      filas.push({
        folio: m.id ?? null,
        registro: m.registro,
        tipo: m.tipo,
        activo: m.activo,
        fechaRequerida: m.fechaRequerida || diaLocal(m.fechaRegistro),
        horaCita: m.horaCita || '',
        movimiento: TIPO_MOVIMIENTO[m.tipo] || '',
        codigo: d.codigoProducto,
        descripcion: d.descripcion || d.codigoProducto,
        lote: d.lote,
        cajasPorTarima: d.cajasPorTarima,
        tarimas: d.tarimas,
        cajas: d.cajas,
        kilos: Number(d.kilos || 0),
        almacenaje: d.almacenaje,
        precioKilo: d.precioKilo,
        compania: m.compania || '',
        placasCaja: m.placasCaja || '',
        placasTracto: m.placasTracto || '',
        chofer: m.chofer || '',
        transporte: m.transporte || '',
      })
  return filas
}

// Columnas que se agregan después de TRANSPORTE según el documento.
export const COLUMNAS_COMPRA = [
  { titulo: 'LOTE', valor: (f) => f.lote || null, ancho: 14 },
  { titulo: 'PRECIO X KG', valor: (f) => (f.precioKilo != null ? Number(f.precioKilo) : null), numFmt: '"$"#,##0.00', ancho: 12 },
  {
    titulo: 'IMPORTE',
    valor: (f) => (f.precioKilo != null ? Math.round(Number(f.precioKilo) * f.kilos * 100) / 100 : null),
    numFmt: '"$"#,##0.00',
    ancho: 14,
    total: true,
  },
]
export const COLUMNAS_BITACORA = [
  { titulo: 'FOLIO', valor: (f) => (f.folio != null ? f.folio : `R-${f.registro}`), ancho: 8 },
  { titulo: 'LOTE', valor: (f) => f.lote || null, ancho: 14 },
  { titulo: 'ESTADO', valor: (f) => (f.activo === false ? 'CANCELADO' : f.tipo === 'Compra' ? 'COMPRA' : null), ancho: 11 },
]

// "2026-12-04" → fecha de Excel (sin hora).
const fechaExcel = (dia) => {
  if (!dia) return null
  const [a, m, d] = String(dia).slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d))
}
const numero = (n) => (n == null || n === '' ? null : Number(n))
const fmtCantidad = (n) => (n != null && !Number.isInteger(n) ? '#,##0.00' : '#,##0')
const copiarEstilo = (destino, origen) => (destino.style = JSON.parse(JSON.stringify(origen.style || {})))

// Parte un texto en renglones de hasta "max" caracteres (respetando los saltos de línea que escribió el usuario).
function partirTexto(texto, max, renglones) {
  const salida = []
  for (const parrafo of String(texto || '').split(/\r?\n/)) {
    let actual = ''
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      if ((actual + ' ' + palabra).trim().length > max && actual) {
        salida.push(actual)
        actual = palabra
      } else actual = (actual + ' ' + palabra).trim()
    }
    salida.push(actual)
  }
  const limpio = salida.filter((x, i) => x || i < salida.length - 1)
  if (limpio.length <= renglones) return limpio
  const recorte = limpio.slice(0, renglones)
  recorte[renglones - 1] += ' …'
  return recorte
}

const bufferADataUrl = (buffer, extension) => {
  const bytes = new Uint8Array(buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/${extension || 'png'};base64,${btoa(bin)}`
}

// info = { titulo, cliente, autoriza, fecha ("AAAA-MM-DD"), observaciones, columnas (extra), hoja }
async function llenarFormato(filas, info) {
  const { default: ExcelJS } = await import('exceljs')
  const plantilla = await fetch(plantillaUrl).then((r) => {
    if (!r.ok) throw new Error('No se pudo cargar el formato de la solicitud de citas')
    return r.arrayBuffer()
  })
  const libro = new ExcelJS.Workbook()
  await libro.xlsx.load(plantilla)
  const ws = libro.worksheets[0]
  ws.name = info.hoja || 'CITAS'

  const extra = Math.max(0, filas.length - RENGLONES)
  if (extra) insertarRenglones(ws, PRIMERA + RENGLONES - 1, extra)
  const ultimo = PRIMERA + RENGLONES + extra - 1
  const filaTotal = FILA_TOTAL + extra
  const filaObs = FILA_OBS + extra
  const ultimaFila = filaObs + RENGLONES_OBS

  // Columnas extra (lote, precio, folio…): con el formato de la columna TRANSPORTE.
  const columnas = info.columnas || []
  const ultimaCol = ULTIMA_COLUMNA + columnas.length
  columnas.forEach((col, i) => {
    const c = ULTIMA_COLUMNA + 1 + i
    ws.getColumn(c).width = col.ancho || 12
    for (let r = 7; r <= filaTotal; r++) copiarEstilo(ws.getCell(r, c), ws.getCell(r, ULTIMA_COLUMNA))
    ws.getCell(7, c).value = col.titulo
    ws.mergeCells(7, c, 8, c)
  })
  if (columnas.length) {
    ws.unMergeCells('B1:Q2')
    ws.mergeCells(`B1:${colLetra(ultimaCol)}2`)
  }

  // Encabezado
  ws.getCell('B1').value = info.titulo || 'SOLICITUD DE CITAS'
  ws.getCell('F3').value = info.cliente || null
  ws.getCell('F4').value = info.autoriza || null
  ws.getCell('F5').value = fechaExcel(info.fecha)

  // Un renglón por producto. Las celdas del formato comparten objetos de estilo: cada una se separa antes de
  // cambiarle el formato de número, si no el cambio se pasa a otras celdas.
  const poner = (fila, col, valor, numFmt) => {
    const celda = fila.getCell(col)
    copiarEstilo(celda, celda)
    if (numFmt) celda.numFmt = numFmt
    celda.value = valor
  }
  filas.forEach((f, i) => {
    const fila = ws.getRow(PRIMERA + i)
    const cpt = numero(f.cajasPorTarima)
    const tarimas = numero(f.tarimas)
    const cajas = numero(f.cajas)
    poner(fila, 'B', fechaExcel(f.fechaRequerida), 'mm-dd-yy')
    poner(fila, 'C', f.horaCita || null, '@')
    poner(fila, 'D', f.movimiento || null)
    poner(fila, 'E', f.codigo || null, '@')
    poner(fila, 'F', f.descripcion || null)
    poner(fila, 'G', cpt, fmtCantidad(cpt))
    poner(fila, 'H', tarimas, fmtCantidad(tarimas))
    poner(fila, 'I', cajas, fmtCantidad(cajas))
    poner(fila, 'J', numero(f.kilos), '#,##0.00')
    poner(fila, 'K', f.almacenaje === 'Congelado' ? 'X' : null)
    poner(fila, 'L', f.almacenaje === 'Secos' ? 'X' : null)
    poner(fila, 'M', f.compania || null)
    poner(fila, 'N', f.placasCaja || null)
    poner(fila, 'O', f.placasTracto || null)
    poner(fila, 'P', f.chofer || null)
    poner(fila, 'Q', f.transporte || null)
    columnas.forEach((col, k) => poner(fila, ULTIMA_COLUMNA + 1 + k, col.valor(f), col.numFmt))
  })

  // Totales: tarimas y kilos (y las columnas extra que suman)
  const suma = (campo) => filas.reduce((s, f) => s + Number(f[campo] || 0), 0)
  for (const c of ['H', 'J']) copiarEstilo(ws.getCell(`${c}${filaTotal}`), ws.getCell(`${c}${filaTotal}`))
  ws.getCell(`J${filaTotal}`).numFmt = '#,##0.00'
  ws.getCell(`H${filaTotal}`).numFmt = Number.isInteger(suma('tarimas')) ? '#,##0' : '#,##0.00'
  ws.getCell(`H${filaTotal}`).value = { formula: `SUM(H${PRIMERA}:H${ultimo})`, result: suma('tarimas') }
  ws.getCell(`I${filaTotal}`).value = 'TOTAL'
  ws.getCell(`J${filaTotal}`).value = { formula: `SUM(J${PRIMERA}:J${ultimo})`, result: Math.round(suma('kilos') * 100) / 100 }
  columnas.forEach((col, k) => {
    if (!col.total) return
    const c = ULTIMA_COLUMNA + 1 + k
    const letra = colLetra(c)
    const celda = ws.getCell(filaTotal, c)
    copiarEstilo(celda, ws.getCell(`J${filaTotal}`))
    celda.numFmt = col.numFmt || '#,##0.00'
    celda.value = {
      formula: `SUM(${letra}${PRIMERA}:${letra}${ultimo})`,
      result: Math.round(filas.reduce((s, f) => s + Number(col.valor(f) || 0), 0) * 100) / 100,
    }
  })

  // Observaciones, en los renglones del formato
  partirTexto(info.observaciones, 130, RENGLONES_OBS).forEach((t, i) => {
    ws.getCell(`D${filaObs + i}`).value = t || null
  })

  // Logo del formato (para dibujarlo también en el PDF)
  const imagen = ws.getImages()[0]
  let logo = null
  if (imagen) {
    const img = libro.getImage(Number(imagen.imageId))
    const tl = imagen.range.tl
    const anchoCol = anchoPx(ws.getColumn((tl.nativeCol ?? 1) + 1).width)
    const altoFila = ((ws.getRow((tl.nativeRow ?? 0) + 1).height || 15) * 4) / 3
    logo = {
      data: bufferADataUrl(img.buffer, img.extension),
      formato: (img.extension || 'png').toUpperCase(),
      col: (tl.nativeCol ?? 1) + (tl.nativeColOff || 0) / 9525 / anchoCol,
      row: (tl.nativeRow ?? 0) + (tl.nativeRowOff || 0) / 9525 / altoFila,
      width: imagen.range.ext?.width || 184,
      height: imagen.range.ext?.height || 66,
    }
  }

  libro.calcProperties = { ...libro.calcProperties, fullCalcOnLoad: true }
  ws.pageSetup = {
    ...ws.pageSetup,
    paperSize: 1,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    scale: undefined,
    printArea: `A1:${colLetra(ultimaCol)}${ultimaFila}`,
    printTitlesRow: '7:8',
  }
  return { libro, ws, ultimaFila, ultimaCol, logo }
}

// ── PDF ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Colores del tema del formato (índice → color base); el tinte aclara (positivo) u oscurece (negativo).
const TEMA = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47']
const tema = (c) => {
  const base = TEMA[c.theme]
  if (!base) return null
  const t = c.tint || 0
  return [0, 2, 4].map((i) => {
    const v = parseInt(base.slice(i, i + 2), 16)
    return Math.round(t < 0 ? v * (1 + t) : v + (255 - v) * t)
  })
}
const miles = (n, dec) =>
  Number(n).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })
function mostrar(valor, fmt = '') {
  const v = valorDe(valor)
  if (v == null || v === '') return null
  if (v instanceof Date) {
    const [a, m, d] = v.toISOString().slice(0, 10).split('-')
    return { texto: `${d}/${m}/${a}` }
  }
  if (typeof v === 'number') {
    const pesos = fmt.includes('$')
    const dec = /0\.00/.test(fmt) ? 2 : 0
    return { texto: (pesos ? '$' : '') + miles(v, dec), numero: true }
  }
  return { texto: String(v) }
}

async function construirPdf(filas, info) {
  const { ws, ultimaFila, ultimaCol, logo } = await llenarFormato(filas, info)
  return hojaAPdf(ws, {
    ultimaFila,
    columnas: ultimaCol + 1, // una columna en blanco a la derecha, como el margen del formato
    orientacion: 'landscape',
    margen: 0.3 * 72,
    mostrar,
    tema,
    imagenes: logo ? [logo] : [],
    repetir: [7, 8],
  })
}

const limpiarNombre = (s) => s.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim()

export async function descargarSolicitudExcel(filas, info, nombre) {
  const { libro } = await llenarFormato(filas, info)
  const buffer = await libro.xlsx.writeBuffer()
  const archivo = `${limpiarNombre(nombre)}.xlsx`
  descargarBlob(buffer, archivo, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  return archivo
}

export async function descargarSolicitudPdf(filas, info, nombre) {
  const doc = await construirPdf(filas, info)
  const archivo = `${limpiarNombre(nombre)}.pdf`
  doc.save(archivo)
  return archivo
}

export async function imprimirSolicitud(filas, info) {
  imprimirPdf(await construirPdf(filas, info))
}
