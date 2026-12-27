import { getPool } from "../database.js";

function parsePositiveInteger(value) {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseMonth(value) {
  if (value === undefined) return null;
  if (typeof value !== "string") return undefined;

  const match = /^(0[1-9]|1[0-2])-(\d{4})$/.exec(value);
  if (!match) return undefined;

  const [, month, year] = match;
  if (Number(year) === 0) return undefined;

  const nextMonth = Number(month) === 12 ? 1 : Number(month) + 1;
  const nextYear = Number(month) === 12 ? Number(year) + 1 : Number(year);
  return {
    start: `${year}-${month}-01`,
    end: `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01`,
  };
}

export function createDashboardController({
  query = (...args) => getPool().query(...args),
} = {}) {
  return {
    async get(req, res) {
      const userId = parsePositiveInteger(req.query.user_id);
      const month = parseMonth(req.query.month);
      if (!userId) {
        return res.status(400).json({ error: "A valid user_id is required." });
      }
      if (month === undefined) {
        return res.status(400).json({ error: "month must be a valid month in MM-YYYY format." });
      }

      try {
        const result = await query(
          `WITH active_commitments AS (
             SELECT id, type
             FROM commitments
             WHERE user_id = $1 AND status = 'ACTIVE'
           ),
           requested_month AS (
             SELECT
               COALESCE($2::date, date_trunc('month', CURRENT_DATE)::date) AS start_date,
               COALESCE(
                 $3::date,
                 (date_trunc('month', CURRENT_DATE) + INTERVAL '1 month')::date
               ) AS end_date
           ),
           monthly_summary AS (
             SELECT
               COALESCE(
                 SUM(payments.amount) FILTER (
                   WHERE payments.due_date >= requested_month.start_date
                     AND payments.due_date < requested_month.end_date
                     AND payments.status NOT IN ('SKIPPED', 'CANCELLED')
                 ),
                 0
               ) AS total_commitment_amount,
               COALESCE(
                 SUM(payments.paid_amount) FILTER (
                   WHERE payments.due_date >= requested_month.start_date
                     AND payments.due_date < requested_month.end_date
                     AND payments.status NOT IN ('SKIPPED', 'CANCELLED')
                 ),
                 0
               ) AS paid_amount,
               COALESCE(
                 SUM(payments.amount - payments.paid_amount) FILTER (
                   WHERE payments.due_date >= requested_month.start_date
                     AND payments.due_date < requested_month.end_date
                     AND payments.status IN ('PENDING', 'PARTIALLY_PAID')
                 ),
                 0
               ) AS pending_amount,
               COALESCE(
                 SUM(payments.amount - payments.paid_amount) FILTER (
                   WHERE payments.due_date >= requested_month.start_date
                     AND payments.due_date < requested_month.end_date
                     AND payments.due_date < CURRENT_DATE
                     AND payments.status IN ('PENDING', 'PARTIALLY_PAID')
                 ),
                 0
               ) AS overdue_amount,
               (
                 SELECT COUNT(*)::integer
                 FROM active_commitments
                 WHERE type = 'EMI'
               ) AS active_emis_count,
               (
                 SELECT COUNT(*)::integer
                 FROM active_commitments
                 WHERE type = 'RECURRING'
               ) AS recurring_count,
               COUNT(*) FILTER (
                 WHERE payments.due_date >= GREATEST(requested_month.start_date, CURRENT_DATE)
                   AND payments.due_date < requested_month.end_date
                   AND payments.status IN ('PENDING', 'PARTIALLY_PAID')
               )::integer AS upcoming_count,
               (
                 SELECT COUNT(*)::integer
                 FROM commitments
                 WHERE user_id = $1 AND status = 'COMPLETED'
               ) AS completed_count
             FROM active_commitments
             CROSS JOIN requested_month
             LEFT JOIN payments ON payments.commitment_id = active_commitments.id
           )
           SELECT
             total_commitment_amount::double precision AS total_commitment_amount,
             paid_amount::double precision AS paid_amount,
             pending_amount::double precision AS pending_amount,
             overdue_amount::double precision AS overdue_amount,
             CASE
               WHEN total_commitment_amount = 0 THEN 0::double precision
               ELSE ROUND(paid_amount * 100 / total_commitment_amount, 2)::double precision
             END AS paid_percentage,
             active_emis_count,
             recurring_count,
             upcoming_count,
             completed_count
           FROM monthly_summary`,
          [userId, month?.start ?? null, month?.end ?? null],
        );
        return res.status(200).json(result.rows[0]);
      } catch (error) {
        console.error("Dashboard request failed:", error);
        return res.status(500).json({ error: "Dashboard request failed." });
      }
    },
  };
}
