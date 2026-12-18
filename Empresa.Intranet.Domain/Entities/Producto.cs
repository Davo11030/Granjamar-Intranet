namespace Empresa.Intranet.Domain.Entities;
public class Producto
{
    public string Codigo { get; set; } = null!;
    public int IdEspecie { get; set; }
    public int? IdTalla { get; set; }
    public int? IdMarca { get; set; }
    public int? IdPesoCaja { get; set; }
    // Precio general por kilo (opcional): se usa en las sucursales que no tienen su propio precio. Sin ninguno de los dos,
    // el producto no se puede vender.
    public decimal? PrecioKilo { get; set; }
    // Nombre para mostrar: especie, presentación, marca, talla y peso por caja juntos. Lo arma el sistema
    // (NombreProducto) al guardar el producto o sus catálogos; no se captura.
    public string? Nombre { get; set; }
    public bool Activo { get; set; } = true;
    public Especie Especie { get; set; } = null!;
    public Talla? Talla { get; set; }
    public Marca? Marca { get; set; }
    public PesoCaja? PesoCaja { get; set; }
    public ICollection<Descripcion> Descripciones { get; set; } = new List<Descripcion>();
    public ICollection<Existencia> Existencias { get; set; } = new List<Existencia>();
    public ICollection<PrecioSucursal> PreciosSucursal { get; set; } = new List<PrecioSucursal>();
}
