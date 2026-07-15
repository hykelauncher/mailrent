import crypto from "node:crypto";

/**
 * Stalwart has no `stalwart-cli` account/domain management subcommands (that
 * was a documentation-vs-reality mismatch). The real management surface is
 * Stalwart's JMAP endpoint (`POST /jmap/`), extended with custom `x:Domain`
 * and `x:Account` methods that the web admin UI itself calls. This was
 * confirmed empirically against a real v0.16.13 server by driving the admin
 * UI through a browser and capturing the exact requests it makes.
 *
 * Key findings baked into this file:
 * - Auth: plain HTTP Basic (`admin-email:password`) works directly on the
 *   JMAP endpoint — no need to run the OAuth2/PKCE dance the web UI uses.
 * - `accountId` in every method call is the *authenticated admin's own*
 *   JMAP account id (discovered via the standard `/.well-known/jmap`
 *   session resource), not the id of the domain/mailbox being operated on.
 * - Domain objects support `isEnabled` directly; Account (mailbox) objects
 *   do not — there is no enable/disable flag on a principal. Suspending a
 *   mailbox is done by expiring its Password credential instead.
 * - Storage quota lives at `quotas.maxDiskQuota` (bytes), not a flat
 *   `quota` field.
 * - JMAP `update` supports dot/slash patch-paths (e.g.
 *   `"credentials/0/expiresAt"`) to touch one nested field without
 *   clobbering sibling fields — used for suspend/resume/password-reset so
 *   we never overwrite unrelated credential metadata.
 * - Destroying a Domain fails with `objectIsLinked` while it still has
 *   DkimSignature objects attached; not needed here since the app only
 *   ever creates/enables/disables mailboxes, never deletes domains.
 */

const JMAP_CAPABILITIES = ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"];
const PASSWORD_CREDENTIAL_KEY = "0";

function adminUrl(): string {
  return process.env.STALWART_ADMIN_URL ?? "http://localhost:8080";
}

function authHeader(): string {
  const user = process.env.STALWART_ADMIN_USER ?? "admin";
  const password = process.env.STALWART_ADMIN_PASSWORD;
  if (!password) {
    throw new Error("STALWART_ADMIN_PASSWORD env var is not set");
  }
  return "Basic " + Buffer.from(`${user}:${password}`).toString("base64");
}

type JmapMethodResult = Record<string, unknown> & {
  notCreated?: Record<string, unknown>;
  notUpdated?: Record<string, unknown>;
  notDestroyed?: Record<string, unknown>;
};

async function jmapCall(method: string, args: Record<string, unknown>): Promise<JmapMethodResult> {
  const url = new URL("/jmap/", adminUrl());
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: authHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({ using: JMAP_CAPABILITIES, methodCalls: [[method, args, "0"]] }),
  });
  if (!res.ok) {
    throw new Error(`Stalwart JMAP request failed (${method}): ${res.status} ${await res.text()}`);
  }
  const json = (await res.json()) as { methodResponses: [string, JmapMethodResult, string][] };
  const [name, result] = json.methodResponses[0];
  if (name === "error") {
    throw new Error(`Stalwart JMAP error calling ${method}: ${JSON.stringify(result)}`);
  }
  return result;
}

let cachedAccountId: string | null = null;

async function resolveAccountId(): Promise<string> {
  if (cachedAccountId) return cachedAccountId;
  const url = new URL("/.well-known/jmap", adminUrl());
  const res = await fetch(url, { headers: { Authorization: authHeader() } });
  if (!res.ok) {
    throw new Error(`Stalwart JMAP session discovery failed: ${res.status} ${await res.text()}`);
  }
  const session = (await res.json()) as { accounts: Record<string, { isPersonal?: boolean }> };
  const [id] = Object.entries(session.accounts).find(([, a]) => a.isPersonal) ?? Object.entries(session.accounts)[0] ?? [];
  if (!id) {
    throw new Error("Stalwart JMAP session has no accounts for the authenticated admin");
  }
  cachedAccountId = id;
  return id;
}

async function resolveDomainId(domainName: string): Promise<string> {
  const accountId = await resolveAccountId();
  const result = await jmapCall("x:Domain/get", { accountId, ids: null, properties: ["id", "name"] });
  const list = result.list as Array<{ id: string; name: string }>;
  const match = list.find((d) => d.name === domainName);
  if (!match) {
    throw new Error(`Domain "${domainName}" was not found in Stalwart`);
  }
  return match.id;
}

export function generateMailboxPassword(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export async function createDomain(name: string): Promise<{ id: string }> {
  const accountId = await resolveAccountId();
  const result = await jmapCall("x:Domain/set", {
    accountId,
    create: {
      "new-0": {
        name,
        isEnabled: true,
        certificateManagement: { "@type": "Manual" },
        dnsManagement: { "@type": "Manual" },
        dkimManagement: {
          "@type": "Automatic",
          algorithms: { Dkim1Ed25519Sha256: true, Dkim1RsaSha256: true },
          deleteAfter: 2592000000,
          retireAfter: 604800000,
          rotateAfter: 7776000000,
          selectorTemplate: "v{version}-{algorithm}-{date-%Y%m%d}",
        },
        subAddressing: { "@type": "Enabled" },
        reportAddressUri: "mailto:postmaster",
      },
    },
  });
  const created = (result.created as Record<string, { id: string }> | undefined)?.["new-0"];
  if (!created) {
    throw new Error(`Failed to create domain "${name}": ${JSON.stringify(result.notCreated)}`);
  }
  return { id: created.id };
}

export async function createMailbox(opts: {
  domain: string;
  localPart: string;
  password: string;
  quotaMB: number;
}): Promise<{ id: string; email: string }> {
  const accountId = await resolveAccountId();
  const domainId = await resolveDomainId(opts.domain);
  const email = `${opts.localPart}@${opts.domain}`;
  const result = await jmapCall("x:Account/set", {
    accountId,
    create: {
      "new-0": {
        "@type": "User",
        name: opts.localPart,
        domainId,
        credentials: { [PASSWORD_CREDENTIAL_KEY]: { "@type": "Password", secret: opts.password } },
        encryptionAtRest: { "@type": "Disabled" },
        locale: "en_US",
        permissions: { "@type": "Inherit" },
        roles: { "@type": "User" },
        quotas: { maxDiskQuota: opts.quotaMB * 1024 * 1024 },
      },
    },
  });
  const created = (result.created as Record<string, { id: string }> | undefined)?.["new-0"];
  if (!created) {
    throw new Error(`Failed to create mailbox "${email}": ${JSON.stringify(result.notCreated)}`);
  }
  return { id: created.id, email };
}

/**
 * Account (mailbox) principals have no `isEnabled` flag in Stalwart's JMAP
 * schema (unlike Domain, which does) — confirmed empirically: it's silently
 * dropped as an invalid property. Suspending/resuming a mailbox is done by
 * expiring (or clearing the expiry of) its Password credential instead,
 * which blocks authentication without touching anything else on the account.
 */
export async function setMailboxEnabled(accountId: string, enabled: boolean): Promise<void> {
  const jmapAccountId = await resolveAccountId();
  const path = `credentials/${PASSWORD_CREDENTIAL_KEY}/expiresAt`;
  const result = await jmapCall("x:Account/set", {
    accountId: jmapAccountId,
    update: { [accountId]: { [path]: enabled ? null : "2000-01-01T00:00:00Z" } },
  });
  if (result.notUpdated && (result.notUpdated as Record<string, unknown>)[accountId]) {
    throw new Error(
      `Failed to ${enabled ? "enable" : "disable"} mailbox ${accountId}: ${JSON.stringify(result.notUpdated)}`
    );
  }
}

export async function resetMailboxPassword(accountId: string, newPassword: string): Promise<void> {
  const jmapAccountId = await resolveAccountId();
  const path = `credentials/${PASSWORD_CREDENTIAL_KEY}/secret`;
  const result = await jmapCall("x:Account/set", {
    accountId: jmapAccountId,
    update: { [accountId]: { [path]: newPassword } },
  });
  if (result.notUpdated && (result.notUpdated as Record<string, unknown>)[accountId]) {
    throw new Error(`Failed to reset password for mailbox ${accountId}: ${JSON.stringify(result.notUpdated)}`);
  }
}

export async function deleteMailbox(accountId: string): Promise<void> {
  const jmapAccountId = await resolveAccountId();
  const result = await jmapCall("x:Account/set", { accountId: jmapAccountId, destroy: [accountId] });
  if (result.notDestroyed && (result.notDestroyed as Record<string, unknown>)[accountId]) {
    throw new Error(`Failed to delete mailbox ${accountId}: ${JSON.stringify(result.notDestroyed)}`);
  }
}
