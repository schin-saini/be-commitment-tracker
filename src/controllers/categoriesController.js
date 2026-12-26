import { getPool } from "../database.js";

export function createCategoriesController({
  query = (...args) => getPool().query(...args),
} = {}) {
  function validId(value) {
    const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return Number.isSafeInteger(parsed) && parsed > 0;
  }

  function validName(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function handleDatabaseError(res, error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "A category with this name already exists." });
    }

    console.error("Category request failed:", error);
    return res.status(500).json({ error: "Category request failed." });
  }

  return {
    async list(_req, res) {
      try {
        const result = await query(
          `SELECT id, name
           FROM categories
           ORDER BY name, id`,
        );
        return res.status(200).json(result.rows);
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },

    async get(req, res) {
      const { id } = req.params;
      if (!validId(id)) {
        return res.status(400).json({ error: "A valid category ID is required." });
      }

      try {
        const result = await query(
          `SELECT id, name
           FROM categories
           WHERE id = $1`,
          [id],
        );
        if (result.rowCount === 0) {
          return res.status(404).json({ error: "Category not found." });
        }
        return res.status(200).json(result.rows[0]);
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },

    async create(req, res) {
      const { name } = req.body ?? {};
      if (!validName(name)) {
        return res.status(400).json({ error: "A non-empty name is required." });
      }

      try {
        const result = await query(
          `INSERT INTO categories (name)
           VALUES ($1)
           RETURNING id, name`,
          [name.trim()],
        );
        return res.status(201).json(result.rows[0]);
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },

    async update(req, res) {
      const { id } = req.params;
      const { name } = req.body ?? {};
      if (!validId(id) || !validName(name)) {
        return res.status(400).json({ error: "A valid category ID and non-empty name are required." });
      }

      try {
        const result = await query(
          `UPDATE categories
           SET name = $1
           WHERE id = $2
           RETURNING id, name`,
          [name.trim(), id],
        );
        if (result.rowCount === 0) {
          return res.status(404).json({ error: "Category not found." });
        }
        return res.status(200).json(result.rows[0]);
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },

    async remove(req, res) {
      const { id } = req.params;
      if (!validId(id)) {
        return res.status(400).json({ error: "A valid category ID is required." });
      }

      try {
        const result = await query(
          `DELETE FROM categories
           WHERE id = $1
           RETURNING id`,
          [id],
        );
        if (result.rowCount === 0) {
          return res.status(404).json({ error: "Category not found." });
        }
        return res.status(204).end();
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },
  };
}
