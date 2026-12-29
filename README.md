# Flowloom

Type or paste data. It draws an interactive diagram. Your work stays on your computer unless you share it.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:5173. Tests: `npm test`.

## Types

Mermaid, Loom, JSON, YAML, XML, CSV, JSONL. The app detects the type. Use the Type menu to force one.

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
| Export | PNG or SVG |

Motion turns off when your system asks for reduced motion.

## Projects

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

1. Host: click **Direct**, enter your name, then **Start room**.
2. Send the invite link. Read out the 6-digit code.
3. Teammate: click **Direct**, then **Join with invite**.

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

## Limits

- Data diagrams stop at about 1,200 cards, and 100 rows per card. Search covers only what is shown.
- Files up to 5 MB.
- The last 50 versions are kept.
- The API answers this computer only.
- Click to source works for data and Loom, not Mermaid.
