using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Empresa.Intranet.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class ConsignacionEnProduccionYCodigoContrasena : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CodigoHash",
                table: "solicitud_contrasena",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "IntentosCodigo",
                table: "solicitud_contrasena",
                type: "int",
                nullable: false,
                defaultValue: 0);

            // Lo de consignación que ya está en producción ahora sale de su inventario (antes solo quedaba como
            // solicitud y un embarque o una venta podía volver a sacarlo). Se descuenta lo que usa cada solicitud viva:
            // los kilos de su renglón de producción o, si no tiene renglón, los de la solicitud. Nunca queda negativo.
            migrationBuilder.Sql(@"
;WITH usado AS (
    SELECT s.IdExistencia, s.IdDireccion,
           SUM(CASE WHEN pi.Id IS NOT NULL THEN pi.Entrada ELSE s.Kilos END) AS Kilos
    FROM solicitud_produccion s
    LEFT JOIN produccion_inventario pi ON pi.Id = s.IdLinea AND pi.Activo = 1
    WHERE s.Activo = 1 AND s.IdExistencia IS NOT NULL AND s.IdDireccion IS NOT NULL
      AND (s.IdLinea IS NULL OR pi.Id IS NOT NULL)
    GROUP BY s.IdExistencia, s.IdDireccion
)
UPDATE u SET CantidadKilos = CASE WHEN u.CantidadKilos > usado.Kilos THEN u.CantidadKilos - usado.Kilos ELSE 0 END
FROM ubicacion_producto u
JOIN usado ON usado.IdExistencia = u.IdExistencia AND usado.IdDireccion = u.IdDireccion;");

            // Las compras a una empresa de resguardo ya registradas nacieron 'Solicitado': como todas las entradas, Completado.
            migrationBuilder.Sql(@"
UPDATE c SET Estado = 'Completado'
FROM compras c
JOIN movimiento_resguardo m ON m.IdCompra = c.Id
WHERE m.Tipo = 'Compra' AND c.Estado = 'Solicitado';");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Regresa a consignación lo que la subida descontó por las solicitudes vivas (el estado de las compras se queda).
            migrationBuilder.Sql(@"
;WITH usado AS (
    SELECT s.IdExistencia, s.IdDireccion,
           SUM(CASE WHEN pi.Id IS NOT NULL THEN pi.Entrada ELSE s.Kilos END) AS Kilos
    FROM solicitud_produccion s
    LEFT JOIN produccion_inventario pi ON pi.Id = s.IdLinea AND pi.Activo = 1
    WHERE s.Activo = 1 AND s.IdExistencia IS NOT NULL AND s.IdDireccion IS NOT NULL
      AND (s.IdLinea IS NULL OR pi.Id IS NOT NULL)
    GROUP BY s.IdExistencia, s.IdDireccion
)
UPDATE u SET CantidadKilos = u.CantidadKilos + usado.Kilos
FROM ubicacion_producto u
JOIN usado ON usado.IdExistencia = u.IdExistencia AND usado.IdDireccion = u.IdDireccion;");

            migrationBuilder.DropColumn(
                name: "CodigoHash",
                table: "solicitud_contrasena");

            migrationBuilder.DropColumn(
                name: "IntentosCodigo",
                table: "solicitud_contrasena");
        }
    }
}
