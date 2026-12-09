namespace Empresa.Intranet.Application.DTOs;

public class VentaDto
{
    public uint Id { get; set; }
    public string? Cliente { get; set; }
    public string? FormaPago { get; set; }
    public string? LugarEntrega { get; set; }
    public string? EstadoRecoleccion { get; set; }
    public DateTime FechaRegistro { get; set; }
    public string? Usuario { get; set; }
    public decimal Total { get; set; }
    public decimal? EfectivoRecibido { get; set; }
    public string? Estado { get; set; }
    // Lo cobrado (cobros activos) y lo que falta: Saldo > 0 = pendiente de pago.
    public decimal Pagado { get; set; }
    public decimal Saldo { get; set; }
    public string? Locacion { get; set; }
    public DateTime? FechaEntrega { get; set; }
}

public class CrearVentaDto
{
    public uint? IdCliente { get; set; }
    public string? NombreCliente { get; set; }
    public uint? IdFormaPago { get; set; }
    public uint? IdLugarEntrega { get; set; }
    public uint? IdEstadoRecoleccion { get; set; }
    public uint IdUsuario { get; set; }
    public decimal Total { get; set; }
    public decimal? Descuento { get; set; }
    public decimal? EfectivoRecibido { get; set; }
    public string? Estado { get; set; }
    // Mayoreo: fecha y hora de entrega ("2026-12-09T15:30").
    public DateTime? FechaEntrega { get; set; }
    public List<CrearDetalleVentaDto> Detalles { get; set; } = new();
}

// Cambiar únicamente el estado de una venta ya registrada (marcar entregada, etc.),
// sin tocar sus detalles/existencias.
public class CambiarEstadoVentaDto
{
    public string Estado { get; set; } = null!;
    public uint IdUsuario { get; set; }
}

public class CrearDetalleVentaDto
{
    public uint IdExistencia { get; set; }
    public decimal Kilos { get; set; }
    public decimal? PrecioKilo { get; set; }
    public uint IdDireccion { get; set; }
    public uint? IdDepartamento { get; set; }
}
// Registrar un pago o abono de una venta a crédito o pendiente.
public class CrearPagoVentaDto
{
    public string FormaPago { get; set; } = null!;
    // Importe en pesos; en dólares se manda MontoDolares y el servidor lo convierte con el tipo de cambio del sistema.
    public decimal? Monto { get; set; }
    public decimal? MontoDolares { get; set; }
    // Día del pago (yyyy-MM-dd, hora de Ensenada). Vacío = hoy.
    public DateTime? Fecha { get; set; }
}

// Factura(s), remisión y CTA de un cobro, capturadas en el corte de caja.
public class GuardarFacturasPagoDto
{
    public string? Cuenta { get; set; }
    public List<FacturaPagoDto> Facturas { get; set; } = new();
}

public class FacturaPagoDto
{
    public string? SerieFactura { get; set; }
    public string? Factura { get; set; }
    public string? SerieRemision { get; set; }
    public string? Remision { get; set; }
    public decimal? Importe { get; set; }
}
