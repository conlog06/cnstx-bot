// Rollen zum Selbstwählen: /rollen-panel postet Auswahlmenüs für Benachrichtigungen, Interessen und Plattform.
// Die Rollen legt der Bot beim ersten Posten selbst an. Eigene Liste: "selfRoles": { "Gruppe": [["Name","Emoji"], …] }
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, StringSelectMenuBuilder } = require("discord.js");

const DEFAULT = {
  "🔔 Benachrichtigungen": [["News", "📢"], ["Events", "🎉"], ["Streams", "🔴"], ["Gewinnspiele", "🎁"], ["Umfragen", "📊"]],
  "🎯 Interessen": [["Gaming", "🎮"], ["Musik", "🎵"], ["Filme & Serien", "🎬"], ["Anime", "🌸"], ["Sport", "⚽"], ["Technik", "💻"], ["Kreatives", "🎨"]],
  "🕹️ Plattform": [["PC", "🖥️"], ["PlayStation", "🎮"], ["Xbox", "🟢"], ["Switch", "🔴"], ["Handy", "📱"]]
};

module.exports = ({ config, store, util }) => {
  const ids = store.get("selfRoles", {}); // "Gruppe|Name" → roleId
  const groups = () => config.selfRoles && Object.keys(config.selfRoles).length ? config.selfRoles : DEFAULT;

  const commands = [
    new SlashCommandBuilder().setName("rollen-panel").setDescription("Panel für Rollen zum Selbstwählen posten (nur Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
  ];

  async function ensureRoles(guild) {
    await guild.roles.fetch();
    for (const [g, list] of Object.entries(groups())) {
      for (const [name, emoji] of list) {
        const key = `${g}|${name}`;
        if (ids[key] && guild.roles.cache.has(ids[key])) continue;
        const full = `${emoji} ${name}`;
        const role = guild.roles.cache.find(r => r.name === full) || await guild.roles.create({ name: full, mentionable: g.includes("Benachrichtigung"), reason: "Rolle zum Selbstwählen" }).catch(() => null);
        if (role) ids[key] = role.id;
      }
    }
    store.set("selfRoles", ids);
  }

  function panel() {
    const rows = Object.entries(groups()).slice(0, 5).map(([g, list], n) => new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`self:${n}`).setPlaceholder(g).setMinValues(0).setMaxValues(list.length)
        .addOptions(list.map(([name, emoji]) => ({ label: name, value: name, emoji })))));
    const e = util.embed("🎭 Wähle deine Rollen", [
      "Such dir aus, worüber du informiert werden willst und was dich interessiert.",
      "", ...Object.entries(groups()).map(([g, list]) => `**${g}**\n${list.map(([n, em]) => `${em} ${n}`).join(" · ")}`),
      "", "> Auswahl ändern = einfach neu auswählen. Alles abwählen entfernt die Rollen der Gruppe."].join("\n"));
    return { embeds: [e], components: rows };
  }

  async function handle(i) {
    if (i.isChatInputCommand() && i.commandName === "rollen-panel") {
      await i.deferReply({ flags: 64 });
      await ensureRoles(i.guild);
      await i.channel.send(panel());
      return i.editReply("✅ Rollen-Panel gepostet. Die Rollen wurden angelegt – bei News/Events kannst du jetzt gezielt diese Rollen pingen.");
    }
    if (i.isStringSelectMenu() && i.customId.startsWith("self:")) {
      const [g, list] = Object.entries(groups())[Number(i.customId.split(":")[1])] || [];
      if (!g) return i.reply({ content: "Dieses Panel ist veraltet.", flags: 64 });
      const chosen = new Set(i.values);
      const add = [], remove = [];
      for (const [name] of list) {
        const id = ids[`${g}|${name}`];
        if (!id) continue;
        if (chosen.has(name) && !i.member.roles.cache.has(id)) add.push(id);
        if (!chosen.has(name) && i.member.roles.cache.has(id)) remove.push(id);
      }
      if (add.length) await i.member.roles.add(add, "Selbst gewählt").catch(() => {});
      if (remove.length) await i.member.roles.remove(remove, "Selbst abgewählt").catch(() => {});
      return i.reply({ content: `✅ ${g}: ${[...chosen].join(", ") || "keine"}`, flags: 64 });
    }
    return false;
  }

  return { commands, handle, ensureRoles, panel };
};
