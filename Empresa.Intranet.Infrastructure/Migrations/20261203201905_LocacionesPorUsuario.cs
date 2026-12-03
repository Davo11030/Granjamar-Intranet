using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Empresa.Intranet.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class LocacionesPorUsuario : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "usuario_direccion",
                columns: table => new
                {
                    IdUsuario = table.Column<long>(type: "bigint", nullable: false),
                    IdDireccion = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_usuario_direccion", x => new { x.IdUsuario, x.IdDireccion });
                    table.ForeignKey(
                        name: "FK_usuario_direccion_direccion_IdDireccion",
                        column: x => x.IdDireccion,
                        principalTable: "direccion",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_usuario_direccion_usuario_IdUsuario",
                        column: x => x.IdUsuario,
                        principalTable: "usuario",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_usuario_direccion_IdDireccion",
                table: "usuario_direccion",
                column: "IdDireccion");

            // La locación única que ya tenía cada usuario pasa a ser su primera locación.
            migrationBuilder.Sql(@"INSERT INTO usuario_direccion (IdUsuario, IdDireccion)
SELECT Id, IdDireccion FROM usuario WHERE IdDireccion IS NOT NULL;");

            migrationBuilder.DropForeignKey(
                name: "FK_usuario_direccion_IdDireccion",
                table: "usuario");

            migrationBuilder.DropIndex(
                name: "IX_usuario_IdDireccion",
                table: "usuario");

            migrationBuilder.DropColumn(
                name: "IdDireccion",
                table: "usuario");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "IdDireccion",
                table: "usuario",
                type: "bigint",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_usuario_IdDireccion",
                table: "usuario",
                column: "IdDireccion");

            migrationBuilder.AddForeignKey(
                name: "FK_usuario_direccion_IdDireccion",
                table: "usuario",
                column: "IdDireccion",
                principalTable: "direccion",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.Sql(@"UPDATE u SET IdDireccion = (SELECT MIN(l.IdDireccion) FROM usuario_direccion l WHERE l.IdUsuario = u.Id)
FROM usuario u;");

            migrationBuilder.DropTable(
                name: "usuario_direccion");
        }
    }
}
