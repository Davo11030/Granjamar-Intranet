using System.Globalization;
using Empresa.Intranet.Domain.Entities;
using Empresa.Intranet.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Empresa.Intranet.API.Servicios;

// El nombre con el que se muestra un producto en buscadores, notas y reportes: especie, presentación(es), marca, talla y
// peso por caja, en mayúsculas (p. ej. "BASA FILETE 100% CO A/V MBC 7/9 5 KG"). No se captura: se arma con el kardex y
// se guarda en producto.Nombre para que cualquier consulta lo tenga a la mano.
public static class NombreProducto
{
    public static string Armar(string? especie, IEnumerable<string?> presentaciones, string? marca, string? talla, decimal? pesoCaja)
    {
        var partes = new List<string?> { especie };
        partes.AddRange(presentaciones);
        partes.Add(marca);
        partes.Add(talla);
        if (pesoCaja is > 0) partes.Add(pesoCaja.Value.ToString("0.###", CultureInfo.InvariantCulture) + " KG");
        var texto = string.Join(" ", partes.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p!.Trim()));
        texto = texto.ToUpper(new CultureInfo("es-MX"));
        return texto.Length > 300 ? texto[..300] : texto;
    }

    // Vuelve a armar el nombre de los productos indicados (o de todos). Se llama al guardar un producto, al cambiar un
    // catálogo del kardex y al arrancar la API. Solo escribe los que cambiaron.
    public static async Task<int> RecalcularAsync(AppDbContext db, IEnumerable<string>? codigos = null)
    {
        var q = db.Productos.AsQueryable();
        if (codigos != null)
        {
            var lista = codigos.Distinct().ToList();
            if (lista.Count == 0) return 0;
            q = q.Where(p => lista.Contains(p.Codigo));
        }
        var datos = await q.Select(p => new
        {
            p.Codigo,
            p.Nombre,
            Especie = p.Especie.Nombre,
            Presentaciones = p.Descripciones.OrderBy(d => d.Presentacion.Nombre).Select(d => d.Presentacion.Nombre).ToList(),
            Marca = p.Marca != null ? p.Marca.Nombre : null,
            Talla = p.Talla != null ? p.Talla.Descripcion : null,
            Peso = p.PesoCaja != null ? (decimal?)p.PesoCaja.Peso : null
        }).ToListAsync();

        var cambios = datos
            .Select(d => (d.Codigo, Antes: d.Nombre, Nuevo: Armar(d.Especie, d.Presentaciones, d.Marca, d.Talla, d.Peso)))
            .Where(x => x.Antes != x.Nuevo)
            .ToList();
        if (cambios.Count == 0) return 0;

        var porCodigo = cambios.ToDictionary(c => c.Codigo, c => c.Nuevo);
        var codigosCambio = porCodigo.Keys.ToList();
        // De 500 en 500 para no armar consultas con miles de parámetros.
        foreach (var bloque in codigosCambio.Chunk(500))
        {
            var productos = await db.Productos.Where(p => bloque.Contains(p.Codigo)).ToListAsync();
            foreach (var p in productos) p.Nombre = porCodigo[p.Codigo];
        }
        await db.SaveChangesAsync();
        return cambios.Count;
    }
}
