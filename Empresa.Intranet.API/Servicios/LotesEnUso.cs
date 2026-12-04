using Empresa.Intranet.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Empresa.Intranet.API.Servicios;

public static class LotesEnUso
{
    // ¿Este lote ya lo usa algo más (otro movimiento, un embarque, producción)? Entonces su entrada no se puede cambiar
    // de producto ni de bodega, ni quitar. Las ventas y los embarques cancelados ya devolvieron sus kilos, así que no
    // cuentan como uso. idDetalle = el movimiento de la propia entrada (no cuenta).
    public static async Task<bool> LoteEnUsoAsync(AppDbContext context, uint idExistencia, uint idDetalle) =>
        await context.DetallesMovimiento.AnyAsync(x => x.IdExistencia == idExistencia && x.Id != idDetalle
            && !context.Ventas.Any(v => v.IdHistorial == x.IdHistorial && !v.Activo)
            && !context.Embarques.Any(e => e.IdHistorial == x.IdHistorial && !e.Activo))
        || await context.SolicitudesDetalle.AnyAsync(x => x.IdExistencia == idExistencia && x.Embarque.Activo)
        || await context.ProduccionInventario.AnyAsync(x => x.Activo && x.IdExistencia == idExistencia)
        || await context.ProduccionReporte.AnyAsync(x => x.Activo && (x.IdExistenciaOrigen == idExistencia || x.IdExistenciaSalida == idExistencia || x.IdExistenciaExtra == idExistencia))
        || await context.SolicitudesProduccion.AnyAsync(x => x.Activo && x.IdExistencia == idExistencia);
}
