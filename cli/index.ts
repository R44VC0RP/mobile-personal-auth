#!/usr/bin/env bun

import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

// ── Colors ──────────────────────────────────────────────────────────────────

const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const GREEN = "\x1b[32m";
const CYAN = "\x1b[36m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";
const RESET = "\x1b[0m";

// ── Helpers ─────────────────────────────────────────────────────────────────

const rl = createInterface({ input: process.stdin, output: process.stdout });

function ask(question: string, defaultValue?: string): Promise<string> {
  return new Promise((resolve) => {
    const hint = defaultValue ? ` ${DIM}(${defaultValue})${RESET}` : "";
    rl.question(`  ${CYAN}?${RESET} ${question}${hint}: `, (answer) => {
      resolve(answer.trim() || defaultValue || "");
    });
  });
}

async function run(cmd: string[]): Promise<string> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text();
    throw new Error(`Command failed: ${cmd.join(" ")}\n${stderr}`);
  }
  return await new Response(proc.stdout).text();
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log(``);
  console.log(`  ${BOLD}Mobile Personal Auth${RESET} ${DIM}— Setup${RESET}`);
  console.log(`  ${DIM}Generates certificates and an iOS profile for mTLS authentication.${RESET}`);
  console.log(``);

  // ── Prompts ─────────────────────────────────────────────────────────────

  const domain = await ask("Domain name (or IP) for the server", "localhost");
  const profileName = await ask("Profile display name (shown on iPhone)", "Personal Auth");
  const p12Password = await ask("Password for the .p12 certificate export", "changeit");

  console.log(``);

  // ── Paths ───────────────────────────────────────────────────────────────

  const outputDir = resolve(import.meta.dir, "output");
  const certsDir = join(outputDir, "certs");
  const webCertsDir = resolve(import.meta.dir, "../web/certs");

  mkdirSync(certsDir, { recursive: true });
  mkdirSync(webCertsDir, { recursive: true });

  // ── 1. Certificate Authority ────────────────────────────────────────────

  console.log(`  ${DIM}[1/6]${RESET} Generating Certificate Authority...`);

  await run([
    "openssl", "genrsa", "-out", join(certsDir, "ca.key"), "4096",
  ]);
  await run([
    "openssl", "req", "-new", "-x509", "-days", "3650",
    "-key", join(certsDir, "ca.key"),
    "-out", join(certsDir, "ca.crt"),
    "-subj", `/CN=${profileName} CA/O=Personal Auth`,
  ]);

  // ── 2. Server Certificate ──────────────────────────────────────────────

  console.log(`  ${DIM}[2/6]${RESET} Generating server certificate for ${BOLD}${domain}${RESET}...`);

  await run([
    "openssl", "genrsa", "-out", join(certsDir, "server.key"), "4096",
  ]);
  await run([
    "openssl", "req", "-new",
    "-key", join(certsDir, "server.key"),
    "-out", join(certsDir, "server.csr"),
    "-subj", `/CN=${domain}/O=Personal Auth`,
  ]);

  // SAN extension (needed for modern browsers/iOS)
  const isLocalhost = domain === "localhost" || domain === "127.0.0.1";
  const sanLines = [`DNS.1=${domain}`];
  if (isLocalhost) {
    sanLines.push("IP.1=127.0.0.1");
    if (domain === "localhost") sanLines.push("DNS.2=localhost");
  }

  const serverExtContent = [
    "authorityKeyIdentifier=keyid,issuer",
    "basicConstraints=CA:FALSE",
    "keyUsage=digitalSignature,nonRepudiation,keyEncipherment,dataEncipherment",
    "subjectAltName=@alt_names",
    "",
    "[alt_names]",
    ...sanLines,
  ].join("\n");
  writeFileSync(join(certsDir, "server.ext"), serverExtContent);

  await run([
    "openssl", "x509", "-req", "-days", "825",
    "-in", join(certsDir, "server.csr"),
    "-CA", join(certsDir, "ca.crt"),
    "-CAkey", join(certsDir, "ca.key"),
    "-CAcreateserial",
    "-out", join(certsDir, "server.crt"),
    "-extfile", join(certsDir, "server.ext"),
  ]);

  // ── 3. Client Certificate ─────────────────────────────────────────────

  console.log(`  ${DIM}[3/6]${RESET} Generating client certificate...`);

  await run([
    "openssl", "genrsa", "-out", join(certsDir, "client.key"), "4096",
  ]);
  await run([
    "openssl", "req", "-new",
    "-key", join(certsDir, "client.key"),
    "-out", join(certsDir, "client.csr"),
    "-subj", "/CN=Personal Device/O=Personal Auth",
  ]);

  const clientExtContent = [
    "authorityKeyIdentifier=keyid,issuer",
    "basicConstraints=CA:FALSE",
    "keyUsage=digitalSignature",
    "extendedKeyUsage=clientAuth",
  ].join("\n");
  writeFileSync(join(certsDir, "client.ext"), clientExtContent);

  await run([
    "openssl", "x509", "-req", "-days", "825",
    "-in", join(certsDir, "client.csr"),
    "-CA", join(certsDir, "ca.crt"),
    "-CAkey", join(certsDir, "ca.key"),
    "-CAcreateserial",
    "-out", join(certsDir, "client.crt"),
    "-extfile", join(certsDir, "client.ext"),
  ]);

  // ── 4. Export .p12 for iOS ────────────────────────────────────────────

  console.log(`  ${DIM}[4/6]${RESET} Exporting client certificate as .p12...`);

  await run([
    "openssl", "pkcs12", "-export",
    "-out", join(certsDir, "client.p12"),
    "-inkey", join(certsDir, "client.key"),
    "-in", join(certsDir, "client.crt"),
    "-certfile", join(certsDir, "ca.crt"),
    "-passout", `pass:${p12Password}`,
  ]);

  // ── 5. Get fingerprint ────────────────────────────────────────────────

  console.log(`  ${DIM}[5/6]${RESET} Computing certificate fingerprint...`);

  const fingerprintRaw = await run([
    "openssl", "x509", "-in", join(certsDir, "client.crt"),
    "-fingerprint", "-sha256", "-noout",
  ]);
  const fingerprint = fingerprintRaw.trim().split("=")[1] || "";

  // ── 6. Generate .mobileconfig ─────────────────────────────────────────

  console.log(`  ${DIM}[6/6]${RESET} Generating iOS configuration profile...`);

  const p12Data = readFileSync(join(certsDir, "client.p12"));
  const p12Base64 = p12Data.toString("base64");

  const caData = readFileSync(join(certsDir, "ca.crt"));
  // Strip PEM headers for the .mobileconfig — it needs raw DER base64
  const caPem = caData.toString("utf-8");
  const caBase64Lines = caPem
    .replace(/-----BEGIN CERTIFICATE-----/, "")
    .replace(/-----END CERTIFICATE-----/, "")
    .replace(/\n/g, "");

  const profileUUID = randomUUID().toUpperCase();
  const p12PayloadUUID = randomUUID().toUpperCase();
  const caPayloadUUID = randomUUID().toUpperCase();
  const orgId = "com.personal-auth";

  const mobileconfig = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>PayloadContent</key>
    <array>
        <dict>
            <key>PayloadType</key>
            <string>com.apple.security.pkcs12</string>
            <key>PayloadIdentifier</key>
            <string>${orgId}.client-cert</string>
            <key>PayloadUUID</key>
            <string>${p12PayloadUUID}</string>
            <key>PayloadDisplayName</key>
            <string>${profileName} — Client Certificate</string>
            <key>PayloadDescription</key>
            <string>Client certificate for mTLS authentication.</string>
            <key>PayloadVersion</key>
            <integer>1</integer>
            <key>Password</key>
            <string>${p12Password}</string>
            <key>PayloadContent</key>
            <data>${p12Base64}</data>
        </dict>
        <dict>
            <key>PayloadType</key>
            <string>com.apple.security.root</string>
            <key>PayloadIdentifier</key>
            <string>${orgId}.ca-cert</string>
            <key>PayloadUUID</key>
            <string>${caPayloadUUID}</string>
            <key>PayloadDisplayName</key>
            <string>${profileName} — CA Certificate</string>
            <key>PayloadDescription</key>
            <string>Root CA certificate for verifying the server.</string>
            <key>PayloadVersion</key>
            <integer>1</integer>
            <key>PayloadContent</key>
            <data>${caBase64Lines}</data>
        </dict>
    </array>
    <key>PayloadDisplayName</key>
    <string>${profileName}</string>
    <key>PayloadIdentifier</key>
    <string>${orgId}.profile</string>
    <key>PayloadType</key>
    <string>Configuration</string>
    <key>PayloadUUID</key>
    <string>${profileUUID}</string>
    <key>PayloadVersion</key>
    <integer>1</integer>
    <key>PayloadDescription</key>
    <string>Installs a client certificate for mTLS authentication with your personal apps. Generated by mobile-personal-auth.</string>
    <key>PayloadOrganization</key>
    <string>Personal Auth</string>
</dict>
</plist>`;

  const mobileconfigPath = join(outputDir, "PersonalAuth.mobileconfig");
  writeFileSync(mobileconfigPath, mobileconfig);

  // ── Copy certs to web app ─────────────────────────────────────────────

  console.log(``);
  console.log(`  ${BOLD}Configuring web app...${RESET}`);

  for (const file of ["ca.crt", "server.crt", "server.key"]) {
    copyFileSync(join(certsDir, file), join(webCertsDir, file));
  }

  // Generate .env.local for the web app
  const envContent = `# Generated by mobile-personal-auth CLI
# ${new Date().toISOString()}
CERTS_DIR=./certs
CLIENT_CERT_FINGERPRINT=${fingerprint}
`;
  writeFileSync(resolve(import.meta.dir, "../web/.env.local"), envContent);

  // ── Summary ───────────────────────────────────────────────────────────

  console.log(``);
  console.log(`  ${GREEN}Done!${RESET} Here's what was generated:`);
  console.log(``);
  console.log(`  ${GREEN}+${RESET} Certificates          ${DIM}${certsDir}/${RESET}`);
  console.log(`  ${GREEN}+${RESET} iOS profile            ${DIM}${mobileconfigPath}${RESET}`);
  console.log(`  ${GREEN}+${RESET} Server certs copied    ${DIM}${webCertsDir}/${RESET}`);
  console.log(`  ${GREEN}+${RESET} Web env file           ${DIM}../web/.env.local${RESET}`);
  console.log(``);
  console.log(`  ${BOLD}Client cert fingerprint (SHA-256):${RESET}`);
  console.log(`  ${DIM}${fingerprint}${RESET}`);
  console.log(``);

  // ── Next steps ────────────────────────────────────────────────────────

  console.log(`  ${BOLD}${YELLOW}Next steps:${RESET}`);
  console.log(``);
  console.log(`  ${CYAN}1.${RESET} Install the profile on your iPhone:`);
  console.log(`     ${DIM}AirDrop the .mobileconfig file to your iPhone, or:${RESET}`);
  console.log(`     ${DIM}Email it to yourself and open on iPhone${RESET}`);
  console.log(``);
  console.log(`     After downloading:`);
  console.log(`     ${BOLD}Settings > General > VPN & Device Management${RESET}`);
  console.log(`     Tap the profile > Install > Enter passcode > Install`);
  console.log(``);
  console.log(`  ${CYAN}2.${RESET} ${RED}${BOLD}Trust the CA certificate (critical!):${RESET}`);
  console.log(`     ${BOLD}Settings > General > About > Certificate Trust Settings${RESET}`);
  console.log(`     Toggle ON full trust for "${profileName} CA"`);
  console.log(``);
  console.log(`  ${CYAN}3.${RESET} Start the web server:`);
  console.log(`     ${BOLD}cd ../web && bun run dev:secure${RESET}`);
  console.log(``);
  console.log(`  ${CYAN}4.${RESET} Visit ${BOLD}https://${domain}:3000${RESET} in Safari on your iPhone`);
  console.log(`     ${DIM}(Make sure your iPhone is on the same network as this machine)${RESET}`);

  if (isLocalhost) {
    console.log(``);
    console.log(`  ${YELLOW}Note:${RESET} You're using "localhost" — this only works for local testing.`);
    console.log(`  ${DIM}For iPhone access, re-run with your machine's local IP (e.g., 192.168.x.x).${RESET}`);
  }

  console.log(``);

  rl.close();
}

main().catch((err) => {
  console.error(`\n  ${RED}Error:${RESET} ${err.message}\n`);
  rl.close();
  process.exit(1);
});
