'use strict';

const DEFAULTS = {
  raidWindowMs: 60_000,
  raidThreshold: 8,
  spamWindowMs: 7_000,
  spamLimit: 6,
  mentionLimit: 6,
  cooldownMs: 15_000,
  blockedTerms: [],
};

function createAlphaEngine(options = {}) {
  const config = { ...DEFAULTS, ...options };
  const joins = [];
  const messageBuckets = new Map();
  const lastAlert = new Map();

  function recordJoin({ userId, isBot = false, now = Date.now() }) {
    if (isBot) return { flagged: false, reason: 'bot_join', count: joins.length };
    joins.push(now);
    while (joins.length && now - joins[0] > config.raidWindowMs) joins.shift();
    return {
      flagged: joins.length >= config.raidThreshold,
      reason: joins.length >= config.raidThreshold ? 'raid_threshold' : null,
      count: joins.length,
      userId,
    };
  }

  function inspectMessage(message, now = Date.now()) {
    const { userId, content = '', mentionCount = 0, exempt = false, isBot = false } = message;
    if (exempt || isBot) return { blocked: false, reason: 'exempt' };

    const bucket = messageBuckets.get(userId) || [];
    bucket.push(now);
    while (bucket.length && now - bucket[0] > config.spamWindowMs) bucket.shift();
    messageBuckets.set(userId, bucket);

    const normalized = content.toLowerCase();
    let reason = null;
    if (bucket.length >= config.spamLimit) reason = 'spam';
    else if (mentionCount >= config.mentionLimit) reason = 'mass_mentions';
    else if (/discord\\.gg\\/|discord(?:app)?\\.com\\/invite\\//i.test(content)) reason = 'invite';
    else if (config.blockedTerms.some((term) => term && normalized.includes(term.toLowerCase()))) reason = 'blocked_term';

    if (!reason) return { blocked: false, reason: null, count: bucket.length };

    const previous = lastAlert.get(userId);
    const shouldAlert = previous === undefined || now - previous >= config.cooldownMs;
    if (shouldAlert) lastAlert.set(userId, now);
    return { blocked: true, reason, shouldAlert, count: bucket.length };
  }

  function countOnline(members) {
    return members.filter((m) => !m.isBot && m.status && m.status !== 'offline').length;
  }

  function diagnose(permissions) {
    const required = ['ViewChannel', 'SendMessages', 'ManageMessages', 'KickMembers', 'BanMembers', 'ModerateMembers', 'ViewAuditLog'];
    return required.map((permission) => ({ permission, ok: permissions.includes(permission) }));
  }

  return { recordJoin, inspectMessage, countOnline, diagnose };
}

module.exports = { createAlphaEngine, DEFAULTS };
