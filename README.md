# mobile-personal-auth

A proof of concept for device-based authentication using mTLS (mutual TLS) client certificates and iOS configuration profiles.

**The idea:** Install a profile on your iPhone, and your personal web apps authenticate you automatically at the TLS layer — no passwords, no tokens, no login page.

## How it works

```
iPhone (Safari)                        Your Server
    │                                      │
    ├──── TLS Handshake ──────────────────►│
    │     (presents client certificate)    │
    │                                      ├── Verify cert signed by your CA
    │◄──── TLS Established ───────────────┤
    │                                      ├── Valid? → Serve the app
    ├──── GET / ──────────────────────────►│   Invalid? → 403
    │◄──── 200 OK ────────────────────────┤
```

1. The CLI generates a Certificate Authority, server cert, and client cert
2. The client cert is packaged into a `.mobileconfig` profile for iOS
3. You install the profile on your iPhone (Settings > General > VPN & Device Management)
4. The Next.js app runs behind a custom HTTPS server that requires client certificates
5. When Safari connects, it presents the installed cert during the TLS handshake
6. The server validates it was signed by your CA — if yes, the request passes through to Next.js

Authentication happens before HTTP, at the transport layer. Your app code doesn't need to know about auth at all.

## Project structure

```
mobile-personal-auth/
├── cli/              # Setup wizard — generates certs + iOS profile
│   └── index.ts      # Interactive Bun CLI
├── web/              # Next.js app with mTLS server wrapper
│   ├── server.ts     # Custom HTTPS server with client cert verification
│   └── src/app/      # Standard Next.js app (pages, layouts, etc.)
└── README.md
```

## Prerequisites

- [Bun](https://bun.sh) (for the CLI and package management)
- [Node.js](https://nodejs.org) >= 18 (for running the mTLS server via `tsx`)
- `openssl` (pre-installed on macOS/Linux)
- An iPhone with Safari (for testing the iOS profile)

## Quick start

### 1. Install dependencies

```sh
cd web && bun install && cd ..
```

### 2. Run the setup CLI

```sh
cd cli && bun run index.ts
```

The CLI will walk you through:
- **Domain/IP** — use your machine's local IP (e.g. `192.168.1.x`) for iPhone testing, or `localhost` for local-only
- **Profile name** — the display name shown on iPhone when installing
- **Certificate password** — password for the `.p12` export

It generates:
- CA certificate + key
- Server certificate + key (for HTTPS)
- Client certificate + key (for your device)
- `PersonalAuth.mobileconfig` (iOS configuration profile)
- Copies server certs to `web/certs/` and creates `web/.env.local`

### 3. Install the profile on your iPhone

Transfer `cli/output/PersonalAuth.mobileconfig` to your iPhone via AirDrop or email.

Then on your iPhone:

1. **Settings > General > VPN & Device Management** — tap the profile, then Install
2. **Settings > General > About > Certificate Trust Settings** — toggle ON full trust for the CA

> Step 2 is critical and easy to miss. Without it, Safari won't trust your CA.

### 4. Start the server

```sh
cd web && bun run dev:secure
```

### 5. Visit from your iPhone

Open Safari and navigate to `https://<your-ip>:3000`.

Safari will present the client certificate automatically. If the cert is valid, you'll see the app. If not, you'll get a 403 page.

## How the auth works

The `web/server.ts` file creates a Node.js HTTPS server with these TLS options:

```ts
{
  cert: readFileSync(SERVER_CERT),   // server identity
  key: readFileSync(SERVER_KEY),
  ca: readFileSync(CA_CERT),         // trust anchor — only certs signed by this CA are accepted
  requestCert: true,                 // ask clients for a certificate
  rejectUnauthorized: false,         // we handle rejection ourselves (for a nice 403 page)
}
```

On each request, the server checks:
1. Did the client present a certificate?
2. Was it signed by our CA?
3. (Optional) Does the fingerprint match the one in `CLIENT_CERT_FINGERPRINT`?

If all checks pass, the request is forwarded to Next.js. Otherwise, a 403 HTML page is returned.

## Limitations

- **Safari only on iOS.** Apple restricts other browsers from accessing installed client certificates ([documented issue](https://github.com/mozilla/platform-tilt/issues/30)).
- **Requires a custom server.** mTLS operates at the TLS layer, which Next.js doesn't expose. The `server.ts` wrapper is necessary and means this can't be deployed to serverless platforms like Vercel.
- **iOS cert prompt behavior varies.** Some iOS versions prompt for certificate selection on every request. iOS 14 handled this well; iOS 15+ has been inconsistent.
- **Self-signed CA requires manual trust.** The "Certificate Trust Settings" step is required and not obvious.

## Security notes

This is a **proof of concept** for personal use. For production:

- Keep your CA private key secure — anyone with it can issue valid client certs
- Use a strong password for the `.p12` export
- The `.mobileconfig` profile contains the certificate and password in cleartext — treat it as sensitive
- Consider shorter certificate validity periods (currently 825 days)
- The `CLIENT_CERT_FINGERPRINT` env var provides an additional check beyond CA validation

## License

MIT
