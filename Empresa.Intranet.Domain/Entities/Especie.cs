namespace Empresa.Intranet.Domain.Entities;
public class Especie
{
    public int Id { get; set; }
    public string Nombre { get; set; } = null!;
    // Opcional: la especie se puede dar de alta sin clave SAT y capturarla después (la pantalla avisa cuáles faltan).
    public string? CodigoClaveSat { get; set; }
    public ClavesSat? ClaveSat { get; set; }
    public ICollection<Producto> Productos { get; set; } = new List<Producto>();
}
