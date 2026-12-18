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

// Precios por sucursal (solo administrador). Cada producto puede tener un precio general y uno por sucursal; en la venta
// manda el de la sucursal y, si no tiene, el general. Sin ninguno, el producto no se puede vender ahí.
// Clave de una celda: "codigo|general" o "codigo|<idDireccion>".
const clave = (codigo, idDireccion) => `${codigo}|${idDireccion ?? 'general'}`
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
  // Se captura una sucursal a la vez (son muchas para verlas todas juntas).
  const [idSucursal, setIdSucursal] = useState(() => Number(localStorage.getItem('precios.sucursal')) || null)
  const [copiar, setCopiar] = useState(null) // { origen, soloVacios } del cuadro "Copiar de otra sucursal"
  const archivo = useRef(null)

  const cargar = () =>
    getPrecios()
      .then((r) => {
        setDatos(r.data)
        setErrorCarga(false)
        setIdSucursal((actual) =>
          r.data.locaciones.some((l) => l.id === actual) ? actual : (r.data.locaciones[0]?.id ?? null),
        )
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

  const sucursal = datos.locaciones.find((l) => l.id === idSucursal) || null
  const elegirSucursal = (id) => {
    setIdSucursal(id)
    localStorage.setItem('precios.sucursal', String(id))
    setPagina(1)
  }

  // Sin precio en la sucursal elegida (ni general): ahí no se puede vender.
  const faltaPrecio = (p) =>
    !(Number(valor(p, null)) > 0) && (sucursal == null || !(Number(valor(p, sucursal.id)) > 0))

  // Copia a la sucursal elegida los precios de otra (como cambios sin guardar, para revisarlos antes).
  const aplicarCopia = () => {
    const { origen, soloVacios } = copiar
    let n = 0
    setCambios((prev) => {
      const sig = { ...prev }
      for (const p of datos.productos) {
        const desde = valor(p, origen)
        if (!(Number(desde) > 0)) continue
        if (soloVacios && Number(valor(p, sucursal.id)) > 0) continue
        if (desde === aTexto(original(p, sucursal.id))) delete sig[clave(p.codigo, sucursal.id)]
        else sig[clave(p.codigo, sucursal.id)] = desde
        n++
      }
      return sig
    })
    setCopiar(null)
    toast.exito(`${n} precio(s) copiados. Revisa y da Guardar cambios.`)
  }

  const filtrados = useMemo(() => {
    const q = normalizar(busqueda)
    const palabras = q ? q.split(/\s+/) : []
    return datos.productos.filter(
      (p) =>
        palabras.every((w) => normalizar(`${p.codigo} ${p.nombre}`).includes(w)) && (!soloSinPrecio || faltaPrecio(p)),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, busqueda, soloSinPrecio, cambios, idSucursal])
  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(filtrados, 50)
  const sinPrecio = useMemo(() => datos.productos.filter(faltaPrecio).length, [datos, cambios, idSucursal]) // eslint-disable-line react-hooks/exhaustive-deps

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

  // Excel: Código | Producto | General | una columna por sucursal. Se descarga, se llena y se vuelve a subir.
  const descargarExcel = async (todas = false) => {
    const sucursales = todas ? datos.locaciones : datos.locaciones.filter((l) => l.id === sucursal?.id)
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
    a.download = todas || !sucursal ? 'precios-todas-las-sucursales.xlsx' : `precios-${sucursal.nombre}.xlsx`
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
      <PageHeader titulo="Precios por sucursal" />
      <div className="px-6 md:px-10">
        <p className="mb-4 text-sm text-gray-600">
          Elige la sucursal y captura sus precios. En la venta manda el precio de la sucursal; si está vacío se usa el general.
          Un producto sin ninguno de los dos no se puede vender en esa sucursal. Deja la celda vacía para quitar un precio.
        </p>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {datos.locaciones.length > 0 && (
              <label className="flex items-center gap-2 text-sm font-semibold text-teal">
                Sucursal
                <select
                  className="gm-input !w-auto"
                  aria-label="Sucursal"
                  value={sucursal?.id ?? ''}
                  onChange={(e) => elegirSucursal(Number(e.target.value))}
                >
                  {datos.locaciones.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nombre}
                    </option>
                  ))}
                </select>
              </label>
            )}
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
            {datos.locaciones.length > 1 && sucursal && (
              <button className="gm-pill" onClick={() => setCopiar({ origen: datos.locaciones.find((l) => l.id !== sucursal.id).id, soloVacios: true })}>
                Copiar de otra sucursal
              </button>
            )}
            <button className="gm-pill" onClick={() => descargarExcel(false)} disabled={cargando || datos.productos.length === 0}>
              Descargar Excel
            </button>
            {datos.locaciones.length > 1 && (
              <button className="gm-pill" onClick={() => descargarExcel(true)} disabled={cargando || datos.productos.length === 0}>
                Excel de todas
              </button>
            )}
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
            solo se puede poner el precio general.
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
                    <th className="text-right">General</th>
                    {sucursal && <th className="text-right">{sucursal.nombre}</th>}
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((p) => (
                    <tr key={p.codigo} className={faltaPrecio(p) ? 'bg-orange-50' : undefined}>
                      <td className="font-mono text-sm">{p.codigo}</td>
                      <td className="text-sm">{p.nombre}</td>
                      {[null, ...(sucursal ? [sucursal.id] : [])].map((idDireccion) => {
                        const k = clave(p.codigo, idDireccion)
                        return (
                          <td key={k} className="text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Precio de ${p.codigo} ${idDireccion == null ? 'general' : `en ${sucursal.nombre}`}`}
                              placeholder={idDireccion == null ? '—' : Number(valor(p, null)) > 0 ? valor(p, null) : '—'}
                              className={`w-28 rounded border px-2 py-1 text-right text-sm ${
                                k in cambios ? 'border-teal bg-teal/5 font-semibold' : 'border-gray-300'
                              }`}
                              value={valor(p, idDireccion)}
                              onChange={(e) => escribir(p, idDireccion, e.target.value)}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                  {filtrados.length === 0 && (
                    <tr>
                      <td colSpan={sucursal ? 4 : 3} className="!py-12 text-center text-gray-400">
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

      <Modal abierto={!!copiar} onCerrar={() => setCopiar(null)} titulo={`Copiar precios a ${sucursal?.nombre ?? ''}`}>
        {copiar && (
          <div className="space-y-4">
            <label className="block">
              <span className="text-sm font-semibold text-teal">Copiar desde</span>
              <select
                className="gm-input mt-1"
                value={copiar.origen}
                onChange={(e) => setCopiar({ ...copiar, origen: Number(e.target.value) })}
              >
                {datos.locaciones
                  .filter((l) => l.id !== sucursal?.id)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nombre}
                    </option>
                  ))}
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-teal"
                checked={copiar.soloVacios}
                onChange={(e) => setCopiar({ ...copiar, soloVacios: e.target.checked })}
              />
              Solo los productos que todavía no tienen precio en {sucursal?.nombre}
            </label>
            <p className="text-xs text-gray-500">Los precios quedan como cambios sin guardar para que los revises antes de dar Guardar.</p>
            <div className="flex justify-between">
              <button className="gm-btn-cancelar" onClick={() => setCopiar(null)}>
                Cancelar
              </button>
              <button className="gm-btn-guardar" onClick={aplicarCopia}>
                Copiar
              </button>
            </div>
          </div>
        )}
      </Modal>
    </Layout>
  )
}
