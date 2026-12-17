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
const PANEL_CHANNEL_NAME = '🎫・abrir-ticket';
const PANEL_TITLE = 'Soporte y feedback • Alpha Hub';
const PANEL_EMOJI = '🎫';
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
  const category = await guild.channels.fetch(CATEGORY_ID).catch(() => null);
  if (!category || category.type !== ChannelType.GuildCategory) {
    console.error('[ALPHA TICKETS] La categoría configurada no existe o no es una categoría:', CATEGORY_ID);
    return;
  }

  let channel = guild.channels.cache.find((item) =>
    item.type === ChannelType.GuildText &&
    item.parentId === category.id &&
    item.name === PANEL_CHANNEL_NAME
  );
  if (!channel) {
    channel = await guild.channels.create({
      name: PANEL_CHANNEL_NAME,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: 'Panel oficial de soporte y feedback de Alpha Hub. Reacciona para abrir un ticket.',
      permissionOverwrites: [
        {
          id: guild.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AddReactions],
          deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads],
        },
        {
          id: client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.AddReactions,
            PermissionFlagsBits.ManageMessages,
            PermissionFlagsBits.ManageChannels,
          ],
        },
      ],
    });
  }

  // Refuerza los permisos del panel también si el canal ya existía.
  await channel.permissionOverwrites.edit(guild.id, {
    ViewChannel: true,
    ReadMessageHistory: true,
    AddReactions: true,
    SendMessages: false,
    CreatePublicThreads: false,
    CreatePrivateThreads: false,
  });
  await channel.permissionOverwrites.edit(client.user.id, {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessages: true,
    EmbedLinks: true,
    AddReactions: true,
    ManageMessages: true,
    ManageChannels: true,
  });

  panelChannelId = channel.id;
  const botMember = guild.members.me;
  if (!botMember || !channel.permissionsFor(botMember)?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.AddReactions,
  ])) {
    console.error('[ALPHA TICKETS] Faltan permisos para publicar el panel.');
    return;
  }

  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  let panel = recent?.find((message) =>
    message.author.id === client.user.id &&
    message.embeds.some((embed) => embed.title === PANEL_TITLE)
  );

  if (!panel) {
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(PANEL_TITLE)
      .setDescription(
        '¿Necesitás ayuda o querés compartir una sugerencia con el equipo de Alpha Hub?\n\n' +
        'Si tenés algún problema y necesitás hablar con alguien del staff, reaccioná con 🎫 a este mensaje.\n\n' +
        'Se creará un canal privado donde vas a poder conversar con el equipo. Solo vos, el staff autorizado y Alpha Bot podrán verlo.\n\n' +
        '**Cuando tu consulta esté resuelta, podés cerrar el ticket desde el botón que aparecerá dentro del canal.**'
      )
      .setFooter({ text: 'Alpha Hub • Soporte y feedback' });
    panel = await channel.send({ embeds: [embed] });
    await panel.react(PANEL_EMOJI);
  } else if (!panel.reactions.cache.has(PANEL_EMOJI)) {
    await panel.react(PANEL_EMOJI).catch(console.error);
  }

  panelMessageId = panel.id;
  console.log('[ALPHA TICKETS] Panel disponible en #' + channel.name);
}

async function createTicket(reaction, user) {
  const guild = reaction.message.guild;
  if (!guild || !panelChannelId || reaction.message.channelId !== panelChannelId || reaction.message.id !== panelMessageId) return;

  const category = await guild.channels.fetch(CATEGORY_ID).catch(() => null);
  if (!category || category.type !== ChannelType.GuildCategory) return;

  const existing = guild.channels.cache.find((channel) =>
    channel.type === ChannelType.GuildText &&
    channel.parentId === category.id &&
    channel.topic?.includes('alpha-ticket-owner=' + user.id)
  );
  if (existing) {
    await user.send('Ya tenés un ticket abierto en Alpha Hub: ' + existing.toString()).catch(() => {});
    return;
  }

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return;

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
  await reaction.users.remove(user.id).catch(() => {});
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

  client.on(Events.MessageReactionAdd, async (reaction, user) => {
    if (user.bot) return;
    try {
      if (reaction.partial) reaction = await reaction.fetch();
      if (reaction.message.partial) await reaction.message.fetch();
      if (reaction.emoji.name !== PANEL_EMOJI) return;
      await createTicket(reaction, user);
    } catch (error) {
      console.error('[ALPHA TICKETS] No se pudo abrir el ticket:', error);
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isButton() || interaction.customId !== CLOSE_BUTTON_ID || !interaction.guild) return;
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
