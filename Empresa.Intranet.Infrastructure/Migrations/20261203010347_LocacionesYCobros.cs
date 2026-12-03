using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Empresa.Intranet.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class LocacionesYCobros : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "IdDireccion",
                table: "venta",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "IdDireccion",
                table: "usuario",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Cuenta",
                table: "direccion",
                type: "nvarchar(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SerieFactura",
                table: "direccion",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SerieRemision",
                table: "direccion",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "pago_venta",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IdVenta = table.Column<long>(type: "bigint", nullable: false),
                    Fecha = table.Column<DateTime>(type: "datetime2", nullable: false),
                    IdUsuario = table.Column<long>(type: "bigint", nullable: false),
                    FormaPago = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    Monto = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    MontoDolares = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    TipoCambio = table.Column<decimal>(type: "decimal(10,4)", precision: 10, scale: 4, nullable: true),
                    DeContado = table.Column<bool>(type: "bit", nullable: false),
                    Cuenta = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: true),
                    Activo = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_pago_venta", x => x.Id);
                    table.ForeignKey(
                        name: "FK_pago_venta_usuario_IdUsuario",
                        column: x => x.IdUsuario,
                        principalTable: "usuario",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_pago_venta_venta_IdVenta",
                        column: x => x.IdVenta,
                        principalTable: "venta",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "pago_venta_factura",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IdPago = table.Column<long>(type: "bigint", nullable: false),
                    SerieFactura = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    Factura = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: true),
                    SerieRemision = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    Remision = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: true),
                    Importe = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    Orden = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_pago_venta_factura", x => x.Id);
                    table.ForeignKey(
                        name: "FK_pago_venta_factura_pago_venta_IdPago",
                        column: x => x.IdPago,
                        principalTable: "pago_venta",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_venta_IdDireccion",
                table: "venta",
                column: "IdDireccion");

            migrationBuilder.CreateIndex(
                name: "IX_usuario_IdDireccion",
                table: "usuario",
                column: "IdDireccion");

            migrationBuilder.CreateIndex(
                name: "IX_pago_venta_Fecha",
                table: "pago_venta",
                column: "Fecha");

            migrationBuilder.CreateIndex(
                name: "IX_pago_venta_IdUsuario",
                table: "pago_venta",
                column: "IdUsuario");

            migrationBuilder.CreateIndex(
                name: "IX_pago_venta_IdVenta",
                table: "pago_venta",
                column: "IdVenta");

            migrationBuilder.CreateIndex(
                name: "IX_pago_venta_factura_IdPago",
                table: "pago_venta_factura",
                column: "IdPago");

            migrationBuilder.AddForeignKey(
                name: "FK_usuario_direccion_IdDireccion",
                table: "usuario",
                column: "IdDireccion",
                principalTable: "direccion",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_venta_direccion_IdDireccion",
                table: "venta",
                column: "IdDireccion",
                principalTable: "direccion",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            // Ventas que ya existían: su locación es la bodega de la que salió su primer renglón.
            migrationBuilder.Sql(@"
UPDATE v SET IdDireccion = (SELECT TOP 1 d.IdDireccion FROM detalle_movimiento d
                            WHERE d.IdHistorial = v.IdHistorial AND d.IdDireccion IS NOT NULL ORDER BY d.Id)
FROM venta v WHERE v.IdDireccion IS NULL;");

            // Y las de contado ya cobradas entran al corte con su fecha y su cajero (como el corte anterior). Las de
            // crédito o pendientes quedan con saldo hasta que se registre su pago.
            migrationBuilder.Sql(@"
INSERT INTO pago_venta (IdVenta, Fecha, IdUsuario, FormaPago, Monto, DeContado, Activo)
SELECT v.Id, h.FechaRegistro, h.IdUsuario, LEFT(fp.Nombre, 30), v.Total, 1, 1
FROM venta v
JOIN historial_movimiento h ON h.Id = v.IdHistorial
JOIN forma_pago fp ON fp.Id = v.IdFormaPago
WHERE v.Activo = 1 AND v.Total > 0
  AND fp.Nombre NOT LIKE 'Cr_dito%' AND fp.Nombre NOT LIKE 'Pendiente%'
  AND NOT EXISTS (SELECT 1 FROM pago_venta p WHERE p.IdVenta = v.Id);");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_usuario_direccion_IdDireccion",
                table: "usuario");

            migrationBuilder.DropForeignKey(
                name: "FK_venta_direccion_IdDireccion",
                table: "venta");

            migrationBuilder.DropTable(
                name: "pago_venta_factura");

            migrationBuilder.DropTable(
                name: "pago_venta");

            migrationBuilder.DropIndex(
                name: "IX_venta_IdDireccion",
                table: "venta");

            migrationBuilder.DropIndex(
                name: "IX_usuario_IdDireccion",
                table: "usuario");

            migrationBuilder.DropColumn(
                name: "IdDireccion",
                table: "venta");

            migrationBuilder.DropColumn(
                name: "IdDireccion",
                table: "usuario");

            migrationBuilder.DropColumn(
                name: "Cuenta",
                table: "direccion");

            migrationBuilder.DropColumn(
                name: "SerieFactura",
                table: "direccion");

            migrationBuilder.DropColumn(
                name: "SerieRemision",
                table: "direccion");
        }
    }
}
