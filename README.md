# botzcore-cloudflare-plugin

El plugin «Cloudflare» de botzcore: guarda los datos de la persona en su propia cuenta de Cloudflare, donde no
dependen de ninguna de sus máquinas. Es uno de los oficiales: botzcore lo lista a todos por su enlace,
`https://github.com/JuanZea/botzcore-cloudflare-plugin/releases/latest/download`.

## Cómo funciona

- **Su programa de máquina** (`engine/`) monta en la cuenta de la persona, con un token que ella pega:
  - `botzcore-data` (`data.ts`), un Worker que ejecuta SQL y nada más. Habla lo de libSQL por HTTP que usan los
    motores (`POST /<base>/v3/pipeline`), y cada base (`<entorno>.<parte>`) es un Durable Object con su SQLite, que
    se crea la primera vez que se le pregunta. No retiene, no cuenta ni lista: eso lo escriben los motores en cada
    base. Las transacciones del motor (`BEGIN` … `COMMIT`/`ROLLBACK`) las hace con `transactionSync`, porque la SQLite
    de un Durable Object no acepta esas órdenes.
  - Un depósito de R2, `botzcore-data`, para los archivos, que los motores leen y escriben como S3 con un token de
    ese depósito solo (`botzcore-data-files`, uno a la vez), y una regla que borra lo apartado (`swept/`) a los 30
    días.
  - Lo monta una máquina y no la página porque Cloudflare no contesta a un navegador.
- **Su página** (`ui.ts`) apunta en botzcore los dos almacenes (`kit.stores`): el de las bases (`libsql`) y el de los
  archivos (`s3`). Mudar cada parte ahí es del núcleo, en Ajustes → «Datos».
- **Se pone al día solo**: mira el `plugin.json` del último release y, si su `data.mjs` es otro, lo baja, comprueba
  que sea el que dice ese `plugin.json` y se pone en su sitio. El programa de máquina lo baja de ahí mismo. Nada va
  firmado: se confía en él como en el plugin.
- **Conectar de nuevo sustituye** un `botzcore-data` de antes de 0.5.0, que guardaba los datos de otra manera, y lo
  que guardaba se pierde.

## Órdenes

Con el CLI de botzcore (`@botzcore/cli`, de momento desde `../botzcore-cli`):

| Orden | Qué hace |
|---|---|
| `bun run dev` | Lo sirve en `http://localhost:4747` para probarlo en el botzcore local (allí, `OFFICIAL_PLUGINS` en `cloud/.dev.vars`, o añadido en Ajustes → «Plugins») |
| `bun run check` | Su `plugin.json`, los tipos y las pruebas del programa |
| `bun run pack` | Lo deja en `dist/` como se publica, con el programa de esta máquina |

Publicar: subir `version` en `plugin.json` y empujar el tag `v<versión>`. El workflow compila el programa para los
cuatro sistemas y lo deja todo en el release.

## Sabido

- Nada de esto ha corrido aún contra un Cloudflare de verdad: crear el token del depósito
  (`/accounts/<cuenta>/tokens`, permiso «Workers R2 Storage Bucket Item Write») y la regla del depósito están hechos
  según la documentación de Cloudflare.
