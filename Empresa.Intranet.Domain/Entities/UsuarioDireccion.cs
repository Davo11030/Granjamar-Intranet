namespace Empresa.Intranet.Domain.Entities;

// Locación de un usuario: una dirección de Granjamar donde trabaja. Un usuario puede tener varias; vende producto de
// cualquiera de ellas y en el corte de caja solo elige entre ellas. Sin ninguna (p. ej. el administrador): todas.
public class UsuarioDireccion
{
    public uint IdUsuario { get; set; }
    public uint IdDireccion { get; set; }
    public Usuario Usuario { get; set; } = null!;
    public Direccion Direccion { get; set; } = null!;
}
