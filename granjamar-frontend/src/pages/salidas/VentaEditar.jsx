import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Layout from '../../components/Layout'
import Cargando from '../../components/Cargando'
import VentaForm from '../../components/venta/VentaForm'
import { getVenta } from '../../api/ventas'
import { useToast } from '../../context/ToastContext'

// Corrige una venta ya registrada, de mayoreo o de mostrador (ver abajo cómo se distinguen).
export default function VentaEditar() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const [venta, setVenta] = useState(null)

  useEffect(() => {
    getVenta(id)
      .then(({ data }) => setVenta(data))
      .catch((e) => {
        toast.error(e.response?.data?.mensaje || 'No se pudo cargar la venta')
        navigate('/salidas/ventas')
      })
    // toast cambia en cada render del proveedor: no va en las dependencias para no volver a pedir la venta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, navigate])

  if (!venta)
    return (
      <Layout>
        <Cargando />
      </Layout>
    )
  // Mostrador siempre lleva lugar de entrega; mayoreo no (y siempre lleva cliente). Una venta de mostrador también puede
  // tener cliente de la lista, así que el cliente solo no basta para distinguirlas.
  return <VentaForm modo={venta.idCliente && !venta.lugarEntrega ? 'mayoreo' : 'mostrador'} ventaEditar={venta} />
}
