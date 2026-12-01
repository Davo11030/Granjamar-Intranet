import { useEffect, useState } from 'react'
import Modal from './Modal'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { crearCliente, actualizarCliente } from '../api/clientes'

const FORM = { nombre: '', rfc: '', telefono: '', correo: '', calle: '', colonia: '', municipio: '', estado: '', codigoPostal: '' }

// Mismo criterio que la API: algo@dominio.ext, sin espacios.
export const correoValido = (c) => /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(c)

// Alta o edición de un cliente (se usa en Clientes y en Ventas). [cliente] = null para uno nuevo. Al guardar llama
// onGuardado con el cliente como quedó (con su id).
export default function ModalCliente({ abierto, cliente = null, onCerrar, onGuardado }) {
  const { usuario } = useAuth()
  const toast = useToast()
  const [form, setForm] = useState({ ...FORM })
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (!abierto) return
    setForm(
      cliente
        ? {
            nombre: cliente.nombre || '',
            rfc: cliente.rfc || '',
            telefono: cliente.telefono || '',
            correo: cliente.correo || '',
            calle: cliente.calle || '',
            colonia: cliente.colonia || '',
            municipio: cliente.municipio || '',
            estado: cliente.estado || '',
            codigoPostal: cliente.codigoPostal || '',
          }
        : { ...FORM },
    )
  }, [abierto, cliente])

  const guardar = async () => {
    // Todo es obligatorio salvo el teléfono y el correo.
    if (!form.nombre.trim()) return toast.advertencia('El nombre del cliente es obligatorio')
    if (!/^[A-Za-z&Ññ0-9]{12,13}$/.test(form.rfc.trim())) return toast.advertencia('El RFC debe tener 12 o 13 caracteres')
    if (form.correo.trim() && !correoValido(form.correo.trim()))
      return toast.advertencia('El correo no es válido (ejemplo: nombre@empresa.com)')
    if (!form.calle.trim()) return toast.advertencia('Indica la calle y número')
    if (!form.colonia.trim()) return toast.advertencia('Indica la colonia')
    if (!form.municipio.trim()) return toast.advertencia('Indica el municipio o ciudad')
    if (!form.estado.trim()) return toast.advertencia('Indica el estado')
    if (!/^\d{5}$/.test(form.codigoPostal.trim())) return toast.advertencia('El código postal debe tener 5 dígitos')
    setGuardando(true)
    try {
      const payload = {
        nombre: form.nombre.trim(),
        rfc: form.rfc.trim().toUpperCase(),
        telefono: form.telefono.trim() || null,
        correo: form.correo.trim().toLowerCase() || null,
        calle: form.calle.trim(),
        colonia: form.colonia.trim(),
        municipio: form.municipio.trim(),
        estado: form.estado.trim(),
        codigoPostal: form.codigoPostal.trim(),
        idUsuario: usuario?.id,
      }
      let guardado
      if (cliente) {
        await actualizarCliente(cliente.id, payload)
        guardado = { ...cliente, ...payload, id: cliente.id }
      } else {
        const { data } = await crearCliente(payload)
        guardado = { ...payload, ...data }
      }
      delete guardado.idUsuario
      toast.exito(cliente ? 'Cliente actualizado' : 'Cliente registrado')
      onGuardado?.(guardado)
    } catch (e) {
      toast.error(e.response?.data?.mensaje || 'No se pudo guardar el cliente')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal abierto={abierto} onCerrar={onCerrar} titulo={cliente ? 'Editar cliente' : 'Nuevo cliente'} ancho="max-w-lg">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="text-sm font-semibold text-teal">Nombre *</span>
          <input className="gm-input mt-1" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-teal">RFC *</span>
          <input
            className="gm-input mt-1 font-mono"
            maxLength={13}
            value={form.rfc}
            onChange={(e) => setForm({ ...form, rfc: e.target.value.toUpperCase() })}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-teal">Teléfono (opcional)</span>
          <input className="gm-input mt-1" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} />
        </label>
        <label className="block sm:col-span-2">
          <span className="text-sm font-semibold text-teal">Correo (opcional)</span>
          <input
            className="gm-input mt-1"
            type="email"
            maxLength={254}
            placeholder="Ahí se le envía la nota de venta"
            value={form.correo}
            onChange={(e) => setForm({ ...form, correo: e.target.value })}
          />
        </label>

        <p className="text-sm font-bold text-marca sm:col-span-2">Dirección completa</p>
        <label className="block sm:col-span-2">
          <span className="text-sm font-semibold text-teal">Calle y número *</span>
          <input
            className="gm-input mt-1"
            placeholder="Ej. Av. Reforma 123, int. 4"
            value={form.calle}
            onChange={(e) => setForm({ ...form, calle: e.target.value })}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-teal">Colonia *</span>
          <input className="gm-input mt-1" value={form.colonia} onChange={(e) => setForm({ ...form, colonia: e.target.value })} />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-teal">Código postal *</span>
          <input
            className="gm-input mt-1"
            inputMode="numeric"
            maxLength={5}
            value={form.codigoPostal}
            onChange={(e) => setForm({ ...form, codigoPostal: e.target.value.replace(/\D/g, '') })}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-teal">Municipio o ciudad *</span>
          <input className="gm-input mt-1" value={form.municipio} onChange={(e) => setForm({ ...form, municipio: e.target.value })} />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-teal">Estado *</span>
          <input className="gm-input mt-1" value={form.estado} onChange={(e) => setForm({ ...form, estado: e.target.value })} />
        </label>
      </div>
      <div className="mt-8 flex justify-between">
        <button className="gm-btn-cancelar" onClick={onCerrar}>
          Cancelar
        </button>
        <button className="gm-btn-guardar" onClick={guardar} disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </Modal>
  )
}
