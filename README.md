# CNSTX Community-Bot

Richtet den Discord-Server mit einem Befehl komplett ein und betreut ihn danach.

## Starten
1. **Bot anlegen:** [Discord Developer Portal](https://discord.com/developers/applications) → *New Application* → **Bot** → Token kopieren.
   Dort **Server Members Intent** und **Message Content Intent** einschalten.
2. **Auf den Host laden:** Repo auf bot-hosting.net installieren, Startdatei `index.js`. Beim ersten Start entsteht die `config.json` – dort nur `"token"` eintragen und neu starten. Das Token gehört nie ins Repo.
3. **Einladen:** Der Bot schreibt den Einladungslink in die Konsole (mit Administrator-Recht).
4. **`/setup`** in Discord ausführen und auf **⚡ Jetzt einrichten** klicken.

`/setup` kann man beliebig oft wiederholen: Fehlendes wird ergänzt, gelöscht wird nichts. Bei den Bot-Kanälen setzt es die Rechte neu.

## Uni-Bereich
Die Kategorie **🎓 UNI** sehen nur Leute mit der Rolle 🎓 Uni (und Administratoren). Zugang gibt `/uni hinzufuegen`.
Nachrichten von dort landen weder im Server-Log noch im Starboard.

`/klausur import` liest Termine aus einem Foto oder Screenshot des Prüfungsplans (Texterkennung läuft lokal im Bot, das Bild geht an keinen fremden Dienst). Vor dem Eintragen kommt eine Vorschau.

## Anpassen
- Rollen und Channels: `src/layout.js`
- Name, Farbe, Regeln, Ticket-Arten, Auto-Mod: `config.json`
- Logo und Banner: `assets/`

## Befehle
| Wer | Befehle |
|---|---|
| Alle | `/hilfe` `/rang` `/levels` `/quiz` `/zahlenraten` `/voice` `/vorschlag` `/geburtstag` `/userinfo` `/serverinfo` |
| 🎓 Uni | `/klausur import` `/klausur eintragen` `/klausur entfernen` `/klausur liste` `/lernen start` `/lernen stopp` `/lernen stand` |
| Supporter+ | `/timeout` `/timeout-ende` `/dwarn` `/dwarns` `/notiz` `/notizen` `/clear` `/umfrage` `/ticket-add` `/support-ping` |
| Moderator+ | `/kick` `/ban` `/unban` `/giveaway` `/lockdown` `/dwarn-entfernen` `/support-benachrichtigung` |
| Admin | `/setup` `/uni` `/ankuendigung` `/streamer` `/backup` `/regelnpanel` `/ticketpanel` `/rollen-panel` |

Test ohne echten Server: `npm test`
