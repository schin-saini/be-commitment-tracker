import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.js";

const payments = [
  {
    id: 8,
    commitment_id: 3,
    installment_number: 1,
    due_date: "2027-01-31",
    amount: "5300.00",
    paid_amount: "0.00",
    status: "PENDING",
    commitment_title: "Jupiter EMI",
    commitment_type: "EMI",
  },
];
let requestedSql;
let requestedValues;
let server;
let baseUrl;

const app = createApp({
  async paymentsQuery(sql, values) {
    requestedSql = sql;
    requestedValues = values;
    return { rows: payments, rowCount: payments.length };
  },
});

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("GET /payments returns due and historical payments scoped to a user", async () => {
  const response = await fetch(`${baseUrl}/payments?user_id=2`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), payments);
  assert.match(requestedSql, /JOIN commitments ON commitments\.id = payments\.commitment_id/);
  assert.match(requestedSql, /WHERE commitments\.user_id = \$1/);
  assert.deepEqual(requestedValues, [2]);
});

test("GET /payments requires a positive integer user_id", async () => {
  requestedSql = undefined;
  const response = await fetch(`${baseUrl}/payments?user_id=not-an-id`);

  assert.equal(response.status, 400);
  assert.equal(requestedSql, undefined);
});
