namespace Empresa.Intranet.Domain.Entities;

public class SolicitudContrasena
{
    public uint Id { get; set; }
    public uint IdUsuario { get; set; }
    public Usuario Usuario { get; set; } = null!;
    public DateTime FechaSolicitud { get; set; }
    public string Estado { get; set; } = "Pendiente"; // Pendiente | Aprobada | Rechazada | Completada
    public DateTime? FechaResolucion { get; set; }
    public uint? IdUsuarioResolucion { get; set; }
    // Al aprobar, el administrador recibe un código de un solo uso que le da al usuario en persona; aquí se guarda su
    // hash. Sin el código nadie puede poner la contraseña nueva, aunque sepa el nombre del usuario.
    public string? CodigoHash { get; set; }
    public int IntentosCodigo { get; set; }
}
