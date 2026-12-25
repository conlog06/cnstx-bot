// Vorschläge: Nachrichten im Vorschlagskanal (oder /vorschlag) werden zur Karte mit 👍/👎 und eigenem Diskussions-Thread.
// Moderator+ setzt den Status: angenommen, in Arbeit, umgesetzt, abgelehnt. Der Einreicher bekommt eine DM.
// Den Kanal legt /setup an.
"use strict";
const { SlashCommandBuilder, Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require("discord.js");

const STATUS = {
  open: { label: "Offen", emoji: "🟡", color: 0xf1c40f },
  accepted: { label: "Angenommen", emoji: "✅", color: 0x2ecc71 },
  progress: { label: "In Arbeit", emoji: "🛠️", color: 0x3498db },
  done: { label: "Umgesetzt", emoji: "🎉", color: 0x9b59b6 },
  denied: { label: "Abgelehnt", emoji: "✖️", color: 0xe74c3c }
};

module.exports = ({ client, config, store, util }) => {
  const ranks = require("../ranks")(config);
  const data = store.get("suggestions", { next: 1, items: {} }); // messageId → { no, user, text, status, up:[], down:[], by }
  const save = () => store.set("suggestions", data);

  const commands = [
    new SlashCommandBuilder().setName("vorschlag").setDescription("Einen Vorschlag für den Server einreichen").setDMPermission(false)
      .addStringOption(o => o.setName("text").setDescription("Dein Vorschlag").setRequired(true).setMinLength(15).setMaxLength(1500))
  ];

  function card(s, user) {
    const st = STATUS[s.status];
    const total = s.up.length + s.down.length;
    const pct = total ? Math.round(s.up.length / total * 100) : 0;
    const bar = "🟩".repeat(Math.round(pct / 10)) + "⬛".repeat(10 - Math.round(pct / 10));
    const e = util.embed(`💡 Vorschlag #${s.no}`, util.clean(s.text).slice(0, 3500))
      .setColor(st.color)
      .setAuthor({ name: user ? user.displayName || user.username : "Vorschlag", iconURL: user?.displayAvatarURL?.() })
      .addFields({ name: "Abstimmung", value: `${bar}\n👍 **${s.up.length}** · 👎 **${s.down.length}** · ${pct} % dafür`, inline: false },
        { name: "Status", value: `${st.emoji} **${st.label}**${s.by ? ` – <@${s.by}>` : ""}${s.note ? `\n> ${util.clean(s.note)}` : ""}` });
    const open = s.status === "open" || s.status === "accepted" || s.status === "progress";
    return { embeds: [e], components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("sug:up").setEmoji("👍").setLabel(String(s.up.length)).setStyle(ButtonStyle.Success).setDisabled(!open),
        new ButtonBuilder().setCustomId("sug:down").setEmoji("👎").setLabel(String(s.down.length)).setStyle(ButtonStyle.Danger).setDisabled(!open)),
      new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("sug:status").setPlaceholder("Status setzen (Moderator+)")
        .addOptions(Object.entries(STATUS).map(([v, x]) => ({ label: x.label, value: v, emoji: x.emoji }))))] };
  }

  async function post(channel, member, text) {
    const s = { no: data.next++, user: member.id, text, status: "open", up: [], down: [], at: Date.now() };
    const msg = await channel.send(card(s, member));
    data.items[msg.id] = s;
    save();
    await msg.startThread({ name: `💬 Vorschlag #${s.no}`, autoArchiveDuration: 10080 }).catch(() => {});
    return msg;
  }

  async function handle(i) {
    if (i.isChatInputCommand() && i.commandName === "vorschlag") {
      const ch = await util.channel(client, config.channels.suggestions);
      if (!ch) return i.reply({ content: "❌ Es gibt noch keinen Vorschlagskanal.", flags: 64 });
      const msg = await post(ch, i.member, i.options.getString("text"));
      return i.reply({ content: `✅ Danke! Dein Vorschlag: ${msg.url}`, flags: 64 });
    }
    if ((i.isButton() || i.isStringSelectMenu()) && i.customId.startsWith("sug:")) {
      const s = data.items[i.message.id];
      if (!s) return i.reply({ content: "Vorschlag nicht gefunden.", flags: 64 });
      const author = await i.guild.members.fetch(s.user).catch(() => null);
      if (i.customId === "sug:status") {
        if (!await ranks.atLeast(i.member, "mod")) return i.reply({ content: "❌ Status setzen erst ab Moderator.", flags: 64 });
        s.status = i.values[0]; s.by = i.user.id;
        save();
        await i.update(card(s, author));
        if (s.status !== "open") await author?.send(`💡 Dein Vorschlag #${s.no} auf **${config.brand.name}** ist jetzt: **${STATUS[s.status].emoji} ${STATUS[s.status].label}**\n${i.message.url}`).catch(() => {});
        return true;
      }
      const up = i.customId === "sug:up";
      const mine = up ? s.up : s.down, other = up ? s.down : s.up;
      if (mine.includes(i.user.id)) mine.splice(mine.indexOf(i.user.id), 1);
      else { mine.push(i.user.id); if (other.includes(i.user.id)) other.splice(other.indexOf(i.user.id), 1); }
      save();
      return i.update(card(s, author));
    }
    return false;
  }

  const panel = () => ({ embeds: [util.embed("💡 Vorschläge", "Schreib deinen Vorschlag einfach hier in den Kanal (oder nutze `/vorschlag`). Jeder kann abstimmen, das Team setzt den Status.")] });

  return {
    commands, handle, panel,
    events: {
      // einfach in den Vorschlagskanal schreiben → wird zur Karte
      [Events.MessageCreate]: async msg => {
        if (msg.author.bot || !msg.guild || msg.channelId !== config.channels.suggestions) return;
        const text = msg.content.trim();
        await msg.delete().catch(() => {});
        if (text.length < 15) {
          const w = await msg.channel.send({ content: `${msg.author}, bitte beschreib deinen Vorschlag etwas genauer (mind. 15 Zeichen).` }).catch(() => null);
          if (w) setTimeout(() => w.delete().catch(() => {}), 8000);
          return;
        }
        await post(msg.channel, msg.member, text.slice(0, 1500));
      }
    }
  };
};
