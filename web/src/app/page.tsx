export default function Home() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0a0a0a] text-white font-[family-name:var(--font-geist-mono)]">
      <main className="w-full max-w-lg px-8 py-16">
        <div className="text-6xl mb-6">&#x2705;</div>
        <h1 className="text-3xl font-bold mb-3 tracking-tight">
          Access Granted
        </h1>
        <p className="text-zinc-400 text-base mb-8 leading-relaxed">
          Your device certificate was verified successfully. You are
          authenticated via mTLS.
        </p>

        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 mb-6">
          <div className="text-xs text-zinc-500 uppercase tracking-widest mb-3">
            Secret Flag
          </div>
          <code className="text-xl text-green-400 font-bold break-all">
            FLAG&#123;mobile_personal_auth_proof_of_concept&#125;
          </code>
        </div>

        <div className="bg-zinc-900/50 border border-zinc-800/50 rounded-xl p-5">
          <div className="text-xs text-zinc-500 uppercase tracking-widest mb-3">
            How It Works
          </div>
          <ul className="text-sm text-zinc-400 space-y-2">
            <li>
              1. Your iPhone has a client certificate installed via a
              .mobileconfig profile
            </li>
            <li>
              2. Safari presented the certificate during the TLS handshake
            </li>
            <li>
              3. The server verified it was signed by the trusted CA
            </li>
            <li>4. No passwords, no tokens, no login page</li>
          </ul>
        </div>

        <p className="text-zinc-600 text-xs mt-8 text-center">
          mobile-personal-auth &mdash; mTLS proof of concept
        </p>
      </main>
    </div>
  );
}
