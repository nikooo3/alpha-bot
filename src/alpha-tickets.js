'use strict';

const {
  Events,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');

const CATEGORY_ID = process.env.TICKETS_CATEGORY_ID || '1497809354743742604';
const PANEL_CHANNEL_ID = process.env.TICKETS_PANEL_CHANNEL_ID || '1583016730660307045';
const PANEL_TITLE = 'Soporte y feedback • Alpha Hub';
const OPEN_BUTTON_ID = 'alpha_ticket_open';
const CLOSE_BUTTON_ID = 'alpha_ticket_close';
const STAFF_FLAGS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
];

let panelChannelId = null;
let panelMessageId = null;

function isStaffMember(member) {
  return Boolean(member && (
    member.permissions.has(STAFF_FLAGS) ||
    member.roles.cache.some((role) => /staff|mod|moderador|admin/i.test(role.name))
  ));
}

function getStaffRoles(guild) {
  return guild.roles.cache.filter((role) =>
    role.id !== guild.id && (
      STAFF_FLAGS.some((flag) => role.permissions.has(flag)) ||
      /staff|mod|moderador|admin/i.test(role.name)
    )
  );
}

async function ensurePanel(client, guild) {
  const channel = await guild.channels.fetch(PANEL_CHANNEL_ID).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText || channel.guildId !== guild.id) {
    console.error('[ALPHA TICKETS] El canal de panel configurado no existe, no es de texto o no pertenece al servidor:', PANEL_CHANNEL_ID);
    return;
  }

  // Refuerza los permisos del panel también si el canal ya existía.
  await channel.permissionOverwrites.edit(guild.id, {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessages: false,
    CreatePublicThreads: false,
    CreatePrivateThreads: false,
  });
  // Evita que permisos heredados de roles habiliten mensajes en el panel.
  // El overwrite individual del bot, aplicado abajo, mantiene su capacidad de publicar.
  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.id) continue;
    await channel.permissionOverwrites.edit(role.id, { SendMessages: false });
  }
  await channel.permissionOverwrites.edit(client.user.id, {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessages: true,
    EmbedLinks: true,
    ManageMessages: true,
    ManageChannels: true,
  });

  panelChannelId = channel.id;
  const botMember = guild.members.me;
  if (!botMember || !channel.permissionsFor(botMember)?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks,
  ])) {
    console.error('[ALPHA TICKETS] Faltan permisos para publicar el panel.');
    return;
  }

  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  let panel = recent?.find((message) =>
    message.author.id === client.user.id &&
    message.embeds.some((embed) => embed.title === PANEL_TITLE)
  );

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('🎫・SOPORTE Y AYUDA')
    .setDescription(
      'Bienvenido al centro de soporte de **Alpha Hub**.\n\n' +
      'Si tenés algún problema, necesitás ayuda o querés dejar una sugerencia, nuestro equipo está para escucharte.\n\n' +
      '🔹 **1. Abrí tu ticket**\n' +
      'Tocá el botón **Abrir ticket** que aparece debajo de este mensaje.\n\n' +
      '🔹 **2. Contanos qué pasó**\n' +
      'Se creará un canal privado para que puedas explicar tu consulta con tranquilidad.\n\n' +
      '🔹 **3. Esperá al equipo**\n' +
      'Un miembro del staff te responderá en cuanto esté disponible.\n\n' +
      '🔹 **4. Cerrá tu consulta**\n' +
      'Cuando esté resuelta, tocá **Cerrar conversación** dentro del ticket.\n\n' +
      '✅ **Privacidad garantizada:** el canal solo será visible para vos, el equipo autorizado y Alpha Bot.'
    )
    .setFooter({ text: 'Alpha Hub • Centro de soporte' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(OPEN_BUTTON_ID)
      .setLabel('Abrir ticket')
      .setEmoji('🎫')
      .setStyle(ButtonStyle.Success)
  );

  if (!panel) {
    panel = await channel.send({ embeds: [embed], components: [row] });
  } else {
    await panel.edit({ embeds: [embed], components: [row] });
  }

  panelMessageId = panel.id;
  console.log('[ALPHA TICKETS] Panel publicado en el canal configurado #' + channel.name + ' (' + channel.id + ')');
}

async function createTicket(interaction) {
  const guild = interaction.guild;
  const user = interaction.user;
  if (!guild || !panelChannelId || interaction.channelId !== panelChannelId || interaction.message.id !== panelMessageId) return;

  const category = await guild.channels.fetch(CATEGORY_ID).catch(() => null);
  if (!category || category.type !== ChannelType.GuildCategory) return;

  const existing = guild.channels.cache.find((channel) =>
    channel.type === ChannelType.GuildText &&
    channel.parentId === category.id &&
    channel.topic?.includes('alpha-ticket-owner=' + user.id)
  );
  if (existing) {
    await interaction.reply({ content: 'Ya tenés un ticket abierto en Alpha Hub: ' + existing.toString(), flags: MessageFlags.Ephemeral });
    return;
  }

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) {
    await interaction.reply({ content: 'No pude verificar tu usuario en el servidor. Probá nuevamente.', flags: MessageFlags.Ephemeral });
    return;
  }

  const staffRoles = getStaffRoles(guild);
  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    },
    {
      id: guild.ownerId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    },
    {
      id: user.client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageMessages,
      ],
    },
  ];

  for (const role of staffRoles.values()) {
    if (role.id === guild.id) continue;
    overwrites.push({
      id: role.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    });
  }

  const safeName = member.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').slice(0, 18) || 'usuario';
  const channel = await guild.channels.create({
    name: 'ticket-' + safeName,
    type: ChannelType.GuildText,
    parent: category.id,
    topic: 'Ticket privado de soporte | alpha-ticket-owner=' + user.id,
    permissionOverwrites: overwrites,
  });

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('🎫 Ticket de soporte abierto')
    .setDescription(
      'Hola ' + member.toString() + ', contanos qué necesitás y alguien del equipo te va a atender.\n\n' +
      'Este canal es privado: solo vos, el staff autorizado, el dueño del servidor y Alpha Bot pueden verlo.\n\n' +
      'Cuando la consulta esté resuelta, usá **Cerrar conversación**. El canal se eliminará automáticamente.'
    )
    .setFooter({ text: 'Alpha Hub • Soporte' })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(CLOSE_BUTTON_ID)
      .setLabel('Cerrar conversación')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
  );

  await channel.send({ content: member.toString(), embeds: [embed], components: [row] });
  await interaction.reply({ content: '✅ Tu ticket está listo: ' + channel.toString(), flags: MessageFlags.Ephemeral });
}

function attachTicketSystem(client) {
  client.once(Events.ClientReady, async () => {
    const guild = await client.guilds.fetch(process.env.GUILD_ID).catch(() => null);
    if (!guild) {
      console.error('[ALPHA TICKETS] No se pudo localizar el servidor configurado.');
      return;
    }
    await ensurePanel(client, guild).catch((error) => console.error('[ALPHA TICKETS] Error creando el panel:', error));
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isButton() || !interaction.guild) return;
    if (interaction.customId === OPEN_BUTTON_ID) {
      try {
        await createTicket(interaction);
      } catch (error) {
        console.error('[ALPHA TICKETS] No se pudo abrir el ticket:', error);
        const response = { content: 'No pude crear tu ticket en este momento. Avisale al staff e intentá más tarde.', flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) await interaction.followUp(response).catch(() => {});
        else await interaction.reply(response).catch(() => {});
      }
      return;
    }
    if (interaction.customId !== CLOSE_BUTTON_ID) return;
    const channel = interaction.channel;
    const ownerMatch = channel?.topic?.match(/alpha-ticket-owner=(\d+)/);
    if (!ownerMatch) {
      return interaction.reply({ content: 'Este canal no parece ser un ticket válido.', flags: MessageFlags.Ephemeral });
    }

    const ownerId = ownerMatch[1];
    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    const allowed = interaction.user.id === ownerId ||
      interaction.user.id === interaction.guild.ownerId ||
      isStaffMember(member);
    if (!allowed) {
      return interaction.reply({ content: 'Solo quien abrió el ticket, el staff autorizado o el dueño pueden cerrar esta conversación.', flags: MessageFlags.Ephemeral });
    }

    await interaction.reply({
      content: '🔒 **Conversación finalizada.** Este ticket se eliminará automáticamente en 5 segundos.',
    });
    setTimeout(() => {
      channel.delete('Ticket cerrado por ' + interaction.user.tag).catch((error) =>
        console.error('[ALPHA TICKETS] No se pudo eliminar el ticket:', error)
      );
    }, 5000);
  });
}

module.exports = { attachTicketSystem };
