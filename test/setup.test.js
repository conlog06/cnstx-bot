// Führt /setup mit echtem discord.js gegen eine nachgebaute Discord-API aus (kein Token, kein echter Server nötig).
"use strict";
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const { Client, GatewayIntentBits, PermissionFlagsBits: P, Partials } = require("discord.js");

const G = "900000000000000001", BOT = "900000000000000002", OWNER = "900000000000000003", BOTROLE = "900000000000000004";
let next = 0; const id = () => String(910000000000000000n + BigInt(++next));
const roles = [{ id: G, name: "@everyone", permissions: String(P.ViewChannel | P.SendMessages | P.MentionEveryone | P.Connect | P.Speak), position: 0 },
  { id: BOTROLE, name: "Bot", permissions: "8", position: 1, managed: true }].map(r => ({ color: 0, colors: { primary_color: 0 }, hoist: false, mentionable: false, managed: false, flags: 0, ...r }));
const channels = [], messages = new Map(), errors = [], calls = {};
const user = (i, bot) => ({ id: i, username: "u" + i.slice(-2), discriminator: "0", avatar: null, bot });
const members = new Map([[BOT, [BOTROLE]], [OWNER, []]]);
const member = i => ({ user: user(i, i === BOT), roles: members.get(i), joined_at: new Date().toISOString(), deaf: false, mute: false, flags: 0 });
const guild = { id: G, name: "Test", owner_id: OWNER, features: [], icon: null, verification_level: 0, explicit_content_filter: 0, default_message_notifications: 0,
  preferred_locale: "en-US", premium_tier: 0, nsfw_level: 0, mfa_level: 0, afk_timeout: 300, system_channel_flags: 0, emojis: [], stickers: [], roles };

function route(m, p, b) {
  let x;
  if (p === `/guilds/${G}/roles`) {
    if (m === "GET") return roles;
    if (m === "POST") { roles.forEach(r => { if (r.position) r.position++; }); const r = { ...roles[1], id: id(), managed: false, position: 1, name: b.name, permissions: b.permissions || "0", hoist: !!b.hoist, colors: b.colors || {}, color: b.colors?.primary_color || 0 }; roles.push(r); return r; }
    for (const c of b) roles.find(r => r.id === c.id).position = c.position; return roles;
  }
  if ((x = p.match(/^\/guilds\/\d+\/roles\/(\d+)$/)) && m === "PATCH") return Object.assign(roles.find(r => r.id === x[1]), { permissions: b.permissions });
  if (p === `/guilds/${G}/channels`) {
    if (m === "GET") return channels;
    if (m === "PATCH") { for (const c of b) channels.find(k => k.id === c.id).position = c.position; return null; }
    if (b.parent_id && !channels.some(c => c.id === b.parent_id)) throw Error("parent fehlt");
    if (!b.name || b.name.length > 100) throw Error("Name");
    for (const o of b.permission_overwrites) if (!members.has(o.id) && !roles.some(r => r.id === o.id)) throw Error("Overwrite " + o.id);
    const c = { ...b, id: id(), guild_id: G, position: channels.length, permission_overwrites: b.permission_overwrites.map(o => ({ ...o, allow: String(o.allow), deny: String(o.deny) })) }; channels.push(c); return c;
  }
  if (p === `/guilds/${G}`) {
    if (m === "PATCH") { if (b.features?.includes("COMMUNITY")) { assert(b.rules_channel_id && b.public_updates_channel_id && b.verification_level >= 1 && b.explicit_content_filter === 2); }
      Object.assign(guild, b, b.icon ? { icon: "abc" } : {}); }
    return guild;
  }
  if ((x = p.match(/^\/guilds\/\d+\/members\/(\d+|@me)$/))) return m === "GET" ? member(x[1]) : (b.roles && members.set(x[1], b.roles), member(x[1]));
  if (p === "/users/@me") return { ...user(BOT, true), avatar: "abc" };
  if ((x = p.match(/^\/channels\/(\d+)\/messages(?:\/(\d+))?$/))) {
    if (m === "POST") { const e = b.embeds || []; for (const k of e) assert((k.description || "").length <= 4096); const n = { id: id(), channel_id: x[1], author: user(BOT, true), content: "", embeds: e, components: b.components, attachments: [], mentions: [], mention_roles: [], timestamp: new Date().toISOString(), type: 0 }; messages.set(n.id, n); return n; }
    const n = messages.get(x[2]); if (n && m === "PATCH") Object.assign(n, { embeds: b.embeds, components: b.components }); return n;
  }
  if ((x = p.match(/^\/channels\/(\d+)$/))) { const c = channels.find(k => k.id === x[1]); if (m === "PATCH") { if (b.type === 5) assert(guild.features.includes("COMMUNITY")); Object.assign(c, b); if (b.permission_overwrites) c.permission_overwrites = b.permission_overwrites.map(o => ({ ...o, allow: String(o.allow), deny: String(o.deny) })); } return c; }
  if ((x = p.match(/^\/guilds\/\d+\/members\/(\d+)\/roles\/(\d+)$/)) && m === "PUT") { members.set(x[1], [...members.get(x[1]), x[2]]); return null; }
  if ((x = p.match(/^\/channels\/(\d+)\/permissions\/(\d+)$/)) && m === "PUT") {
    const c = channels.find(k => k.id === x[1]); c.permission_overwrites = [...c.permission_overwrites.filter(o => o.id !== x[2]), { id: x[2], type: b.type, allow: String(b.allow), deny: String(b.deny) }]; return null; }
  if (p === "/users/@me/channels") return { id: id(), type: 1, recipients: [user(b.recipient_id)] };
  throw Error(`Route fehlt: ${m} ${p}`);
}

const srv = http.createServer((q, s) => { const d = []; q.on("data", c => d.push(c)); q.on("end", () => {
  const p = q.url.replace(/^\/v\d+/, "").split("?")[0]; let out, code = 200;
  calls[q.method + " " + p.replace(/\d{10,}/g, "x")] = (calls[q.method + " " + p.replace(/\d{10,}/g, "x")] || 0) + 1;
  try { const raw = Buffer.concat(d).toString(); let b = {}; if (raw) b = JSON.parse(raw); out = route(q.method, p, b); if (out === undefined) { code = 404; out = { code: 10008, message: "Unknown" }; } }
  catch (e) { errors.push(`${q.method} ${p}: ${e.message}`); code = 400; out = { code: 50035, message: e.message }; }
  s.writeHead(out === null ? 204 : code, out === null ? {} : { "content-type": "application/json" }); s.end(out === null ? "" : JSON.stringify(out)); }); });

(async () => {
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  // Kopie im Temp-Ordner, damit config.json/data.json des echten Bots unberührt bleiben
  const root = path.join(__dirname, ".."), dir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-"));
  for (const f of ["src", "assets"]) fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"), "junction");
  fs.copyFileSync(path.join(root, "config.example.json"), path.join(dir, "config.json"));
  const config = JSON.parse(fs.readFileSync(path.join(dir, "config.json"))); config.guildId = G;

  const client = new Client({ intents: [GatewayIntentBits.Guilds], partials: [Partials.Channel], rest: { api: `http://127.0.0.1:${srv.address().port}` } });
  client.rest.setToken("x"); client.token = "x";
  const { ClientUser } = require("discord.js");
  client.user = new ClientUser(client, user(BOT, true)); client.users.cache.set(BOT, client.user);
  const g = client.guilds._add({ ...guild, roles: [...roles], channels: [], members: [member(BOT), member(OWNER)], member_count: 2, voice_states: [], presences: [], threads: [] });

  const store = require(dir + "/src/store"), util = require(dir + "/src/util")(config);
  const ctx = { client, config, store, util, errors: { log: (w, e) => errors.push(w + e) }, stats: require(dir + "/src/stats")(store), modules: {} };
  const names = eval(fs.readFileSync(path.join(root, "index.js"), "utf8").match(/const MODULES = (\[[\s\S]*?\]);/)[1]);
  for (const n of names) ctx.modules[n] = require(`${dir}/src/modules/${n}`)(ctx);

  util.members = async () => g.members.cache; // echter Bot lädt sie übers Gateway
  const cmds = Object.values(ctx.modules).flatMap(m => m.commands || []).map(c => c.toJSON());
  assert.equal(new Set(cmds.map(c => c.name)).size, cmds.length, "doppelter Befehl");

  const log1 = await ctx.modules.server.run(g);
  const count = [roles.length, channels.length, messages.size];
  const log2 = await ctx.modules.server.run(g);
  assert.deepEqual([roles.length, channels.length, messages.size], count, "zweiter Lauf darf nichts doppelt anlegen");
  assert.deepEqual(errors, []);
  assert(![...log1, ...log2].some(l => l.includes("⚠️")), log1.concat(log2).join("\n"));

  // ---- Rechte: wer sieht/schreibt was?
  const R = config.roles, C = config.channels;
  const as = (...rs) => { const i = id(); members.set(i, rs); return g.members._add(member(i)); };
  const can = (m, key, p) => g.channels.cache.get(key.split(".").reduce((o, k) => o[k], C)).permissionsFor(m).has([P.ViewChannel, p]);
  const who = { neu: as(), uni: as(R.member, R.uni), mitglied: as(R.member), supporter: as(R.ranks.supporter), mod: as(R.ranks.moderator), admin: as(R.ranks.admin) };
  const expect = [ // Kanal, Recht, wer darf
    ["rules", P.ViewChannel, "neu uni mitglied supporter mod admin"], ["rules", P.SendMessages, "admin"], ["news", P.SendMessages, "admin"],
    ["chat", P.ViewChannel, "uni mitglied supporter mod admin"], ["chat", P.SendMessages, "uni mitglied supporter mod admin"],
    ["selfRoles", P.ViewChannel, "uni mitglied supporter mod admin"], ["giveaways", P.SendMessages, "mod admin"],
    ["talk1", P.Connect, "uni mitglied supporter mod admin"], ["afk", P.Speak, "admin"], ["counters.members", P.Connect, "admin"],
    ["teamChat", P.ViewChannel, "supporter mod admin"], ["supportAlerts", P.SendMessages, "admin"], ["modLog", P.ViewChannel, "mod admin"],
    ["adminChat", P.ViewChannel, "admin"], ["ticketCategory", P.ViewChannel, "supporter mod admin"], ["ticketPanel", P.ViewChannel, "uni mitglied supporter mod admin"],
    ["uniChat", P.SendMessages, "uni admin"], ["uniExams", P.ViewChannel, "uni admin"], ["uniExams", P.SendMessages, "admin"], ["uniVoice1", P.Speak, "uni admin"], ["uniSilent", P.Connect, "uni admin"], ["uniSilent", P.Speak, "admin"]
  ];
  for (const [ch, p, ok] of expect) {
    const list = Object.keys(who).filter(k => can(who[k], ch, p)).join(" ");
    assert.equal(list, ok, `${ch} ${p}`);
  }
  assert(!g.roles.everyone.permissions.has(P.MentionEveryone));
  assert(members.get(OWNER).includes(R.ranks.owner));
  const order = require(dir + "/src/layout").ROLES.map(r => roles.find(x => x.name === r.name).position);
  assert(order.every((v, n) => !n || v < order[n - 1]), "Rollen-Reihenfolge " + order);
  assert.equal(JSON.parse(fs.readFileSync(dir + "/config.json")).channels.rules, C.rules, "IDs gespeichert");

  // ---- Bedienung: Befehle, Knöpfe und Formulare über dieselben Handler wie im echten Bot
  async function act(m, props) {
    const out = [];
    const answer = async x => { out.push(typeof x === "string" ? x : x?.content || JSON.stringify(x?.embeds?.map(e => e.toJSON?.() || e) || "")); return { resource: { message: { id: id() } } }; };
    const i = { id: "i1", user: m.user, member: m, guild: g, guildId: G, client, memberPermissions: m.permissions, channelId: C.chat, channel: g.channels.cache.get(C.chat), locale: "de",
      reply: answer, editReply: answer, followUp: answer, update: answer, deferReply: async () => {}, showModal: async () => out.push("modal"),
      isChatInputCommand: () => !!props.commandName, isButton: () => props.kind === "button", isStringSelectMenu: () => props.kind === "menu", isUserSelectMenu: () => false, isModalSubmit: () => props.kind === "modal",
      fields: { getTextInputValue: k => props.input[k] }, ...props };
    const o = props.opts || {};
    i.options = { getSubcommand: () => o.sub, getString: k => o[k] ?? null, getInteger: k => o[k] ?? null, getUser: k => o[k]?.user ?? null, getMember: k => o[k] ?? null, getRole: () => null, getAttachment: k => o[k] ?? null };
    for (const mod of Object.values(ctx.modules)) if (mod.handle && await mod.handle(i)) return out.join(" | ");
    throw Error("nicht behandelt: " + (props.commandName || props.customId));
  }
  // Regeln akzeptieren gibt die Mitglied-Rolle
  await act(who.neu, { kind: "button", customId: "rules:accept" });
  assert(members.get(who.neu.id).includes(R.member));
  // Neuer Bot: Bot-Rolle, keine Willkommensnachricht, sieht die Community-Kanäle
  assert(members.get(BOT).includes(R.bots));
  const nb = id(); members.set(nb, []);
  const before = messages.size, neuerBot = g.members._add({ ...member(nb), user: user(nb, true) });
  await ctx.modules.community.events.guildMemberAdd(neuerBot);
  assert(members.get(nb).includes(R.bots) && messages.size === before);
  assert(g.channels.cache.get(C.chat).permissionsFor(R.bots).has(P.ViewChannel) && !g.channels.cache.get(C.teamChat).permissionsFor(R.bots).has(P.ViewChannel));
  // Uni: Zugang, Klausurplan, Erinnerung, Timer, keine Weitergabe in Logs
  const uni = ctx.modules.uni, inTimer = { channelId: C.uniTimer, channel: g.channels.cache.get(C.uniTimer) };
  assert.match(await act(who.mitglied, { commandName: "klausur", opts: { sub: "eintragen", name: "X", datum: "01.01.2099" } }), /Rolle/);
  assert.match(await act(who.uni, { commandName: "uni", opts: { sub: "hinzufuegen", mitglied: who.mitglied } }), /Nur Admins/);
  const kumpel = as(R.member);
  assert.match(await act(who.admin, { commandName: "uni", opts: { sub: "hinzufuegen", mitglied: kumpel } }), /ist im Uni/);
  assert(members.get(kumpel.id).includes(R.uni));
  const T0 = Date.UTC(2026, 11, 27, 14);
  assert.equal(uni.parseDate("21.01.", "09:30", T0), Date.UTC(2027, 0, 21, 8, 30));  // Winterzeit, nächstes Jahr
  assert.equal(uni.parseDate("01.07.2027", "09:30"), Date.UTC(2027, 6, 1, 7, 30));   // Sommerzeit
  for (const bad of [["31.02.2027"], ["abc"], ["01.01.2027", "25:00"]]) assert.equal(uni.parseDate(...bad), null);
  assert.equal(uni.daysUntil(Date.UTC(2027, 0, 1, 23, 30), Date.UTC(2027, 0, 1, 22, 30)), 1); // 0:30 Uhr ist schon der nächste Tag
  assert.match(await act(who.uni, { commandName: "klausur", opts: { sub: "eintragen", name: "Datenbanken", datum: "21.01.2099", uhrzeit: "09:30", raum: "A 1" } }), /eingetragen/);
  const lastIn = c => [...messages.values()].filter(m => m.channel_id === c).at(-1);
  assert.match(lastIn(C.uniExams).embeds[0].description, /Datenbanken/);
  // Import: Text und Foto (nachgezeichnete Tabelle mit Linien)
  const { parseRows, scan } = require(dir + "/src/examscan");
  const want = [{ date: "05.01.2099", time: "08:30", end: "09:30", course: "BWP", room: "C331-C332" }, { date: "05.01.2099", time: "10:00", end: "11:30", course: "PWI", room: "C331-C332" }];
  const planText = "Datum Wochentag Zeitraum Studiengang Raum\n05.01.2099\tMontag\t08:30 - 09:30\tBWP\tC331-C332\n05.01.2099 | Montag | 10:00 – 11:30 Uhr | PWI | C331 - C332";
  assert.deepEqual(parseRows(planText), want);
  assert.deepEqual(parseRows("kein Termin\n99.99.2099"), []);
  assert.match(await act(who.uni, { commandName: "klausur", opts: { sub: "import", fach: "BWL" } }), /modal/);
  assert.match(await act(who.uni, { kind: "modal", customId: "uni:text", input: { plan: planText } }), /⬜.*BWP.*⬜.*PWI/);
  await act(who.uni, { kind: "menu", customId: "uni:pick:i1", values: ["1"] });
  assert.match(await act(who.uni, { kind: "button", customId: "uni:import:i1" }), /1 Termin für/);
  assert.match(lastIn(C.uniExams).embeds[0].description, /BWL[\s\S]*bis 11:30 Uhr[\s\S]*C331-C332[\s\S]*PWI/);
  let cv = null; try { cv = require("@napi-rs/canvas"); require("tesseract.js"); } catch { /* optional */ }
  if (cv) {
    const c = cv.createCanvas(1600, 260), x = c.getContext("2d");
    x.fillStyle = "#d8d8d4"; x.fillRect(0, 0, 1600, 260); x.fillStyle = x.strokeStyle = "#222"; x.lineWidth = 3; x.font = "36px CTMedium"; x.rotate(0.004);
    const cols = [30, 290, 540, 860, 1260, 1570];
    [["Datum", "Wochentag", "Zeitraum", "Studiengang", "Raum"], ...want.map(r => [r.date, "Montag", `${r.time} - ${r.end}`, r.course, r.room])].forEach((row, n) =>
      row.forEach((s, k) => { x.strokeRect(cols[k], 30 + n * 60, cols[k + 1] - cols[k], 60); x.fillText(s, cols[k] + 14, 73 + n * 60); }));
    const img = c.toBuffer("image/png");
    assert.deepEqual((await scan(img)).rows, want);
    const pic = { url: `data:image/png;base64,${img.toString("base64")}`, contentType: "image/png", size: img.length };
    assert.match(await act(who.uni, { commandName: "klausur", opts: { sub: "import", fach: "BWL", bild: pic, studiengang: "pwi" } }), /✅.*PWI/);
    assert.match(await act(who.uni, { kind: "button", customId: "uni:import:i1" }), /0 Termine.*stand schon drin/);
    assert.match(await act(who.uni, { commandName: "klausur", opts: { sub: "import", fach: "BWL", bild: pic, studiengang: "XYZ" } }), /Keine Zeile/);
  }
  for (const [no, e] of Object.entries(store.get("exams").items)) if (e.name === "BWL") delete store.get("exams").items[no];
  const examDay = Date.UTC(2099, 0, 21, 8, 30), n0 = messages.size;
  await uni.remind(examDay - 7 * 86400e3); await uni.remind(examDay - 7 * 86400e3);
  assert.equal(messages.size, n0 + 1, "Erinnerung genau einmal"); assert.match(lastIn(C.uniChat).embeds[0].title, /in 7 Tagen/);
  assert.match(await act(who.uni, { commandName: "lernen", opts: { sub: "start" } }), /im Uni-Bereich/);
  assert.match(await act(who.uni, { commandName: "lernen", opts: { sub: "start", fokus: 25, pause: 5, runden: 2 }, ...inTimer }), /läuft/);
  let at = Date.now();
  for (const min of [25, 5, 25]) { at += min * 60e3 + 1000; await uni.tickTimers(at); }
  assert.equal(Object.keys(store.get("studyTimers")).length, 0);
  assert.equal(store.get("studyMinutes")[who.uni.id].total, 50);
  assert.match(await act(who.uni, { commandName: "lernen", opts: { sub: "stand" } }), /50 Min/);
  const n1 = messages.size;
  await ctx.modules.serverlog.events.messageDelete({ guild: g, author: who.uni.user, channel: g.channels.cache.get(C.uniChat), channelId: C.uniChat, content: "privat", attachments: new Map() });
  assert.equal(messages.size, n1, "Uni-Nachrichten nicht ins Log");
  // Ticket öffnen: Ersteller und Team sehen es, andere Mitglieder nicht
  await act(who.mitglied, { kind: "modal", customId: "ticket:create:support", input: { text: "Ich brauche Hilfe bitte" } });
  const ticket = g.channels.cache.find(c => c.name.startsWith("ticket-0001"));
  const fremd = as(R.member);
  assert(ticket && ticket.parentId === C.ticketCategory);
  assert(ticket.permissionsFor(who.mitglied).has(P.SendMessages) && ticket.permissionsFor(who.supporter).has(P.ViewChannel) && !ticket.permissionsFor(fremd).has(P.ViewChannel));
  // Schutz: Supporter kann keinen Mod stummschalten, Mitglied darf gar nichts
  assert.match(await act(who.supporter, { commandName: "timeout", opts: { mitglied: who.mod, dauer: "10m", grund: "x" } }), /über dir/);
  assert.match(await act(who.mitglied, { commandName: "ban", opts: { mitglied: who.mod, grund: "x" } }), /fehlt/);
  assert.match(await act(who.mod, { commandName: "timeout", opts: { mitglied: who.mitglied, dauer: "10m", grund: "x" } }), /stummgeschaltet/);
  assert.match(await act(who.supporter, { commandName: "dwarn", opts: { mitglied: who.mitglied, grund: "x" } }), /verwarnt/);
  // Eigener Sprachkanal: „sperren“ muss normale Mitglieder wirklich aussperren
  store.get("tempVoice", {})[C.talk1] = who.mitglied.id;
  const talk = g.channels.cache.get(C.talk1);
  Object.defineProperty(who.mitglied, "voice", { value: { channel: talk } });
  const locked = () => !channels.find(c => c.id === C.talk1).permission_overwrites.some(o => o.id === R.member && BigInt(o.allow) & P.Connect);
  assert(!locked());
  await act(who.mitglied, { commandName: "voice", opts: { sub: "sperren" } });
  assert(locked());
  await act(who.mitglied, { commandName: "voice", opts: { sub: "entsperren" } });
  assert(!locked());
  for (const c of ["hilfe", "serverinfo", "userinfo", "rang", "levels", "quiz", "setup"]) await act(who.admin, { commandName: c });

  // ---- Willkommens-Bild
  const card = require(dir + "/src/welcomecard");
  assert.deepEqual(errors, []);
  if (card.available()) { const png = await card.render({ name: "Constantin", avatarUrl: "http://127.0.0.1:1", number: 1, server: config.brand.name, color: config.brand.color }); assert(png.length > 5000); if (process.env.CARD) fs.writeFileSync(process.env.CARD, png); }

  console.log(log1.join("\n") + `\n--- 2. Lauf ---\n${log2.join("\n")}\n✅ ${cmds.length} Befehle, ${count[0] - 2} Rollen, ${count[1]} Kanäle & Kategorien, ${expect.length} Rechte-Prüfungen und Bedienung ok`);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
})().catch(e => { console.error("❌", e, errors); process.exit(1); });
