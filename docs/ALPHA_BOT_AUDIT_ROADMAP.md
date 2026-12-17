# Auditoría y hoja de ruta — Alpha Bot
Fecha: 17/12/2026
Rama: research/alpha-night-audit-2026-12-17

## Estado observado

Repositorio inspeccionado: `nikooo3/alpha-bot`.
Stack: Node.js + discord.js 14.28.1 + dotenv.
Punto de entrada: `index.js`; sistemas auxiliares: `src/alpha-systems.js` y `src/alpha-policy.js`.

Funciones existentes que deben preservarse:
- Bienvenida y verificación mediante botón.
- Roles por reacción.
- /kick, /ban, /timeout y /clear.
- /diagnostico y /seguridad.
- Detección inicial de raids, alertas de seguridad y AutoModeración.
- Presencia con conteo aproximado de miembros activos.

Restricciones de producto:
- No añadir economía, puntos, niveles artificiales ni minijuegos.
- No añadir un sistema independiente de registro de miembros.
- No implementar tickets/reportes como módulo nuevo.
- Mantener las acciones anti-nuke destructivas desactivadas por defecto.
- No romper los flujos existentes ni exponer secretos.
- Toda mejora se trabaja en rama separada y se revisa antes de integrarse en main.

## Hallazgos técnicos

1. Anti-Raid actual: cuenta altas en una ventana de 60 segundos y alerta al superar un umbral. Es un detector inicial, no un sistema de atribución; no identifica por sí solo si las cuentas son maliciosas.
2. AutoModeración actual: aplica eliminación de mensajes por spam, exceso de menciones, invitaciones y términos configurados. Conviene separar detección, severidad, decisión y acción.
3. Exenciones actuales: Administrador y ManageMessages quedan exentos de los filtros de mensajes. Debe convertirse en una política explícita y auditable, evitando que permisos amplios generen huecos involuntarios.
4. Estado en memoria: ventanas, cooldowns y avisos anti-raid viven en Maps locales. Se reinician al reiniciar el proceso; si se necesita continuidad real, migrar estado seleccionado a almacenamiento persistente.
5. Presencia: el conteo depende de GuildPresences y de poder obtener presencias; debe mostrarse como aproximado y manejar fallos sin afectar al bot.
6. Diagnóstico: actualmente informa permisos generales, miembros, latencia e intents. Puede evolucionar hacia una matriz de capacidades por módulo, sin revelar IDs ni secretos.
7. Cobertura: hay script de test, pero la política anti-spam no tenía pruebas unitarias dedicadas en los archivos inspeccionados.

## Arquitectura recomendada

Separar por dominios, manteniendo el arranque pequeño:
- core/: configuración validada, registro estructurado, manejo de errores y ciclo de vida.
- moderation/: comandos, historial de acciones y política de jerarquía.
- security/: anti-raid, anti-nuke en modo observación, señales y respuesta gradual.
- automod/: reglas, excepciones, puntuación de riesgo y cooldowns.
- diagnostics/: salud, permisos e intents por capacidad.
- storage/: adaptador de persistencia y migraciones.
- dashboard/: futura Alpha Control web/PWA, con autenticación segura y permisos por servidor.

No migrar todo de golpe: extraer módulos uno por uno y mantener compatibilidad.

## Hoja de ruta priorizada

### P0 — Fiabilidad y pruebas
- Pruebas unitarias para clasificación de mensajes y ventanas temporales.
- Validación de configuración al arrancar y mensajes claros si falta una variable.
- Manejo uniforme de errores de Discord API y permisos insuficientes.
- Evitar operaciones de limpieza de memoria O(n) en cada mensaje; programar poda periódica o poda por clave.
- Verificar que los comandos no puedan moderar al dueño, al propio moderador ni a miembros con jerarquía igual/superior.

### P1 — Alpha Sentinel 2
- Detección correlacionada: ráfagas de altas, cuentas recién creadas cuando el dato esté disponible, repetición de mensajes, enlaces/invitaciones y menciones.
- Umbrales configurables por servidor y ventanas adaptativas.
- Modo observación por defecto, alertas con evidencia y confianza explicable.
- Respuesta escalonada: alertar; limitar temporalmente solo con política habilitada; nunca banear en masa automáticamente.
- Protección contra alertas duplicadas y tormentas de logs.

### P1 — Moderación profesional
- Historial de casos de moderación con actor, objetivo, motivo, fecha, duración y resultado.
- Advertencias y escalado configurable, sin sanciones automáticas opacas.
- Mensajes de confirmación consistentes y respuestas efímeras donde corresponda.
- Registro de auditoría con minimización de datos y acceso exclusivo del staff.

### P1 — AutoMod configurable
- Excepciones por canal/rol definidas por el administrador.
- Detección de spam repetitivo entre canales, no solo ráfagas por usuario.
- Normalización de texto para variantes triviales, con límites para evitar falsos positivos.
- Lista de permitidos y términos configurables sin editar código.
- Integración opcional con reglas nativas de Discord AutoMod cuando sea viable.

### P2 — Diagnóstico y operaciones
- Estado por subsistema: conectado, degradado, sin permisos, configuración incompleta.
- Latencia REST y Gateway diferenciadas si la biblioteca lo permite.
- Estado de intents privilegiados, almacenamiento y último error.
- Comando de diagnóstico que recomiende correcciones concretas, sin mostrar tokens ni variables secretas.

### P2 — Alpha Control (web/PWA)
- Panel responsive en español.
- Resumen de miembros, actividad, seguridad y estado del bot.
- Configuración guiada de AutoMod, Anti-Raid, canales de logs y umbrales.
- Historial de moderación y eventos de seguridad.
- Roles de acceso y permisos mínimos por acción.
- Confirmación reforzada para acciones peligrosas; auditoría de cambios.
- Sesiones seguras, OAuth2 de Discord, protección CSRF, validación de origen y secretos solo en servidor.
- No exponer tokens del bot en el navegador.

### P3 — Inteligencia asistida
- Clasificador de riesgo explicable basado inicialmente en reglas y señales.
- IA opcional solo para priorizar casos ambiguos y resumir contexto; nunca sancionar por sí sola.
- Umbral de confianza, revisión humana, registro de decisión y posibilidad de desactivar IA.
- Medir falsos positivos antes de activar automatizaciones.

## Diseño de seguridad

- Principio de mínimo privilegio.
- No otorgar Administrator al bot si los permisos granulares alcanzan.
- Validar jerarquía y permisos tanto en la interfaz como en el servidor.
- Nunca confiar en IDs o roles enviados por el cliente web.
- No guardar contenido de mensajes más tiempo del necesario.
- No ejecutar acciones destructivas por una única señal.
- Mantener anti-nuke en modo detección/alerta hasta tener pruebas y controles.

## Plan de pruebas antes de integrar

1. Unit tests de reglas y ventanas temporales.
2. Simulación de ráfagas normales y maliciosas.
3. Pruebas de permisos y jerarquía con miembros ficticios.
4. Pruebas de errores de red, falta de permisos y canales borrados.
5. Prueba de reinicio y recuperación del estado persistente cuando se implemente.
6. Revisión de logs para asegurar que no incluyan tokens ni datos sensibles.
7. Ejecutar `npm test` y `npm run check` en entorno de desarrollo.

## Fuentes iniciales

- Discord AutoMod FAQ: https://support.discord.com/hc/en-us/articles/4421269296535-AutoMod-FAQ
- Discord Safety — Auto Moderation: https://discord.com/safety/auto-moderation-in-discord
- Discord — How to Protect Your Server from Raids: https://support.discord.com/hc/en-us/articles/10989121220631-How-to-Protect-Your-Server-from-Raids-101
- Discord API — Auto Moderation: https://github.com/discord/discord-api-docs/blob/main/developers/resources/auto-moderation.mdx

Este documento es una auditoría inicial del código accesible y una hoja de ruta. No afirma haber probado el bot conectado a un servidor real.


## Investigación comparativa de interfaces y administración

Se revisaron referencias públicas de Dyno y Carl-bot, además de la documentación oficial de Discord.

### Patrones que sí conviene adoptar

- **Dashboard modular:** organizar por módulos (Seguridad, Moderación, AutoMod, Registros, Diagnóstico) con estado visible y configuración por servidor. Dyno estructura sus módulos y permite activarlos/configurarlos por separado.
- **Historial auditable:** registrar quién cambió una configuración, cuándo y qué cambió; separar eventos de configuración, acciones de moderación y alertas AutoMod. Dyno documenta estos tipos de registros.
- **Casos de moderación:** identificador de caso, actor, usuario afectado, acción, motivo, duración y estado. Facilita revisar decisiones y evita que las sanciones queden como mensajes sueltos.
- **Reglas AutoMod granulares:** cada regla debería poder definir severidad, canales incluidos/excluidos, roles exentos, límite/ventana, acción y canal de alerta. Carl-bot y Dyno ofrecen este patrón con whitelists/ignored roles/channels.
- **Logs sin saturación:** dividir categorías por destino y evitar duplicados; priorizar alertas importantes y permitir paginación/búsqueda.
- **Diseño mobile-first:** panel legible desde teléfono, navegación lateral plegable, tarjetas de estado y confirmaciones claras; las acciones sensibles no deben depender de hover ni de controles pequeños.

### Patrones que no conviene copiar sin adaptar

- Ban/mute instantáneo ante una sola señal: eleva falsos positivos.
- Recopilar y retener indiscriminadamente el contenido completo de todos los mensajes.
- Añadir docenas de módulos ajenos al objetivo de Alpha Hub.
- Dar permisos Administrator al bot por comodidad.
- Tratar métricas de usuarios activos como exactas cuando dependen de intents y presencia disponible.

### Interfaz sugerida para Alpha Control

1. **Inicio:** estado del bot, latencia, miembros totales, activos aproximados, alertas recientes y salud por módulo.
2. **Seguridad:** nivel actual, eventos correlacionados, modo observación/activo y explicación de cada señal.
3. **AutoMod:** reglas en tarjetas editables con interruptor, umbral, excepciones y vista previa.
4. **Moderación:** casos, historial por usuario y acciones con confirmación.
5. **Registros:** filtros por tipo, actor, usuario y fecha; paginación.
6. **Diagnóstico:** checklist de intents, permisos por canal, almacenamiento y errores recientes.
7. **Configuración:** permisos de staff, canales de registro y retención de datos.

### Seguridad del panel

La autenticación debe usar OAuth2 de Discord con scopes mínimos; el servidor valida el acceso del usuario al servidor y sus permisos actuales antes de cada cambio. El parámetro `state` debe vincular el flujo y mitigar CSRF. El token del bot y el client secret permanecen exclusivamente en el backend. Toda acción administrativa queda registrada.

### Referencias comparativas

- Dyno — módulos: https://docs.dyno.gg/en/modules
- Dyno — logs del dashboard: https://docs.dyno.gg/en/dashboard/logs
- Dyno — moderación: https://docs.dyno.gg/modules/moderation
- Dyno — AutoMod: https://docs.dyno.gg/modules/automod
- Carl-bot — dashboard y módulos: https://carl.gg/about
- Discord — OAuth2 y permisos: https://github.com/discord/discord-api-docs/blob/main/developers/platform/oauth2-and-permissions.mdx
- Discord — OAuth2, state y autorización: https://github.com/discord/discord-api-docs/blob/main/developers/topics/oauth2.mdx

## Estado de validación de esta entrega

- La auditoría está basada en los archivos del repositorio consultados.
- El archivo `test/alpha-policy.test.js` ya existe en `main`; se inspeccionó y cubre casos base de Anti-Raid, AutoMod y cooldowns. No se presenta como un archivo nuevo de esta rama.
- No se ejecutó el bot contra un servidor Discord real ni se ejecutaron localmente los scripts de npm desde esta sesión.
- El PR solo agrega documentación de auditoría y hoja de ruta. No cambia lógica de producción.
