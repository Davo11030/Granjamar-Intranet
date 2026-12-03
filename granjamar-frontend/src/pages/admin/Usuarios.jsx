import { useEffect, useState } from 'react'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import AgregarBoton from '../../components/AgregarBoton'
import ConfirmarBaja from '../../components/ConfirmarBaja'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  getUsuarios,
  crearUsuario,
  actualizarUsuario,
  eliminarUsuario,
  getSolicitudesRestablecimiento,
  aprobarSolicitud,
  rechazarSolicitud,
} from '../../api/usuarios'
import {
  getPermisos,
  getPermisosPorUsuario,
  asignarPermiso,
  quitarPermiso,
  crearPermiso,
} from '../../api/permisos'
import { getEmpresas, getDirecciones } from '../../api/destinos'
import { idsEmpresaPermitidos } from '../../utils/ubicaciones'
import { formatearFechaHora } from '../../utils/fecha'
import { avisar } from '../../utils/avisoCarga'

// Módulos con permisos (usuarios, movimientos y visitantes son solo del administrador y no aparecen).
const MODULOS = [
  ['inventario', 'Inventario (Conpaq, consignación, resguardo)'],
  ['productos', 'Kardex (productos y precios)'],
  ['existencias', 'Existencias y lotes'],
  ['documentos', 'Pedimentos y facturas (archivos)'],
  ['clientes', 'Clientes'],
  ['ventas', 'Ventas'],
  ['compras', 'Entradas'],
  ['embarques', 'Embarques (requisición, solicitud, RT, ciego)'],
  ['produccion', 'Producción'],
  ['empresas', 'Empresas'],
  ['direcciones', 'Destinos y direcciones'],
  ['catalogos', 'Catálogos (operadores, claves SAT, tallas…)'],
]
const ACCIONES = ['ver', 'crear', 'editar', 'eliminar', 'corte']
// "corte" solo existe en ventas: en la tabla de permisos va como casilla aparte, no como columna vacía.
const COLUMNAS = ACCIONES.filter((a) => a !== 'corte')
const PUESTOS = ['admin', 'lic', 'gerente', 'supervisor', 'inge']

export default function Usuarios() {
  const [errorCarga, setErrorCarga] = useState(false)
  const { usuario: actual } = useAuth()
  const toast = useToast()
  const [datos, setDatos] = useState([])
  const [permisos, setPermisos] = useState([])
  const [solicitudes, setSolicitudes] = useState([])
  const [cargando, setCargando] = useState(true)
  const [modalUsuario, setModalUsuario] = useState(false)
  const [modalEditar, setModalEditar] = useState(false)
  const [modalPermisos, setModalPermisos] = useState(false)
  const [modalPermiso, setModalPermiso] = useState(false)
  const [sel, setSel] = useState(null)
  const [permisosUsuario, setPermisosUsuario] = useState([])
  const [guardando, setGuardando] = useState(false)
  const [form, setForm] = useState({ nombre: '', puesto: '', contrasena: '', correo: '', idDireccion: '' })
  const [formEdit, setFormEdit] = useState({ id: null, nombre: '', puesto: '', correo: '', contrasena: '', idDireccion: '' })
  // Locaciones: las direcciones de la empresa interna (Granjamar). Definen de dónde vende cada usuario.
  const [locaciones, setLocaciones] = useState([])
  const [formP, setFormP] = useState({ modulo: '', accion: '', descripcion: '' })
  const [baja, setBaja] = useState(null) // usuario que se va a dar de baja

  const cargar = () => {
    Promise.all([getUsuarios(), getPermisos(), getSolicitudesRestablecimiento()])
      .then(([u, p, s]) => {
        setDatos(u.data)
        setPermisos(p.data)
        setSolicitudes(s.data)
      })
      .catch(avisar('No se pudieron cargar los usuarios', () => setErrorCarga(true)))
      .finally(() => setCargando(false))
  }
  useEffect(cargar, [])
  useEffect(() => {
    Promise.all([getEmpresas(), getDirecciones()])
      .then(([e, d]) => {
        const internas = idsEmpresaPermitidos(e.data, { interna: true })
        setLocaciones(d.data.filter((x) => internas.has(Number(x.idEmpresa))))
      })
      .catch(avisar('No se pudieron cargar las locaciones'))
  }, [])

  const resolverSolicitud = async (id, accion) => {
    try {
      if (accion === 'aprobar') await aprobarSolicitud(id)
      else await rechazarSolicitud(id)
      toast.exito(
        accion === 'aprobar' ? 'Solicitud aprobada' : accion === 'cancelar' ? 'Restablecimiento cancelado' : 'Solicitud rechazada',
      )
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo actualizar la solicitud')
    }
  }

  const abrirPermisos = async (u) => {
    setSel(u)
    try {
      const res = await getPermisosPorUsuario(u.id)
      setPermisosUsuario(res.data)
      setModalPermisos(true)
    } catch {
      toast.error('No se pudieron cargar los permisos')
    }
  }

  const toggle = async (permiso) => {
    const tiene = permisosUsuario.some((p) => p.id === permiso.id)
    try {
      if (tiene) {
        await quitarPermiso(sel.id, permiso.id)
        setPermisosUsuario((p) => p.filter((x) => x.id !== permiso.id))
      } else {
        await asignarPermiso({ idUsuario: sel.id, idPermiso: permiso.id })
        setPermisosUsuario((p) => [...p, permiso])
      }
    } catch {
      toast.error('No se pudo actualizar el permiso')
    }
  }

  const guardarUsuario = async () => {
    if (!form.nombre.trim()) return toast.advertencia('El nombre de usuario es obligatorio')
    if (!form.puesto) return toast.advertencia('Elige el puesto del usuario')
    if (!form.contrasena || form.contrasena.length < 4)
      return toast.advertencia('La contraseña debe tener al menos 4 caracteres')
    setGuardando(true)
    try {
      await crearUsuario({ ...form, nombre: form.nombre.trim(), idDireccion: form.idDireccion ? Number(form.idDireccion) : null, idUsuario: actual?.id })
      toast.exito('Usuario creado')
      setModalUsuario(false)
      setForm({ nombre: '', puesto: '', contrasena: '', correo: '', idDireccion: '' })
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo crear el usuario')
    } finally {
      setGuardando(false)
    }
  }

  const abrirEditar = (u) => {
    setFormEdit({ id: u.id, nombre: u.nombre || '', puesto: u.puesto || '', correo: u.correo || '', contrasena: '', idDireccion: u.idDireccion ? String(u.idDireccion) : '' })
    setModalEditar(true)
  }

  const guardarEdicion = async () => {
    if (!formEdit.nombre.trim()) return toast.advertencia('El nombre de usuario es obligatorio')
    if (!formEdit.puesto) return toast.advertencia('Elige el puesto del usuario')
    if (formEdit.contrasena && formEdit.contrasena.length < 4)
      return toast.advertencia('La contraseña debe tener al menos 4 caracteres')
    setGuardando(true)
    try {
      await actualizarUsuario(formEdit.id, {
        nombre: formEdit.nombre.trim(),
        puesto: formEdit.puesto,
        correo: formEdit.correo,
        contrasena: formEdit.contrasena || '',
        idDireccion: formEdit.idDireccion ? Number(formEdit.idDireccion) : null,
      })
      toast.exito('Usuario actualizado')
      setModalEditar(false)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo actualizar el usuario')
    } finally {
      setGuardando(false)
    }
  }

  const darDeBaja = async () => {
    setGuardando(true)
    try {
      await eliminarUsuario(baja.id)
      toast.exito(`${baja.nombre} fue dado de baja`)
      setBaja(null)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo dar de baja al usuario')
    } finally {
      setGuardando(false)
    }
  }

  const guardarPermiso = async () => {
    if (!formP.modulo || !formP.accion) return toast.advertencia('Módulo y acción son obligatorios')
    setGuardando(true)
    try {
      await crearPermiso(formP)
      toast.exito('Permiso creado')
      setModalPermiso(false)
      setFormP({ modulo: '', accion: '', descripcion: '' })
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo crear el permiso')
    } finally {
      setGuardando(false)
    }
  }

  const grid = MODULOS.map(([modulo, etiqueta]) => ({
    modulo,
    etiqueta,
    acciones: COLUMNAS.map((accion) => ({
      accion,
      permiso: permisos.find((p) => p.modulo === modulo && p.accion === accion),
    })),
  }))
  const permisoCorte = permisos.find((p) => p.modulo === 'ventas' && p.accion === 'corte')

  return (
    <Layout>
      <PageHeader titulo="Usuarios" />

      <div className="px-6 md:px-10">
        {solicitudes.length > 0 && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="mb-3 text-sm font-semibold text-amber-800">
              Solicitudes de restablecimiento de contraseña
            </p>
            <div className="space-y-2">
              {solicitudes.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-4 py-2 text-sm shadow-sm"
                >
                  <div>
                    <span className="font-semibold">{s.nombreUsuario}</span>{' '}
                    <span className="text-gray-400">— {formatearFechaHora(s.fechaSolicitud)}</span>
                  </div>
                  {s.estado === 'Pendiente' ? (
                    <div className="flex gap-2">
                      <button className="gm-pill" onClick={() => resolverSolicitud(s.id, 'aprobar')}>
                        Aprobar
                      </button>
                      <button className="gm-pill" onClick={() => resolverSolicitud(s.id, 'rechazar')}>
                        Rechazar
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-teal">
                        Aprobada — esperando que el usuario ponga su nueva contraseña
                      </span>
                      <button className="gm-pill" onClick={() => resolverSolicitud(s.id, 'cancelar')}>
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
          <button className="gm-pill" onClick={() => setModalPermiso(true)}>
            + Permiso
          </button>
          <AgregarBoton onClick={() => setModalUsuario(true)}>Usuario</AgregarBoton>
        </div>

        {cargando ? (
          <Cargando />
        ) : (
          <div className="overflow-x-auto">
            <table className="gm-tabla">
              <thead>
                <tr>
                  <th className="italic">Usuario</th>
                  <th>Puesto</th>
                  <th>Correo</th>
                  <th>Locación</th>
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {datos.map((u) => (
                  <tr key={u.id}>
                    <td className="font-semibold">{u.nombre}</td>
                    <td className="capitalize">{u.puesto || '—'}</td>
                    <td className="text-sm text-gray-500">{u.correo || '—'}</td>
                    <td className="text-sm">{u.locacion || <span className="text-gray-400">Todas</span>}</td>
                    <td className="text-right whitespace-nowrap">
                      <button className="gm-pill mr-2" onClick={() => abrirEditar(u)}>
                        Editar
                      </button>
                      <button className="gm-pill" onClick={() => abrirPermisos(u)}>
                        Ver permisos
                      </button>
                      {u.id !== actual?.id && (
                        <button className="gm-pill ml-2" onClick={() => setBaja(u)}>
                          Dar de baja
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {datos.length === 0 && (
                  <tr>
                    <td colSpan={5} className="!py-12 text-center text-gray-400">
                      {errorCarga ? 'No se pudo cargar la información. Recarga la página para intentar de nuevo.' : 'Sin usuarios registrados'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal abierto={modalUsuario} onCerrar={() => setModalUsuario(false)} titulo="Nuevo usuario" ancho="max-w-md">
        <div className="space-y-4">
          <label className="block">
            <span className="text-sm font-semibold text-teal">Nombre de usuario *</span>
            <input className="gm-input mt-1" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Puesto</span>
            <select className="gm-input mt-1" value={form.puesto} onChange={(e) => setForm({ ...form, puesto: e.target.value })}>
              <option value="">Selecciona…</option>
              {PUESTOS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            {form.puesto === 'admin' && (
              <span className="mt-1 block text-xs font-semibold text-amber-700">
                El administrador tiene todos los permisos, incluidos usuarios y movimientos.
              </span>
            )}
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Contraseña *</span>
            <input type="password" className="gm-input mt-1" value={form.contrasena} onChange={(e) => setForm({ ...form, contrasena: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Correo electrónico</span>
            <input type="email" className="gm-input mt-1" placeholder="opcional" value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Locación</span>
            <select className="gm-input mt-1" value={form.idDireccion} onChange={(e) => setForm({ ...form, idDireccion: e.target.value })}>
              <option value="">Todas (sin locación fija)</option>
              {locaciones.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.direccion} — {l.municipio}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-gray-500">
              Sus ventas solo toman producto de esta dirección y su corte lleva sus series de factura y remisión y su CTA.
            </span>
          </label>
        </div>
        <div className="mt-8 flex justify-between">
          <button className="gm-btn-cancelar" onClick={() => setModalUsuario(false)}>
            Cancelar
          </button>
          <button className="gm-btn-guardar" onClick={guardarUsuario} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </Modal>

      <Modal abierto={modalEditar} onCerrar={() => setModalEditar(false)} titulo="Editar usuario" ancho="max-w-md">
        <div className="space-y-4">
          <label className="block">
            <span className="text-sm font-semibold text-teal">Nombre de usuario *</span>
            <input className="gm-input mt-1" value={formEdit.nombre} onChange={(e) => setFormEdit({ ...formEdit, nombre: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Puesto</span>
            <select className="gm-input mt-1" value={formEdit.puesto} onChange={(e) => setFormEdit({ ...formEdit, puesto: e.target.value })}>
              <option value="">Selecciona…</option>
              {PUESTOS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            {formEdit.puesto === 'admin' && (
              <span className="mt-1 block text-xs font-semibold text-amber-700">
                El administrador tiene todos los permisos, incluidos usuarios y movimientos.
              </span>
            )}
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Correo electrónico</span>
            <input type="email" className="gm-input mt-1" placeholder="opcional" value={formEdit.correo} onChange={(e) => setFormEdit({ ...formEdit, correo: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Locación</span>
            <select className="gm-input mt-1" value={formEdit.idDireccion} onChange={(e) => setFormEdit({ ...formEdit, idDireccion: e.target.value })}>
              <option value="">Todas (sin locación fija)</option>
              {locaciones.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.direccion} — {l.municipio}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-gray-500">
              Sus ventas solo toman producto de esta dirección y su corte lleva sus series de factura y remisión y su CTA.
            </span>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Nueva contraseña</span>
            <input type="password" className="gm-input mt-1" placeholder="dejar en blanco para no cambiarla" value={formEdit.contrasena} onChange={(e) => setFormEdit({ ...formEdit, contrasena: e.target.value })} />
          </label>
        </div>
        <div className="mt-8 flex justify-between">
          <button className="gm-btn-cancelar" onClick={() => setModalEditar(false)}>
            Cancelar
          </button>
          <button className="gm-btn-guardar" onClick={guardarEdicion} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </Modal>

      <Modal
        abierto={modalPermisos}
        onCerrar={() => setModalPermisos(false)}
        titulo={sel ? `Permisos — ${sel.nombre}` : 'Permisos'}
        ancho="max-w-2xl"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="py-2 px-3 text-left">Módulo</th>
                {COLUMNAS.map((a) => (
                  <th key={a} className="py-2 px-3 text-center capitalize">
                    {a}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.map(({ modulo, etiqueta, acciones }) => (
                <tr key={modulo} className="border-b border-gray-100">
                  <td className="py-2 px-3 font-semibold">{etiqueta}</td>
                  {acciones.map(({ accion, permiso }) => (
                    <td key={accion} className="py-2 px-3 text-center">
                      {permiso ? (
                        <input
                          type="checkbox"
                          className="h-4 w-4 cursor-pointer accent-teal"
                          checked={permisosUsuario.some((p) => p.id === permiso.id)}
                          onChange={() => toggle(permiso)}
                        />
                      ) : (
                        <span className="text-xs text-gray-300">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {permisoCorte && (
          <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-teal"
              checked={permisosUsuario.some((p) => p.id === permisoCorte.id)}
              onChange={() => toggle(permisoCorte)}
            />
            <span>
              <span className="font-semibold">Ventas:</span> puede hacer el corte de caja
            </span>
          </label>
        )}
        <p className="mt-4 text-xs text-gray-400">
          Los cambios se aplican de inmediato en el servidor; el usuario ve los menús y botones nuevos al recargar la página.
          "Ver" lo tiene automáticamente quien pueda crear, editar o eliminar en ese módulo. Los administradores tienen todos los permisos.
        </p>
      </Modal>

      <ConfirmarBaja
        abierto={!!baja}
        titulo="Dar de baja usuario"
        texto={baja ? `${baja.nombre} ya no podrá iniciar sesión y dejará de aparecer en la lista. Sus ventas y movimientos siguen a su nombre.` : ''}
        procesando={guardando}
        onCancelar={() => setBaja(null)}
        onConfirmar={darDeBaja}
      />

      <Modal abierto={modalPermiso} onCerrar={() => setModalPermiso(false)} titulo="Nuevo permiso" ancho="max-w-md">
        <div className="space-y-4">
          <label className="block">
            <span className="text-sm font-semibold text-teal">Módulo</span>
            <select className="gm-input mt-1" value={formP.modulo} onChange={(e) => setFormP({ ...formP, modulo: e.target.value })}>
              <option value="">Selecciona…</option>
              {MODULOS.map(([m]) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Acción</span>
            <select className="gm-input mt-1" value={formP.accion} onChange={(e) => setFormP({ ...formP, accion: e.target.value })}>
              <option value="">Selecciona…</option>
              {ACCIONES.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-teal">Descripción</span>
            <input className="gm-input mt-1" value={formP.descripcion} onChange={(e) => setFormP({ ...formP, descripcion: e.target.value })} />
          </label>
        </div>
        <div className="mt-8 flex justify-between">
          <button className="gm-btn-cancelar" onClick={() => setModalPermiso(false)}>
            Cancelar
          </button>
          <button className="gm-btn-guardar" onClick={guardarPermiso} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </Modal>
    </Layout>
  )
}
