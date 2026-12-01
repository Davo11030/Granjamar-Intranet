import { useEffect, useState } from 'react'
import Layout from '../../components/Layout'
import PageHeader from '../../components/PageHeader'
import Buscador from '../../components/Buscador'
import Paginacion from '../../components/Paginacion'
import Cargando from '../../components/Cargando'
import Modal from '../../components/Modal'
import AgregarBoton from '../../components/AgregarBoton'
import ModalCliente from '../../components/ModalCliente'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import usePaginacion from '../../hooks/usePaginacion'
import { getClientes, eliminarCliente } from '../../api/clientes'
import { avisar } from '../../utils/avisoCarga'

// Dirección en una línea: "Av. Reforma 123, Centro, Ensenada, Baja California, C.P. 22800".
const direccionTexto = (c) =>
  [c.calle, c.colonia, c.municipio, c.estado, c.codigoPostal ? `C.P. ${c.codigoPostal}` : null].filter(Boolean).join(', ')

export default function Clientes() {
  const [errorCarga, setErrorCarga] = useState(false)
  const { usuario, puede } = useAuth()
  const toast = useToast()
  const [datos, setDatos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [modal, setModal] = useState(false)
  const [editando, setEditando] = useState(null)
  const [confirmar, setConfirmar] = useState(null)

  const cargar = () =>
    getClientes().then((r) => setDatos(r.data)).catch(avisar('No se pudieron cargar los clientes', () => setErrorCarga(true))).finally(() => setCargando(false))
  useEffect(() => {
    cargar()
  }, [])

  const abrir = (item = null) => {
    setEditando(item)
    setModal(true)
  }

  const desactivar = async () => {
    try {
      await eliminarCliente(confirmar.id, usuario?.id)
      toast.exito(`Cliente ${confirmar.nombre} desactivado`)
      setConfirmar(null)
      cargar()
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo desactivar el cliente')
    }
  }

  const filtrados = datos.filter((d) => {
    const q = busqueda.toLowerCase()
    return (
      (d.nombre || '').toLowerCase().includes(q) ||
      (d.rfc || '').toLowerCase().includes(q) ||
      (d.telefono || '').toLowerCase().includes(q) ||
      (d.correo || '').toLowerCase().includes(q) ||
      direccionTexto(d).toLowerCase().includes(q)
    )
  })
  const { datosPaginados, pagina, setPagina, total, porPagina } = usePaginacion(filtrados, 20)

  return (
    <Layout>
      <PageHeader titulo="Clientes" />

      <div className="px-6 md:px-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Buscador
            valor={busqueda}
            onChange={(v) => {
              setBusqueda(v)
              setPagina(1)
            }}
            placeholder="Buscar por nombre, RFC, teléfono, correo o dirección"
            className="w-80 max-w-full"
          />
          {puede('clientes', 'crear') && <AgregarBoton onClick={() => abrir()}>Cliente</AgregarBoton>}
        </div>

        {cargando ? (
          <Cargando />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="gm-tabla">
                <thead>
                  <tr>
                    <th className="italic">Nombre</th>
                    <th>Teléfono</th>
                    <th>Correo</th>
                    <th>RFC</th>
                    <th>Dirección</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {datosPaginados.map((c) => (
                    <tr key={c.id}>
                      <td className="font-semibold">{c.nombre}</td>
                      <td>{c.telefono || '—'}</td>
                      <td className="text-sm text-gray-600">{c.correo || '—'}</td>
                      <td className="font-mono text-sm">{c.rfc || '—'}</td>
                      <td className="max-w-xs text-sm text-gray-600">{direccionTexto(c) || '—'}</td>
                      <td className="text-right">
                        <div className="flex justify-end gap-2">
                          {puede('clientes', 'editar') && (
                            <button className="gm-pill" onClick={() => abrir(c)}>
                              Editar
                            </button>
                          )}
                          {puede('clientes', 'eliminar') && (
                            <button
                              className="rounded-full px-4 py-1.5 text-sm font-medium text-white transition hover:brightness-95"
                              style={{ backgroundColor: 'var(--color-cancelar)' }}
                              onClick={() => setConfirmar(c)}
                            >
                              Desactivar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filtrados.length === 0 && (
                    <tr>
                      <td colSpan={6} className="!py-12 text-center text-gray-400">
                        {busqueda ? 'Sin resultados para esa búsqueda' : (errorCarga ? 'No se pudo cargar la información. Recarga la página para intentar de nuevo.' : 'Sin clientes registrados')}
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

      <ModalCliente
        abierto={modal}
        cliente={editando}
        onCerrar={() => setModal(false)}
        onGuardado={() => {
          setModal(false)
          cargar()
        }}
      />

      <Modal abierto={!!confirmar} onCerrar={() => setConfirmar(null)} titulo="" ancho="max-w-sm">
        <p className="text-center text-lg">¿Deseas desactivar al cliente</p>
        <p className="mb-4 text-center text-xl font-bold text-marca">{confirmar?.nombre}?</p>
        <p className="mb-6 text-center text-sm text-gray-400">
          El cliente quedará inactivo pero sus ventas se conservan.
        </p>
        <div className="flex justify-center gap-4">
          <button className="gm-btn-guardar" onClick={() => setConfirmar(null)}>
            Cancelar
          </button>
          <button className="gm-btn-cancelar" onClick={desactivar}>
            Desactivar
          </button>
        </div>
      </Modal>
    </Layout>
  )
}
