using Empresa.Intranet.API.Extensiones;
using Empresa.Intranet.API.Servicios;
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
public class ProductosController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly AuditoriaService _auditoria;
    private readonly PermisoService _permisoService;
    public ProductosController(AppDbContext context, AuditoriaService auditoria, PermisoService permisoService)
    {
        _context = context;
        _auditoria = auditoria;
        _permisoService = permisoService;
    }

    private async Task<object> Instantanea(Producto p)
    {
        var especie = await _context.Especies.FindAsync(p.IdEspecie);
        var talla = p.IdTalla != null ? await _context.Tallas.FindAsync(p.IdTalla) : null;
        var marca = p.IdMarca != null ? await _context.Marcas.FindAsync(p.IdMarca) : null;
        var pesoCaja = p.IdPesoCaja != null ? await _context.PesosCaja.FindAsync(p.IdPesoCaja) : null;

        var presentaciones = new List<string?>();
        foreach (var idPresentacion in p.Descripciones.Select(d => d.IdPresentacion).OrderBy(x => x))
        {
            var presentacion = await _context.Presentaciones.FindAsync(idPresentacion);
            presentaciones.Add(presentacion?.Nombre);
        }

        return new
        {
            p.Codigo,
            p.Nombre,
            Especie = especie?.Nombre,
            Talla = talla?.Descripcion,
            Marca = marca?.Nombre,
            PesoCaja = pesoCaja?.Peso,
            p.PrecioKilo,
            Presentaciones = presentaciones
        };
    }

    private async Task<string?> ValidarDatosAsync(CrearProductoDto dto)
    {
        if (dto.PrecioKilo < 0) return "El precio por kilo no puede ser negativo";
        if (dto.PrecioKilo > 99_999_999m) return "El precio por kilo es demasiado grande";
        // 0 o vacío = sin precio todavía.
        if (dto.PrecioKilo == 0) dto.PrecioKilo = null;
        if (dto.PrecioKilo != null) dto.PrecioKilo = Math.Round(dto.PrecioKilo.Value, 2);
        if (!await _context.Especies.AnyAsync(e => e.Id == dto.IdEspecie)) return "No existe esa especie";
        if (dto.IdMarca != null && !await _context.Marcas.AnyAsync(m => m.Id == dto.IdMarca)) return "No existe esa marca";
        if (dto.IdTalla != null && !await _context.Tallas.AnyAsync(t => t.Id == dto.IdTalla)) return "No existe esa talla";
        if (dto.IdPesoCaja != null && !await _context.PesosCaja.AnyAsync(x => x.Id == dto.IdPesoCaja)) return "No existe ese peso por caja";
        dto.IdsPresentacion = (dto.IdsPresentacion ?? new()).Distinct().ToList();
        var presentaciones = await _context.Presentaciones.CountAsync(x => dto.IdsPresentacion.Contains(x.Id));
        if (presentaciones != dto.IdsPresentacion.Count) return "Una de las presentaciones no existe";
        return null;
    }

    [HttpGet]
    // Solo los productos activos: los dados de baja ya no aparecen en el kardex ni en los formularios
    // (se reactivan desde Administración → Dados de baja).
    public async Task<IActionResult> GetTodos() =>
        Ok(await _context.Productos
            .Where(p => p.Activo)
            .Include(p => p.Especie).ThenInclude(e => e.ClaveSat)
            .Include(p => p.Talla)
            .Include(p => p.Marca)
            .Include(p => p.PesoCaja)
            .Include(p => p.Descripciones).ThenInclude(d => d.Presentacion)
            .OrderBy(p => p.Codigo)
            .Select(p => new ProductoDto
            {
                Codigo = p.Codigo,
                Nombre = p.Nombre,
                Especie = p.Especie.Nombre,
                Talla = p.Talla != null ? p.Talla.Descripcion : null,
                Marca = p.Marca != null ? p.Marca.Nombre : null,
                PesoCaja = p.PesoCaja != null ? p.PesoCaja.Peso : null,
                PrecioKilo = p.PrecioKilo,
                ClaveSat = p.Especie.CodigoClaveSat,
                DescripcionSat = p.Especie.ClaveSat != null ? p.Especie.ClaveSat.Nombre : null,
                Presentaciones = p.Descripciones.Select(d => d.Presentacion.Nombre).ToList(),
                PreciosSucursal = p.PreciosSucursal.Select(x => new PrecioSucursalDto { IdDireccion = x.IdDireccion, PrecioKilo = x.PrecioKilo }).ToList(),
                IdEspecie = p.IdEspecie,
                IdTalla = p.IdTalla,
                IdMarca = p.IdMarca,
                IdPesoCaja = p.IdPesoCaja,
                IdsPresentacion = p.Descripciones.Select(d => d.IdPresentacion).ToList()
            })
            .ToListAsync());

    [HttpGet("{codigo}")]
    public async Task<IActionResult> GetPorCodigo(string codigo)
    {
        var p = await _context.Productos
            .Include(p => p.Especie).ThenInclude(e => e.ClaveSat)
            .Include(p => p.Talla)
            .Include(p => p.Marca)
            .Include(p => p.PesoCaja)
            .Include(p => p.Descripciones).ThenInclude(d => d.Presentacion)
            .Include(p => p.PreciosSucursal)
            .FirstOrDefaultAsync(p => p.Codigo == codigo);

        if (p == null) return NotFound();

        return Ok(new ProductoDto
        {
            Codigo = p.Codigo,
            Nombre = p.Nombre,
            Especie = p.Especie.Nombre,
            Talla = p.Talla?.Descripcion,
            Marca = p.Marca?.Nombre,
            PesoCaja = p.PesoCaja?.Peso,
            PrecioKilo = p.PrecioKilo,
            ClaveSat = p.Especie.CodigoClaveSat,
            DescripcionSat = p.Especie.ClaveSat?.Nombre,
            Presentaciones = p.Descripciones.Select(d => d.Presentacion.Nombre).ToList(),
            PreciosSucursal = p.PreciosSucursal.Select(x => new PrecioSucursalDto { IdDireccion = x.IdDireccion, PrecioKilo = x.PrecioKilo }).ToList(),
            IdEspecie = p.IdEspecie,
            IdTalla = p.IdTalla,
            IdMarca = p.IdMarca,
            IdPesoCaja = p.IdPesoCaja,
            IdsPresentacion = p.Descripciones.Select(d => d.IdPresentacion).ToList()
        });
    }

    [HttpPost]
    public async Task<IActionResult> Crear([FromBody] CrearProductoDto dto)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "productos", "crear"))
            return this.SinPermiso();
        // El código se usa para buscar y ligar todo el inventario: sin espacios (" CAM1620" sería otro producto).
        dto.Codigo = (dto.Codigo ?? "").Trim();
        if (dto.Codigo.Length == 0) return BadRequest(new { mensaje = "Escribe el código del producto" });
        if (dto.Codigo.Any(char.IsWhiteSpace)) return BadRequest(new { mensaje = "El código del producto no puede llevar espacios" });
        var errorDatos = await ValidarDatosAsync(dto);
        if (errorDatos != null) return BadRequest(new { mensaje = errorDatos });
        var existente = await _context.Productos.FirstOrDefaultAsync(p => p.Codigo == dto.Codigo);
        if (existente != null)
            return BadRequest(new { mensaje = existente.Activo
                ? "Ya existe un producto con ese código"
                : "Ese código es de un producto dado de baja; reactívalo en Administración → Dados de baja" });

        var producto = new Producto
        {
            Codigo = dto.Codigo,
            IdEspecie = dto.IdEspecie,
            IdTalla = dto.IdTalla,
            IdMarca = dto.IdMarca,
            IdPesoCaja = dto.IdPesoCaja,
            PrecioKilo = dto.PrecioKilo
        };

        foreach (var idPresentacion in dto.IdsPresentacion)
        {
            producto.Descripciones.Add(new Descripcion
            {
                IdPresentacion = idPresentacion,
                CodigoProducto = dto.Codigo
            });
        }

        _context.Productos.Add(producto);
        await _context.SaveChangesAsync();
        await NombreProducto.RecalcularAsync(_context, new[] { producto.Codigo });

        await _auditoria.RegistrarAsync("productos", producto.Codigo, "CREAR", null,
            await Instantanea(producto), this.IdUsuarioActual());

        return CreatedAtAction(nameof(GetPorCodigo), new { codigo = producto.Codigo }, new { producto.Codigo });
    }

    [HttpPut("{codigo}")]
    public async Task<IActionResult> Actualizar(string codigo, [FromBody] CrearProductoDto dto)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "productos", "editar"))
            return this.SinPermiso();
        var errorDatos = await ValidarDatosAsync(dto);
        if (errorDatos != null) return BadRequest(new { mensaje = errorDatos });
        var producto = await _context.Productos
            .Include(p => p.Descripciones)
            .FirstOrDefaultAsync(p => p.Codigo == codigo);

        if (producto == null) return NotFound();

        var antes = await Instantanea(producto);

        producto.IdEspecie = dto.IdEspecie;
        producto.IdTalla = dto.IdTalla;
        producto.IdMarca = dto.IdMarca;
        producto.IdPesoCaja = dto.IdPesoCaja;
        producto.PrecioKilo = dto.PrecioKilo;

        _context.Descripciones.RemoveRange(producto.Descripciones);
        foreach (var idPresentacion in dto.IdsPresentacion)
        {
            producto.Descripciones.Add(new Descripcion
            {
                IdPresentacion = idPresentacion,
                CodigoProducto = codigo
            });
        }

        await _context.SaveChangesAsync();
        await NombreProducto.RecalcularAsync(_context, new[] { codigo });

        await _auditoria.RegistrarAsync("productos", codigo, "MODIFICAR", antes,
            await Instantanea(producto), this.IdUsuarioActual());

        return NoContent();
    }

    [HttpDelete("{codigo}")]
    public async Task<IActionResult> Eliminar(string codigo)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "productos", "eliminar"))
            return this.SinPermiso();
        var producto = await _context.Productos
            .Include(p => p.Descripciones)
            .FirstOrDefaultAsync(p => p.Codigo == codigo);
        if (producto == null) return NotFound();

        if (!producto.Activo) return NotFound();
        // Baja lógica: el producto tiene lotes, ventas y embarques que lo nombran, así que no se borra; deja de
        // aparecer en el kardex y en los formularios. Si todavía tiene kilos en inventario no se permite.
        var kilos = await _context.UbicacionesProducto
            .Where(u => u.Existencia.CodigoProducto == codigo && u.CantidadKilos > 0)
            .SumAsync(u => (decimal?)u.CantidadKilos) ?? 0m;
        if (kilos > 0)
            return BadRequest(new { mensaje = $"No se puede dar de baja: todavía hay {kilos:N2} kg de {codigo} en inventario" });

        var antes = await Instantanea(producto);
        producto.Activo = false;
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("productos", codigo, "ELIMINAR", antes, null,
            this.IdUsuarioActual());

        return NoContent();
    }
}
