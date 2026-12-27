import assert from "node:assert/strict";
import { test } from "node:test";
import { registerUser } from "../src/controllers/authController.js";

test("duplicate registration returns the existing user's ID without inserting", async () => {
  const queries = [];
  const database = {
    async query(sql, values) {
      queries.push({ sql, values });
      return { rowCount: 1, rows: [{ id: "existing-user-id" }] };
    },
  };

  const result = await registerUser("Name", "firebase-uid", "user@example.com", database);

  assert.deepEqual(result, {
    success: false,
    message: "User already exists.",
    user_id: "existing-user-id",
  });
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /SELECT id/);
});

test("registration inserts a user when the email is not found", async () => {
  const queries = [];
  const database = {
    async query(sql, values) {
      queries.push({ sql, values });
      return queries.length === 1
        ? { rowCount: 0, rows: [] }
        : { rowCount: 1, rows: [{ id: "new-user-id" }] };
    },
  };

  const result = await registerUser("Name", "firebase-uid", "user@example.com", database);

  assert.deepEqual(result, {
    success: true,
    message: "User registered successfully.",
    user_id: "new-user-id",
  });
  assert.equal(queries.length, 2);
  assert.match(queries[1].sql, /INSERT INTO users/);
  assert.deepEqual(queries[1].values, ["Name", "firebase-uid", "user@example.com"]);
});

test("duplicate registration reports an error if the existing user cannot be found", async () => {
  let queryCount = 0;
  const database = {
    async query(sql) {
      queryCount += 1;
      if (queryCount === 1) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes("INSERT INTO users")) {
        return { rowCount: 0, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  await assert.rejects(
    registerUser("Name", "firebase-uid", "user@example.com", database),
    /existing user could not be found/,
  );
  assert.equal(queryCount, 3);
});
