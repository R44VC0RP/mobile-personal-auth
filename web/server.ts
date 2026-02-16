import { createServer } from "node:https";
import { readFileSync, existsSync } from "node:fs";
import { parse } from "node:url";
import type { TLSSocket } from "node:tls";
import next from "next";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "10.0.10.101";
const port = parseInt(process.env.PORT || "3000", 10);

// Certificate paths
const CERTS_DIR = process.env.CERTS_DIR || "./certs";
const CA_CERT = `${CERTS_DIR}/ca.crt`;
const SERVER_CERT = `${CERTS_DIR}/server.crt`;
const SERVER_KEY = `${CERTS_DIR}/server.key`;

// Verify certs exist before starting
for (const f of [CA_CERT, SERVER_CERT, SERVER_KEY]) {
  if (!existsSync(f)) {
    console.error(`\n  Missing certificate: ${f}`);
    console.error(`  Run the setup CLI first:\n`);
    console.error(`    cd ../cli && bun run index.ts\n`);
    process.exit(1);
  }
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

const UNAUTHORIZED_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>403 — Unauthorized</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      display: flex; align-items: center; justify-content: center;
      min-height: 100vh; font-family: -apple-system, system-ui, sans-serif;
      background: #0a0a0a; color: #fff; padding: 2rem;
    }
    .container { text-align: center; max-width: 400px; }
    .icon { font-size: 4rem; margin-bottom: 1rem; }
    h2 { font-size: 1.5rem; margin-bottom: 0.75rem; }
    .desc { color: #888; line-height: 1.6; }
    .hint { color: #555; font-size: 0.85rem; margin-top: 1.5rem; }
  </style>
</head>
<body>
  <div class="container">
    <div class="icon">&#x1f512;</div>
    <h2>403 &mdash; Unauthorized</h2>
    <p class="desc">A valid client certificate is required to access this site.</p>
    <p class="hint">Install the .mobileconfig profile on your device, then revisit this page in Safari.</p>
  </div>
</body>
</html>`;

const UNRECOGNIZED_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>403 — Certificate Not Recognized</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      display: flex; align-items: center; justify-content: center;
      min-height: 100vh; font-family: -apple-system, system-ui, sans-serif;
      background: #0a0a0a; color: #fff; padding: 2rem;
    }
    .container { text-align: center; max-width: 400px; }
    .icon { font-size: 4rem; margin-bottom: 1rem; }
    h2 { font-size: 1.5rem; margin-bottom: 0.75rem; }
    .desc { color: #888; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="container">
    <div class="icon">&#x1f6ab;</div>
    <h2>403 &mdash; Certificate Not Recognized</h2>
    <p class="desc">Your certificate is valid but not authorized for this site.</p>
  </div>
</body>
</html>`;

app.prepare().then(() => {
  const server = createServer(
    {
      cert: readFileSync(SERVER_CERT),
      key: readFileSync(SERVER_KEY),
      ca: readFileSync(CA_CERT),
      requestCert: true,
      rejectUnauthorized: false, // We handle rejection ourselves for better UX
    },
    async (req, res) => {
      const tlsSocket = req.socket as TLSSocket;
      const cert = tlsSocket.getPeerCertificate();
      const authorized = tlsSocket.authorized;

      // No cert or invalid cert
      if (!authorized || !cert || Object.keys(cert).length === 0) {
        res.writeHead(403, { "Content-Type": "text/html" });
        res.end(UNAUTHORIZED_HTML);
        return;
      }

      // Optional: verify specific fingerprint from env
      const expectedFingerprint = process.env.CLIENT_CERT_FINGERPRINT;
      if (expectedFingerprint && cert.fingerprint256 !== expectedFingerprint) {
        res.writeHead(403, { "Content-Type": "text/html" });
        res.end(UNRECOGNIZED_HTML);
        return;
      }

      // Cert is valid — pass through to Next.js
      const parsedUrl = parse(req.url!, true);
      handle(req, res, parsedUrl);
    }
  );

  server.listen(port, () => {
    console.log(``);
    console.log(`  mTLS server ready`);
    console.log(`  - Local:   https://${hostname}:${port}`);
    console.log(`  - Auth:    Client certificate required`);
    console.log(`  - Mode:    ${dev ? "development" : "production"}`);
    console.log(``);
  });
});
