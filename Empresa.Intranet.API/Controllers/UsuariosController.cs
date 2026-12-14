using System.Text.RegularExpressions;
using Empresa.Intranet.API.Extensiones;
using Empresa.Intranet.API.Filtros;
using Empresa.Intranet.Application.DTOs;
using Empresa.Intranet.Domain.Entities;
using Empresa.Intranet.Infrastructure.Persistence;
using Empresa.Intranet.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Empresa.Intranet.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class UsuariosController : ControllerBase
{
    private static readonly Regex FormatoCorreo = new(@"^[^@\s]+@[^@\s]+\.[^@\s]+$", RegexOptions.Compiled);

    private readonly AppDbContext _context;
    private readonly TokenService _tokenService;
    private readonly AuditoriaService _auditoria;

    public UsuariosController(AppDbContext context, TokenService tokenService, AuditoriaService auditoria)
    {
        _context = context;
        _tokenService = tokenService;
        _auditoria = auditoria;
    }

    // Intentos fallidos de inicio de sesión por usuario: tras 5 seguidos el usuario queda bloqueado 5 minutos (evita probar
    // contraseñas una tras otra). Vive en memoria: reiniciar la API lo limpia.
    private const int IntentosMaximos = 5;
    private static readonly TimeSpan Bloqueo = TimeSpan.FromMinutes(5);
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (int Fallos, DateTime? Hasta)> _intentos = new();

    // Restablecer contraseña: el código que da el administrador al aprobar vale 30 minutos y 5 intentos.
    private static readonly TimeSpan VigenciaCodigo = TimeSpan.FromMinutes(30);
    private const int IntentosCodigoMaximos = 5;
    private static bool Vencida(SolicitudContrasena s) =>
        s.Estado == "Aprobada" && (s.FechaResolucion == null || s.FechaResolucion.Value.Add(VigenciaCodigo) < DateTime.UtcNow);

    // Contraseña mínima para cualquier contraseña nueva.
    public const int LargoMinimoContrasena = 8;
    public static string? ErrorContrasena(string? c) =>
        string.IsNullOrEmpty(c) || c.Length < LargoMinimoContrasena
            ? $"La contraseña debe tener al menos {LargoMinimoContrasena} caracteres"
            : null;

    // POST api/usuarios/login
    [HttpPost("login")]
    [AllowAnonymous]
    public async Task<IActionResult> Login([FromBody] LoginRequestDto request)
    {
        var clave = (request.Nombre ?? "").Trim().ToLowerInvariant();
        if (_intentos.TryGetValue(clave, out var previo) && previo.Hasta > DateTime.UtcNow)
        {
            var minutos = Math.Max(1, (int)Math.Ceiling((previo.Hasta.Value - DateTime.UtcNow).TotalMinutes));
            return StatusCode(StatusCodes.Status429TooManyRequests,
                new { mensaje = $"Demasiados intentos fallidos. Espera {minutos} min y vuelve a intentarlo." });
        }

        var usuario = await _context.Usuarios
            .FirstOrDefaultAsync(u => u.Nombre == request.Nombre);

        if (usuario == null || string.IsNullOrEmpty(request.Contrasena) || !BCrypt.Net.BCrypt.Verify(request.Contrasena, usuario.Contrasena))
        {
            var actual = _intentos.AddOrUpdate(clave, (1, null), (_, v) => (v.Hasta != null ? 1 : v.Fallos + 1, null));
            if (actual.Fallos >= IntentosMaximos)
            {
                _intentos[clave] = (0, DateTime.UtcNow.Add(Bloqueo));
                return StatusCode(StatusCodes.Status429TooManyRequests,
                    new { mensaje = $"Demasiados intentos fallidos. Espera {Bloqueo.TotalMinutes:0} min y vuelve a intentarlo." });
            }
            return Unauthorized(new { mensaje = "Usuario o contraseña incorrectos" });
        }
        _intentos.TryRemove(clave, out _);

        if (!usuario.Activo)
            return Unauthorized(new { mensaje = "Este usuario fue dado de baja. Pide al administrador que lo reactive." });

        var (token, expiracion) = _tokenService.GenerarToken(usuario);

        return Ok(new LoginResponseDto
        {
            Id = usuario.Id,
            Token = token,
            Nombre = usuario.Nombre ?? "",
            Puesto = usuario.Puesto,
            Expiracion = expiracion
        });
    }

    // GET api/usuarios
    [HttpGet]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> GetTodos()
    {
        var usuarios = await _context.Usuarios
            .Where(u => u.Activo)
            .Select(u => new UsuarioDto
            {
                Id = u.Id,
                Nombre = u.Nombre,
                Puesto = u.Puesto,
                Correo = u.Correo,
                Locaciones = u.Locaciones.OrderBy(l => l.Direccion.DireccionTexto)
                    .Select(l => new LocacionDto { Id = l.IdDireccion, Nombre = l.Direccion.DireccionTexto }).ToList()
            })
            .ToListAsync();

        return Ok(usuarios);
    }

    // GET api/usuarios/perfil — el propio usuario autenticado, sin necesidad de ser admin.
    [HttpGet("perfil")]
    [Authorize]
    public async Task<IActionResult> GetPerfil()
    {
        var usuario = await _context.Usuarios.Include(u => u.Locaciones).ThenInclude(l => l.Direccion)
            .FirstOrDefaultAsync(u => u.Id == this.IdUsuarioActual());
        if (usuario == null) return NotFound();

        return Ok(new UsuarioDto
        {
            Id = usuario.Id,
            Nombre = usuario.Nombre,
            Puesto = usuario.Puesto,
            Correo = usuario.Correo,
            Locaciones = LocacionesDe(usuario)
        });
    }

    // PUT api/usuarios/perfil — el propio usuario agrega/edita su correo.
    [HttpPut("perfil")]
    [Authorize]
    public async Task<IActionResult> ActualizarPerfil([FromBody] ActualizarPerfilDto dto)
    {
        var usuario = await _context.Usuarios.FindAsync(this.IdUsuarioActual());
        if (usuario == null) return NotFound();

        var correo = string.IsNullOrWhiteSpace(dto.Correo) ? null : dto.Correo.Trim();
        if (correo != null && !FormatoCorreo.IsMatch(correo))
            return BadRequest(new { mensaje = "El correo electrónico no es válido" });

        var antes = new { usuario.Correo };
        usuario.Correo = correo;
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("usuarios", usuario.Id.ToString(), "MODIFICAR", antes,
            new { usuario.Correo }, usuario.Id);

        return Ok(new UsuarioDto { Id = usuario.Id, Nombre = usuario.Nombre, Puesto = usuario.Puesto, Correo = usuario.Correo });
    }

    // PUT api/usuarios/perfil/contrasena — cambiar la propia contraseña estando logueado.
    [HttpPut("perfil/contrasena")]
    [Authorize]
    public async Task<IActionResult> CambiarContrasena([FromBody] CambiarContrasenaDto dto)
    {
        var usuario = await _context.Usuarios.FindAsync(this.IdUsuarioActual());
        if (usuario == null) return NotFound();

        if (!BCrypt.Net.BCrypt.Verify(dto.ContrasenaActual, usuario.Contrasena))
            return BadRequest(new { mensaje = "La contraseña actual no es correcta" });

        if (ErrorContrasena(dto.ContrasenaNueva) is { } errorNueva)
            return BadRequest(new { mensaje = errorNueva });

        usuario.Contrasena = BCrypt.Net.BCrypt.HashPassword(dto.ContrasenaNueva);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("usuarios", usuario.Id.ToString(), "MODIFICAR",
            new { contrasenaCambiada = false }, new { contrasenaCambiada = true }, usuario.Id);

        return NoContent();
    }

    // POST api/usuarios/solicitar-restablecimiento — sin sesión: crea una solicitud que
    // el administrador debe aprobar (aparece en Movimientos). No se envía ningún correo.
    [HttpPost("solicitar-restablecimiento")]
    [AllowAnonymous]
    public async Task<IActionResult> SolicitarRestablecimiento([FromBody] SolicitarRestablecimientoDto dto)
    {
        var nombre = (dto.Nombre ?? "").Trim();
        var usuario = await _context.Usuarios.FirstOrDefaultAsync(u => u.Nombre == nombre && u.Activo);

        if (usuario != null)
        {
            // Una aprobación cuyo código ya venció deja de contar: se puede pedir otra.
            var aprobadas = await _context.SolicitudesContrasena.Where(s => s.IdUsuario == usuario.Id && s.Estado == "Aprobada").ToListAsync();
            foreach (var vieja in aprobadas.Where(Vencida)) { vieja.Estado = "Vencida"; vieja.CodigoHash = null; }
            await _context.SaveChangesAsync();

            var yaActiva = await _context.SolicitudesContrasena.AnyAsync(s =>
                s.IdUsuario == usuario.Id && (s.Estado == "Pendiente" || s.Estado == "Aprobada"));

            if (!yaActiva)
            {
                var solicitud = new SolicitudContrasena
                {
                    IdUsuario = usuario.Id,
                    FechaSolicitud = DateTime.UtcNow,
                    Estado = "Pendiente"
                };
                _context.SolicitudesContrasena.Add(solicitud);
                await _context.SaveChangesAsync();

                await _auditoria.RegistrarAsync("solicitudes_contrasena", solicitud.Id.ToString(), "CREAR",
                    null, new { usuario.Nombre, Estado = "Pendiente" }, usuario.Id);
            }
        }

        // Mensaje genérico: no revela si el usuario existe.
        return Ok(new { mensaje = "Si el usuario existe, se envió una solicitud al administrador para autorizar el restablecimiento." });
    }

    // GET api/usuarios/solicitud-restablecimiento/estado?nombre=xxx — sin sesión: para que el
    // login sepa si debe mostrar "espera aprobación" o ya dejar poner una nueva contraseña.
    [HttpGet("solicitud-restablecimiento/estado")]
    [AllowAnonymous]
    public async Task<IActionResult> EstadoSolicitud([FromQuery] string nombre)
    {
        var usuario = await _context.Usuarios.FirstOrDefaultAsync(u => u.Nombre == (nombre ?? "").Trim() && u.Activo);
        if (usuario == null) return Ok(new EstadoSolicitudDto { Estado = "Ninguna" });

        var solicitud = await _context.SolicitudesContrasena
            .Where(s => s.IdUsuario == usuario.Id && (s.Estado == "Pendiente" || s.Estado == "Aprobada"))
            .OrderByDescending(s => s.FechaSolicitud)
            .FirstOrDefaultAsync();

        if (solicitud != null && Vencida(solicitud)) solicitud = null;
        return Ok(new EstadoSolicitudDto { Estado = solicitud?.Estado ?? "Ninguna" });
    }

    // POST api/usuarios/restablecer-con-aprobacion — sin sesión: solo funciona si el admin
    // ya aprobó una solicitud para este usuario.
    [HttpPost("restablecer-con-aprobacion")]
    [AllowAnonymous]
    public async Task<IActionResult> RestablecerConAprobacion([FromBody] RestablecerConAprobacionDto dto)
    {
        if (string.IsNullOrEmpty(dto.ContrasenaNueva) || dto.ContrasenaNueva.Length < 4)
            return BadRequest(new { mensaje = "La nueva contraseña debe tener al menos 4 caracteres" });

        var nombre = (dto.Nombre ?? "").Trim();
        var usuario = await _context.Usuarios.FirstOrDefaultAsync(u => u.Nombre == nombre && u.Activo);
        if (usuario == null)
            return BadRequest(new { mensaje = "No hay una solicitud aprobada para este usuario" });

        var solicitud = await _context.SolicitudesContrasena
            .Where(s => s.IdUsuario == usuario.Id && s.Estado == "Aprobada")
            .OrderByDescending(s => s.FechaSolicitud)
            .FirstOrDefaultAsync();
        if (solicitud == null)
            return BadRequest(new { mensaje = "No hay una solicitud aprobada para este usuario" });
        if (Vencida(solicitud) || solicitud.CodigoHash == null)
        {
            solicitud.Estado = "Vencida";
            solicitud.CodigoHash = null;
            await _context.SaveChangesAsync();
            return BadRequest(new { mensaje = "El código ya venció. Vuelve a pedir el restablecimiento." });
        }
        if (string.IsNullOrWhiteSpace(dto.Codigo) || !BCrypt.Net.BCrypt.Verify(dto.Codigo.Trim(), solicitud.CodigoHash))
        {
            solicitud.IntentosCodigo++;
            if (solicitud.IntentosCodigo >= IntentosCodigoMaximos)
            {
                solicitud.Estado = "Rechazada";
                solicitud.CodigoHash = null;
                await _context.SaveChangesAsync();
                return BadRequest(new { mensaje = "Código incorrecto demasiadas veces. Vuelve a pedir el restablecimiento." });
            }
            await _context.SaveChangesAsync();
            return BadRequest(new { mensaje = "El código no es correcto. Pídeselo al administrador que aprobó la solicitud." });
        }
        if (ErrorContrasena(dto.ContrasenaNueva) is { } errorRestablecer)
            return BadRequest(new { mensaje = errorRestablecer });

        usuario.Contrasena = BCrypt.Net.BCrypt.HashPassword(dto.ContrasenaNueva);
        solicitud.CodigoHash = null;
        solicitud.Estado = "Completada";
        solicitud.FechaResolucion = DateTime.UtcNow;
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("usuarios", usuario.Id.ToString(), "MODIFICAR",
            new { contrasenaCambiada = false, via = "solicitud_aprobada" },
            new { contrasenaCambiada = true, via = "solicitud_aprobada" }, usuario.Id);

        return Ok(new { mensaje = "Contraseña actualizada. Ya puedes iniciar sesión." });
    }

    // GET api/usuarios/solicitudes-restablecimiento — panel del administrador.
    [HttpGet("solicitudes-restablecimiento")]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> GetSolicitudes()
    {
        var limite = DateTime.UtcNow - VigenciaCodigo;
        var solicitudes = await _context.SolicitudesContrasena
            .Include(s => s.Usuario)
            .Where(s => s.Estado == "Pendiente" || (s.Estado == "Aprobada" && s.FechaResolucion > limite))
            .OrderByDescending(s => s.FechaSolicitud)
            .Select(s => new SolicitudContrasenaDto
            {
                Id = s.Id,
                NombreUsuario = s.Usuario.Nombre,
                Estado = s.Estado,
                FechaSolicitud = s.FechaSolicitud
            })
            .ToListAsync();

        return Ok(solicitudes);
    }

    // PUT api/usuarios/solicitudes-restablecimiento/5/aprobar
    [HttpPut("solicitudes-restablecimiento/{id}/aprobar")]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> AprobarSolicitud(uint id)
    {
        var solicitud = await _context.SolicitudesContrasena.Include(s => s.Usuario)
            .FirstOrDefaultAsync(s => s.Id == id);
        if (solicitud == null) return NotFound();
        if (solicitud.Estado != "Pendiente")
            return BadRequest(new { mensaje = "Esta solicitud ya fue resuelta" });

        // Código de 6 cifras que el administrador le da al usuario en persona (o por teléfono). Solo se guarda su hash.
        var codigo = System.Security.Cryptography.RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        solicitud.Estado = "Aprobada";
        solicitud.FechaResolucion = DateTime.UtcNow;
        solicitud.IdUsuarioResolucion = this.IdUsuarioActual();
        solicitud.CodigoHash = BCrypt.Net.BCrypt.HashPassword(codigo);
        solicitud.IntentosCodigo = 0;
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("solicitudes_contrasena", solicitud.Id.ToString(), "MODIFICAR",
            new { Estado = "Pendiente" }, new { Estado = "Aprobada", solicitud.Usuario.Nombre },
            this.IdUsuarioActual());

        return Ok(new { codigo, usuario = solicitud.Usuario.Nombre, minutos = (int)VigenciaCodigo.TotalMinutes });
    }

    // PUT api/usuarios/solicitudes-restablecimiento/5/rechazar
    [HttpPut("solicitudes-restablecimiento/{id}/rechazar")]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> RechazarSolicitud(uint id)
    {
        var solicitud = await _context.SolicitudesContrasena.Include(s => s.Usuario)
            .FirstOrDefaultAsync(s => s.Id == id);
        if (solicitud == null) return NotFound();
        // También se puede cancelar una ya aprobada mientras el usuario no haya puesto su nueva contraseña
        // (p. ej. se aprobó por error o la pidió alguien que no era él).
        if (solicitud.Estado != "Pendiente" && solicitud.Estado != "Aprobada")
            return BadRequest(new { mensaje = "Esta solicitud ya fue resuelta" });

        var estadoAnterior = solicitud.Estado;
        solicitud.Estado = "Rechazada";
        solicitud.CodigoHash = null;
        solicitud.FechaResolucion = DateTime.UtcNow;
        solicitud.IdUsuarioResolucion = this.IdUsuarioActual();
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("solicitudes_contrasena", solicitud.Id.ToString(), "MODIFICAR",
            new { Estado = estadoAnterior }, new { Estado = "Rechazada", solicitud.Usuario.Nombre },
            this.IdUsuarioActual());

        return NoContent();
    }

    // Las locaciones de un usuario son direcciones activas (de Granjamar: la pantalla solo ofrece esas).
    private async Task<string?> ValidarLocacionesAsync(List<uint> ids)
    {
        if (ids.Count == 0) return null;
        var existen = await _context.Direcciones.CountAsync(d => ids.Contains(d.Id) && d.Activo);
        return existen == ids.Count ? null : "Una de las locaciones elegidas no existe o fue dada de baja";
    }

    private static List<uint> IdsLocaciones(CrearUsuarioDto dto) => (dto.IdsDireccion ?? new()).Distinct().ToList();

    private async Task<string?> NombresLocacionesAsync(uint idUsuario)
    {
        var nombres = await _context.UsuariosDireccion.Where(l => l.IdUsuario == idUsuario)
            .Select(l => l.Direccion.DireccionTexto).OrderBy(n => n).ToListAsync();
        return nombres.Count == 0 ? null : string.Join(", ", nombres);
    }

    private static List<LocacionDto> LocacionesDe(Usuario usuario) => usuario.Locaciones
        .OrderBy(l => l.Direccion.DireccionTexto)
        .Select(l => new LocacionDto { Id = l.IdDireccion, Nombre = l.Direccion.DireccionTexto })
        .ToList();

    // Deja al usuario con exactamente estas locaciones.
    private async Task GuardarLocacionesAsync(uint idUsuario, List<uint> ids)
    {
        var actuales = await _context.UsuariosDireccion.Where(l => l.IdUsuario == idUsuario).ToListAsync();
        _context.UsuariosDireccion.RemoveRange(actuales.Where(l => !ids.Contains(l.IdDireccion)));
        foreach (var id in ids.Where(id => actuales.All(l => l.IdDireccion != id)))
            _context.UsuariosDireccion.Add(new UsuarioDireccion { IdUsuario = idUsuario, IdDireccion = id });
    }

    // GET api/usuarios/5
    [HttpGet("{id}")]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> GetPorId(uint id)
    {
        var usuario = await _context.Usuarios.Include(u => u.Locaciones).ThenInclude(l => l.Direccion)
            .FirstOrDefaultAsync(u => u.Id == id);
        if (usuario == null) return NotFound();

        return Ok(new UsuarioDto
        {
            Id = usuario.Id,
            Nombre = usuario.Nombre,
            Puesto = usuario.Puesto,
            Correo = usuario.Correo,
            Locaciones = LocacionesDe(usuario)
        });
    }

    // POST api/usuarios
    [HttpPost]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> Crear([FromBody] CrearUsuarioDto dto)
    {
        var existente = await _context.Usuarios.FirstOrDefaultAsync(u => u.Nombre == dto.Nombre);
        if (existente != null)
            return BadRequest(new
            {
                mensaje = existente.Activo
                    ? "Ya existe un usuario con ese nombre"
                    : "Ya existe un usuario dado de baja con ese nombre; reactívalo en Administración → Dados de baja o usa otro nombre"
            });

        var correo = string.IsNullOrWhiteSpace(dto.Correo) ? null : dto.Correo.Trim();
        if (correo != null && !FormatoCorreo.IsMatch(correo))
            return BadRequest(new { mensaje = "El correo electrónico no es válido" });

        var idsLocaciones = IdsLocaciones(dto);
        var errorLocacion = await ValidarLocacionesAsync(idsLocaciones);
        if (errorLocacion != null) return BadRequest(new { mensaje = errorLocacion });
        if (ErrorContrasena(dto.Contrasena) is { } errorAlta) return BadRequest(new { mensaje = errorAlta });

        var usuario = new Usuario
        {
            Nombre = dto.Nombre,
            Puesto = dto.Puesto,
            Correo = correo,
            Locaciones = idsLocaciones.Select(i => new UsuarioDireccion { IdDireccion = i }).ToList(),
            Contrasena = BCrypt.Net.BCrypt.HashPassword(dto.Contrasena)
        };

        _context.Usuarios.Add(usuario);
        await _context.SaveChangesAsync();

        // Nunca se registra la contraseña en la auditoría.
        await _auditoria.RegistrarAsync("usuarios", usuario.Id.ToString(), "CREAR", null,
            new { usuario.Id, usuario.Nombre, usuario.Puesto, usuario.Correo, Locaciones = await NombresLocacionesAsync(usuario.Id) }, this.IdUsuarioActual());

        return CreatedAtAction(nameof(GetPorId), new { id = usuario.Id },
            new UsuarioDto { Id = usuario.Id, Nombre = usuario.Nombre, Puesto = usuario.Puesto, Correo = usuario.Correo });
    }

    // PUT api/usuarios/5
    [HttpPut("{id}")]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> Actualizar(uint id, [FromBody] CrearUsuarioDto dto)
    {
        var usuario = await _context.Usuarios.FindAsync(id);
        if (usuario == null) return NotFound();

        var nombre = (dto.Nombre ?? "").Trim();
        if (nombre.Length == 0) return BadRequest(new { mensaje = "El nombre de usuario es obligatorio" });
        if (string.IsNullOrWhiteSpace(dto.Puesto)) return BadRequest(new { mensaje = "Elige el puesto del usuario" });
        // Dos usuarios con el mismo nombre romperían el inicio de sesión (se entra por nombre).
        if (await _context.Usuarios.AnyAsync(u => u.Id != id && u.Nombre == nombre))
            return BadRequest(new { mensaje = "Ya existe otro usuario con ese nombre" });

        // Nunca puede quedar el sistema sin un administrador activo, ni puede uno quitarse a sí mismo el puesto
        // (se quedaría fuera de Usuarios sin poder deshacerlo).
        if (EsPuestoAdmin(usuario.Puesto) && !EsPuestoAdmin(dto.Puesto))
        {
            if (id == this.IdUsuarioActual())
                return BadRequest(new { mensaje = "No puedes quitarte a ti mismo el puesto de administrador" });
            var otrosAdmins = (await _context.Usuarios
                    .Where(u => u.Activo && u.Id != id)
                    .Select(u => u.Puesto)
                    .ToListAsync())
                .Count(EsPuestoAdmin);
            if (otrosAdmins == 0)
                return BadRequest(new { mensaje = "Debe quedar al menos un administrador" });
        }

        var correo = string.IsNullOrWhiteSpace(dto.Correo) ? null : dto.Correo.Trim();
        if (correo != null && !FormatoCorreo.IsMatch(correo))
            return BadRequest(new { mensaje = "El correo electrónico no es válido" });

        var idsLocaciones = IdsLocaciones(dto);
        var errorLocacion = await ValidarLocacionesAsync(idsLocaciones);
        if (errorLocacion != null) return BadRequest(new { mensaje = errorLocacion });

        var antes = new { usuario.Id, usuario.Nombre, usuario.Puesto, usuario.Correo, Locaciones = await NombresLocacionesAsync(id) };
        var cambioContrasena = !string.IsNullOrEmpty(dto.Contrasena);

        if (cambioContrasena && ErrorContrasena(dto.Contrasena) is { } errorEdicion)
            return BadRequest(new { mensaje = errorEdicion });
        usuario.Nombre = nombre;
        usuario.Puesto = dto.Puesto.Trim();
        usuario.Correo = correo;
        await GuardarLocacionesAsync(id, idsLocaciones);

        if (cambioContrasena)
            usuario.Contrasena = BCrypt.Net.BCrypt.HashPassword(dto.Contrasena);

        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("usuarios", id.ToString(), "MODIFICAR", antes,
            new { usuario.Id, usuario.Nombre, usuario.Puesto, usuario.Correo, Locaciones = await NombresLocacionesAsync(id), contrasenaCambiada = cambioContrasena },
            this.IdUsuarioActual());

        return NoContent();
    }

    // DELETE api/usuarios/5 — baja lógica: el usuario deja de poder entrar y de aparecer en la lista,
    // pero su historial (ventas, movimientos, auditoría) se conserva con su nombre.
    [HttpDelete("{id}")]
    [Authorize]
    [AdminOnly]
    public async Task<IActionResult> Eliminar(uint id)
    {
        var usuario = await _context.Usuarios.FirstOrDefaultAsync(u => u.Id == id && u.Activo);
        if (usuario == null) return NotFound();

        if (id == this.IdUsuarioActual())
            return BadRequest(new { mensaje = "No puedes darte de baja a ti mismo" });

        if (EsPuestoAdmin(usuario.Puesto))
        {
            var otrosAdmins = (await _context.Usuarios
                    .Where(u => u.Activo && u.Id != id)
                    .Select(u => u.Puesto)
                    .ToListAsync())
                .Count(EsPuestoAdmin);
            if (otrosAdmins == 0)
                return BadRequest(new { mensaje = "No se puede dar de baja al único administrador" });
        }

        var antes = new { usuario.Id, usuario.Nombre, usuario.Puesto, usuario.Activo };
        usuario.Activo = false;

        // Las solicitudes de contraseña abiertas ya no tienen sentido.
        var solicitudes = await _context.SolicitudesContrasena
            .Where(s => s.IdUsuario == id && (s.Estado == "Pendiente" || s.Estado == "Aprobada"))
            .ToListAsync();
        foreach (var solicitud in solicitudes)
        {
            solicitud.Estado = "Rechazada";
            solicitud.FechaResolucion = DateTime.UtcNow;
            solicitud.IdUsuarioResolucion = this.IdUsuarioActual();
        }

        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("usuarios", id.ToString(), "ELIMINAR", antes,
            new { usuario.Id, usuario.Nombre, usuario.Puesto, usuario.Activo }, this.IdUsuarioActual());

        return NoContent();
    }

    private static bool EsPuestoAdmin(string? puesto) =>
        puesto?.Trim().ToLowerInvariant() is "admin" or "administrador";
}
