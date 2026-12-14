namespace Empresa.Intranet.API.Servicios;

// Guarda en archivo los avisos y errores de la API (uno por día: Registros/api-2026-12-14.log), para poder revisar qué
// pasó aunque se haya cerrado la ventana o reiniciado el equipo. Se conservan los últimos días configurados.
//   Registros:Carpeta  — carpeta de los archivos (por defecto "Registros" junto a la API)
//   Registros:Nivel    — nivel mínimo que se guarda (por defecto Warning; Information guarda también cada arranque)
//   Registros:Dias     — días que se conservan (por defecto 60)
public sealed class RegistroArchivoProvider : ILoggerProvider
{
    private readonly string _carpeta;
    private readonly LogLevel _nivel;
    private readonly int _dias;
    private readonly object _candado = new();
    private DateOnly _ultimaLimpieza;

    public RegistroArchivoProvider(IConfiguration config, string contentRoot)
    {
        var carpeta = config["Registros:Carpeta"];
        _carpeta = string.IsNullOrWhiteSpace(carpeta) ? Path.Combine(contentRoot, "Registros")
            : Path.IsPathRooted(carpeta) ? carpeta : Path.Combine(contentRoot, carpeta);
        _nivel = Enum.TryParse<LogLevel>(config["Registros:Nivel"], true, out var n) ? n : LogLevel.Warning;
        _dias = Math.Max(1, config.GetValue("Registros:Dias", 60));
        Directory.CreateDirectory(_carpeta);
    }

    public ILogger CreateLogger(string categoria) => new Registro(this, categoria);

    public void Dispose() { }

    private void Escribir(LogLevel nivel, string categoria, string mensaje, Exception? ex)
    {
        var ahora = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, ZonaHoraria.Zona);
        var texto = $"{ahora:yyyy-MM-dd HH:mm:ss} [{Abreviar(nivel)}] {categoria}: {mensaje}{Environment.NewLine}"
            + (ex != null ? ex + Environment.NewLine : "");
        try
        {
            lock (_candado)
            {
                File.AppendAllText(Path.Combine(_carpeta, $"api-{ahora:yyyy-MM-dd}.log"), texto);
                var hoy = DateOnly.FromDateTime(ahora);
                if (_ultimaLimpieza != hoy)
                {
                    _ultimaLimpieza = hoy;
                    foreach (var f in Directory.GetFiles(_carpeta, "api-*.log"))
                        if (File.GetLastWriteTimeUtc(f) < DateTime.UtcNow.AddDays(-_dias)) File.Delete(f);
                }
            }
        }
        catch
        {
            // Si no se puede escribir el registro (disco lleno, permisos) la API sigue funcionando.
        }
    }

    private static string Abreviar(LogLevel nivel) => nivel switch
    {
        LogLevel.Critical => "CRITICO",
        LogLevel.Error => "ERROR",
        LogLevel.Warning => "AVISO",
        LogLevel.Information => "INFO",
        _ => nivel.ToString().ToUpperInvariant()
    };

    private sealed class Registro(RegistroArchivoProvider dueno, string categoria) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel nivel) => nivel != LogLevel.None && nivel >= dueno._nivel;
        public void Log<TState>(LogLevel nivel, EventId id, TState state, Exception? ex, Func<TState, Exception?, string> formato)
        {
            if (IsEnabled(nivel)) dueno.Escribir(nivel, categoria, formato(state, ex), ex);
        }
    }
}
