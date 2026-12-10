using Empresa.Intranet.API.Filtros;
using Empresa.Intranet.API.Servicios;
using Empresa.Intranet.API.Extensiones;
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
[Authorize]
public class ClientesController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly AuditoriaService _auditoria;
    private readonly PermisoService _permisoService;

    public ClientesController(AppDbContext context, AuditoriaService auditoria, PermisoService permisoService)
    {
        _context = context;
        _auditoria = auditoria;
        _permisoService = permisoService;
    }

    [RequierePermiso("clientes","ver","ventas/crear","ventas/editar","embarques/crear","embarques/editar")]
    [HttpGet]
    public async Task<IActionResult> GetTodos() =>
        Ok(await _context.Clientes
            .Where(c => c.Activo)
            .Select(c => new { c.Id, c.Nombre, c.Telefono, c.Rfc, c.Correo, c.Calle, c.Colonia, c.Municipio, c.Estado, c.CodigoPostal })
            .ToListAsync());

    [RequierePermiso("clientes","ver","ventas/crear","ventas/editar")]
    [HttpGet("{id}")]
    public async Task<IActionResult> GetPorId(uint id)
    {
        var item = await _context.Clientes
            .FirstOrDefaultAsync(c => c.Id == id && c.Activo);
        if (item == null) return NotFound();
        return Ok(new { item.Id, item.Nombre, item.Telefono, item.Rfc, item.Correo, item.Calle, item.Colonia, item.Municipio, item.Estado, item.CodigoPostal });
    }

    // Todo es obligatorio salvo el teléfono y el correo: nombre, RFC y la dirección completa. El correo, si se pone,
    // tiene que ser válido porque ahí se manda la nota de venta.
    private static string? ValidarCliente(CrearClienteDto dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Nombre)) return "El nombre del cliente es obligatorio";
        var rfc = (dto.Rfc ?? "").Trim();
        if (rfc.Length == 0) return "El RFC es obligatorio";
        if (!System.Text.RegularExpressions.Regex.IsMatch(rfc, "^[A-Za-z&Ññ0-9]{12,13}$"))
            return "El RFC debe tener 12 o 13 caracteres";
        if (string.IsNullOrWhiteSpace(dto.Calle)) return "Indica la calle y número";
        if (string.IsNullOrWhiteSpace(dto.Colonia)) return "Indica la colonia";
        if (string.IsNullOrWhiteSpace(dto.Municipio)) return "Indica el municipio o ciudad";
        if (string.IsNullOrWhiteSpace(dto.Estado)) return "Indica el estado";
        if (!System.Text.RegularExpressions.Regex.IsMatch((dto.CodigoPostal ?? "").Trim(), "^[0-9]{5}$"))
            return "El código postal debe tener 5 dígitos";
        var correo = (dto.Correo ?? "").Trim();
        if (correo.Length > 0 && (correo.Length > 254 || !CorreoService.EsCorreoValido(correo)))
            return "El correo no es válido (ejemplo: nombre@empresa.com)";
        return null;
    }

    private static string? Limpio(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();

    // El cajero da de alta y corrige clientes desde la pantalla de ventas, así que con permiso de crear o editar
    // ventas también basta (dar de baja sigue siendo solo con el permiso de clientes).
    private async Task<bool> PuedeAsync(string accion)
    {
        var id = this.IdUsuarioActual();
        return await _permisoService.TienePermisoAsync(id, "clientes", accion)
            || await _permisoService.TienePermisoAsync(id, "ventas", "crear")
            || await _permisoService.TienePermisoAsync(id, "ventas", "editar");
    }

    // Dos clientes activos con el mismo nombre se confunden al buscar en ventas: se pide usar el que ya existe.
    private async Task<string?> NombreRepetidoAsync(string? nombre, uint? idActual = null)
    {
        var n = (nombre ?? "").Trim();
        var otro = await _context.Clientes.AsNoTracking()
            .FirstOrDefaultAsync(c => c.Activo && c.Nombre == n && (idActual == null || c.Id != idActual));
        return otro == null ? null : $"Ya existe el cliente \"{otro.Nombre}\" (RFC {otro.Rfc}): búscalo en la lista en vez de darlo de alta otra vez";
    }

    [HttpPost]
    public async Task<IActionResult> Crear([FromBody] CrearClienteDto dto)
    {
        if (!await PuedeAsync("crear"))
            return this.SinPermiso();
        var error = ValidarCliente(dto) ?? await NombreRepetidoAsync(dto.Nombre);
        if (error != null) return BadRequest(new { mensaje = error });

        var item = new Cliente
        {
            Nombre = dto.Nombre!.Trim(),
            Telefono = Limpio(dto.Telefono),
            Rfc = dto.Rfc!.Trim().ToUpperInvariant(),
            Correo = Limpio(dto.Correo)?.ToLowerInvariant(),
            Calle = Limpio(dto.Calle),
            Colonia = Limpio(dto.Colonia),
            Municipio = Limpio(dto.Municipio),
            Estado = Limpio(dto.Estado),
            CodigoPostal = Limpio(dto.CodigoPostal)
        };
        _context.Clientes.Add(item);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("clientes", item.Id.ToString(), "CREAR", null, new
        {
            item.Id,
            item.Nombre,
            item.Telefono,
            item.Rfc,
            item.Correo,
            item.Calle,
            item.Colonia,
            item.Municipio,
            item.Estado,
            item.CodigoPostal
        }, this.IdUsuarioActual());

        return CreatedAtAction(nameof(GetPorId), new { id = item.Id },
            new { item.Id, item.Nombre, item.Telefono, item.Rfc, item.Correo, item.Calle, item.Colonia, item.Municipio, item.Estado, item.CodigoPostal });
    }

    [HttpPut("{id}")]
    public async Task<IActionResult> Actualizar(uint id, [FromBody] CrearClienteDto dto)
    {
        if (!await PuedeAsync("editar"))
            return this.SinPermiso();
        var error = ValidarCliente(dto) ?? await NombreRepetidoAsync(dto.Nombre, id);
        if (error != null) return BadRequest(new { mensaje = error });

        var item = await _context.Clientes
            .FirstOrDefaultAsync(c => c.Id == id && c.Activo);
        if (item == null) return NotFound();

        var datosAnteriores = new
        {
            item.Nombre,
            item.Telefono,
            item.Rfc,
            item.Correo,
            item.Calle,
            item.Colonia,
            item.Municipio,
            item.Estado,
            item.CodigoPostal
        };

        item.Nombre = dto.Nombre!.Trim();
        item.Telefono = Limpio(dto.Telefono);
        item.Rfc = dto.Rfc!.Trim().ToUpperInvariant();
        item.Correo = Limpio(dto.Correo)?.ToLowerInvariant();
        item.Calle = Limpio(dto.Calle);
        item.Colonia = Limpio(dto.Colonia);
        item.Municipio = Limpio(dto.Municipio);
        item.Estado = Limpio(dto.Estado);
        item.CodigoPostal = Limpio(dto.CodigoPostal);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("clientes", id.ToString(), "MODIFICAR", datosAnteriores, new
        {
            item.Nombre,
            item.Telefono,
            item.Rfc,
            item.Correo,
            item.Calle,
            item.Colonia,
            item.Municipio,
            item.Estado,
            item.CodigoPostal
        }, this.IdUsuarioActual());

        return NoContent();
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Eliminar(uint id)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "clientes", "eliminar"))
            return this.SinPermiso();

        var item = await _context.Clientes
            .FirstOrDefaultAsync(c => c.Id == id && c.Activo);
        if (item == null) return NotFound();

        var datosAnteriores = new
        {
            item.Id,
            item.Nombre,
            item.Telefono,
            item.Rfc
        };

        item.Activo = false;
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("clientes", id.ToString(), "ELIMINAR",
            datosAnteriores, null, this.IdUsuarioActual());

        return NoContent();
    }
}