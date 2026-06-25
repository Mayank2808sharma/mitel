const express = require("express");
const { WebSocketServer } = require("ws");
const { spawn } = require("child_process");
const path = require("path");
const http = require("http");

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "dashboard.html")));

let runningProcess = null;

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.action === "start") {
      if (runningProcess) {
        ws.send(JSON.stringify({ type: "error", data: "Bot is already running" }));
        return;
      }

      const child = spawn("node", ["bot.js"], {
        cwd: __dirname,
        env: { ...process.env, BOT_EMAIL: msg.email, BOT_PASSWORD: msg.password },
      });
      runningProcess = child;

      ws.send(JSON.stringify({ type: "started" }));

      child.stdout.on("data", (chunk) => {
        chunk.toString().split("\n").filter(Boolean).forEach((line) => {
          ws.send(JSON.stringify({ type: "log", data: line }));
        });
      });

      child.stderr.on("data", (chunk) => {
        chunk.toString().split("\n").filter(Boolean).forEach((line) => {
          ws.send(JSON.stringify({ type: "log", data: "[ERR] " + line }));
        });
      });

      child.on("close", (code) => {
        ws.send(JSON.stringify({ type: "done", code }));
        runningProcess = null;
      });
    }
  });

  ws.on("close", () => {
    if (runningProcess) {
      runningProcess.kill();
      runningProcess = null;
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Dashboard running at http://localhost:${PORT}`));
