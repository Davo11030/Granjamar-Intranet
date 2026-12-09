import { jsPDF } from 'jspdf'
import logoUrl from '../assets/logo-granjamar.png'
import { importeConLetra } from './numeroALetras'
import { formatearFecha, formatearHora } from './fecha'

// Nota de venta formal, tamaño carta (PDF). Encabezado con el logo y los datos de la empresa (Admin → Documentos), el
// recuadro con el folio y la fecha, los datos del cliente y de la venta, la tabla de productos (se reparte en varias
// hojas si hace falta, repitiendo el encabezado de la tabla), los totales con el importe con letra, las condiciones y
// las firmas de quien entrega y quien recibe. Todas las medidas están en puntos (carta = 612 × 792).

const ANCHO_HOJA = 612
const M = 40 // margen izquierdo y derecho
const DER = ANCHO_HOJA - M
const LIMITE = 738 // hasta dónde pueden bajar las filas antes del pie de página
const Y_PIE = 762

const AZUL = [18, 104, 179] // --color-marca
const AZUL_OSCURO = [13, 79, 136]
const TEAL = [6, 147, 164]
const GRIS_TEXTO = [90, 90, 90]
const GRIS_LINEA = [200, 205, 212]
const FONDO_SUAVE = [238, 244, 251]
const FONDO_FILA = [247, 249, 252]

// # · CÓDIGO · DESCRIPCIÓN · KILOS · PRECIO/KG · IMPORTE (el lote no va en la nota)
const COLUMNAS = [
  { titulo: '#', ancho: 22, alinea: 'center' },
  { titulo: 'CÓDIGO', ancho: 62 },
  { titulo: 'DESCRIPCIÓN', ancho: 0 }, // lo que sobre
  { titulo: 'KILOS', ancho: 64, alinea: 'right' },
  { titulo: 'PRECIO / KG', ancho: 72, alinea: 'right' },
  { titulo: 'IMPORTE', ancho: 82, alinea: 'right' },
]
COLUMNAS[2].ancho = DER - M - COLUMNAS.reduce((s, c) => s + c.ancho, 0)
let xCol = M
COLUMNAS.forEach((c) => {
  c.x = xCol
  xCol += c.ancho
})

const ALTO_ENCABEZADO_TABLA = 20
const ALTO_FILA = 18
const ALTO_RENGLON_EXTRA = 9.5 // cada renglón más de una descripción larga

const dinero = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const kilos = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })
// Fecha y hora de Ensenada, como en el resto de la intranet (el servidor manda UTC).
const fecha = (f) => formatearFecha(f)
const hora = (f) => formatearHora(f)
export const folioNota = (id) => String(id ?? '').padStart(6, '0')
export const nombreArchivoNota = (datos) => `Nota de venta ${folioNota(datos.id)}`

const cargarImagen = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })

function juntarPorProducto(lista) {
  const grupos = new Map()
  for (const d of lista) {
    const clave = `${d.producto ?? ''}|${d.precioKilo ?? ''}`
    const g = grupos.get(clave)
    if (g) g.kilos = Number(g.kilos || 0) + Number(d.kilos || 0)
    else grupos.set(clave, { ...d, kilos: Number(d.kilos || 0) })
  }
  return [...grupos.values()].map((d) => ({
    ...d,
    kilos: Math.round(d.kilos * 1000) / 1000,
    importe: d.precioKilo != null ? Math.round(d.kilos * Number(d.precioKilo) * 100) / 100 : null,
  }))
}

// datos = respuesta de GET /Ventas/{id}/nota-documento. Devuelve el documento (jsPDF) ya armado.
export async function crearNotaVentaPdf(datos, { logo } = {}) {
  const imagenLogo = logo ?? (await cargarImagen(logoUrl).catch(() => null))
  const doc = new jsPDF({ unit: 'pt', format: 'letter' })
  const cfg = datos.configuracion || {}
  const cliente = datos.cliente || {}
  // La nota no lleva lote: los renglones del mismo producto y precio que salieron de varios lotes se juntan en uno, con
  // su importe calculado sobre los kilos juntos (así la suma de importes cuadra con el total cobrado).
  const detalles = juntarPorProducto(datos.detalles || [])
  const folio = folioNota(datos.id)

  // ── utilidades de dibujo ──────────────────────────────────────────────────────────────────────────────────────────
  const fuente = (tam, estilo = 'normal', color = [0, 0, 0]) => {
    doc.setFont('helvetica', estilo)
    doc.setFontSize(tam)
    doc.setTextColor(...color)
  }
  // Texto en una sola línea: si no cabe en maxAncho se achica la letra (hasta 6 pt) en vez de salirse.
  const texto = (t, x, y, { tam = 9, estilo = 'normal', color, alinea = 'left', maxAncho } = {}) => {
    const v = t == null ? '' : String(t)
    if (!v) return
    let tamFinal = tam
    fuente(tamFinal, estilo, color)
    while (maxAncho && tamFinal > 6 && doc.getTextWidth(v) > maxAncho) {
      tamFinal -= 0.25
      doc.setFontSize(tamFinal)
    }
    doc.text(v, x, y, { align: alinea })
  }
  const linea = (x1, y1, x2, y2, color = GRIS_LINEA, grosor = 0.6) => {
    doc.setDrawColor(...color)
    doc.setLineWidth(grosor)
    doc.line(x1, y1, x2, y2)
  }
  const caja = (x, y, w, h, { relleno, borde = GRIS_LINEA, grosor = 0.6, radio = 0 } = {}) => {
    if (relleno) doc.setFillColor(...relleno)
    if (borde) {
      doc.setDrawColor(...borde)
      doc.setLineWidth(grosor)
    }
    const modo = relleno && borde ? 'FD' : relleno ? 'F' : 'S'
    if (radio) doc.roundedRect(x, y, w, h, radio, radio, modo)
    else doc.rect(x, y, w, h, modo)
  }

  // ── encabezado (completo en la primera hoja, corto en las siguientes) ─────────────────────────────────────────────
  const encabezadoCompleto = () => {
    const altoLogo = 58
    const anchoLogo = imagenLogo ? (altoLogo * imagenLogo.width) / imagenLogo.height : 0
    if (imagenLogo) doc.addImage(imagenLogo, 'PNG', M, 34, anchoLogo, altoLogo)
    const xEmp = M + (anchoLogo ? anchoLogo + 12 : 0)
    const anchoEmp = 372 - xEmp
    texto(cfg.RazonSocial, xEmp, 50, { tam: 15, estilo: 'bold', color: AZUL_OSCURO, maxAncho: anchoEmp })
    let y = 63
    if (cfg.Sucursal) {
      texto(cfg.Sucursal, xEmp, y, { tam: 8.5, estilo: 'bold', color: TEAL, maxAncho: anchoEmp })
      y += 12
    }
    const datosEmpresa = [
      cfg.Rfc && `RFC: ${cfg.Rfc}`,
      cfg.Domicilio,
      [cfg.Telefono && `Tel. ${cfg.Telefono}`, cfg.Correo].filter(Boolean).join('   ·   '),
    ].filter(Boolean)
    datosEmpresa.forEach((t) => {
      texto(t, xEmp, y, { tam: 7.8, color: GRIS_TEXTO, maxAncho: anchoEmp })
      y += 10
    })

    // Recuadro del folio
    const xF = 392
    const wF = DER - xF
    caja(xF, 34, wF, 74, { borde: AZUL, grosor: 1, radio: 4 })
    caja(xF, 34, wF, 22, { relleno: AZUL, borde: null, radio: 4 })
    doc.setFillColor(...AZUL)
    doc.rect(xF, 46, wF, 10, 'F') // esquinas de abajo de la franja, rectas
    texto('NOTA DE VENTA', xF + wF / 2, 49, { tam: 11, estilo: 'bold', color: [255, 255, 255], alinea: 'center' })
    texto('FOLIO', xF + 10, 72, { tam: 7, estilo: 'bold', color: GRIS_TEXTO })
    texto(`N° ${folio}`, DER - 10, 73, { tam: 14, estilo: 'bold', color: [190, 30, 45], alinea: 'right' })
    linea(xF + 8, 80, DER - 8, 80)
    texto('FECHA', xF + 10, 93, { tam: 7, estilo: 'bold', color: GRIS_TEXTO })
    texto(fecha(datos.fechaRegistro), xF + 10, 102, { tam: 9 })
    texto('HORA', DER - 10, 93, { tam: 7, estilo: 'bold', color: GRIS_TEXTO, alinea: 'right' })
    texto(hora(datos.fechaRegistro), DER - 10, 102, { tam: 9, alinea: 'right' })

    linea(M, 120, DER, 120, AZUL, 1.5)
    return 120
  }
  const encabezadoCorto = () => {
    texto(cfg.RazonSocial, M, 48, { tam: 11, estilo: 'bold', color: AZUL_OSCURO, maxAncho: 300 })
    texto(`NOTA DE VENTA  N° ${folio}`, DER, 48, { tam: 10, estilo: 'bold', color: AZUL, alinea: 'right' })
    texto(`${cliente.nombre || 'Público en general'} · ${fecha(datos.fechaRegistro)} · continuación`, DER, 60, {
      tam: 7.5, color: GRIS_TEXTO, alinea: 'right', maxAncho: 300,
    })
    linea(M, 68, DER, 68, AZUL, 1.2)
    return 68
  }

  // ── datos del cliente y de la venta ───────────────────────────────────────────────────────────────────────────────
  const bloqueDatos = (yIni) => {
    const y = yIni + 12
    const wCli = 340
    const xVta = M + wCli + 12
    const wVta = DER - xVta

    const etiquetaValor = (x, yy, etiqueta, valor, ancho) => {
      texto(etiqueta, x, yy, { tam: 7, estilo: 'bold', color: GRIS_TEXTO })
      fuente(9)
      const lineas = doc.splitTextToSize(valor || '—', ancho).slice(0, 2)
      lineas.forEach((l, i) => doc.text(l, x, yy + 10 + i * 10.5))
      return yy + 10 + lineas.length * 10.5 + 4
    }

    // Cliente
    const filasCliente = (medir) => {
      let yy = y + 30
      const xIzq = M + 10
      const anchoIzq = wCli - 20
      if (!medir) texto(cliente.nombre || 'Público en general', xIzq, y + 27, { tam: 10.5, estilo: 'bold', maxAncho: anchoIzq })
      yy = y + 38
      const rfcTel = [cliente.rfc && `RFC: ${cliente.rfc}`, cliente.telefono && `Tel. ${cliente.telefono}`].filter(Boolean).join('     ')
      if (rfcTel) {
        if (!medir) texto(rfcTel, xIzq, yy + 2, { tam: 8.5, color: [40, 40, 40], maxAncho: anchoIzq })
        yy += 12
      }
      if (cliente.domicilio) {
        fuente(8.5, 'normal', [40, 40, 40])
        const lineas = doc.splitTextToSize(cliente.domicilio, anchoIzq).slice(0, 2)
        if (!medir) lineas.forEach((l, i) => doc.text(l, xIzq, yy + 2 + i * 10.5))
        yy += lineas.length * 10.5 + 1.5
      }
      return yy
    }
    // Venta
    const filasVenta = (medir) => {
      const xD = xVta + 10
      const anchoD = wVta - 20
      if (medir) {
        let yy = y + 27
        ;[datos.formaPago, datos.lugarEntrega, datos.usuario].forEach((v, i) => {
          if (i === 1 && !datos.lugarEntrega) return
          fuente(9)
          yy += 10 + Math.min(2, doc.splitTextToSize(v || '—', anchoD).length) * 10.5 + 4
        })
        return yy
      }
      let yy = y + 27
      yy = etiquetaValor(xD, yy, 'FORMA DE PAGO', datos.formaPago, anchoD)
      if (datos.lugarEntrega) yy = etiquetaValor(xD, yy, 'LUGAR DE ENTREGA', datos.lugarEntrega, anchoD)
      return etiquetaValor(xD, yy, 'ATENDIÓ', datos.usuario, anchoD)
    }

    const alto = Math.max(filasCliente(true), filasVenta(true), y + 62) - y + 4
    caja(M, y, wCli, alto, { radio: 3 })
    caja(xVta, y, wVta, alto, { radio: 3 })
    ;[
      [M, wCli, 'DATOS DEL CLIENTE'],
      [xVta, wVta, 'DATOS DE LA VENTA'],
    ].forEach(([x, w, t]) => {
      caja(x, y, w, 15, { relleno: FONDO_SUAVE, borde: null, radio: 3 })
      doc.setFillColor(...FONDO_SUAVE)
      doc.rect(x, y + 8, w, 7, 'F')
      linea(x, y + 15, x + w, y + 15)
      caja(x, y, w, alto, { radio: 3 }) // vuelve a trazar el borde sobre el relleno
      texto(t, x + 10, y + 10.5, { tam: 7.5, estilo: 'bold', color: AZUL_OSCURO })
    })
    filasCliente(false)
    filasVenta(false)
    return y + alto
  }

  // ── tabla ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const encabezadoTabla = (y) => {
    doc.setFillColor(...AZUL)
    doc.rect(M, y, DER - M, ALTO_ENCABEZADO_TABLA, 'F')
    COLUMNAS.forEach((c) => {
      const x = c.alinea === 'right' ? c.x + c.ancho - 6 : c.alinea === 'center' ? c.x + c.ancho / 2 : c.x + 6
      texto(c.titulo, x, y + 13.2, { tam: 7.5, estilo: 'bold', color: [255, 255, 255], alinea: c.alinea || 'left' })
    })
    return y + ALTO_ENCABEZADO_TABLA
  }
  fuente(8.5)
  const filas = detalles.map((d, i) => {
    const descripcion = doc.splitTextToSize(d.descripcion || '—', COLUMNAS[2].ancho - 12).slice(0, 3)
    return { d, i, descripcion, alto: ALTO_FILA + (descripcion.length - 1) * ALTO_RENGLON_EXTRA }
  })
  const dibujarFila = (f, y) => {
    const { d, i, descripcion, alto } = f
    if (i % 2 === 1) {
      doc.setFillColor(...FONDO_FILA)
      doc.rect(M, y, DER - M, alto, 'F')
    }
    linea(M, y + alto, DER, y + alto, [225, 229, 235], 0.5)
    const yt = y + 12
    const c = COLUMNAS
    texto(String(i + 1), c[0].x + c[0].ancho / 2, yt, { tam: 8, color: GRIS_TEXTO, alinea: 'center' })
    texto(d.producto || '—', c[1].x + 6, yt, { tam: 8.5, maxAncho: c[1].ancho - 10 })
    fuente(8.5)
    descripcion.forEach((l, k) => doc.text(l, c[2].x + 6, yt + k * ALTO_RENGLON_EXTRA))
    texto(kilos(d.kilos), c[3].x + c[3].ancho - 6, yt, { tam: 8.5, alinea: 'right' })
    texto(d.precioKilo != null ? dinero(d.precioKilo) : '—', c[4].x + c[4].ancho - 6, yt, { tam: 8.5, alinea: 'right' })
    texto(d.importe != null ? dinero(d.importe) : '—', c[5].x + c[5].ancho - 6, yt, { tam: 8.5, estilo: 'bold', alinea: 'right' })
  }

  // ── totales, condiciones y firmas ───────────────────────────────────────────────────────────────────────────────
  const total = Number(datos.total || 0)
  const descuento = Number(datos.descuento || 0)
  const conPrecio = detalles.length > 0 && detalles.every((d) => d.importe != null)
  const subtotal = conPrecio
    ? detalles.reduce((s, d) => s + Number(d.importe), 0)
    : descuento > 0 && descuento < 100 ? total / (1 - descuento / 100) : total
  const totalKilos = detalles.reduce((s, d) => s + Number(d.kilos || 0), 0)
  const efectivo = Number(datos.efectivoRecibido || 0)

  const renglonesTotales = [
    ...(descuento > 0
      ? [
          ['Subtotal', dinero(subtotal)],
          [`Descuento (${descuento}%)`, `-${dinero(subtotal - total)}`],
        ]
      : []),
  ]
  const renglonesPago = efectivo > 0 ? [['Efectivo recibido', dinero(efectivo)], ['Cambio', dinero(Math.max(0, efectivo - total))]] : []
  fuente(7.5)
  const lineasCondiciones = cfg.Condiciones ? doc.splitTextToSize(cfg.Condiciones, DER - M - 20) : []
  const ALTO_FIRMAS = 74
  const altoTotales =
    14 + Math.max(58, renglonesTotales.length * 14 + 26 + renglonesPago.length * 12 + 4) +
    (lineasCondiciones.length ? 18 + lineasCondiciones.length * 9.5 : 0)

  const bloqueTotales = (yIni) => {
    let y = yIni + 14
    const xT = 392
    // Importe con letra y total de kilos (izquierda)
    const wL = xT - M - 12
    caja(M, y, wL, 58, { radio: 3 })
    texto('IMPORTE CON LETRA', M + 10, y + 13, { tam: 7, estilo: 'bold', color: GRIS_TEXTO })
    fuente(8.5, 'bold')
    doc.splitTextToSize(importeConLetra(total), wL - 20).slice(0, 2).forEach((l, i) => doc.text(l, M + 10, y + 25 + i * 10.5))
    texto(`Total de kilos: ${kilos(totalKilos)} kg   ·   Partidas: ${detalles.length}`, M + 10, y + 51, { tam: 7.8, color: GRIS_TEXTO })

    // Totales (derecha)
    let yy = y + 4
    renglonesTotales.forEach(([e, v]) => {
      texto(e, xT + 6, yy + 9, { tam: 8.5, color: [50, 50, 50] })
      texto(v, DER - 6, yy + 9, { tam: 9, alinea: 'right', color: e.startsWith('Desc') ? [190, 30, 45] : [0, 0, 0] })
      yy += 14
    })
    doc.setFillColor(...AZUL)
    doc.roundedRect(xT, yy, DER - xT, 22, 3, 3, 'F')
    texto('TOTAL', xT + 10, yy + 14.5, { tam: 10, estilo: 'bold', color: [255, 255, 255] })
    texto(dinero(total), DER - 8, yy + 15, { tam: 12.5, estilo: 'bold', color: [255, 255, 255], alinea: 'right' })
    yy += 26
    renglonesPago.forEach(([e, v]) => {
      texto(e, xT + 6, yy + 8, { tam: 8, color: GRIS_TEXTO })
      texto(v, DER - 6, yy + 8, { tam: 8.5, alinea: 'right', color: GRIS_TEXTO })
      yy += 12
    })
    y = Math.max(y + 58, yy) + 4

    if (lineasCondiciones.length) {
      y += 10
      texto('CONDICIONES', M, y, { tam: 7, estilo: 'bold', color: GRIS_TEXTO })
      fuente(7.5, 'normal', GRIS_TEXTO)
      lineasCondiciones.forEach((l, i) => doc.text(l, M, y + 10 + i * 9.5))
      y += 8 + lineasCondiciones.length * 9.5
    }
    return y
  }

  const bloqueFirmas = (y) => {
    const w = 200
    const x1 = M + 30
    const x2 = DER - 30 - w
    if (cfg.Recibe) {
      fuente(7.5, 'italic', GRIS_TEXTO)
      doc.splitTextToSize(cfg.Recibe, w + 20).slice(0, 2).forEach((l, i) => doc.text(l, x2 + w / 2, y + 8 + i * 9, { align: 'center' }))
    }
    const yL = y + 48
    linea(x1, yL, x1 + w, yL, [60, 60, 60], 0.7)
    linea(x2, yL, x2 + w, yL, [60, 60, 60], 0.7)
    texto('ENTREGÓ', x1 + w / 2, yL + 11, { tam: 7.5, estilo: 'bold', color: GRIS_TEXTO, alinea: 'center' })
    texto(datos.usuario, x1 + w / 2, yL + 21, { tam: 8, alinea: 'center', maxAncho: w })
    texto('RECIBIÓ DE CONFORMIDAD', x2 + w / 2, yL + 11, { tam: 7.5, estilo: 'bold', color: GRIS_TEXTO, alinea: 'center' })
    texto(cliente.nombre === 'Público en general' ? 'Nombre y firma' : cliente.nombre, x2 + w / 2, yL + 21, {
      tam: 8, alinea: 'center', maxAncho: w,
    })
  }

  // ── armado de las hojas ─────────────────────────────────────────────────────────────────────────────────────────
  let y = bloqueDatos(encabezadoCompleto())
  y = encabezadoTabla(y + 14)
  if (filas.length === 0) {
    texto('Esta venta no tiene productos registrados', (M + DER) / 2, y + 20, { tam: 9, color: GRIS_TEXTO, alinea: 'center' })
    y += 32
  }
  filas.forEach((f) => {
    if (y + f.alto > LIMITE) {
      doc.addPage()
      y = encabezadoTabla(encabezadoCorto() + 14)
    }
    dibujarFila(f, y)
    y += f.alto
  })
  linea(M, y, DER, y, AZUL, 0.8)

  // Si los totales y las firmas ya no caben, pasan a una hoja nueva.
  if (y + altoTotales + ALTO_FIRMAS + 10 > LIMITE + 10) {
    doc.addPage()
    y = encabezadoCorto() + 6
  }
  y = bloqueTotales(y)
  // Las firmas van abajo de la hoja (o justo después de los totales si no hay espacio de sobra).
  bloqueFirmas(Math.max(y + 14, LIMITE - ALTO_FIRMAS + 8))

  // Pie de página en todas las hojas
  const paginas = doc.getNumberOfPages()
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p)
    linea(M, Y_PIE - 10, DER, Y_PIE - 10, GRIS_LINEA, 0.5)
    texto(cfg.Pie, M, Y_PIE, { tam: 7, color: GRIS_TEXTO, maxAncho: 400 })
    texto(`Nota de venta N° ${folio}   ·   Página ${p} de ${paginas}`, DER, Y_PIE, { tam: 7, color: GRIS_TEXTO, alinea: 'right' })
  }

  doc.setProperties({ title: nombreArchivoNota(datos), subject: 'Nota de venta', creator: 'Granjamar Intranet' })
  return doc
}

// Arma la nota y la descarga. Devuelve el nombre del archivo.
export async function descargarNotaVentaPdf(datos) {
  const doc = await crearNotaVentaPdf(datos)
  const nombre = `${nombreArchivoNota(datos)}.pdf`
  doc.save(nombre)
  return nombre
}

// Arma la nota y la devuelve en base64 (sin el prefijo "data:"), para mandarla por correo desde la API.
export async function notaVentaPdfBase64(datos) {
  const doc = await crearNotaVentaPdf(datos)
  return doc.output('datauristring').split(',')[1]
}
