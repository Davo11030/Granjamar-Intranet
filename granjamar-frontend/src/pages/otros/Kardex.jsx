import { useEffect, useState } from 'react'
import Layout from '../../components/Layout'
import { useAuth } from '../../context/AuthContext'
import PageHeader from '../../components/PageHeader'
import Buscador from '../../components/Buscador'
import Paginacion from '../../components/Paginacion'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import AgregarBoton from '../../components/AgregarBoton'
import ConfirmarBaja from '../../components/ConfirmarBaja'
import { useToast } from '../../context/ToastContext'
import usePaginacion from '../../hooks/usePaginacion'
import {
  getKardex,
  crearProducto,
  actualizarProducto,
  darDeBajaProducto,
  getEspecies,
  getMarcas,
  getTallas,
  getPesosCaja,
  getPresentaciones,
} from '../../api/kardex'
import { avisar } from '../../utils/avisoCarga'
import { nombreProducto } from '../../utils/producto'
import { getLocacionesPrecio, guardarPrecios } from '../../api/precios'

// precios: { [idDireccion]: texto } = precio de cada sucursal (solo lo ve y lo guarda el administrador).
const FORM = { codigo: '', idEspecie: '', idTalla: '', idMarca: '', idPesoCaja: '', precioKilo: '', idsPresentacion: [], precios: {} }
const money = (n) => `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`

export default function Kardex() {
  const [errorCarga, setErrorCarga] = useState(false)
  const { puede, esAdmin } = useAuth()
  const [locaciones, setLocaciones] = useState([]) // sucursales de Granjamar, para el precio de cada una
  const toast = useToast()
  const [datos, setDatos] = useState([])
  const [cat, setCat] = useState({ especies: [], marcas: [], tallas: [], pesosCaja: [], presentaciones: [] })
  const [cargando, setCargando] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [modal, setModal] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [form, setForm] = useState({ ...FORM })
  const [editando, setEditando] = useState(null) // código del producto que se edita; null = alta nueva
  const [filtroPres, setFiltroPres] = useState('') // filtro de la lista de presentaciones (pueden ser muchas)
  const [baja, setBaja] = useState(null) // producto que se va a dar de baja
  const [dandoDeBaja, setDandoDeBaja] = useState(false)

  const confirmarBaja = async () => {
    setDandoDeBaja(true)
    try {
      await darDeBajaProducto(baja.codigo)
      toast.exito(`${baja.codigo} dado de baja`)
      setBaja(null)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo dar de baja el producto')
    } finally {
      setDandoDeBaja(false)
    }
  }

  const cargar = () => {
    Promise.all([getKardex(), getEspecies(), getMarcas(), getTallas(), getPesosCaja(), getPresentaciones()])
      .then(([k, e, m, t, p, pr]) => {
        setDatos(k.data)
        setCat({ especies: e.data, marcas: m.data, tallas: t.data, pesosCaja: p.data, presentaciones: pr.data })
      })
      .catch(avisar('No se pudo cargar el kardex', () => setErrorCarga(true)))
      .finally(() => setCargando(false))
  }
  useEffect(cargar, [])
  useEffect(() => {
    if (esAdmin) getLocacionesPrecio().then((r) => setLocaciones(r.data)).catch(avisar('No se pudieron cargar las sucursales'))
  }, [esAdmin])

  const abrirNuevo = () => {
    setEditando(null)
    setForm({ ...FORM })
    setModal(true)
  }

  const abrirEdicion = (p) => {
    setEditando(p.codigo)
    setForm({
      codigo: p.codigo,
      idEspecie: String(p.idEspecie ?? ''),
      idTalla: p.idTalla != null ? String(p.idTalla) : '',
      idMarca: p.idMarca != null ? String(p.idMarca) : '',
      idPesoCaja: p.idPesoCaja != null ? String(p.idPesoCaja) : '',
      precioKilo: String(p.precioKilo ?? ''),
      idsPresentacion: (p.idsPresentacion || []).map(String),
      precios: Object.fromEntries((p.preciosSucursal || []).map((x) => [x.idDireccion, String(x.precioKilo)])),
    })
    setModal(true)
  }

  const guardar = async () => {
    if (!form.codigo.trim()) return toast.advertencia('El código es obligatorio')
    if (!form.idEspecie) return toast.advertencia('Selecciona la especie')
    // El precio es opcional (se puede poner después aquí o en Administración › Precios por sucursal).
    if (form.precioKilo !== '' && !(Number(form.precioKilo) >= 0)) return toast.advertencia('Indica un precio por kilo válido')
    setGuardando(true)
    try {
      const datosProducto = {
        codigo: form.codigo.trim(),
        idEspecie: Number(form.idEspecie),
        idTalla: form.idTalla ? Number(form.idTalla) : null,
        idMarca: form.idMarca ? Number(form.idMarca) : null,
        idPesoCaja: form.idPesoCaja ? Number(form.idPesoCaja) : null,
        precioKilo: form.precioKilo === '' || Number(form.precioKilo) === 0 ? null : Number(form.precioKilo),
        idsPresentacion: form.idsPresentacion.map(Number),
      }
      // Precios por sucursal que cambiaron (vacío = quitar). Se guardan después del producto.
      const antes = editando ? datos.find((d) => d.codigo === editando)?.preciosSucursal || [] : []
      const cambiosPrecio = esAdmin
        ? locaciones
            .map((l) => {
              const texto = String(form.precios[l.id] ?? '').trim()
              const nuevo = texto === '' || Number(texto) === 0 ? null : Number(texto)
              const viejo = antes.find((x) => Number(x.idDireccion) === Number(l.id))?.precioKilo ?? null
              return nuevo === viejo ? null : { codigo: datosProducto.codigo, idDireccion: l.id, precioKilo: nuevo }
            })
            .filter(Boolean)
        : []
      if (cambiosPrecio.some((c) => c.precioKilo != null && !(c.precioKilo > 0)))
        return toast.advertencia('Revisa los precios por sucursal')
      if (editando) {
        await actualizarProducto(editando, datosProducto)
        toast.exito('Producto actualizado')
      } else {
        await crearProducto(datosProducto)
        toast.exito('Producto agregado al kardex')
      }
      if (cambiosPrecio.length) {
        try {
          await guardarPrecios(cambiosPrecio)
        } catch (e) {
          toast.error(e.response?.data?.mensaje || 'El producto se guardó, pero no los precios por sucursal')
        }
      }
      setModal(false)
      setForm({ ...FORM })
      setEditando(null)
      cargar()
    } catch (e) {
      toast.error(
        e.response?.status === 403
          ? 'No tienes permiso para modificar productos'
          : e.response?.data?.mensaje || 'No se pudo guardar el producto',
      )
    } finally {
      setGuardando(false)
    }
  }

  const filtrados = datos.filter((d) => {
    const q = busqueda.toLowerCase()
    return (
      (d.codigo || '').toLowerCase().includes(q) ||
      nombreProducto(d).toLowerCase().includes(q) ||
      (d.especie || '').toLowerCase().includes(q) ||
      (d.talla || '').toLowerCase().includes(q)
    )
  })
  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(filtrados, 20)

  return (
    <Layout>
      <PageHeader titulo="Kardex" />

      <div className="px-6 md:px-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Buscador
            valor={busqueda}
            onChange={(v) => {
              setBusqueda(v)
              setPagina(1)
            }}
            placeholder="Buscar por código, especie, marca o talla"
            className="w-80 max-w-full"
          />
          <div className="flex flex-wrap items-center gap-3">
            {puede('productos', 'crear') && <AgregarBoton onClick={abrirNuevo}>Agregar</AgregarBoton>}
          </div>
        </div>

        {cargando ? (
          <Cargando />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th className="italic">Codigo</th>
                    <th>Descripción</th>
                    <th>Especie</th>
                    <th className="text-right">Peso x caja kg</th>
                    <th className="text-right">Precio general kg</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((item) => (
                    <tr key={item.codigo}>
                      <td className="font-mono text-sm">{item.codigo}</td>
                      <td>{nombreProducto(item)}</td>
                      <td>{item.especie}</td>
                      <td className="text-right">{item.pesoCaja ?? 'Peso variado'}</td>
                      <td className="text-right">
                        {item.precioKilo != null ? money(item.precioKilo) : <span className="text-gray-400">Sin precio</span>}
                        {item.preciosSucursal?.length > 0 && (
                          <span className="block text-xs text-gray-500">+{item.preciosSucursal.length} por sucursal</span>
                        )}
                      </td>
                      <td className="text-right">
                        {puede('productos', 'editar') && (
                          <button className="gm-pill" onClick={() => abrirEdicion(item)}>
                            Editar
                          </button>
                        )}
                        {puede('productos', 'eliminar') && (
                          <button className="gm-pill ml-2" onClick={() => setBaja(item)}>
                            Dar de baja
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filtrados.length === 0 && (
                    <tr>
                      <td colSpan={6} className="!py-12 text-center text-gray-400">
                        {busqueda ? 'Sin resultados para esa búsqueda' : (errorCarga ? 'No se pudo cargar la información. Recarga la página para intentar de nuevo.' : 'Sin productos en el kardex')}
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

      <Modal abierto={modal} onCerrar={() => setModal(false)} titulo={editando ? `Editar producto — ${editando}` : 'Nuevo producto'} ancho="max-w-lg">
        {cat.especies.length === 0 && (
          <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Todavía no hay especies. El administrador debe darlas de alta, junto con marcas y tallas,
            en Administración › Catálogos del kardex antes de crear productos.
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="text-sm font-semibold text-teal">Código *</span>
            <input className="gm-input mt-1 font-mono disabled:opacity-60" disabled={!!editando} value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Especie *</span>
            <select className="gm-input mt-1" value={form.idEspecie} onChange={(e) => setForm({ ...form, idEspecie: e.target.value })}>
              <option value="">Selecciona…</option>
              {cat.especies.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Marca</span>
            <select className="gm-input mt-1" value={form.idMarca} onChange={(e) => setForm({ ...form, idMarca: e.target.value })}>
              <option value="">Sin marca</option>
              {cat.marcas.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Talla</span>
            <select className="gm-input mt-1" value={form.idTalla} onChange={(e) => setForm({ ...form, idTalla: e.target.value })}>
              <option value="">Sin talla</option>
              {cat.tallas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Peso por caja</span>
            <select className="gm-input mt-1" value={form.idPesoCaja} onChange={(e) => setForm({ ...form, idPesoCaja: e.target.value })}>
              <option value="">Peso variado</option>
              {cat.pesosCaja.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.peso} kg
                </option>
              ))}
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="text-sm font-semibold text-teal">Precio general por kilo (opcional)</span>
            <input type="number" min="0" step="0.01" className="gm-input mt-1" value={form.precioKilo} onChange={(e) => setForm({ ...form, precioKilo: e.target.value })} />
            <span className="mt-1 block text-xs text-gray-500">
              {esAdmin && locaciones.length
                ? 'Se usa en las sucursales que no tengan su propio precio abajo. Vacío = sin precio (no se puede vender).'
                : 'Vacío = todavía sin precio (no se puede vender).'}
            </span>
          </label>
          {esAdmin && locaciones.length > 0 && (
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-teal">Precio por sucursal</span>
                <button
                  type="button"
                  className="gm-pill text-xs"
                  disabled={!(Number(form.precioKilo) > 0)}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, precios: Object.fromEntries(locaciones.map((l) => [l.id, prev.precioKilo])) }))
                  }
                >
                  Poner el general en todas
                </button>
              </div>
              <div className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
                {locaciones.map((l) => (
                  <label key={l.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 flex-1 break-words">
                      {l.nombre}
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`Precio en ${l.nombre}`}
                      placeholder={Number(form.precioKilo) > 0 ? `${form.precioKilo} (general)` : 'Sin precio'}
                      className="gm-input !w-36 shrink-0 text-right"
                      value={form.precios[l.id] ?? ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, precios: { ...prev.precios, [l.id]: e.target.value } }))}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="sm:col-span-2">
            <span className="text-sm font-semibold text-teal">Presentaciones</span>
            {cat.presentaciones.length > 12 && (
              <input
                className="gm-input mt-1"
                placeholder="Filtrar presentaciones…"
                value={filtroPres}
                onChange={(e) => setFiltroPres(e.target.value)}
              />
            )}
            <div className="mt-2 flex max-h-48 flex-wrap gap-3 overflow-y-auto">
              {cat.presentaciones
                .filter(
                  (p) =>
                    form.idsPresentacion.includes(String(p.id)) ||
                    (p.nombre || '').toLowerCase().includes(filtroPres.trim().toLowerCase()),
                )
                // Las que ya tiene el producto, primero.
                .sort((a, b) => form.idsPresentacion.includes(String(b.id)) - form.idsPresentacion.includes(String(a.id)))
                .map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    className="accent-teal"
                    checked={form.idsPresentacion.includes(String(p.id))}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        idsPresentacion: e.target.checked
                          ? [...prev.idsPresentacion, String(p.id)]
                          : prev.idsPresentacion.filter((id) => id !== String(p.id)),
                      }))
                    }
                  />
                  {p.nombre}
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-8 flex justify-between">
          <button className="gm-btn-cancelar" onClick={() => setModal(false)}>
            Cancelar
          </button>
          <button className="gm-btn-guardar" onClick={guardar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </Modal>

      <ConfirmarBaja
        abierto={!!baja}
        titulo="Dar de baja producto"
        texto={baja ? `${baja.codigo} dejará de aparecer en el kardex y en los formularios. No se permite si todavía tiene kilos en inventario.` : ''}
        procesando={dandoDeBaja}
        onCancelar={() => setBaja(null)}
        onConfirmar={confirmarBaja}
      />
    </Layout>
  )
}
