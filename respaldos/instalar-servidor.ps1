# Se corre UNA vez en el SERVIDOR, en PowerShell "Ejecutar como administrador":
#   powershell -ExecutionPolicy Bypass -File .\instalar-servidor.ps1 -UsuarioLectura respaldos
# Deja lista la carpeta de respaldos, los permisos, la carpeta compartida para la laptop y la tarea de cada noche.
param(
    [string]$Servidor = "localhost",
    [string]$Base = "EmpresaIntranet",
    [string]$Carpeta = "C:\Respaldos\Granjamar",
    [string]$CarpetaApi = "C:\Granjamar\API",
    # Usuario de Windows de ESTE equipo con el que la laptop entra a leer los respaldos (solo lectura).
    [Parameter(Mandatory = $true)][string]$UsuarioLectura,
    [string]$Hora = "23:00"
)
$ErrorActionPreference = "Stop"
$script = Join-Path $PSScriptRoot "respaldo-servidor.ps1"
if (-not (Test-Path $script)) { throw "No encuentro respaldo-servidor.ps1 junto a este archivo" }

# 1) Carpeta de respaldos. SQL Server escribe el .bak con la cuenta de su servicio: se le da permiso.
New-Item -ItemType Directory -Force -Path $Carpeta | Out-Null
$instancia = if ($Servidor -match '\\(.+)$') { $Matches[1] } else { "MSSQLSERVER" }
$cuentaSql = if ($instancia -eq "MSSQLSERVER") { "NT Service\MSSQLSERVER" } else { "NT Service\MSSQL`$$instancia" }
& icacls $Carpeta /grant "${cuentaSql}:(OI)(CI)M" | Out-Null
& icacls $Carpeta /grant "${UsuarioLectura}:(OI)(CI)RX" | Out-Null
Write-Output "Permisos de $Carpeta para $cuentaSql (escribir) y $UsuarioLectura (leer)"

# 2) La tarea corre como SYSTEM: necesita poder respaldar la base y verificar el respaldo.
$sql = @"
IF SUSER_ID(N'NT AUTHORITY\SYSTEM') IS NULL CREATE LOGIN [NT AUTHORITY\SYSTEM] FROM WINDOWS;
ALTER SERVER ROLE [dbcreator] ADD MEMBER [NT AUTHORITY\SYSTEM];
USE [$Base];
IF USER_ID(N'NT AUTHORITY\SYSTEM') IS NULL CREATE USER [NT AUTHORITY\SYSTEM] FOR LOGIN [NT AUTHORITY\SYSTEM];
ALTER ROLE [db_backupoperator] ADD MEMBER [NT AUTHORITY\SYSTEM];
"@
& sqlcmd -S $Servidor -E -C -b -Q $sql
if ($LASTEXITCODE -ne 0) { & sqlcmd -S $Servidor -E -b -Q $sql }
if ($LASTEXITCODE -ne 0) { throw "No se pudo dar permiso de respaldo a SYSTEM en SQL Server" }
Write-Output "SQL Server: SYSTEM puede respaldar $Base"

# 3) Carpeta compartida de solo lectura para la laptop.
if (-not (Get-SmbShare -Name "RespaldosGranjamar" -ErrorAction SilentlyContinue)) {
    New-SmbShare -Name "RespaldosGranjamar" -Path $Carpeta -ReadAccess $UsuarioLectura | Out-Null
}
Write-Output "Compartida como \\$env:COMPUTERNAME\RespaldosGranjamar (solo lectura para $UsuarioLectura)"

# 4) Tarea de cada noche. Si el equipo estaba apagado a esa hora, corre en cuanto se prende.
$accion = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Servidor `"$Servidor`" -Base `"$Base`" -Carpeta `"$Carpeta`" -CarpetaApi `"$CarpetaApi`""
$disparador = New-ScheduledTaskTrigger -Daily -At $Hora
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName "Granjamar - Respaldo" -Action $accion -Trigger $disparador -Settings $ajustes `
    -User "SYSTEM" -RunLevel Highest -Force | Out-Null
Write-Output "Tarea 'Granjamar - Respaldo' programada diario a las $Hora"

# 5) Primer respaldo ahora, para comprobar que todo funciona.
Start-ScheduledTask -TaskName "Granjamar - Respaldo"
Write-Output "Primer respaldo en curso. En un minuto revisa $Carpeta\respaldo.log"
