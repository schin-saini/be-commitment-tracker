import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { createDashboardController } from "../src/controllers/dashboardController.js";

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("dashboard returns the aggregated summary for a valid user", async () => {
  const summary = {
    total_commitment_amount: 24057,
    paid_amount: 5359,
    pending_amount: 18698,
    overdue_amount: 999,
    paid_percentage: 22.28,
    active_emis_count: 1,
    recurring_count: 4,
    upcoming_count: 4,
    completed_count: 2,
  };
  let queryArgs;
  const controller = createDashboardController({
    async query(...args) {
      queryArgs = args;
      return { rows: [summary] };
    },
  });
  const res = createResponse();

  await controller.get({ query: { user_id: "7", month: "07-2026" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, summary);
  assert.deepEqual(queryArgs[1], [7, "2026-07-01", "2026-08-01"]);
  assert.match(queryArgs[0], /requested_month/);
  assert.match(queryArgs[0], /ROUND\(paid_amount \* 100 \/ total_commitment_amount, 2\)/);
  assert.match(queryArgs[0], /payments\.status IN \('PENDING', 'PARTIALLY_PAID'\)/);
});

test("dashboard rejects invalid user IDs without querying", async () => {
  let queried = false;
  const controller = createDashboardController({
    async query() {
      queried = true;
      return { rows: [] };
    },
  });
  const res = createResponse();

  await controller.get({ query: { user_id: "0" } }, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: "A valid user_id is required." });
  assert.equal(queried, false);
});

test("dashboard defaults to the current month when month is empty or invalid", async () => {
  const queryArgs = [];
  const controller = createDashboardController({
    async query(...args) {
      queryArgs.push(args);
      return { rows: [{}] };
    },
  });

  for (const month of ["", "13-2026", "not-a-month", "01-0000"]) {
    const res = createResponse();
    await controller.get({ query: { user_id: "7", month } }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(queryArgs.at(-1)[1], [7, null, null]);
  }
  assert.equal(queryArgs.length, 4);
});

test("dashboard defaults to the current month when month is omitted", async () => {
  let queryArgs;
  const controller = createDashboardController({
    async query(...args) {
      queryArgs = args;
      return { rows: [{}] };
    },
  });
  const res = createResponse();

  await controller.get({ query: { user_id: "7" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(queryArgs[1], [7, null, null]);
  assert.match(queryArgs[0], /date_trunc\('month', CURRENT_DATE\)/);
});

test("GET /dashboard is mounted and returns all required fields", async () => {
  const summary = {
    total_commitment_amount: 0,
    paid_amount: 0,
    pending_amount: 0,
    overdue_amount: 0,
    paid_percentage: 0,
    active_emis_count: 0,
    recurring_count: 0,
    upcoming_count: 0,
    completed_count: 0,
  };
  const app = createApp({
    async dashboardQuery() {
      return { rows: [summary] };
    },
  });
  const server = app.listen(0);

  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const response = await fetch(
      `http://localhost:${server.address().port}/dashboard?user_id=1&month=07-2026`,
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), summary);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
