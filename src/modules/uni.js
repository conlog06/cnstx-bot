// Privater Uni-Bereich (nur Rolle 🎓 Uni): Zugang, Klausurplan mit Erinnerungen und gemeinsamer Lern-Timer.
// /uni hinzufuegen|entfernen|liste (Admins) · /klausur eintragen|entfernen|liste · /lernen start|stopp|stand
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const REMIND = [14, 7, 3, 1, 0]; // Tage vor der Klausur
const DAY = 86400e3;

/** Uhrzeit in Deutschland als „UTC“-Zahl, damit man mit Kalendertagen rechnen kann */
const berlin = t => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(t).map(x => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
};
const daysUntil = (at, now = Date.now()) => Math.floor(berlin(at) / DAY) - Math.floor(berlin(now) / DAY);

/** „21.01.“ / „21.01.2027“ + „09:30“ → Zeitpunkt (deutsche Zeit) oder null */
function parseDate(date, time, now = Date.now()) {
  const d = /^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/.exec(date.trim()), t = time ? /^(\d{1,2})[:.](\d{2})$/.exec(time.trim()) : ["", 0, 0];
  if (!d || !t || t[1] > 23 || t[2] > 59) return null;
  const make = y => {
    const wall = Date.UTC(y, d[2] - 1, d[1], t[1], t[2]), check = new Date(wall);
    if (check.getUTCMonth() !== d[2] - 1 || check.getUTCDate() !== Number(d[1])) return null;
    let at = wall - 3600e3;
    at -= berlin(at) - wall; // Sommerzeit ausgleichen
    return at;
  };
  if (d[3]) return make(Number(d[3]));
  const year = new Date(berlin(now)).getUTCFullYear();
  const at = make(year);
  return at !== null && daysUntil(at, now) >= 0 ? at : make(year + 1);
}

module.exports = ({ client, config, store, util, stats, errors }) => {
  const exams = store.get("exams", { next: 1, items: {}, message: null }); // no → { name, at, time, room, by, sent:[] }
  const timers = store.get("studyTimers", {});  // Nachrichten-ID → { channel, host, users, focus, pause, rounds, round, phase, until }
  const learned = store.get("studyMinutes", {}); // userId → { total, week, minutes }
  const save = () => { store.set("exams", exams); store.set("studyTimers", timers); store.set("studyMinutes", learned); };
  const allowed = m => m?.permissions?.has(P.Administrator) || m?.roles?.cache.has(config.roles.uni);

  const commands = [
    new SlashCommandBuilder().setName("uni").setDescription("Zugang zum Uni-Bereich verwalten (nur Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
      .addSubcommand(s => s.setName("hinzufuegen").setDescription("Jemanden in den Uni-Bereich lassen").addUserOption(o => o.setName("mitglied").setDescription("Wer?").setRequired(true)))
      .addSubcommand(s => s.setName("entfernen").setDescription("Zugang wieder nehmen").addUserOption(o => o.setName("mitglied").setDescription("Wer?").setRequired(true)))
      .addSubcommand(s => s.setName("liste").setDescription("Wer ist drin?")),
    new SlashCommandBuilder().setName("klausur").setDescription("Klausurplan der Lerngruppe").setDMPermission(false)
      .addSubcommand(s => s.setName("eintragen").setDescription("Klausur oder Abgabe eintragen")
        .addStringOption(o => o.setName("name").setDescription("z. B. Datenbanken").setRequired(true).setMaxLength(80))
        .addStringOption(o => o.setName("datum").setDescription("TT.MM. oder TT.MM.JJJJ").setRequired(true))
        .addStringOption(o => o.setName("uhrzeit").setDescription("z. B. 09:30"))
        .addStringOption(o => o.setName("raum").setDescription("z. B. A 101").setMaxLength(60)))
      .addSubcommand(s => s.setName("entfernen").setDescription("Eintrag löschen").addIntegerOption(o => o.setName("nummer").setDescription("Nummer aus dem Klausurplan").setRequired(true)))
      .addSubcommand(s => s.setName("liste").setDescription("Alle anstehenden Klausuren")),
    new SlashCommandBuilder().setName("lernen").setDescription("Gemeinsam lernen mit Timer").setDMPermission(false)
      .addSubcommand(s => s.setName("start").setDescription("Lern-Timer starten (Standard: 4 × 25 Min., 5 Min. Pause)")
        .addIntegerOption(o => o.setName("fokus").setDescription("Lernzeit in Minuten").setMinValue(5).setMaxValue(120))
        .addIntegerOption(o => o.setName("pause").setDescription("Pause in Minuten").setMinValue(1).setMaxValue(60))
        .addIntegerOption(o => o.setName("runden").setDescription("Anzahl Runden").setMinValue(1).setMaxValue(12)))
      .addSubcommand(s => s.setName("stopp").setDescription("Laufenden Timer in diesem Kanal beenden"))
      .addSubcommand(s => s.setName("stand").setDescription("Wer hat diese Woche wie viel gelernt?"))
  ];

  // ---------------------------------------------------------------- Klausurplan

  function plan() {
    const list = Object.entries(exams.items).filter(([, e]) => daysUntil(e.at) >= 0).sort((a, b) => a[1].at - b[1].at);
    const left = d => d === 0 ? "**heute!** 🍀" : d === 1 ? "**morgen**" : `in **${d}** Tagen`;
    const dot = d => d <= 3 ? "🔴" : d <= 14 ? "🟡" : "🟢";
    return { embeds: [util.embed("📅 Klausurplan", (list.length ? list.map(([no, e]) => {
      const d = daysUntil(e.at);
      return `${dot(d)} **${util.clean(e.name)}** – ${left(d)}\n<t:${Math.floor(e.at / 1000)}:${e.time ? "f" : "D"}>${e.room ? ` · 📍 ${util.clean(e.room)}` : ""} · \`Nr. ${no}\``;
    }).join("\n\n").slice(0, 3700) : "Noch nichts eingetragen.") + "\n\n> Eintragen: `/klausur eintragen` · Erinnerung 14, 7, 3 und 1 Tag vorher und am Tag selbst")] };
  }

  /** Plan im Klausuren-Kanal posten bzw. aktualisieren */
  async function refresh() {
    const ch = await util.channel(client, config.channels.uniExams);
    if (!ch) return;
    const old = exams.message ? await ch.messages.fetch(exams.message).catch(() => null) : null;
    if (old) await old.edit(plan());
    else { exams.message = (await ch.send(plan())).id; save(); }
  }

  let planDay = null;
  async function remind(now = Date.now()) {
    const today = Math.floor(berlin(now) / DAY);
    if (planDay !== today) { planDay = today; await refresh(); } // „in X Tagen“ stimmt jeden Tag
    if (new Date(berlin(now)).getUTCHours() < 8) return;
    const ch = await util.channel(client, config.channels.uniChat);
    for (const [no, e] of Object.entries(exams.items)) {
      const d = daysUntil(e.at, now);
      if (d < -30) { delete exams.items[no]; save(); continue; }
      if (!ch || !REMIND.includes(d) || e.sent.includes(d)) continue;
      if (d === 0 && now > e.at && e.time) continue;
      await ch.send({ content: `<@&${config.roles.uni}>`, allowedMentions: { roles: [config.roles.uni] }, embeds: [util.embed(
        d === 0 ? `🍀 Heute: ${e.name}` : `⏰ ${e.name} ${d === 1 ? "ist morgen" : `in ${d} Tagen`}`,
        `<t:${Math.floor(e.at / 1000)}:${e.time ? "F" : "D"}>${e.room ? ` · 📍 ${util.clean(e.room)}` : ""}\n${d === 0 ? "Viel Erfolg euch allen!" : "Zusammen lernen? `/lernen start`"}`)] });
      e.sent.push(d); save();
    }
  }

  // ---------------------------------------------------------------- Lern-Timer

  function credit(id, min) {
    const week = stats.week(), u = learned[id] = learned[id] || { total: 0, week, minutes: 0 };
    if (u.week !== week) { u.week = week; u.minutes = 0; }
    u.total += min; u.minutes += min;
  }
  const hm = m => m >= 60 ? `${Math.floor(m / 60)} Std ${m % 60} Min` : `${m} Min`;

  function timerView(t, end) {
    const e = util.embed(end ? `🏁 ${end}` : t.phase === "focus" ? "📚 Fokus" : "☕ Pause", [
      end ? `Geschafft: **${t.done}** von ${t.rounds} Runden (${hm(t.done * t.focus)})` : `Runde **${t.round}** von ${t.rounds} · endet <t:${Math.floor(t.until / 1000)}:R>`,
      `${t.focus} Min. lernen, ${t.pause} Min. Pause`, "", `👥 ${t.users.map(u => `<@${u}>`).join(" ") || "niemand"}`].join("\n"))
      .setColor(end ? 0x777777 : t.phase === "focus" ? 0xe5132b : 0x2ecc71);
    return { embeds: [e], allowedMentions: { parse: [] }, components: end ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("uni:join").setLabel("Mitmachen / Aussteigen").setEmoji("🙋").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("uni:stop").setLabel("Beenden").setEmoji("⏹️").setStyle(ButtonStyle.Secondary))] };
  }

  async function edit(id, t, end) {
    const ch = await util.channel(client, t.channel);
    const msg = ch && await ch.messages.fetch(id).catch(() => null);
    if (msg) await msg.edit(timerView(t, end)).catch(() => {});
    return ch;
  }

  async function tickTimers(now = Date.now()) {
    for (const [id, t] of Object.entries(timers)) {
      if (t.until > now) continue;
      let text, end = null;
      if (t.phase === "focus") {
        t.done++;
        for (const u of t.users) credit(u, t.focus);
        if (t.done >= t.rounds) { end = "Lernrunde fertig"; text = `🏁 Alle ${t.rounds} Runden geschafft – stark!`; }
        else { t.phase = "pause"; t.until = now + t.pause * 60e3; text = `☕ Pause! ${t.pause} Minuten durchatmen.`; }
      } else { t.phase = "focus"; t.round++; t.until = now + t.focus * 60e3; text = `📚 Weiter geht's: Runde ${t.round} von ${t.rounds}.`; }
      if (end) delete timers[id];
      save();
      const ch = await edit(id, t, end);
      if (!ch) { delete timers[id]; save(); continue; }
      if (t.users.length) await ch.send({ content: `${text} ${t.users.map(u => `<@${u}>`).join(" ")}`, allowedMentions: { users: t.users } }).catch(() => {});
    }
  }

  async function stop(id, t) { delete timers[id]; save(); await edit(id, t, "Timer beendet"); }

  // ---------------------------------------------------------------- Befehle

  async function handle(i) {
    const reply = content => i.reply({ content, flags: 64, allowedMentions: { parse: [] } });
    if (i.isButton() && i.customId.startsWith("uni:")) {
      if (!allowed(i.member)) return reply("❌ Nur für den Uni-Bereich.");
      const t = timers[i.message.id];
      if (!t) return reply("Dieser Timer läuft nicht mehr.");
      if (i.customId === "uni:stop") {
        if (!t.users.includes(i.user.id) && t.host !== i.user.id) return reply("❌ Beenden kann nur, wer mitmacht.");
        delete timers[i.message.id]; save();
        await i.update(timerView(t, "Timer beendet"));
        return true;
      }
      const n = t.users.indexOf(i.user.id);
      if (n >= 0) t.users.splice(n, 1); else t.users.push(i.user.id);
      save();
      await i.update(timerView(t));
      return true;
    }
    if (!i.isChatInputCommand() || !["uni", "klausur", "lernen"].includes(i.commandName)) return false;
    const sub = i.options.getSubcommand();

    if (i.commandName === "uni") {
      if (!i.memberPermissions?.has(P.Administrator)) return reply("❌ Nur Admins.");
      const role = i.guild.roles.cache.get(config.roles.uni);
      if (!role) return reply("❌ Die Rolle 🎓 Uni fehlt – zuerst `/setup` ausführen.");
      if (sub === "liste") {
        const list = [...(await util.members(i.guild)).filter(m => m.roles.cache.has(role.id)).values()];
        return reply(list.length ? `🎓 **Im Uni-Bereich (${list.length}):**\n${list.map(m => `${m}`).join("\n")}`.slice(0, 1900) : "Noch niemand.");
      }
      const target = i.options.getMember("mitglied");
      if (!target) return reply("❌ Diese Person ist nicht auf dem Server.");
      if (sub === "entfernen") { await target.roles.remove(role, `von ${i.user.tag}`); return reply(`👋 ${target} sieht den Uni-Bereich nicht mehr.`); }
      await target.roles.add(role, `von ${i.user.tag}`);
      const chat = await util.channel(client, config.channels.uniChat);
      if (chat) await chat.send({ content: `🎓 Willkommen in der Lerngruppe, ${target}!`, allowedMentions: { users: [target.id] } }).catch(() => {});
      return reply(`✅ ${target} ist im Uni-Bereich.`);
    }

    if (!allowed(i.member)) return reply("❌ Das geht nur mit der Rolle 🎓 Uni.");
    if (i.commandName === "klausur") {
      if (sub === "liste") return i.reply({ ...plan(), flags: 64 });
      if (sub === "entfernen") {
        const no = i.options.getInteger("nummer"), e = exams.items[no];
        if (!e) return reply("❌ Diese Nummer gibt es nicht.");
        delete exams.items[no]; save();
        await refresh();
        return reply(`🗑️ **${util.clean(e.name)}** gelöscht.`);
      }
      const time = i.options.getString("uhrzeit"), at = parseDate(i.options.getString("datum"), time);
      if (at === null) return reply("❌ Datum wie `21.01.` oder `21.01.2027`, Uhrzeit wie `09:30`.");
      if (daysUntil(at) < 0) return reply("❌ Das Datum ist schon vorbei.");
      const d = daysUntil(at);
      const e = exams.items[exams.next++] = { name: i.options.getString("name"), at, time: !!time, room: i.options.getString("raum"), by: i.user.id, sent: [d] };
      save();
      await refresh();
      return reply(`✅ **${util.clean(e.name)}** eingetragen: <t:${Math.floor(at / 1000)}:${time ? "F" : "D"}>.`);
    }

    // /lernen
    if (sub === "stand") {
      const week = stats.week();
      const top = Object.entries(learned).map(([id, u]) => ({ id, w: u.week === week ? u.minutes : 0, t: u.total })).sort((a, b) => b.w - a.w || b.t - a.t).slice(0, 10);
      return i.reply({ allowedMentions: { parse: [] }, embeds: [util.embed("📈 Lernzeit diese Woche", top.length
        ? top.map((u, n) => `${["🥇", "🥈", "🥉"][n] || `\`${n + 1}.\``} <@${u.id}> – **${hm(u.w)}** · gesamt ${hm(u.t)}`).join("\n") : "Noch keine Lernzeit. Leg los mit `/lernen start`!")] });
    }
    const running = Object.entries(timers).find(([, t]) => t.channel === i.channelId);
    if (sub === "stopp") {
      if (!running) return reply("Hier läuft kein Timer.");
      if (!running[1].users.includes(i.user.id) && running[1].host !== i.user.id) return reply("❌ Beenden kann nur, wer mitmacht.");
      await stop(...running);
      return reply("⏹️ Timer beendet.");
    }
    const inUni = i.channel?.parentId && i.channel.parentId === config.channels.catUni;
    if (!inUni) return reply(`❌ Starte den Timer im Uni-Bereich, am besten in <#${config.channels.uniTimer}>.`);
    if (running) return reply("Hier läuft schon ein Timer – klick dort auf **Mitmachen**.");
    const focus = i.options.getInteger("fokus") || 25, pause = i.options.getInteger("pause") || 5, rounds = i.options.getInteger("runden") || 4;
    // Wer mit im Sprachkanal sitzt, ist automatisch dabei
    const voice = i.member.voice?.channel;
    const users = [...new Set([i.user.id, ...(voice ? voice.members.filter(m => !m.user.bot && allowed(m)).map(m => m.id) : [])])];
    const t = { channel: i.channelId, host: i.user.id, users, focus, pause, rounds, round: 1, done: 0, phase: "focus", until: Date.now() + focus * 60e3 };
    const msg = await i.channel.send(timerView(t));
    timers[msg.id] = t; save();
    return reply("✅ Timer läuft. Viel Erfolg!");
  }

  return {
    commands, handle, refresh, remind, tickTimers, parseDate, daysUntil,
    ready() {
      const safe = (name, fn) => () => fn().catch(e => errors.log(name, e));
      safe("Klausurplan", remind)();
      setInterval(safe("Klausurplan", remind), 10 * 60_000);
      setInterval(safe("Lern-Timer", tickTimers), 5000);
    }
  };
};
