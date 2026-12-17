# Alpha Bot

Bot de Discord para Alpha Hub: bienvenida, verificación por botón, reaction roles, moderación, seguridad, Anti-Raid, AutoMod, diagnóstico y soporte integrado con ALPHA CONTROL.

## Requisitos
- Node.js 20 o superior (discord.js 14).
- Variables configuradas en `.env` a partir de `.env.example`.

## Intents de Discord
En Discord Developer Portal → Bot → Privileged Gateway Intents, habilitá Server Members Intent, Presence Intent y Message Content Intent.

## Permisos
View Channels, Send Messages, Embed Links, Manage Messages, Manage Channels, Manage Roles, Kick Members, Ban Members, Moderate Members y View Audit Log. El rol del bot debe estar por encima de los roles que administra.

## Integración ALPHA CONTROL

El bot se comunica con el backend de ALPHA CONTROL mediante HTTPS saliente, por lo que puede funcionar detrás de un router/NAT sin abrir puertos entrantes.

Configurá en el host del bot:
- `ALPHA_CONTROL_API_URL`: URL base del backend ALPHA CONTROL.
- `ALPHA_CONTROL_SHARED_SECRET`: secreto compartido; el mismo valor debe estar guardado como secreto server-side en el backend. Nunca lo publiques ni lo pongas en el frontend.
- `ALPHA_CONTROL_TICKET_CATEGORY_ID`: categoría privada de Discord para tickets (opcional).
- `ALPHA_CONTROL_SUPPORT_ROLE_IDS`: IDs separados por coma de los roles de soporte.
- `ALPHA_CONTROL_HEARTBEAT_SECONDS` y `ALPHA_CONTROL_POLL_SECONDS`: intervalos opcionales.

El protocolo usa:
- `POST /functions/v1/bot-ingest` para heartbeat, actividad, eventos y mensajes de tickets.
- `GET /functions/v1/bot-commands?guildId=...&limit=20&after=...` para consultar órdenes pendientes.
- `POST /functions/v1/bot-command-result` para confirmar el resultado de cada orden.

Cabecera: `Authorization: Bearer <secreto>`, `x-alpha-protocol: 1`. El backend debe validar el secreto, esquema, tamaño, guildId, idempotencia y permisos. Los únicos comandos ejecutables por esta versión del bot son `ticket.reply` y `ticket.close`; nunca se ejecuta código arbitrario desde la web. Las respuestas web se publican como **Soporte · Alpha Bot**. Las notas internas no deben formar parte de órdenes dirigidas al bot.

### Tickets
El comando `/ticket` crea un canal privado para el solicitante, el bot y los roles de soporte configurados. Los mensajes del canal se sincronizan con ALPHA CONTROL. Verificá la categoría y los roles antes de habilitarlo en producción.

## Comandos
`/setup-reglas`, `/reaccion-rol`, `/quitar-reaccion-rol`, `/kick`, `/ban`, `/timeout`, `/clear`, `/diagnostico`, `/seguridad`, `/ticket`.

## Validación
```bash
npm ci
npm run check
npm test
npm start
```

Las pruebas automatizadas no sustituyen una prueba en un servidor de Discord de ensayo. No publiques `.env` ni compartas tokens o secretos.
