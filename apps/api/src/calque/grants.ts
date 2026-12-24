import { readFileSync } from "node:fs";
import { loadSigningKey, mintSubjectRevocation } from "@calque/grant";

const keyFile = process.env.CALQUE_GRANT_KEY_FILE;
export const key = keyFile ? loadSigningKey(readFileSync(keyFile)) : undefined;

export const signed = () => {
  const now = Math.floor(Date.now() / 1000);
  return {
    keyId: process.env.CALQUE_GRANT_KEY_ID ?? "pilot-1",
    audience: process.env.CALQUE_GRANT_AUDIENCE ?? "kaneo.local",
    issuedAtUnixSeconds: now,
  };
};

/**
 * Ends every grant this member holds, once their access changed in the
 * database. Their boards then ask for a new grant, which reads it again.
 */
export async function revokeGrants(userId: string) {
  if (!key) return;
  const claims = signed();
  const order = mintSubjectRevocation(
    {
      ...claims,
      subject: userId,
      expiresAtUnixSeconds: claims.issuedAtUnixSeconds + 60,
    },
    key,
  );
  const url = `${process.env.CALQUE_URL ?? "http://127.0.0.1:8797"}/v1/authorization/revocations`;
  // The same order again revokes nothing more, so a lost answer is asked again.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ order }),
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt));
  }
  console.error("Calque did not revoke the grants of", userId);
}
