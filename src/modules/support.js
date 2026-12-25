// Support-Warteraum: Betritt jemand den Sprachkanal, bekommt das Team eine Meldung mit „Übernehmen“.
// Übernehmen → privater Sprachkanal für Nutzer + Supporter (wird gelöscht, sobald er leer ist).
// Benachrichtigungen kann ab Moderator jeder an-/ausschalten: /support-benachrichtigung oder 🔕-Knopf.
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, Events, UserSelectMenuBuilder } = require("discord.js");

module.exports = ({ client, config, store, util, stats }) => {
  const ranks = require("../ranks")(config);
  const state = store.get("support", { notify: true, by: null, at: 0 });
  const waiting = new Map();   // userId → { messageId, channelId, since }
  const rooms = store.get("supportRooms", []); // temporäre Sprachkanäle
  const claims = store.get("supportClaims", {}); // Raum → wer den Fall übernommen hat

  async function togglePing(i) {
    if (!(await ranks.atLeast(i.member, "support") || util.isSupport(i.member))) {
      return i.reply({ content: "❌ Nur für das Support-Team.", flags: 64 });
    }
    const role = pingRole(i.guild);
    if (!role) return i.reply({ content: "❌ Es gibt keine 🔔 Support-Ping-Rolle – `/setup` ausführen.", flags: 64 });
    const has = i.member.roles.cache.has(role);
    try {
      if (has) await i.member.roles.remove(role, "Support-Pings aus"); else await i.member.roles.add(role, "Support-Pings an");
    } catch (e) { return i.reply({ content: `❌ ${e.message}`, flags: 64 }); }
    return i.reply({ content: has ? `🔕 Du wirst bei Warteraum-Meldungen nicht mehr gepingt (<@&${role}> entfernt).`
      : `🔔 Du wirst ab jetzt gepingt (<@&${role}>).`, flags: 64, allowedMentions: { parse: [] } });
  }

  const commands = [
    new SlashCommandBuilder().setName("support-ping")
      .setDescription("Selbst ein-/ausschalten, ob du bei Warteraum-Meldungen gepingt wirst (Support-Team)").setDMPermission(false),
    new SlashCommandBuilder().setName("support-benachrichtigung")
      .setDescription("Team-Benachrichtigung für den Support-Warteraum an/aus (ab Moderator)")
      .setDMPermission(false)
      .addStringOption(o => o.setName("status").setDescription("an oder aus").setRequired(false)
        .addChoices({ name: "an", value: "on" }, { name: "aus", value: "off" }))
  ];

  // Kanal für Warteraum-Meldungen: channels.supportAlerts, sonst Team-Kanal
  const alertChannel = async () => (await util.channel(client, config.channels.supportAlerts))
    || util.channel(client, config.channels.staffAlerts || config.channels.ticketLog);

  /** Nur die 🔔 Support-Ping-Rolle wird gepingt – jeder Supporter kann sie sich selbst geben/nehmen (/support-ping) */
  function pingRole(guild) {
    const id = config.roles.supportPing;
    return ranks.isId(id) && guild.roles.cache.has(id) ? id : null;
  }

  function buttons(userId, disabled = false) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`support:claim:${userId}`).setLabel("Übernehmen").setEmoji("🙋").setStyle(ButtonStyle.Success).setDisabled(disabled),
      new ButtonBuilder().setCustomId("support:ping").setLabel("Meine Pings an/aus").setEmoji("🔔").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("support:mute").setLabel("Für alle aus (Mod+)").setEmoji("🔕").setStyle(ButtonStyle.Secondary));
  }

  async function setNotify(on, member) {
    state.notify = on; state.by = member.id; state.at = Date.now();
    store.set("support", state);
    const ch = await alertChannel();
    if (ch) await ch.send({ embeds: [util.embed(on ? "🔔 Support-Benachrichtigungen an" : "🔕 Support-Benachrichtigungen aus",
      `Geändert von ${member}.${on ? "" : " Wer im Warteraum wartet, wird nicht mehr gemeldet – wieder an mit `/support-benachrichtigung status:an`."}`)] }).catch(() => {});
  }

  function waitingEmbed(member, channel) {
    return util.embed("🎧 Jemand wartet im Support", `${member} wartet in ${channel}.`)
      .addFields({ name: "Wartet seit", value: `<t:${Math.floor(Date.now() / 1000)}:R>`, inline: true },
        { name: "Auf Discord seit", value: `<t:${Math.floor((member.joinedTimestamp || Date.now()) / 1000)}:R>`, inline: true });
  }

  async function joined(member, channel) {
    if (member.user.bot) return;
    if (!state.notify) return console.log(`Support-Warteraum: ${member.user.tag} wartet – Benachrichtigungen sind aus.`);
    const ch = await alertChannel();
    if (!ch) return console.warn("Support-Warteraum: kein Kanal für Meldungen (channels.supportAlerts / staffAlerts) erreichbar.");
    const ping = pingRole(member.guild);
    const msg = await ch.send({ content: ping ? `<@&${ping}>` : undefined, embeds: [waitingEmbed(member, channel)],
      components: [buttons(member.id)], allowedMentions: { roles: ping ? [ping] : [] } })
      .catch(e => { console.warn("Support-Meldung konnte nicht gesendet werden:", e.message); return null; });
    if (!msg) return;
    waiting.set(member.id, { messageId: msg.id, channelId: ch.id, since: Date.now() });
  }

  async function left(member) {
    const w = waiting.get(member.id);
    if (!w) return;
    waiting.delete(member.id);
    const ch = await util.channel(client, w.channelId);
    const msg = ch && await ch.messages.fetch(w.messageId).catch(() => null);
    if (msg) await msg.edit({ content: null, embeds: [util.embed("🎧 Warteraum verlassen", `${member} hat den Warteraum nach ${Math.max(1, Math.round((Date.now() - w.since) / 60000))} Min. verlassen.`)],
      components: [] }).catch(() => {});
  }

  async function claim(i, userId) {
    if (!(await ranks.atLeast(i.member, "support") || util.isSupport(i.member))) {
      return i.reply({ content: "Nur das Support-Team kann das übernehmen.", flags: 64 });
    }
    const target = await i.guild.members.fetch(userId).catch(() => null);
    if (!target?.voice?.channelId || target.voice.channelId !== config.channels.supportWaiting) {
      waiting.delete(userId);
      return i.update({ embeds: [util.embed("🎧 Nicht mehr im Warteraum", `<@${userId}> wartet nicht mehr.`)], components: [] });
    }
    const wait = target.voice.channel;
    const { t } = await ranks.tiers(i.guild);
    // eigener Sprachkanal für diesen Fall: Spieler + Übernehmender. Nur der Übernehmende darf verschieben/stummschalten.
    const room = await i.guild.channels.create({
      name: `🎧 Support · ${target.displayName}`.slice(0, 90), type: ChannelType.GuildVoice, parent: wait.parentId, userLimit: 0,
      permissionOverwrites: [
        { id: i.guild.id, deny: [P.ViewChannel, P.Connect, P.MoveMembers] },
        // restliches Support-Team sieht den laufenden Fall, kann aber nicht rein und niemanden verschieben
        ...t.support.map(id => ({ id, allow: [P.ViewChannel], deny: [P.Connect, P.MoveMembers, P.MuteMembers, P.DeafenMembers] })),
        { id: client.user.id, allow: [P.ViewChannel, P.Connect, P.MoveMembers, P.ManageChannels] },
        { id: target.id, allow: [P.ViewChannel, P.Connect, P.Speak, P.Stream, P.UseVAD], deny: [P.MoveMembers] },
        { id: i.user.id, allow: [P.ViewChannel, P.Connect, P.Speak, P.Stream, P.UseVAD, P.MoveMembers, P.MuteMembers, P.DeafenMembers, P.PrioritySpeaker] }
      ], reason: `Support für ${target.user.tag} – übernommen von ${i.user.tag}`
    }).catch(e => { console.warn("Support-Raum:", e.message); return null; });
    if (!room) return i.reply({ content: "❌ Konnte keinen Support-Raum erstellen (Bot braucht „Kanäle verwalten“).", flags: 64 });
    rooms.push(room.id); store.set("supportRooms", rooms);
    claims[room.id] = i.user.id; store.set("supportClaims", claims);
    stats?.add(i.user.id, "support");
    // Steuerung im Text-Chat des Sprachkanals – nur der Übernehmende kann sie benutzen
    await room.send({
      content: `${i.user} ${target}`,
      embeds: [util.embed("🎧 Support-Fall", `${i.user} hat den Fall von ${target} übernommen.\nNur ${i.user} kann hier Leute dazuholen oder den Fall beenden.`)],
      components: [
        new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId(`support:pull:${room.id}`).setPlaceholder("Jemanden in diesen Kanal holen …").setMaxValues(1)),
        new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`support:end:${room.id}`).setLabel("Fall beenden").setEmoji("✅").setStyle(ButtonStyle.Danger))
      ],
      allowedMentions: { users: [i.user.id, target.id] }
    }).catch(() => {});
    waiting.delete(userId); // vor dem Verschieben, sonst meldet „verlassen“ dazwischen
    await target.voice.setChannel(room, "Support übernommen").catch(() => {});
    const supporter = await i.guild.members.fetch(i.user.id).catch(() => null);
    if (supporter?.voice?.channelId) await supporter.voice.setChannel(room).catch(() => {});
    waiting.delete(userId);
    await i.update({ content: null, embeds: [util.embed("🙋 Support übernommen", `${i.user} kümmert sich um ${target} in ${room}.`)
      .addFields({ name: "Verschieben", value: `Nur ${i.user} darf Leute in diesen Kanal holen oder verschieben.` })], components: [] });
    if (!supporter?.voice?.channelId) await i.followUp({ content: `Komm in ${room} – der Kanal wird gelöscht, sobald er leer ist.`, flags: 64 });
    return true;
  }

  async function handle(i) {
    if (i.isChatInputCommand() && i.commandName === "support-benachrichtigung") {
      if (!await ranks.atLeast(i.member, "mod")) return i.reply({ content: "❌ Erst ab Moderator.", flags: 64 });
      const s = i.options.getString("status");
      if (!s) return i.reply({ content: `Support-Benachrichtigungen sind **${state.notify ? "an 🔔" : "aus 🔕"}**${state.by ? ` (zuletzt geändert von <@${state.by}> <t:${Math.floor(state.at / 1000)}:R>)` : ""}.`, flags: 64 });
      await setNotify(s === "on", i.member);
      return i.reply({ content: s === "on" ? "🔔 Benachrichtigungen sind wieder an." : "🔕 Benachrichtigungen sind aus.", flags: 64 });
    }
    if ((i.isChatInputCommand() && i.commandName === "support-ping") || (i.isButton() && i.customId === "support:ping")) {
      await togglePing(i);
      return true;
    }
    if (i.isButton() && i.customId === "support:mute") {
      if (!await ranks.atLeast(i.member, "mod")) return i.reply({ content: "❌ Benachrichtigungen ausschalten darf man erst ab Moderator.", flags: 64 });
      if (!state.notify) return i.reply({ content: "Sind schon aus.", flags: 64 });
      await setNotify(false, i.member);
      return i.reply({ content: "🔕 Aus. Wieder an mit `/support-benachrichtigung status:an`.", flags: 64 });
    }
    if ((i.isUserSelectMenu() || i.isButton()) && /^support:(pull|end):/.test(i.customId)) {
      const [, what, roomId] = i.customId.split(":");
      if (claims[roomId] !== i.user.id && !i.memberPermissions?.has(P.Administrator)) {
        return i.reply({ content: "❌ Nur wer den Fall übernommen hat, darf das.", flags: 64 });
      }
      const room = await i.guild.channels.fetch(roomId).catch(() => null);
      if (!room) return i.reply({ content: "Der Kanal existiert nicht mehr.", flags: 64 });
      if (what === "end") {
        await i.reply("✅ Fall beendet – Kanal wird gelöscht.");
        setTimeout(() => room.delete("Support beendet").catch(() => {}), 3000);
        return true;
      }
      const target = await i.guild.members.fetch(i.values[0]).catch(() => null);
      if (!target) return i.reply({ content: "Mitglied nicht gefunden.", flags: 64 });
      await room.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true, Speak: true, MoveMembers: false }, { reason: `dazugeholt von ${i.user.tag}` });
      if (target.voice?.channelId) {
        await target.voice.setChannel(room, `dazugeholt von ${i.user.tag}`).catch(() => {});
        return i.reply({ content: `➕ ${target} wurde dazugeholt.`, allowedMentions: { parse: [] } });
      }
      return i.reply({ content: `➕ ${target} darf jetzt in ${room} – ist aber gerade in keinem Sprachkanal.`, allowedMentions: { parse: [] } });
    }
    if (i.isButton() && i.customId.startsWith("support:claim:")) {
      await claim(i, i.customId.split(":")[2]);
      return true;
    }
    return false;
  }

  return {
    commands, handle,
    events: {
      [Events.VoiceStateUpdate]: async (before, after) => {
        const wait = config.channels.supportWaiting;
        if (!ranks.isId(wait)) return;
        const member = after.member || before.member;
        if (after.channelId === wait && before.channelId !== wait) await joined(member, after.channel);
        if (before.channelId === wait && after.channelId !== wait) await left(member);
        // leere Support-Räume aufräumen
        if (before.channel && rooms.includes(before.channelId) && before.channel.members.size === 0) {
          await before.channel.delete("Support beendet").catch(() => {});
          rooms.splice(rooms.indexOf(before.channelId), 1); store.set("supportRooms", rooms);
          delete claims[before.channelId]; store.set("supportClaims", claims);
        }
      },
      [Events.ChannelDelete]: ch => {
        if (rooms.includes(ch.id)) { rooms.splice(rooms.indexOf(ch.id), 1); store.set("supportRooms", rooms); }
        if (claims[ch.id]) { delete claims[ch.id]; store.set("supportClaims", claims); }
      }
    },
    async ready() {
      // nach einem Neustart übrig gebliebene leere Räume löschen
      for (const id of [...rooms]) {
        const ch = await client.channels.fetch(id).catch(() => null);
        if (!ch || ch.members?.size === 0) { await ch?.delete("Support beendet").catch(() => {}); rooms.splice(rooms.indexOf(id), 1); }
      }
      store.set("supportRooms", rooms);
      for (const id of Object.keys(claims)) if (!rooms.includes(id)) delete claims[id];
      store.set("supportClaims", claims);
    }
  };
};
