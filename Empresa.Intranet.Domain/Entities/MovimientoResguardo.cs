namespace Empresa.Intranet.Domain.Entities;

// Un movimiento con una empresa de resguardo (BBR) con los datos de su "Solicitud de citas":
//  - "Salida": producto nuestro que sale del resguardo y entra a Conpaq (queda también como entrada en Entradas).
//  - "Entrada": producto de Conpaq que se manda a guardar al resguardo.
//  - "Compra": producto que es del resguardo (no nuestro) y se les compra: entra directo a Conpaq con su nota de compra.
// El inventario lo mueven los DetalleMovimiento de su registro interno (IdHistorialMovimiento); aquí quedan los datos
// de la cita, del transporte y las cajas/tarimas de cada renglón, para la bitácora y el formato.
public class MovimientoResguardo
{
    public uint Id { get; set; }
    public uint IdEmpresa { get; set; }
    public string Tipo { get; set; } = null!;
    public uint IdHistorialMovimiento { get; set; }
    // La entrada que se generó en Conpaq (Salida y Compra).
    public uint? IdCompra { get; set; }
    // Bodega a la que llega el producto: de Conpaq (Salida y Compra) o del resguardo (Entrada).
    public uint IdDireccionDestino { get; set; }
    public DateTime? FechaRequerida { get; set; }
    public string? HoraCita { get; set; }
    public string? Autoriza { get; set; }
    public string? Compania { get; set; }
    public string? PlacasCaja { get; set; }
    public string? PlacasTracto { get; set; }
    public string? Chofer { get; set; }
    public string? Transporte { get; set; }
    // Compra: factura o nota del resguardo.
    public string? Factura { get; set; }
    public string? Observaciones { get; set; }
    public bool Activo { get; set; } = true;
    public DateTime? FechaCancelacion { get; set; }
    public uint? IdUsuarioCancelacion { get; set; }

    public Empresa Empresa { get; set; } = null!;
    public HistorialMovimiento HistorialMovimiento { get; set; } = null!;
    public Compras? Compra { get; set; }
    public Direccion DireccionDestino { get; set; } = null!;
    public ICollection<MovimientoResguardoDetalle> Detalles { get; set; } = new List<MovimientoResguardoDetalle>();
}

public class MovimientoResguardoDetalle
{
    public uint Id { get; set; }
    public uint IdMovimiento { get; set; }
    public uint IdExistencia { get; set; }
    // Bodega de la que salió el lote (Salida y Entrada); la compra no tiene.
    public uint? IdDireccionOrigen { get; set; }
    public string CodigoProducto { get; set; } = null!;
    public string? Descripcion { get; set; }
    public string Lote { get; set; } = null!;
    public decimal? CajasPorTarima { get; set; }
    public decimal? Tarimas { get; set; }
    public decimal? Cajas { get; set; }
    public decimal Kilos { get; set; }
    public string? Almacenaje { get; set; } // "Congelado" | "Secos"
    // Compra: precio por kilo pagado.
    public decimal? PrecioKilo { get; set; }

    public MovimientoResguardo Movimiento { get; set; } = null!;
    public Existencia Existencia { get; set; } = null!;
    public Direccion? DireccionOrigen { get; set; }
}
