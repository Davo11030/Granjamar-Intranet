using System.Text.RegularExpressions;
using Empresa.Intranet.API.Extensiones;
using Empresa.Intranet.API.Filtros;
using Empresa.Intranet.API.Servicios;
using Empresa.Intranet.Application.DTOs;
using Empresa.Intranet.Domain.Entities;
using Empresa.Intranet.Infrastructure.Persistence;
using Empresa.Intranet.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Empresa.Intranet.API.Controllers;

// Movimientos con una empresa de resguardo (BBR) con los datos de su "Solicitud de citas":
//   POST {idEmpresa}/salida   producto nuestro que sale del resguardo y entra a Conpaq (también queda en Entradas).
//   POST {idEmpresa}/entrada  producto de Conpaq que se manda a guardar al resguardo.
//   POST {idEmpresa}/compra   producto que se le compra a una empresa VENDEDOR (casilla "Es vendedor" de Empresas, sea
//                             o no de resguardo): entra directo a Conpaq con su nota de compra.
//   GET  vendedores          empresas a las que se les puede comprar y las que conservan compras de antes.
//   GET  {idEmpresa}/bitacora todos los movimientos, para la bitácora y sus descargas (PDF/Excel).
//   POST movimientos/{id}/cancelar  deshace un movimiento si su producto no se ha usado.
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class ResguardoController : ControllerBase
{
    public const string Salida = "Salida";
    public const string Entrada = "Entrada";
    public const string Compra = "Compra";

    private const decimal KilosMaximos = 10_000_000m;

    private readonly AppDbContext _context;
    private readonly AuditoriaService _auditoria;
    private readonly PermisoService _permisos;
    private readonly ConfiguracionDocumentosService _documentos;

    public ResguardoController(AppDbContext context, AuditoriaService auditoria, PermisoService permisos,
        ConfiguracionDocumentosService documentos)
    {
        _context = context;
        _auditoria = auditoria;
        _permisos = permisos;
        _documentos = documentos;
    }

    private static bool EsInterna(Domain.Entities.Empresa? e) =>
        e != null && (string.Equals(e.Tipo, "interna", StringComparison.OrdinalIgnoreCase)
                      || e.Nombre.Contains("granjamar", StringComparison.OrdinalIgnoreCase));

    private static bool EsResguardo(Domain.Entities.Empresa? e) =>
        e != null && string.Equals(e.Tipo, "resguardo", StringComparison.OrdinalIgnoreCase);

    private async Task<TipoMovimiento> TipoMovimientoAsync(string nombre)
    {
        var tipo = await _context.TiposMovimiento.FirstOrDefaultAsync(t => t.Nombre == nombre);
        if (tipo != null) return tipo;
        tipo = new TipoMovimiento { Nombre = nombre };
        _context.TiposMovimiento.Add(tipo);
        await _context.SaveChangesAsync();
        return tipo;
    }

    private static string? Texto(string? s, int max)
    {
        var t = s?.Trim();
        if (string.IsNullOrEmpty(t)) return null;
        return t.Length > max ? t[..max] : t;
    }

    private static string? Almacenaje(string? s)
    {
        var t = (s ?? "").Trim().ToLowerInvariant();
        if (t.StartsWith("cong")) return "Congelado";
        if (t.StartsWith("seco")) return "Secos";
        return null;
    }

    // Descripción del producto como va en el formato: especie, talla y marca.
    private static string Descripcion(Producto? p, string codigo)
    {
        if (p == null) return codigo;
        if (!string.IsNullOrWhiteSpace(p.Nombre)) return p.Nombre.Length > 200 ? p.Nombre[..200] : p.Nombre;
        var partes = new[] { p.Especie?.Nombre, p.Talla?.Descripcion, p.Marca?.Nombre }
            .Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => x!.Trim());
        var texto = string.Join(" ", partes);
        if (string.IsNullOrEmpty(texto)) texto = codigo;
        return texto.Length > 200 ? texto[..200] : texto;
    }

    // Los datos de la cita y del transporte, iguales para los tres tipos.
    private static string? ValidarEncabezado(CrearMovimientoResguardoDto dto)
    {
        if (dto.Detalles.Count == 0) return "Agrega al menos un producto";
        if (dto.Detalles.Count > 200) return "Son demasiados renglones para un solo movimiento";
        if (!string.IsNullOrWhiteSpace(dto.HoraCita) && !Regex.IsMatch(dto.HoraCita.Trim(), @"^([01]?\d|2[0-3]):[0-5]\d$"))
            return "La hora de la cita debe ir como HH:MM";
        foreach (var d in dto.Detalles)
        {
            if (d.Kilos <= 0) return "Los kilos de cada renglón deben ser mayores a 0";
            if (d.Kilos > KilosMaximos) return $"Los kilos de un renglón no pueden pasar de {KilosMaximos:N0}";
            if (d.CajasPorTarima < 0 || d.Tarimas < 0 || d.Cajas < 0) return "Las cajas y tarimas no pueden ser negativas";
            if (d.CajasPorTarima > KilosMaximos || d.Tarimas > KilosMaximos || d.Cajas > KilosMaximos) return "Revisa las cajas y tarimas: son demasiadas";
            if (d.PrecioKilo < 0) return "El precio no puede ser negativo";
        }
        return null;
    }

    private static MovimientoResguardo NuevoMovimiento(string tipo, uint idEmpresa, uint idHistorial, uint idDestino, CrearMovimientoResguardoDto dto) => new()
    {
        Tipo = tipo,
        IdEmpresa = idEmpresa,
        IdHistorialMovimiento = idHistorial,
        IdDireccionDestino = idDestino,
        FechaRequerida = dto.FechaRequerida?.Date,
        HoraCita = Texto(dto.HoraCita, 10),
        Autoriza = Texto(dto.Autoriza, 100),
        Compania = Texto(dto.Compania, 100),
        PlacasCaja = Texto(dto.PlacasCaja, 30),
        PlacasTracto = Texto(dto.PlacasTracto, 30),
        Chofer = Texto(dto.Chofer, 100),
        Transporte = Texto(dto.Transporte, 100),
        Factura = Texto(dto.Factura, 50),
        Observaciones = Texto(dto.Observaciones, 1000),
    };

    private async Task<Domain.Entities.Empresa?> EmpresaResguardoAsync(uint idEmpresa)
    {
        var empresa = await _context.Empresas.FirstOrDefaultAsync(e => e.Id == idEmpresa && e.Activo);
        return EsResguardo(empresa) ? empresa : null;
    }

    // ── Datos fijos del formato ──────────────────────────────────────────────────────────────────────────────────
    // GET api/resguardo/formato — cliente y quién autoriza (Admin → Documentos → Solicitud de citas).
    [RequierePermiso("inventario", "ver")]
    [HttpGet("formato")]
    public async Task<IActionResult> Formato()
    {
        var cfg = await _documentos.ObtenerAsync(ConfiguracionDocumentosService.CitasResguardo);
        return Ok(new { Cliente = cfg.GetValueOrDefault("Cliente"), Autoriza = cfg.GetValueOrDefault("Autoriza") });
    }

    // ── Salida: resguardo → Conpaq ──────────────────────────────────────────────────────────────────────────────
    // Cada renglón es un lote del resguardo; todo en una transacción con un solo registro interno. Además se registra
    // como entrada en Conpaq (Entradas), con el resguardo como origen.
    [HttpPost("{idEmpresa}/salida")]
    public async Task<IActionResult> CrearSalida(uint idEmpresa, [FromBody] CrearMovimientoResguardoDto dto)
    {
        if (!await _permisos.TienePermisoAsync(this.IdUsuarioActual(), "inventario", "editar")) return this.SinPermiso();
        var error = ValidarEncabezado(dto);
        if (error != null) return BadRequest(new { mensaje = error });
        var empresa = await EmpresaResguardoAsync(idEmpresa);
        if (empresa == null) return BadRequest(new { mensaje = "Esa empresa no es de resguardo" });

        var destino = await _context.Direcciones.Include(d => d.Empresa)
            .FirstOrDefaultAsync(d => d.Id == dto.IdDireccionDestino && d.Activo);
        if (destino == null || !EsInterna(destino.Empresa))
            return BadRequest(new { mensaje = "Elige la bodega de Conpaq a la que llega el producto" });

        var (origenes, errorOrigen) = await OrigenesAsync(dto, u => u.Direccion.IdEmpresa == idEmpresa, empresa.Nombre);
        if (errorOrigen != null) return BadRequest(new { mensaje = errorOrigen });

        await using var tx = await _context.Database.BeginTransactionAsync();
        var tipoSalida = await TipoMovimientoAsync("Salida de resguardo");
        var tipoEntrada = await TipoMovimientoAsync("Traspaso desde resguardo");
        var historial = new HistorialMovimiento { FechaRegistro = DateTime.UtcNow, IdUsuario = this.IdUsuarioActual() };
        _context.HistorialesMovimiento.Add(historial);
        await _context.SaveChangesAsync();

        var mov = NuevoMovimiento(Salida, idEmpresa, historial.Id, destino.Id, dto);
        await Trasladar(dto, origenes, destino.Id, historial.Id, tipoSalida.Id, tipoEntrada.Id, mov);

        var compra = new Compras
        {
            IdEmpresa = idEmpresa,
            IdHistorialMovimiento = historial.Id,
            UrlFactura = mov.Factura,
            Estado = "Completado"
        };
        _context.Compras.Add(compra);
        await _context.SaveChangesAsync();
        mov.IdCompra = compra.Id;
        _context.MovimientosResguardo.Add(mov);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("movimiento_resguardo", mov.Id.ToString(), "CREAR", null,
            await SnapshotAsync(mov), this.IdUsuarioActual());
        await tx.CommitAsync();
        return Ok(new { mov.Id, registro = historial.Id, idCompra = compra.Id });
    }

    // ── Entrada: Conpaq → resguardo ─────────────────────────────────────────────────────────────────────────────
    [HttpPost("{idEmpresa}/entrada")]
    public async Task<IActionResult> CrearEntrada(uint idEmpresa, [FromBody] CrearMovimientoResguardoDto dto)
    {
        if (!await _permisos.TienePermisoAsync(this.IdUsuarioActual(), "inventario", "editar")) return this.SinPermiso();
        var error = ValidarEncabezado(dto);
        if (error != null) return BadRequest(new { mensaje = error });
        var empresa = await EmpresaResguardoAsync(idEmpresa);
        if (empresa == null) return BadRequest(new { mensaje = "Esa empresa no es de resguardo" });

        var destino = await _context.Direcciones
            .FirstOrDefaultAsync(d => d.Id == dto.IdDireccionDestino && d.Activo && d.IdEmpresa == idEmpresa);
        if (destino == null) return BadRequest(new { mensaje = $"Elige la bodega de {empresa.Nombre} a la que llega el producto" });

        var (origenes, errorOrigen) = await OrigenesAsync(dto,
            u => u.Direccion.Empresa != null && (u.Direccion.Empresa.Tipo == "interna" || u.Direccion.Empresa.Nombre.Contains("granjamar")),
            "Conpaq");
        if (errorOrigen != null) return BadRequest(new { mensaje = errorOrigen });

        await using var tx = await _context.Database.BeginTransactionAsync();
        var tipoSalida = await TipoMovimientoAsync("Salida a resguardo");
        var tipoEntrada = await TipoMovimientoAsync("Traspaso a resguardo");
        var historial = new HistorialMovimiento { FechaRegistro = DateTime.UtcNow, IdUsuario = this.IdUsuarioActual() };
        _context.HistorialesMovimiento.Add(historial);
        await _context.SaveChangesAsync();

        var mov = NuevoMovimiento(Entrada, idEmpresa, historial.Id, destino.Id, dto);
        await Trasladar(dto, origenes, destino.Id, historial.Id, tipoSalida.Id, tipoEntrada.Id, mov);
        _context.MovimientosResguardo.Add(mov);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("movimiento_resguardo", mov.Id.ToString(), "CREAR", null,
            await SnapshotAsync(mov), this.IdUsuarioActual());
        await tx.CommitAsync();
        return Ok(new { mov.Id, registro = historial.Id });
    }

    // Los lotes de origen de cada renglón, validados: que existan, que sean del lado correcto y que alcancen los kilos
    // (sumando los renglones que repiten el mismo lote).
    private async Task<(Dictionary<uint, UbicacionProducto> Origenes, string? Error)> OrigenesAsync(
        CrearMovimientoResguardoDto dto, System.Linq.Expressions.Expression<Func<UbicacionProducto, bool>> lado, string nombreLado)
    {
        if (dto.Detalles.Any(d => d.IdUbicacionOrigen == null)) return (new(), "Elige el lote de cada renglón");
        var ids = dto.Detalles.Select(d => d.IdUbicacionOrigen!.Value).Distinct().ToList();
        var origenes = await _context.UbicacionesProducto
            .Include(u => u.Existencia).ThenInclude(e => e.Producto).ThenInclude(p => p.Especie)
            .Include(u => u.Existencia).ThenInclude(e => e.Producto).ThenInclude(p => p.Talla)
            .Include(u => u.Existencia).ThenInclude(e => e.Producto).ThenInclude(p => p.Marca)
            .Include(u => u.Direccion).ThenInclude(d => d.Empresa)
            .Where(u => ids.Contains(u.Id) && u.Existencia.Activo)
            .Where(lado)
            .ToDictionaryAsync(u => u.Id);
        foreach (var grupo in dto.Detalles.GroupBy(d => d.IdUbicacionOrigen!.Value))
        {
            if (!origenes.TryGetValue(grupo.Key, out var u))
                return (origenes, $"Uno de los lotes ya no está en {nombreLado}; recarga la página");
            var kilos = grupo.Sum(d => d.Kilos);
            if (kilos > u.CantidadKilos + 0.0005m)
                return (origenes, $"Del lote {u.Existencia.Lote} ({u.Existencia.CodigoProducto}) solo hay {u.CantidadKilos:0.###} kg en {nombreLado}");
        }
        return (origenes, null);
    }

    // Mueve los kilos de cada renglón de su bodega de origen a la de destino y deja sus movimientos y su renglón de cita.
    private async Task Trasladar(CrearMovimientoResguardoDto dto, Dictionary<uint, UbicacionProducto> origenes, uint idDestino,
        uint idHistorial, uint idTipoSalida, uint idTipoEntrada, MovimientoResguardo mov)
    {
        foreach (var d in dto.Detalles)
        {
            var origen = origenes[d.IdUbicacionOrigen!.Value];
            origen.CantidadKilos -= d.Kilos;
            var destinoUb = _context.UbicacionesProducto.Local
                    .FirstOrDefault(u => u.IdExistencia == origen.IdExistencia && u.IdDireccion == idDestino && u.IdDepartamento == null)
                ?? await _context.UbicacionesProducto
                    .FirstOrDefaultAsync(u => u.IdExistencia == origen.IdExistencia && u.IdDireccion == idDestino && u.IdDepartamento == null);
            if (destinoUb != null) destinoUb.CantidadKilos += d.Kilos;
            else
                _context.UbicacionesProducto.Add(new UbicacionProducto
                {
                    IdExistencia = origen.IdExistencia, IdDireccion = idDestino, CantidadKilos = d.Kilos
                });

            _context.DetallesMovimiento.Add(new DetalleMovimiento
            {
                IdExistencia = origen.IdExistencia, IdHistorial = idHistorial, Kilos = d.Kilos,
                IdTipoMovimiento = idTipoSalida, IdDireccion = origen.IdDireccion, IdDepartamento = origen.IdDepartamento
            });
            _context.DetallesMovimiento.Add(new DetalleMovimiento
            {
                IdExistencia = origen.IdExistencia, IdHistorial = idHistorial, Kilos = d.Kilos,
                IdTipoMovimiento = idTipoEntrada, IdDireccion = idDestino
            });

            var ex = origen.Existencia;
            mov.Detalles.Add(new MovimientoResguardoDetalle
            {
                IdExistencia = ex.Id,
                IdDireccionOrigen = origen.IdDireccion,
                CodigoProducto = ex.CodigoProducto,
                Descripcion = Descripcion(ex.Producto, ex.CodigoProducto),
                Lote = ex.Lote,
                CajasPorTarima = d.CajasPorTarima,
                Tarimas = d.Tarimas,
                Cajas = d.Cajas,
                Kilos = d.Kilos,
                Almacenaje = Almacenaje(d.Almacenaje),
            });
        }
        await _context.SaveChangesAsync();
    }

    // GET api/resguardo/vendedores — a quién se le puede comprar. La que deja de ser vendedor sigue en la lista (con
    // EsVendedor en falso) si tiene compras, para que su historial no se pierda de vista.
    [RequierePermiso("inventario", "ver", "compras/ver", "compras/crear")]
    [HttpGet("vendedores")]
    public async Task<IActionResult> Vendedores() =>
        Ok(await _context.Empresas.AsNoTracking()
            .Where(e => e.Activo && (e.EsVendedor
                || _context.MovimientosResguardo.Any(m => m.IdEmpresa == e.Id && m.Tipo == Compra)))
            .OrderBy(e => e.Nombre)
            .Select(e => new { e.Id, e.Nombre, e.Tipo, e.EsVendedor })
            .ToListAsync());

    // ── Compra: producto que se le compra a un vendedor; entra directo a Conpaq ─────────────────────────────────
    [HttpPost("{idEmpresa}/compra")]
    public async Task<IActionResult> CrearCompra(uint idEmpresa, [FromBody] CrearMovimientoResguardoDto dto)
    {
        if (!await _permisos.TienePermisoAsync(this.IdUsuarioActual(), "compras", "crear")) return this.SinPermiso();
        var error = ValidarEncabezado(dto);
        if (error != null) return BadRequest(new { mensaje = error });
        if (!await _context.Empresas.AnyAsync(e => e.Id == idEmpresa && e.Activo && e.EsVendedor))
            return BadRequest(new { mensaje = "Esa empresa no está marcada como vendedor. Márcala en Admin → Empresas para poder comprarle" });
        var destino = await _context.Direcciones.Include(d => d.Empresa)
            .FirstOrDefaultAsync(d => d.Id == dto.IdDireccionDestino && d.Activo);
        if (destino == null || !EsInterna(destino.Empresa))
            return BadRequest(new { mensaje = "Elige la bodega de Conpaq a la que llega la compra" });

        var codigos = dto.Detalles.Select(d => (d.CodigoProducto ?? "").Trim()).Distinct().ToList();
        var productos = await _context.Productos
            .Include(p => p.Especie).Include(p => p.Talla).Include(p => p.Marca)
            .Where(p => codigos.Contains(p.Codigo)).ToDictionaryAsync(p => p.Codigo);
        foreach (var d in dto.Detalles)
        {
            var codigo = (d.CodigoProducto ?? "").Trim();
            if (codigo.Length == 0) return BadRequest(new { mensaje = "Elige el producto de cada renglón" });
            if (!productos.ContainsKey(codigo)) return BadRequest(new { mensaje = $"No existe el producto {codigo}" });
            if (string.IsNullOrWhiteSpace(d.Lote)) return BadRequest(new { mensaje = $"Escribe el lote de {codigo}" });
        }

        var tipoCompra = await _context.TiposMovimiento.FirstOrDefaultAsync(t => t.Nombre.ToLower().Contains("compra"));
        if (tipoCompra == null) return BadRequest(new { mensaje = "No existe tipo de movimiento 'Compra'" });

        await using var tx = await _context.Database.BeginTransactionAsync();
        var historial = new HistorialMovimiento { FechaRegistro = DateTime.UtcNow, IdUsuario = this.IdUsuarioActual() };
        _context.HistorialesMovimiento.Add(historial);
        await _context.SaveChangesAsync();

        var mov = NuevoMovimiento(Compra, idEmpresa, historial.Id, destino.Id, dto);
        foreach (var d in dto.Detalles)
        {
            var codigo = d.CodigoProducto!.Trim();
            var existencia = new Existencia
            {
                Lote = d.Lote!.Trim(),
                CodigoProducto = codigo,
                Costo = d.PrecioKilo,
                Caducidad = d.Caducidad?.Date
            };
            _context.Existencias.Add(existencia);
            await _context.SaveChangesAsync();
            _context.DetallesMovimiento.Add(new DetalleMovimiento
            {
                IdHistorial = historial.Id, IdExistencia = existencia.Id, Kilos = d.Kilos,
                IdTipoMovimiento = tipoCompra.Id, IdDireccion = destino.Id
            });
            _context.UbicacionesProducto.Add(new UbicacionProducto
            {
                IdExistencia = existencia.Id, IdDireccion = destino.Id, CantidadKilos = d.Kilos
            });
            mov.Detalles.Add(new MovimientoResguardoDetalle
            {
                IdExistencia = existencia.Id,
                CodigoProducto = codigo,
                Descripcion = Descripcion(productos[codigo], codigo),
                Lote = existencia.Lote,
                CajasPorTarima = d.CajasPorTarima,
                Tarimas = d.Tarimas,
                Cajas = d.Cajas,
                Kilos = d.Kilos,
                Almacenaje = Almacenaje(d.Almacenaje),
                PrecioKilo = d.PrecioKilo,
            });
        }

        var compra = new Compras
        {
            IdEmpresa = idEmpresa,
            IdHistorialMovimiento = historial.Id,
            UrlFactura = mov.Factura,
            // Como todas las entradas: el producto ya está en la bodega.
            Estado = "Completado"
        };
        _context.Compras.Add(compra);
        await _context.SaveChangesAsync();
        mov.IdCompra = compra.Id;
        _context.MovimientosResguardo.Add(mov);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("movimiento_resguardo", mov.Id.ToString(), "CREAR", null,
            await SnapshotAsync(mov), this.IdUsuarioActual());
        await tx.CommitAsync();
        return Ok(new { mov.Id, registro = historial.Id, idCompra = compra.Id });
    }

    // ── Cancelar ──────────────────────────────────────────────────────────────────────────────────────────────────
    // Salida y Entrada: los kilos regresan a la bodega de donde salieron (si siguen en la de destino).
    // Compra: sus lotes salen de Conpaq (si no se han usado) y su entrada se cancela.
    [HttpPost("movimientos/{id}/cancelar")]
    public async Task<IActionResult> Cancelar(uint id)
    {
        var mov = await _context.MovimientosResguardo
            .Include(m => m.Detalles)
            .Include(m => m.Compra)
            .FirstOrDefaultAsync(m => m.Id == id);
        if (mov == null) return NotFound();
        var permiso = mov.Tipo == Compra ? ("compras", "eliminar") : ("inventario", "editar");
        if (!await _permisos.TienePermisoAsync(this.IdUsuarioActual(), permiso.Item1, permiso.Item2)) return this.SinPermiso();
        if (!mov.Activo) return BadRequest(new { mensaje = "Ese movimiento ya estaba cancelado" });

        var detallesMov = await _context.DetallesMovimiento.Where(d => d.IdHistorial == mov.IdHistorialMovimiento).ToListAsync();
        var antes = await SnapshotAsync(mov);

        // Validar todo antes de tocar nada: los kilos tienen que seguir en la bodega de destino.
        foreach (var grupo in mov.Detalles.GroupBy(d => d.IdExistencia))
        {
            var ub = await _context.UbicacionesProducto.FirstOrDefaultAsync(u =>
                u.IdExistencia == grupo.Key && u.IdDireccion == mov.IdDireccionDestino && u.IdDepartamento == null);
            var kilos = grupo.Sum(d => d.Kilos);
            var lote = grupo.First().Lote;
            if ((ub?.CantidadKilos ?? 0) + 0.0005m < kilos)
                return BadRequest(new { mensaje = mov.Tipo == Compra
                    ? $"Del lote {lote} ya se movieron kilos (venta, embarque, producción…): primero cancela esos movimientos."
                    : $"Del lote {lote} ya no están todos esos kilos en la bodega que los recibió (salieron después en otro movimiento): primero cancela ese movimiento." });
            if (mov.Tipo == Compra)
            {
                var propio = detallesMov.FirstOrDefault(d => d.IdExistencia == grupo.Key);
                if (await LotesEnUso.LoteEnUsoAsync(_context, grupo.Key, propio?.Id ?? 0))
                    return BadRequest(new { mensaje = $"El lote {lote} ya se usó (ventas, embarques, producción…): primero cancela esos movimientos." });
            }
        }

        await using var tx = await _context.Database.BeginTransactionAsync();
        foreach (var d in mov.Detalles)
        {
            var destino = await _context.UbicacionesProducto.FirstAsync(u =>
                u.IdExistencia == d.IdExistencia && u.IdDireccion == mov.IdDireccionDestino && u.IdDepartamento == null);
            destino.CantidadKilos -= d.Kilos;
            if (mov.Tipo == Compra) continue;
            var origen = _context.UbicacionesProducto.Local
                    .FirstOrDefault(u => u.IdExistencia == d.IdExistencia && u.IdDireccion == d.IdDireccionOrigen && u.IdDepartamento == null)
                ?? await _context.UbicacionesProducto
                    .FirstOrDefaultAsync(u => u.IdExistencia == d.IdExistencia && u.IdDireccion == d.IdDireccionOrigen && u.IdDepartamento == null);
            if (origen != null) origen.CantidadKilos += d.Kilos;
            else
                _context.UbicacionesProducto.Add(new UbicacionProducto
                {
                    IdExistencia = d.IdExistencia, IdDireccion = d.IdDireccionOrigen!.Value, CantidadKilos = d.Kilos
                });
        }

        if (mov.Tipo == Compra)
        {
            // Igual que cancelar una entrada: sus lotes quedan dados de baja y sus movimientos se conservan.
            foreach (var idEx in mov.Detalles.Select(d => d.IdExistencia).Distinct())
            {
                var ex = await _context.Existencias.FindAsync(idEx);
                if (ex != null) ex.Activo = false;
            }
        }
        else
        {
            // El traslado se deshace por completo: sus movimientos dejan de contar en los historiales.
            _context.DetallesMovimiento.RemoveRange(detallesMov);
        }
        if (mov.Compra != null) mov.Compra.Activo = false;
        mov.Activo = false;
        mov.FechaCancelacion = DateTime.UtcNow;
        mov.IdUsuarioCancelacion = this.IdUsuarioActual();
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("movimiento_resguardo", mov.Id.ToString(), "ELIMINAR", antes, null, this.IdUsuarioActual());
        await tx.CommitAsync();
        return NoContent();
    }

    private async Task<object> SnapshotAsync(MovimientoResguardo m)
    {
        var empresa = await _context.Empresas.FindAsync(m.IdEmpresa);
        return new
        {
            m.Tipo,
            Empresa = empresa?.Nombre,
            Bodega = await AuditoriaDetalles.BodegaAsync(_context, m.IdDireccionDestino),
            FechaRequerida = m.FechaRequerida?.ToString("yyyy-MM-dd"),
            m.HoraCita, m.Autoriza, m.Compania, m.PlacasCaja, m.PlacasTracto, m.Chofer, m.Transporte, m.Factura, m.Observaciones,
            Registro = m.IdHistorialMovimiento,
            Detalles = m.Detalles.Select(d => new
            {
                Producto = d.CodigoProducto, d.Descripcion, d.Lote, d.CajasPorTarima, d.Tarimas, d.Cajas, d.Kilos, d.Almacenaje, d.PrecioKilo
            }).ToList()
        };
    }

    // ── Bitácora ─────────────────────────────────────────────────────────────────────────────────────────────────
    // GET api/resguardo/5/bitacora?desde=2026-12-01&hasta=2026-12-31&tipo=Salida — del más reciente al más viejo.
    // También trae los traslados que se hicieron antes de que existiera la bitácora (sin datos de cita; "legado").
    [RequierePermiso("inventario", "ver")]
    [HttpGet("{idEmpresa}/bitacora")]
    public async Task<IActionResult> Bitacora(uint idEmpresa, [FromQuery] DateTime? desde, [FromQuery] DateTime? hasta, [FromQuery] string? tipo)
    {
        var empresa = await _context.Empresas.FindAsync(idEmpresa);
        if (empresa == null) return NotFound();
        DateTime? desdeUtc = desde == null ? null : ZonaHoraria.InicioDelDiaUtc(desde.Value);
        DateTime? hastaUtc = hasta == null ? null : ZonaHoraria.InicioDelDiaUtc(hasta.Value.Date.AddDays(1));

        var q = _context.MovimientosResguardo.AsNoTracking()
            .Include(m => m.HistorialMovimiento).ThenInclude(h => h.Usuario)
            .Include(m => m.DireccionDestino)
            .Include(m => m.Detalles).ThenInclude(d => d.DireccionOrigen)
            .Include(m => m.Detalles).ThenInclude(d => d.Existencia)
            .Where(m => m.IdEmpresa == idEmpresa);
        if (desdeUtc != null) q = q.Where(m => m.HistorialMovimiento.FechaRegistro >= desdeUtc);
        if (hastaUtc != null) q = q.Where(m => m.HistorialMovimiento.FechaRegistro < hastaUtc);
        if (!string.IsNullOrWhiteSpace(tipo)) q = q.Where(m => m.Tipo == tipo);
        var movs = await q.ToListAsync();
        var idsCancelo = movs.Where(m => m.IdUsuarioCancelacion != null).Select(m => m.IdUsuarioCancelacion!.Value).Distinct().ToList();
        var cancelo = await _context.Usuarios.Where(u => idsCancelo.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.Nombre);

        var filas = movs.Select(m => new FilaBitacora(
            m.Id, m.IdHistorialMovimiento, m.Tipo, m.HistorialMovimiento.FechaRegistro, m.HistorialMovimiento.Usuario?.Nombre,
            m.FechaRequerida?.ToString("yyyy-MM-dd"), m.HoraCita, m.Autoriza, m.Compania, m.PlacasCaja, m.PlacasTracto, m.Chofer,
            m.Transporte, m.Factura, m.Observaciones, m.Activo, m.FechaCancelacion,
            m.IdUsuarioCancelacion != null ? cancelo.GetValueOrDefault(m.IdUsuarioCancelacion.Value) : null,
            m.DireccionDestino?.DireccionTexto, m.IdCompra, false,
            m.Detalles.OrderBy(d => d.Id).Select(d => new FilaBitacoraDetalle(
                d.CodigoProducto, d.Descripcion, d.Lote, d.Existencia?.Caducidad, d.CajasPorTarima, d.Tarimas, d.Cajas, d.Kilos,
                d.Almacenaje, d.PrecioKilo, d.DireccionOrigen?.DireccionTexto)).ToList())).ToList();

        // Traslados anteriores a la bitácora: sus movimientos de resguardo sin registro de cita.
        if (string.IsNullOrWhiteSpace(tipo) || tipo == Salida || tipo == Entrada)
            filas.AddRange(await LegadoAsync(idEmpresa, desdeUtc, hastaUtc, tipo));

        return Ok(new
        {
            Empresa = empresa.Nombre,
            empresa.Tipo,
            empresa.EsVendedor,
            Movimientos = filas.OrderByDescending(f => f.FechaRegistro).ThenByDescending(f => f.Registro).ToList()
        });
    }

    private async Task<List<FilaBitacora>> LegadoAsync(uint idEmpresa, DateTime? desdeUtc, DateTime? hastaUtc, string? tipo)
    {
        var conBitacora = _context.MovimientosResguardo.Select(m => m.IdHistorialMovimiento);
        var nombres = new[] { "Salida de resguardo", "Traspaso desde resguardo", "Salida a resguardo", "Traspaso a resguardo" };
        var q = _context.DetallesMovimiento.AsNoTracking()
            .Include(d => d.TipoMovimiento)
            .Include(d => d.Direccion)
            .Include(d => d.HistorialMovimiento).ThenInclude(h => h.Usuario)
            .Include(d => d.Existencia!).ThenInclude(e => e.Producto).ThenInclude(p => p.Especie)
            .Include(d => d.Existencia!).ThenInclude(e => e.Producto).ThenInclude(p => p.Talla)
            .Include(d => d.Existencia!).ThenInclude(e => e.Producto).ThenInclude(p => p.Marca)
            .Include(d => d.Existencia!).ThenInclude(e => e.Producto).ThenInclude(p => p.PesoCaja)
            .Where(d => nombres.Contains(d.TipoMovimiento.Nombre) && d.IdExistencia != null
                && !conBitacora.Contains(d.IdHistorial)
                && _context.DetallesMovimiento.Any(x => x.IdHistorial == d.IdHistorial && x.Direccion != null && x.Direccion.IdEmpresa == idEmpresa
                    && nombres.Contains(x.TipoMovimiento.Nombre)));
        if (desdeUtc != null) q = q.Where(d => d.HistorialMovimiento.FechaRegistro >= desdeUtc);
        if (hastaUtc != null) q = q.Where(d => d.HistorialMovimiento.FechaRegistro < hastaUtc);
        var detalles = await q.ToListAsync();

        var filas = new List<FilaBitacora>();
        foreach (var g in detalles.GroupBy(d => d.IdHistorial))
        {
            var esSalida = g.Any(d => d.TipoMovimiento.Nombre == "Salida de resguardo");
            var tipoFila = esSalida ? Salida : Entrada;
            if (!string.IsNullOrWhiteSpace(tipo) && tipo != tipoFila) continue;
            var salidas = g.Where(d => d.TipoMovimiento.Nombre.StartsWith("Salida")).ToList();
            var llegada = g.FirstOrDefault(d => d.TipoMovimiento.Nombre.StartsWith("Traspaso"));
            var h = g.First().HistorialMovimiento;
            filas.Add(new FilaBitacora(
                null, g.Key, tipoFila, h.FechaRegistro, h.Usuario?.Nombre, null, null, null, null, null, null, null, null, null, null,
                true, null, null, llegada?.Direccion?.DireccionTexto, null, true,
                salidas.Select(d =>
                {
                    var p = d.Existencia!.Producto;
                    var peso = p?.PesoCaja?.Peso ?? 0;
                    return new FilaBitacoraDetalle(d.Existencia.CodigoProducto, Descripcion(p, d.Existencia.CodigoProducto), d.Existencia.Lote,
                        d.Existencia.Caducidad, null, null, peso > 0 ? Math.Round(d.Kilos / peso, 2) : null, d.Kilos, null, null,
                        d.Direccion?.DireccionTexto);
                }).ToList()));
        }
        return filas;
    }

    public record FilaBitacoraDetalle(string CodigoProducto, string? Descripcion, string Lote, DateTime? Caducidad,
        decimal? CajasPorTarima, decimal? Tarimas, decimal? Cajas, decimal Kilos, string? Almacenaje, decimal? PrecioKilo,
        string? BodegaOrigen);

    public record FilaBitacora(uint? Id, uint Registro, string Tipo, DateTime FechaRegistro, string? Usuario,
        string? FechaRequerida, string? HoraCita, string? Autoriza, string? Compania, string? PlacasCaja, string? PlacasTracto,
        string? Chofer, string? Transporte, string? Factura, string? Observaciones, bool Activo, DateTime? FechaCancelacion,
        string? CanceladoPor, string? BodegaDestino, uint? IdCompra, bool Legado, List<FilaBitacoraDetalle> Detalles);
}
