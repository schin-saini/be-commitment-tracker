
import { getPool } from "../database.js";

export async function registerUser(name, firebase_uid, email, database = getPool()) {
  const findUser = () => database.query(
    `SELECT id
     FROM users
     WHERE LOWER(email) = LOWER($1)
     LIMIT 1`,
    [email],
  );

  const existingUser = await findUser();
  if (existingUser.rowCount > 0) {
    return { "success": false, "message": "User already exists.", "user_id": existingUser.rows[0].id };
  }

  const result = await database.query(
    `INSERT INTO users (name, firebase_uid, email)
     VALUES ($1, $2, $3)
     ON CONFLICT (LOWER(email)) DO NOTHING
     RETURNING id`,
    [name, firebase_uid, email.toLowerCase()],
  );

  if (result.rowCount === 1) {
    return { "success": true, "message": "User registered successfully.", "user_id": result.rows[0].id };
  }

  const conflictingUser = await findUser();
  if (conflictingUser.rowCount === 0) {
    throw new Error("Email conflict occurred, but the existing user could not be found.");
  }

  return { "success": false, "message": "User already exists.", "user_id": conflictingUser.rows[0].id };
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
