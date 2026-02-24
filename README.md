# Tank Game (Versus 1v1)

Tank Game is a fast, top-down tank arena built for head-to-head Versus over WebSockets.

## Run locally

**Node requirement:** Node **24+**

```bash
npm install
npm start
```

Then open:

- http://localhost:3000

## Controls

- **WASD** (or **arrow keys**) to move
- **Mouse** to aim the turret
- **LMB** shoot
- **Shift** dash (cooldown)
- **Esc** pause

## Play from anywhere (online)

The game is **server-authoritative** over WebSockets:

- If you run the server on a **publicly reachable URL** (VPS / cloud host / Docker deployment),
  players can join from **any location**.
- Players only need to share a **room code** (or the invite link shown in the lobby).

### Deploy as a public server

You can deploy this project to any Node-friendly host. Key requirements:

- Open an inbound port (or use a platform that gives you one)
- If you serve the site over **HTTPS**, the browser will automatically use **WSS**

Environment variables you can set:

- `PORT` (default `3000`)
- `HOST` (default `0.0.0.0`)
- `ROOM_CODE_LEN` (default `4`)

## Project structure

```text
public/           Browser client (static)
  index.html
  css/
  js/
    app.js        App bootstrap + main loop
    core/         input, audio, scheduler, storage, ui
    game/         grid + world helpers
    render/       renderer + draw helpers
    scenes/       versus scenes
    versus/       websocket client + lobby UI
shared/           Shared data/protocol for client+server (served at /shared)
server/           Node server (Express + WS) + room manager + versus simulation
```
