// Minispiele: /quiz (wer zuerst richtig klickt), /zahlenraten (1–100, im Kanal raten) und die Wortkette (Kanal legt /setup an).
"use strict";
const { SlashCommandBuilder, Events, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const QUIZ = [
  ["Welcher Planet ist der größte in unserem Sonnensystem?", "Jupiter", ["Saturn", "Neptun", "Erde"]],
  ["Wie viele Bundesländer hat Deutschland?", "16", ["14", "15", "18"]],
  ["Welches ist das chemische Zeichen für Gold?", "Au", ["Ag", "Go", "Gd"]],
  ["Wie viele Herzen hat ein Oktopus?", "3", ["1", "2", "8"]],
  ["Was ist die Hauptstadt von Australien?", "Canberra", ["Sydney", "Melbourne", "Perth"]],
  ["Wie viele Bits hat ein Byte?", "8", ["4", "16", "10"]],
  ["Wer malte die Mona Lisa?", "Leonardo da Vinci", ["Michelangelo", "Raffael", "Rembrandt"]],
  ["In welchem Jahr fiel die Berliner Mauer?", "1989", ["1987", "1990", "1991"]],
  ["Welches Land hat die Form eines Stiefels?", "Italien", ["Griechenland", "Portugal", "Kroatien"]],
  ["Wie viele Spieler stehen pro Fußballteam auf dem Feld?", "11", ["10", "12", "9"]],
  ["Welches Gas atmen Pflanzen bei der Fotosynthese ein?", "Kohlendioxid", ["Sauerstoff", "Stickstoff", "Helium"]],
  ["Wie heißt der höchste Berg der Welt (über dem Meeresspiegel)?", "Mount Everest", ["K2", "Mont Blanc", "Kilimandscharo"]],
  ["Welche Firma entwickelt die PlayStation?", "Sony", ["Microsoft", "Nintendo", "Sega"]],
  ["Wie viele Saiten hat eine klassische Gitarre?", "6", ["4", "5", "7"]],
  ["Welches Tier ist das schnellste an Land?", "Gepard", ["Löwe", "Strauß", "Antilope"]],
  ["Wie viele Minuten hat ein Tag?", "1440", ["1240", "1600", "2400"]],
  ["Welche Farbe entsteht aus Blau und Gelb (beim Malen)?", "Grün", ["Orange", "Lila", "Braun"]],
  ["Wie heißt der Klempner aus den Nintendo-Spielen?", "Mario", ["Link", "Kirby", "Sonic"]],
  ["Wofür steht die Abkürzung CPU?", "Central Processing Unit", ["Computer Power Unit", "Core Program Utility", "Central Print Unit"]],
  ["Welcher Ozean ist der größte?", "Pazifik", ["Atlantik", "Indischer Ozean", "Arktischer Ozean"]]
];

module.exports = ({ client, config, store, util }) => {
  const quizzes = new Map(); // messageId → { answer, solved, tried:Set }
  const guesses = new Map(); // channelId → { number, tries, until }
  const chain = store.get("wordChain", { last: "", user: null, used: [], count: 0 });

  const commands = [
    new SlashCommandBuilder().setName("quiz").setDescription("Quizfrage – wer zuerst richtig antwortet, gewinnt").setDMPermission(false),
    new SlashCommandBuilder().setName("zahlenraten").setDescription("Errate die Zahl zwischen 1 und 100 – schreib deine Tipps in den Kanal").setDMPermission(false)
  ];

  async function handle(i) {
    if (i.isChatInputCommand() && i.commandName === "quiz") {
      const [q, answer, wrong] = QUIZ[Math.floor(Math.random() * QUIZ.length)];
      const opts = [answer, ...wrong].sort(() => Math.random() - 0.5);
      const row = new ActionRowBuilder().addComponents(opts.map((o, n) => new ButtonBuilder().setCustomId(`quiz:${n}`).setLabel(o.slice(0, 80)).setStyle(ButtonStyle.Primary)));
      const msg = await i.reply({ embeds: [util.embed("🧠 Quiz", `**${q}**\n\nWer zuerst richtig klickt, gewinnt! (60 Sekunden)`)], components: [row], withResponse: true });
      const id = msg.resource?.message?.id || (await i.fetchReply()).id;
      quizzes.set(id, { answer, opts, solved: false, tried: new Set() });
      setTimeout(async () => {
        const qz = quizzes.get(id);
        if (qz && !qz.solved) { quizzes.delete(id); await i.editReply({ embeds: [util.embed("🧠 Quiz", `**${q}**\n\n⌛ Zeit abgelaufen – richtig war: **${answer}**`)], components: [] }).catch(() => {}); }
      }, 60_000);
      return true;
    }
    if (i.isButton() && i.customId.startsWith("quiz:")) {
      const qz = quizzes.get(i.message.id);
      if (!qz || qz.solved) return i.reply({ content: "Dieses Quiz ist schon vorbei.", flags: 64 });
      if (qz.tried.has(i.user.id)) return i.reply({ content: "Du hattest schon einen Versuch 😉", flags: 64 });
      qz.tried.add(i.user.id);
      const pick = qz.opts[Number(i.customId.split(":")[1])];
      if (pick !== qz.answer) return i.reply({ content: "❌ Leider falsch!", flags: 64 });
      qz.solved = true;
      quizzes.delete(i.message.id);
      return i.update({ embeds: [util.embed("🧠 Quiz", `${i.message.embeds[0].description.split("\n")[0]}\n\n🏆 ${i.user} hatte zuerst recht: **${qz.answer}**`)], components: [] });
    }
    if (i.isChatInputCommand() && i.commandName === "zahlenraten") {
      if (guesses.has(i.channelId)) return i.reply({ content: "Hier läuft schon eine Runde – rate mit!", flags: 64 });
      guesses.set(i.channelId, { number: 1 + Math.floor(Math.random() * 100), tries: 0, until: Date.now() + 3 * 60_000 });
      setTimeout(async () => {
        const g = guesses.get(i.channelId);
        if (g) { guesses.delete(i.channelId); await i.channel.send(`⌛ Niemand hat's erraten – die Zahl war **${g.number}**.`).catch(() => {}); }
      }, 3 * 60_000);
      return i.reply({ embeds: [util.embed("🔢 Zahlenraten", `Ich denke an eine Zahl zwischen **1 und 100**. Schreibt eure Tipps einfach in den Chat!\n⏱️ 3 Minuten Zeit`)] });
    }
    return false;
  }

  async function onMessage(msg) {
    if (msg.author.bot || !msg.guild) return;
    // Zahlenraten
    const g = guesses.get(msg.channelId);
    if (g && /^\d{1,3}$/.test(msg.content.trim())) {
      const n = Number(msg.content.trim());
      g.tries++;
      if (n === g.number) {
        guesses.delete(msg.channelId);
        return msg.reply({ content: `🎉 Richtig, **${g.number}**! ${msg.author} hat nach ${g.tries} Tipps gewonnen!`, allowedMentions: { users: [msg.author.id] } }).catch(() => {});
      }
      return msg.react(n < g.number ? "⬆️" : "⬇️").catch(() => {});
    }
    // Wortkette
    if (msg.channelId !== config.channels.wordChain) return;
    const word = msg.content.trim().toLowerCase();
    const fail = async why => { await msg.react("❌").catch(() => {}); const w = await msg.reply(why).catch(() => null); if (w) setTimeout(() => { w.delete().catch(() => {}); msg.delete().catch(() => {}); }, 6000); };
    if (!/^[a-zäöüß]{2,30}$/.test(word)) return fail("Nur ein einzelnes Wort aus Buchstaben, bitte.");
    if (chain.user === msg.author.id) return fail("Nicht zweimal hintereinander – lass die anderen auch mal!");
    const lastChar = chain.last ? chain.last.replace(/ß$/, "s").slice(-1) : null;
    if (lastChar && word[0] !== lastChar) return fail(`Das Wort muss mit **${lastChar.toUpperCase()}** anfangen.`);
    if (chain.used.includes(word)) return fail("Dieses Wort hatten wir schon!");
    chain.last = word; chain.user = msg.author.id; chain.count++;
    chain.used.push(word); if (chain.used.length > 2000) chain.used.shift();
    store.set("wordChain", chain);
    await msg.react("✅").catch(() => {});
    if (chain.count % 50 === 0) await msg.channel.send(`🔗 **${chain.count} Wörter** in der Kette! 🎉`).catch(() => {});
  }

  const chainPanel = () => ({ embeds: [util.embed("🔗 Wortkette", "Schreibt abwechselnd ein Wort, das mit dem **letzten Buchstaben** des vorherigen Wortes beginnt.\nKein Wort doppelt, nicht zweimal hintereinander. Los geht's – irgendein Wort!")] });

  return { commands, handle, chainPanel, events: { [Events.MessageCreate]: onMessage } };
};
