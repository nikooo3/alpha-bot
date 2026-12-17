'use strict';

const {
  Events,
  PermissionFlagsBits,
  EmbedBuilder,
  ActivityType,
  MessageFlags,
} = require('discord.js');
const { recordWindowEvent, classifyMessage, claimCooldown, pruneTimestampMap } = require('./alpha-policy');

const JOIN_WINDOW_MS = 60_000;
const DEFAULT_RAID_THRESHOLD = 8;
const raidJoins = new Map();
const messageBuckets = new Map();
const warnedRaidGuilds = new Map();
const automodCooldowns = new Map();
const destructiveActions = new Map();

function configNumber(name, fallback, min, max) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function getSecurityChannel(guild) {
  const id = process.env.SECURITY_LOG_CHANNEL_ID;
  if (id) return guild.channels.cache.get(id) || null;
  return guild.systemChannel || null;
}

async function alert(guild, title, description, color = 0xed9b40) {
  const channel = getSecurityChannel(guild);
  const botMember = guild.members.me;
  if (!channel?.isTextBased?.() || !botMember || !channel.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages)) {
    console.warn('[ALPHA SECURITY] No hay canal de alertas disponible:', title);
    return false;
  }
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(String(description).slice(0, 4000))
    .setTimestamp()
    .setFooter({ text: 'Alpha Sentinel • alerta informativa' });
  await channel.send({ embeds: [embed] });
  return true;
}

function isExempt(member) {
  return Boolean(
    member?.permissions?.has(PermissionFlagsBits.Administrator) ||
    member?.permissions?.has(PermissionFlagsBits.ManageMessages)
  );
}

function attachAlphaSystems(client) {
  client.once(Events.ClientReady, async (c) => {
    const updatePresence = async () => {
      try {
        const guild = c.guilds.cache.get(process.env.GUILD_ID);
        if (!guild) return;

        // Actualiza presencias para mostrar únicamente miembros humanos conectados.
        await guild.members.fetch({ withPresences: true });
        const connectedUsers = guild.members.cache.filter(
          (member) => !member.user.bot &&
            member.presence &&
            member.presence.status !== 'offline'
        ).size;

        // Reutiliza la invitación personalizada o crea una permanente.
        let inviteUrl = guild.vanityURLCode
          ? `https://discord.gg/${guild.vanityURLCode}`
          : null;

        if (!inviteUrl) {
          const me = guild.members.me || await guild.members.fetchMe();
          const inviteChannel = guild.systemChannel?.type === 0 &&
            guild.systemChannel.permissionsFor(me)?.has(PermissionFlagsBits.CreateInstantInvite)
            ? guild.systemChannel
            : guild.channels.cache.find((channel) =>
                channel.type === 0 &&
                channel.permissionsFor(me)?.has(PermissionFlagsBits.CreateInstantInvite)
              );

          if (inviteChannel) {
            const invite = await inviteChannel.createInvite({
              maxAge: 0,
              maxUses: 0,
              unique: false,
              reason: 'Enlace permanente para la actividad de Alpha Hub',
            });
            inviteUrl = invite.url;
          }
        }

        // Discord genera su botón nativo de actividad ("Ver") usando la URL.
        // La API de presencia de bots no permite personalizar el texto ni el color de ese botón.
        c.user.setPresence({
          activities: [{
            name: `${connectedUsers.toLocaleString('es')} usuarios conectados`,
            type: ActivityType.Streaming,
            url: inviteUrl || 'https://discord.com',
            state: 'ALPHA CORE  //  Comunidad activa • Uníte a Alpha Hub',
          }],
          status: 'online',
        });
      } catch (error) {
        console.error('[ALPHA ACTIVITY] No se pudo actualizar la actividad:', error.message);
        c.user.setActivity('ALPHA CORE  //  Alpha Hub', { type: ActivityType.Playing });
      }
    };

    await updatePresence();
    const interval = setInterval(updatePresence, configNumber('ACTIVITY_UPDATE_SECONDS', 120, 30, 3600) * 1000);
    interval.unref?.();
  });

  client.on(Events.GuildMemberAdd, async (member) => {
    const accountAgeDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000);
    if (!member.user.bot && accountAgeDays < configNumber('ANTI_ALT_ACCOUNT_AGE_DAYS', 7, 1, 90)) {
      await alert(member.guild, '🕵️ Cuenta reciente detectada', `${member.user.tag} (${member.id}) tiene ${accountAgeDays} días de antigüedad. Es una señal informativa, no una prueba de abuso.`, 0xe0a33a).catch(console.error);
    }
    if (member.user.bot) {
      await alert(member.guild, '🤖 Nuevo bot agregado', `Se agregó ${member.user.tag} (${member.id}). Revisá si fue autorizado.`, 0xe0a33a).catch(console.error);
      return;
    }

    const now = Date.now();
    const result = recordWindowEvent(raidJoins, member.guild.id, now, JOIN_WINDOW_MS,
      configNumber('ANTI_RAID_THRESHOLD', DEFAULT_RAID_THRESHOLD, 3, 50));
    pruneTimestampMap(warnedRaidGuilds, now, JOIN_WINDOW_MS);
    if (result.triggered && !warnedRaidGuilds.has(member.guild.id)) {
      warnedRaidGuilds.set(member.guild.id, now);
      await alert(
        member.guild,
        '🚨 Posible RAID detectado',
        `Entraron ${result.count} miembros en menos de 60 segundos. Alpha detectó una posible entrada masiva. No se aplicaron baneos automáticos.`,
        0xe04444
      ).catch(console.error);
    }
  });

  const recordDestructiveAction = async (guild, type, description) => {
    const now = Date.now();
    const windowMs = configNumber('ANTI_NUKE_WINDOW_SECONDS', 60, 10, 300) * 1000;
    const threshold = configNumber('ANTI_NUKE_THRESHOLD', 3, 2, 20);
    const recent = (destructiveActions.get(guild.id) || []).filter(item => now - item.at < windowMs);
    recent.push({ at: now, type });
    destructiveActions.set(guild.id, recent);
    if (recent.length >= threshold) {
      await alert(guild, '🚨 Actividad destructiva inusual', `${recent.length} acciones sensibles detectadas en ${Math.round(windowMs / 1000)} segundos. Último evento: ${description}. Revisá el registro de auditoría y los permisos. Alpha no aplicó sanciones automáticas.`, 0xe04444);
      destructiveActions.set(guild.id, []);
    }
  };

  client.on(Events.ChannelDelete, async (channel) => {
    if (!channel.guild) return;
    await recordDestructiveAction(channel.guild, 'channel-delete', `eliminación del canal ${channel.name || channel.id}`).catch(console.error);
    await alert(channel.guild, '⚠️ Canal eliminado',
      `Se eliminó el canal ${channel.name || channel.id}. Revisá el registro de auditoría para confirmar quién realizó la acción.`, 0xe04444
    ).catch(console.error);
  });

  client.on(Events.GuildRoleDelete, async (role) => {
    await recordDestructiveAction(role.guild, 'role-delete', `eliminación del rol ${role.name}`).catch(console.error);
    await alert(role.guild, '⚠️ Rol eliminado',
      `Se eliminó el rol ${role.name} (${role.id}). Si no fue una acción autorizada, revisá los permisos del servidor.`, 0xe04444
    ).catch(console.error);
  });

  client.on(Events.GuildBanAdd, async (ban) => {
    await recordDestructiveAction(ban.guild, 'member-ban', `ban de ${ban.user.tag}`).catch(console.error);
    await alert(ban.guild, '🔨 Usuario baneado',
      `Se baneó a ${ban.user.tag} (${ban.user.id}). Si se producen varios baneos seguidos, puede tratarse de una acción de riesgo.`, 0xe0a33a
    ).catch(console.error);
  });

  client.on(Events.MessageCreate, async (message) => {
    if (!message.guild || message.author.bot || !message.member || isExempt(message.member)) return;
    const now = Date.now();
    const key = `${message.guild.id}:${message.author.id}`;
    const result = recordWindowEvent(messageBuckets, key, now, 7000, configNumber('AUTOMOD_SPAM_LIMIT', 6, 3, 20));
    for (const [bucketKey, timestamps] of messageBuckets) {
      if (!timestamps.length || now - timestamps[timestamps.length - 1] > 60_000) messageBuckets.delete(bucketKey);
    }

    const blockedTerms = (process.env.AUTOMOD_BLOCKED_TERMS || '')
      .split(',').map((term) => term.trim()).filter(Boolean);
    const reason = classifyMessage({
      content: message.content || '',
      mentionCount: message.mentions.users.size + message.mentions.roles.size,
      recentMessageCount: result.count,
      mentionLimit: configNumber('AUTOMOD_MENTION_LIMIT', 6, 2, 30),
      spamLimit: configNumber('AUTOMOD_SPAM_LIMIT', 6, 3, 20),
      blockedTerms,
    });
    if (!reason) return;

    try {
      let deleted = false;
      if (message.deletable) {
        await message.delete();
        deleted = true;
      }
      // El cooldown limita las alertas, nunca la eliminación del contenido detectado.
      if (!claimCooldown(automodCooldowns, key, now, 15_000)) return;
      pruneTimestampMap(automodCooldowns, now, 60_000);
      await alert(message.guild, '🛡️ AutoModeración',
        `Se detectó ${reason}. Usuario: ${message.author.tag} (${message.author.id}) • Canal: <#${message.channel.id}>. Eliminación: ${deleted ? 'realizada' : 'sin permiso/no disponible'}.`,
        0xe0a33a
      );
    } catch (error) {
      console.error('[ALPHA AUTOMOD] Error aplicando filtro:', error);
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand() || !interaction.guild) return;
    if (interaction.commandName === 'diagnostico') {
      const guild = interaction.guild;
      const me = guild.members.me;
      const permissions = me?.permissions;
      const required = [
        ['Ver canales', PermissionFlagsBits.ViewChannel],
        ['Enviar mensajes', PermissionFlagsBits.SendMessages],
        ['Insertar enlaces', PermissionFlagsBits.EmbedLinks],
        ['Gestionar mensajes', PermissionFlagsBits.ManageMessages],
        ['Gestionar roles', PermissionFlagsBits.ManageRoles],
        ['Expulsar miembros', PermissionFlagsBits.KickMembers],
        ['Banear miembros', PermissionFlagsBits.BanMembers],
        ['Moderar miembros', PermissionFlagsBits.ModerateMembers],
        ['Ver registro de auditoría', PermissionFlagsBits.ViewAuditLog],
      ];
      const lines = required.map(([label, flag]) => `${permissions?.has(flag) ? '✅' : '❌'} ${label}`);
      const embed = new EmbedBuilder()
        .setColor(permissions ? 0x5865f2 : 0xe04444)
        .setTitle('🔧 Diagnóstico de Alpha Bot')
        .setDescription(lines.join('\n'))
        .addFields(
          { name: 'Servidor', value: guild.name, inline: true },
          { name: 'Miembros', value: String(guild.memberCount), inline: true },
          { name: 'Latencia', value: `${Math.round(interaction.client.ws.ping)} ms`, inline: true },
          { name: 'Intents', value: 'GuildMembers, GuildMessages, MessageContent y GuildPresences. Los intents privilegiados deben habilitarse en Discord Developer Portal.', inline: false }
        ).setTimestamp();
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (interaction.commandName === 'seguridad') {
      return interaction.reply({
        content: [
          '**Alpha Sentinel — estado**',
          `• Anti-Raid: activo (umbral: ${configNumber('ANTI_RAID_THRESHOLD', DEFAULT_RAID_THRESHOLD, 3, 50)} entradas en 60 segundos).`,
          '• AutoModeración: spam, menciones excesivas, invitaciones y términos configurados.',
          `• Alpha AI Guard: ${process.env.AI_GUARD_ENABLED === 'true' && process.env.OPENAI_API_KEY ? 'activo (visión + texto)' : 'inactivo (requiere AI_GUARD_ENABLED=true y OPENAI_API_KEY)'}.`,
          '• Acciones automáticas: eliminación de mensajes detectados; sin baneos automáticos.',
          `• Canal de alertas: ${getSecurityChannel(interaction.guild) ? 'disponible' : 'no configurado'}.`,
        ].join('\n'),
        flags: MessageFlags.Ephemeral,
      });
    }
  });
}

module.exports = { attachAlphaSystems };
