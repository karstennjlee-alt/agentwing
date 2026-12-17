# AgentDeck: quick start

## Set up (once, about 20 minutes)

Needs an Apple silicon Mac with macOS 15 or newer.

1. Install the **Stream Deck app 7.6.0** ([download](https://edge.elgato.com/egc/macos/sd/Stream_Deck_7.6.0.23012.pkg)) and turn off automatic updates
   (Stream Deck > Preferences > General).
2. Install **Node.js** (`brew install node`).
3. Plug in the deck, then:
   ```sh
   git clone <this repository> ~/agentdeck && cd ~/agentdeck && ./install.sh
   ```
4. Open <http://localhost:3000>, pair the deck, then run `./install.sh` once more.
5. Say yes when macOS asks for permissions (Input Monitoring, Automation, Accessibility).
6. Check: `~/.agentdeck/bin/agentdeck doctor`. Everything should be ✓.

## Every day

- **Start Claude** in any terminal. A crab appears for it.
- **Press a crab** to jump to that session. Its outline shows it's selected.
- **Watch the crab:**
  - **WORKING**: typing, thinking or reading;
  - **APPROVE**: it needs you;
  - **DONE**: it finished. It dances, then goes idle once you've looked.
- **Approve** and **Stop** act on the selected session.
- **Command keys** type into the selected session (`/compact`, `!git status`, ...).
- **+ NEW** on an empty crab key starts a new session.
- The **side strip** shows the selected session's status, title and context use.

## Make it yours

Open any AgentDeck key in the Stream Deck app to get its settings panel:

- **This crab**: pick a different crab, colour, costume or name. Choose "This crab" or
  "All crabs".
- **Deck settings**: your terminal, new window or tab, fonts, idle and working animations.

Drag **Send Command**, **Run Command**, **Open App** or **Open Website** onto any key for more.

## If something's off

- **A key does nothing:** check System Settings > Privacy & Security, then run `agentdeck doctor`.
- **The deck froze:** wait about 10 seconds; it reconnects by itself.
- **Still stuck:** run `launchctl kickstart -k gui/$UID/com.agentdeck.deckbridge`.
- **More:** see README.md, under Troubleshooting.
