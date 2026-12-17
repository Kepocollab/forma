/**
 * Zero-dependency RFC 6455 WebSocket server for Forma's local Chrome bridge.
 * Pure Node built-ins (node:crypto only): handshake, masked frame parsing,
 * fragmentation, ping/pong, close, and unmasked server frames.
 */
import crypto from "node:crypto";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_PAYLOAD = 32 * 1024 * 1024;

function defaultAllowOrigin(origin) {
  if (!origin) return true;
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(String(origin).trim());
}

function frameHeader(opcodeByte, length) {
  if (length < 126) return Buffer.from([opcodeByte, length]);
  if (length < 65536) {
    const header = Buffer.allocUnsafe(4);
    header[0] = opcodeByte;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
    return header;
  }
  const header = Buffer.allocUnsafe(10);
  header[0] = opcodeByte;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(length), 2);
  return header;
}

function writeFrame(socket, opcodeByte, payload) {
  if (socket.destroyed || !socket.writable) return false;
  socket.cork();
  socket.write(frameHeader(opcodeByte, payload.length));
  const ok = payload.length > 0 ? socket.write(payload) : true;
  socket.uncork();
  return ok;
}

export function attachWebSocketServer(httpServer, { onConnection, allowOrigin } = {}) {
  const checkOrigin = typeof allowOrigin === "function" ? allowOrigin : defaultAllowOrigin;
  const clients = new Set();

  function reject(socket, status, reason) {
    try {
      socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    } catch {}
    socket.destroy();
  }

  function setupClient(req, socket) {
    let buffer = Buffer.alloc(0);
    let closed = false;
    let closeNotified = false;
    let fragOpcode = 0;
    let fragChunks = [];
    const messageListeners = new Set();
    const closeListeners = new Set();

    function notifyClose() {
      if (closeNotified) return;
      closeNotified = true;
      closed = true;
      clients.delete(client);
      for (const fn of closeListeners) {
        try { fn(); } catch {}
      }
      closeListeners.clear();
      messageListeners.clear();
    }

    function finish(code = 1000) {
      if (closed) {
        notifyClose();
        return;
      }
      const payload = Buffer.allocUnsafe(2);
      payload.writeUInt16BE(code, 0);
      writeFrame(socket, 0x88, payload);
      closed = true;
      try { socket.end(); } catch {}
      const timer = setTimeout(() => socket.destroy(), 400);
      timer.unref?.();
      notifyClose();
    }

    const client = {
      get bufferedAmount() {
        return socket.writableLength;
      },
      sendText(str) {
        if (closed || socket.destroyed) return false;
        return writeFrame(socket, 0x81, Buffer.from(String(str), "utf8"));
      },
      sendBinary(buf) {
        if (closed || socket.destroyed) return false;
        return writeFrame(socket, 0x82, Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
      },
      close(code = 1000) {
        finish(code);
      },
      onMessage(fn) {
        if (typeof fn === "function" && !closeNotified) messageListeners.add(fn);
        return client;
      },
      onClose(fn) {
        if (typeof fn !== "function") return client;
        if (closeNotified) fn();
        else closeListeners.add(fn);
        return client;
      },
    };

    function emitMessage(opcode, payload) {
      if (opcode === 0x1) {
        const text = payload.toString("utf8");
        for (const fn of messageListeners) {
          try { fn(text, false); } catch {}
        }
      } else if (opcode === 0x2) {
        for (const fn of messageListeners) {
          try { fn(payload, true); } catch {}
        }
      }
    }

    function handleFrame(fin, opcode, payload) {
      if (opcode === 0x8) {
        finish(1000);
        return;
      }
      if (opcode === 0x9) {
        writeFrame(socket, 0x8a, payload.subarray(0, 125));
        return;
      }
      if (opcode === 0xa) return;
      if (opcode === 0x0) {
        if (!fragOpcode) return;
        fragChunks.push(payload);
        if (!fin) return;
        const full = Buffer.concat(fragChunks);
        const op = fragOpcode;
        fragOpcode = 0;
        fragChunks = [];
        emitMessage(op, full);
        return;
      }
      if (opcode !== 0x1 && opcode !== 0x2) return;
      if (fin) {
        emitMessage(opcode, payload);
        return;
      }
      fragOpcode = opcode;
      fragChunks = [payload];
    }

    function onData(chunk) {
      if (closed) return;
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
      while (!closed) {
        if (buffer.length < 2) break;
        const b0 = buffer[0];
        const b1 = buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buffer.length < 4) break;
          len = buffer.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buffer.length < 10) break;
          const bigLen = buffer.readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_PAYLOAD)) {
            finish(1009);
            return;
          }
          len = Number(bigLen);
          offset = 10;
        }
        if (len > MAX_PAYLOAD) {
          finish(1009);
          return;
        }
        let maskKey = null;
        if (masked) {
          if (buffer.length < offset + 4) break;
          maskKey = buffer.subarray(offset, offset + 4);
          offset += 4;
        }
        if (buffer.length < offset + len) break;
        let payload = buffer.subarray(offset, offset + len);
        if (masked) {
          const copy = Buffer.allocUnsafe(len);
          for (let i = 0; i < len; i++) copy[i] = payload[i] ^ maskKey[i & 3];
          payload = copy;
        } else if (len > 0) {
          payload = Buffer.from(payload);
        }
        buffer = buffer.subarray(offset + len);
        handleFrame(fin, opcode, payload);
      }
    }

    socket.on("data", onData);
    socket.on("close", notifyClose);
    socket.on("error", () => {
      try { socket.destroy(); } catch {}
      notifyClose();
    });
    socket.on("end", () => {
      try { socket.end(); } catch {}
      notifyClose();
    });
    clients.add(client);
    try { onConnection?.(client, req); } catch {}
  }

  function handleUpgrade(req, socket) {
    socket.on("error", () => socket.destroy());
    const key = req.headers["sec-websocket-key"];
    if (String(req.headers.upgrade || "").toLowerCase() !== "websocket" || !key) {
      reject(socket, 400, "Bad Request");
      return;
    }
    if (!checkOrigin(req.headers.origin)) {
      reject(socket, 403, "Forbidden");
      return;
    }
    const accept = crypto.createHash("sha1").update(String(key) + WS_GUID).digest("base64");
    socket.setNoDelay(true);
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    setupClient(req, socket);
  }

  httpServer.on("upgrade", handleUpgrade);
  return {
    clients,
    close() {
      httpServer.off("upgrade", handleUpgrade);
      for (const client of [...clients]) client.close(1001);
    },
  };
}
