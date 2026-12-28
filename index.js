require('dotenv').config();
const { attachAlphaSystems } = require('./src/alpha-systems');
const { attachTicketSystem } = require('./src/alpha-tickets');
const { buildModerationCommands, attachModerationSystem } = require('./src/alpha-moderation');
const { attachScamGuard } = require('./src/alpha-scam-guard');
const { buildIntegrationCommands, attachIntegrationSystem } = require('./src/alpha-integrations');
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  PermissionFlagsBits,
  Events,
  MessageFlags,
} = require('discord.js');

const {
  TOKEN,
  GUILD_ID,
  WELCOME_CHANNEL_ID,
  MEMBER_ROLE_ID,
} = process.env;

const FOOTER = 'Alpha Hub • Tu comunidad, tu legado.';
const COLOR = 0x5865f2;

// ---------- Reaction roles (se guardan en un JSON) ----------
const RR_FILE = path.join(__dirname, 'reaction-roles.json');
let reactionRoles = {};
try {
  reactionRoles = JSON.parse(fs.readFileSync(RR_FILE, 'utf8'));
} catch {
  reactionRoles = {};
}
const saveRR = () => fs.writeFileSync(RR_FILE, JSON.stringify(reactionRoles, null, 2));
const emojiKey = (emoji) => emoji.id ?? emoji.name;

// ---------- Cliente ----------
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // privilegiado: activalo en el portal de developers
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildPresences, // privilegiado: habilitar en Developer Portal
    GatewayIntentBits.MessageContent, // privilegiado: necesario para AutoModeración por contenido
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

// ---------- Comandos slash ----------
const commands = [
  new SlashCommandBuilder()
    .setName('setup-reglas')
    .setDescription('Publica el mensaje de reglas con el botón de verificación en este canal')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('reaccion-rol')
    .setDescription('Hace que una reacción en un mensaje de este canal dé un rol')
    .addStringOption((o) => o.setName('mensaje_id').setDescription('ID del mensaje').setRequired(true))
    .addStringOption((o) => o.setName('emoji').setDescription('Emoji (el que sea, incluso custom)').setRequired(true))
    .addRoleOption((o) => o.setName('rol').setDescription('Rol a dar').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  new SlashCommandBuilder()
    .setName('quitar-reaccion-rol')
    .setDescription('Elimina una reacción-rol de un mensaje')
    .addStringOption((o) => o.setName('mensaje_id').setDescription('ID del mensaje').setRequired(true))
    .addStringOption((o) => o.setName('emoji').setDescription('Emoji').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulsa a un usuario')
    .addUserOption((o) => o.setName('usuario').setDescription('Usuario').setRequired(true))
    .addStringOption((o) => o.setName('razon').setDescription('Razón'))
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),

  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Banea a un usuario')
    .addUserOption((o) => o.setName('usuario').setDescription('Usuario').setRequired(true))
    .addStringOption((o) => o.setName('razon').setDescription('Razón'))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

  new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Silencia temporalmente a un usuario')
    .addUserOption((o) => o.setName('usuario').setDescription('Usuario').setRequired(true))
    .addIntegerOption((o) =>
      o.setName('minutos').setDescription('Duración en minutos (máx. 40320)').setMinValue(1).setMaxValue(40320).setRequired(true))
    .addStringOption((o) => o.setName('razon').setDescription('Razón'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  new SlashCommandBuilder()
    .setName('diagnostico')
    .setDescription('Comprueba el estado, permisos y actividad de Alpha Bot')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('seguridad')
    .setDescription('Muestra el estado de seguridad y Anti-Raid')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Borra mensajes del canal (los de menos de 14 días)')
    .addIntegerOption((o) =>
      o.setName('cantidad').setDescription('Cantidad (1-100)').setMinValue(1).setMaxValue(100).setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  ...buildModerationCommands(),
  ...buildIntegrationCommands(),
].map((c) => c.toJSON());

// ---------- Ready ----------
client.once(Events.ClientReady, async (c) => {
  console.log('[ ALPHA CORE ] ACTUALIZACION COMPLETADA // SISTEMA EN LINEA');
  try {
    const guild = await c.guilds.fetch(GUILD_ID);
    await guild.commands.set(commands);
    console.log('Comandos registrados.');

    // Panel público de acceso: se actualiza en el canal de bienvenida sin duplicarse.
    const welcomeChannel = await guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null);
    if (welcomeChannel?.isTextBased()) {
      let inviteUrl = guild.vanityURLCode
        ? `https://discord.gg/${guild.vanityURLCode}`
        : null;

      if (!inviteUrl) {
        const invite = await welcomeChannel.createInvite({
          maxAge: 0,
          maxUses: 0,
          unique: false,
          reason: 'Invitación permanente para el panel público de Alpha Hub',
        });
        inviteUrl = invite.url;
      }

      const panelEmbed = new EmbedBuilder()
        .setColor(0x20b26b)
        .setTitle('✦ ALPHA HUB  /  ACCESO A LA COMUNIDAD')
        .setDescription(
          '**Una comunidad, nuevas conexiones.**\n' +
          'Conversá, compartí tus intereses y encontrá tu lugar en Alpha Hub.\n\n' +
          '*Acceso abierto • Comunidad en línea • Tu próxima conexión empieza acá.*'
        )
        .setThumbnail(guild.iconURL({ size: 256 }))
        .setFooter({ text: 'ALPHA CORE  •  SISTEMA DE ACCESO OFICIAL' });

      const joinRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('alpha_join_server')
          .setLabel('Unirte a Alpha Hub')
          .setEmoji('✦')
          .setStyle(ButtonStyle.Success)
      );

      const recentMessages = await welcomeChannel.messages.fetch({ limit: 50 });
      const existingPanel = recentMessages.find((message) =>
        message.author.id === c.user.id &&
        message.embeds.some((embed) => embed.footer?.text === 'ALPHA CORE  •  SISTEMA DE ACCESO OFICIAL')
      );

      if (existingPanel) {
        await existingPanel.edit({ embeds: [panelEmbed], components: [joinRow] });
      } else {
        await welcomeChannel.send({ embeds: [panelEmbed], components: [joinRow] });
      }
    } else {
      console.warn('[ALPHA JOIN PANEL] WELCOME_CHANNEL_ID no apunta a un canal de texto accesible.');
    }
  } catch (err) {
    console.error('[ALPHA CORE] Error durante el inicio:', err);
  }
});

// ---------- Bienvenida ----------
client.on(Events.GuildMemberAdd, async (member) => {
  if (member.user.bot) return;
  const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null);
  if (!channel) return;

  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setDescription(
      `**👋 Bienvenido a Alpha Hub, ${member}**\n` +
        `Nos alegra tenerte aquí. Prepárate para formar parte de una comunidad única.\n\n` +
        `**📜 Lee las reglas**\nInformate para tener la mejor experiencia dentro del servidor.\n\n` +
        `**✅ Verifícate**\nObtené tu rol y desbloqueá el acceso completo.\n\n` +
        `**💠 Disfrutá**\nConectá, participá y sé parte de Alpha Hub.\n\n` +
        `**⚡ Disfrutá tu estadía.**`
    )
    .setThumbnail(member.user.displayAvatarURL())
    .setFooter({ text: FOOTER })
    .setTimestamp();

  channel.send({ content: `${member}`, embeds: [embed] }).catch(console.error);
});

// ---------- Interacciones ----------
client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isButton() && interaction.customId === 'alpha_join_server') {
      const guild = interaction.guild;
      if (!guild) {
        return interaction.reply({ content: 'Este acceso solo está disponible desde Alpha Hub.', flags: MessageFlags.Ephemeral });
      }

      let inviteUrl = guild.vanityURLCode
        ? `https://discord.gg/${guild.vanityURLCode}`
        : null;

      if (!inviteUrl) {
        const channel = await guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null);
        if (!channel?.isTextBased()) {
          return interaction.reply({ content: 'No pude recuperar el enlace de acceso. Avisá al staff.', flags: MessageFlags.Ephemeral });
        }
        const invite = await channel.createInvite({
          maxAge: 0,
          maxUses: 0,
          unique: false,
          reason: 'Acceso permanente solicitado desde el panel de Alpha Hub',
        });
        inviteUrl = invite.url;
      }

      const accessEmbed = new EmbedBuilder()
        .setColor(0x20b26b)
        .setTitle('✦ Tu acceso a Alpha Hub está listo')
        .setDescription(`[**ENTRAR A ALPHA HUB**](${inviteUrl})\n\nTe esperamos dentro de la comunidad.`)
        .setFooter({ text: 'ALPHA CORE  •  INVITACIÓN PERMANENTE' });
      return interaction.reply({ embeds: [accessEmbed], flags: MessageFlags.Ephemeral });
    }

    // Botón de aceptar reglas
    if (interaction.isButton() && interaction.customId === 'aceptar_reglas') {
      const member = interaction.member;
      if (member.roles.cache.has(MEMBER_ROLE_ID)) {
        return interaction.reply({ content: 'Ya estás verificado.', flags: MessageFlags.Ephemeral });
      }
      await member.roles.add(MEMBER_ROLE_ID);
      return interaction.reply({
        content: '✅ Reglas aceptadas. Ya tenés acceso completo al servidor, disfrutá.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!interaction.isChatInputCommand()) return;

    switch (interaction.commandName) {
      case 'setup-reglas': {
        const embed = new EmbedBuilder()
          .setColor(COLOR)
          .setTitle('📜 REGLAS DE ALPHA HUB ✧')
          .setDescription(
            `Bienvenido a Alpha Hub. Para mantener una comunidad chill, segura y con buena vibra, seguí estas reglas:\n\n` +
              `🔹 **1. Respeto ante todo**\nNo insultos pesados, acoso, discriminación o toxicidad.\n\n` +
              `🔹 **2. No spam ni publicidad**\nNo promociones servidores, canales o redes sin permiso.\n\n` +
              `🔹 **3. Contenido adecuado**\nNo compartas contenido NSFW, ilegal, violento o raro.\n\n` +
              `🔹 **4. Juego limpio** 🎯\nNo trampas, hacks o exploits. Respetá a otros jugadores.\n\n` +
              `🔹 **5. Uso correcto de canales**\nUsá cada canal para su propósito específico.\n\n` +
              `🔹 **6. Cuidá la comunidad**\nSi ves algo raro, avisá al staff.\n\n` +
              `✅ Para verificarte, tocá el botón de abajo.`
          )
          .setFooter({ text: FOOTER });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('aceptar_reglas')
            .setLabel('Aceptar reglas')
            .setEmoji('✅')
            .setStyle(ButtonStyle.Success)
        );

        await interaction.channel.send({ embeds: [embed], components: [row] });
        return interaction.reply({ content: 'Reglas publicadas.', flags: MessageFlags.Ephemeral });
      }

      case 'reaccion-rol': {
        const messageId = interaction.options.getString('mensaje_id');
        const emojiInput = interaction.options.getString('emoji').trim();
        const role = interaction.options.getRole('rol');
        if (role.id === interaction.guild.id || role.managed || !role.editable) {
          return interaction.reply({ content: 'No puedo asignar ese rol: es @everyone, administrado por una integración o está por encima del rol del bot.', flags: MessageFlags.Ephemeral });
        }

        const message = await interaction.channel.messages.fetch(messageId).catch(() => null);
        if (!message) {
          return interaction.reply({ content: 'No encontré ese mensaje en este canal.', flags: MessageFlags.Ephemeral });
        }

        // Soporta emoji unicode o custom (<:nombre:id>)
        const custom = emojiInput.match(/<a?:\w+:(\d+)>/);
        const key = custom ? custom[1] : emojiInput;

        try {
          await message.react(custom ? custom[1] : emojiInput);
        } catch {
          return interaction.reply({ content: 'No pude reaccionar con ese emoji. Revisá que sea válido.', flags: MessageFlags.Ephemeral });
        }

        reactionRoles[messageId] ??= {};
        reactionRoles[messageId][key] = role.id;
        saveRR();
        return interaction.reply({ content: `Listo: reaccionar con ${emojiInput} da el rol ${role}.`, flags: MessageFlags.Ephemeral });
      }

      case 'quitar-reaccion-rol': {
        const messageId = interaction.options.getString('mensaje_id');
        const emojiInput = interaction.options.getString('emoji').trim();
        const custom = emojiInput.match(/<a?:\w+:(\d+)>/);
        const key = custom ? custom[1] : emojiInput;

        if (!reactionRoles[messageId]?.[key]) {
          return interaction.reply({ content: 'Esa reacción-rol no existe.', flags: MessageFlags.Ephemeral });
        }
        delete reactionRoles[messageId][key];
        if (!Object.keys(reactionRoles[messageId]).length) delete reactionRoles[messageId];
        saveRR();
        return interaction.reply({ content: 'Reacción-rol eliminada.', flags: MessageFlags.Ephemeral });
      }

      case 'kick': {
        const moderator = await interaction.guild.members.fetch(interaction.user.id);
        const target = interaction.options.getMember('usuario');
        const reason = interaction.options.getString('razon') ?? 'Sin razón';
        if (!target?.kickable || target.id === interaction.user.id || target.id === interaction.guild.ownerId || target.roles.highest.comparePositionTo(moderator.roles.highest) >= 0) {
          return interaction.reply({ content: 'No puedo expulsar a ese usuario: revisá que esté por debajo de tu rol y del bot, y que no seas vos ni el dueño.', flags: MessageFlags.Ephemeral });
        }
        await target.kick(`${reason} | por ${interaction.user.tag}`);
        return interaction.reply(`👢 **${target.user.tag}** fue expulsado. Razón: ${reason}`);
      }

      case 'ban': {
        const moderator = await interaction.guild.members.fetch(interaction.user.id);
        const user = interaction.options.getUser('usuario');
        const reason = interaction.options.getString('razon') ?? 'Sin razón';
        const target = interaction.options.getMember('usuario');
        if (target && (!target.bannable || target.id === interaction.user.id || target.id === interaction.guild.ownerId || target.roles.highest.comparePositionTo(moderator.roles.highest) >= 0)) {
          return interaction.reply({ content: 'No puedo banear a ese usuario: revisá que esté por debajo de tu rol y del bot, y que no seas vos ni el dueño.', flags: MessageFlags.Ephemeral });
        }
        if (user.id === interaction.user.id || user.id === interaction.guild.ownerId) {
          return interaction.reply({ content: 'No podés banearte a vos mismo ni al dueño del servidor.', flags: MessageFlags.Ephemeral });
        }
        await interaction.guild.members.ban(user, { reason: `${reason} | por ${interaction.user.tag}` });
        return interaction.reply(`🔨 **${user.tag}** fue baneado. Razón: ${reason}`);
      }

      case 'timeout': {
        const moderator = await interaction.guild.members.fetch(interaction.user.id);
        const target = interaction.options.getMember('usuario');
        const minutes = interaction.options.getInteger('minutos');
        const reason = interaction.options.getString('razon') ?? 'Sin razón';
        if (!target?.moderatable || target.id === interaction.user.id || target.id === interaction.guild.ownerId || target.roles.highest.comparePositionTo(moderator.roles.highest) >= 0) {
          return interaction.reply({ content: 'No puedo silenciar a ese usuario: revisá que esté por debajo de tu rol y del bot, y que no seas vos ni el dueño.', flags: MessageFlags.Ephemeral });
        }
        await target.timeout(minutes * 60 * 1000, `${reason} | por ${interaction.user.tag}`);
        return interaction.reply(`🔇 **${target.user.tag}** silenciado por ${minutes} min. Razón: ${reason}`);
      }

      case 'clear': {
        const amount = interaction.options.getInteger('cantidad');
        const deleted = await interaction.channel.bulkDelete(amount, true);
        return interaction.reply({ content: `🧹 Borré ${deleted.size} mensajes.`, flags: MessageFlags.Ephemeral });
      }
    }
  } catch (err) {
    console.error(err);
    const msg = { content: 'Hubo un error ejecutando eso.', flags: MessageFlags.Ephemeral };
    if (interaction.replied || interaction.deferred) interaction.followUp(msg).catch(() => {});
    else interaction.reply(msg).catch(() => {});
  }
});

// ---------- Reaction roles: dar / quitar ----------
async function handleReaction(reaction, user, add) {
  if (user.bot) return;
  if (reaction.partial) await reaction.fetch().catch(() => null);
  if (reaction.message.partial) await reaction.message.fetch().catch(() => null);

  const roleId = reactionRoles[reaction.message.id]?.[emojiKey(reaction.emoji)];
  if (!roleId) return;

  const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
  if (!member) return;
  if (add) await member.roles.add(roleId).catch(console.error);
  else await member.roles.remove(roleId).catch(console.error);
}

client.on(Events.MessageReactionAdd, (r, u) => handleReaction(r, u, true));
client.on(Events.MessageReactionRemove, (r, u) => handleReaction(r, u, false));

attachAlphaSystems(client);
attachTicketSystem(client);
attachModerationSystem(client);
attachScamGuard(client);
attachIntegrationSystem(client);

client.login(TOKEN);
