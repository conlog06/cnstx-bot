// Support-Tickets in Discord: Panel mit Auswahl → Formular → eigener Kanal (Nutzer + Support), Übernehmen, Schließen mit Transkript
"use strict";
const {
  SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, AttachmentBuilder
} = require("discord.js");

module.exports = ({ client, config, store, util, stats }) => {
  const open = store.get("tickets", {}); // channelId → { owner, type, number, claimed }
  const ranks = require("../ranks")(config);
  const P = PermissionFlagsBits;
  const READ = [P.ViewChannel, P.ReadMessageHistory, P.AddReactions];
  const WRITE = [P.SendMessages, P.AttachFiles, P.EmbedLinks, P.UseExternalEmojis];
  const BOT = [...READ, ...WRITE, P.ManageChannels, P.ManageMessages, P.ManageRoles, P.MoveMembers, P.Connect, P.Speak];

  /** Rechte der Ticket-Kategorie: nur Supporter+ (und Bot) sehen sie */
  async function categoryOverwrites(guild) {
    const { t } = await ranks.tiers(guild);
    return [
      { id: guild.id, deny: [P.ViewChannel] },
      { id: client.user.id, allow: BOT },
      ...t.support.map(id => ({ id, allow: [...READ, ...WRITE, P.ManageMessages, P.Connect, P.Speak], deny: [P.MoveMembers] }))
    ];
  }

  /** Ticket-Kategorie holen – fehlt sie, legt der Bot „📂 Offene Tickets“ mit passenden Rechten an */
  async function ensureCategory(guild) {
    const id = config.channels.ticketCategory;
    if (ranks.isId(id)) {
      const cat = await guild.channels.fetch(id).catch(() => null);
      if (cat && cat.type === ChannelType.GuildCategory) return cat;
    }
    const cat = await guild.channels.create({
      name: "📂 Offene Tickets", type: ChannelType.GuildCategory,
      permissionOverwrites: await categoryOverwrites(guild), reason: "Ticket-Kategorie"
    });
    ranks.save([["channels.ticketCategory", cat.id]]);
    return cat;
  }

  const commands = [
    new SlashCommandBuilder().setName("ticketpanel").setDescription("Ticket-Panel in diesem Kanal posten")
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    new SlashCommandBuilder().setName("ticket-add").setDescription("Mitglied zum Ticket hinzufügen").setDMPermission(false)
      .addUserOption(o => o.setName("nutzer").setDescription("Mitglied").setRequired(true))
  ];

  function panel() {
    const types = config.ticketTypes || [];
    const e = util.embed("🎫 Support", "Du hast eine Frage, möchtest jemanden melden oder dich fürs Team bewerben?\nWähle unten eine Kategorie – wir melden uns so schnell wie möglich.");
    const menu = new StringSelectMenuBuilder().setCustomId("ticket:type").setPlaceholder("Kategorie wählen …")
      .addOptions(types.map(t => ({ label: t.label, value: t.id, emoji: t.emoji || undefined })));
    return { embeds: [e], components: [new ActionRowBuilder().addComponents(menu)] };
  }

  async function transcript(channel) {
    let all = [], before;
    for (let n = 0; n < 5; n++) {
      const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
      if (!batch || !batch.size) break;
      all = all.concat([...batch.values()]);
      before = batch.last().id;
    }
    all.reverse();
    return new AttachmentBuilder(Buffer.from(html(channel, all), "utf8"), { name: `${channel.name}.html` });
  }

  /** Verlauf als HTML im Discord-Look (Avatare, Embeds, Bilder) – öffnet sich in jedem Browser */
  function html(channel, msgs) {
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/&lt;@!?(\d+)&gt;/g, (m, id) => `<span class="mention">@${esc(channel.guild.members.cache.get(id)?.displayName || id)}</span>`)
      .replace(/&lt;@&amp;(\d+)&gt;/g, (m, id) => `<span class="mention">@${esc(channel.guild.roles.cache.get(id)?.name || id)}</span>`)
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, "<br>");
    const time = t => new Date(t).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    const color = n => n ? "#" + n.toString(16).padStart(6, "0") : "#5865f2";
    let last = null;
    const body = msgs.map(m => {
      const grouped = last && last.author.id === m.author.id && m.createdTimestamp - last.createdTimestamp < 5 * 60_000;
      last = m;
      const name = m.member?.displayName || m.author.globalName || m.author.username;
      const embeds = m.embeds.map(e => `<div class="embed" style="border-color:${color(e.color)}">${e.title ? `<div class="et">${md(e.title)}</div>` : ""}`
        + `${e.description ? `<div>${md(e.description)}</div>` : ""}${e.fields.map(f => `<div class="ef"><b>${md(f.name)}</b><br>${md(f.value)}</div>`).join("")}`
        + `${e.image?.url ? `<img class="att" src="${esc(e.image.url)}">` : ""}</div>`).join("");
      const atts = [...m.attachments.values()].map(a => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(a.url)
        ? `<a href="${esc(a.url)}"><img class="att" src="${esc(a.url)}"></a>` : `<a class="file" href="${esc(a.url)}">📎 ${esc(a.name)}</a>`).join("");
      const content = `${m.content ? `<div class="c">${md(m.content)}</div>` : ""}${embeds}${atts}`;
      return grouped ? `<div class="m g">${content}</div>`
        : `<div class="m"><img class="av" src="${esc(m.author.displayAvatarURL({ size: 64 }))}"><div><div class="h"><span class="n"${m.author.bot ? ' data-bot="1"' : ""}>${esc(name)}</span>`
          + `<span class="t">${time(m.createdTimestamp)}</span></div>${content}</div></div>`;
    }).join("\n");
    return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(channel.name)}</title><style>
body{background:#313338;color:#dbdee1;font:15px/1.4 "gg sans","Segoe UI",Arial,sans-serif;margin:0}
header{background:#2b2d31;padding:16px 24px;border-bottom:1px solid #1f2023}header h1{margin:0;font-size:18px;color:#f2f3f5}header p{margin:4px 0 0;color:#949ba4;font-size:13px}
main{padding:16px 24px}.m{display:flex;gap:14px;padding:4px 0;margin-top:14px}.m.g{margin:0;padding-left:54px}.av{width:40px;height:40px;border-radius:50%}
.h{display:flex;gap:8px;align-items:baseline}.n{color:#f2f3f5;font-weight:600}.n[data-bot]::after{content:"BOT";background:#5865f2;color:#fff;font-size:10px;padding:1px 4px;border-radius:3px;margin-left:6px}
.t{color:#949ba4;font-size:12px}.c{white-space:normal;word-wrap:break-word}code{background:#1e1f22;padding:1px 4px;border-radius:3px}
.mention{background:rgba(88,101,242,.3);color:#c9cdfb;border-radius:3px;padding:0 2px}a{color:#00a8fc}
.embed{background:#2b2d31;border-left:4px solid;border-radius:4px;padding:8px 12px;margin-top:6px;max-width:520px}.et{font-weight:600;color:#f2f3f5;margin-bottom:4px}.ef{margin-top:6px}
.att{max-width:400px;max-height:300px;border-radius:6px;margin-top:6px;display:block}.file{display:inline-block;margin-top:6px;background:#2b2d31;padding:8px 12px;border-radius:6px}
</style></head><body><header><h1>#${esc(channel.name)}</h1><p>${esc(channel.guild.name)} · ${msgs.length} Nachrichten · exportiert ${time(Date.now())}</p></header><main>
${body}
</main></body></html>`;
  }

  async function handle(i) {
    if (i.isChatInputCommand() && i.commandName === "ticketpanel") {
      if (!config.features.tickets) return i.reply({ content: "Tickets sind deaktiviert.", flags: 64 });
      await i.channel.send(panel());
      return i.reply({ content: "✅ Panel gepostet.", flags: 64 });
    }
    if (i.isChatInputCommand() && i.commandName === "ticket-add") {
      const t = open[i.channelId];
      if (!t || !(util.isSupport(i.member) || await ranks.atLeast(i.member, "support"))) return i.reply({ content: "Nur im Ticket-Kanal und nur fürs Team.", flags: 64 });
      const u = i.options.getUser("nutzer");
      await i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
      return i.reply(`${u} wurde hinzugefügt.`);
    }

    if (i.isStringSelectMenu() && i.customId === "ticket:type") {
      const type = (config.ticketTypes || []).find(t => t.id === i.values[0]);
      const existing = Object.entries(open).find(([, t]) => t.owner === i.user.id);
      if (existing) return i.reply({ content: `Du hast schon ein offenes Ticket: <#${existing[0]}>`, flags: 64 });
      const modal = new ModalBuilder().setCustomId("ticket:create:" + (type ? type.id : "support")).setTitle(type ? type.label : "Ticket")
        .addComponents(
          new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("text").setLabel("Beschreibe dein Anliegen").setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(10).setMaxLength(1500))
        );
      await i.showModal(modal);
      // Auswahl zurücksetzen, damit dieselbe Kategorie erneut gewählt werden kann
      await i.message.edit(panel()).catch(() => {});
      return true;
    }

    if (i.isModalSubmit() && i.customId.startsWith("ticket:create:")) {
      const typeId = i.customId.split(":")[2];
      const type = (config.ticketTypes || []).find(t => t.id === typeId) || { label: "Support", emoji: "🎫" };
      await i.deferReply({ flags: 64 });
      const number = store.get("ticketCounter", 0) + 1;
      store.set("ticketCounter", number);
      const { t: tier } = await ranks.tiers(i.guild);
      const support = tier.support;
      const category = await ensureCategory(i.guild).catch(e => { console.error("Ticket-Kategorie:", e.message); return null; });
      const channel = await i.guild.channels.create({
        name: `ticket-${String(number).padStart(4, "0")}-${i.user.username}`.toLowerCase().slice(0, 90),
        type: ChannelType.GuildText,
        parent: category?.id || null,
        topic: `${type.label} · ${i.user.tag} (${i.user.id})`,
        permissionOverwrites: [
          { id: i.guild.roles.everyone.id, deny: [P.ViewChannel] },
          { id: i.user.id, allow: [...READ, ...WRITE] },
          { id: client.user.id, allow: BOT },
          ...support.map(id => ({ id, allow: [...READ, ...WRITE, P.ManageMessages] }))
        ]
      }).catch(e => { console.error("Ticket-Kanal:", e.message); return null; });
      if (!channel) return i.editReply("❌ Ticket-Kanal konnte nicht erstellt werden (Bot braucht „Kanäle verwalten“).");
      open[channel.id] = { owner: i.user.id, type: typeId, number, claimed: null, created: Date.now() };
      store.set("tickets", open);
      const e = util.embed(`${type.emoji || "🎫"} ${type.label} · #${number}`, util.clean(i.fields.getTextInputValue("text")))
        .addFields({ name: "Von", value: `${i.user}`, inline: true });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket:claim").setLabel("Übernehmen").setStyle(ButtonStyle.Primary).setEmoji("🙋"),
        new ButtonBuilder().setCustomId("ticket:close").setLabel("Schließen").setStyle(ButtonStyle.Danger).setEmoji("🔒"));
      await channel.send({ content: `${i.user} ${support.map(id => `<@&${id}>`).join(" ")}`, embeds: [e], components: [row],
        allowedMentions: { users: [i.user.id], roles: support } });
      return i.editReply(`✅ Ticket erstellt: ${channel}`);
    }

    if (i.isButton() && i.customId.startsWith("ticket:rate:")) {
      const [, , staffId, number, n] = i.customId.split(":");
      const rated = store.get("ticketRatings", {});
      if (rated[number]) return i.reply({ content: "Schon bewertet – danke!", flags: 64 });
      rated[number] = { staff: staffId, stars: Number(n), by: i.user.id, at: Date.now() };
      store.set("ticketRatings", rated);
      stats?.add(staffId, "ratingSum", Number(n));
      stats?.add(staffId, "ratingCount", 1);
      return i.update({ content: `Danke für deine Bewertung: ${"⭐".repeat(Number(n))}`, components: [] });
    }
    if (i.isButton() && i.customId === "ticket:claim") {
      const t = open[i.channelId];
      if (!t) return i.reply({ content: "Kein Ticket.", flags: 64 });
      if (!(util.isSupport(i.member) || await ranks.atLeast(i.member, "support"))) return i.reply({ content: "Nur das Team kann Tickets übernehmen.", flags: 64 });
      if (t.claimed !== i.user.id) stats?.add(i.user.id, "tickets");
      t.claimed = i.user.id;
      store.set("tickets", open);
      return i.reply(`🙋 ${i.user} kümmert sich um dieses Ticket.`);
    }

    if (i.isButton() && i.customId === "ticket:close") {
      const t = open[i.channelId];
      if (!t) return i.reply({ content: "Kein Ticket.", flags: 64 });
      if (t.owner !== i.user.id && !(util.isSupport(i.member) || await ranks.atLeast(i.member, "support"))) return i.reply({ content: "Das darfst du nicht.", flags: 64 });
      await i.reply("🔒 Ticket wird geschlossen …");
      const file = await transcript(i.channel);
      const summary = util.embed(`🔒 Ticket #${t.number} geschlossen`)
        .addFields({ name: "Von", value: `<@${t.owner}>`, inline: true }, { name: "Geschlossen von", value: `${i.user}`, inline: true },
          { name: "Bearbeiter", value: t.claimed ? `<@${t.claimed}>` : "–", inline: true });
      const log = await util.channel(client, config.channels.ticketLog);
      if (log) await log.send({ embeds: [summary], files: [file] }).catch(() => {});
      const owner = await client.users.fetch(t.owner).catch(() => null);
      if (owner) {
        await owner.send({ content: `Dein Ticket #${t.number} auf **${i.guild.name}** wurde geschlossen. Hier ist der Verlauf:`, files: [await transcript(i.channel)] }).catch(() => {});
        // Bewertung (nur wenn ein Teammitglied das Ticket übernommen hat und nicht der Ersteller selbst)
        if (t.claimed && t.claimed !== t.owner) {
          const stars = new ActionRowBuilder().addComponents([1, 2, 3, 4, 5].map(n =>
            new ButtonBuilder().setCustomId(`ticket:rate:${t.claimed}:${t.number}:${n}`).setLabel("⭐".repeat(n)).setStyle(n >= 4 ? ButtonStyle.Success : ButtonStyle.Secondary)));
          await owner.send({ content: `Wie zufrieden warst du mit der Hilfe von **${(await i.guild.members.fetch(t.claimed).catch(() => null))?.displayName || "dem Team"}**?`, components: [stars] }).catch(() => {});
        }
      }
      delete open[i.channelId];
      store.set("tickets", open);
      setTimeout(() => i.channel.delete("Ticket geschlossen").catch(() => {}), 5000);
      return true;
    }
    return false;
  }

  return {
    commands, handle, panel,
    events: {
      // gelöschte Ticket-Kanäle aufräumen
      channelDelete: ch => { if (open[ch.id]) { delete open[ch.id]; store.set("tickets", open); } }
    }
  };
};
