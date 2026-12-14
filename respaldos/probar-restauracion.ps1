# Prueba que un respaldo SÍ sirve (recomendado una vez al mes). No toca la base real: restaura el respaldo en una base
# aparte (EmpresaIntranet_Prueba), cuenta lo que hay y la borra. Correr en el servidor como administrador:
#   powershell -ExecutionPolicy Bypass -File .\probar-restauracion.ps1
# Sin -Bak usa el respaldo más reciente de -Carpeta.
param(
    [string]$Servidor = "localhost",
    [string]$Carpeta = "C:\Respaldos\Granjamar",
    [string]$Bak = "",
    [string]$BasePrueba = "EmpresaIntranet_Prueba"
)
$ErrorActionPreference = "Stop"
function Sql([string]$q) {
    $r = & sqlcmd -S $Servidor -E -C -b -h -1 -W -s "|" -Q $q 2>&1
    if ($LASTEXITCODE -ne 0 -and ($r -join ' ') -match "-C|Unknown Option|unknown shorthand") { $r = & sqlcmd -S $Servidor -E -b -h -1 -W -s "|" -Q $q 2>&1 }
    if ($LASTEXITCODE -ne 0) { throw ($r -join ' ') }
    # Solo las líneas de resultado (no avisos que sqlcmd mande por la salida de error).
    return @($r | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { "$_" })
}
if (-not $Bak) {
    $ultimo = Get-ChildItem $Carpeta -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{4}$' } | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $ultimo) { throw "No hay respaldos en $Carpeta" }
    $Bak = (Get-ChildItem $ultimo.FullName -Filter *.bak | Select-Object -First 1).FullName
}
Write-Output "Restaurando $Bak en $BasePrueba…"

# Los archivos de la base de prueba van junto a los de las demás bases, con otro nombre.
$datos = (Sql "SET NOCOUNT ON; SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(400))" | Select-Object -First 1).Trim()
$logs = (Sql "SET NOCOUNT ON; SELECT CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(400))" | Select-Object -First 1).Trim()
$lista = Sql "SET NOCOUNT ON; RESTORE FILELISTONLY FROM DISK = N'$Bak'"
$mover = @()
foreach ($l in $lista) {
    # Columnas separadas con | : nombre lógico | ruta física (puede llevar espacios) | tipo (D datos, L log) | …
    $c = "$l" -split '\|'
    if ($c.Count -lt 3 -or $c[2] -notin @('D', 'L')) { continue }
    $esLog = $c[2] -eq 'L'
    $mover += "MOVE N'$($c[0])' TO N'$(if ($esLog) { $logs } else { $datos })$BasePrueba$(if ($esLog) { '_log.ldf' } else { '.mdf' })'"
}
Sql "RESTORE DATABASE [$BasePrueba] FROM DISK = N'$Bak' WITH REPLACE, $($mover -join ', ')" | Out-Null
$cuenta = Sql "SET NOCOUNT ON; SELECT CONCAT('Ventas: ', (SELECT COUNT(*) FROM [$BasePrueba].dbo.venta), ' · Entradas: ', (SELECT COUNT(*) FROM [$BasePrueba].dbo.compras), ' · Usuarios: ', (SELECT COUNT(*) FROM [$BasePrueba].dbo.usuario))"
Write-Output "El respaldo se restauró bien. $($cuenta | Select-Object -First 1)"
Sql "DROP DATABASE [$BasePrueba]" | Out-Null
Write-Output "Base de prueba borrada. La base real no se tocó."
