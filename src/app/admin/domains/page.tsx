import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { createDomain as stalwartCreateDomain } from "@/lib/stalwart";

async function createDomainAction(formData: FormData) {
  "use server";
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim().toLowerCase();
  const type = String(formData.get("type") ?? "DISPOSABLE") as "DISPOSABLE" | "PROFESSIONAL";
  if (!name) return;

  await stalwartCreateDomain(name);
  await db.domain.create({ data: { name, type } });
  revalidatePath("/admin/domains");
}

async function toggleDomainAction(formData: FormData) {
  "use server";
  await requireAdmin();
  const id = String(formData.get("id"));
  const domain = await db.domain.findUniqueOrThrow({ where: { id } });
  await db.domain.update({ where: { id }, data: { isEnabled: !domain.isEnabled } });
  revalidatePath("/admin/domains");
}

export default async function AdminDomainsPage() {
  const admin = await requireAdmin().catch(() => null);
  if (!admin) redirect("/login");

  const domains = await db.domain.findMany({ orderBy: { createdAt: "desc" } });

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Domains</h1>

      <form action={createDomainAction} className="card flex flex-wrap items-end gap-3 p-5">
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Domain name</label>
          <input name="name" required placeholder="example.com" className="rounded border border-[var(--border)] bg-transparent px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Type</label>
          <select name="type" className="rounded border border-[var(--border)] bg-transparent px-3 py-2">
            <option value="DISPOSABLE">Disposable</option>
            <option value="PROFESSIONAL">Professional</option>
          </select>
        </div>
        <button type="submit" className="rounded bg-[var(--accent)] px-4 py-2 font-medium text-white">
          Add domain
        </button>
      </form>
      <p className="text-xs text-[var(--muted)]">
        Adding a domain here provisions it on the mail server immediately. You still need to point the domain&apos;s
        MX/SPF/DKIM/DMARC DNS records at this server — see README.
      </p>

      <div className="space-y-2">
        {domains.map((d) => (
          <div key={d.id} className="card flex items-center justify-between p-4">
            <div>
              <span className="font-mono">{d.name}</span>
              <span className="ml-2 text-xs text-[var(--muted)]">{d.type}</span>
            </div>
            <form action={toggleDomainAction}>
              <input type="hidden" name="id" value={d.id} />
              <button
                type="submit"
                className={`rounded px-3 py-1 text-sm ${d.isEnabled ? "bg-green-900/50 text-green-300" : "bg-neutral-800 text-neutral-400"}`}
              >
                {d.isEnabled ? "Enabled" : "Disabled"}
              </button>
            </form>
          </div>
        ))}
      </div>
    </div>
  );
}
