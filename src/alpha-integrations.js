'use strict';

const {
  Events,
  PermissionFlagsBits,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
} = require('discord.js');

const PROVIDER_CATALOG = [
  { id: 'n8n', name: 'n8n', env: 'N8N_WEBHOOK_URL', reach: '3.300+ nodos e integraciones' },
  { id: 'make', name: 'Make', env: 'MAKE_WEBHOOK_URL', reach: '3.000+ aplicaciones' },
  { id: 'zapier', name: 'Zapier', env: 'ZAPIER_WEBHOOK_URL', reach: '10.000+ conexiones de aplicaciones' },
  { id: 'custom', name: 'Webhook propio', env: 'ALPHA_CUSTOM_WEBHOOK_URL', reach: 'Cualquier endpoint HTTPS compatible' },
];

const SERVICE_EXAMPLES = [
  'Comunicación: Telegram, Slack, Gmail, Microsoft Teams, WhatsApp Business y Discord.',
  'Comunidad y redes: YouTube, Twitch, Reddit, Instagram, Facebook, TikTok y X.',
  'Productividad: Google Calendar, Sheets, Drive, Notion, Trello, Todoist, Airtable, Asana y ClickUp.',
  'Desarrollo: GitHub, GitLab, Bitbucket, Sentry, Vercel y servicios HTTP propios.',
  'Comercio y datos: Shopify, Stripe, PayPal, Mercado Pago, PostgreSQL, MySQL y Supabase.',
];

const ALLOWED_DATA_FIELDS = new Set([
  'guildId', 'userId', 'username', 'channelId', 'channelName',
  'ticketId', 'memberCount', 'count', 'action', 'reason', 'caseId',
  'severity', 'detectionType', 'messageUrl', 'roleId', 'requestedById',
]);

function validateWebhookUrl(value) {
  try {
    const url = new URL(String(value).trim());
    const localHttpHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
    const secure = url.protocol === 'https:';
    const localDevelopment = url.protocol === 'http:' && localHttpHosts.has(url.hostname);
    if ((!secure && !localDevelopment) || url.username || url.password) return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function readDestinations(env = process.env) {
  const destinations = [];
  const statuses = [];

  for (const provider of PROVIDER_CATALOG) {
    const raw = String(env[provider.env] || '').trim();
    if (!raw) {
      statuses.push({ id: provider.id, name: provider.name, reach: provider.reach, state: 'missing' });
      continue;
    }
    const url = validateWebhookUrl(raw);
    if (!url) {
      statuses.push({ id: provider.id, name: provider.name, reach: provider.reach, state: 'invalid' });
      continue;
    }
    destinations.push({ id: provider.id, name: provider.name, url });
    statuses.push({ id: provider.id, name: provider.name, reach: provider.reach, state: 'configured' });
  }

  const extraRaw = String(env.ALPHA_EXTRA_WEBHOOKS || '').trim();
  if (extraRaw) {
    try {
      const extras = JSON.parse(extraRaw);
      if (!Array.isArray(extras)) throw new Error('expected-array');
      for (const [index, item] of extras.slice(0, 10).entries()) {
        const name = String(item?.name || 'Webhook adicional ' + (index + 1)).trim().slice(0, 40);
        const url = validateWebhookUrl(item?.url);
        if (!url) {
          statuses.push({ id: 'extra-' + index, name, reach: 'Webhook adicional', state: 'invalid' });
          continue;
        }
        const id = 'extra-' + index;
        destinations.push({ id, name, url });
        statuses.push({ id, name, reach: 'Webhook adicional', state: 'configured' });
      }
    } catch {
      statuses.push({ id: 'extras', name: 'Webhooks adicionales', reach: 'Hasta 10 endpoints', state: 'invalid' });
    }
  }

  return { destinations: destinations.slice(0, 14), statuses };
}

function sanitizeEventData(data = {}) {
  const safe = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return safe;
  for (const [key, value] of Object.entries(data)) {
    if (!ALLOWED_DATA_FIELDS.has(key)) continue;
    if (typeof value === 'string') safe[key] = value.slice(0, 400);
    else if (typeof value === 'number' && Number.isFinite(value)) safe[key] = value;
    else if (typeof value === 'boolean') safe[key] = value;
  }
  return safe;
}

function createIntegrationDispatcher({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000,
} = {}) {
  async function dispatch(event, data = {}) {
    if (typeof event !== 'string' || !/^[a-z0-9._-]{1,80}$/i.test(event)) {
      throw new TypeError('Nombre de evento de integración no válido.');
    }
    if (typeof fetchImpl !== 'function') return [];
    const { destinations } = readDestinations(env);
    const payload = {
      source: 'alpha-bot',
      event,
      occurredAt: new Date().toISOString(),
      data: sanitizeEventData(data),
    };

    return Promise.all(destinations.map(async (destination) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      timer.unref?.();
      try {
        const response = await fetchImpl(destination.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'user-agent': 'AlphaBot-IntegrationBridge/1.0',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
          redirect: 'error',
        });
        return {
          id: destination.id,
          name: destination.name,
          ok: Boolean(response?.ok),
          status: Number(response?.status) || 0,
        };
      } catch (error) {
        return {
          id: destination.id,
          name: destination.name,
          ok: false,
          error: error?.name === 'AbortError' ? 'timeout' : 'network',
        };
      } finally {
        clearTimeout(timer);
      }
    }));
  }

  return { dispatch };
}

function buildIntegrationCommands() {
  return [
    new SlashCommandBuilder()
      .setName('integraciones')
      .setDescription('Centro de conexiones externas de Alpha Bot')
      .addSubcommand((sub) => sub.setName('estado').setDescription('Muestra las conexiones configuradas'))
      .addSubcommand((sub) => sub.setName('catalogo').setDescription('Muestra ejemplos de servicios que podés conectar'))
      .addSubcommand((sub) => sub.setName('probar').setDescription('Envía un evento de prueba a las conexiones configuradas'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  ];
}

function attachIntegrationSystem(client) {
  const dispatcher = createIntegrationDispatcher();

  const publish = (event, data) => {
    dispatcher.dispatch(event, data).then((results) => {
      for (const result of results) {
        if (!result.ok) {
          console.warn('[ALPHA INTEGRATIONS] Falló una entrega:', result.name, result.status || result.error);
        }
      }
    }).catch((error) => console.error('[ALPHA INTEGRATIONS] Error:', error.message));
  };

  client.on('alphaIntegrationEvent', (event, data) => publish(event, data));

  client.on(Events.GuildMemberAdd, (member) => {
    if (member.user.bot) return;
    publish('alpha.member.joined', {
      guildId: member.guild.id,
      userId: member.id,
      username: member.user.username,
      memberCount: member.guild.memberCount,
    });
  });

  client.on(Events.GuildMemberRemove, (member) => {
    if (member.user.bot) return;
    publish('alpha.member.left', {
      guildId: member.guild.id,
      userId: member.id,
      username: member.user.username,
      memberCount: member.guild.memberCount,
    });
  });

  const ticketOwner = (channel) => {
    const match = String(channel?.topic || '').match(/alpha-ticket-owner=(\d+)/);
    return match?.[1] || null;
  };

  client.on(Events.ChannelCreate, (channel) => {
    const ownerId = ticketOwner(channel);
    if (!ownerId || !channel.guild) return;
    publish('alpha.ticket.opened', {
      guildId: channel.guild.id,
      userId: ownerId,
      channelId: channel.id,
      channelName: channel.name,
      ticketId: channel.id,
    });
  });

  client.on(Events.ChannelDelete, (channel) => {
    const ownerId = ticketOwner(channel);
    if (!ownerId || !channel.guild) return;
    publish('alpha.ticket.closed', {
      guildId: channel.guild.id,
      userId: ownerId,
      channelId: channel.id,
      channelName: channel.name,
      ticketId: channel.id,
    });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'integraciones') return;
    if (!interaction.inGuild() || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({
        content: 'Necesitás el permiso **Administrar servidor** para gestionar integraciones.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'estado') {
      const { statuses } = readDestinations();
      const lines = statuses.map((item) => {
        const marker = item.state === 'configured' ? '🟢' : item.state === 'invalid' ? '🔴' : '⚪';
        const state = item.state === 'configured' ? 'URL configurada' : item.state === 'invalid' ? 'URL inválida' : 'sin configurar';
        return marker + ' **' + item.name + '** — ' + state;
      });
      const configured = statuses.filter((item) => item.state === 'configured').length;
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('✦ ALPHA CORE / CENTRO DE INTEGRACIONES')
        .setDescription(lines.join('\n') || 'No hay conexiones configuradas.')
        .addFields({
          name: 'Estado',
          value: configured + ' conexión(es) con URL configurada. Usá el comando /integraciones probar para comprobar la respuesta.',
        })
        .setFooter({ text: 'Las credenciales y URLs no se muestran en Discord.' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'catalogo') {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('✦ ALPHA CORE / CATÁLOGO DE SERVICIOS')
        .setDescription(SERVICE_EXAMPLES.join('\n\n'))
        .addFields({
          name: 'Puentes disponibles',
          value: PROVIDER_CATALOG.slice(0, 3).map((provider) => '**' + provider.name + ':** ' + provider.reach).join('\n'),
        })
        .setFooter({ text: 'La disponibilidad de cada app depende del catálogo y el plan del proveedor.' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'probar') {
      const { destinations } = readDestinations();
      if (!destinations.length) {
        return interaction.reply({
          content: 'Todavía no hay webhooks configurados. Revisá docs/ALPHA_INTEGRATIONS.md y cargá las URLs en el archivo .env local.',
          flags: MessageFlags.Ephemeral,
        });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const results = await dispatcher.dispatch('alpha.integration.test', {
        guildId: interaction.guildId,
        requestedById: interaction.user.id,
      });
      const lines = results.map((result) => {
        const status = result.ok ? '✅ HTTP ' + result.status : '❌ ' + (result.error || 'HTTP ' + result.status);
        return '**' + result.name + ':** ' + status;
      });
      return interaction.editReply({
        content: '**Resultado de la prueba de integraciones**\n' + lines.join('\n'),
      });
    }
  });
}

module.exports = {
  PROVIDER_CATALOG,
  SERVICE_EXAMPLES,
  validateWebhookUrl,
  readDestinations,
  sanitizeEventData,
  createIntegrationDispatcher,
  buildIntegrationCommands,
  attachIntegrationSystem,
};
