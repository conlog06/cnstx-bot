// Aufbau des Servers: Rollen, Kategorien und Kanäle, die /setup anlegt. Hier kannst du alles umbenennen oder ergänzen.
"use strict";
const { PermissionFlagsBits: P } = require("discord.js");

// Reihenfolge = Reihenfolge in der Rollenliste (höchste zuerst). key → config.roles.…
const ROLES = [
  { key: "ranks.owner", name: "👑 Owner", color: "#F1C40F", hoist: true, permissions: [P.Administrator] },
  { key: "ranks.admin", name: "🛡️ Admin", color: "#FF7A1A", hoist: true, permissions: [P.Administrator] },
  { key: "ranks.moderator", name: "⚔️ Moderator", color: "#3498DB", hoist: true, permissions: [
    P.KickMembers, P.BanMembers, P.ModerateMembers, P.ManageMessages, P.ManageThreads, P.ManageNicknames,
    P.MuteMembers, P.DeafenMembers, P.MoveMembers, P.ManageEvents, P.ViewAuditLog] },
  { key: "ranks.supporter", name: "🎧 Supporter", color: "#2ECC71", hoist: true, permissions: [P.ModerateMembers, P.ManageMessages, P.MuteMembers] },
  { key: "bots", name: "🤖 Bot", color: "#5865F2", hoist: true, permissions: [] }, // bekommt jeder Bot automatisch
  { key: "supportPing", name: "🔔 Support-Ping", permissions: [] },
  { key: "creator", name: "🎬 Creator", color: "#E84393", hoist: true, permissions: [] },
  { key: "uni", name: "🎓 Uni", color: "#00B894", permissions: [] }, // Zugang zum privaten Uni-Bereich, vergeben mit /uni
  { key: "vip", name: "✨ VIP", color: "#A29BFE", hoist: true, permissions: [] },
  { key: "member", name: "👤 Mitglied", color: "#E5132B", hoist: true, permissions: [] }
];

// access:
//   public   alle sehen & lesen (auch ohne akzeptierte Regeln)     read     Mitglieder lesen, Moderator+ schreibt
//   write    Mitglieder lesen & schreiben                          voice    Mitglieder reden
//   listen   Mitglieder können rein, niemand spricht               stats    alle sehen, niemand kann rein
//   uni      nur die Rolle 🎓 Uni (unilog: nur lesen, unisilent: Sprachkanal ohne Reden)
//   team     nur das Team    mod / admin   nur Moderator+ / Admin+    modlog / teamlog   Stufe liest, nur der Bot schreibt
const LAYOUT = [
  { key: "catStats", name: "📊 STATISTIK", access: "stats", channels: [
    { key: "counters.members", counter: "members" },
    { key: "counters.boosts", counter: "boosts" },
    { key: "counters.voice", counter: "voice" }
  ] },
  { key: "catStart", name: "📌 START", access: "public", channels: [
    { key: "welcome", name: "👋・willkommen", topic: "Schön, dass du da bist!" },
    { key: "rules", name: "📜・regeln", topic: "Regeln lesen und akzeptieren, um alle Kanäle zu sehen" },
    { key: "news", name: "📢・ankündigungen", topic: "Alle Neuigkeiten", announcement: true },
    { key: "selfRoles", name: "🎭・rollen", access: "read", topic: "Such dir deine Rollen aus" }
  ] },
  { key: "catCommunity", name: "💬 COMMUNITY", access: "write", channels: [
    { key: "chat", name: "💬・chat", topic: "Hier wird über alles geredet" },
    { key: "intro", name: "🙋・vorstellung", topic: "Erzähl kurz, wer du bist", slowmode: 60 },
    { key: "media", name: "📸・bilder-und-clips", topic: "Eure Bilder, Clips und Screenshots" },
    { key: "memes", name: "😂・memes" },
    { key: "suggestions", name: "💡・vorschläge", topic: "Vorschlag einfach reinschreiben – der Bot macht eine Abstimmung daraus" },
    { key: "starboard", name: "⭐・beste-momente", access: "read", topic: "Nachrichten mit 5 ⭐ landen hier" },
    { key: "levelUp", name: "🏆・level-ups", access: "read" },
    { key: "botCommands", name: "🤖・bot-befehle", topic: "/rang · /levels · /quiz · /zahlenraten · /hilfe" }
  ] },
  { key: "catGaming", name: "🎮 GAMING & SPASS", access: "write", channels: [
    { key: "gaming", name: "🎮・gaming" },
    { key: "lfg", name: "🔎・mitspieler-suche", topic: "Welches Spiel, wann, wie viele?" },
    { key: "wordChain", name: "🔗・wortkette", topic: "Nächstes Wort beginnt mit dem letzten Buchstaben" }
  ] },
  { key: "catUni", name: "🎓 UNI", access: "uni", channels: [
    { key: "uniChat", name: "🎓・uni-chat", topic: "Alles rund um die Uni – nur für die Lerngruppe" },
    { key: "uniExams", name: "📅・klausuren", access: "unilog", topic: "Klausurplan – Foto einlesen mit /klausur import" },
    { key: "uniTimer", name: "⏱️・lern-timer", topic: "Zusammen lernen: /lernen start · Rangliste: /lernen stand" },
    { key: "uniQuestions", name: "❓・fragen", topic: "Pro Frage am besten einen Thread aufmachen" },
    { key: "uniFiles", name: "📎・unterlagen", topic: "Eigene Zusammenfassungen, Links und Lernzettel" },
    { key: "uniBwl", name: "📊・bwl" },
    { key: "uniDb", name: "💾・datenbanken" },
    { key: "uniProg", name: "☕・programmieren" },
    { key: "uniRewe", name: "🧮・rechnungswesen" },
    { key: "uniVoice1", name: "📚 Lernraum 1", voice: true },
    { key: "uniVoice2", name: "📚 Lernraum 2", voice: true },
    { key: "uniSilent", name: "🤫 Stilles Lernen", voice: true, access: "unisilent" }
  ] },
  { key: "catEvents", name: "🎉 EVENTS & CONTENT", access: "read", channels: [
    { key: "events", name: "📅・events" },
    { key: "giveaways", name: "🎁・gewinnspiele" },
    { key: "streams", name: "🔴・streams-und-videos" }
  ] },
  { key: "catVoice", name: "🔊 SPRACHKANÄLE", access: "voice", channels: [
    { key: "tempVoiceCreate", name: "➕ Kanal erstellen", voice: true },
    { key: "talk1", name: "💬 Talk 1", voice: true },
    { key: "talk2", name: "💬 Talk 2", voice: true },
    { key: "gaming1", name: "🎮 Gaming 1", voice: true, limit: 5 },
    { key: "gaming2", name: "🎮 Gaming 2", voice: true, limit: 5 },
    { key: "music", name: "🎵 Musik", voice: true },
    { key: "afk", name: "💤 AFK", voice: true, access: "listen" }
  ] },
  { key: "catSupport", name: "🎫 SUPPORT", access: "read", channels: [
    { key: "ticketPanel", name: "🎫・ticket-erstellen", topic: "Kategorie wählen – das Team meldet sich" },
    { key: "supportWaiting", name: "🎧 Support-Warteraum", voice: true, access: "listen" }
  ] },
  { key: "ticketCategory", name: "📂 Offene Tickets", access: "team", channels: [] },
  { key: "catTeam", name: "🔒 TEAM", access: "team", channels: [
    { key: "teamChat", name: "💼・team-chat" },
    { key: "adminChat", name: "👑・admin-chat", access: "admin" },
    { key: "supportAlerts", name: "🎧・support-meldungen", access: "teamlog" },
    { key: "ticketLog", name: "📋・ticket-log", access: "modlog" },
    { key: "modLog", name: "🛡️・mod-log", access: "modlog" },
    { key: "serverLog", name: "🧾・server-log", access: "modlog" },
    { key: "botLog", name: "🐞・bot-log", access: "admin" },
    { key: "teamVoice", name: "🔒 Team-Talk", voice: true }
  ] }
];

module.exports = { ROLES, LAYOUT };
