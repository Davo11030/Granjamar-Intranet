namespace Empresa.Intranet.Application.DTOs;

public class ProductoDto
{
    public string Codigo { get; set; } = null!;
    // Nombre para mostrar (especie + presentación + marca + talla + peso), lo arma el sistema.
    public string? Nombre { get; set; }
    public string Especie { get; set; } = null!;
    public string? Talla { get; set; }
    public string? Marca { get; set; }
    public decimal? PesoCaja { get; set; }
    // Precio general (opcional) y los precios por sucursal que lo reemplazan.
    public decimal? PrecioKilo { get; set; }
    public List<PrecioSucursalDto> PreciosSucursal { get; set; } = new();
    public string? ClaveSat { get; set; }
    public string? DescripcionSat { get; set; }
    public List<string> Presentaciones { get; set; } = new();
    // Ids de catálogo, para precargar el formulario de edición.
    public int IdEspecie { get; set; }
    public int? IdTalla { get; set; }
    public int? IdMarca { get; set; }
    public int? IdPesoCaja { get; set; }
    public List<int> IdsPresentacion { get; set; } = new();
}

public class CrearProductoDto
{
    public string Codigo { get; set; } = null!;
    public int IdEspecie { get; set; }
    public int? IdTalla { get; set; }
    public int? IdMarca { get; set; }
    public int? IdPesoCaja { get; set; }
    // Opcional: vacío = todavía sin precio (no se puede vender hasta que tenga uno, general o de la sucursal).
    public decimal? PrecioKilo { get; set; }
    public List<int> IdsPresentacion { get; set; } = new();
}

public class PrecioSucursalDto
{
    public uint IdDireccion { get; set; }
    public decimal PrecioKilo { get; set; }
}

// Un cambio de la pantalla de Precios: IdDireccion null = precio general; PrecioKilo null = quitar el precio.
public class CambioPrecioDto
{
    public string Codigo { get; set; } = null!;
    public uint? IdDireccion { get; set; }
    public decimal? PrecioKilo { get; set; }
}