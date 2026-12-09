# botzcore-cloudflare-plugin

El plugin «Cloudflare» de botzcore: guarda las bases de la persona en su propia cuenta de Cloudflare, donde no
dependen de ninguna de sus máquinas, y una copia de sus archivos adjuntos, que viven en una máquina suya. Es uno de los oficiales: botzcore lo lista a todos por su enlace,
`https://github.com/JuanZea/botzcore-cloudflare-plugin/releases/latest/download`.

## Cómo funciona

- **Su programa de máquina** (`engine/`) monta en la cuenta de la persona, con un token que ella pega:
  - `botzcore-data` (`data.ts`), un Worker que ejecuta SQL y nada más. Habla lo de libSQL por HTTP que usan los
    motores (`POST /<base>/v3/pipeline`), y cada base (`<entorno>.<parte>`) es un Durable Object con su SQLite, que
    se crea la primera vez que se le pregunta. No retiene, no cuenta ni lista: eso lo escriben los motores en cada
    base. Las transacciones del motor (`BEGIN` … `COMMIT`/`ROLLBACK`) las hace con `transactionSync`, porque la SQLite
    de un Durable Object no acepta esas órdenes. Tampoco deja leer `PRAGMA page_count`, que es como un motor
    pregunta cuánto pesa una base: lo contesta él, con lo que Cloudflare dice que pesa (`databaseSize`).
  - Un depósito de R2, `botzcore-data`, para la copia de los archivos, que los motores leen y escriben como S3 con un
    token de ese depósito solo (`botzcore-data-files`, uno a la vez), y una regla que borra lo apartado (`swept/`) a
    los 30 días. Cada motor sube ahí lo que se adjunta y baja lo que le falte cuando le hace falta.
  - Lo monta una máquina y no la página porque Cloudflare no contesta a un navegador.
- **Su página** (`ui.ts`) apunta en botzcore los dos almacenes (`kit.stores`): el de las bases (`libsql`) y el de la
  copia de los archivos (`s3`). Mudar cada base ahí es del núcleo, en Ajustes → «Datos»; los archivos no se mudan:
  con el almacén apuntado, la copia empieza sola.
- **0.6.0 no montaba el depósito**, y 0.7.0 lo vuelve a montar: el que ya estaba en la cuenta se aprovecha.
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

