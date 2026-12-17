# Alpha Bot

Bot de Discord para Alpha Hub: bienvenida, verificación por botón, reaction roles, moderación, seguridad, Anti-Raid, AutoMod, tickets privados y diagnóstico.

## Requisitos

- Node.js 20 o superior (discord.js 14).
- Una aplicación/bot creado en Discord Developer Portal.
- Variables configuradas en `.env` a partir de `.env.example`.

## Intents de Discord

En **Developer Portal → Bot → Privileged Gateway Intents**, habilitá:
- Server Members Intent
- Presence Intent
- Message Content Intent

Son necesarios para bienvenida/miembros, presencia de usuarios activos y análisis de contenido de AutoMod. Si alguno falta, esas funciones pueden no funcionar correctamente.

## Permisos del bot

Invitalo con los permisos mínimos que necesite: View Channels, Send Messages, Embed Links, Manage Messages, Manage Roles, Kick Members, Ban Members, Moderate Members, View Audit Log y Manage Channels. La jerarquía de roles de Discord sigue aplicando: el rol del bot debe estar por encima de los roles que administra.

## Configuración

Copiá `.env.example` a `.env` y completá:
- `TOKEN`, `GUILD_ID`, `WELCOME_CHANNEL_ID`, `MEMBER_ROLE_ID`, `TICKETS_PANEL_CHANNEL_ID` (canal existente donde se publica el panel) y `TICKETS_CATEGORY_ID` (categoría donde se crean los tickets privados).
- `SECURITY_LOG_CHANNEL_ID` para alertas. `MOD_LOG_CHANNEL_ID` es opcional y permite separar los registros de moderación (si queda vacío, se reutiliza el canal de seguridad). Si queda vacío, se intenta usar el canal del sistema.
- `ANTI_RAID_THRESHOLD`: cantidad de entradas humanas en 60 segundos que genera alerta (no banea).\n- `ANTI_NUKE_THRESHOLD`, `ANTI_NUKE_WINDOW_SECONDS` y `ANTI_ALT_ACCOUNT_AGE_DAYS`: umbrales de alertas preventivas ante acciones destructivas en ráfaga y cuentas nuevas.
- `AUTOMOD_MENTION_LIMIT`, `AUTOMOD_SPAM_LIMIT`, `AUTOMOD_BLOCKED_TERMS`.
- `ACTIVITY_UPDATE_SECONDS`: intervalo de actualización de la presencia.

Nunca publiques el archivo `.env` ni compartas el token.

## Tickets de soporte y feedback

Al iniciar, Alpha Bot publica el panel en el canal existente indicado por `TICKETS_PANEL_CHANNEL_ID` (por defecto, el canal de soporte de Alpha Hub). No crea un canal de panel nuevo. El panel incluye un botón verde **Abrir ticket** con icono 🎫, similar al botón de aceptación de reglas; los miembros pueden ver y pulsar el botón, pero no enviar mensajes en el canal. Cada reacción válida crea un canal privado para la persona, el dueño, el bot y los roles que tengan permisos de administración/moderación. Si ya hay un ticket abierto para esa persona, no se crea otro. El botón **Cerrar conversación** permite al usuario que abrió el ticket, al staff autorizado o al dueño cerrarlo; el bot avisa y elimina el canal a los 5 segundos. El bot necesita Manage Channels, View Channel, Send Messages, Embed Links, Read Message History.

## Comandos

- `/setup-reglas`, `/reaccion-rol`, `/quitar-reaccion-rol`
- `/kick`, `/ban`, `/timeout`, `/clear`
- `/diagnostico`, `/seguridad`, `/warn`, `/warnings`, `/historial`, `/case`, `/clear-warnings`, `/modstats`, `/botinfo`, `/estado`, `/config`

## Validación local

```bash
npm ci
npm run check
npm test
npm start
```

Las pruebas automatizadas simulan las reglas de Anti-Raid y AutoMod sin conectarse a Discord. La prueba real de permisos, intents, presencia y acciones requiere ejecutar el bot en un servidor de prueba.

## Seguridad y límites deliberados

- Anti-Raid alerta sobre una posible entrada masiva; no ejecuta baneos masivos.\n- Anti-Nuke preventivo alerta sobre ráfagas de eliminaciones de canales/roles y baneos; no bloquea ni sanciona automáticamente.\n- Anti-Alt solo marca cuentas muy recientes para revisión humana; la antigüedad por sí sola no implica abuso.
- AutoMod puede borrar spam, exceso de menciones, invitaciones y términos configurados.
- El personal con Administrator o Manage Messages queda exento de AutoMod.
- Las acciones de moderación respetan jerarquía de roles y protegen al dueño del servidor y al propio moderador.
- Las alertas dependen de que el bot tenga acceso y permisos en el canal configurado.
\n## Moderación avanzada y administración\n\n- `/warn` crea casos numerados y persistentes; `/warnings` muestra advertencias activas; `/historial` muestra los últimos casos; `/case` consulta un caso; `/clear-warnings` desactiva advertencias sin borrar el historial; `/modstats` resume actividad del equipo.\n- Los registros se guardan en `data/moderation-cases.json` y se publican en `MOD_LOG_CHANNEL_ID` (o `SECURITY_LOG_CHANNEL_ID`). El directorio se crea automáticamente.\n- `/botinfo`, `/estado` y `/config` muestran información operativa sin revelar tokens ni valores secretos.\n- Los comandos de moderación requieren permisos de moderación y respetan jerarquía de roles; no se aplican sanciones automáticas por acumulación de advertencias.\n\n## Alcance de seguridad\n\nAlpha Sentinel informa sobre eventos de riesgo y no ejecuta acciones anti-nuke destructivas. Lockdown, sanciones automáticas, IA con autoridad de moderación, backups remotos y el panel web Alpha Control requieren configuración, pruebas y controles de autorización independientes; no se activan silenciosamente.\n