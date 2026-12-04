namespace Empresa.Intranet.Application.DTOs;

// Movimiento con una empresa de resguardo (BBR) con los datos de la "Solicitud de citas".
public class CrearMovimientoResguardoDto
{
    // Salida: bodega de Conpaq a la que llega. Entrada: bodega del resguardo a la que llega. Compra: bodega de Conpaq.
    public uint IdDireccionDestino { get; set; }
    public DateTime? FechaRequerida { get; set; }
    public string? HoraCita { get; set; }
    public string? Autoriza { get; set; }
    public string? Compania { get; set; }
    public string? PlacasCaja { get; set; }
    public string? PlacasTracto { get; set; }
    public string? Chofer { get; set; }
    public string? Transporte { get; set; }
    public string? Factura { get; set; }
    public string? Observaciones { get; set; }
    public List<CrearMovimientoResguardoDetalleDto> Detalles { get; set; } = new();
}

public class CrearMovimientoResguardoDetalleDto
{
    // Salida y Entrada: el lote en su bodega de origen (UbicacionProducto). Compra: no se usa.
    public uint? IdUbicacionOrigen { get; set; }
    // Compra: el producto y lote que se compran.
    public string? CodigoProducto { get; set; }
    public string? Lote { get; set; }
    public DateTime? Caducidad { get; set; }
    public decimal? PrecioKilo { get; set; }
    public decimal? CajasPorTarima { get; set; }
    public decimal? Tarimas { get; set; }
    public decimal? Cajas { get; set; }
    public decimal Kilos { get; set; }
    public string? Almacenaje { get; set; }
}
