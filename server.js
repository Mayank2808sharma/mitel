const express = require("express");
const { WebSocketServer } = require("ws");
const { spawn } = require("child_process");
const path = require("path");
const http = require("http");

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "dashboard.html")));

function safeSend(ws, data) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

wss.on("connection", (ws) => {
  let childProcess = null;

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.action === "start") {
      if (childProcess) {
        safeSend(ws, { type: "error", data: "Bot is already running in this session" });
        return;
      }

      const child = spawn("node", ["bot.js"], {
        cwd: __dirname,
        env: { ...process.env, BOT_EMAIL: msg.email, BOT_PASSWORD: msg.password },
      });
      childProcess = child;

      safeSend(ws, { type: "started" });

      child.stdout.on("data", (chunk) => {
        chunk.toString().split("\n").filter(Boolean).forEach((line) => {
          safeSend(ws, { type: "log", data: line });
        });
      });

      child.stderr.on("data", (chunk) => {
        chunk.toString().split("\n").filter(Boolean).forEach((line) => {
          safeSend(ws, { type: "log", data: "[ERR] " + line });
        });
      });

      child.on("close", (code) => {
        safeSend(ws, { type: "done", code });
        childProcess = null;
      });
    } else if (msg.action === "stop") {
      if (childProcess) {
        try { childProcess.kill("SIGKILL"); } catch (_) {}
        childProcess = null;
        safeSend(ws, { type: "done", code: 1 });
      }
    }
  });

  ws.on("close", () => {
    if (childProcess) {
      try { childProcess.kill("SIGKILL"); } catch (_) {}
      childProcess = null;
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Dashboard running at http://localhost:${PORT}`));
