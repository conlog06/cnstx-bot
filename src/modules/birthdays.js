// Geburtstage: /geburtstag setzen|entfernen|liste. Am Tag selbst: Glückwunsch, Rolle „🎂 Geburtstagskind“ für 24 h.
// Einstellungen: "birthdays": { "channel": "" }  (Kanal sonst Community-Chat bzw. Willkommen)
"use strict";
const { SlashCommandBuilder } = require("discord.js");

module.exports = ({ client, config, store, util }) => {
  const data = store.get("birthdays", {}); // userId → { d, m, y }
  const done = store.get("birthdaysDone", {}); // "YYYY-userId" → true
  const cfg = () => ({ channel: "", ...(config.birthdays || {}) });

  const commands = [
    new SlashCommandBuilder().setName("geburtstag").setDescription("Geburtstag eintragen / Set your birthday").setDMPermission(false)
      .addSubcommand(s => s.setName("setzen").setDescription("z. B. 24.12. oder 24.12.2005").addStringOption(o => o.setName("datum").setDescription("TT.MM. oder TT.MM.JJJJ").setRequired(true)))
      .addSubcommand(s => s.setName("entfernen").setDescription("Eintrag löschen"))
      .addSubcommand(s => s.setName("liste").setDescription("Die nächsten Geburtstage"))
  ];

  const berlin = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Berlin" }));

  async function role(guild) {
    let id = store.get("birthdayRole", null), r = id && guild.roles.cache.get(id);
    if (!r) {
      r = guild.roles.cache.find(x => x.name === "🎂 Geburtstagskind") || await guild.roles.create({ name: "🎂 Geburtstagskind", hoist: true,
        colors: { primaryColor: "#FF9FF3", secondaryColor: "#FECA57" }, reason: "Geburtstage" })
        .catch(() => guild.roles.create({ name: "🎂 Geburtstagskind", hoist: true, colors: { primaryColor: "#FF9FF3" } }).catch(() => null));
      if (r) store.set("birthdayRole", r.id);
    }
    return r;
  }

  async function tick() {
    const guild = client.guilds.cache.get(config.guildId);
    if (!guild) return;
    const now = berlin(), d = now.getDate(), m = now.getMonth() + 1, y = now.getFullYear();
    const r = await role(guild);
    // Rolle von gestern entfernen
    if (r) for (const mem of r.members.values()) { const b = data[mem.id]; if (!b || b.d !== d || b.m !== m) await mem.roles.remove(r, "Geburtstag vorbei").catch(() => {}); }
    for (const [id, b] of Object.entries(data)) {
      if (b.d !== d || b.m !== m || done[`${y}-${id}`]) continue;
      done[`${y}-${id}`] = true;
      store.set("birthdaysDone", done);
      const mem = await guild.members.fetch(id).catch(() => null);
      if (!mem) continue;
      if (r) await mem.roles.add(r, "Geburtstag").catch(() => {});
      const age = b.y ? ` – **${y - b.y}** Jahre` : "";
      const ch = await util.channel(client, cfg().channel || config.channels.chat || config.channels.welcome);
      if (ch) await ch.send({ content: `${mem}`, embeds: [util.embed("🎂 Alles Gute zum Geburtstag!", `Heute feiert ${mem} Geburtstag${age}! 🎉🥳`)
        .setColor(0xff9ff3).setThumbnail(mem.displayAvatarURL())], allowedMentions: { users: [id] } }).catch(() => {});
    }
  }

  async function handle(i) {
    if (!i.isChatInputCommand() || i.commandName !== "geburtstag") return false;
    const t = (de, en) => (i.locale?.startsWith("en") ? en : de);
    const sub = i.options.getSubcommand();
    if (sub === "entfernen") { delete data[i.user.id]; store.set("birthdays", data); return i.reply({ content: t("🗑️ Geburtstag gelöscht.", "🗑️ Birthday removed."), flags: 64 }); }
    if (sub === "liste") {
      const now = berlin();
      const next = Object.entries(data).map(([id, b]) => {
        let dt = new Date(now.getFullYear(), b.m - 1, b.d);
        if (dt < new Date(now.getFullYear(), now.getMonth(), now.getDate())) dt = new Date(now.getFullYear() + 1, b.m - 1, b.d);
        return { id, b, dt };
      }).sort((a, b) => a.dt - b.dt).slice(0, 10);
      return i.reply({ embeds: [util.embed(t("🎂 Nächste Geburtstage", "🎂 Upcoming birthdays"), next.length
        ? next.map(x => `**${String(x.b.d).padStart(2, "0")}.${String(x.b.m).padStart(2, "0")}.** – <@${x.id}>`).join("\n") : "–")], allowedMentions: { parse: [] } });
    }
    const m = i.options.getString("datum").trim().match(/^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/);
    const d = m && Number(m[1]), mo = m && Number(m[2]), y = m && m[3] ? Number(m[3]) : null;
    const valid = m && mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(2024, mo, 0).getDate() && (!y || (y > 1920 && y <= new Date().getFullYear() - 5));
    if (!valid) return i.reply({ content: t("❌ Format: `24.12.` oder `24.12.2005`", "❌ Format: `24.12.` or `24.12.2005` (day.month.)"), flags: 64 });
    data[i.user.id] = { d, m: mo, y };
    store.set("birthdays", data);
    return i.reply({ content: t(`🎂 Gespeichert: **${String(d).padStart(2, "0")}.${String(mo).padStart(2, "0")}.** – an dem Tag gibt's eine Überraschung!`, `🎂 Saved: **${d}/${mo}** – expect a surprise on that day!`), flags: 64 });
  }

  return { commands, handle, ready() { tick(); setInterval(tick, 30 * 60_000); } };
};
