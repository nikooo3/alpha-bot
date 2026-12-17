'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require('discord.js');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CASES_FILE = path.join(DATA_DIR, 'moderation-cases.json');
const STAFF_ACTIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
];

function readCases() {
  try {
    const parsed = JSON.parse(fs.readFileSync(CASES_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCases(cases) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = CASES_FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(cases, null, 2));
  fs.renameSync(temp, CASES_FILE);
}

function isModerator(member) {
  return Boolean(member && member.permissions.has(STAFF_ACTIONS));
}

function canModerateTarget(moderator, target) {
  return Boolean(
    moderator && target &&
    target.id !== moderator.id &&
    target.id !== target.guild.ownerId &&
    target.roles.highest.comparePositionTo(moderator.roles.highest) < 0
  );
}

function buildModerationCommands() {
  const staff = (command) => command.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
  return [
    staff(new SlashCommandBuilder()
      .setName('warn').setDescription('Registrar una advertencia para un miembro')
      .addUserOption(o => o.setName('usuario').setDescription('Miembro').setRequired(true))
      .addStringOption(o => o.setName('razon').setDescription('Motivo de la advertencia').setRequired(true))),
    staff(new SlashCommandBuilder()
      .setName('warnings').setDescription('Consultar advertencias activas de un miembro')
      .addUserOption(o => o.setName('usuario').setDescription('Miembro').setRequired(true))),
    staff(new SlashCommandBuilder()
      .setName('historial').setDescription('Consultar el historial de moderación de un miembro')
      .addUserOption(o => o.setName('usuario').setDescription('Miembro').setRequired(true))),
    staff(new SlashCommandBuilder()
      .setName('case').setDescription('Consultar un caso de moderación por número')
      .addIntegerOption(o => o.setName('id').setDescription('Número de caso').setMinValue(1).setRequired(true))),
    staff(new SlashCommandBuilder()
      .setName('clear-warnings').setDescription('Limpiar advertencias de un miembro')
      .addUserOption(o => o.setName('usuario').setDescription('Miembro').setRequired(true))
      .addStringOption(o => o.setName('razon').setDescription('Motivo de la limpieza'))),
    staff(new SlashCommandBuilder()
      .setName('modstats').setDescription('Ver estadísticas de moderación del equipo')
      .addUserOption(o => o.setName('moderador').setDescription('Moderador (opcional)'))),
    new SlashCommandBuilder()
      .setName('botinfo').setDescription('Ver información técnica de Alpha Bot'),
    new SlashCommandBuilder()
      .setName('estado').setDescription('Ver el estado operativo de Alpha Hub y Alpha Bot')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    new SlashCommandBuilder()
      .setName('config').setDescription('Ver qué ajustes opcionales están configurados')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  ];
}

async function sendModLog(guild, embed) {
  const id = process.env.MOD_LOG_CHANNEL_ID || process.env.SECURITY_LOG_CHANNEL_ID;
  if (!id) return;
  const channel = await guild.channels.fetch(id).catch(() => null);
  if (!channel?.isTextBased?.()) return;
  const me = guild.members.me;
  if (!me || !channel.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)) return;
  await channel.send({ embeds: [embed] }).catch(error => {
    console.error('[ALPHA MODERATION] No se pudo enviar el registro:', error.message);
  });
}

function attachModerationSystem(client) {
  client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand() || !interaction.guild) return;
    const name = interaction.commandName;
    const moderator = interaction.member;

    if (['warn', 'warnings', 'historial', 'case', 'clear-warnings', 'modstats'].includes(name) && !isModerator(moderator)) {
      return interaction.reply({ content: 'No tenés permisos para usar esta herramienta.', flags: MessageFlags.Ephemeral });
    }

    const allCases = readCases();
    const guildCases = allCases.filter(item => item.guildId === interaction.guildId);

    if (name === 'warn') {
      const user = interaction.options.getUser('usuario');
      const target = await interaction.guild.members.fetch(user.id).catch(() => null);
      const reason = interaction.options.getString('razon').trim();
      if (!target || !canModerateTarget(moderator, target)) {
        return interaction.reply({ content: 'No puedo advertir a ese miembro: revisá la jerarquía de roles y que no sea el dueño ni vos.', flags: MessageFlags.Ephemeral });
      }
      const caseId = allCases.reduce((max, item) => Math.max(max, item.id || 0), 0) + 1;
      const entry = {
        id: caseId, guildId: interaction.guildId, userId: user.id,
        moderatorId: interaction.user.id, type: 'WARN', reason: reason.slice(0, 1000),
        createdAt: new Date().toISOString(), active: true,
      };
      allCases.push(entry);
      writeCases(allCases);
      const activeCount = allCases.filter(item => item.guildId === interaction.guildId && item.userId === user.id && item.type === 'WARN' && item.active).length;
      const embed = new EmbedBuilder().setColor(0xe0a33a).setTitle('⚠️ Advertencia registrada')
        .setDescription('Se registró una advertencia para ' + user.toString() + '.')
        .addFields(
          { name: 'Caso', value: '#' + caseId, inline: true },
          { name: 'Moderador', value: interaction.user.tag, inline: true },
          { name: 'Advertencias activas', value: String(activeCount), inline: true },
          { name: 'Motivo', value: reason.slice(0, 1000) }
        ).setTimestamp();
      await sendModLog(interaction.guild, embed);
      return interaction.reply({ content: 'Advertencia registrada. Caso #' + caseId + '.', flags: MessageFlags.Ephemeral });
    }

    if (name === 'warnings' || name === 'historial') {
      const user = interaction.options.getUser('usuario');
      const items = guildCases.filter(item => item.userId === user.id && (name === 'historial' || (item.type === 'WARN' && item.active))).slice(-15).reverse();
      if (!items.length) return interaction.reply({ content: name === 'warnings' ? 'Este miembro no tiene advertencias activas.' : 'Este miembro no tiene casos registrados.', flags: MessageFlags.Ephemeral });
      const lines = items.map(item => {
        const date = new Date(item.createdAt).toLocaleDateString('es-UY');
        return '**#' + item.id + ' · ' + item.type + '** — ' + date + '\n' + item.reason + (item.active === false ? ' _(inactivo)_' : '');
      });
      return interaction.reply({ content: '**Historial de ' + user.tag + '**\n' + lines.join('\n\n').slice(0, 1900), flags: MessageFlags.Ephemeral });
    }

    if (name === 'case') {
      const id = interaction.options.getInteger('id');
      const entry = guildCases.find(item => item.id === id);
      if (!entry) return interaction.reply({ content: 'No encontré ese caso en este servidor.', flags: MessageFlags.Ephemeral });
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('📁 Caso #' + entry.id)
        .addFields(
          { name: 'Tipo', value: entry.type, inline: true },
          { name: 'Miembro', value: '<@' + entry.userId + '>', inline: true },
          { name: 'Moderador', value: '<@' + entry.moderatorId + '>', inline: true },
          { name: 'Motivo', value: entry.reason },
          { name: 'Fecha', value: new Date(entry.createdAt).toLocaleString('es-UY'), inline: true },
          { name: 'Estado', value: entry.active === false ? 'Inactivo' : 'Activo', inline: true }
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (name === 'clear-warnings') {
      const user = interaction.options.getUser('usuario');
      const reason = interaction.options.getString('razon') || 'Limpieza solicitada por el staff';
      let count = 0;
      for (const entry of allCases) {
        if (entry.guildId === interaction.guildId && entry.userId === user.id && entry.type === 'WARN' && entry.active) {
          entry.active = false;
          entry.clearedAt = new Date().toISOString();
          entry.clearedBy = interaction.user.id;
          entry.clearReason = reason.slice(0, 500);
          count++;
        }
      }
      if (count) writeCases(allCases);
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('🧹 Advertencias limpiadas')
        .setDescription('Se limpiaron ' + count + ' advertencias de ' + user.tag + '.')
        .addFields({ name: 'Responsable', value: interaction.user.tag }, { name: 'Motivo', value: reason.slice(0, 500) });
      await sendModLog(interaction.guild, embed);
      return interaction.reply({ content: 'Se limpiaron ' + count + ' advertencias activas.', flags: MessageFlags.Ephemeral });
    }

    if (name === 'modstats') {
      const selected = interaction.options.getUser('moderador');
      const items = guildCases.filter(item => !selected || item.moderatorId === selected.id);
      const counts = items.reduce((acc, item) => {
        acc[item.type] = (acc[item.type] || 0) + 1;
        return acc;
      }, {});
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('📊 Estadísticas de moderación')
        .setDescription(selected ? 'Actividad de ' + selected.tag : 'Actividad total del equipo')
        .addFields(
          { name: 'Casos registrados', value: String(items.length), inline: true },
          { name: 'Advertencias', value: String(counts.WARN || 0), inline: true },
          { name: 'Moderadores activos', value: String(new Set(items.map(item => item.moderatorId)).size), inline: true }
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (name === 'botinfo') {
      const uptime = Math.floor(client.uptime / 1000);
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('🤖 Alpha Bot')
        .setDescription('Sistema de gestión y protección de **Alpha Hub**.')
        .addFields(
          { name: 'Estado', value: '🟢 En línea', inline: true },
          { name: 'Ping', value: client.ws.ping + ' ms', inline: true },
          { name: 'Versión discord.js', value: require('discord.js').version, inline: true },
          { name: 'Tiempo activo', value: Math.floor(uptime / 3600) + ' h ' + Math.floor((uptime % 3600) / 60) + ' min', inline: true },
          { name: 'Servidores', value: String(client.guilds.cache.size), inline: true },
          { name: 'Usuarios en caché', value: String(client.users.cache.size), inline: true }
        ).setFooter({ text: 'Alpha Hub • Tu comunidad, tu legado.' }).setTimestamp();
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (name === 'estado') {
      const guild = interaction.guild;
      const active = guild.members.cache.filter(m => !m.user.bot && m.presence && m.presence.status !== 'offline').size;
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('📡 Estado de Alpha Hub')
        .addFields(
          { name: 'Miembros', value: String(guild.memberCount), inline: true },
          { name: 'Activos detectados', value: String(active), inline: true },
          { name: 'Latencia', value: client.ws.ping + ' ms', inline: true },
          { name: 'Alpha Sentinel', value: 'Anti-Raid y AutoMod habilitados', inline: false },
          { name: 'Soporte', value: 'Sistema de tickets integrado', inline: false }
        ).setTimestamp();
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (name === 'config') {
      const settings = [
        ['Canal de bienvenida', process.env.WELCOME_CHANNEL_ID],
        ['Canal de seguridad', process.env.SECURITY_LOG_CHANNEL_ID],
        ['Canal de moderación', process.env.MOD_LOG_CHANNEL_ID],
        ['Panel de tickets', process.env.TICKETS_PANEL_CHANNEL_ID],
        ['Categoría de tickets', process.env.TICKETS_CATEGORY_ID],
        ['Umbral Anti-Raid', process.env.ANTI_RAID_THRESHOLD],
        ['AutoMod menciones', process.env.AUTOMOD_MENTION_LIMIT],
        ['AutoMod spam', process.env.AUTOMOD_SPAM_LIMIT],
      ];
      const lines = settings.map(([label, value]) => (value ? '✅ ' : '⚪ ') + label + ': ' + (value ? 'configurado' : 'sin configurar'));
      return interaction.reply({ content: '**Configuración de Alpha Bot**\n' + lines.join('\n'), flags: MessageFlags.Ephemeral });
    }
  });
}

module.exports = { buildModerationCommands, attachModerationSystem };
