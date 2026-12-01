using System.Net;
using System.Net.Mail;

namespace Empresa.Intranet.API.Servicios;

// Envía correos por SMTP con la cuenta de la sección "Correo" de appsettings.json (servidor, puerto, usuario y
// contraseña). Para Gmail: Servidor smtp.gmail.com, Puerto 587 y una "contraseña de aplicación" de la cuenta, no la
// contraseña normal. appsettings.json no se sube a git, así que la contraseña no queda en el repositorio.
public class CorreoService
{
    private readonly IConfiguration _config;
    private readonly ILogger<CorreoService> _log;

    public CorreoService(IConfiguration config, ILogger<CorreoService> log)
    {
        _config = config;
        _log = log;
    }

    private string? Valor(string clave) =>
        string.IsNullOrWhiteSpace(_config[$"Correo:{clave}"]) ? null : _config[$"Correo:{clave}"]!.Trim();

    // Está listo para enviar si tiene servidor, usuario y contraseña.
    public bool Configurado => Valor("Servidor") != null && Valor("Usuario") != null && Valor("Contrasena") != null;

    public static bool EsCorreoValido(string correo)
    {
        if (correo.Contains(' ') || correo.Count(ch => ch == '@') != 1) return false;
        try
        {
            var dir = new MailAddress(correo);
            // MailAddress acepta "a@b"; se pide un dominio con punto (empresa.com).
            return dir.Address == correo && dir.Host.Contains('.') && !dir.Host.StartsWith('.') && !dir.Host.EndsWith('.');
        }
        catch (FormatException)
        {
            return false;
        }
    }

    public record Adjunto(string Nombre, byte[] Contenido, string TipoMime);

    // Lanza InvalidOperationException con un mensaje para el usuario si no se pudo enviar.
    public async Task EnviarAsync(string para, string asunto, string cuerpoHtml, IEnumerable<Adjunto> adjuntos, CancellationToken ct = default)
    {
        if (!Configurado)
            throw new InvalidOperationException(
                "El envío de correos no está configurado. Captura la cuenta en la sección \"Correo\" de appsettings.json de la API.");

        var usuario = Valor("Usuario")!;
        var remitente = Valor("Remitente") ?? usuario;
        var nombreRemitente = Valor("NombreRemitente") ?? "Granjamar";
        var puerto = int.TryParse(Valor("Puerto"), out var p) ? p : 587;
        var usarSsl = !bool.TryParse(Valor("UsarSsl"), out var ssl) || ssl;

        using var mensaje = new MailMessage
        {
            From = new MailAddress(remitente, nombreRemitente),
            Subject = asunto,
            Body = cuerpoHtml,
            IsBodyHtml = true,
        };
        mensaje.To.Add(para);
        var streams = new List<MemoryStream>();
        try
        {
            foreach (var a in adjuntos)
            {
                var ms = new MemoryStream(a.Contenido);
                streams.Add(ms);
                mensaje.Attachments.Add(new Attachment(ms, a.Nombre, a.TipoMime));
            }

            using var smtp = new SmtpClient(Valor("Servidor"), puerto)
            {
                EnableSsl = usarSsl,
                DeliveryMethod = SmtpDeliveryMethod.Network,
                UseDefaultCredentials = false,
                Credentials = new NetworkCredential(usuario, Valor("Contrasena")),
                Timeout = 30000,
            };
            await smtp.SendMailAsync(mensaje, ct);
        }
        catch (SmtpException ex)
        {
            _log.LogWarning(ex, "No se pudo enviar el correo a {Para}", para);
            var detalle = ex.StatusCode is SmtpStatusCode.MustIssueStartTlsFirst or (SmtpStatusCode)535 || ex.Message.Contains("5.7.")
                ? "El servidor de correo rechazó el usuario o la contraseña (para Gmail usa una contraseña de aplicación)."
                : "El servidor de correo no respondió o rechazó el envío.";
            throw new InvalidOperationException(detalle, ex);
        }
        finally
        {
            foreach (var ms in streams) ms.Dispose();
        }
    }
}
