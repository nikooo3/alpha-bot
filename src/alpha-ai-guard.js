'use strict';

const { Events, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

const USER_COOLDOWN_MS = 15_000;
const MAX_IMAGES = 2;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const userCooldowns = new Map();
let missingKeyWarned = false;

function enabled() {
  return process.env.AI_GUARD_ENABLED === 'true' && Boolean(process.env.OPENAI_API_KEY);
}

function getImages(message) {
  return [...message.attachments.values()]
    .filter(file => {
      const type = file.contentType || '';
      const imageLike = type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name || '');
      return imageLike && file.size <= MAX_IMAGE_BYTES && file.url;
    })
    .slice(0, MAX_IMAGES);
}

function looksLikeScamText(content) {
  return /(mr\s*beast|mrbeast|giveaway|sorteo|regalo|premio|ganaste|reclama|claim|free\s*(gift|money|crypto)|airdrop|wallet|billetera|verifica tu cuenta|verify your account|discord\s*nitro|steam\s*gift)/i.test(content || '');
}

async function classifyWithAI(message, images, totalImageCount) {
  const model = process.env.AI_GUARD_MODEL || 'gpt-4.1-mini';
  const minConfidence = Number(process.env.AI_GUARD_CONFIDENCE || 0.88);
  const content = [
    {
      type: 'text',
      text: [
        'Analizá este mensaje de Discord como un sistema defensivo anti-estafas y anti-spam.',
        'Buscá señales de phishing, suplantación de marcas o creadores (incluido MrBeast), falsos sorteos/regalos, robo de cuentas, robo de credenciales, malware, QR engañosos, enlaces sospechosos y spam visual.',
        'No marques como estafa un meme, fanart, captura o promoción legítima solo por mencionar una marca o premio.',
        'Si no hay evidencia clara, risk debe ser "low". No inventes destinos de enlaces ni intenciones.',
        'Respondé SOLO JSON con: {"risk":"low|medium|high","category":"none|phishing|fake_giveaway|impersonation|malware|image_spam|other","confidence":0.0,"summary":"breve explicación en español","indicators":["señal observable"]}.',
        'Mensaje del usuario: ' + (message.content || '[sin texto]').slice(0, 1800),
        'Autor: ' + message.author.tag,
        'Cantidad total de imágenes adjuntas: ' + totalImageCount + ' (muestras visuales enviadas: ' + images.length + ').',
      ].join('\n'),
    },
    ...images.map(file => ({
      type: 'image_url',
      image_url: { url: file.url, detail: 'low' },
    })),
  ];

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + process.env.OPENAI_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 250,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Sos un clasificador prudente de riesgos para una comunidad de Discord. No moderás personas; solo identificás evidencia observable.' },
        { role: 'user', content },
      ],
    }),
    signal: AbortSignal.timeout(18_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('OpenAI API ' + response.status + ': ' + detail.slice(0, 300));
  }
  const data = await response.json();
  const raw = data.choices?.[0]?.message?.content;
  if (!raw) throw new Error('La API no devolvió una clasificación.');
  const result = JSON.parse(raw);
  const confidence = Number(result.confidence);
  return {
    risk: ['low', 'medium', 'high'].includes(result.risk) ? result.risk : 'low',
    category: String(result.category || 'other').slice(0, 40),
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
    summary: String(result.summary || 'Sin explicación.').slice(0, 500),
    indicators: Array.isArray(result.indicators) ? result.indicators.slice(0, 5).map(x => String(x).slice(0, 120)) : [],
    minConfidence: Number.isFinite(minConfidence) ? Math.max(0.5, Math.min(0.99, minConfidence)) : 0.88,
  };
}

async function sendAlert(guild, message, result, deleted) {
  const channelId = process.env.SECURITY_LOG_CHANNEL_ID;
  const channel = channelId
    ? await guild.channels.fetch(channelId).catch(() => null)
    : guild.systemChannel;
  const me = guild.members.me;
  if (!channel?.isTextBased?.() || !me || !channel.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)) {
    console.warn('[ALPHA AI GUARD] Alerta no enviada: falta canal/permisos.');
    return;
  }
  const embed = new EmbedBuilder()
    .setColor(0xe04444)
    .setTitle('🧠 Alpha AI Guard • posible estafa')
    .setDescription(result.summary)
    .addFields(
      { name: 'Riesgo', value: result.risk.toUpperCase(), inline: true },
      { name: 'Confianza IA', value: Math.round(result.confidence * 100) + '%', inline: true },
      { name: 'Categoría', value: result.category, inline: true },
      { name: 'Usuario', value: message.author.tag + ' (' + message.author.id + ')', inline: false },
      { name: 'Canal', value: '<#' + message.channel.id + '>', inline: true },
      { name: 'Mensaje', value: '[Abrir mensaje](' + message.url + ')', inline: true },
      { name: 'Señales', value: result.indicators.length ? result.indicators.join('\n').slice(0, 900) : 'No se detallaron señales.', inline: false },
      { name: 'Acción', value: deleted ? 'Mensaje eliminado; revisión del staff recomendada.' : 'No se pudo eliminar; revisión del staff necesaria.', inline: false },
    )
    .setTimestamp()
    .setFooter({ text: 'Alpha Hub • IA como detector, no como autoridad de sanción' });
  await channel.send({ embeds: [embed] });
}

function attachAiGuard(client) {
  if (process.env.AI_GUARD_ENABLED === 'true' && !process.env.OPENAI_API_KEY && !missingKeyWarned) {
    missingKeyWarned = true;
    console.warn('[ALPHA AI GUARD] Activado sin OPENAI_API_KEY: el detector IA queda deshabilitado.');
  }

  client.on(Events.MessageCreate, async message => {
    if (!message.guild || message.author.bot || !message.member) return;
    if (message.member.permissions.has(PermissionFlagsBits.Administrator) ||
        message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return;
    if (!enabled()) return;

    const totalImageCount = [...message.attachments.values()].filter(file => (file.contentType || '').startsWith('image/') || /\\.(png|jpe?g|webp|gif)$/i.test(file.name || '')).length;
    const images = getImages(message);
    const suspiciousText = looksLikeScamText(message.content) && /(https?:\/\/|www\.)/i.test(message.content || '');
    if (!images.length && !suspiciousText) return;

    const now = Date.now();
    const last = userCooldowns.get(message.author.id) || 0;
    if (now - last < USER_COOLDOWN_MS) return;
    userCooldowns.set(message.author.id, now);
    if (userCooldowns.size > 2000) {
      for (const [id, at] of userCooldowns) if (now - at > USER_COOLDOWN_MS * 4) userCooldowns.delete(id);
    }

    try {
      const result = await classifyWithAI(message, images, totalImageCount);
      if (result.risk !== 'high' || result.confidence < result.minConfidence ||
          !['phishing', 'fake_giveaway', 'impersonation', 'malware', 'image_spam'].includes(result.category)) return;

      let deleted = false;
      if (message.deletable && result.confidence >= result.minConfidence) {
        await message.delete();
        deleted = true;
      }
      await sendAlert(message.guild, message, result, deleted);
      console.warn('[ALPHA AI GUARD] Riesgo alto detectado:', result.category, result.confidence);
    } catch (error) {
      console.error('[ALPHA AI GUARD] No se pudo analizar el mensaje:', error.message);
    }
  });
}

module.exports = { attachAiGuard };
