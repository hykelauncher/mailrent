import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatCents } from "@/lib/pricing";

async function createPlanAction(formData: FormData) {
  "use server";
  await requireAdmin();
  await db.plan.create({
    data: {
      name: String(formData.get("name")),
      domainType: String(formData.get("domainType")) as "DISPOSABLE" | "PROFESSIONAL",
      durationDays: Number(formData.get("durationDays")),
      priceCents: Math.round(Number(formData.get("price")) * 100),
      quotaMB: Number(formData.get("quotaMB")),
      domainId: String(formData.get("domainId") || "") || null,
    },
  });
  revalidatePath("/admin/plans");
}

async function togglePlanAction(formData: FormData) {
  "use server";
  await requireAdmin();
  const id = String(formData.get("id"));
  const plan = await db.plan.findUniqueOrThrow({ where: { id } });
  await db.plan.update({ where: { id }, data: { isActive: !plan.isActive } });
  revalidatePath("/admin/plans");
}

export default async function AdminPlansPage() {
  const admin = await requireAdmin().catch(() => null);
  if (!admin) redirect("/login");

  const [plans, domains] = await Promise.all([
    db.plan.findMany({ orderBy: { createdAt: "desc" }, include: { domain: true } }),
    db.domain.findMany({ orderBy: { name: "asc" } }),
  ]);

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Plans</h1>

      <form action={createPlanAction} className="card grid gap-3 p-5 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Name</label>
          <input name="name" required placeholder="1 Month" className="w-full rounded border border-[var(--border)] bg-transparent px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Applies to</label>
          <select name="domainType" className="w-full rounded border border-[var(--border)] bg-transparent px-3 py-2">
            <option value="DISPOSABLE">Disposable</option>
            <option value="PROFESSIONAL">Professional</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Specific domain (optional)</label>
          <select name="domainId" className="w-full rounded border border-[var(--border)] bg-transparent px-3 py-2">
            <option value="">Any domain of this type</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Duration (days)</label>
          <input name="durationDays" type="number" required min={1} defaultValue={30} className="w-full rounded border border-[var(--border)] bg-transparent px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Price (USD)</label>
          <input name="price" type="number" required min={0} step="0.01" defaultValue={5} className="w-full rounded border border-[var(--border)] bg-transparent px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-sm text-[var(--muted)]">Quota (MB)</label>
          <input name="quotaMB" type="number" required min={1} defaultValue={1024} className="w-full rounded border border-[var(--border)] bg-transparent px-3 py-2" />
        </div>
        <button type="submit" className="rounded bg-[var(--accent)] px-4 py-2 font-medium text-white sm:col-span-2">
          Add plan
        </button>
      </form>

      <div className="space-y-2">
        {plans.map((p) => (
          <div key={p.id} className="card flex items-center justify-between p-4">
            <div>
              <span className="font-medium">{p.name}</span>
              <span className="ml-2 text-xs text-[var(--muted)]">
                {p.domainType} &middot; {p.domain?.name ?? "any domain"} &middot; {p.durationDays}d &middot; {formatCents(p.priceCents, p.currency)}
              </span>
            </div>
            <form action={togglePlanAction}>
              <input type="hidden" name="id" value={p.id} />
              <button
                type="submit"
                className={`rounded px-3 py-1 text-sm ${p.isActive ? "bg-green-900/50 text-green-300" : "bg-neutral-800 text-neutral-400"}`}
              >
                {p.isActive ? "Active" : "Inactive"}
              </button>
            </form>
          </div>
        ))}
      </div>
    </div>
  );
}
