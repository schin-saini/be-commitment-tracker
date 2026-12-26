import { getPool } from "../database.js";

function parsePositiveInteger(value) {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function createPaymentsController({
  query = (...args) => getPool().query(...args),
} = {}) {
  return {
    async list(req, res) {
      const userId = parsePositiveInteger(req.query.user_id);
      if (!userId) {
        return res.status(400).json({ error: "A valid user_id is required." });
      }

      try {
        const result = await query(
          `SELECT payments.*, commitments.title AS commitment_title,
                  commitments.type AS commitment_type
           FROM payments
           JOIN commitments ON commitments.id = payments.commitment_id
           WHERE commitments.user_id = $1
           ORDER BY payments.due_date, payments.id`,
          [userId],
        );
        return res.status(200).json(result.rows);
      } catch (error) {
        console.error("Payment request failed:", error);
        return res.status(500).json({ error: "Payment request failed." });
      }
    },
  };
}
