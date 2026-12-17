using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Empresa.Intranet.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class InventarioRendimientosYProveedores : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "EsRendimiento",
                table: "existencia",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "EsProveedor",
                table: "empresa",
                type: "bit",
                nullable: false,
                defaultValue: false);

            // A las empresas de resguardo (BBR) ya se les compraba: siguen siendo proveedor. Las demás se marcan a mano
            // en Admin -> Empresas (a China se le compra por Entradas, con pedimento).
            migrationBuilder.Sql("UPDATE empresa SET EsProveedor = 1 WHERE Tipo = 'Resguardo';");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EsRendimiento",
                table: "existencia");

            migrationBuilder.DropColumn(
                name: "EsProveedor",
                table: "empresa");
        }
    }
}
