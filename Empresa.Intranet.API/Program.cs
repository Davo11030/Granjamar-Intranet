using System.Text;
using Empresa.Intranet.Infrastructure.Persistence;
using Empresa.Intranet.Infrastructure.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
// Como servicio de Windows, la API arranca sola con el equipo (y toma su carpeta como base, no C:\Windows\System32).
builder.Host.UseWindowsService();
// Avisos y errores también en archivo (Registros/api-AAAA-MM-DD.log), no solo en la ventana.
builder.Logging.AddProvider(new Empresa.Intranet.API.Servicios.RegistroArchivoProvider(builder.Configuration, builder.Environment.ContentRootPath));

// DbContext
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<Empresa.Intranet.API.Servicios.ArchivosDocumentoService>();
builder.Services.AddScoped<IUsuarioActual, Empresa.Intranet.API.Servicios.UsuarioActualHttp>();
builder.Services.AddScoped<PermisoService>();
// TokenService
builder.Services.AddScoped<TokenService>();
// AuditoriaService
builder.Services.AddScoped<AuditoriaService>();
builder.Services.AddScoped<Empresa.Intranet.API.Servicios.PedidosConsignacionService>();
builder.Services.AddScoped<Empresa.Intranet.API.Servicios.ConfiguracionDocumentosService>();
builder.Services.AddScoped<Empresa.Intranet.API.Servicios.ProduccionService>();
builder.Services.AddScoped<Empresa.Intranet.API.Servicios.CorreoService>();
// JWT: sin una clave propia de 32 caracteres o más, la API no arranca (con la de ejemplo cualquiera podría fabricar tokens).
var jwtKey = builder.Configuration["Jwt:Key"];
if (string.IsNullOrWhiteSpace(jwtKey) || jwtKey.Length < 32 || jwtKey.StartsWith("CAMBIA-", StringComparison.OrdinalIgnoreCase))
    throw new InvalidOperationException("Configura en appsettings.json una Jwt:Key propia de 32 caracteres o más (no la de ejemplo).");
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = builder.Configuration["Jwt:Issuer"],
            ValidAudience = builder.Configuration["Jwt:Audience"],
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
        };
        // Un usuario dado de baja pierde el acceso de inmediato, aunque su token todavía no expire.
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async ctx =>
            {
                var idTexto = ctx.Principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
                var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
                var activo = uint.TryParse(idTexto, out var id)
                    && await db.Usuarios.AnyAsync(u => u.Id == id && u.Activo);
                if (!activo) ctx.Fail("Usuario dado de baja");
            }
        };
    });

builder.Services.AddAuthorization();
builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.AddSecurityDefinition("Bearer", new Microsoft.OpenApi.Models.OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = Microsoft.OpenApi.Models.SecuritySchemeType.ApiKey,
        Scheme = "Bearer",
        BearerFormat = "JWT",
        In = Microsoft.OpenApi.Models.ParameterLocation.Header,
        Description = "Escribe: Bearer {tu token}"
    });
    c.AddSecurityRequirement(new Microsoft.OpenApi.Models.OpenApiSecurityRequirement
    {
        {
            new Microsoft.OpenApi.Models.OpenApiSecurityScheme
            {
                Reference = new Microsoft.OpenApi.Models.OpenApiReference
                {
                    Type = Microsoft.OpenApi.Models.ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});
// CORS: la web puede abrirse desde cualquier PC de la oficina. Se aceptan los orígenes de
// Cors:OrigenesPermitidos y, si Cors:PermitirRedLocal es true (por defecto), cualquier equipo de la
// red local (localhost, 10.x, 172.16–31.x, 192.168.x). El token va en la cabecera, no en cookies.
var origenesPermitidos = builder.Configuration.GetSection("Cors:OrigenesPermitidos").Get<string[]>()
    ?? new[] { "http://localhost:5173" };
var permitirRedLocal = builder.Configuration.GetValue("Cors:PermitirRedLocal", true);
builder.Services.AddCors(options =>
{
    options.AddPolicy("ReactPolicy", policy =>
    {
        policy.SetIsOriginAllowed(origen =>
                  origenesPermitidos.Contains(origen, StringComparer.OrdinalIgnoreCase)
                  || (permitirRedLocal && EsRedLocal(origen)))
              .AllowAnyHeader()
              .AllowAnyMethod();
    });
});
var app = builder.Build();

await Empresa.Intranet.API.Servicios.SemillaDatos.AplicarAsync(app.Services);

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

// La página web ya compilada (npm run build): la sirve la misma API, así basta un solo programa y un solo puerto.
// Se busca en Web:Carpeta, en wwwroot o en ../granjamar-frontend/dist; si no hay, la API funciona sola como antes.
var carpetaWeb = new[]
    {
        builder.Configuration["Web:Carpeta"],
        Path.Combine(app.Environment.ContentRootPath, "wwwroot"),
        Path.Combine(app.Environment.ContentRootPath, "..", "granjamar-frontend", "dist")
    }
    .Where(c => !string.IsNullOrWhiteSpace(c))
    .Select(c => Path.GetFullPath(Path.IsPathRooted(c!) ? c! : Path.Combine(app.Environment.ContentRootPath, c!)))
    .FirstOrDefault(c => File.Exists(Path.Combine(c, "index.html")));
Microsoft.Extensions.FileProviders.PhysicalFileProvider? archivosWeb = null;
if (carpetaWeb != null)
{
    archivosWeb = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(carpetaWeb);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = archivosWeb });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = archivosWeb });
    app.Logger.LogInformation("Sirviendo la página web desde {Carpeta}", carpetaWeb);
}
// El enrutamiento va después de los archivos de la página: si no, la ruta de respaldo (index.html) les ganaría.
app.UseRouting();

// HTTPS solo si se configuró un puerto seguro; en la red de la oficina la API va por HTTP.
if (!string.IsNullOrWhiteSpace(builder.Configuration["HTTPS_PORTS"]) || !string.IsNullOrWhiteSpace(builder.Configuration["https_port"]))
    app.UseHttpsRedirection();
app.UseCors("ReactPolicy");
// Dos peticiones que modifican el mismo stock a la vez: la segunda recibe 409 con un mensaje claro
// (antes las dos pasaban y el stock quedaba descontado una sola vez — se vendía dos veces lo mismo).
app.Use(async (contexto, siguiente) =>
{
    try
    {
        await siguiente();
    }
    catch (DbUpdateConcurrencyException) when (!contexto.Response.HasStarted)
    {
        contexto.Response.StatusCode = StatusCodes.Status409Conflict;
        await contexto.Response.WriteAsJsonAsync(new
        {
            mensaje = "El inventario cambió mientras guardabas (otro usuario modificó el mismo lote). Vuelve a intentarlo."
        });
    }
    catch (Exception ex) when (!contexto.Response.HasStarted)
    {
        // Un error inesperado no debe enseñar el detalle interno (tablas, rutas del servidor) a quien usa la intranet:
        // queda en el registro de la API y la pantalla recibe un mensaje claro.
        contexto.RequestServices.GetRequiredService<ILogger<Program>>()
            .LogError(ex, "Error no controlado en {Metodo} {Ruta}", contexto.Request.Method, contexto.Request.Path);
        contexto.Response.Clear();
        contexto.Response.StatusCode = StatusCodes.Status500InternalServerError;
        await contexto.Response.WriteAsJsonAsync(new { mensaje = "Ocurrió un error inesperado. Vuelve a intentarlo o avisa al administrador." });
    }
});
app.UseAuthentication();
// El puesto viaja en el token (8 h), pero se toma el de la base en cada petición: si el administrador le quita el
// puesto de admin a alguien o lo da de baja, el cambio aplica de inmediato y no hasta que su sesión venza.
app.Use(async (contexto, siguiente) =>
{
    var identidad = contexto.User.Identity as System.Security.Claims.ClaimsIdentity;
    if (identidad?.IsAuthenticated == true
        && uint.TryParse(identidad.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var idUsuario))
    {
        var db = contexto.RequestServices.GetRequiredService<AppDbContext>();
        var actual = await db.Usuarios.AsNoTracking()
            .Where(u => u.Id == idUsuario)
            .Select(u => new { u.Activo, u.Puesto })
            .FirstOrDefaultAsync();
        if (actual == null || !actual.Activo)
        {
            contexto.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await contexto.Response.WriteAsJsonAsync(new { mensaje = "Tu usuario ya no está activo. Pide ayuda al administrador." });
            return;
        }
        foreach (var claim in identidad.FindAll("puesto").ToList()) identidad.RemoveClaim(claim);
        identidad.AddClaim(new System.Security.Claims.Claim("puesto", actual.Puesto ?? ""));
    }
    await siguiente();
});
app.UseAuthorization();
app.MapControllers();
// Cualquier dirección de la página (/salidas/ventas, /login…) que no sea de la API ni un archivo abre index.html y el
// enrutador de la web muestra la pantalla que toca.
if (archivosWeb != null)
    app.MapFallbackToFile("{**ruta:regex(^(?!api/).*$)}", "index.html", new StaticFileOptions { FileProvider = archivosWeb });

app.Run();

static bool EsRedLocal(string origen)
{
    if (!Uri.TryCreate(origen, UriKind.Absolute, out var uri)) return false;
    if (uri.IsLoopback || uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase)) return true;
    if (!System.Net.IPAddress.TryParse(uri.Host, out var ip)
        || ip.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork) return false;
    var b = ip.GetAddressBytes();
    return b[0] == 10
        || (b[0] == 172 && b[1] >= 16 && b[1] <= 31)
        || (b[0] == 192 && b[1] == 168);
}
