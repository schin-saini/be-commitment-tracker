import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.js";

const commitments = [];
const payments = [];
const transactions = [];
let failScheduleInsert = false;
let server;
let baseUrl;

const pool = {
  async query(sql, values) {
    if (sql.includes("FROM commitments")) {
      const rows = sql.includes("WHERE id = $1 AND user_id = $2")
        ? commitments.filter(
            (commitment) =>
              commitment.id === values[0] && commitment.user_id === values[1],
          )
        : commitments.filter((commitment) => commitment.user_id === values[0]);
      return { rows, rowCount: rows.length };
    }

    if (sql.includes("UPDATE commitments")) {
      const setClause = sql.match(/SET ([\s\S]*?), updated_at = NOW\(\)/)[1];
      const fields = setClause.split(", ").map((assignment) => assignment.split(" = ")[0]);
      const id = values[values.length - 2];
      const userId = values[values.length - 1];
      const commitment = commitments.find((entry) => entry.id === id && entry.user_id === userId);

      if (!commitment) return { rows: [], rowCount: 0 };
      fields.forEach((field, index) => {
        commitment[field] = values[index];
      });
      return { rows: [commitment], rowCount: 1 };
    }

    throw new Error("Unexpected pool query");
  },

  async connect() {
    let snapshot;
    return {
      async query(sql, values = []) {
        transactions.push(sql);

        if (sql === "BEGIN") {
          snapshot = { commitments: commitments.length, payments: payments.length };
          return { rows: [], rowCount: 0 };
        }
        if (sql === "ROLLBACK") {
          commitments.length = snapshot.commitments;
          payments.length = snapshot.payments;
          return { rows: [], rowCount: 0 };
        }
        if (sql === "COMMIT") return { rows: [], rowCount: 0 };

        if (sql.includes("INSERT INTO commitments")) {
          const [
            user_id,
            category_id,
            title,
            description,
            provider_name,
            type,
            amount,
            loan_amount,
            interest_rate,
            frequency,
            start_date,
            end_date,
            total_installments,
            auto_debit,
            reminder_enabled,
            reminder_days,
          ] = values;
          const commitment = {
            id: commitments.length + 1,
            user_id,
            category_id,
            title,
            description,
            provider_name,
            type,
            amount,
            loan_amount,
            interest_rate,
            frequency,
            start_date,
            end_date,
            total_installments,
            auto_debit,
            reminder_enabled,
            reminder_days,
            status: "ACTIVE",
          };
          commitments.push(commitment);
          return { rows: [commitment], rowCount: 1 };
        }

        if (sql.includes("INSERT INTO payments")) {
          if (failScheduleInsert) {
            throw Object.assign(new Error("Schedule insert failed"), { code: "23514" });
          }
          const [commitment_id, amount, dueDates] = values;
          dueDates.forEach((due_date, index) => {
            payments.push({
              commitment_id,
              installment_number: index + 1,
              due_date,
              amount,
            });
          });
          return { rows: [], rowCount: dueDates.length };
        }

        throw new Error("Unexpected client query");
      },
      release() {},
    };
  },
};

const app = createApp({ commitmentsPool: pool });

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  commitments.length = 0;
  payments.length = 0;
});

test("EMI creation inserts its clamped schedule in the same transaction", async () => {
  const response = await fetch(`${baseUrl}/commitments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      user_id: 1,
      category_id: 2,
      title: "Scooter loan",
      type: "EMI",
      amount: 5359,
      frequency: "MONTHLY",
      start_date: "2027-01-31",
      total_installments: 3,
    }),
  });

  assert.equal(response.status, 201);
  assert.equal((await response.json()).id, 1);
  assert.deepEqual(
    payments.map((payment) => payment.due_date),
    ["2027-01-31", "2027-02-28", "2027-03-31"],
  );
  assert.deepEqual(
    transactions.filter((query) => ["BEGIN", "COMMIT"].includes(query)),
    ["BEGIN", "COMMIT"],
  );
});

test("commitment reads and metadata updates remain scoped to user_id", async () => {
  const listResponse = await fetch(`${baseUrl}/commitments?user_id=1`);
  assert.equal(listResponse.status, 200);
  assert.equal((await listResponse.json()).length, 1);

  const hiddenFromOtherUser = await fetch(`${baseUrl}/commitments/1?user_id=2`);
  assert.equal(hiddenFromOtherUser.status, 404);

  const updateResponse = await fetch(`${baseUrl}/commitments/1?user_id=1`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Scooter loan", status: "PAUSED" }),
  });
  assert.equal(updateResponse.status, 200);
  assert.equal((await updateResponse.json()).status, "PAUSED");

  const scheduleUpdateResponse = await fetch(`${baseUrl}/commitments/1?user_id=1`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amount: 6000 }),
  });
  assert.equal(scheduleUpdateResponse.status, 400);
});

test("open-ended recurring commitments receive a rolling 12-month schedule", async () => {
  const startDate = new Date().toISOString().slice(0, 10);
  const response = await fetch(`${baseUrl}/commitments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      user_id: 1,
      category_id: 2,
      title: "Rent",
      type: "RECURRING",
      amount: 15000,
      frequency: "MONTHLY",
      start_date: startDate,
    }),
  });

  assert.equal(response.status, 201);
  const recurringPayments = payments.slice(3);
  assert.equal(recurringPayments.length, 12);
  assert.equal(recurringPayments[0].due_date, startDate);
});

test("schedule insertion failure rolls back the commitment", async () => {
  failScheduleInsert = true;
  const countBefore = commitments.length;
  const response = await fetch(`${baseUrl}/commitments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      user_id: 1,
      category_id: 2,
      title: "Failed schedule",
      type: "EMI",
      amount: 100,
      frequency: "MONTHLY",
      start_date: "2027-01-01",
      total_installments: 2,
    }),
  });
  failScheduleInsert = false;

  assert.equal(response.status, 400);
  assert.equal(commitments.length, countBefore);
  assert.equal(transactions.at(-1), "ROLLBACK");
});
