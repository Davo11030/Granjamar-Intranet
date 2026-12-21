namespace Empresa.Intranet.Domain.Entities;
// Precio por kilo de un producto en una sucursal (locación = dirección de Granjamar). Reemplaza al precio general del
// producto en esa sucursal.
public class PrecioSucursal
{
    public string CodigoProducto { get; set; } = null!;
    public uint IdDireccion { get; set; }
    public decimal PrecioKilo { get; set; }
    public Producto Producto { get; set; } = null!;
    public Direccion Direccion { get; set; } = null!;
}
