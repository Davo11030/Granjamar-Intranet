# Copia los respaldos del SERVIDOR a la laptop (lo corre la tarea "Granjamar - Copia de respaldos" en la laptop, cada
# día a la 1 p.m. y al iniciar sesión; si la laptop estaba apagada, corre en cuanto se prende).
# Así hay una copia fuera del servidor: si se descompone o se lo roban, los respaldos siguen en la laptop.
param(
    # Carpeta compartida del servidor (la crea instalar-servidor.ps1). Cambia SERVIDOR por el nombre o la IP del equipo.
    [string]$Origen = "\\SERVIDOR\RespaldosGranjamar",
    [string]$Destino = "$env:USERPROFILE\Documents\Respaldos Granjamar",
    # En la laptop se guardan más días que en el servidor.
    [int]$Dias = 90
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $Destino | Out-Null
$log = Join-Path $Destino "copia.log"
function Anotar([string]$texto) {
    $linea = "{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $texto
    Add-Content -Path $log -Value $linea -Encoding UTF8
    Write-Output $linea
}
function Avisar([string]$texto) {
    # Ventana de aviso para que no pase desapercibido (solo si hay alguien con sesión abierta).
    try { & msg.exe $env:USERNAME /TIME:600 "Granjamar - respaldos: $texto" 2>$null } catch { }
}

try {
    if (-not (Test-Path $Origen)) { throw "No se encuentra $Origen (¿el servidor está prendido y en la misma red?)" }

    # Solo se copian las carpetas de respaldo que faltan; nada se borra aquí por estar o no en el servidor.
    & robocopy $Origen $Destino /E /XO /XF respaldo.log /R:2 /W:10 /NP /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy terminó con error $LASTEXITCODE" }

    # ¿El último respaldo del servidor es reciente?
    $ultimo = Get-ChildItem $Destino -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{4}$' } |
        Sort-Object Name -Descending | Select-Object -First 1
    if (-not $ultimo) { throw "Todavía no hay ningún respaldo en el servidor" }
    $fechaUltimo = [datetime]::ParseExact($ultimo.Name, "yyyy-MM-dd_HHmm", $null)
    if ($fechaUltimo -lt (Get-Date).AddDays(-2)) {
        Anotar "AVISO: el último respaldo es del $($ultimo.Name); el servidor no ha respaldado en más de 2 días"
        Avisar "el último respaldo del servidor es del $($ultimo.Name). Revisa respaldo.log en el servidor."
    }

    $limite = (Get-Date).AddDays(-$Dias)
    Get-ChildItem $Destino -Directory |
        Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{4}$' -and [datetime]::ParseExact($_.Name, "yyyy-MM-dd_HHmm", $null) -lt $limite } |
        ForEach-Object { Remove-Item $_.FullName -Recurse -Force; Anotar "Borrada copia vieja $($_.Name)" }

    Anotar "Copia al día (último respaldo: $($ultimo.Name))"
    exit 0
}
catch {
    Anotar "ERROR: $($_.Exception.Message)"
    Avisar "no se pudo copiar los respaldos: $($_.Exception.Message)"
    exit 1
}
