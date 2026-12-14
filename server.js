'use strict';
/**
 * VLESS over WebSocket node.
 *
 * Routes:
 *   GET /     -> "ok" (health check)
 *   GET /sub  -> base64-encoded subscription (vless:// links, one per line)
 *   WS  /ws   -> VLESS over WebSocket, TCP forwarding only
 *
 * Env vars:
 *   PORT       - listen port (default 8080)
 *   UUID       - VLESS user UUID (required for /ws and /sub)
 *   DOMAIN_US  - public domain of the US West (California) deployment
 *   DOMAIN_SG  - public domain of the Singapore deployment
 */
const http = require('http');
const net = require('net');
const WebSocket = require('ws');

const PORT = parseInt(process.env.PORT || '8080', 10);
const BIND = process.env.BIND || '0.0.0.0';
const UUID = (process.env.UUID || '').trim().toLowerCase();

function formatUuid(buf) {
  const h = buf.toString('hex');
  return (
    h.slice(0, 8) + '-' +
    h.slice(8, 12) + '-' +
    h.slice(12, 16) + '-' +
    h.slice(16, 20) + '-' +
    h.slice(20)
  );
}

function buildLink(uuid, host, remark) {
  const params = new URLSearchParams({
    encryption: 'none',
    security: 'tls',
    sni: host,
    type: 'ws',
    host: host,
    path: '/ws',
  });
  return `vless://${uuid}@${host}:443?${params.toString()}#${encodeURIComponent(remark)}`;
}

function handleSub(req, res) {
  if (!UUID) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('UUID not configured');
    return;
  }
  const links = [];
  const us = (process.env.DOMAIN_US || '').trim();
  const sg = (process.env.DOMAIN_SG || '').trim();
  if (us) links.push(buildLink(UUID, us, '美国-加利福尼亚'));
  if (sg) links.push(buildLink(UUID, sg, '新加坡'));
  if (links.length === 0) {
    const host = (req.headers.host || '127.0.0.1').split(':')[0];
    links.push(buildLink(UUID, host, '本地节点'));
  }
  const body = Buffer.from(links.join('\n'), 'utf8').toString('base64');
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(body);
}

// Parse a VLESS handshake from the buffered bytes.
// Returns null if more data is needed, { error } on a bad handshake,
// or { version, address, port, rest } on success.
function tryParseHandshake(buf) {
  if (buf.length < 18) return null;
  const version = buf[0];
  const clientUuid = formatUuid(buf.subarray(1, 17));
  const addonLen = buf[17];
  const headerLen = 18 + addonLen;
  if (buf.length < headerLen + 4) return null;
  const command = buf[headerLen];
  if (command !== 1) return { error: 'only TCP (command 1) is supported' };
  const port = buf.readUInt16BE(headerLen + 1);
  const addrType = buf[headerLen + 3];
  let addrEnd;
  let address;
  if (addrType === 1) {
    // IPv4
    if (buf.length < headerLen + 8) return null;
    address = Array.from(buf.subarray(headerLen + 4, headerLen + 8)).join('.');
    addrEnd = headerLen + 8;
  } else if (addrType === 2) {
    // Domain
    if (buf.length < headerLen + 5) return null;
    const domainLen = buf[headerLen + 4];
    if (buf.length < headerLen + 5 + domainLen) return null;
    address = buf.subarray(headerLen + 5, headerLen + 5 + domainLen).toString('utf8');
    addrEnd = headerLen + 5 + domainLen;
  } else if (addrType === 3) {
    // IPv6
    if (buf.length < headerLen + 20) return null;
    const parts = [];
    for (let i = 0; i < 16; i += 2) {
      parts.push(buf.readUInt16BE(headerLen + 4 + i).toString(16));
    }
    address = parts.join(':');
    addrEnd = headerLen + 20;
  } else {
    return { error: 'unknown address type: ' + addrType };
  }
  if (UUID && clientUuid !== UUID) return { error: 'uuid mismatch' };
  if (!UUID) return { error: 'server UUID not configured' };
  return { version, address, port, rest: buf.subarray(addrEnd) };
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  } else if (req.method === 'GET' && req.url === '/sub') {
    handleSub(req, res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }
});

const wss = new WebSocket.Server({ server, path: '/ws' });

wss.on('connection', (ws) => {
  let target = null;
  let handshakeDone = false;
  let buf = Buffer.alloc(0);

  const cleanup = () => {
    if (target) {
      target.destroy();
      target = null;
    }
    if (ws.readyState === WebSocket.OPEN) ws.close();
  };

  ws.on('message', (data) => {
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (!handshakeDone) {
      buf = Buffer.concat([buf, chunk]);
      const parsed = tryParseHandshake(buf);
      if (parsed === null) return; // wait for more bytes
      if (parsed.error) {
        ws.close();
        return;
      }
      handshakeDone = true;
      target = net.connect(parsed.port, parsed.address, () => {
        // VLESS response header: version + addon length (0)
        ws.send(Buffer.from([parsed.version, 0]));
        if (parsed.rest.length > 0) target.write(parsed.rest);
      });
      target.on('data', (d) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(d);
      });
      target.on('error', cleanup);
      target.on('close', cleanup);
    } else if (target) {
      target.write(chunk);
    }
  });

  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

server.listen(PORT, BIND, () => {
  console.log(`listening on ${BIND}:${PORT}`);
});
