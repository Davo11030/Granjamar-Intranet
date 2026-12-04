using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Empresa.Intranet.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class MovimientosResguardo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "movimiento_resguardo",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IdEmpresa = table.Column<long>(type: "bigint", nullable: false),
                    Tipo = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    IdHistorialMovimiento = table.Column<long>(type: "bigint", nullable: false),
                    IdCompra = table.Column<long>(type: "bigint", nullable: true),
                    IdDireccionDestino = table.Column<long>(type: "bigint", nullable: false),
                    FechaRequerida = table.Column<DateTime>(type: "date", nullable: true),
                    HoraCita = table.Column<string>(type: "nvarchar(10)", maxLength: 10, nullable: true),
                    Autoriza = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    Compania = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    PlacasCaja = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: true),
                    PlacasTracto = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: true),
                    Chofer = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    Transporte = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    Factura = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: true),
                    Observaciones = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    Activo = table.Column<bool>(type: "bit", nullable: false),
                    FechaCancelacion = table.Column<DateTime>(type: "datetime2", nullable: true),
                    IdUsuarioCancelacion = table.Column<long>(type: "bigint", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_movimiento_resguardo", x => x.Id);
                    table.ForeignKey(
                        name: "FK_movimiento_resguardo_compras_IdCompra",
                        column: x => x.IdCompra,
                        principalTable: "compras",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_movimiento_resguardo_direccion_IdDireccionDestino",
                        column: x => x.IdDireccionDestino,
                        principalTable: "direccion",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_movimiento_resguardo_empresa_IdEmpresa",
                        column: x => x.IdEmpresa,
                        principalTable: "empresa",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_movimiento_resguardo_historial_movimiento_IdHistorialMovimiento",
                        column: x => x.IdHistorialMovimiento,
                        principalTable: "historial_movimiento",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "movimiento_resguardo_detalle",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    IdMovimiento = table.Column<long>(type: "bigint", nullable: false),
                    IdExistencia = table.Column<long>(type: "bigint", nullable: false),
                    IdDireccionOrigen = table.Column<long>(type: "bigint", nullable: true),
                    CodigoProducto = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    Descripcion = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    Lote = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CajasPorTarima = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    Tarimas = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    Cajas = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true),
                    Kilos = table.Column<decimal>(type: "decimal(18,3)", precision: 18, scale: 3, nullable: false),
                    Almacenaje = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    PrecioKilo = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_movimiento_resguardo_detalle", x => x.Id);
                    table.ForeignKey(
                        name: "FK_movimiento_resguardo_detalle_direccion_IdDireccionOrigen",
                        column: x => x.IdDireccionOrigen,
                        principalTable: "direccion",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_movimiento_resguardo_detalle_existencia_IdExistencia",
                        column: x => x.IdExistencia,
                        principalTable: "existencia",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_movimiento_resguardo_detalle_movimiento_resguardo_IdMovimiento",
                        column: x => x.IdMovimiento,
                        principalTable: "movimiento_resguardo",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_movimiento_resguardo_IdCompra",
                table: "movimiento_resguardo",
                column: "IdCompra");

            migrationBuilder.CreateIndex(
                name: "IX_movimiento_resguardo_IdDireccionDestino",
                table: "movimiento_resguardo",
                column: "IdDireccionDestino");

            migrationBuilder.CreateIndex(
                name: "IX_movimiento_resguardo_IdEmpresa_Tipo",
                table: "movimiento_resguardo",
                columns: new[] { "IdEmpresa", "Tipo" });

            migrationBuilder.CreateIndex(
                name: "IX_movimiento_resguardo_IdHistorialMovimiento",
                table: "movimiento_resguardo",
                column: "IdHistorialMovimiento");

            migrationBuilder.CreateIndex(
                name: "IX_movimiento_resguardo_detalle_IdDireccionOrigen",
                table: "movimiento_resguardo_detalle",
                column: "IdDireccionOrigen");

            migrationBuilder.CreateIndex(
                name: "IX_movimiento_resguardo_detalle_IdExistencia",
                table: "movimiento_resguardo_detalle",
                column: "IdExistencia");

            migrationBuilder.CreateIndex(
                name: "IX_movimiento_resguardo_detalle_IdMovimiento",
                table: "movimiento_resguardo_detalle",
                column: "IdMovimiento");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "movimiento_resguardo_detalle");

            migrationBuilder.DropTable(
                name: "movimiento_resguardo");
        }
    }
}
