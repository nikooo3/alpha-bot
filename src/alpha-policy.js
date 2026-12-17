'use strict';

function countRecent(events, now, windowMs) {
  return events.filter((timestamp) => Number.isFinite(timestamp) && now - timestamp >= 0 && now - timestamp < windowMs);
}

function recordWindowEvent(store, key, now, windowMs, threshold) {
  const recent = countRecent(store.get(key) || [], now, windowMs);
  recent.push(now);
  store.set(key, recent);
  return { count: recent.length, triggered: recent.length >= threshold, events: recent };
}

function classifyMessage({ content = '', mentionCount = 0, recentMessageCount = 0, mentionLimit = 6, spamLimit = 6, blockedTerms = [] }) {
  const text = String(content).toLowerCase();
  if (recentMessageCount >= spamLimit) return 'spam de mensajes';
  if (mentionCount >= mentionLimit || /@everyone|@here/i.test(content)) return 'exceso de menciones';
  if (/discord\.gg\/[\w-]+|discord\.com\/invite\/[\w-]+/i.test(content)) return 'invitación de Discord';
  if (blockedTerms.some((term) => String(term).trim() && text.includes(String(term).trim().toLowerCase()))) return 'término bloqueado';
  return null;
}

function claimCooldown(store, key, now, cooldownMs) {
  const last = store.get(key) || 0;
  if (now - last < cooldownMs) return false;
  store.set(key, now);
  return true;
}

function pruneTimestampMap(store, now, maxAgeMs) {
  for (const [key, timestamp] of store) {
    if (!Number.isFinite(timestamp) || now - timestamp > maxAgeMs) store.delete(key);
  }
}

module.exports = { countRecent, recordWindowEvent, classifyMessage, claimCooldown, pruneTimestampMap };
