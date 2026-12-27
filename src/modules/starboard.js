// Starboard: Nachrichten mit genug ⭐-Reaktionen landen im Kanal channels.starboard („Beste Momente“).
// Kanal legt /setup an · Schwelle: "starboard": { "stars": 5 }
"use strict";
const { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

module.exports = ({ client, config, store, util }) => {
  const posted = store.get("starboard", {}); // messageId → starboard messageId
  const stars = () => config.starboard?.stars || 5;

  async function onReaction(reaction) {
    if (reaction.partial) await reaction.fetch().catch(() => null);
    if (reaction.emoji.name !== "⭐" || !config.channels.starboard) return;
    const msg = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
    if (!msg?.guild || msg.channelId === config.channels.starboard || msg.author?.bot || util.isPrivate(msg.channel)) return;
    const users = await reaction.users.fetch().catch(() => null);
    const count = users ? users.filter(u => u.id !== msg.author.id && !u.bot).size : reaction.count;
    const board = await util.channel(client, config.channels.starboard);
    if (!board) return;
    const content = `⭐ **${count}** · ${msg.channel}`;
    if (posted[msg.id]) {
      const m = await board.messages.fetch(posted[msg.id]).catch(() => null);
      if (m) await m.edit({ content }).catch(() => {});
      return;
    }
    if (count < stars()) return;
    const img = msg.attachments.find(a => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(a.url));
    const e = util.embed(null, msg.content.slice(0, 4000) || null).setAuthor({ name: msg.member?.displayName || msg.author.username, iconURL: msg.author.displayAvatarURL() })
      .setColor(0xf1c40f).setTimestamp(msg.createdAt).setFooter({ text: `#${msg.channel.name}` });
    if (img) e.setImage(img.url);
    const m = await board.send({ content, embeds: [e], components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(msg.url).setLabel("Zur Nachricht"))] }).catch(() => null);
    if (m) { posted[msg.id] = m.id; store.set("starboard", posted); }
  }

  return { events: { [Events.MessageReactionAdd]: r => onReaction(r), [Events.MessageReactionRemove]: r => onReaction(r) } };
};
