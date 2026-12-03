using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Empresa.Intranet.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class FoliosSinSaltos : Migration
    {
        /// <inheritdoc />
        // SQL Server guarda en caché los siguientes valores de IDENTITY; si el servidor se reinicia (o se apaga la PC) esos
        // valores se pierden y los folios saltan ~1000/10000 (venta 3 → 10002). Sin caché cada id se asigna en orden.
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("ALTER DATABASE SCOPED CONFIGURATION SET IDENTITY_CACHE = OFF;", suppressTransaction: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("ALTER DATABASE SCOPED CONFIGURATION SET IDENTITY_CACHE = ON;", suppressTransaction: true);
        }
    }
}
