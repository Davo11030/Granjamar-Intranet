# Respaldo diario de Granjamar en el SERVIDOR (lo corre la tarea programada "Granjamar - Respaldo", 11 p.m.).
# Guarda en una carpeta con la fecha: la base de datos (.bak verificado), la carpeta Archivos (pedimentos y facturas)
# y appsettings.json (clave JWT, contraseña del correo). Borra los respaldos con más de $Dias días.
# Si algo falla, termina con error (la tarea queda marcada como fallida) y lo anota en respaldo.log.
param(
    # Instancia de SQL Server: "localhost" (instancia normal) o "localhost\SQLEXPRESS" (SQL Express).
    [string]$Servidor = "localhost",
    [string]$Base = "EmpresaIntranet",
    # Carpeta donde quedan los respaldos (la que se comparte para que la laptop los copie).
    [string]$Carpeta = "C:\Respaldos\Granjamar",
    # Carpeta de la API: ahí están Archivos\ y appsettings.json.
    [string]$CarpetaApi = "C:\Granjamar\API",
    [int]$Dias = 30
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $Carpeta | Out-Null
$log = Join-Path $Carpeta "respaldo.log"
function Anotar([string]$texto) {
    $linea = "{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $texto
    Add-Content -Path $log -Value $linea -Encoding UTF8
    Write-Output $linea
}

try {
    $fecha = Get-Date -Format "yyyy-MM-dd_HHmm"
    $destino = Join-Path $Carpeta $fecha
    New-Item -ItemType Directory -Force -Path $destino | Out-Null
    $bak = Join-Path $destino "$Base.bak"

    # 1) Base de datos: respaldo completo con suma de verificación y después se comprueba que se puede leer.
    #    SQL Server escribe el archivo con su propia cuenta: esa cuenta necesita permiso en $Carpeta (lo da instalar-servidor.ps1).
    $sql = "BACKUP DATABASE [$Base] TO DISK = N'$bak' WITH INIT, CHECKSUM, NAME = N'Granjamar $fecha'; " +
           "RESTORE VERIFYONLY FROM DISK = N'$bak' WITH CHECKSUM;"
    $salida = & sqlcmd -S $Servidor -E -C -b -Q $sql 2>&1
    # Un sqlcmd viejo no conoce -C (confiar en el certificado del servidor): entonces se repite sin él.
    if ($LASTEXITCODE -ne 0 -and ($salida -join ' ') -match "-C|Unknown Option|unknown shorthand") {
        $salida = & sqlcmd -S $Servidor -E -b -Q $sql 2>&1
    }
    if ($LASTEXITCODE -ne 0) { throw "sqlcmd falló: $($salida -join ' ')" }
    $mb = [math]::Round((Get-Item $bak).Length / 1MB, 1)
    Anotar "Base $Base respaldada y verificada ($mb MB)"

    # 2) Archivos subidos (pedimentos, facturas). robocopy: 0-7 = bien, 8 o más = error.
    $archivos = Join-Path $CarpetaApi "Archivos"
    if (Test-Path $archivos) {
        & robocopy $archivos (Join-Path $destino "Archivos") /E /R:2 /W:5 /NP /NFL /NDL /NJH /NJS | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "No se pudo copiar $archivos (robocopy $LASTEXITCODE)" }
        Anotar "Archivos copiados"
    } else {
        Anotar "AVISO: no existe $archivos (revisa CarpetaApi)"
    }

    # 3) Configuración (no está en git).
    $config = Join-Path $CarpetaApi "appsettings.json"
    if (Test-Path $config) { Copy-Item $config $destino; Anotar "appsettings.json copiado" }
    else { Anotar "AVISO: no existe $config (revisa CarpetaApi)" }

    # 4) Se borran los respaldos viejos (solo carpetas con forma de fecha, nunca otra cosa).
    $limite = (Get-Date).AddDays(-$Dias)
    Get-ChildItem $Carpeta -Directory |
        Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{4}$' -and [datetime]::ParseExact($_.Name, "yyyy-MM-dd_HHmm", $null) -lt $limite } |
        ForEach-Object { Remove-Item $_.FullName -Recurse -Force; Anotar "Borrado respaldo viejo $($_.Name)" }

    Set-Content -Path (Join-Path $Carpeta "ULTIMO-RESPALDO-OK.txt") -Value $fecha -Encoding UTF8
    Anotar "Respaldo $fecha terminado"
    exit 0
}
catch {
    Anotar "ERROR: $($_.Exception.Message)"
    exit 1
}
