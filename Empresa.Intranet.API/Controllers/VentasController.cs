using Empresa.Intranet.API.Servicios;
using Empresa.Intranet.API.Filtros;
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
public class VentasController : ControllerBase
{
    private readonly AppDbContext _context;
    private readonly AuditoriaService _auditoria;
    private readonly PermisoService _permisoService;
    private readonly PedidosConsignacionService _pedidos;
    private readonly IConfiguration _config;
    public VentasController(AppDbContext context, AuditoriaService auditoria, PermisoService permisoService,
        PedidosConsignacionService pedidos, IConfiguration config)
    {
        _pedidos = pedidos;
        _config = config;
        _context = context;
        _auditoria = auditoria;
        _permisoService = permisoService;
    }

    // Convierte los DetalleMovimiento (que solo guardan IdExistencia) en algo legible para
    // la auditoría: código de producto, descripción y kilos — nada de ids sueltos.
    private Task<List<object>> ResolverDetalles(IEnumerable<DetalleMovimiento> detalles) =>
        Empresa.Intranet.API.Servicios.AuditoriaDetalles.LineasAsync(_context, detalles);

    // Snapshot legible de una venta para la auditoría: resuelve cliente/forma de pago/lugar de
    // entrega/estado de recolección a su nombre en vez de dejar el id suelto.
    private async Task<object> SnapshotVenta(Venta venta, List<object>? detalles)
    {
        var cliente = venta.IdCliente != null ? await _context.Clientes.FindAsync(venta.IdCliente) : null;
        var formaPago = venta.IdFormaPago != null ? await _context.FormasPago.FindAsync(venta.IdFormaPago) : null;
        var lugarEntrega = venta.IdLugarEntrega != null ? await _context.LugaresEntrega.FindAsync(venta.IdLugarEntrega) : null;
        var estadoRecoleccion = venta.IdEstadoRecoleccion != null
            ? await _context.EstadosRecoleccion.FindAsync(venta.IdEstadoRecoleccion) : null;

        return new
        {
            Cliente = cliente?.Nombre ?? venta.NombreCliente,
            FormaPago = formaPago?.Nombre,
            LugarEntrega = lugarEntrega?.Nombre,
            EstadoRecoleccion = estadoRecoleccion?.Descripcion,
            venta.Total,
            venta.EfectivoRecibido,
            venta.Estado,
            FechaEntrega = venta.FechaEntrega?.ToString("yyyy-MM-dd HH:mm"),
            Detalles = detalles
        };
    }

    // GET api/ventas — [desde/hasta] filtran por fecha (para el corte de caja); [idUsuario]
    // filtra al cajero que la registró (también para el corte de caja, "su caja").
    [RequierePermiso("ventas","ver","ventas/corte")]
    [HttpGet]
    public async Task<IActionResult> GetTodos(
        [FromQuery] DateTime? desde, [FromQuery] DateTime? hasta, [FromQuery] uint? idUsuario)
    {
        // Los días son de Ensenada; la base guarda UTC (ver ZonaHoraria).
        DateTime? desdeUtc = desde == null ? null : ZonaHoraria.InicioDelDiaUtc(desde.Value);
        DateTime? hastaUtc = hasta == null ? null : ZonaHoraria.InicioDelDiaUtc(hasta.Value.Date.AddDays(1));
        // Con solo el permiso de corte de caja (sin "ver ventas") únicamente se ve la propia caja.
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "ver"))
            idUsuario = this.IdUsuarioActual();

        var misLocaciones = (await LocacionesUsuarioAsync()).Select(d => d.Id).ToList();

        return Ok(await _context.Ventas
            .Include(v => v.Cliente)
            .Include(v => v.FormaPago)
            .Include(v => v.LugarEntrega)
            .Include(v => v.EstadoRecoleccion)
            .Include(v => v.HistorialMovimiento).ThenInclude(h => h!.Usuario)
            .Where(v => v.Activo
                     && (desdeUtc == null || v.HistorialMovimiento!.FechaRegistro >= desdeUtc)
                     && (hastaUtc == null || v.HistorialMovimiento!.FechaRegistro < hastaUtc)
                     && (idUsuario == null || v.HistorialMovimiento!.IdUsuario == idUsuario)
                     && (misLocaciones.Count == 0 || (v.IdDireccion != null && misLocaciones.Contains(v.IdDireccion.Value))))
            .Select(v => new VentaDto
            {
                Id = v.Id,
                Cliente = v.Cliente != null ? v.Cliente.Nombre : (v.NombreCliente ?? "Público en general"),
                FormaPago = v.FormaPago != null ? v.FormaPago.Nombre : null,
                LugarEntrega = v.LugarEntrega != null ? v.LugarEntrega.Nombre : null,
                EstadoRecoleccion = v.EstadoRecoleccion != null ? v.EstadoRecoleccion.Descripcion : null,
                FechaRegistro = v.HistorialMovimiento!.FechaRegistro,
                Usuario = v.HistorialMovimiento.Usuario.Nombre,
                Total = v.Total,
                EfectivoRecibido = v.EfectivoRecibido,
                Estado = v.Estado,
                Pagado = v.Pagos.Where(p => p.Activo).Sum(p => (decimal?)p.Monto) ?? 0,
                Saldo = v.Total - (v.Pagos.Where(p => p.Activo).Sum(p => (decimal?)p.Monto) ?? 0),
                Locacion = v.Direccion != null ? v.Direccion.DireccionTexto : null,
                FechaEntrega = v.FechaEntrega
            })
            .ToListAsync());
    }

    [RequierePermiso("ventas","ver")]
    [HttpGet("{id}")]
    public async Task<IActionResult> GetPorId(uint id)
    {
        var v = await _context.Ventas
            .Include(v => v.Cliente)
            .Include(v => v.FormaPago)
            .Include(v => v.LugarEntrega)
            .Include(v => v.EstadoRecoleccion)
            .Include(v => v.HistorialMovimiento).ThenInclude(h => h!.Usuario)
            .Include(v => v.HistorialMovimiento!.DetallesMovimiento)
            .FirstOrDefaultAsync(v => v.Id == id && v.Activo);

        if (v == null || !await EsDeMisLocacionesAsync(v.IdDireccion)) return NotFound();

        var lineas = await LineasVenta(v);
        var pagos = await _context.PagosVenta.Include(p => p.Usuario)
            .Where(p => p.IdVenta == id && p.Activo).OrderBy(p => p.Fecha).ToListAsync();
        var pagado = pagos.Sum(p => p.Monto);

        return Ok(new
        {
            v.Id,
            v.IdCliente,
            Cliente = v.Cliente?.Nombre ?? v.NombreCliente ?? "Público en general",
            CorreoCliente = v.Cliente?.Correo,
            FormaPago = v.FormaPago?.Nombre,
            LugarEntrega = v.LugarEntrega?.Nombre,
            EstadoRecoleccion = v.EstadoRecoleccion?.Descripcion,
            v.HistorialMovimiento!.FechaRegistro,
            Usuario = v.HistorialMovimiento.Usuario.Nombre,
            v.Total,
            v.Descuento,
            v.EfectivoRecibido,
            v.Estado,
            v.FechaEntrega,
            v.IdDireccion,
            // Tipo de cambio con que se cobró una venta de contado en dólares (para corregirla con el mismo).
            TipoCambio = pagos.FirstOrDefault(p => p.DeContado)?.TipoCambio,
            Pagado = pagado,
            Saldo = v.Total - pagado,
            Pagos = pagos.Select(PagoResumen),
            Detalles = lineas
        });
    }

    // Cada renglón con su producto, descripción y lote (no solo el id de la existencia), para poder ver qué se vendió.
    private async Task<List<object>> LineasVenta(Venta v)
    {
        var lineas = new List<object>();
        foreach (var d in v.HistorialMovimiento!.DetallesMovimiento.OrderBy(d => d.Id))
        {
            var l = await AuditoriaDetalles.LineaAsync(_context, d);
            lineas.Add(new
            {
                d.Id,
                d.IdExistencia,
                // Bodega de la que salió el renglón: al corregir la venta, la pantalla devuelve estos kilos ahí.
                d.IdDireccion,
                d.IdDepartamento,
                Producto = l.GetValueOrDefault("Producto"),
                Descripcion = l.GetValueOrDefault("Descripcion"),
                Lote = l.GetValueOrDefault("Lote"),
                d.Kilos,
                d.Saldo,
                // El precio con el que se vendió (queda fijo aunque después cambie el del producto) y su importe.
                d.PrecioKilo,
                Importe = d.PrecioKilo != null ? Math.Round(d.Kilos * d.PrecioKilo.Value, 2) : (decimal?)null
            });
        }
        return lineas;
    }

    // GET api/ventas/5/nota-documento — lo que lleva la Nota de venta (PDF tamaño carta): la venta con sus renglones, los
    // datos del cliente (RFC, domicilio y teléfono, si tiene ficha) y los datos de la empresa que se capturan en
    // Admin → Documentos.
    [RequierePermiso("ventas","ver")]
    [HttpGet("{id}/nota-documento")]
    public async Task<IActionResult> GetNotaDocumento(uint id, [FromServices] ConfiguracionDocumentosService documentos)
    {
        var v = await _context.Ventas
            .Include(v => v.Cliente)
            .Include(v => v.FormaPago)
            .Include(v => v.LugarEntrega)
            .Include(v => v.HistorialMovimiento).ThenInclude(h => h!.Usuario)
            .Include(v => v.HistorialMovimiento!.DetallesMovimiento)
            .AsSplitQuery()
            .FirstOrDefaultAsync(v => v.Id == id && v.Activo);
        if (v == null || !await EsDeMisLocacionesAsync(v.IdDireccion)) return NotFound(new { mensaje = "La venta no existe o fue cancelada" });

        static string? Texto(string? t) => string.IsNullOrWhiteSpace(t) ? null : t.Trim();
        var c = v.Cliente;
        var ciudad = c == null ? null : Texto(string.Join(", ", new[] { Texto(c.Municipio), Texto(c.Estado) }.Where(x => x != null)));
        var domicilio = c == null ? null : Texto(string.Join(", ", new[]
        {
            Texto(c.Calle), Texto(c.Colonia) is { } col ? $"Col. {col}" : null, ciudad,
            Texto(c.CodigoPostal) is { } cp ? $"C.P. {cp}" : null
        }.Where(x => x != null)));

        return Ok(new
        {
            v.Id,
            v.HistorialMovimiento!.FechaRegistro,
            Usuario = v.HistorialMovimiento.Usuario.Nombre,
            Cliente = new
            {
                Nombre = c?.Nombre ?? v.NombreCliente ?? "Público en general",
                Rfc = Texto(c?.Rfc),
                Telefono = Texto(c?.Telefono),
                Domicilio = domicilio
            },
            FormaPago = v.FormaPago?.Nombre,
            LugarEntrega = v.LugarEntrega?.Nombre,
            v.Total,
            v.Descuento,
            v.EfectivoRecibido,
            Detalles = await LineasVenta(v),
            Configuracion = await documentos.ObtenerAsync(ConfiguracionDocumentosService.NotaVenta)
        });
    }

    public class EnviarNotaDto
    {
        // La misma nota de venta PDF que se descarga en Ventas, generada por la pantalla, en base64.
        public string? PdfBase64 { get; set; }
    }

    // POST api/ventas/5/enviar-nota — manda la nota de venta (PDF) al correo del cliente de la venta. El destinatario
    // siempre sale de la ficha del cliente (no de la petición). Si el envío falla, la venta no se toca.
    // "ver" también lo tiene quien puede crear o editar ventas (el cajero que la cierra).
    [RequierePermiso("ventas","ver")]
    [HttpPost("{id}/enviar-nota")]
    [RequestSizeLimit(16_000_000)]
    public async Task<IActionResult> EnviarNota(uint id, [FromBody] EnviarNotaDto dto,
        [FromServices] CorreoService correo, [FromServices] ConfiguracionDocumentosService documentos)
    {
        var v = await _context.Ventas
            .Include(v => v.Cliente)
            .Include(v => v.HistorialMovimiento)
            .FirstOrDefaultAsync(v => v.Id == id && v.Activo);
        if (v == null || !await EsDeMisLocacionesAsync(v.IdDireccion)) return NotFound(new { mensaje = "La venta no existe o fue cancelada" });
        var para = v.Cliente?.Correo?.Trim();
        if (string.IsNullOrEmpty(para))
            return BadRequest(new { mensaje = "El cliente de esta venta no tiene correo registrado" });
        if (!correo.Configurado)
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new
            {
                mensaje = "El envío de correos no está configurado. Captura la cuenta en la sección \"Correo\" de appsettings.json de la API."
            });

        byte[] pdf;
        try { pdf = Convert.FromBase64String(dto.PdfBase64 ?? ""); }
        catch (FormatException) { return BadRequest(new { mensaje = "La nota de venta no llegó completa" }); }
        if (pdf.Length < 5 || pdf.Length > 10_000_000 || System.Text.Encoding.ASCII.GetString(pdf, 0, 5) != "%PDF-")
            return BadRequest(new { mensaje = "La nota de venta no llegó completa" });

        var empresa = (await documentos.ObtenerAsync(ConfiguracionDocumentosService.NotaVenta))
            .GetValueOrDefault("RazonSocial");
        if (string.IsNullOrWhiteSpace(empresa)) empresa = "Granjamar";
        var folio = v.Id.ToString().PadLeft(6, '0');
        var fecha = TimeZoneInfo.ConvertTimeFromUtc(
            DateTime.SpecifyKind(v.HistorialMovimiento!.FechaRegistro, DateTimeKind.Utc), ZonaHoraria.Zona);
        var mx = System.Globalization.CultureInfo.GetCultureInfo("es-MX");
        static string H(string? t) => System.Net.WebUtility.HtmlEncode(t ?? "");
        var cuerpo = $@"<div style=""font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222"">
<p>Estimado(a) {H(v.Cliente!.Nombre)}:</p>
<p>Le enviamos adjunta su <b>nota de venta {folio}</b> del {fecha.ToString("d 'de' MMMM 'de' yyyy", mx)} por un total de <b>{v.Total.ToString("C2", mx)}</b>.</p>
<p>Gracias por su compra.</p>
<p style=""color:#555"">{H(empresa)}</p>
</div>";

        try
        {
            await correo.EnviarAsync(para, $"Nota de venta {folio} - {empresa}", cuerpo,
                new[] { new CorreoService.Adjunto($"Nota de venta {folio}.pdf", pdf, "application/pdf") },
                HttpContext.RequestAborted);
        }
        catch (InvalidOperationException ex)
        {
            return StatusCode(StatusCodes.Status502BadGateway, new { mensaje = $"No se pudo enviar el correo: {ex.Message}" });
        }

        await _auditoria.RegistrarAsync("ventas", id.ToString(), "ENVIAR_NOTA", null,
            new { Para = para, Folio = folio }, this.IdUsuarioActual());
        return Ok(new { para });
    }

    // ── Cobros (corte de caja) ───────────────────────────────────────────────────────────────────────────────────

    // Formas en que se puede cobrar. Crédito y Pendiente no son cobros: la venta queda con saldo hasta que se registre
    // su pago o abono.
    private static readonly System.Globalization.CultureInfo Mx = System.Globalization.CultureInfo.GetCultureInfo("es-MX");

    public static readonly string[] FormasCobro = { "Efectivo", "Cheque", "Tarjeta Credito", "Tarjeta Debito", "SPEI", "Dolares" };

    private static string Normalizar(string? texto)
    {
        var t = (texto ?? "").Trim().ToLowerInvariant().Normalize(System.Text.NormalizationForm.FormD);
        return new string(t.Where(c => System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c)
            != System.Globalization.UnicodeCategory.NonSpacingMark).ToArray());
    }

    private static bool EsDeContado(string? formaPago)
    {
        var n = Normalizar(formaPago);
        return n.Length > 0 && !n.StartsWith("credito") && !n.StartsWith("pendiente");
    }

    private static bool EsDolares(string? formaPago) => Normalizar(formaPago).StartsWith("dolar");

    // El nombre de la forma de cobro tal como lo usa el corte ("tarjeta débito" → "Tarjeta Debito"); otra forma que no
    // esté en la lista se guarda tal cual.
    private static string FormaCanonica(string? formaPago) =>
        FormasCobro.FirstOrDefault(f => Normalizar(f) == Normalizar(formaPago))
        ?? (EsDolares(formaPago) ? "Dolares" : (formaPago ?? "").Trim());

    // Tipo de cambio del dólar: lo fija el administrador (Admin → Documentos → Corte de caja); quien cobra no lo cambia.
    private async Task<decimal> TipoCambioSistemaAsync()
    {
        var c = await HttpContext.RequestServices.GetRequiredService<ConfiguracionDocumentosService>()
            .ObtenerAsync(ConfiguracionDocumentosService.CorteCaja);
        return decimal.TryParse(c.GetValueOrDefault("TipoCambio"), System.Globalization.NumberStyles.Number,
            System.Globalization.CultureInfo.InvariantCulture, out var tc) && tc > 0 ? tc : 20m;
    }

    // Locaciones del usuario actual (direcciones de Granjamar activas). Vacía = sin locaciones (puede usar todas).
    private Task<List<Direccion>> LocacionesUsuarioAsync() =>
        _context.UsuariosDireccion.Where(l => l.IdUsuario == this.IdUsuarioActual() && l.Direccion.Activo)
            .Select(l => l.Direccion).OrderBy(d => d.DireccionTexto).ToListAsync();

    // Quien tiene locaciones asignadas (cajeros) solo ve y maneja las ventas de esas locaciones; sin locaciones, todas.
    private async Task<bool> EsDeMisLocacionesAsync(uint? idDireccion)
    {
        var mias = await LocacionesUsuarioAsync();
        return mias.Count == 0 || (idDireccion != null && mias.Any(d => d.Id == idDireccion));
    }

    // Quien tiene locaciones solo vende producto que esté en alguna de ellas.
    private static string? ValidarLocacion(CrearVentaDto dto, List<Direccion> locaciones) =>
        locaciones.Count > 0 && dto.Detalles.Any(d => locaciones.All(l => l.Id != d.IdDireccion))
            ? (locaciones.Count == 1
                ? $"Solo puedes vender producto de tu locación ({locaciones[0].DireccionTexto})."
                : $"Solo puedes vender producto de tus locaciones ({string.Join(", ", locaciones.Select(l => l.DireccionTexto))}).")
            : null;

    // Deja el cobro automático de una venta de contado igual a lo que falta por cobrar (total menos los abonos que
    // tenga). Si la venta pasa a crédito / pendiente, el cobro automático se cancela; los abonos no se tocan.
    private async Task<string?> SincronizarCobroContadoAsync(Venta venta, string? formaPago, DateTime fecha)
    {
        var pagos = await _context.PagosVenta.Where(p => p.IdVenta == venta.Id && p.Activo).ToListAsync();
        var auto = pagos.FirstOrDefault(p => p.DeContado);
        var abonos = pagos.Where(p => !p.DeContado).Sum(p => p.Monto);
        if (abonos > venta.Total + 0.005m)
            return $"La venta ya tiene pagos por {abonos.ToString("C2", Mx)}: el total no puede quedar abajo de eso.";
        var monto = venta.Total - abonos;
        if (!EsDeContado(formaPago) || monto <= 0)
        {
            if (auto != null) auto.Activo = false;
            return null;
        }
        // Una venta en dólares que se corrige conserva el tipo de cambio con que se cobró; una nueva toma el del sistema.
        var tipoCambio = EsDolares(formaPago)
            ? (auto is { FormaPago: "Dolares", TipoCambio: > 0 } ? auto.TipoCambio!.Value : await TipoCambioSistemaAsync())
            : 0m;
        if (auto == null)
        {
            auto = new PagoVenta { IdVenta = venta.Id, Fecha = fecha, IdUsuario = this.IdUsuarioActual(), DeContado = true };
            _context.PagosVenta.Add(auto);
        }
        auto.FormaPago = FormaCanonica(formaPago);
        auto.Monto = monto;
        if (EsDolares(formaPago))
        {
            auto.TipoCambio = tipoCambio;
            auto.MontoDolares = Math.Round(monto / tipoCambio, 2);
        }
        else
        {
            auto.TipoCambio = null;
            auto.MontoDolares = null;
        }
        return null;
    }

    // Bloquea el renglón de la venta hasta que termine la transacción en curso: otra petición que toque sus cobros
    // (abono, corrección) espera a que esta guarde. Debe llamarse dentro de una transacción.
    private Task BloquearVentaAsync(uint idVenta) =>
        _context.Database.ExecuteSqlInterpolatedAsync($"SELECT Id FROM venta WITH (UPDLOCK, ROWLOCK) WHERE Id = {idVenta}");

    private static object PagoResumen(PagoVenta p) => new
    {
        p.Id,
        p.Fecha,
        p.FormaPago,
        p.Monto,
        p.MontoDolares,
        p.TipoCambio,
        p.DeContado,
        Usuario = p.Usuario?.Nombre
    };

    // GET api/ventas/corte/configuracion — título del formato y tipo de cambio por defecto (Admin → Documentos).
    [RequierePermiso("ventas", "crear", "ventas/editar", "ventas/ver", "ventas/corte")]
    [HttpGet("corte/configuracion")]
    public async Task<IActionResult> GetConfiguracionCorte([FromServices] ConfiguracionDocumentosService documentos)
    {
        var c = await documentos.ObtenerAsync(ConfiguracionDocumentosService.CorteCaja);
        decimal.TryParse(c.GetValueOrDefault("TipoCambio"), System.Globalization.NumberStyles.Number,
            System.Globalization.CultureInfo.InvariantCulture, out var tc);
        return Ok(new { Titulo = c.GetValueOrDefault("Titulo"), TipoCambio = tc > 0 ? tc : 20m });
    }

    // GET api/ventas/corte — los cobros del rango (días de Ensenada): ventas de contado y pagos/abonos de créditos,
    // cada uno con su factura/remisión y la CTA. [idUsuario] = la caja de quien cobró; [idDireccion] = la locación.
    [RequierePermiso("ventas", "ver", "ventas/corte")]
    [HttpGet("corte")]
    public async Task<IActionResult> GetCorte(
        [FromQuery] DateTime desde, [FromQuery] DateTime hasta, [FromQuery] uint? idUsuario, [FromQuery] uint? idDireccion)
    {
        var desdeUtc = ZonaHoraria.InicioDelDiaUtc(desde);
        var hastaUtc = ZonaHoraria.InicioDelDiaUtc(hasta.Date.AddDays(1));
        // Con solo el permiso de corte de caja (sin "ver ventas") únicamente se ve la propia caja.
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "ver"))
            idUsuario = this.IdUsuarioActual();
        // Quien tiene locaciones asignadas solo hace el corte de esas locaciones (todas las suyas o una de ellas).
        var misLocaciones = (await LocacionesUsuarioAsync()).Select(d => d.Id).ToList();
        if (misLocaciones.Count > 0 && idDireccion != null && !misLocaciones.Contains(idDireccion.Value))
            return BadRequest(new { mensaje = "Solo puedes hacer el corte de tus locaciones" });

        var pagos = await _context.PagosVenta
            .Include(p => p.Usuario)
            .Include(p => p.Facturas)
            .Include(p => p.Venta).ThenInclude(v => v.Cliente)
            .Include(p => p.Venta).ThenInclude(v => v.Direccion)
            .Where(p => p.Activo && p.Venta.Activo && p.Fecha >= desdeUtc && p.Fecha < hastaUtc
                     && (idUsuario == null || p.IdUsuario == idUsuario)
                     && (idDireccion == null || p.Venta.IdDireccion == idDireccion)
                     && (idDireccion != null || misLocaciones.Count == 0
                         || (p.Venta.IdDireccion != null && misLocaciones.Contains(p.Venta.IdDireccion.Value))))
            .OrderBy(p => p.Fecha).ThenBy(p => p.Id)
            .AsSplitQuery()
            .ToListAsync();

        return Ok(pagos.Select(p => new
        {
            IdPago = p.Id,
            p.IdVenta,
            p.Fecha,
            Cliente = p.Venta.Cliente?.Nombre ?? p.Venta.NombreCliente ?? "Público en general",
            Usuario = p.Usuario.Nombre,
            p.FormaPago,
            p.Monto,
            p.MontoDolares,
            p.TipoCambio,
            p.DeContado,
            p.Venta.IdDireccion,
            Locacion = p.Venta.Direccion?.DireccionTexto,
            Cuenta = p.Cuenta ?? p.Venta.Direccion?.Cuenta,
            SerieFacturaDefault = p.Venta.Direccion?.SerieFactura,
            SerieRemisionDefault = p.Venta.Direccion?.SerieRemision,
            Descuadrado = Descuadrado(p),
            Facturas = p.Facturas.OrderBy(f => f.Orden).Select(f => new
            {
                f.SerieFactura, f.Factura, f.SerieRemision, f.Remision, f.Importe
            })
        }));
    }

    // Los parciales de las facturas de un cobro deben sumar lo depositado. Con una sola factura el parcial es opcional.
    private static string? ErrorParciales(IReadOnlyCollection<PagoVentaFactura> lineas, decimal deposito)
    {
        if (lineas.Count > 1 && lineas.Any(l => l.Importe == null))
            return "Con varias facturas, cada una lleva su importe parcial";
        if (lineas.All(l => l.Importe == null)) return null;
        var suma = lineas.Sum(l => l.Importe ?? 0);
        return Math.Abs(suma - deposito) > 0.005m
            ? $"Los parciales suman {suma.ToString("C2", Mx)} y el depósito es de {deposito.ToString("C2", Mx)}: deben cuadrar"
            : null;
    }

    // Un cobro está descuadrado si sus parciales ya no suman el depósito (p. ej. se corrigió la venta después).
    private static bool Descuadrado(PagoVenta p) =>
        p.Facturas.Any(f => f.Importe != null) && Math.Abs(p.Facturas.Sum(f => f.Importe ?? 0) - p.Monto) > 0.005m;

    // PUT api/ventas/pagos/5/facturas — factura(s), remisión y CTA de un cobro (se capturan en el corte de caja).
    [RequierePermiso("ventas", "editar", "ventas/corte")]
    [HttpPut("pagos/{idPago}/facturas")]
    public async Task<IActionResult> GuardarFacturasPago(uint idPago, [FromBody] GuardarFacturasPagoDto dto)
    {
        var pago = await _context.PagosVenta.Include(p => p.Facturas)
            .FirstOrDefaultAsync(p => p.Id == idPago && p.Activo);
        if (pago == null) return NotFound(new { mensaje = "El cobro no existe o fue cancelado" });
        if (!await EsDeMisLocacionesAsync((await _context.Ventas.FindAsync(pago.IdVenta))?.IdDireccion))
            return NotFound(new { mensaje = "El cobro no existe o fue cancelado" });
        // Con solo el permiso de corte, únicamente los cobros de su propia caja.
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "ver")
            && !await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "editar")
            && pago.IdUsuario != this.IdUsuarioActual())
            return this.SinPermiso();
        if (dto.Facturas.Count > 30) return BadRequest(new { mensaje = "Demasiadas facturas en un solo cobro" });
        if (dto.Facturas.Any(f => f.Importe < 0)) return BadRequest(new { mensaje = "El importe parcial no puede ser negativo" });

        static string? Limpio(string? t, int max) =>
            string.IsNullOrWhiteSpace(t) ? null : (t.Trim().Length > max ? t.Trim()[..max] : t.Trim()).ToUpperInvariant();

        var antes = new
        {
            pago.Cuenta,
            Facturas = pago.Facturas.OrderBy(f => f.Orden).Select(f => $"{f.SerieFactura} {f.Factura} / {f.SerieRemision} {f.Remision} {f.Importe}").ToList()
        };
        var lineas = dto.Facturas.Select(f => new PagoVentaFactura
            {
                IdPago = pago.Id,
                SerieFactura = Limpio(f.SerieFactura, 20),
                Factura = Limpio(f.Factura, 30),
                SerieRemision = Limpio(f.SerieRemision, 20),
                Remision = Limpio(f.Remision, 30),
                Importe = f.Importe
            })
            .Where(l => l.SerieFactura != null || l.Factura != null || l.SerieRemision != null || l.Remision != null || l.Importe != null)
            .ToList();
        // Lo depositado tiene que cuadrar: con varias facturas cada una lleva su parcial y entre todas suman el depósito.
        var errorParciales = ErrorParciales(lineas, pago.Monto);
        if (errorParciales != null) return BadRequest(new { mensaje = errorParciales });

        _context.PagosVentaFactura.RemoveRange(pago.Facturas);
        var orden = 0;
        foreach (var linea in lineas)
        {
            linea.Orden = orden++;
            _context.PagosVentaFactura.Add(linea);
        }
        pago.Cuenta = Limpio(dto.Cuenta, 30);
        await _context.SaveChangesAsync();

        var despues = await _context.PagosVentaFactura.Where(f => f.IdPago == pago.Id).OrderBy(f => f.Orden)
            .Select(f => f.SerieFactura + " " + f.Factura + " / " + f.SerieRemision + " " + f.Remision + " " + f.Importe).ToListAsync();
        await _auditoria.RegistrarAsync("pago_venta", pago.Id.ToString(), "MODIFICAR", antes,
            new { pago.Cuenta, Facturas = despues, Venta = pago.IdVenta }, this.IdUsuarioActual());
        return NoContent();
    }

    // POST api/ventas/5/pagos — pago o abono de una venta a crédito o pendiente. Entra al corte del día del pago.
    [HttpPost("{id}/pagos")]
    public async Task<IActionResult> RegistrarPago(uint id, [FromBody] CrearPagoVentaDto dto)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "crear")
            && !await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "editar"))
            return this.SinPermiso();

        var venta = await _context.Ventas.Include(v => v.HistorialMovimiento)
            .FirstOrDefaultAsync(v => v.Id == id && v.Activo);
        if (venta == null || !await EsDeMisLocacionesAsync(venta.IdDireccion)) return NotFound(new { mensaje = "La venta no existe o fue cancelada" });

        var forma = FormasCobro.FirstOrDefault(f => Normalizar(f) == Normalizar(dto.FormaPago));
        if (forma == null) return BadRequest(new { mensaje = "Elige la forma de pago" });

        decimal monto;
        decimal? tipoCambio = null;
        if (forma == "Dolares")
        {
            if (dto.MontoDolares is null or <= 0) return BadRequest(new { mensaje = "Captura cuántos dólares pagó" });
            tipoCambio = await TipoCambioSistemaAsync();
            monto = Math.Round(dto.MontoDolares.Value * tipoCambio.Value, 2);
        }
        else
        {
            if (dto.Monto is null or <= 0) return BadRequest(new { mensaje = "El importe del pago debe ser mayor a 0" });
            monto = Math.Round(dto.Monto.Value, 2);
        }

        // Dos abonos a la misma venta al mismo tiempo (dos cajas, o un doble envío) se forman en fila: la venta se
        // bloquea hasta guardar, así el segundo ya ve el saldo con el primero descontado y no se paga de más.
        await using var tx = await _context.Database.BeginTransactionAsync();
        await BloquearVentaAsync(id);

        var pagado = await _context.PagosVenta.Where(p => p.IdVenta == id && p.Activo).SumAsync(p => (decimal?)p.Monto) ?? 0;
        var saldo = venta.Total - pagado;
        if (saldo <= 0) return BadRequest(new { mensaje = "Esta venta ya está pagada" });
        if (monto > saldo + 0.01m)
            return BadRequest(new { mensaje = $"El pago ({monto.ToString("C2", Mx)}) es mayor a lo que falta por pagar ({saldo.ToString("C2", Mx)})" });

        // Fecha: hoy = ahora mismo; un día anterior = ese día al mediodía de Ensenada. No puede ser futura ni antes
        // de la venta.
        var hoy = ZonaHoraria.HoyLocal();
        var dia = dto.Fecha?.Date ?? hoy;
        if (dia > hoy) return BadRequest(new { mensaje = "La fecha del pago no puede ser futura" });
        var diaVenta = TimeZoneInfo.ConvertTimeFromUtc(
            DateTime.SpecifyKind(venta.HistorialMovimiento!.FechaRegistro, DateTimeKind.Utc), ZonaHoraria.Zona).Date;
        if (dia < diaVenta) return BadRequest(new { mensaje = "La fecha del pago no puede ser anterior a la venta" });
        var fecha = dia == hoy ? DateTime.UtcNow : ZonaHoraria.InicioDelDiaUtc(dia).AddHours(12);

        var pago = new PagoVenta
        {
            IdVenta = id,
            Fecha = fecha,
            IdUsuario = this.IdUsuarioActual(),
            FormaPago = forma,
            Monto = monto,
            MontoDolares = forma == "Dolares" ? dto.MontoDolares : null,
            TipoCambio = tipoCambio,
            DeContado = false
        };
        _context.PagosVenta.Add(pago);
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("pago_venta", pago.Id.ToString(), "CREAR", null,
            new { Venta = id, pago.FormaPago, pago.Monto, pago.MontoDolares, pago.TipoCambio, Dia = dia.ToString("yyyy-MM-dd") },
            this.IdUsuarioActual());
        await tx.CommitAsync();
        return Ok(new { pago.Id, Saldo = saldo - monto });
    }

    // DELETE api/ventas/pagos/5 — cancela un pago/abono registrado por error (sale del corte). El cobro de una venta
    // de contado no se cancela aquí: se corrige la venta.
    [HttpDelete("pagos/{idPago}")]
    public async Task<IActionResult> CancelarPago(uint idPago)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "editar"))
            return this.SinPermiso();
        var pago = await _context.PagosVenta.FirstOrDefaultAsync(p => p.Id == idPago && p.Activo);
        if (pago == null) return NotFound(new { mensaje = "El pago no existe o ya fue cancelado" });
        if (!await EsDeMisLocacionesAsync((await _context.Ventas.FindAsync(pago.IdVenta))?.IdDireccion))
            return NotFound(new { mensaje = "El pago no existe o ya fue cancelado" });
        if (pago.DeContado)
            return BadRequest(new { mensaje = "Es el cobro de una venta de contado: para cambiarlo corrige la venta" });
        pago.Activo = false;
        await _context.SaveChangesAsync();
        await _auditoria.RegistrarAsync("pago_venta", pago.Id.ToString(), "ELIMINAR",
            new { Venta = pago.IdVenta, pago.FormaPago, pago.Monto }, null, this.IdUsuarioActual());
        return NoContent();
    }

    // Una venta nunca puede llevar kilos <= 0 (un renglón negativo SUMARÍA inventario), ni total
    // negativo, ni quedar sin renglones.
    private static string? ValidarDetallesVenta(CrearVentaDto dto)
    {
        if (dto.Detalles.Count == 0) return "Agrega al menos un producto";
        if (dto.Total < 0) return "El total de la venta no puede ser negativo";
        if (dto.Descuento is < 0 or > 100) return "El descuento debe estar entre 0 y 100 %";
        if (dto.Detalles.Any(d => d.PrecioKilo < 0)) return "El precio por kilo no puede ser negativo";
        // Los kilos se guardan con 3 decimales: 0.0004 kg se guardaría como 0 (un renglón sin producto).
        if (dto.Detalles.Any(d => Math.Round(d.Kilos, 3) <= 0)) return "Los kilos de cada producto deben ser mayores a 0";
        if (dto.Estado != null && !EstadosVenta.Contains(dto.Estado.Trim()))
            return $"Estado de venta no válido. Usa: {string.Join(", ", EstadosVenta)}";
        if (dto.NombreCliente?.Trim().Length > 200) return "El nombre del cliente no puede pasar de 200 letras";
        if (dto.EfectivoRecibido < 0) return "El efectivo recibido no puede ser negativo";
        if (dto.Detalles.Any(d => d.PrecioKilo == null)) return "Cada producto de la venta debe llevar su precio por kilo";

        // El total lo calcula la pantalla, pero el servidor lo comprueba con los renglones: la suma de kilos × precio
        // (el precio ya trae el descuento del renglón) menos el descuento general. Se tolera una diferencia mínima por
        // redondeo de centavos; si no cuadra, la venta se rechaza en lugar de guardar un total que no corresponde.
        {
            var subtotal = dto.Detalles.Sum(d => d.Kilos * d.PrecioKilo!.Value);
            var esperado = Math.Round(subtotal * (1 - (dto.Descuento ?? 0) / 100m), 2);
            // Tolerancia: $1, o medio centavo por kilo si es más (el precio por kilo viaja redondeado a centavos).
            var tolerancia = Math.Max(1m, dto.Detalles.Sum(d => d.Kilos) * 0.005m + 0.01m);
            if (Math.Abs(esperado - dto.Total) > tolerancia)
                return $"El total ({dto.Total:N2}) no coincide con los productos ({esperado:N2}). Revisa la venta y vuelve a intentarlo.";
        }
        return null;
    }

    // La fecha de entrega es la hora de Ensenada tal como se capturó: se guarda sin zona y sin segundos.
    private static DateTime? FechaEntrega(CrearVentaDto dto) =>
        dto.FechaEntrega is { } f ? DateTime.SpecifyKind(new DateTime(f.Year, f.Month, f.Day, f.Hour, f.Minute, 0), DateTimeKind.Unspecified) : null;

    // Los estados que maneja la pantalla de ventas.
    public static readonly string[] EstadosVenta = { "Programada", "Pendiente entrega", "Entregada" };

    // Lo que la venta trae de catálogos debe existir (si no, la base lo rechaza con un error 500 y el folio se pierde), y una
    // venta en efectivo debe recibir al menos el total.
    private async Task<string?> ValidarReferenciasAsync(CrearVentaDto dto, string? formaPago)
    {
        if (dto.IdCliente != null && !await _context.Clientes.AnyAsync(c => c.Id == dto.IdCliente))
            return "El cliente seleccionado no existe";
        if (dto.IdFormaPago != null && formaPago == null) return "La forma de pago seleccionada no existe";
        if (dto.IdLugarEntrega != null && !await _context.LugaresEntrega.AnyAsync(l => l.Id == dto.IdLugarEntrega))
            return "El lugar de entrega seleccionado no existe";
        if (dto.IdEstadoRecoleccion != null && !await _context.EstadosRecoleccion.AnyAsync(e => e.Id == dto.IdEstadoRecoleccion))
            return "El estado de recolección seleccionado no existe";
        if (string.Equals(formaPago, "Efectivo", StringComparison.OrdinalIgnoreCase) && (dto.EfectivoRecibido ?? 0) + 0.005m < dto.Total)
            return "El efectivo recibido es menor al total";
        foreach (var d in dto.Detalles)
            if (!await _context.Existencias.AnyAsync(e => e.Id == d.IdExistencia))
                return $"No existe la existencia {d.IdExistencia}";
        return null;
    }

    // El precio lo manda la pantalla, así que aquí se compara con el de la sucursal: el de la locación de donde sale el
    // producto o, si esa sucursal no tiene, el precio general del kardex. Sin ninguno de los dos el producto no se puede
    // vender (ni el administrador): primero hay que ponerle precio en Administración › Precios. Al corregir una venta,
    // los productos que ya traía no se bloquean aunque hoy no tengan precio.
    // Además, el precio final por kilo (con el descuento del renglón y el general) no puede quedar abajo de ese precio
    // menos el descuento máximo permitido (Ventas:DescuentoMaximo en appsettings, 50 % si no se configura). El
    // administrador no tiene tope de descuento.
    private async Task<string?> ValidarPreciosAsync(CrearVentaDto dto, ISet<string>? yaEnLaVenta = null)
    {
        var ids = dto.Detalles.Select(d => d.IdExistencia).Distinct().ToList();
        var productos = await _context.Existencias.Where(e => ids.Contains(e.Id))
            .Select(e => new
            {
                e.Id,
                e.CodigoProducto,
                General = e.Producto.PrecioKilo,
                PorSucursal = e.Producto.PreciosSucursal.Select(x => new { x.IdDireccion, x.PrecioKilo }).ToList()
            })
            .ToDictionaryAsync(e => e.Id);
        var esAdmin = this.EsAdminActual();
        var tope = Math.Clamp(_config.GetValue<decimal?>("Ventas:DescuentoMaximo") ?? 50m, 0m, 100m);
        var factorGeneral = 1 - (dto.Descuento ?? 0) / 100m;
        foreach (var d in dto.Detalles)
        {
            if (!productos.TryGetValue(d.IdExistencia, out var p)) continue; // lo rechaza ValidarReferenciasAsync
            var precio = p.PorSucursal.FirstOrDefault(x => x.IdDireccion == d.IdDireccion)?.PrecioKilo ?? p.General;
            if (precio is null or <= 0)
            {
                if (yaEnLaVenta != null && yaEnLaVenta.Contains(p.CodigoProducto)) continue;
                return $"{p.CodigoProducto} no tiene precio en esta sucursal. Pide al administrador que lo ponga en Administración › Precios.";
            }
            if (esAdmin) continue;
            var minimo = Math.Round(precio.Value * (1 - tope / 100m), 2);
            var final = Math.Round(d.PrecioKilo!.Value * factorGeneral, 2);
            if (final + 0.01m < minimo)
                return $"El precio de {p.CodigoProducto} (${final:N2}/kg con descuentos) es menor al permitido (${minimo:N2}/kg, {tope:0.#} % de descuento máximo). Pide a un administrador que registre la venta.";
        }
        return null;
    }

    // Nombre con el que se guarda una venta de mostrador: el que se escribió o, si no se puso ninguno, "Público en general".
    private static string? NombreMostrador(CrearVentaDto dto) =>
        dto.IdCliente != null ? null : (string.IsNullOrWhiteSpace(dto.NombreCliente) ? "Público en general" : dto.NombreCliente.Trim());

    private async Task<string> DestinoVentaAsync(uint? idCliente, string? nombreMostrador = null)
    {
        var nombre = idCliente != null ? (await _context.Clientes.FindAsync(idCliente))?.Nombre : null;
        return nombre ?? nombreMostrador ?? "Venta mostrador";
    }

    [HttpPost]
    public async Task<IActionResult> Crear([FromBody] CrearVentaDto dto)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "crear"))
            return this.SinPermiso();
        var errorDetalles = ValidarDetallesVenta(dto) ?? await ValidarPreciosAsync(dto);
        if (errorDetalles != null) return BadRequest(new { mensaje = errorDetalles });
        var locaciones = await LocacionesUsuarioAsync();
        var formaPago = dto.IdFormaPago != null ? (await _context.FormasPago.FindAsync(dto.IdFormaPago))?.Nombre : null;
        var errorCobro = await ValidarReferenciasAsync(dto, formaPago) ?? ValidarLocacion(dto, locaciones);
        if (errorCobro != null) return BadRequest(new { mensaje = errorCobro });
        var tipoMovimiento = await _context.TiposMovimiento
            .FirstOrDefaultAsync(t => t.Nombre.ToLower().Contains("venta"));
        if (tipoMovimiento == null)
            return BadRequest(new { mensaje = "No existe tipo de movimiento 'Venta'" });

        // Validar TODOS los renglones antes de escribir nada. El stock se descuenta solo en memoria
        // (la entidad rastreada), así dos renglones del mismo lote se validan contra lo que queda;
        // si uno falla se responde sin haber guardado nada.
        foreach (var detalle in dto.Detalles)
        {
            var existencia = await _context.Existencias.FindAsync(detalle.IdExistencia);
            if (existencia == null)
                return BadRequest(new { mensaje = $"No existe la existencia {detalle.IdExistencia}" });

            var ubicacion = await _context.UbicacionesProducto
                .FirstOrDefaultAsync(u => u.IdExistencia == detalle.IdExistencia
                                       && u.IdDireccion == detalle.IdDireccion
                                       && u.IdDepartamento == detalle.IdDepartamento);

            if (ubicacion == null)
                return BadRequest(new { mensaje = "No hay stock en esa ubicación" });

            if (ubicacion.CantidadKilos < detalle.Kilos)
                return BadRequest(new { mensaje = $"Stock insuficiente. Disponible: {ubicacion.CantidadKilos} kg" });

            ubicacion.CantidadKilos -= detalle.Kilos;
        }

        // Todo válido: recién aquí se escribe, dentro de una transacción (venta, pedido de
        // consignación y auditoría quedan juntos o no queda nada).
        await using var tx = await _context.Database.BeginTransactionAsync();
        var historial = new HistorialMovimiento
        {
            FechaRegistro = DateTime.UtcNow,
            IdUsuario = this.IdUsuarioActual()
        };
        _context.HistorialesMovimiento.Add(historial);
        await _context.SaveChangesAsync();

        var detallesCreados = new List<DetalleMovimiento>();
        foreach (var detalle in dto.Detalles)
        {
            var nuevoDetalle = new DetalleMovimiento
            {
                IdHistorial = historial.Id,
                IdExistencia = detalle.IdExistencia,
                Kilos = detalle.Kilos,
                PrecioKilo = detalle.PrecioKilo,
                IdTipoMovimiento = tipoMovimiento.Id,
                IdDireccion = detalle.IdDireccion,
                IdDepartamento = detalle.IdDepartamento
            };
            _context.DetallesMovimiento.Add(nuevoDetalle);
            detallesCreados.Add(nuevoDetalle);
        }

        var venta = new Venta
        {
            IdHistorial = historial.Id,
            IdCliente = dto.IdCliente,
            NombreCliente = NombreMostrador(dto),
            IdFormaPago = dto.IdFormaPago,
            IdLugarEntrega = dto.IdLugarEntrega,
            IdEstadoRecoleccion = dto.IdEstadoRecoleccion,
            Total = dto.Total,
            Descuento = dto.Descuento is > 0 ? dto.Descuento : null,
            EfectivoRecibido = dto.EfectivoRecibido,
            Estado = string.IsNullOrWhiteSpace(dto.Estado) ? "Pendiente entrega" : dto.Estado.Trim(),
            FechaEntrega = FechaEntrega(dto),
            IdDireccion = dto.Detalles.Select(d => (uint?)d.IdDireccion).FirstOrDefault()
        };

        _context.Ventas.Add(venta);
        await _context.SaveChangesAsync();

        // Venta de contado: su cobro entra al corte de caja de hoy. A crédito / pendiente: hasta que se registre su pago.
        await SincronizarCobroContadoAsync(venta, formaPago, historial.FechaRegistro);
        await _context.SaveChangesAsync();

        // Producto de una empresa en consignación → solicitud de compra para esa empresa.
        await _pedidos.SincronizarAsync("Venta", venta.Id, "Cliente", await DestinoVentaAsync(dto.IdCliente, venta.NombreCliente),
            detallesCreados.Select(d => new LineaPedido(null, d.IdExistencia, d.Kilos, d.IdDireccion)));

        var detallesTexto = await ResolverDetalles(detallesCreados);
        await _auditoria.RegistrarAsync("venta", venta.Id.ToString(), "CREAR", null,
            await SnapshotVenta(venta, detallesTexto), this.IdUsuarioActual());
        await tx.CommitAsync();

        return CreatedAtAction(nameof(GetPorId), new { id = venta.Id }, new { venta.Id });
    }

    [HttpPut("{id}")]
    public async Task<IActionResult> Actualizar(uint id, [FromBody] CrearVentaDto dto)
    {
        // Productos que la venta ya traía: al corregirla no se bloquean aunque hoy no tengan precio.
        var yaEnLaVenta = (await _context.Ventas.Where(v => v.Id == id)
                .SelectMany(v => v.HistorialMovimiento!.DetallesMovimiento.Select(d => d.Existencia != null ? d.Existencia.CodigoProducto : d.CodigoProducto))
                .ToListAsync()).Where(c => c != null).Select(c => c!).ToHashSet();
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "editar"))
            return this.SinPermiso();
        var errorDetalles = ValidarDetallesVenta(dto) ?? await ValidarPreciosAsync(dto, yaEnLaVenta);
        if (errorDetalles != null) return BadRequest(new { mensaje = errorDetalles });
        var locaciones = await LocacionesUsuarioAsync();
        var formaPago = dto.IdFormaPago != null ? (await _context.FormasPago.FindAsync(dto.IdFormaPago))?.Nombre : null;
        var errorCobro = await ValidarReferenciasAsync(dto, formaPago) ?? ValidarLocacion(dto, locaciones);
        if (errorCobro != null) return BadRequest(new { mensaje = errorCobro });
        var venta = await _context.Ventas
            .Include(v => v.HistorialMovimiento)
                .ThenInclude(h => h!.DetallesMovimiento)
            .FirstOrDefaultAsync(v => v.Id == id && v.Activo);

        if (venta == null || !await EsDeMisLocacionesAsync(venta.IdDireccion)) return NotFound();

        var tipoMovimiento = await _context.TiposMovimiento
            .FirstOrDefaultAsync(t => t.Nombre.ToLower().Contains("venta"));
        if (tipoMovimiento == null)
            return BadRequest(new { mensaje = "No existe tipo de movimiento 'Venta'" });

        // Guardar datos anteriores para auditoría (antes de tocar los campos de venta)
        var datosAnteriores = await SnapshotVenta(venta, await ResolverDetalles(venta.HistorialMovimiento!.DetallesMovimiento));

        // Todo el cambio va en una transacción: si algo falla (validación, pedido de consignación o
        // auditoría) la venta queda exactamente como estaba.
        await using var tx = await _context.Database.BeginTransactionAsync();
        // Un abono que llegue mientras se corrige espera a que termine la corrección (y viceversa).
        await BloquearVentaAsync(id);

        // Revertir stock anterior — devolver kilos (solo en memoria hasta el guardado final, así
        // una validación fallida abajo no deja la venta sin renglones ni el stock ya devuelto).
        foreach (var detalleAnterior in venta.HistorialMovimiento.DetallesMovimiento)
        {
            var ubicacion = await _context.UbicacionesProducto
                .FirstOrDefaultAsync(u => u.IdExistencia == detalleAnterior.IdExistencia
                                       && u.IdDireccion == detalleAnterior.IdDireccion
                                       && u.IdDepartamento == detalleAnterior.IdDepartamento);
            if (ubicacion != null)
                ubicacion.CantidadKilos += detalleAnterior.Kilos;
        }

        _context.DetallesMovimiento.RemoveRange(venta.HistorialMovimiento.DetallesMovimiento);

        // Validar y aplicar nuevos detalles
        var detallesNuevos = new List<DetalleMovimiento>();
        foreach (var detalle in dto.Detalles)
        {
            var existencia = await _context.Existencias.FindAsync(detalle.IdExistencia);
            if (existencia == null)
                return BadRequest(new { mensaje = $"No existe la existencia {detalle.IdExistencia}" });

            var ubicacion = await _context.UbicacionesProducto
                .FirstOrDefaultAsync(u => u.IdExistencia == detalle.IdExistencia
                                       && u.IdDireccion == detalle.IdDireccion
                                       && u.IdDepartamento == detalle.IdDepartamento);

            if (ubicacion == null)
                return BadRequest(new { mensaje = "No hay stock en esa ubicación" });

            if (ubicacion.CantidadKilos < detalle.Kilos)
                return BadRequest(new { mensaje = $"Stock insuficiente. Disponible: {ubicacion.CantidadKilos} kg" });

            var nuevoDetalle = new DetalleMovimiento
            {
                IdHistorial = venta.HistorialMovimiento.Id,
                IdExistencia = detalle.IdExistencia,
                Kilos = detalle.Kilos,
                PrecioKilo = detalle.PrecioKilo,
                IdTipoMovimiento = tipoMovimiento.Id,
                IdDireccion = detalle.IdDireccion,
                IdDepartamento = detalle.IdDepartamento
            };
            _context.DetallesMovimiento.Add(nuevoDetalle);
            detallesNuevos.Add(nuevoDetalle);

            ubicacion.CantidadKilos -= detalle.Kilos;
        }

        venta.IdCliente = dto.IdCliente;
        venta.NombreCliente = NombreMostrador(dto);
        venta.IdFormaPago = dto.IdFormaPago;
        venta.IdLugarEntrega = dto.IdLugarEntrega;
        venta.IdEstadoRecoleccion = dto.IdEstadoRecoleccion;
        venta.Total = dto.Total;
        venta.Descuento = dto.Descuento is > 0 ? dto.Descuento : null;
        venta.EfectivoRecibido = dto.EfectivoRecibido;
        if (!string.IsNullOrWhiteSpace(dto.Estado)) venta.Estado = dto.Estado.Trim();
        venta.FechaEntrega = FechaEntrega(dto);
        if (venta.IdDireccion == null) venta.IdDireccion = dto.Detalles.Select(d => (uint?)d.IdDireccion).FirstOrDefault();
        // La venta sigue siendo del cajero que la cobró (así no se sale de su corte de caja); quién la
        // corrigió queda en la auditoría.

        // El cobro de contado se ajusta al nuevo total / forma de pago (conserva su fecha y su factura).
        var errorPagos = await SincronizarCobroContadoAsync(venta, formaPago, DateTime.UtcNow);
        if (errorPagos != null) return BadRequest(new { mensaje = errorPagos });

        await _context.SaveChangesAsync();
        await _pedidos.SincronizarAsync("Venta", venta.Id, "Cliente", await DestinoVentaAsync(dto.IdCliente, venta.NombreCliente),
            detallesNuevos.Select(d => new LineaPedido(null, d.IdExistencia, d.Kilos, d.IdDireccion)));

        var datosNuevos = await SnapshotVenta(venta, await ResolverDetalles(detallesNuevos));
        await _auditoria.RegistrarAsync("venta", id.ToString(), "MODIFICAR", datosAnteriores, datosNuevos, this.IdUsuarioActual());
        await tx.CommitAsync();

        return NoContent();
    }

    // PUT api/ventas/5/estado — cambia solo el estado (ej. marcar entregada), sin tocar
    // detalles ni inventario.
    [HttpPut("{id}/estado")]
    public async Task<IActionResult> CambiarEstado(uint id, [FromBody] CambiarEstadoVentaDto dto)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "editar"))
            return this.SinPermiso();

        var venta = await _context.Ventas.FirstOrDefaultAsync(v => v.Id == id && v.Activo);
        if (venta == null || !await EsDeMisLocacionesAsync(venta.IdDireccion)) return NotFound();

        if (string.IsNullOrWhiteSpace(dto.Estado) || !EstadosVenta.Contains(dto.Estado.Trim()))
            return BadRequest(new { mensaje = $"Estado de venta no válido. Usa: {string.Join(", ", EstadosVenta)}" });
        var antes = new { venta.Estado };
        venta.Estado = dto.Estado.Trim();
        await _context.SaveChangesAsync();

        await _auditoria.RegistrarAsync("venta", id.ToString(), "MODIFICAR", antes, new { venta.Estado }, this.IdUsuarioActual());

        return NoContent();
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Eliminar(uint id)
    {
        if (!await _permisoService.TienePermisoAsync(this.IdUsuarioActual(), "ventas", "eliminar"))
            return this.SinPermiso();

        var venta = await _context.Ventas
            .Include(v => v.HistorialMovimiento)
                .ThenInclude(h => h!.DetallesMovimiento)
            .FirstOrDefaultAsync(v => v.Id == id && v.Activo);

        if (venta == null || !await EsDeMisLocacionesAsync(venta.IdDireccion)) return NotFound();

        var datosAnteriores = await SnapshotVenta(venta, await ResolverDetalles(venta.HistorialMovimiento!.DetallesMovimiento));

        await using var tx = await _context.Database.BeginTransactionAsync();

        // Revertir stock — devolver kilos
        foreach (var detalle in venta.HistorialMovimiento!.DetallesMovimiento)
        {
            var ubicacion = await _context.UbicacionesProducto
                .FirstOrDefaultAsync(u => u.IdExistencia == detalle.IdExistencia
                                       && u.IdDireccion == detalle.IdDireccion
                                       && u.IdDepartamento == detalle.IdDepartamento);
            if (ubicacion != null)
                ubicacion.CantidadKilos += detalle.Kilos;
        }

        venta.Activo = false;
        // Sus cobros salen del corte de caja.
        foreach (var pago in await _context.PagosVenta.Where(p => p.IdVenta == venta.Id && p.Activo).ToListAsync())
            pago.Activo = false;
        await _context.SaveChangesAsync();
        await _pedidos.AnularPendientesAsync("Venta", venta.Id);

        await _auditoria.RegistrarAsync("venta", id.ToString(), "ELIMINAR", datosAnteriores, null, this.IdUsuarioActual());
        await tx.CommitAsync();

        return NoContent();
    }
}