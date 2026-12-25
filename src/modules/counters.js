// Live-Zähler in Kanalnamen: 👥 Mitglieder · 💎 Boosts · 🔊 Im Voice. /setup legt die gesperrten Sprachkanäle an.
// Discord erlaubt nur 2 Umbenennungen pro 10 Minuten und Kanal – deshalb wird alle 10 Minuten aktualisiert.
"use strict";

module.exports = ({ client, config }) => {
  const names = {
    members: g => `👥 Mitglieder: ${g.memberCount}`,
    boosts: g => `💎 Boosts: ${g.premiumSubscriptionCount || 0}`,
    voice: g => `🔊 Im Voice: ${g.voiceStates.cache.filter(v => v.channelId && v.channelId !== g.afkChannelId).size}`
  };

  async function update() {
    const ids = config.channels.counters || {};
    if (!Object.keys(ids).length) return;
    const guild = await client.guilds.fetch(config.guildId).catch(() => null);
    if (!guild) return;
    for (const [k, id] of Object.entries(ids)) {
      const ch = await guild.channels.fetch(id).catch(() => null);
      const name = names[k]?.(guild);
      if (ch && name && ch.name !== name) await ch.setName(name, "Live-Zähler").catch(() => {});
    }
  }

  return { names, ready() { update(); setInterval(update, 10 * 60_000); } };
};
