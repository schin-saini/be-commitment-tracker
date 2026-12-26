import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.js";

const categoryId = 2;
const categories = [];
let server;
let baseUrl;

const app = createApp({
  async categoriesQuery(sql, values = []) {
    if (sql.includes("INSERT INTO categories")) {
      const category = { id: categoryId, name: values[0] };
      categories.push(category);
      return { rows: [category], rowCount: 1 };
    }

    if (sql.includes("SELECT id, name")) {
      const found = sql.includes("WHERE id = $1")
        ? categories.filter((category) => category.id === Number(values[0]))
        : categories;
      return { rows: found, rowCount: found.length };
    }

    if (sql.includes("UPDATE categories")) {
      const category = categories.find((entry) => entry.id === Number(values[1]));
      if (category) category.name = values[0];
      return { rows: category ? [category] : [], rowCount: category ? 1 : 0 };
    }

    if (sql.includes("DELETE FROM categories")) {
      const index = categories.findIndex((entry) => entry.id === Number(values[0]));
      if (index === -1) return { rows: [], rowCount: 0 };
      const [removed] = categories.splice(index, 1);
      return { rows: [{ id: removed.id }], rowCount: 1 };
    }

    throw new Error("Unexpected category query");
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
  categories.length = 0;
});

test("category CRUD endpoints work without user_id", async () => {
  const createResponse = await fetch(`${baseUrl}/categories`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "  Housing  " }),
  });
  assert.equal(createResponse.status, 201);
  assert.deepEqual(await createResponse.json(), { id: categoryId, name: "Housing" });

  const listResponse = await fetch(`${baseUrl}/categories`);
  assert.equal(listResponse.status, 200);
  assert.deepEqual(await listResponse.json(), [{ id: categoryId, name: "Housing" }]);

  const getResponse = await fetch(`${baseUrl}/categories/${categoryId}`);
  assert.equal(getResponse.status, 200);

  const updateResponse = await fetch(`${baseUrl}/categories/${categoryId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Home" }),
  });
  assert.equal(updateResponse.status, 200);
  assert.equal((await updateResponse.json()).name, "Home");

  const deleteResponse = await fetch(`${baseUrl}/categories/${categoryId}`, {
    method: "DELETE",
  });
  assert.equal(deleteResponse.status, 204);
});

test("category endpoints reject malformed IDs and blank names", async () => {
  const getResponse = await fetch(`${baseUrl}/categories/not-an-id`);
  assert.equal(getResponse.status, 400);

  const createResponse = await fetch(`${baseUrl}/categories`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "  " }),
  });
  assert.equal(createResponse.status, 400);
});
