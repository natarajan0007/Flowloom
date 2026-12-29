<div align="center">

# 🟩 Flowloom

### Paste data. Get a living diagram.

![Diagrams](https://img.shields.io/badge/diagrams-9_formats-5CC83A?style=for-the-badge)
![Private](https://img.shields.io/badge/your_data-stays_local-191919?style=for-the-badge)
![Peer to peer](https://img.shields.io/badge/direct_rooms-no_server-5CC83A?style=for-the-badge)
![MCP](https://img.shields.io/badge/MCP-ready-454545?style=for-the-badge)
![Node](https://img.shields.io/badge/Node-22+-747474?style=for-the-badge)

<img src="docs/flowloom.jpg" alt="Flowloom: source text on the left, a coloured system diagram on the right" width="900">

**[Run it](#run)** · **[Share](#rooms)** · **[Direct rooms](#direct-rooms)** · **[MCP](#mcp)** · **[Loom format](#loom-format)**

</div>

Flowloom turns text and data into interactive diagrams. Type on the left, and the picture draws itself on the right. Your work stays on your computer unless you share it.

```mermaid
flowchart LR
  in["Your text or file"] --> detect{"Detect type"}
  detect --> draw["Animated diagram"]
  draw --> out["PNG or SVG"]
  draw --> team["Your team"]
  classDef green fill:#5CC83A,stroke:#5CC83A,color:#000000
  classDef dark fill:#191919,stroke:#191919,color:#FFFFFF
  classDef soft fill:#E8E8E8,stroke:#B9B9B9,color:#000000
  class in soft
  class detect green
  class draw dark
  class out,team soft
```

| | What you get |
|---|---|
| 🧩 **Any input** | Mermaid, Loom, ABL, SQL, JSON, YAML, XML, CSV, JSONL |
| 🎞️ **Motion** | Diagrams build step by step, with moving flow dots |
| 🗂️ **Projects** | Folders, session IDs, versions and compare |
| 🤝 **Together** | Live cursors and chat |
| 🔒 **Direct** | Computer to computer, with a 30 second code |
| 🤖 **MCP** | Claude Code can create and edit diagrams |

## Run

```bash
git clone https://github.com/natarajan0007/Flowloom.git
cd Flowloom
npm install
npm run dev
```

Open http://localhost:5173. Tests: `npm test`.

## Types

Mermaid, Loom, ABL, SQL, JSON, YAML, XML, CSV, JSONL. The app detects the type. Use the Type menu to force one.

## Use

| Action | How |
|---|---|
| Pan | Drag, or scroll |
| Zoom | Pinch, or Cmd/Ctrl + scroll |
| Find | Search box, then Enter |
| Jump to source line | Click a card or a row |
| Collapse a branch | Click a row with − |
| Open a file | Open file, Cmd/Ctrl + O, or drop it |
| Turn top to bottom, or back | Top down / Left right |
| Replay the build | Play |
| Stop or start moving dots | Flow |
| Change colours | Theme: 8 themes, save your own in any colour, import and export |
| Walk through step by step | Tour. Arrows move, space pauses, Esc ends |
| Export | Export: PNG, JPEG, SVG, or an MP4 of the build or the tour |

Motion turns off when your system asks for reduced motion.

## Projects

- **Menu** or Cmd/Ctrl + K opens a searchable list of every action.
- **Projects** opens folders and saved diagrams.
- A saved diagram gets a session ID, such as `s-1a2b3c4d5e6f`. It saves as you type.
- Open it again with `http://localhost:5173/?s=<session ID>`.
- **Save version** keeps a copy. Restore or compare it from the panel.
- Files live in `~/.flowloom`. Set `FLOWLOOM_HOME` to move them. Deleted diagrams go to `trash`.

## Compare

Pick any two: the editor, a version, or a saved diagram.

| Tab | Shows |
|---|---|
| Diagram | Side by side. `+` added, `−` removed, `~` changed |
| Changes | A table of what changed |
| Text | Line by line |

Mermaid compares as pictures and text only.

## Rooms

Edit one diagram together, with live cursors.

```bash
npm run share
```

1. Keep it running, and run `npm run dev` in a second terminal.
2. Click **Share**, enter your name, and add a passcode if you want one.
3. Send the link. People need the link, plus the passcode if you set one.

| Fact | Detail |
|---|---|
| Privacy | The browser encrypts the diagram. The server has no key. |
| What is shared | Only the diagram in the room. Never your projects. |
| Room life | Ends 24 hours after the last person leaves, or when the server restarts with nobody connected |
| Your copy | A saved project keeps saving while you are in its room |
| Leaving | New, or opening another project, leaves the room. A page reload also leaves it. |

The link works on this computer only. For other computers, host the room server with `https`:

```bash
FLOWLOOM_SHARE_HOST=0.0.0.0 FLOWLOOM_TLS_CERT=cert.pem FLOWLOOM_TLS_KEY=key.pem npm run share
```

Then enter its `https` address under **Room server**. Port: `FLOWLOOM_SHARE_PORT`, default 5180.

### Host it for a team

On a company server with Node 22 or later, copy this folder, then run:

```bash
npm ci
FLOWLOOM_SHARE_HOST=127.0.0.1 npm run share
```

Put an `https` proxy in front. With Caddy and a DNS name:

```bash
caddy reverse-proxy --from rooms.example.com --to localhost:5180
```

Teammates open that address and click **Share**. They install nothing.

### Chat and alerts

**Chat** shows messages from the room. A badge and a popup show new messages, joins and leaves. **Turn on alerts** adds browser notifications while you are on another tab. Chat ends with the room.

Anyone who can reach the server can create a room. Keep it inside the company network.

## Direct rooms

No server. Each person runs Flowloom, and the computers connect to each other.

```bash
npm install
npm run dev
```

1. Host: open **Menu**, click **Direct**, enter your name, then **Start room**.
2. Send the invite link. Read out the 6-digit code.
3. Teammate: open **Menu**, click **Direct**, then **Join with invite**.

| Fact | Detail |
|---|---|
| Code | Changes every 30 seconds, like an authenticator app. One code admits one device. |
| Wrong codes | 5 in 10 minutes locks joining |
| Next time | Open the room from the list. No code needed. |
| Encryption | Computer to computer (Noise, through Hyperswarm) |
| Offline host | Members who know each other keep working. Nobody new can join. |
| Remove | Only the host. The person keeps what they already saw. |
| Stored | `~/.flowloom/p2p`: device key, room secrets and contents. Not encrypted on disk. |

Limits:

- Computers find each other through public nodes, as torrents do. You need internet access.
- Those nodes, and anyone with the invite, can see the IP addresses of people in the room.
- Some company networks block direct connections. There is no relay fallback.
- A removal reaches members when they next connect to the host.

To use your own directory node instead, set `FLOWLOOM_BOOTSTRAP=host:port`.

### Protocol `flowloom/1`

| Message | From, to | Carries |
|---|---|---|
| `join` | newcomer to host | code, name |
| `welcome`, `refused` | host to newcomer | members, or the reason |
| `hello` | member to member | what I already have |
| `update` | member to member | changes to diagram and chat |
| `aw` | member to member | names and cursors |
| `members`, `removed` | host to member | who belongs |

Each message is 4 bytes of length, then JSON. The invite holds the room ID and the host's public key, so no one can pose as the host.

## MCP

Connect Claude Code from this folder:

```bash
claude mcp add flowloom --scope user -- node "$PWD/mcp/server.js"
```

Tools: `list_projects`, `create_folder`, `create_diagram`, `get_diagram`, `update_diagram`, `compare_diagrams`.

Keep `npm run dev` running to view them. An open diagram updates within 2 seconds. Set `FLOWLOOM_URL` if the port differs.

## Apps and integrations

Open **Menu**, then **Apps and integrations**.

| App | What it does |
|---|---|
| Supabase and SQL | Paste `CREATE TABLE` statements to get an ER diagram |
| MCP server | Claude Code creates and edits diagrams |
| Desktop app | Install from Chrome, Edge or Safari. Needs the app running. |
| Chrome extension | Load the `extension` folder. Right click selected text, then **Open in Flowloom**. |

## Multi agent ABL

Paste agent files one after another, or open several at once. Tabs show all agents or one agent. Click a card to open that agent.

## Podman container

```sh
npm run deploy
```

Builds the image and replaces the `flowloom` container. Open http://localhost:5173. Projects stay in `~/.flowloom`. Run it again after any change.

| Task | Command |
|---|---|
| Stop | `podman stop flowloom` |
| Logs | `podman logs -f flowloom` |

## Loom format

```
group Payments
  pay: Payment service | charge, refund
end

api: Checkout API | services/checkout
  note: Shows in the side panel.
  link: https://example.com
  owner: Payments team

api -> pay: charge
api --> bus: publish
```

`->` is a call. `-->` is async (dashed). `<->` goes both ways. `direction: down` turns the layout.

## ABL agent files

Load an `.abl` file, or paste it. The agent sits in the middle, with its parts around it. Click a card to read it.

| Drawn as cards | Shown as text under Blueprint |
|---|---|
| Tools, Gather fields, Handoff, Delegate, Flow steps | Goal, Persona, Limitations and every other section |

This reads the outline only and does not check the file. Flow branches inside `ON_INPUT` show as links only when they use `THEN` or `GOTO`. YAML agent files draw as YAML.

## Limits

- Data diagrams stop at about 1,200 cards, and 100 rows per card. Search covers only what is shown.
- Files up to 5 MB.
- The last 50 versions are kept.
- The API answers this computer only.
- Click to source works for data and Loom, not Mermaid.
