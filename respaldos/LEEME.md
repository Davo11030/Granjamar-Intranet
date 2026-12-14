# Respaldos automáticos de Granjamar

Cada noche el **servidor** respalda todo y durante el día tu **laptop** se trae una copia. Así, si el servidor se
descompone o se lo roban, los respaldos siguen en la laptop.

| Qué | Dónde se guarda | Cuánto tiempo |
|---|---|---|
| Base de datos (`EmpresaIntranet.bak`, verificada) | Servidor: `C:\Respaldos\Granjamar\<fecha>` | 30 días |
| Pedimentos y facturas (`Archivos`) | Misma carpeta | 30 días |
| `appsettings.json` (clave JWT, correo) | Misma carpeta | 30 días |
| Copia de todo lo anterior | Laptop: `Documentos\Respaldos Granjamar` | 90 días |

> Los respaldos llevan **todos los datos y las contraseñas de la configuración**: la carpeta compartida es de solo
> lectura y solo para el usuario que indiques.

## Instalación (una sola vez)

**En el servidor** (PowerShell como administrador, desde esta carpeta):

1. Crea un usuario de Windows solo para leer respaldos, por ejemplo `respaldos`, con contraseña:
   `net user respaldos * /add`
2. Corre:
   `powershell -ExecutionPolicy Bypass -File .\instalar-servidor.ps1 -UsuarioLectura respaldos`
   - Si la base está en SQL Express agrega `-Servidor "localhost\SQLEXPRESS"`.
   - Si la API no está en `C:\Granjamar\API` agrega `-CarpetaApi "<carpeta de la API>"`.
3. Revisa `C:\Respaldos\Granjamar\respaldo.log`: debe decir "Respaldo … terminado".

**En la laptop** (PowerShell normal, desde esta carpeta):

`powershell -ExecutionPolicy Bypass -File .\instalar-laptop.ps1 -EquipoServidor <NOMBRE-DEL-SERVIDOR> -UsuarioLectura respaldos`

Te pide la contraseña del usuario `respaldos` y la guarda en Windows. Revisa `Documentos\Respaldos Granjamar\copia.log`.
Si el servidor deja de respaldar más de 2 días, la laptop te muestra un aviso.

## Comprobar que los respaldos sirven (una vez al mes)

En el servidor, como administrador: `powershell -ExecutionPolicy Bypass -File .\probar-restauracion.ps1`

Restaura el último respaldo en una base aparte, cuenta ventas, entradas y usuarios, y la borra. La base real no se toca.

## Restaurar de verdad (si se perdió la base)

1. Detén la API (servicio `Granjamar` o su ventana).
2. En el servidor, como administrador:
   `sqlcmd -S localhost -E -C -Q "RESTORE DATABASE [EmpresaIntranet] FROM DISK = N'C:\Respaldos\Granjamar\<fecha>\EmpresaIntranet.bak' WITH REPLACE"`
3. Copia `Archivos` del mismo respaldo a la carpeta de la API (y `appsettings.json` si se perdió).
4. Arranca la API.

En un equipo nuevo: instala SQL Server, restaura igual y sigue los pasos de "En producción" del README principal.
