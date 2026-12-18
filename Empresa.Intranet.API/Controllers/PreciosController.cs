using Empresa.Intranet.API.Extensiones;
using Empresa.Intranet.Application.DTOs;
using Empresa.Intranet.Domain.Entities;
using Empresa.Intranet.Infrastructure.Persistence;
using Empresa.Intranet.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Empresa.Intranet.API.Controllers;

// Precios por sucursal: el administrador pone el precio por kilo de cada producto en cada locación (dirección de
// Granjamar) y, si quiere, un precio general que se usa en las sucursales sin precio propio. Un producto sin precio en la
// sucursal (ni general) no se puede vender ahí.
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class PreciosController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly AuditoriaService _auditoria;
    public PreciosController(AppDbContext context, AuditoriaService auditoria)
    {
        _context = context;
        _auditoria = auditoria;
    }

    // Las locaciones de venta: direcciones activas de la empresa interna (Granjamar).
    private IQueryable<Direccion> Locaciones() =>
        _context.Direcciones.Where(d => d.Activo && d.Empresa != null &&
            (d.Empresa.Tipo == "interna" || d.Empresa.Nombre.Contains("granjamar")));

    // Solo las sucursales (para el cuadro de precios al editar un producto en el kardex).
    [HttpGet("locaciones")]
    public async Task<IActionResult> GetLocaciones()
    {
        if (!this.EsAdminActual()) return this.SinPermiso();
        return Ok(await Locaciones().OrderBy(d => d.DireccionTexto).Select(d => new { d.Id, Nombre = d.DireccionTexto }).ToListAsync());
    }

    [HttpGet]
    public async Task<IActionResult> GetTodos()
    {
        if (!this.EsAdminActual()) return this.SinPermiso();
        var locaciones = await Locaciones().OrderBy(d => d.DireccionTexto)
            .Select(d => new { d.Id, Nombre = d.DireccionTexto }).ToListAsync();
        var productos = await _context.Productos.Where(p => p.Activo).OrderBy(p => p.Codigo)
            .Select(p => new
            {
                p.Codigo,
                Nombre = p.Nombre ?? p.Especie.Nombre,
                PrecioGeneral = p.PrecioKilo,
                Precios = p.PreciosSucursal.Select(x => new { x.IdDireccion, x.PrecioKilo }).ToList()
            }).ToListAsync();
        return Ok(new { locaciones, productos });
    }

    // Guarda varios cambios de una vez (lo que se editó en la tabla o lo que trae un Excel). Todo o nada: si un renglón
    // está mal no se guarda ninguno y se dice cuál.
    [HttpPut]
    public async Task<IActionResult> Guardar([FromBody] List<CambioPrecioDto> cambios)
    {
        if (!this.EsAdminActual()) return this.SinPermiso();
        if (cambios == null || cambios.Count == 0) return BadRequest(new { mensaje = "No hay cambios que guardar" });
        if (cambios.Count > 20000) return BadRequest(new { mensaje = "Demasiados cambios en una sola carga" });

        var codigos = cambios.Select(c => (c.Codigo ?? "").Trim()).Distinct().ToList();
        var productos = await _context.Productos.Include(p => p.PreciosSucursal)
            .Where(p => codigos.Contains(p.Codigo)).ToDictionaryAsync(p => p.Codigo, StringComparer.OrdinalIgnoreCase);
        var idsLocacion = (await Locaciones().Select(d => d.Id).ToListAsync()).ToHashSet();

        var vistos = new HashSet<(string, uint?)>();
        for (var i = 0; i < cambios.Count; i++)
        {
            var c = cambios[i];
            var codigo = (c.Codigo ?? "").Trim();
            if (!productos.TryGetValue(codigo, out var producto))
                return BadRequest(new { mensaje = $"No existe el producto \"{codigo}\"" });
            if (c.IdDireccion != null && !idsLocacion.Contains(c.IdDireccion.Value))
                return BadRequest(new { mensaje = $"La sucursal {c.IdDireccion} no existe o no es de Granjamar" });
            if (c.PrecioKilo is < 0) return BadRequest(new { mensaje = $"El precio de {codigo} no puede ser negativo" });
            if (c.PrecioKilo is > 99_999_999m) return BadRequest(new { mensaje = $"El precio de {codigo} es demasiado grande" });
            if (!vistos.Add((producto.Codigo, c.IdDireccion)))
                return BadRequest(new { mensaje = $"{codigo} viene repetido para la misma sucursal" });
        }

        var antes = new List<object>();
        var despues = new List<object>();
        foreach (var c in cambios)
        {
            var producto = productos[(c.Codigo ?? "").Trim()];
            // 0 o vacío = quitar el precio.
            var precio = c.PrecioKilo is > 0 ? Math.Round(c.PrecioKilo.Value, 2) : (decimal?)null;
            if (c.IdDireccion == null)
            {
                if (producto.PrecioKilo == precio) continue;
                antes.Add(new { producto.Codigo, Sucursal = "General", Precio = producto.PrecioKilo });
                producto.PrecioKilo = precio;
                despues.Add(new { producto.Codigo, Sucursal = "General", Precio = precio });
                continue;
            }
            var actual = producto.PreciosSucursal.FirstOrDefault(x => x.IdDireccion == c.IdDireccion);
            if (actual?.PrecioKilo == precio) continue;
            antes.Add(new { producto.Codigo, Sucursal = c.IdDireccion, Precio = actual?.PrecioKilo });
            if (precio == null) _context.PreciosSucursal.Remove(actual!);
            else if (actual == null)
                _context.PreciosSucursal.Add(new PrecioSucursal { CodigoProducto = producto.Codigo, IdDireccion = c.IdDireccion.Value, PrecioKilo = precio.Value });
            else actual.PrecioKilo = precio.Value;
            despues.Add(new { producto.Codigo, Sucursal = c.IdDireccion, Precio = precio });
        }

        if (despues.Count == 0) return Ok(new { cambiados = 0 });
        await _context.SaveChangesAsync();
        await _auditoria.RegistrarAsync("precios", "sucursales", "MODIFICAR", antes, despues, this.IdUsuarioActual());
        return Ok(new { cambiados = despues.Count });
    }
}
