# Alpha Hub — hoja de ruta integral

Este documento consolida la auditoría técnica y la investigación comparativa realizada para Alpha Bot. La implementación se realiza por fases, sin reemplazar los sistemas que ya funcionan.

## Funciones que se preservan

- Bienvenida, verificación mediante botón, reglas y roles por reacción.
- Comandos existentes de moderación: `/kick`, `/ban`, `/timeout` y `/clear`.
- Alpha Sentinel, detección Anti-Raid, AutoMod, alertas, diagnóstico y presencia aproximada.
- Tickets privados de soporte y feedback.

## Entregado en main antes de esta fase

- Seguridad básica, Anti-Raid, AutoMod, `/diagnostico`, `/seguridad` y presencia aproximada.
- Panel de tickets con botón, canales privados y cierre.

## Incluido en esta propuesta (PR #6)

- Casos persistentes y numerados de moderación.
- `/warn`, `/warnings`, `/historial`, `/case`, `/clear-warnings` y `/modstats`.
- `/botinfo`, `/estado` y `/config` sin exponer secretos.
- Canal de logs de moderación opcional.
- Alertas preventivas Anti-Nuke ante ráfagas de eliminaciones de canales/roles y baneos; solo observación.
- Alertas de cuentas muy recientes; señal informativa, nunca prueba automática de abuso.

## Integraciones externas — implementado en esta fase

- Centro de integraciones con comandos `/integraciones estado`, `/integraciones catalogo` y `/integraciones probar`.
- Puentes webhook para n8n, Make, Zapier, endpoints propios y hasta 10 destinos adicionales.
- Eventos automáticos para entradas/salidas, tickets y alertas de Alpha Sentinel.
- URLs HTTPS, límites de destinos, timeout, bloqueo de redirecciones y lista permitida de campos; no se transmiten mensajes completos ni secretos.
- Los catálogos de miles de apps pertenecen a los proveedores externos y requieren que el administrador autorice credenciales y configure los flujos.

## Siguiente fase P0 — fiabilidad

- Completar pruebas unitarias para clasificación de mensajes, cooldowns y ventanas temporales.
- Validar variables al arrancar y explicar qué módulo queda degradado.
- Unificar manejo de errores de API y permisos insuficientes.
- Reducir recorridos O(n) por mensaje mediante poda eficiente.
- Probar jerarquía de roles, dueño, moderador y permisos faltantes.
- Probar persistencia, reinicio y recuperación de casos.

## P1 — Alpha Sentinel 2

- Correlacionar ráfagas de entradas, antigüedad de cuenta, spam, invitaciones, menciones y señales de phishing.
- Umbrales y ventanas configurables.
- Evidencia y motivo legible para cada alerta; evitar duplicados y tormentas de logs.
- Excepciones explícitas por rol/canal para AutoMod.
- Lista permitida y normalización conservadora del texto para reducir falsos positivos.
- Anti-Nuke permanece en observación por defecto. Cualquier respuesta escalonada debe ser activada y probada explícitamente por el administrador; nunca ban masivo automático.

## P2 — Diagnóstico y operaciones

- Salud por subsistema: operativo, degradado, sin permisos o configuración incompleta.
- Separar latencia Gateway y REST cuando sea posible.
- Comprobar intents, almacenamiento, canales de logs y último error sin exponer secretos.
- Watchdog de reconexión y recuperación, con límites para evitar bucles.
- Backups del almacenamiento con retención limitada y restauración probada.
- Registros separados por moderación, seguridad, AutoMod y cambios de configuración; búsqueda y paginación.

## P2 — Alpha Control web/PWA

- Panel responsive y mobile-first en español.
- Inicio: salud, latencia, miembros, activos aproximados y alertas recientes.
- Seguridad: eventos correlacionados, modo observación y explicación de señales.
- AutoMod: reglas, umbrales, excepciones y vista previa.
- Moderación: casos e historial por usuario.
- Registros filtrables y paginados.
- Diagnóstico de intents, permisos, almacenamiento y errores.
- Configuración guiada de canales y umbrales.
- OAuth2 de Discord con scopes mínimos, validación de acceso al servidor, protección CSRF mediante `state`, validación de origen y auditoría de cambios.
- Tokens y secretos solo en backend; nunca en el navegador.
- El puente de Alpha Bot no debe activarse hasta que el backend de Alpha Control tenga endpoints autenticados, validación, idempotencia y persistencia.

## P3 — Detección local ampliada

- Ampliar reglas explicables para phishing, suplantación, falsos sorteos y spam visual.
- Correlacionar enlaces, frecuencia, cuentas nuevas y ráfagas de imágenes.
- Añadir pruebas con ejemplos legítimos y maliciosos para reducir falsos positivos.
- Mantener la detección local, sin API externa ni análisis automatizado de imágenes por servicios de terceros.

## Principios permanentes

- No economía, puntos, niveles artificiales ni minijuegos.
- No registro independiente de miembros.
- No recopilar ni retener indiscriminadamente el contenido completo de mensajes.
- No permisos Administrator para el bot si alcanzan permisos granulares.
- No sanciones destructivas por una sola señal.
- Las métricas de actividad son aproximadas y dependen de Presence Intent.
- Cada fase se desarrolla en rama separada, con pruebas y revisión antes de integrar en `main`.
