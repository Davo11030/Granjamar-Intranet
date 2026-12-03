namespace Empresa.Intranet.Domain.Entities;

// Un cobro de una venta: lo que entra al corte de caja. Una venta de contado tiene un cobro automático por su total
// (DeContado = true, se ajusta si la venta se corrige); una a crédito o pendiente recibe cobros (pagos o abonos) que se
// registran después en Ventas, cada uno con su fecha.
public class PagoVenta
{
    public uint Id { get; set; }
    public uint IdVenta { get; set; }
    // Fecha del cobro (UTC, como todo en la base): el día en que entra al corte.
    public DateTime Fecha { get; set; }
    // Quien registró el cobro: su caja.
    public uint IdUsuario { get; set; }
    // Efectivo | Cheque | Tarjeta Credito | Tarjeta Debito | SPEI | Dolares
    public string FormaPago { get; set; } = null!;
    // Importe en pesos (en dólares: los dólares por el tipo de cambio).
    public decimal Monto { get; set; }
    public decimal? MontoDolares { get; set; }
    public decimal? TipoCambio { get; set; }
    public bool DeContado { get; set; }
    // Cuenta del depósito (CTA). Vacía = la de la locación de la venta.
    public string? Cuenta { get; set; }
    public bool Activo { get; set; } = true;

    public Venta Venta { get; set; } = null!;
    public Usuario Usuario { get; set; } = null!;
    public ICollection<PagoVentaFactura> Facturas { get; set; } = new List<PagoVentaFactura>();
}

// Factura y remisión de un cobro, capturadas en el corte de caja. Un cobro puede cubrir varias facturas: cada una
// lleva su importe parcial.
public class PagoVentaFactura
{
    public uint Id { get; set; }
    public uint IdPago { get; set; }
    public string? SerieFactura { get; set; }
    public string? Factura { get; set; }
    public string? SerieRemision { get; set; }
    public string? Remision { get; set; }
    public decimal? Importe { get; set; }
    public int Orden { get; set; }

    public PagoVenta Pago { get; set; } = null!;
}
