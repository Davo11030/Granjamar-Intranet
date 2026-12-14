# Se corre UNA vez en la LAPTOP, en PowerShell normal (no hace falta administrador):
#   powershell -ExecutionPolicy Bypass -File .\instalar-laptop.ps1 -EquipoServidor NOMBRE-DEL-SERVIDOR -UsuarioLectura respaldos
# Guarda la contraseña para entrar a la carpeta compartida y programa la copia diaria a la laptop.
param(
    [Parameter(Mandatory = $true)][string]$EquipoServidor,
    [Parameter(Mandatory = $true)][string]$UsuarioLectura,
    [string]$Destino = "$env:USERPROFILE\Documents\Respaldos Granjamar",
    [string]$Hora = "13:00"
)
$ErrorActionPreference = "Stop"
$script = Join-Path $PSScriptRoot "copiar-a-laptop.ps1"
if (-not (Test-Path $script)) { throw "No encuentro copiar-a-laptop.ps1 junto a este archivo" }
$origen = "\\$EquipoServidor\RespaldosGranjamar"

# 1) Credencial guardada en el Administrador de credenciales de Windows (la contraseña no queda en ningún archivo).
$cred = Get-Credential -UserName "$EquipoServidor\$UsuarioLectura" -Message "Contraseña de $UsuarioLectura en $EquipoServidor"
& cmdkey /add:$EquipoServidor /user:$($cred.UserName) /pass:$($cred.GetNetworkCredential().Password) | Out-Null
if (-not (Test-Path $origen)) { throw "No pude abrir $origen. Revisa el nombre del servidor, el usuario y que estén en la misma red." }
Write-Output "Acceso a $origen comprobado"

# 2) Tarea: diario a la hora indicada y cada vez que inicias sesión; si la laptop estaba apagada, corre al prenderla.
$accion = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Origen `"$origen`" -Destino `"$Destino`""
$disparadores = @((New-ScheduledTaskTrigger -Daily -At $Hora), (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME))
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "Granjamar - Copia de respaldos" -Action $accion -Trigger $disparadores -Settings $ajustes -Force | Out-Null
Write-Output "Tarea 'Granjamar - Copia de respaldos' programada (diario $Hora y al iniciar sesión)"

Start-ScheduledTask -TaskName "Granjamar - Copia de respaldos"
Write-Output "Primera copia en curso. Revisa $Destino\copia.log"
