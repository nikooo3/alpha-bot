'use strict';

const {
  Events,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  SlashCommandBuilder,
  MessageFlags,
} = require('discord.js');

const API_URL = (process.env.ALPHA_CONTROL_API_URL || '').replace(/\/$/, '');
const SECRET = process.env.ALPHA_CONTROL_SHARED_SECRET || '';
const GUILD_ID = process.env.GUILD_ID || '';
const HEARTBEAT_SECONDS = Math.max(20, Number(process.env.ALPHA_CONTROL_HEARTBEAT_SECONDS) || 45);
const POLL_SECONDS = Math.max(10, Number(process.env.ALPHA_CONTROL_POLL_SECONDS) || 20);
const SUPPORT_ROLE_IDS = (process.env.ALPHA_CONTROL_SUPPORT_ROLE_IDS || '')
  .split(',').map((id) => id.trim()).filter(Boolean);

let lastCommandCursor = '';
let bridgeAvailable = false;

function bridgeEnabled() {
  return Boolean(API_URL && SECRET);
}

async function request(path, options = {}) {
  if (!bridgeEnabled()) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${SECRET}`,
        'x-alpha-protocol': '1',
        ...(options.headers || {}),
      },
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}: ${body.slice(0, 180)}`);
    }
    bridgeAvailable = true;
    if (response.status === 204) return {};
    return response.json().catch(() => ({}));
  } catch (error) {
    bridgeAvailable = false;
    console.warn('[ALPHA CONTROL] Integración temporalmente no disponible:', error.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function emit(type, data = {}) {
  if (!bridgeEnabled()) return;
  await request('/functions/v1/bot-ingest', {
    method: 'POST',
    body: JSON.stringify({
      protocolVersion: 1,
      eventId: `alpha-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      type,
      guildId: GUILD_ID,
      occurredAt: new Date().toISOString(),
      data,
    }),
  });
}

function isTicketChannel(channel) {
  return Boolean(channel?.guild && channel.topic?.startsWith('alpha-ticket:'));
}

function ticketOwnerId(channel) {
  return channel.topic?.slice('alpha-ticket:'.length).split(':')[0] || null;
}

async function createTicket(interaction) {
  const guild = interaction.guild;
  const existing = guild.channels.cache.find((channel) =>
    channel.type === ChannelType.GuildText &&
    channel.topic?.startsWith(`alpha-ticket:${interaction.user.id}:`) &&
    !channel.topic.endsWith(':closed')
  );
  if (existing) {
    return interaction.reply({
      content: `Ya tenés un ticket abierto: ${existing}`,
      flags: MessageFlags.Ephemeral,
    });
  }

  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
  ];
  const botMember = guild.members.me;
  if (botMember) overwrites.push({
    id: botMember.id,
    allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages],
  });
  for (const roleId of SUPPORT_ROLE_IDS) {
    if (guild.roles.cache.has(roleId)) overwrites.push({
      id: roleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
    });
  }

  const channel = await guild.channels.create({
    name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 90),
    type: ChannelType.GuildText,
    parent: process.env.ALPHA_CONTROL_TICKET_CATEGORY_ID || undefined,
    topic: `alpha-ticket:${interaction.user.id}:${Date.now()}`,
    permissionOverwrites: overwrites,
    reason: `Ticket de soporte abierto por ${interaction.user.tag}`,
  });

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('ALPHA SUPPORT // NUEVO TICKET')
    .setDescription('Contanos qué necesitás y el equipo de soporte te va a ayudar. No compartas contraseñas ni datos sensibles.')
    .addFields({ name: 'Solicitante', value: `${interaction.user.tag} (${interaction.user.id})` })
    .setFooter({ text: 'Alpha Bot • Centro de soporte' })
    .setTimestamp();
  await channel.send({ content: `${interaction.user} ${SUPPORT_ROLE_IDS.map((id) => `<@&${id}>`).join(' ')}`, embeds: [embed] });
  await interaction.reply({ content: `Tu ticket fue creado: ${channel}`, flags: MessageFlags.Ephemeral });
  await emit('ticket.created', {
    ticketId: channel.id,
    channelId: channel.id,
    channelName: channel.name,
    requesterId: interaction.user.id,
    requesterTag: interaction.user.tag,
    createdAt: new Date().toISOString(),
    status: 'open',
  });
}

async function processCommand(client, command) {
  if (!command || typeof command.id !== 'string' || typeof command.type !== 'string') return;
  const payload = command.payload || {};
  if (command.type === 'ticket.reply') {
    const channel = await client.channels.fetch(String(payload.channelId || '')).catch(() => null);
    if (!isTicketChannel(channel)) throw new Error('Canal no reconocido como ticket');
    const content = String(payload.content || '').trim();
    if (!content || content.length > 1800) throw new Error('Respuesta vacía o demasiado larga');
    await channel.send({
      content: `**Soporte · Alpha Bot**\n${content}`,
      allowedMentions: { parse: [] },
    });
    return;
  }
  if (command.type === 'ticket.close') {
    const channel = await client.channels.fetch(String(payload.channelId || '')).catch(() => null);
    if (!isTicketChannel(channel)) throw new Error('Canal no reconocido como ticket');
    const ownerId = ticketOwnerId(channel);
    if (ownerId) await channel.permissionOverwrites.edit(ownerId, { SendMessages: false }).catch(() => {});
    await channel.setName(`cerrado-${channel.name}`.slice(0, 100)).catch(() => {});
    await channel.setTopic(`${channel.topic}:closed`).catch(() => {});
    await channel.send({ content: 'Este ticket fue cerrado desde ALPHA CONTROL.', allowedMentions: { parse: [] } });
    return;
  }
  throw new Error(`Tipo de comando no permitido: ${command.type}`);
}

async function pollCommands(client) {
  if (!bridgeEnabled()) return;
  const query = new URLSearchParams({ guildId: GUILD_ID, limit: '20' });
  if (lastCommandCursor) query.set('after', lastCommandCursor);
  const result = await request(`/functions/v1/bot-commands?${query.toString()}`);
  if (!result || !Array.isArray(result.commands)) return;
  for (const command of result.commands) {
    let status = 'completed';
    let error = null;
    try {
      await processCommand(client, command);
    } catch (err) {
      status = 'failed';
      error = err.message;
      console.error('[ALPHA CONTROL] No se pudo ejecutar una orden:', error);
    }
    await request('/functions/v1/bot-command-result', {
      method: 'POST',
      body: JSON.stringify({ commandId: command.id, status, error }),
    });
    if (command.cursor) lastCommandCursor = String(command.cursor);
  }
}

function attachAlphaControl(client) {
  if (!bridgeEnabled()) {
    console.log('[ALPHA CONTROL] Integración desactivada: faltan ALPHA_CONTROL_API_URL o ALPHA_CONTROL_SHARED_SECRET.');
  }

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'ticket' || !interaction.guild) return;
    try {
      await createTicket(interaction);
    } catch (error) {
      console.error('[ALPHA SUPPORT] No se pudo crear el ticket:', error);
      const response = { content: 'No pude crear el ticket. Revisá los permisos y la categoría configurada.', flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(response).catch(() => {});
      else await interaction.reply(response).catch(() => {});
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (!message.guild || message.author.bot) return;
    if (isTicketChannel(message.channel)) {
      await emit('ticket.message', {
        ticketId: message.channel.id,
        channelId: message.channel.id,
        authorId: message.author.id,
        authorTag: message.author.tag,
        isStaff: message.member?.permissions?.has(PermissionFlagsBits.ManageMessages) || SUPPORT_ROLE_IDS.some((id) => message.member?.roles?.cache?.has(id)),
        content: (message.content || '').slice(0, 5000),
        attachments: [...message.attachments.values()].slice(0, 5).map((file) => ({
          name: file.name,
          url: file.url,
          contentType: file.contentType,
          size: file.size,
        })),
        createdAt: message.createdAt.toISOString(),
      });
    } else {
      await emit('activity.message', {
        channelId: message.channel.id,
        authorId: message.author.id,
      });
    }
  });

  client.on(Events.GuildMemberAdd, (member) => {
    emit('activity.member_join', { userId: member.id, bot: member.user.bot, memberCount: member.guild.memberCount });
  });
  client.on(Events.GuildMemberRemove, (member) => {
    emit('activity.member_leave', { userId: member.id, memberCount: member.guild.memberCount });
  });

  client.once(Events.ClientReady, async (readyClient) => {
    const heartbeat = async () => {
      const guild = readyClient.guilds.cache.get(GUILD_ID) || readyClient.guilds.cache.first();
      if (!guild) return;
      await emit('bot.heartbeat', {
        botId: readyClient.user.id,
        botTag: readyClient.user.tag,
        guildId: guild.id,
        guildName: guild.name,
        memberCount: guild.memberCount,
        onlineMembers: guild.members.cache.filter((member) => !member.user.bot && member.presence && member.presence.status !== 'offline').size,
        latencyMs: Math.round(readyClient.ws.ping),
        uptimeSeconds: Math.floor(readyClient.uptime / 1000),
        bridgeConfigured: bridgeEnabled(),
        bridgeAvailable,
        modules: { antiRaid: true, autoMod: true, moderation: true, tickets: true },
      });
    };
    await heartbeat();
    const heartbeatTimer = setInterval(heartbeat, HEARTBEAT_SECONDS * 1000);
    const commandTimer = setInterval(() => pollCommands(readyClient), POLL_SECONDS * 1000);
    heartbeatTimer.unref?.();
    commandTimer.unref?.();
    await pollCommands(readyClient);
  });
}

const ticketCommand = new SlashCommandBuilder()
  .setName('ticket')
  .setDescription('Abre un ticket privado con el equipo de soporte')
  .toJSON();

module.exports = { attachAlphaControl, ticketCommand };
