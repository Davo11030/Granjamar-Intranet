using Empresa.Intranet.API.Extensiones;
using Empresa.Intranet.API.Filtros;
using Empresa.Intranet.API.Servicios;
using Empresa.Intranet.Domain.Entities;
using Empresa.Intranet.Infrastructure.Persistence;
using Empresa.Intranet.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Empresa.Intranet.API.Controllers;

// Ingresos a mano al inventario de Rendimientos: se capturan cuando se quiera, sin pasar por un reporte de producción, con
// el lote escrito a mano. Cada renglón crea su propio lote marcado como Rendimientos en una bodega nuestra.
//   GET  ingresos                los ingresos vigentes, del más reciente al más viejo.
//   POST ingresos                registra un ingreso.
//   POST ingresos/{id}/cancelar  lo quita, si ninguno de sus lotes se ha usado.
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class RendimientosController : ControllerBase
{
    public const string TipoIngreso = "Ingreso a rendimientos";
    private const decimal KilosMaximos = 10_000_000m;

    private readonly AppDbContext _context;
    private readonly AuditoriaService _auditoria;
    private readonly PermisoService _permisos;
    private readonly ProduccionService _prod;

    public RendimientosController(AppDbContext context, AuditoriaService auditoria, PermisoService permisos, ProduccionService prod)
    {
        _context = context;
        _auditoria = auditoria;
        _permisos = permisos;
        _prod = prod;
    }

    [RequierePermiso("produccion", "ver", "inventario/ver")]
    [HttpGet("ingresos")]
    public async Task<IActionResult> Ingresos()
    {
        var detalles = await _context.DetallesMovimiento.AsNoTracking()
            .Where(d => d.TipoMovimiento.Nombre == TipoIngreso && d.Existencia != null)
            .OrderBy(d => d.Id)
            .Select(d => new
            {
                d.IdHistorial,
                d.HistorialMovimiento.FechaRegistro,
                Usuario = d.HistorialMovimiento.Usuario.Nombre,
                d.HistorialMovimiento.Observaciones,
                Bodega = d.Direccion != null ? d.Direccion.DireccionTexto : null,
                d.Existencia!.CodigoProducto,
                Descripcion = (d.Existencia.Producto.Nombre ?? d.Existencia.Producto.Especie.Nombre),
                d.Existencia.Lote,
                d.Existencia.Caducidad,
                d.Kilos
            })
            .ToListAsync();
        return Ok(detalles.GroupBy(d => d.IdHistorial).OrderByDescending(g => g.Key).Select(g => new
        {
            Id = g.Key,
            g.First().FechaRegistro,
            g.First().Usuario,
            g.First().Observaciones,
            g.First().Bodega,
            Detalles = g.Select(d => new { d.CodigoProducto, d.Descripcion, d.Lote, d.Caducidad, d.Kilos })
        }));
    }

    [HttpPost("ingresos")]
    public async Task<IActionResult> Crear([FromBody] CrearIngresoRendimientosDto dto)
    {
        if (!await _permisos.TienePermisoAsync(this.IdUsuarioActual(), "produccion", "crear")) return this.SinPermiso();
        if (dto.Detalles.Count == 0) return BadRequest(new { mensaje = "Agrega al menos un producto" });
        if (dto.Detalles.Count > 200) return BadRequest(new { mensaje = "Son demasiados renglones para un solo ingreso" });
        var observaciones = dto.Observaciones?.Trim();
        if (observaciones?.Length > 500) return BadRequest(new { mensaje = "Las observaciones no pueden pasar de 500 letras" });

        foreach (var d in dto.Detalles)
        {
            d.CodigoProducto = (d.CodigoProducto ?? "").Trim();
            d.Lote = (d.Lote ?? "").Trim();
            if (d.CodigoProducto.Length == 0) return BadRequest(new { mensaje = "Elige el producto de cada renglón" });
            if (d.Lote.Length == 0) return BadRequest(new { mensaje = $"Escribe el lote de {d.CodigoProducto}" });
            if (d.Lote.Length > 100) return BadRequest(new { mensaje = "El lote no puede pasar de 100 letras" });
            if (decimal.Round(d.Kilos, 3) != d.Kilos) return BadRequest(new { mensaje = "Los kilos admiten hasta 3 decimales" });
            if (d.Kilos <= 0) return BadRequest(new { mensaje = "Los kilos de cada renglón deben ser mayores a 0" });
            if (d.Kilos > KilosMaximos) return BadRequest(new { mensaje = $"Los kilos de un renglón no pueden pasar de {KilosMaximos:N0}" });
        }
        var codigos = dto.Detalles.Select(d => d.CodigoProducto!).Distinct().ToList();
        var productos = await _context.Productos.Include(p => p.Especie).Where(p => codigos.Contains(p.Codigo)).ToDictionaryAsync(p => p.Codigo);
        if (codigos.FirstOrDefault(c => !productos.ContainsKey(c)) is { } falta)
            return BadRequest(new { mensaje = $"No existe el producto {falta}" });

        var bodega = await _context.Direcciones.FirstOrDefaultAsync(d => d.Id == dto.IdDireccion && d.Activo);
        if (bodega == null || await _prod.OrigenDeDireccionAsync(bodega.Id) is not { EsPropia: true })
            return BadRequest(new { mensaje = "Elige la bodega de Granjamar a la que entra" });

        await using var tx = await _context.Database.BeginTransactionAsync();
        var idTipo = await _prod.TipoMovimientoAsync(TipoIngreso, crear: true);
        var historial = new HistorialMovimiento
        {
            FechaRegistro = DateTime.UtcNow, IdUsuario = this.IdUsuarioActual(),
            Observaciones = string.IsNullOrEmpty(observaciones) ? null : observaciones
        };
        foreach (var d in dto.Detalles)
        {
            var lote = new Existencia
            {
                Lote = d.Lote!, CodigoProducto = productos[d.CodigoProducto!].Codigo, Caducidad = d.Caducidad?.Date, EsRendimiento = true
            };
            _context.UbicacionesProducto.Add(new UbicacionProducto { Existencia = lote, IdDireccion = bodega.Id, CantidadKilos = d.Kilos });
            historial.DetallesMovimiento.Add(new DetalleMovimiento
            {
                Existencia = lote, Kilos = d.Kilos, IdTipoMovimiento = idTipo, IdDireccion = bodega.Id
            });
        }
        _context.HistorialesMovimiento.Add(historial);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("ingreso_rendimientos", historial.Id.ToString(), "CREAR", null, new
        {
            Bodega = bodega.DireccionTexto,
            historial.Observaciones,
            Detalles = dto.Detalles.Select(d => new
            {
                Producto = d.CodigoProducto, Descripcion = (productos[d.CodigoProducto!].Nombre ?? productos[d.CodigoProducto!].Especie.Nombre), d.Lote, d.Kilos,
                Caducidad = d.Caducidad?.ToString("yyyy-MM-dd")
            }).ToList()
        }, this.IdUsuarioActual());
        await tx.CommitAsync();
        return Ok(new { historial.Id });
    }

    [HttpPost("ingresos/{id}/cancelar")]
    public async Task<IActionResult> Cancelar(uint id)
    {
        if (!await _permisos.TienePermisoAsync(this.IdUsuarioActual(), "produccion", "eliminar")) return this.SinPermiso();
        var detalles = await _context.DetallesMovimiento
            .Include(d => d.Existencia!).ThenInclude(e => e.Producto).ThenInclude(p => p.Especie)
            .Include(d => d.HistorialMovimiento)
            .Where(d => d.IdHistorial == id && d.TipoMovimiento.Nombre == TipoIngreso && d.Existencia != null)
            .ToListAsync();
        if (detalles.Count == 0) return NotFound(new { mensaje = "Ese ingreso no existe o ya se canceló" });

        var idsLotes = detalles.Select(d => d.IdExistencia!.Value).ToList();
        var ubicaciones = await _context.UbicacionesProducto.Where(u => idsLotes.Contains(u.IdExistencia)).ToListAsync();
        foreach (var d in detalles)
        {
            var hoy = ubicaciones.Where(u => u.IdExistencia == d.IdExistencia && u.IdDireccion == d.IdDireccion).Sum(u => u.CantidadKilos);
            if (hoy != d.Kilos || await LotesEnUso.LoteEnUsoAsync(_context, d.IdExistencia!.Value, d.Id))
                return BadRequest(new { mensaje = $"El lote {d.Existencia!.Lote} ya se usó (venta, embarque, producción, ajuste…): primero cancela ese movimiento." });
        }

        var antes = new
        {
            detalles[0].HistorialMovimiento.Observaciones,
            Detalles = detalles.Select(d => new
            {
                Producto = d.Existencia!.CodigoProducto, Descripcion = (d.Existencia.Producto.Nombre ?? d.Existencia.Producto.Especie.Nombre), d.Existencia.Lote, d.Kilos
            }).ToList()
        };
        await using var tx = await _context.Database.BeginTransactionAsync();
        // Los lotes se dan de baja sin kilos (una venta o un embarque cancelado puede seguir nombrándolos) y el ingreso deja
        // de contar en los historiales; lo que se canceló queda en Movimientos.
        foreach (var u in ubicaciones) u.CantidadKilos = 0;
        foreach (var d in detalles) d.Existencia!.Activo = false;
        _context.DetallesMovimiento.RemoveRange(detalles);
        await _context.SaveChangesAsync();
        await _auditoria.RegistrarAsync("ingreso_rendimientos", id.ToString(), "ELIMINAR", antes, null, this.IdUsuarioActual());
        await tx.CommitAsync();
        return NoContent();
    }
}

public class CrearIngresoRendimientosDto
{
    public uint IdDireccion { get; set; }
    public string? Observaciones { get; set; }
    public List<IngresoRendimientosDetalleDto> Detalles { get; set; } = new();
}

public class IngresoRendimientosDetalleDto
{
    public string? CodigoProducto { get; set; }
    public string? Lote { get; set; }
    public decimal Kilos { get; set; }
    public DateTime? Caducidad { get; set; }
}
