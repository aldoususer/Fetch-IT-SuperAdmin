import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireStaffPage } from "@/lib/staff-access";
import { ROLE_LABELS, STAFF_ROLES } from "@/lib/staff-policy";

const pageSize = 20;
const staffPath = "/dashboard/staff";

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaffPage("operations");
  const query = await searchParams;
  const cs = query.view === "cs";
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const where: Prisma.UserWhereInput = {
    role: { in: cs ? ["SUPPORT", "ADMIN"] : [...STAFF_ROLES] },
    ...(cs ? { isBanned: false } : {}),
    ...(q ? { OR: [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
    ] } : {}),
  };
  const total = await db.user.count({ where });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const requested = Number(query.page);
  const page = Math.min(pages, Number.isSafeInteger(requested) && requested > 0 ? requested : 1);
  const people = await db.user.findMany({
    where, select: { id: true, name: true, email: true, role: true, isBanned: true },
    orderBy: [{ name: "asc" }, { id: "asc" }], take: pageSize, skip: (page - 1) * pageSize,
  });
  const ids = people.map(person => person.id);
  const [tickets, cases] = await Promise.all([
    ids.length ? db.supportTicket.groupBy({
      by: ["assignedAdminId", "status"],
      where: { assignedAdminId: { in: ids }, ...(!cs ? { status: { not: "RESOLVED" } } : {}) },
      _count: { _all: true },
    }) : [],
    ids.length && !cs ? db.workflowCase.groupBy({
      by: ["assignedToId"], where: { assignedToId: { in: ids }, status: { not: "RESOLVED" } }, _count: { _all: true },
    }) : [],
  ]);
  const open = new Map<string, number>();
  const resolved = new Map<string, number>();
  for (const row of tickets) {
    if (!row.assignedAdminId) continue;
    const counts = row.status === "RESOLVED" ? resolved : open;
    counts.set(row.assignedAdminId, (counts.get(row.assignedAdminId) ?? 0) + row._count._all);
  }
  for (const row of cases) {
    if (row.assignedToId) open.set(row.assignedToId, (open.get(row.assignedToId) ?? 0) + row._count._all);
  }
  const viewPath = cs ? staffPath + "?view=cs" : staffPath;
  const href = (next: number) => staffPath + "?" + new URLSearchParams({ ...(cs ? { view: "cs" } : {}), q, page: String(next) });

  return <div>
    <div className="page-heading">
      <div><h1>{cs ? "CS staff" : "Staff & permissions"}</h1>
        <p>{cs ? "Review support requests assigned to support agents and Admin." : "Find a person, review their work, or manage their access."}</p>
      </div>
      {!cs && <Link className="btn btn-primary" href="/dashboard/staff/new">Add staff member</Link>}
    </div>
    <nav className="staff-actions" aria-label="Staff views">
      <Link className={cs ? "btn" : "btn btn-primary"} href={staffPath} aria-current={!cs ? "page" : undefined}>All staff</Link>
      <Link className={cs ? "btn btn-primary" : "btn"} href={staffPath + "?view=cs"} aria-current={cs ? "page" : undefined}>CS staff</Link>
    </nav>
    <form key={viewPath + q} className="card filters">
      {cs && <input type="hidden" name="view" value="cs" />}
      <label>Search staff<input className="input" name="q" defaultValue={q} maxLength={100} placeholder="Name or email" /></label>
      <button className="btn">Search</button>{q && <Link className="btn" href={viewPath}>Clear search</Link>}
    </form>
    <div className="card table-card">
      <table className="responsive-table">
        <thead><tr><th>Name</th><th>Role</th><th>Account status</th><th>{cs ? "Open requests" : "Open work"}</th>
          {cs && <th>Resolved requests</th>}<th>{cs ? "Support queue" : "Details"}</th></tr></thead>
        <tbody>{people.map(person => <tr key={person.id}>
          <td data-label="Name"><strong>{person.name}</strong><br /><small>{person.email}</small></td>
          <td data-label="Role">{ROLE_LABELS[person.role]}</td>
          <td data-label="Account status"><span className={`badge ${person.isBanned ? "badge-red" : "badge-green"}`}>{person.isBanned ? "Disabled" : "Active"}</span></td>
          <td data-label={cs ? "Open requests" : "Open work"}>{open.get(person.id) ?? 0}</td>
          {cs && <td data-label="Resolved requests">{resolved.get(person.id) ?? 0}</td>}
          <td data-label={cs ? "Support queue" : "Details"}>{cs
            ? <Link className="btn" href={`/dashboard/support?status=ACTIVE&assigned=${encodeURIComponent(person.id)}`}>Support requests<span className="sr-only"> for {person.name}</span></Link>
            : <Link className="btn" href={`/dashboard/staff/${encodeURIComponent(person.id)}`}>View details<span className="sr-only"> for {person.name}</span></Link>}
          </td>
        </tr>)}</tbody>
      </table>
      {!people.length && <p className="empty-state">No staff match your search.</p>}
    </div>
    <nav className="pagination" aria-label="Staff pages"><span>{total} staff · Page {page} of {pages}</span>
      {page > 1 && <Link className="btn" href={href(page - 1)}>Previous</Link>}
      {page < pages && <Link className="btn" href={href(page + 1)}>Next</Link>}
    </nav>
  </div>;
}
