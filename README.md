# botzcore-cloudflare-plugin

El plugin «Cloudflare» de botzcore: guarda los datos de la persona en su propia cuenta de Cloudflare, donde no
dependen de ninguna de sus máquinas. Es uno de los oficiales: botzcore lo lista a todos por su enlace,
`https://github.com/JuanZea/botzcore-cloudflare-plugin/releases/latest/download`.

## Cómo funciona

- **Su programa de máquina** (`engine/`) monta en la cuenta de la persona un programa pequeño, `botzcore-data`
  (`house.ts`), con un token que la persona pega y que solo ese programa se queda. Lo monta una máquina y no la
  página porque Cloudflare no contesta a un navegador.
- **Su página** (`ui.ts`) le apunta a botzcore dónde contesta. Mudar los datos ahí es del núcleo, en Ajustes →
  «Datos».
- `botzcore-data` guarda la base de los bots y, al lado, una por cada app (se le pregunta con `base`; cada una es
  otro objeto con su SQLite, que se crea solo la primera vez), y quien lo retiene para mudar las retiene todas.
- **Se pone al día solo**: mira el `plugin.json` del último release y, si su `house.mjs` es otro, lo baja, comprueba
  que sea el que dice ese `plugin.json` y se pone en su sitio. El programa de máquina lo baja de ahí mismo. Nada va
  firmado: se confía en él como en el plugin.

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

- Un `botzcore-data` de antes de 0.4.0 busca su versión nueva en botzcore, firmada, y ya no la encuentra: se queda
  como está hasta que su persona lo vuelve a conectar desde la página del plugin.
