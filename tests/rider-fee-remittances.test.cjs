const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, imports = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("exports", "require", source)(exports, key => imports[key]);
  return exports;
}

function ledger() {
  const entries = [], audit = [];
  let work = Promise.resolve();
  class OwnerError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
  const tx = {
    $queryRaw: async (_, lock) => assert.equal(lock, "rider-fees:r1"),
    user: { findFirst: async ({ where }) => where.id === "r1" && where.role === "RIDER" ? { id: "r1" } : null },
    riderFeeRemittance: {
      findUnique: async ({ where: { riderId_reference: key } }) => entries.find(row => row.riderId === key.riderId && row.reference === key.reference),
      aggregate: async ({ where }) => ({ _sum: { amount: entries.filter(row => row.riderId === where.riderId).reduce((sum, row) => sum + Number(row.amount), 0) } }),
      create: async ({ data }) => {
        const numeric = Number(data.amount);
        const row = { ...data, id: "entry-" + (entries.length + 1), amount: { toString: () => numeric.toFixed(2), negated: () => -numeric, valueOf: () => numeric } };
        entries.push(row);
        return row;
      },
      findFirst: async ({ where }) => {
        const entry = entries.find(row => row.id === where.id && row.riderId === where.riderId && !row.reversesId);
        return entry && { ...entry, reversedBy: entries.find(row => row.reversesId === entry.id) };
      },
    },
    ownerAudit: { create: async ({ data }) => audit.push(data) },
  };
  const route = load("src/app/api/rider-fees/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/db": { db: { $transaction: fn => {
      const result = work.then(() => fn(tx));
      work = result.catch(() => {});
      return result;
    } } },
    "@/lib/owner-http": { OwnerError, ownerRoute: handler => async request => {
      try { return await handler(request, { id: "owner-1", name: "Owner" }); }
      catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 500 }); }
    } },
    "@/lib/payment-policy": load("src/lib/payment-policy.ts"),
    "@/lib/rider-cash-fees": { readCashFeeTotals: async () => ({ feeCents: 1000 }) },
  });
  function call(method, body, query = "") {
    return route[method](new Request("https://superadmin.test/api/rider-fees?riderId=r1" + query, { method, body: JSON.stringify(body) }));
  }
  return { entries, audit, call };
}

test("recording verified remittances is replay safe and cannot exceed the outstanding amount", async () => {
  const app = ledger();
  assert.equal((await app.call("POST", { amount: "4.33", reference: "" })).status, 400);
  const results = await Promise.all([
    app.call("POST", { amount: "6.44", reference: " rcpt-7 " }),
    app.call("POST", { amount: "6.44", reference: "RCPT-7" }),
    app.call("POST", { amount: "5.00", reference: "RCPT-8" }),
  ]);
  assert.deepEqual(results.map(result => result.status), [201, 200, 409]);
  assert.equal((await app.call("POST", { amount: "1.00", reference: "rcpt-7" })).status, 409);
  assert.equal(app.entries.length, 1);
  assert.equal(app.audit.length, 1);
  assert.equal(app.audit[0].details.amount, 6.44);
});

test("reversals restore the balance with an audit record and preserve the original remittance", async () => {
  const app = ledger();
  await app.call("POST", { amount: "9.99", reference: "RCPT-9" });
  const reversal = { action: "reverse", reason: "Duplicate bank receipt" };
  const route = "&entry=entry-1";
  assert.equal((await app.call("PATCH", { ...reversal, reason: "" }, route)).status, 400);
  assert.equal((await app.call("PATCH", reversal, route)).status, 200);
  assert.equal((await app.call("PATCH", reversal, route)).status, 200);
  assert.equal((await app.call("PATCH", reversal, "&entry=entry-2")).status, 404);
  assert.deepEqual(app.entries.map(row => Number(row.amount)), [9.99, -9.99]);
  assert.equal(app.audit.length, 2);
  assert.equal(app.audit[1].action, "RIDER_FEE_REMITTANCE_REVERSED");
  assert.equal((await app.call("POST", { amount: "10.00", reference: "RCPT-10" })).status, 201);
});
