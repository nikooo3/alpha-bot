'use strict';

const { Events, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

const imageBursts = new Map();
const messageBursts = new Map();
const alertCooldowns = new Map();
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'cutt.ly', 'is.gd', 'rb.gy', 'shorturl.at', 'ow.ly']);
const SCAM_WORDS = /\b(mr\s*beast|mrbeast|giveaway|sorteo|regalo|premio|ganaste|ganador|reclama|reclamar|claim|free\s*(gift|money|crypto)|airdrop|discord\s*n(itro|itro)|steam\s*gift|robux gratis)\b/i;
const CREDENTIAL_WORDS = /\b(verifica|verificar|verify|inicia sesi[oó]n|login|contrase[nñ]a|password|token|cuenta|account|wallet|billetera|recupera tu cuenta)\b/i;
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>]+/gi;

function getUrls(content = '') {
  return (content.match(URL_RE) || []).map(value => {
    try {
      return new URL(value.startsWith('www.') ? 'https://' + value : value);
    } catch {
      return null;
    }
  }).filter(Boolean);
}

function classifyScamText(content = '') {
  const urls = getUrls(content);
  if (!urls.length) return null;

  const hosts = urls.map(url => url.hostname.toLowerCase().replace(/^www\./, ''));
  const hasShortener = hosts.some(host => SHORTENERS.has(host));
  const hasSuspiciousHost = hosts.some(host =>
    host.includes('xn--') ||
    /(?:discord|steam|twitch|youtube|mrbeast)[-_.](?:gift|bonus|verify|claim|free|login)/i.test(host)
  );

  if (SCAM_WORDS.test(content) && (hasShortener || hasSuspiciousHost || urls.length > 1)) {
    return { type: 'posible-falso-sorteo', reason: 'Promesa de premio/sorteo combinada con enlaces acortados o dominios sospechosos.' };
  }
  if (CREDENTIAL_WORDS.test(content) && (hasShortener || hasSuspiciousHost)) {
    return { type: 'posible-phishing', reason: 'Solicitud de acceso o verificación combinada con un enlace sospechoso.' };
  }
  if (/(discord\.gift|steamcommunity\.(?:com|ru)\/(?:gift|free)|discordnitro|free-nitro)/i.test(content)) {
    return { type: 'posible-robo-de-cuenta', reason: 'Patrón de enlace asociado a falsos regalos o robo de cuentas.' };
  }
  return null;
}

function isImage(attachment) {
  return (attachment.contentType || '').startsWith('image/') ||
    /\.(png|jpe?g|webp|gif)$/i.test(attachment.name || '');
}

function recordBurst(map, key, now, windowMs) {
  const entries = (map.get(key) || []).filter(time => now - time <= windowMs);
  entries.push(now);
  map.set(key, entries);
  return entries.length;
}

function classifyMessage(message, now = Date.now()) {
  const textRisk = classifyScamText(message.content || '');
  if (textRisk) return textRisk;

  const images = [...message.attachments.values()].filter(isImage);
  const key = message.guild.id + ':' + message.author.id;
  const count = images.length;
  const imageLimit = Number(process.env.SCAM_IMAGE_BURST_LIMIT) || 6;
  if (count >= Math.max(3, Math.min(20, imageLimit))) {
    return { type: 'spam-de-imagenes', reason: 'Un solo mensaje contiene una cantidad inusual de imágenes (' + count + ').' };
  }
  if (count > 0) {
    const burst = recordBurst(imageBursts, key, now, 15_000);
    if (burst >= 4) {
      imageBursts.delete(key);
      return { type: 'spam-visual', reason: 'Envío repetido de mensajes con imágenes en un intervalo muy corto.' };
    }
  }
  const repeated = recordBurst(messageBursts, key, now, 7_000);
  if (repeated >= 7) {
    messageBursts.delete(key);
    return { type: 'spam-repetido', reason: 'Envío de muchos mensajes en pocos segundos.' };
  }
  return null;
}

async function sendSecurityAlert(guild, message, detection, deleted) {
  const channelId = process.env.SECURITY_LOG_CHANNEL_ID;
  const channel = channelId
    ? await guild.channels.fetch(channelId).catch(() => null)
    : guild.systemChannel;
  const me = guild.members.me;
  if (!channel?.isTextBased?.() || !me ||
      !channel.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)) {
    console.warn('[ALPHA SCAM GUARD] No hay canal/permisos para alertas.');
    return;
  }

  const embed = new EmbedBuilder()
    .setColor(0xe04444)
    .setTitle('🛡️ Alpha Sentinel • posible estafa o spam')
    .setDescription(detection.reason)
    .addFields(
      { name: 'Detección', value: detection.type, inline: true },
      { name: 'Usuario', value: message.author.tag + ' (' + message.author.id + ')', inline: false },
      { name: 'Canal', value: '<#' + message.channel.id + '>', inline: true },
      { name: 'Mensaje', value: '[Abrir mensaje](' + message.url + ')', inline: true },
      { name: 'Acción', value: deleted ? 'Mensaje eliminado automáticamente.' : 'No se pudo eliminar; revisión del staff necesaria.', inline: false },
    )
    .setTimestamp()
    .setFooter({ text: 'Alpha Hub • detección local por reglas; sin IA ni API externa' });

  await channel.send({ embeds: [embed] });
}

function attachScamGuard(client) {
  if (process.env.SCAM_GUARD_ENABLED === 'false') {
    console.log('[ALPHA SCAM GUARD] Desactivado por configuración.');
    return;
  }
  client.on(Events.MessageCreate, async message => {
    if (!message.guild || message.author.bot || !message.member) return;
    if (message.member.permissions.has(PermissionFlagsBits.Administrator) ||
        message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return;

    const now = Date.now();
    const detection = classifyMessage(message, now);
    if (!detection) return;

    const key = message.guild.id + ':' + message.author.id;
    const lastAlert = alertCooldowns.get(key) || 0;
    const shouldAlert = now - lastAlert > 10_000;
    if (shouldAlert) alertCooldowns.set(key, now);

    let deleted = false;
    try {
      if (message.deletable) {
        await message.delete();
        deleted = true;
      }
      if (shouldAlert) {
        await sendSecurityAlert(message.guild, message, detection, deleted);
        client.emit('alphaIntegrationEvent', 'alpha.security.scam_detected', {
          guildId: message.guild.id,
          userId: message.author.id,
          username: message.author.username,
          channelId: message.channel.id,
          detectionType: detection.type,
          reason: detection.reason,
          messageUrl: message.url,
          severity: 'review',
        });
      }
      console.warn('[ALPHA SCAM GUARD]', detection.type, 'usuario:', message.author.id);
    } catch (error) {
      console.error('[ALPHA SCAM GUARD] Error procesando mensaje:', error.message);
    }
  });
}

module.exports = { attachScamGuard, classifyScamText, classifyMessage };
