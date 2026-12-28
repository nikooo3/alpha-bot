# Alpha Bot — integraciones externas

Alpha Bot puede enviar eventos a plataformas de automatización. Desde esas plataformas se conectan sus aplicaciones disponibles (correo, mensajería, redes sociales, calendarios, hojas de cálculo, repositorios, bases de datos y más).

## Alcance real

Los puentes incluidos son n8n, Make, Zapier y cualquier webhook HTTPS compatible. Sus catálogos publicados superan los miles de aplicaciones/conectores. Alpha Bot no incorpora ni autentica automáticamente cada aplicación: el administrador elige las apps, concede los permisos y arma el flujo en la plataforma elegida.

## Configuración

1. Creá un webhook receptor en n8n (nodo Webhook), Make (Custom webhook) o Zapier (Catch Hook).
2. Copiá la URL HTTPS generada por esa plataforma.
3. Pegala en el `.env` local del bot, en la variable correspondiente: `N8N_WEBHOOK_URL`, `MAKE_WEBHOOK_URL` o `ZAPIER_WEBHOOK_URL`.
4. Reiniciá Alpha Bot para que lea las variables.
5. En Discord, ejecutá `/integraciones estado` y luego `/integraciones probar`.
6. En la plataforma, usá el campo `event` para decidir qué automatización activar. Después conectá las aplicaciones de destino y autorizá sus cuentas.

También existe `ALPHA_CUSTOM_WEBHOOK_URL` para un endpoint propio. Para más destinos, `ALPHA_EXTRA_WEBHOOKS` acepta un array JSON de hasta 10 elementos con `name` y `url`.

## Eventos emitidos

| Evento | Cuándo ocurre |
| --- | --- |
| `alpha.member.joined` | Entra un miembro humano. |
| `alpha.member.left` | Sale un miembro humano. |
| `alpha.ticket.opened` | Se crea un canal con el identificador de ticket de Alpha. |
| `alpha.ticket.closed` | Se elimina un canal de ticket de Alpha. |
| `alpha.security.scam_detected` | Alpha Sentinel detecta una posible estafa o ráfaga de spam y genera alerta. |
| `alpha.integration.test` | El administrador prueba la conexión desde Discord. |

Cada solicitud envía un JSON con `source`, `event`, `occurredAt` y `data`. Los campos de `data` pasan por una lista permitida; no se envía el contenido completo de mensajes, contraseñas, tokens ni URLs de los webhooks.

## Comandos de Discord

- `/integraciones estado`: muestra qué URLs están cargadas, sin revelarlas.
- `/integraciones catalogo`: muestra ejemplos de servicios que se pueden conectar a través de los proveedores.
- `/integraciones probar`: envía un evento `alpha.integration.test` a todos los destinos configurados y muestra el resultado HTTP.

Los comandos requieren **Administrar servidor**. El comando de prueba dispara el flujo receptor; probalo primero con un flujo de prueba para evitar acciones externas no deseadas.

## Seguridad

- Las URLs se guardan en `.env`, nunca en GitHub ni en respuestas visibles de Discord.
- Se exige HTTPS, excepto HTTP de loopback para desarrollo local.
- Se bloquean redirecciones, se aplica un timeout de 8 segundos y se limitan los webhooks adicionales a 10.
- El bot manda únicamente eventos y metadatos acotados. El administrador decide en qué plataforma y con qué aplicaciones se almacenan o procesan.
- No pegues claves privadas, tokens de Discord ni credenciales dentro de mensajes o canales.
