const {
  Events,
  GatewayIntentBits,
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ActivityType,
  MessageFlags,
} = require('discord.js');

const JOIN_WINDOW_MS = 60_000;
const RAID_THRESHOLD = 8;
const raidJoins = new Map();
const messageBuckets = new Map();
const warnedRaidGuilds = new Set();
const automodCooldowns = new Map();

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
  if (!channel || !channel.isTextBased() || !channel.permissionsFor(guild.members.me)?.has('SendMessages')) {
    console.warn('[ALPHA SECURITY] No hay canal de alertas disponible:', title);
    return false;
  }
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description.slice(0, 4000))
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
  const extraCommands = [
    new SlashCommandBuilder()
      .setName('diagnostico')
      .setDescription('Comprueba el estado, permisos y actividad de Alpha Bot')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('seguridad')
      .setDescription('Muestra el estado de seguridad y Anti-Raid')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .toJSON(),
  ];

  client.once(Events.ClientReady, async (c) => {
    try {
      const guild = await c.guilds.fetch(process.env.GUILD_ID);
      const existing = await guild.commands.fetch();
      for (const command of extraCommands) {
        if (!existing.some((registered) => registered.name === command.name)) {
          await guild.commands.create(command);
        }
      }
    } catch (error) {
      console.error('[ALPHA] No se pudieron registrar los comandos extra:', error);
    }

    const updatePresence = async () => {
      try {
        const guild = c.guilds.cache.get(process.env.GUILD_ID);
        if (!guild) return;
        await guild.members.fetch({ withPresences: true });
        const online = guild.members.cache.filter(
          (member) => !member.user.bot && member.presence && member.presence.status !== 'offline'
        ).size;
        const total = guild.memberCount;
        c.user.setPresence({
          activities: [{
            name: `Alpha Hub • ${online}/${total} activos`,
            type: ActivityType.Watching,
          }],
          status: 'online',
        });
      } catch (error) {
        console.error('[ALPHA ACTIVITY] No se pudo actualizar la actividad:', error.message);
      }
    };
    await updatePresence();
    setInterval(updatePresence, configNumber('ACTIVITY_UPDATE_SECONDS', 120, 30, 3600) * 1000).unref?.();
  });

  client.on(Events.GuildMemberAdd, async (member) => {
    if (member.user.bot) {
      await alert(member.guild, '🤖 Nuevo bot agregado', `Se agregó ${member.user.tag} (${member.id}). Revisá si fue autorizado.`, 0xe0a33a).catch(console.error);
      return;
    }

    const now = Date.now();
    const joins = (raidJoins.get(member.guild.id) || []).filter((time) => now - time < JOIN_WINDOW_MS);
    joins.push(now);
    raidJoins.set(member.guild.id, joins);

    if (joins.length >= configNumber('ANTI_RAID_THRESHOLD', RAID_THRESHOLD, 3, 50) &&
        !warnedRaidGuilds.has(member.guild.id)) {
      warnedRaidGuilds.add(member.guild.id);
      await alert(
        member.guild,
        '🚨 Posible RAID detectado',
        `Entraron ${joins.length} miembros en menos de 60 segundos. Alpha detectó una posible entrada masiva. No se aplicaron baneos automáticos.`,
        0xe04444
      ).catch(console.error);
      setTimeout(() => warnedRaidGuilds.delete(member.guild.id), JOIN_WINDOW_MS).unref?.();
    }
  });

  client.on(Events.ChannelDelete, async (channel) => {
    if (!channel.guild) return;
    await alert(
      channel.guild,
      '⚠️ Canal eliminado',
      `Se eliminó el canal ${channel.name || channel.id}. Revisá el registro de auditoría para confirmar quién realizó la acción.`,
      0xe04444
    ).catch(console.error);
  });

  client.on(Events.GuildRoleDelete, async (role) => {
    await alert(
      role.guild,
      '⚠️ Rol eliminado',
      `Se eliminó el rol ${role.name} (${role.id}). Si no fue una acción autorizada, revisá los permisos del servidor.`,
      0xe04444
    ).catch(console.error);
  });

  client.on(Events.GuildBanAdd, async (ban) => {
    await alert(
      ban.guild,
      '🔨 Usuario baneado',
      `Se baneó a ${ban.user.tag} (${ban.user.id}). Si se producen varios baneos seguidos, puede tratarse de una acción de riesgo.`,
      0xe0a33a
    ).catch(console.error);
  });

  client.on(Events.MessageCreate, async (message) => {
    if (!message.guild || message.author.bot || !message.member || isExempt(message.member)) return;
    const content = message.content || '';
    const now = Date.now();
    const key = `${message.guild.id}:${message.author.id}`;
    const recent = (messageBuckets.get(key) || []).filter((time) => now - time < 7000);
    recent.push(now);
    messageBuckets.set(key, recent);
    for (const [bucketKey, timestamps] of messageBuckets) {
      if (!timestamps.length || now - timestamps[timestamps.length - 1] > 60_000) messageBuckets.delete(bucketKey);
    }

    const mentionLimit = configNumber('AUTOMOD_MENTION_LIMIT', 6, 2, 30);
    const spamLimit = configNumber('AUTOMOD_SPAM_LIMIT', 6, 3, 20);
    const blockedTerms = (process.env.AUTOMOD_BLOCKED_TERMS || '')
      .split(',')
      .map((term) => term.trim().toLowerCase())
      .filter(Boolean);

    let reason = null;
    if (recent.length >= spamLimit) reason = 'spam de mensajes';
    else if (message.mentions.users.size + message.mentions.roles.size >= mentionLimit) reason = 'exceso de menciones';
    else if (/discord\.gg\/[\w-]+|discord\.com\/invite\/[\w-]+/i.test(content)) reason = 'invitación de Discord';
    else if (blockedTerms.some((term) => content.toLowerCase().includes(term))) reason = 'término bloqueado';

    if (!reason) return;
    const cooldownKey = key;
    const lastAction = automodCooldowns.get(cooldownKey) || 0;
    if (now - lastAction < 15_000) return;
    automodCooldowns.set(cooldownKey, now);
    for (const [userKey, timestamp] of automodCooldowns) {
      if (now - timestamp > 60_000) automodCooldowns.delete(userKey);
    }
    try {
      if (message.deletable) await message.delete();
      await alert(
        message.guild,
        '🛡️ AutoModeración',
        `Se detectó ${reason}. Usuario: ${message.author.tag} (${message.author.id}) • Canal: <#${message.channel.id}>. Se intentó eliminar el mensaje.`,
        0xe0a33a
      );
    } catch (error) {
      console.error('[ALPHA AUTOMOD] Error aplicando filtro:', error);
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    if (interaction.commandName === 'diagnostico') {
      const guild = interaction.guild;
      const me = guild?.members.me;
      const permissions = me?.permissions;
      const required = [
        ['Ver canales', PermissionFlagsBits.ViewChannel],
        ['Enviar mensajes', PermissionFlagsBits.SendMessages],
        ['Gestionar mensajes', PermissionFlagsBits.ManageMessages],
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
          { name: 'Servidor', value: guild?.name || 'No disponible', inline: true },
          { name: 'Miembros', value: String(guild?.memberCount ?? 'N/D'), inline: true },
          { name: 'Latencia', value: `${Math.round(interaction.client.ws.ping)} ms`, inline: true },
          { name: 'Intents', value: 'GuildMembers, GuildMessages, MessageContent y GuildPresences (estos dos últimos requieren habilitación en Developer Portal).', inline: false }
        )
        .setTimestamp();
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (interaction.commandName === 'seguridad') {
      return interaction.reply({
        content: [
          '**Alpha Sentinel — estado**',
          `• Anti-Raid: activo (umbral configurable: ${configNumber('ANTI_RAID_THRESHOLD', RAID_THRESHOLD, 3, 50)} entradas/minuto).`,
          '• AutoModeración: spam, menciones excesivas, invitaciones y términos configurados.',
          '• Acciones automáticas: solo eliminación de mensajes detectados; no hay baneos masivos automáticos.',
          `• Canal de alertas: ${getSecurityChannel(interaction.guild) ? 'disponible' : 'no configurado'}.`,
        ].join('\n'),
        flags: MessageFlags.Ephemeral,
      });
    }
  });
}

module.exports = { attachAlphaSystems };
