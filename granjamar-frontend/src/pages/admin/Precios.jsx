import { useEffect, useMemo, useRef, useState } from 'react'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import Buscador from '../../components/Buscador'
import Paginacion from '../../components/Paginacion'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import { useToast } from '../../context/ToastContext'
import usePaginacion from '../../hooks/usePaginacion'
import { getPrecios, guardarPrecios } from '../../api/precios'
import { avisar } from '../../utils/avisoCarga'
import { normalizar } from '../../components/Autocompletar'

// Precios (solo administrador). Cada producto tiene un precio que vale en todas las sucursales (el "general") y,
// solo donde haga falta, un precio distinto para alguna sucursal. En la venta manda el de la sucursal y, si no tiene,
// el general. Sin ninguno, el producto no se puede vender ahí.
// Clave de una celda: "codigo|general" o "codigo|<idDireccion>".
const clave = (codigo, idDireccion) => `${codigo}|${idDireccion ?? 'general'}`
const money = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`
const aTexto = (n) => (n == null ? '' : String(Number(n)))

export default function Precios() {
  const toast = useToast()
  const [datos, setDatos] = useState({ locaciones: [], productos: [] })
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [soloSinPrecio, setSoloSinPrecio] = useState(false)
  const [cambios, setCambios] = useState({}) // clave → texto escrito
  const [guardando, setGuardando] = useState(false)
  const [detalle, setDetalle] = useState(null) // producto abierto en el cuadro de precio por sucursal
  const archivo = useRef(null)

  const cargar = () =>
    getPrecios()
      .then((r) => {
        setDatos(r.data)
        setErrorCarga(false)
      })
      .catch(avisar('No se pudieron cargar los precios', () => setErrorCarga(true)))
      .finally(() => setCargando(false))
  useEffect(() => {
    cargar()
  }, [])

  // Precio guardado de una celda.
  const original = (p, idDireccion) =>
    idDireccion == null ? p.precioGeneral : p.precios.find((x) => Number(x.idDireccion) === Number(idDireccion))?.precioKilo
  const valor = (p, idDireccion) => cambios[clave(p.codigo, idDireccion)] ?? aTexto(original(p, idDireccion))

  const escribir = (p, idDireccion, texto) => {
    const k = clave(p.codigo, idDireccion)
    setCambios((prev) => {
      const sig = { ...prev }
      if (texto === aTexto(original(p, idDireccion))) delete sig[k]
      else sig[k] = texto
      return sig
    })
  }

  // Sucursales con un precio distinto al de todas (las demás usan el de todas).
  const distintas = (p) => datos.locaciones.filter((l) => Number(valor(p, l.id)) > 0)
  // Le falta precio si alguna sucursal se queda sin ninguno: no hay precio para todas y esa sucursal no tiene el suyo.
  const faltaPrecio = (p) =>
    !(Number(valor(p, null)) > 0) &&
    (datos.locaciones.length === 0 || datos.locaciones.some((l) => !(Number(valor(p, l.id)) > 0)))

  // "Igual en todas": quita los precios distintos de cada sucursal (quedan como cambios sin guardar).
  const igualEnTodas = (p) => {
    for (const l of datos.locaciones) if (valor(p, l.id) !== '') escribir(p, l.id, '')
  }

  const filtrados = useMemo(() => {
    const q = normalizar(busqueda)
    const palabras = q ? q.split(/\s+/) : []
    return datos.productos.filter(
      (p) =>
        palabras.every((w) => normalizar(`${p.codigo} ${p.nombre}`).includes(w)) && (!soloSinPrecio || faltaPrecio(p)),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, busqueda, soloSinPrecio, cambios])
  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(filtrados, 50)
  const sinPrecio = useMemo(() => datos.productos.filter(faltaPrecio).length, [datos, cambios]) // eslint-disable-line react-hooks/exhaustive-deps

  const pendientes = Object.keys(cambios).length

  const guardar = async (lista) => {
    const errores = lista.filter((c) => c.precioKilo != null && !(c.precioKilo >= 0))
    if (errores.length) return toast.advertencia(`Precio no válido en ${errores[0].codigo}`)
    setGuardando(true)
    try {
      const r = await guardarPrecios(lista)
      toast.exito(r.data.cambiados ? `Se guardaron ${r.data.cambiados} precio(s)` : 'No había cambios')
      setCambios({})
      await cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudieron guardar los precios')
    } finally {
      setGuardando(false)
    }
  }

  const guardarCambios = () =>
    guardar(
      Object.entries(cambios).map(([k, texto]) => {
        const [codigo, suc] = [k.slice(0, k.lastIndexOf('|')), k.slice(k.lastIndexOf('|') + 1)]
        return {
          codigo,
          idDireccion: suc === 'general' ? null : Number(suc),
          precioKilo: String(texto).trim() === '' ? null : Number(texto),
        }
      }),
    )

  // Excel: Código | Producto | General (todas) | una columna por sucursal (solo si es distinto). Se descarga, se llena y se sube.
  const descargarExcel = async () => {
    const sucursales = datos.locaciones
    const { default: ExcelJS } = await import('exceljs')
    const libro = new ExcelJS.Workbook()
    const hoja = libro.addWorksheet('Precios')
    hoja.columns = [
      { header: 'Código', key: 'codigo', width: 12 },
      { header: 'Producto', key: 'nombre', width: 50 },
      { header: 'General', key: 'general', width: 12 },
      ...sucursales.map((l) => ({ header: l.nombre, key: `s${l.id}`, width: 16 })),
    ]
    for (const p of datos.productos) {
      const fila = { codigo: p.codigo, nombre: p.nombre, general: Number(valor(p, null)) || null }
      for (const l of sucursales) fila[`s${l.id}`] = Number(valor(p, l.id)) || null
      hoja.addRow(fila)
    }
    hoja.getRow(1).font = { bold: true }
    hoja.views = [{ state: 'frozen', ySplit: 1, xSplit: 2 }]
    for (let c = 3; c <= 2 + 1 + sucursales.length; c++) hoja.getColumn(c).numFmt = '#,##0.00'
    const buffer = await libro.xlsx.writeBuffer()
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'precios.xlsx'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const subirExcel = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { default: ExcelJS } = await import('exceljs')
      const libro = new ExcelJS.Workbook()
      await libro.xlsx.load(await file.arrayBuffer())
      const hoja = libro.worksheets[0]
      const texto = (v) => (v && typeof v === 'object' ? v.result ?? v.text ?? '' : v ?? '')
      const encabezados = []
      hoja.getRow(1).eachCell((celda, col) => (encabezados[col] = normalizar(String(texto(celda.value)).trim())))
      const colCodigo = encabezados.findIndex((h) => h === 'codigo')
      if (colCodigo < 0) return toast.advertencia('El Excel debe tener una columna "Código"')
      // Columnas de precio: "General" y las que se llaman como una sucursal.
      const columnas = []
      encabezados.forEach((h, col) => {
        if (h === 'general') columnas.push({ col, idDireccion: null })
        const l = datos.locaciones.find((x) => normalizar(x.nombre) === h)
        if (l) columnas.push({ col, idDireccion: l.id })
      })
      if (columnas.length === 0) return toast.advertencia('El Excel no tiene columnas de precio (General o el nombre de una sucursal)')
      const porCodigo = new Map(datos.productos.map((p) => [p.codigo.toUpperCase(), p]))
      const lista = []
      const desconocidos = []
      hoja.eachRow((fila, n) => {
        if (n === 1) return
        const codigo = String(texto(fila.getCell(colCodigo).value)).trim()
        if (!codigo) return
        const p = porCodigo.get(codigo.toUpperCase())
        if (!p) return desconocidos.push(codigo)
        for (const { col, idDireccion } of columnas) {
          const crudo = texto(fila.getCell(col).value)
          const precio = String(crudo).trim() === '' ? null : Number(String(crudo).replace(/[$,\s]/g, ''))
          if (precio != null && !(precio >= 0)) throw new Error(`Precio no válido en ${codigo}: "${crudo}"`)
          const antes = original(p, idDireccion)
          if ((antes ?? null) === (precio || null)) continue
          lista.push({ codigo: p.codigo, idDireccion, precioKilo: precio || null })
        }
      })
      if (desconocidos.length)
        toast.advertencia(`${desconocidos.length} código(s) no están en el kardex y se ignoraron: ${desconocidos.slice(0, 5).join(', ')}${desconocidos.length > 5 ? '…' : ''}`)
      if (lista.length === 0) return toast.exito('El Excel no trae precios distintos a los guardados')
      await guardar(lista)
    } catch (err) {
      toast.error(err.message || 'No se pudo leer el Excel')
    }
  }

  return (
    <Layout>
      <PageHeader titulo="Precios" />
      <div className="px-6 md:px-10">
        <p className="mb-4 text-sm text-gray-600">
          Busca el producto y da clic en Editar precios: ahí ves sus sucursales juntas. Escribe el precio en &quot;Mismo precio en
          todas&quot; y cambia solo las sucursales que vendan distinto. Un producto sin precio no se puede vender.
        </p>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Buscador
              valor={busqueda}
              onChange={(v) => {
                setBusqueda(v)
                setPagina(1)
              }}
              placeholder="Buscar por código o producto"
              className="w-80 max-w-full"
            />
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-teal"
                checked={soloSinPrecio}
                onChange={(e) => {
                  setSoloSinPrecio(e.target.checked)
                  setPagina(1)
                }}
              />
              Solo sin precio ({sinPrecio})
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="gm-pill" onClick={descargarExcel} disabled={cargando || datos.productos.length === 0}>
              Descargar Excel
            </button>
            <button className="gm-pill" onClick={() => archivo.current?.click()} disabled={cargando || guardando}>
              Subir Excel
            </button>
            <input ref={archivo} type="file" accept=".xlsx" className="hidden" onChange={subirExcel} />
            <button className="gm-btn-guardar" onClick={guardarCambios} disabled={guardando || pendientes === 0}>
              {guardando ? 'Guardando…' : `Guardar cambios${pendientes ? ` (${pendientes})` : ''}`}
            </button>
          </div>
        </div>

        {!cargando && datos.locaciones.length === 0 && !errorCarga && (
          <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            No hay sucursales de Granjamar. Agrega direcciones a la empresa Granjamar en Administración › Empresas; mientras,
            el precio vale para todas.
          </p>
        )}

        {cargando ? (
          <Cargando />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th className="italic">Código</th>
                    <th>Producto</th>
                    <th className="text-right">Precio kg</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((p) => (
                    <tr key={p.codigo} className={faltaPrecio(p) ? 'bg-orange-50' : undefined}>
                      <td className="font-mono text-sm">{p.codigo}</td>
                      <td className="text-sm">{p.nombre}</td>
                      <td className="text-right text-sm">
                        {Number(valor(p, null)) > 0 ? (
                          <span className={clave(p.codigo, null) in cambios ? 'font-semibold text-teal' : undefined}>
                            {money(valor(p, null))}
                          </span>
                        ) : (
                          <span className="text-gray-400">Sin precio</span>
                        )}
                        {distintas(p).length > 0 && (
                          <span className="block text-xs text-gray-500">{distintas(p).length} sucursal(es) con precio distinto</span>
                        )}
                      </td>
                      <td className="text-right">
                        <button className="gm-pill text-xs" onClick={() => setDetalle(p.codigo)}>
                          Editar precios
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filtrados.length === 0 && (
                    <tr>
                      <td colSpan={4} className="!py-12 text-center text-gray-400">
                        {errorCarga
                          ? 'No se pudo cargar la información. Recarga la página para intentar de nuevo.'
                          : busqueda || soloSinPrecio
                            ? 'Sin resultados'
                            : 'Sin productos en el kardex'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Paginacion total={total} porPagina={porPagina} paginaActual={pagina} onCambiar={setPagina} />
          </>
        )}
      </div>

      <Modal
        abierto={!!detalle}
        onCerrar={() => setDetalle(null)}
        titulo={`Precios — ${detalle ?? ''}`}
      >
        {(() => {
          const p = datos.productos.find((x) => x.codigo === detalle)
          if (!p) return null
          const general = Number(valor(p, null)) > 0 ? valor(p, null) : null
          return (
            <div className="space-y-4">
              <p className="text-sm">{p.nombre}</p>
              <div className="rounded-lg bg-teal/5 p-3">
                <label className="flex items-center justify-between gap-2 text-sm font-semibold text-teal">
                  Mismo precio en todas
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label="Mismo precio en todas"
                    placeholder="Sin precio"
                    className={`w-32 rounded border px-2 py-1 text-right text-sm ${
                      clave(p.codigo, null) in cambios ? 'border-teal bg-white font-semibold' : 'border-gray-300 bg-white'
                    }`}
                    value={valor(p, null)}
                    onChange={(e) => escribir(p, null, e.target.value)}
                  />
                </label>
                <button className="gm-pill mt-2 text-xs" onClick={() => igualEnTodas(p)} disabled={distintas(p).length === 0}>
                  Poner este precio en todas (quitar los distintos)
                </button>
              </div>
              <p className="text-xs text-gray-500">
                {general
                  ? `Las sucursales vacías venden a ${general}. Escribe solo en las que vendan distinto.`
                  : 'Sin precio en todas: las sucursales vacías no pueden vender este producto.'}
              </p>
              <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {datos.locaciones.map((l) => {
                  const k = clave(p.codigo, l.id)
                  return (
                    <label key={l.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 flex-1 break-words">{l.nombre}</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`Precio en ${l.nombre}`}
                        placeholder={general ?? 'Sin precio'}
                        className={`w-32 rounded border px-2 py-1 text-right text-sm ${
                          k in cambios ? 'border-teal bg-teal/5 font-semibold' : 'border-gray-300'
                        }`}
                        value={valor(p, l.id)}
                        onChange={(e) => escribir(p, l.id, e.target.value)}
                      />
                    </label>
                  )
                })}
              </div>
              <div className="flex justify-between gap-2">
                <button className="gm-btn-cancelar" onClick={() => setDetalle(null)}>
                  Cerrar
                </button>
                <button
                  className="gm-btn-guardar"
                  disabled={guardando || pendientes === 0}
                  onClick={async () => {
                    await guardarCambios()
                    setDetalle(null)
                  }}
                >
                  {guardando ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            </div>
          )
        })()}
      </Modal>
    </Layout>
  )
}
