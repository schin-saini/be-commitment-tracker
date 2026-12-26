
import { getPool } from "../database.js";

export async function registerUser(name, firebase_uid, email) {
  const result = await getPool().query(
    `INSERT INTO users (name, firebase_uid, email)
     VALUES ($1, $2, $3)
     ON CONFLICT (LOWER(email)) DO NOTHING
     RETURNING id`,
    [name, firebase_uid, email.toLowerCase()],
  );

  if (result.rowCount === 1) {
    return { "success": true, "message": "User registered successfully.", "user_id": result.rows[0].id };
  }
  return { "success": false, "message": "User already exists." };
}

export function createAuthController({ register = registerUser } = {}) {
  return {
    async register(req, res) {
      const { name, firebase_uid, email } = req.body ?? {};

      if (
        typeof name !== "string" ||
        typeof firebase_uid !== "string" ||
        typeof email !== "string"
      ) {
        return res.status(400).json({ error: "A name, Firebase UID, and email are required." });
      }

      try {
        const created = await register(name.trim(), firebase_uid, email.trim().toLowerCase());
        return res.status(200).json(created);
      } catch (error) {
        console.error("User registration failed:", error);
        return res.status(500).json({ error: "User registration failed." });
      }
    },
  };
}
