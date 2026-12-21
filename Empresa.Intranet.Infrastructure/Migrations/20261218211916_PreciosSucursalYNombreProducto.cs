using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Empresa.Intranet.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class PreciosSucursalYNombreProducto : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_especie_claves_sat_CodigoClaveSat",
                table: "especie");

            migrationBuilder.AlterColumn<decimal>(
                name: "PrecioKilo",
                table: "producto",
                type: "decimal(10,2)",
                precision: 10,
                scale: 2,
                nullable: true,
                oldClrType: typeof(decimal),
                oldType: "decimal(10,2)",
                oldPrecision: 10,
                oldScale: 2);

            // Precio 0 = sin precio: ahora se guarda vacío (no se puede vender hasta tener uno).
            migrationBuilder.Sql("UPDATE producto SET PrecioKilo = NULL WHERE PrecioKilo = 0");

            // El nombre para mostrar (especie + presentación + marca + talla + peso) lo llena la API al arrancar.
            migrationBuilder.AddColumn<string>(
                name: "Nombre",
                table: "producto",
                type: "nvarchar(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "CodigoClaveSat",
                table: "especie",
                type: "nvarchar(450)",
                nullable: true,
                oldClrType: typeof(string),
                oldType: "nvarchar(450)");

            migrationBuilder.CreateTable(
                name: "precio_sucursal",
                columns: table => new
                {
                    CodigoProducto = table.Column<string>(type: "nvarchar(450)", nullable: false),
                    IdDireccion = table.Column<long>(type: "bigint", nullable: false),
                    PrecioKilo = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_precio_sucursal", x => new { x.CodigoProducto, x.IdDireccion });
                    table.ForeignKey(
                        name: "FK_precio_sucursal_direccion_IdDireccion",
                        column: x => x.IdDireccion,
                        principalTable: "direccion",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_precio_sucursal_producto_CodigoProducto",
                        column: x => x.CodigoProducto,
                        principalTable: "producto",
                        principalColumn: "Codigo",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_precio_sucursal_IdDireccion",
                table: "precio_sucursal",
                column: "IdDireccion");

            migrationBuilder.AddForeignKey(
                name: "FK_especie_claves_sat_CodigoClaveSat",
                table: "especie",
                column: "CodigoClaveSat",
                principalTable: "claves_sat",
                principalColumn: "Codigo");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_especie_claves_sat_CodigoClaveSat",
                table: "especie");

            migrationBuilder.DropTable(
                name: "precio_sucursal");

            migrationBuilder.DropColumn(
                name: "Nombre",
                table: "producto");

            migrationBuilder.AlterColumn<decimal>(
                name: "PrecioKilo",
                table: "producto",
                type: "decimal(10,2)",
                precision: 10,
                scale: 2,
                nullable: false,
                defaultValue: 0m,
                oldClrType: typeof(decimal),
                oldType: "decimal(10,2)",
                oldPrecision: 10,
                oldScale: 2,
                oldNullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "CodigoClaveSat",
                table: "especie",
                type: "nvarchar(450)",
                nullable: false,
                defaultValue: "",
                oldClrType: typeof(string),
                oldType: "nvarchar(450)",
                oldNullable: true);

            migrationBuilder.AddForeignKey(
                name: "FK_especie_claves_sat_CodigoClaveSat",
                table: "especie",
                column: "CodigoClaveSat",
                principalTable: "claves_sat",
                principalColumn: "Codigo",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
