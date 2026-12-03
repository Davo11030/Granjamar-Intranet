namespace Empresa.Intranet.Domain.Entities;
public class Usuario
{
    public uint Id { get; set; }
    public string? Nombre { get; set; }
    public string? Puesto { get; set; }
    public string? Contrasena { get; set; }
    public string? Correo { get; set; }
    // Baja lógica: el usuario no se borra (sus ventas, movimientos y auditoría lo siguen nombrando),
    // solo deja de poder entrar y de aparecer en la lista.
    public bool Activo { get; set; } = true;
    // Locación de la empresa donde trabaja (una dirección de Granjamar). Sus ventas salen solo del inventario de esa
    // dirección y sus cobros llevan las series y la CTA de ahí. Sin locación (p. ej. el administrador): todas.
    public uint? IdDireccion { get; set; }
    public Direccion? Direccion { get; set; }
    public ICollection<HistorialMovimiento> HistorialesMovimiento { get; set; } = new List<HistorialMovimiento>();
    public ICollection<UsuarioPermiso> Permisos { get; set; } = new List<UsuarioPermiso>();
}
