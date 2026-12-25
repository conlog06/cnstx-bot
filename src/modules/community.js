// Community & Moderation: Willkommen + Auto-Rolle, Regeln-Panel, Auto-Mod, Gewinnspiele, Umfragen, /clear
"use strict";

// Standard-Regeln – eigene Regeln: "rules": ["…", "…"] in config.json
const DEFAULT_RULES = [
  "Geht respektvoll miteinander um – keine Beleidigungen, Belästigung oder Diskriminierung.",
  "Rassistische, extremistische, sexistische und pornografische Inhalte sind verboten.",
  "Kein Spam, keine Massen-Erwähnungen und keine unnötigen Pings.",
  "Werbung (auch per DM) ist nur mit Erlaubnis des Teams erlaubt.",
  "Nutzt die passenden Kanäle für eure Themen.",
  "Gebt keine privaten Daten weiter – weder eure noch die von anderen.",
  "Gebt euch nicht als andere Personen oder Teammitglieder aus.",
  "Aufnahmen von Stimmen ohne Einverständnis sind verboten.",
  "Schädliche Links, Scam und Dateien mit Malware führen zum sofortigen Bann.",
  "Anweisungen des Teams sind zu befolgen. Bei Problemen öffnet ein Ticket.",
  "Bannumgehung mit Zweitaccounts führt zu einem permanenten Bann.",
  "Es gelten die Nutzungsbedingungen und Community-Richtlinien von Discord."
];
const {
  SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, Events
} = require("discord.js");

module.exports = ({ client, config, store, util }) => {
  const ranks = require("../ranks")(config);
  const giveaways = store.get("giveaways", {}); // messageId → { channel, prize, winners, end, entries:[], host, ended }
  const polls = store.get("polls", {});         // messageId → { question, options:[], votes:{userId:index}, end, channel, ended }

  const commands = [
    new SlashCommandBuilder().setName("regelnpanel").setDescription("Regeln mit „Akzeptieren“-Button posten")
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addStringOption(o => o.setName("text").setDescription("Eigener Regeltext (\\n = Zeilenumbruch) – leer = Standard-Regeln").setRequired(false)),
    new SlashCommandBuilder().setName("giveaway").setDescription("Gewinnspiel")
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers).setDMPermission(false)
      .addSubcommand(s => s.setName("start").setDescription("Gewinnspiel starten")
        .addStringOption(o => o.setName("preis").setDescription("Was gibt es zu gewinnen?").setRequired(true))
        .addStringOption(o => o.setName("dauer").setDescription("z. B. 30m, 2h, 1d").setRequired(true))
        .addIntegerOption(o => o.setName("gewinner").setDescription("Anzahl Gewinner").setMinValue(1).setMaxValue(20)))
      .addSubcommand(s => s.setName("beenden").setDescription("Sofort auslosen")
        .addStringOption(o => o.setName("nachricht").setDescription("Nachrichten-ID").setRequired(true)))
      .addSubcommand(s => s.setName("neu").setDescription("Neu auslosen")
        .addStringOption(o => o.setName("nachricht").setDescription("Nachrichten-ID").setRequired(true))),
    new SlashCommandBuilder().setName("umfrage").setDescription("Umfrage mit Buttons starten")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption(o => o.setName("frage").setDescription("Frage").setRequired(true))
      .addStringOption(o => o.setName("optionen").setDescription("Antworten mit ; getrennt (max. 5) – leer = Ja/Nein"))
      .addStringOption(o => o.setName("dauer").setDescription("z. B. 1h, 1d (leer = 24h)")),
    new SlashCommandBuilder().setName("clear").setDescription("Nachrichten löschen")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption(o => o.setName("anzahl").setDescription("1–100").setRequired(true).setMinValue(1).setMaxValue(100))
  ];

  function parseDuration(s) {
    const m = /^(\d+)\s*(s|m|h|d|w)$/i.exec(String(s || "").trim());
    if (!m) return null;
    return Number(m[1]) * { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3, w: 604800e3 }[m[2].toLowerCase()];
  }

  // ---------------------------------------------------------------- Gewinnspiele

  function giveawayEmbed(g) {
    return util.embed("🎉 Gewinnspiel", `**${util.clean(g.prize)}**\n\n${g.ended ? "Beendet" : `Endet <t:${Math.floor(g.end / 1000)}:R>`}\nGewinner: **${g.winners}** · Teilnehmer: **${g.entries.length}**`
      + (g.result ? `\n\n🏆 ${g.result.length ? g.result.map(id => `<@${id}>`).join(", ") : "Keine Teilnehmer"}` : ""))
      .setColor(g.ended ? 0x777777 : 0xf9d423);
  }

  function giveawayRow(g) {
    return new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("gw:join").setLabel(g.ended ? "Beendet" : "Teilnehmen")
      .setEmoji("🎉").setStyle(ButtonStyle.Success).setDisabled(!!g.ended));
  }

  async function drawGiveaway(id, reroll) {
    const g = giveaways[id];
    if (!g || g.ended && !reroll) return;
    const pool = [...g.entries], winners = [];
    while (pool.length && winners.length < g.winners) winners.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    g.ended = true;
    g.result = winners;
    store.set("giveaways", giveaways);
    const ch = await util.channel(client, g.channel);
    if (!ch) return;
    const msg = await ch.messages.fetch(id).catch(() => null);
    if (msg) await msg.edit({ embeds: [giveawayEmbed(g)], components: [giveawayRow(g)] }).catch(() => {});
    await ch.send(winners.length ? `🎉 Glückwunsch ${winners.map(w => `<@${w}>`).join(", ")}! Ihr habt **${util.clean(g.prize)}** gewonnen.\nMeldet euch per Ticket.`
      : "Niemand hat teilgenommen 😢").catch(() => {});
  }

  // ---------------------------------------------------------------- Umfragen

  function pollEmbed(p) {
    const counts = p.options.map((_, idx) => Object.values(p.votes).filter(v => v === idx).length);
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    const lines = p.options.map((o, idx) => {
      const pct = Math.round(counts[idx] * 100 / total);
      return `**${util.clean(o)}**\n${"🟦".repeat(Math.round(pct / 10))}${"⬛".repeat(10 - Math.round(pct / 10))} ${counts[idx]} (${pct}%)`;
    });
    return util.embed("📊 " + util.clean(p.question), lines.join("\n\n") + `\n\n${p.ended ? "Beendet" : `Endet <t:${Math.floor(p.end / 1000)}:R>`} · ${Object.keys(p.votes).length} Stimmen`);
  }

  function pollRow(p) {
    return new ActionRowBuilder().addComponents(p.options.map((o, idx) => new ButtonBuilder().setCustomId("poll:" + idx)
      .setLabel(o.slice(0, 80)).setStyle(ButtonStyle.Secondary).setDisabled(!!p.ended)));
  }

  async function tick() {
    const now = Date.now();
    for (const [id, g] of Object.entries(giveaways)) {
      if (!g.ended && g.end <= now) await drawGiveaway(id);
      if (g.ended && now - g.end > 14 * 86400e3) delete giveaways[id];
    }
    for (const [id, p] of Object.entries(polls)) {
      if (!p.ended && p.end <= now) {
        p.ended = true;
        const ch = await util.channel(client, p.channel);
        const msg = ch ? await ch.messages.fetch(id).catch(() => null) : null;
        if (msg) await msg.edit({ embeds: [pollEmbed(p)], components: [pollRow(p)] }).catch(() => {});
      }
      if (p.ended && now - p.end > 14 * 86400e3) delete polls[id];
    }
    store.set("giveaways", giveaways);
    store.set("polls", polls);
  }

  // ---------------------------------------------------------------- Auto-Mod

  const recent = new Map(); // userId → [timestamps]

  async function automod(msg) {
    if (!config.features.automod || !msg.guild || msg.author.bot || !msg.member) return;
    if (util.isStaff(msg.member) || msg.member.permissions.has(PermissionFlagsBits.ManageMessages)) return;
    const a = config.automod || {};
    const text = msg.content || "";
    let reason = null;
    if (a.blockInvites && /(discord\.gg|discord(app)?\.com\/invite)\/\w+/i.test(text)) reason = "Discord-Einladung";
    if (!reason && a.blockLinks) {
      const urls = text.match(/https?:\/\/([^\s/]+)/gi) || [];
      const allowed = (a.allowedDomains || []).map(d => d.toLowerCase());
      if (urls.some(u => { const host = u.replace(/https?:\/\//i, "").toLowerCase(); return !allowed.some(d => host === d || host.endsWith("." + d)); })) reason = "Link";
    }
    if (!reason && (a.badWords || []).length) {
      const low = text.toLowerCase();
      if (a.badWords.some(w => w && low.includes(String(w).toLowerCase()))) reason = "verbotenes Wort";
    }
    if (reason) {
      await msg.delete().catch(() => {});
      const warn = await msg.channel.send(`${msg.author}, das ist hier nicht erlaubt (${reason}).`).catch(() => null);
      if (warn) setTimeout(() => warn.delete().catch(() => {}), 6000);
      return log(`🧹 Nachricht von ${msg.author} gelöscht (${reason}) in ${msg.channel}:\n> ${util.clean(text).slice(0, 500)}`);
    }
    // Spam: zu viele Nachrichten in kurzer Zeit → Timeout
    const now = Date.now(), list = (recent.get(msg.author.id) || []).filter(t => now - t < (a.spamSeconds || 6) * 1000);
    list.push(now);
    recent.set(msg.author.id, list);
    if (list.length >= (a.spamMessages || 5)) {
      recent.delete(msg.author.id);
      if (msg.member.moderatable) {
        await msg.member.timeout((a.timeoutMinutes || 5) * 60e3, "Spam").catch(() => {});
        await msg.channel.send(`${msg.author} wurde wegen Spam für ${a.timeoutMinutes || 5} Minuten stummgeschaltet.`).catch(() => {});
        return log(`⏱️ ${msg.author} Timeout (Spam) in ${msg.channel}`);
      }
    }
  }

  async function log(text) {
    const ch = await util.channel(client, config.channels.modLog);
    if (ch) await ch.send({ embeds: [util.embed("Auto-Mod", text)] }).catch(() => {});
  }

  // ---------------------------------------------------------------- Interaktionen

  function rulesPanel(custom) {
    const rules = Array.isArray(config.rules) && config.rules.length ? config.rules : DEFAULT_RULES;
    const text = custom ? custom.replace(/\\n/g, "\n") : `Willkommen auf **${config.brand.name}**! Damit sich hier alle wohlfühlen, gelten diese Regeln:\n\n`
      + rules.map((r, n) => `**${n + 1}.** ${r}`).join("\n\n");
    return {
      embeds: [util.embed("📜 Regeln", text.slice(0, 3900) + "\n\n> Klicke auf **Regeln akzeptieren**, um alle Kanäle freizuschalten.").setTimestamp(null)],
      components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("rules:accept").setLabel("Regeln akzeptieren").setEmoji("✅").setStyle(ButtonStyle.Success))]
    };
  }

  async function handle(i) {
    if (i.isChatInputCommand()) {
      if (i.commandName === "regelnpanel") {
        await i.channel.send(rulesPanel(i.options.getString("text")));
        return i.reply({ content: "✅ Gepostet.", flags: 64 });
      }
      if (i.commandName === "clear") {
        const n = i.options.getInteger("anzahl");
        const deleted = await i.channel.bulkDelete(n, true).catch(() => null);
        return i.reply({ content: `🧹 ${deleted ? deleted.size : 0} Nachrichten gelöscht (ältere als 14 Tage gehen nicht).`, flags: 64 });
      }
      if (i.commandName === "giveaway") {
        if (!config.features.giveaways) return i.reply({ content: "Gewinnspiele sind deaktiviert.", flags: 64 });
        const sub = i.options.getSubcommand();
        if (sub === "start") {
          const ms = parseDuration(i.options.getString("dauer"));
          if (!ms || ms > 30 * 86400e3) return i.reply({ content: "Dauer wie 30m, 2h, 1d (max. 30 Tage).", flags: 64 });
          const g = { channel: i.channelId, prize: i.options.getString("preis"), winners: i.options.getInteger("gewinner") || 1, end: Date.now() + ms, entries: [], host: i.user.id };
          const ping = store.get("selfRoles", {})["🔔 Benachrichtigungen|Gewinnspiele"];
          const msg = await i.channel.send({ content: ping ? `<@&${ping}>` : undefined, embeds: [giveawayEmbed(g)], components: [giveawayRow(g)], allowedMentions: { roles: ping ? [ping] : [] } });
          giveaways[msg.id] = g;
          store.set("giveaways", giveaways);
          return i.reply({ content: `✅ Gewinnspiel gestartet (ID ${msg.id}).`, flags: 64 });
        }
        const id = i.options.getString("nachricht");
        if (!giveaways[id]) return i.reply({ content: "Gewinnspiel nicht gefunden.", flags: 64 });
        await drawGiveaway(id, sub === "neu");
        return i.reply({ content: "✅ Ausgelost.", flags: 64 });
      }
      if (i.commandName === "umfrage") {
        if (!config.features.polls) return i.reply({ content: "Umfragen sind deaktiviert.", flags: 64 });
        const opts = (i.options.getString("optionen") || "Ja;Nein").split(";").map(s => s.trim()).filter(Boolean).slice(0, 5);
        if (opts.length < 2) return i.reply({ content: "Mindestens 2 Antworten.", flags: 64 });
        const p = { question: i.options.getString("frage"), options: opts, votes: {}, end: Date.now() + (parseDuration(i.options.getString("dauer")) || 86400e3), channel: i.channelId };
        const msg = await i.channel.send({ embeds: [pollEmbed(p)], components: [pollRow(p)] });
        polls[msg.id] = p;
        store.set("polls", polls);
        return i.reply({ content: "✅ Umfrage gestartet.", flags: 64 });
      }
      return false;
    }

    if (i.isButton()) {
      if (i.customId === "rules:accept") {
        const role = config.roles.member;
        if (!role || !/^\d+$/.test(role)) return i.reply({ content: "Keine Mitglieds-Rolle eingestellt.", flags: 64 });
        if (i.member.roles.cache.has(role)) return i.reply({ content: "Du hast die Regeln bereits akzeptiert. ✅", flags: 64 });
        const ok = await i.member.roles.add(role, "Regeln akzeptiert").then(() => true, () => false);
        return i.reply({ content: ok ? `✅ Danke! Viel Spaß auf **${config.brand.name}**.${config.channels.selfRoles ? ` Rollen holst du dir in <#${config.channels.selfRoles}>.` : ""}`
          : "❌ Ich konnte dir die Rolle nicht geben – bitte melde dich beim Team.", flags: 64 });
      }
      if (i.customId === "gw:join") {
        const g = giveaways[i.message.id];
        if (!g || g.ended) return i.reply({ content: "Dieses Gewinnspiel ist vorbei.", flags: 64 });
        const idx = g.entries.indexOf(i.user.id);
        if (idx >= 0) g.entries.splice(idx, 1); else g.entries.push(i.user.id);
        store.set("giveaways", giveaways);
        await i.update({ embeds: [giveawayEmbed(g)], components: [giveawayRow(g)] });
        await i.followUp({ content: idx >= 0 ? "Du nimmst nicht mehr teil." : "🎉 Du nimmst teil – viel Glück!", flags: 64 });
        return true;
      }
      if (i.customId.startsWith("poll:")) {
        const p = polls[i.message.id];
        if (!p || p.ended) return i.reply({ content: "Diese Umfrage ist beendet.", flags: 64 });
        p.votes[i.user.id] = Number(i.customId.split(":")[1]);
        store.set("polls", polls);
        await i.update({ embeds: [pollEmbed(p)], components: [pollRow(p)] });
        return true;
      }
    }
    return false;
  }

  return {
    commands, handle, rulesPanel,
    ready: () => setInterval(tick, 20e3),
    events: {
      [Events.GuildMemberAdd]: async member => {
        if (member.guild.id !== config.guildId) return;
        // Bots: Bot-Rolle statt Willkommensnachricht
        if (member.user.bot) {
          if (ranks.isId(config.roles.bots)) await member.roles.add(config.roles.bots, "Bot-Rolle");
          return;
        }
        if (!config.features.welcome) return;
        if (config.roles.autorole && /^\d+$/.test(config.roles.autorole)) await member.roles.add(config.roles.autorole).catch(() => {});
        const ch = await util.channel(client, config.channels.welcome);
        if (!ch) return;
        const e = util.embed(`Willkommen, ${member.user.globalName || member.user.username}! 👋`,
          `Schön, dass du auf dem **${config.brand.name}**-Discord bist!\n\n📜 Lies die Regeln${config.channels.rules ? ` in <#${config.channels.rules}>` : ""} und klicke auf **Regeln akzeptieren** – dann sind alle Kanäle offen.`)
          .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
          .setFooter({ text: `Mitglied #${member.guild.memberCount}` });
        // Willkommens-Bild (abschaltbar: "welcome": { "image": false })
        let files = [];
        if (config.welcome?.image !== false) {
          const png = await require("../welcomecard").render({
            name: member.user.globalName || member.user.username, avatarUrl: member.user.displayAvatarURL({ extension: "png", size: 256 }),
            number: member.guild.memberCount, server: config.brand.name, color: config.brand.color || "#E5132B"
          }).catch(() => null);
          if (png) { files = [{ attachment: png, name: "willkommen.png" }]; e.setImage("attachment://willkommen.png").setThumbnail(null); }
        }
        await ch.send({ content: `${member}`, embeds: [e], files }).catch(() => {});
      },
      [Events.MessageCreate]: automod
    }
  };
};
