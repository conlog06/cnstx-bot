// Discord-Level: XP fürs Schreiben (max. 1× pro Minute) und für Zeit im Sprachkanal (nicht allein, nicht AFK/stumm).
// Level-Up → Glückwunsch und Level-Rollen (⭐ Level 5, 10, 20, 30, 50, 75, 100).
// /rang · /levels   ·   Einstellungen: "levels": { "roles": [5,10,20,30,50,75,100], "channel": "…" }
"use strict";
const { SlashCommandBuilder, Events } = require("discord.js");

const need = l => 5 * l * l + 50 * l + 100; // XP von Level l auf l+1
const ROLE_STYLE = { 5: "#95A5A6", 10: "#2ECC71", 20: "#3498DB", 30: "#9B59B6", 50: "#F1C40F", 75: "#E67E22", 100: "#E74C3C" };

module.exports = ({ client, config, store, util }) => {
  const data = store.get("levels", {}); // userId → { xp, level, total, last }
  const cfg = () => ({ roles: [5, 10, 20, 30, 50, 75, 100], ...(config.levels || {}) });
  let dirty = false;
  const save = () => { dirty = true; };
  setInterval(() => { if (dirty) { store.set("levels", data); dirty = false; } }, 15_000);

  const commands = [
    new SlashCommandBuilder().setName("rang").setDescription("Dein Discord-Level").setDMPermission(false)
      .addUserOption(o => o.setName("mitglied").setDescription("Von wem?")),
    new SlashCommandBuilder().setName("levels").setDescription("Top 10 der aktivsten Mitglieder").setDMPermission(false)
  ];

  async function levelRole(guild, level) {
    const ids = store.get("levelRoles", {});
    let role = ids[level] && guild.roles.cache.get(ids[level]);
    if (!role) {
      role = guild.roles.cache.find(r => r.name === `⭐ Level ${level}`) || await guild.roles.create({
        name: `⭐ Level ${level}`, colors: { primaryColor: ROLE_STYLE[level] || "#99AAB5" }, hoist: false, mentionable: false, reason: "Level-Rolle"
      }).catch(() => null);
      if (role) { ids[level] = role.id; store.set("levelRoles", ids); }
    }
    return role;
  }

  async function levelUp(member, level, channel) {
    const c = cfg();
    const lines = [`🎉 ${member} ist jetzt **Level ${level}**!`];
    // höchste erreichte Level-Rolle geben, niedrigere entfernen
    const reached = c.roles.filter(l => l <= level).sort((a, b) => b - a)[0];
    if (reached) {
      const role = await levelRole(member.guild, reached);
      if (role && !member.roles.cache.has(role.id)) {
        const all = store.get("levelRoles", {});
        await member.roles.remove(Object.values(all).filter(id => id !== role.id && member.roles.cache.has(id)), "Level-Rolle").catch(() => {});
        await member.roles.add(role, "Level erreicht").then(() => lines.push(`🏅 Neue Rolle: ${role}`)).catch(() => {});
      }
    }
    const ch = await util.channel(client, c.channel || config.channels.levelUp) || channel;
    if (ch) await ch.send({ embeds: [util.embed(null, lines.join("\n")).setThumbnail(member.displayAvatarURL())], allowedMentions: { users: [member.id] } }).catch(() => {});
  }

  async function give(member, xp, channel) {
    if (!member || member.user.bot) return;
    const d = data[member.id] = data[member.id] || { xp: 0, level: 0, total: 0, last: 0 };
    d.xp += xp; d.total += xp;
    let up = false;
    while (d.xp >= need(d.level)) { d.xp -= need(d.level); d.level++; up = true; }
    save();
    if (up) await levelUp(member, d.level, channel);
  }

  function bar(d) {
    const pct = d.xp / need(d.level);
    return "▰".repeat(Math.round(pct * 12)) + "▱".repeat(12 - Math.round(pct * 12));
  }

  async function handle(i) {
    if (!i.isChatInputCommand()) return false;
    if (i.commandName === "rang") {
      const user = i.options.getUser("mitglied") || i.user;
      const d = data[user.id] || { xp: 0, level: 0, total: 0 };
      const place = Object.entries(data).sort((a, b) => b[1].total - a[1].total).findIndex(([id]) => id === user.id) + 1;
      const e = util.embed(`⭐ Level ${d.level}`, `${user}\n\n${bar(d)}  **${d.xp}** / ${need(d.level)} XP\n\n🏆 Platz **${place || "–"}** · ✨ ${d.total} XP gesamt`)
        .setThumbnail(user.displayAvatarURL());
      return i.reply({ embeds: [e], allowedMentions: { parse: [] } });
    }
    if (i.commandName === "levels") {
      const top = Object.entries(data).sort((a, b) => b[1].total - a[1].total).slice(0, 10);
      const medal = n => ["🥇", "🥈", "🥉"][n] || `\`${n + 1}.\``;
      return i.reply({ embeds: [util.embed("🏆 Aktivste Mitglieder", top.length
        ? top.map(([id, d], n) => `${medal(n)} <@${id}> – Level **${d.level}** · ${d.total} XP`).join("\n") : "Noch keine XP gesammelt.")],
        allowedMentions: { parse: [] } });
    }
    return false;
  }

  // Sprachkanal-XP: jede Minute 8–12 XP für alle, die mit mind. einer weiteren Person reden
  async function voiceTick() {
    const guild = client.guilds.cache.get(config.guildId);
    if (!guild) return;
    for (const ch of guild.channels.cache.values()) {
      if (!ch.isVoiceBased() || ch.id === guild.afkChannelId) continue;
      const humans = ch.members.filter(m => !m.user.bot);
      if (humans.size < 2) continue;
      for (const m of humans.values()) {
        if (m.voice.selfDeaf || m.voice.serverDeaf || m.voice.selfMute) continue;
        await give(m, 8 + Math.floor(Math.random() * 5), null);
      }
    }
  }

  return {
    commands, handle,
    events: {
      [Events.MessageCreate]: async msg => {
        if (msg.author.bot || !msg.guild || msg.content.length < 3) return;
        const d = data[msg.author.id];
        if (d && Date.now() - d.last < 60_000) return;
        (data[msg.author.id] = data[msg.author.id] || { xp: 0, level: 0, total: 0, last: 0 }).last = Date.now();
        await give(msg.member, 15 + Math.floor(Math.random() * 11), msg.channel);
      }
    },
    ready() { setInterval(() => voiceTick().catch(() => {}), 60_000); }
  };
};
