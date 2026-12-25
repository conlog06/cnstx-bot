// Streamer-Meldungen: Twitch-Livestreams und neue YouTube-Videos/-Livestreams der eigenen Content Creator.
// /streamer hinzufuegen|entfernen|liste (nur Admins) · Meldungen in channels.streams (sonst News), Ping der 🔴-Streams-Rolle.
// Twitch braucht "twitch": { "clientId": "…", "clientSecret": "…" } (dev.twitch.tv → Anwendung registrieren). YouTube geht ohne Schlüssel.
"use strict";
const { SlashCommandBuilder, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

module.exports = ({ client, config, store, util }) => {
  const data = store.get("streamers", { list: [], live: {}, lastVideo: {} }); // list: [{ platform, id, name, discord }]
  const save = () => store.set("streamers", data);
  let token = null, tokenUntil = 0;

  const commands = [
    new SlashCommandBuilder().setName("streamer").setDescription("Streamer-Meldungen verwalten (nur Admins)")
      .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
      .addSubcommand(s => s.setName("hinzufuegen").setDescription("Streamer hinzufügen")
        .addStringOption(o => o.setName("plattform").setDescription("Twitch oder YouTube").setRequired(true).addChoices({ name: "Twitch", value: "twitch" }, { name: "YouTube", value: "youtube" }))
        .addStringOption(o => o.setName("kanal").setDescription("Twitch-Name bzw. YouTube-Kanal-ID (UC…)").setRequired(true))
        .addUserOption(o => o.setName("mitglied").setDescription("Discord-Mitglied (optional)")))
      .addSubcommand(s => s.setName("entfernen").setDescription("Streamer entfernen").addStringOption(o => o.setName("kanal").setDescription("Name/ID").setRequired(true)))
      .addSubcommand(s => s.setName("liste").setDescription("Alle Streamer"))
  ];

  async function twitchToken() {
    const t = config.twitch;
    if (!t?.clientId || !t?.clientSecret) return null;
    if (token && Date.now() < tokenUntil) return token;
    const r = await fetch(`https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(t.clientId)}&client_secret=${encodeURIComponent(t.clientSecret)}&grant_type=client_credentials`, { method: "POST" });
    const j = await r.json();
    token = j.access_token; tokenUntil = Date.now() + (j.expires_in - 300) * 1000;
    return token;
  }

  async function announce(s, title, url, thumb, live) {
    const ch = await util.channel(client, config.channels.streams || config.channels.news);
    if (!ch) return;
    const ping = store.get("selfRoles", {})["🔔 Benachrichtigungen|Streams"];
    const icon = s.platform === "twitch" ? "🟣" : "🔴";
    await ch.send({ content: `${ping ? `<@&${ping}> ` : ""}${icon} **${util.clean(s.name)}**${s.discord ? ` (<@${s.discord}>)` : ""} ${live ? "ist jetzt **LIVE**!" : "hat ein neues Video!"}`,
      allowedMentions: { roles: ping ? [ping] : [] },
      embeds: [util.embed(title.slice(0, 250), null).setURL(url).setImage(thumb || null).setColor(s.platform === "twitch" ? 0x9146ff : 0xff0000)],
      components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(live ? "Zuschauen" : "Ansehen"))] }).catch(() => {});
  }

  async function checkTwitch() {
    const list = data.list.filter(s => s.platform === "twitch");
    if (!list.length) return;
    const t = await twitchToken().catch(() => null);
    if (!t) return;
    const q = list.map(s => `user_login=${encodeURIComponent(s.id)}`).join("&");
    const r = await fetch(`https://api.twitch.tv/helix/streams?${q}`, { headers: { "Client-Id": config.twitch.clientId, Authorization: `Bearer ${t}` } }).catch(() => null);
    if (!r?.ok) return;
    const live = new Map(((await r.json()).data || []).map(x => [x.user_login.toLowerCase(), x]));
    for (const s of list) {
      const x = live.get(s.id.toLowerCase());
      const key = "tw:" + s.id;
      if (x && data.live[key] !== x.id) {
        data.live[key] = x.id;
        await announce(s, x.title || "Livestream", `https://twitch.tv/${s.id}`, x.thumbnail_url?.replace("{width}", "1280").replace("{height}", "720") + `?t=${Date.now()}`, true);
      } else if (!x && data.live[key]) delete data.live[key];
    }
  }

  async function checkYouTube() {
    for (const s of data.list.filter(x => x.platform === "youtube")) {
      const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(s.id)}`).catch(() => null);
      if (!r?.ok) continue;
      const xml = await r.text();
      const entry = xml.split("<entry>")[1];
      if (!entry) continue;
      const id = (entry.match(/<yt:videoId>([^<]+)/) || [])[1];
      const title = (entry.match(/<title>([^<]+)/) || [])[1] || "Neues Video";
      if (!id) continue;
      if (!data.lastVideo[s.id]) { data.lastVideo[s.id] = id; continue; } // erster Lauf: nur merken
      if (data.lastVideo[s.id] === id) continue;
      data.lastVideo[s.id] = id;
      const liveNow = /isLiveNow|"liveBroadcastContent":"live"/.test(entry);
      await announce(s, title.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'"), `https://youtu.be/${id}`, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, liveNow);
    }
  }

  async function tick() { await checkTwitch().catch(() => {}); await checkYouTube().catch(() => {}); save(); }

  async function handle(i) {
    if (!i.isChatInputCommand() || i.commandName !== "streamer") return false;
    const sub = i.options.getSubcommand();
    if (sub === "liste") return i.reply({ flags: 64, embeds: [util.embed("📺 Streamer", data.list.length
      ? data.list.map(s => `${s.platform === "twitch" ? "🟣" : "🔴"} **${util.clean(s.name)}** (\`${s.id}\`)${s.discord ? ` – <@${s.discord}>` : ""}`).join("\n") : "Noch keine.")] });
    if (sub === "entfernen") {
      const id = i.options.getString("kanal").trim().toLowerCase();
      const before = data.list.length;
      data.list = data.list.filter(s => s.id.toLowerCase() !== id && s.name.toLowerCase() !== id);
      save();
      return i.reply({ content: before !== data.list.length ? "🗑️ Entfernt." : "Nicht gefunden.", flags: 64 });
    }
    const platform = i.options.getString("plattform");
    let id = i.options.getString("kanal").trim().replace(/^https?:\/\/(www\.)?(twitch\.tv|youtube\.com\/channel)\//, "").replace(/\/.*$/, "");
    if (platform === "youtube" && !/^UC[\w-]{22}$/.test(id)) return i.reply({ content: "❌ YouTube braucht die Kanal-ID (beginnt mit `UC…`, steht in der Kanal-URL bzw. unter „Kanal teilen → Kanal-ID kopieren“).", flags: 64 });
    if (platform === "twitch" && !config.twitch?.clientId) {
      await i.reply({ content: "⚠️ Für Twitch fehlt `twitch.clientId`/`clientSecret` in config.json – trotzdem gespeichert.", flags: 64 });
    }
    const user = i.options.getUser("mitglied");
    data.list = data.list.filter(s => !(s.platform === platform && s.id.toLowerCase() === id.toLowerCase()));
    data.list.push({ platform, id, name: user?.username || id, discord: user?.id || null });
    save();
    const msg = `✅ ${platform === "twitch" ? "Twitch" : "YouTube"}: **${id}** hinzugefügt. Geprüft wird alle 5 Minuten.`;
    return i.replied ? i.followUp({ content: msg, flags: 64 }) : i.reply({ content: msg, flags: 64 });
  }

  return { commands, handle, ready() { setTimeout(tick, 30_000); setInterval(tick, 5 * 60_000); } };
};
