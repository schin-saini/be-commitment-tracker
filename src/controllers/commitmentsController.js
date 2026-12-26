import { getPool } from "../database.js";

const commitmentTypes = new Set(["EMI", "RECURRING"]);
const frequencies = new Set(["WEEKLY", "MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"]);
const statuses = new Set(["ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"]);
const maxSchedulePayments = 10000;
const monthSteps = {
  MONTHLY: 1,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};
const editableFields = new Set([
  "category_id",
  "title",
  "description",
  "provider_name",
  "auto_debit",
  "reminder_enabled",
  "reminder_days",
  "status",
]);
const scheduleFields = new Set([
  "type",
  "amount",
  "loan_amount",
  "interest_rate",
  "frequency",
  "start_date",
  "end_date",
  "total_installments",
]);

function parsePositiveInteger(value) {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseNonNegativeInteger(value) {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseAmount(value, allowZero = false) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;

  const amount = Number(value);
  if (!Number.isFinite(amount) || (allowZero ? amount < 0 : amount <= 0)) return null;
  return String(value).trim();
}

function parseDate(value, allowNull = false) {
  if (allowNull && (value === undefined || value === null)) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;

  const [year, month, day] = value.split("-").map(Number);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1];

  if (!daysInMonth || day < 1 || day > daysInMonth) return undefined;
  return value;
}

function formatDate(year, month, day) {
  if (year < 1 || year > 9999) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addMonths(dateString, monthsToAdd) {
  const [year, month, day] = dateString.split("-").map(Number);
  const absoluteMonth = year * 12 + month - 1 + monthsToAdd;
  const targetYear = Math.floor(absoluteMonth / 12);
  const targetMonth = (absoluteMonth % 12) + 1;
  const leapYear = targetYear % 4 === 0 && (targetYear % 100 !== 0 || targetYear % 400 === 0);
  const monthLengths = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  return formatDate(targetYear, targetMonth, Math.min(day, monthLengths[targetMonth - 1]));
}

function addWeeks(dateString, weeksToAdd) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day + weeksToAdd * 7);
  return formatDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function dateTimestamp(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime();
}

function occurrenceDate(startDate, frequency, occurrence) {
  if (frequency === "WEEKLY") return addWeeks(startDate, occurrence);
  return addMonths(startDate, monthSteps[frequency] * occurrence);
}

function firstOccurrenceOnOrAfter(startDate, targetDate, frequency) {
  if (startDate >= targetDate) return 0;

  if (frequency === "WEEKLY") {
    const daysUntilTarget = Math.ceil(
      (dateTimestamp(targetDate) - dateTimestamp(startDate)) / 86400000,
    );
    return Math.ceil(daysUntilTarget / 7);
  }

  const [startYear, startMonth] = startDate.split("-").map(Number);
  const [targetYear, targetMonth] = targetDate.split("-").map(Number);
  const monthsUntilTarget = (targetYear - startYear) * 12 + targetMonth - startMonth;
  let occurrence = Math.floor(monthsUntilTarget / monthSteps[frequency]);
  if (occurrenceDate(startDate, frequency, occurrence) < targetDate) occurrence += 1;
  return occurrence;
}

function generateSchedule(commitment) {
  const { type, frequency, start_date: startDate, end_date: endDate } = commitment;
  const count = commitment.total_installments;
  const dueDates = [];

  if (count !== null) {
    if (count > maxSchedulePayments) {
      return { error: `A schedule cannot exceed ${maxSchedulePayments} payments.` };
    }

    for (let occurrence = 0; occurrence < count; occurrence += 1) {
      const dueDate = occurrenceDate(startDate, frequency, occurrence);
      if (!dueDate) return { error: "The generated schedule exceeds the supported date range." };
      if (endDate && dueDate > endDate) {
        return { error: "end_date is earlier than the final scheduled payment." };
      }
      dueDates.push(dueDate);
    }
    return { dueDates };
  }

  if (type === "EMI") {
    return { error: "EMI commitments require total_installments." };
  }

  const today = new Date().toISOString().slice(0, 10);
  const windowStart = startDate > today ? startDate : today;
  const horizon = endDate ?? addMonths(windowStart, 12);
  if (!horizon) return { error: "The generated schedule exceeds the supported date range." };
  const firstOccurrence = endDate
    ? 0
    : firstOccurrenceOnOrAfter(startDate, windowStart, frequency);

  for (let occurrence = firstOccurrence; ; occurrence += 1) {
    const dueDate = occurrenceDate(startDate, frequency, occurrence);
    if (!dueDate) return { error: "The generated schedule exceeds the supported date range." };
    if (endDate ? dueDate > horizon : dueDate >= horizon) break;
    if (dueDates.length >= maxSchedulePayments) {
      return { error: `A schedule cannot exceed ${maxSchedulePayments} payments.` };
    }
    dueDates.push(dueDate);
  }

  return { dueDates };
}

function normalizeCreateBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }

  const userId = parsePositiveInteger(body.user_id);
  const categoryId = parsePositiveInteger(body.category_id);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const type = typeof body.type === "string" ? body.type.trim().toUpperCase() : "";
  const frequency =
    typeof body.frequency === "string" ? body.frequency.trim().toUpperCase() : "";
  const amount = parseAmount(body.amount);
  const startDate = parseDate(body.start_date);
  const endDate = parseDate(body.end_date, true);
  const totalInstallments =
    body.total_installments === undefined || body.total_installments === null
      ? null
      : parsePositiveInteger(body.total_installments);
  const loanAmount =
    body.loan_amount === undefined || body.loan_amount === null
      ? null
      : parseAmount(body.loan_amount);
  const interestRate =
    body.interest_rate === undefined || body.interest_rate === null
      ? null
      : parseAmount(body.interest_rate, true);
  const description =
    body.description === undefined || body.description === null
      ? null
      : typeof body.description === "string"
        ? body.description.trim() || null
        : undefined;
  const providerName =
    body.provider_name === undefined || body.provider_name === null
      ? null
      : typeof body.provider_name === "string"
        ? body.provider_name.trim() || null
        : undefined;
  const autoDebit = body.auto_debit === undefined ? false : body.auto_debit;
  const reminderEnabled =
    body.reminder_enabled === undefined ? true : body.reminder_enabled;
  const reminderDays =
    body.reminder_days === undefined ? 3 : parseNonNegativeInteger(body.reminder_days);

  if (!userId || !categoryId || !title) {
    return { error: "Valid user_id, category_id, and non-empty title are required." };
  }
  if (!commitmentTypes.has(type) || !frequencies.has(frequency) || !amount || !startDate) {
    return { error: "Valid type, frequency, positive amount, and start_date are required." };
  }
  if (endDate === undefined || (endDate && endDate < startDate)) {
    return { error: "end_date must be a valid date on or after start_date." };
  }
  if (
    (body.total_installments !== undefined &&
      body.total_installments !== null &&
      totalInstallments === null) ||
    (type === "EMI" && totalInstallments === null)
  ) {
    return { error: "EMI commitments require a positive total_installments value." };
  }
  if (
    (body.loan_amount !== undefined && body.loan_amount !== null && !loanAmount) ||
    (body.interest_rate !== undefined && body.interest_rate !== null && !interestRate)
  ) {
    return { error: "loan_amount must be positive and interest_rate cannot be negative." };
  }
  if (description === undefined || providerName === undefined) {
    return { error: "description and provider_name must be strings or null." };
  }
  if (
    typeof autoDebit !== "boolean" ||
    typeof reminderEnabled !== "boolean" ||
    reminderDays === null
  ) {
    return { error: "auto_debit and reminder_enabled must be boolean; reminder_days must be non-negative." };
  }

  const commitment = {
    user_id: userId,
    category_id: categoryId,
    title,
    description,
    provider_name: providerName,
    type,
    amount,
    loan_amount: loanAmount,
    interest_rate: interestRate,
    frequency,
    start_date: startDate,
    end_date: endDate,
    total_installments: totalInstallments,
    auto_debit: autoDebit,
    reminder_enabled: reminderEnabled,
    reminder_days: reminderDays,
  };
  const schedule = generateSchedule(commitment);

  return schedule.error ? { error: schedule.error } : { commitment, dueDates: schedule.dueDates };
}

function handleDatabaseError(res, error) {
  if (error.code === "23503") {
    return res.status(400).json({ error: "user_id or category_id does not reference an existing record." });
  }
  if (error.code === "23505") {
    return res.status(409).json({ error: "A commitment or payment schedule already exists." });
  }
  if (["23514", "22P02", "22003", "22007"].includes(error.code)) {
    return res.status(400).json({ error: "Commitment data violates a database constraint." });
  }

  console.error("Commitment request failed:", error);
  return res.status(500).json({ error: "Commitment request failed." });
}

export function createCommitmentsController({ pool } = {}) {
  function getDatabasePool() {
    return pool ?? getPool();
  }

  return {
    async list(req, res) {
      const userId = parsePositiveInteger(req.query.user_id);
      if (!userId) {
        return res.status(400).json({ error: "A valid user_id is required." });
      }

      try {
        const result = await getDatabasePool().query(
          `SELECT *
           FROM commitments
           WHERE user_id = $1
           ORDER BY start_date, id`,
          [userId],
        );
        return res.status(200).json(result.rows);
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },

    async get(req, res) {
      const commitmentId = parsePositiveInteger(req.params.id);
      const userId = parsePositiveInteger(req.query.user_id);
      if (!commitmentId || !userId) {
        return res.status(400).json({ error: "Valid commitment and user IDs are required." });
      }

      try {
        const result = await getDatabasePool().query(
          `SELECT *
           FROM commitments
           WHERE id = $1 AND user_id = $2`,
          [commitmentId, userId],
        );
        if (result.rowCount === 0) {
          return res.status(404).json({ error: "Commitment not found." });
        }
        return res.status(200).json(result.rows[0]);
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },

    async create(req, res) {
      const normalized = normalizeCreateBody(req.body);
      if (normalized.error) {
        return res.status(400).json({ error: normalized.error });
      }

      let client;
      let transactionStarted = false;
      try {
        client = await getDatabasePool().connect();
        await client.query("BEGIN");
        transactionStarted = true;

        const values = Object.values(normalized.commitment);
        const result = await client.query(
          `INSERT INTO commitments (
             user_id, category_id, title, description, provider_name, type, amount,
             loan_amount, interest_rate, frequency, start_date, end_date,
             total_installments, auto_debit, reminder_enabled, reminder_days
           )
           VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
           )
           RETURNING *`,
          values,
        );
        const created = result.rows[0];

        await client.query(
          `INSERT INTO payments (commitment_id, installment_number, due_date, amount)
           SELECT $1, due_schedule.installment_number::integer, due_schedule.due_date::date, $2
           FROM unnest($3::date[]) WITH ORDINALITY
             AS due_schedule(due_date, installment_number)`,
          [created.id, normalized.commitment.amount, normalized.dueDates],
        );

        await client.query("COMMIT");
        transactionStarted = false;
        return res.status(201).json(created);
      } catch (error) {
        if (client && transactionStarted) {
          try {
            await client.query("ROLLBACK");
          } catch (rollbackError) {
            console.error("Commitment transaction rollback failed:", rollbackError);
          }
        }
        return handleDatabaseError(res, error);
      } finally {
        if (client) client.release();
      }
    },

    async update(req, res) {
      const commitmentId = parsePositiveInteger(req.params.id);
      const userId = parsePositiveInteger(req.query.user_id);
      const body = req.body;
      if (!commitmentId || !userId) {
        return res.status(400).json({ error: "Valid commitment and user IDs are required." });
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({ error: "A JSON object with metadata fields is required." });
      }

      const fields = Object.keys(body);
      const scheduleChanges = fields.filter((field) => scheduleFields.has(field));
      const unsupportedFields = fields.filter(
        (field) => !editableFields.has(field) && !scheduleFields.has(field),
      );
      if (scheduleChanges.length > 0) {
        return res.status(400).json({
          error: "Schedule fields cannot be changed here; update only metadata or status.",
        });
      }
      if (unsupportedFields.length > 0 || fields.length === 0) {
        return res.status(400).json({ error: "Provide supported metadata or status fields to update." });
      }

      const values = [];
      const assignments = [];
      for (const [field, value] of Object.entries(body)) {
        let normalizedValue;
        if (field === "category_id") {
          normalizedValue = parsePositiveInteger(value);
          if (!normalizedValue) {
            return res.status(400).json({ error: "category_id must be a positive integer." });
          }
        } else if (field === "title") {
          normalizedValue = typeof value === "string" ? value.trim() : "";
          if (!normalizedValue) {
            return res.status(400).json({ error: "title must be a non-empty string." });
          }
        } else if (field === "description" || field === "provider_name") {
          if (value !== null && typeof value !== "string") {
            return res.status(400).json({ error: `${field} must be a string or null.` });
          }
          normalizedValue = typeof value === "string" ? value.trim() || null : null;
        } else if (field === "auto_debit" || field === "reminder_enabled") {
          if (typeof value !== "boolean") {
            return res.status(400).json({ error: `${field} must be a boolean.` });
          }
          normalizedValue = value;
        } else if (field === "reminder_days") {
          normalizedValue = parseNonNegativeInteger(value);
          if (normalizedValue === null) {
            return res.status(400).json({ error: "reminder_days must be a non-negative integer." });
          }
        } else if (field === "status") {
          normalizedValue = typeof value === "string" ? value.trim().toUpperCase() : "";
          if (!statuses.has(normalizedValue)) {
            return res.status(400).json({ error: "status must be ACTIVE, PAUSED, COMPLETED, or CANCELLED." });
          }
        }

        values.push(normalizedValue);
        assignments.push(`${field} = $${values.length}`);
      }

      values.push(commitmentId, userId);
      try {
        const result = await getDatabasePool().query(
          `UPDATE commitments
           SET ${assignments.join(", ")}, updated_at = NOW()
           WHERE id = $${values.length - 1} AND user_id = $${values.length}
           RETURNING *`,
          values,
        );
        if (result.rowCount === 0) {
          return res.status(404).json({ error: "Commitment not found." });
        }
        return res.status(200).json(result.rows[0]);
      } catch (error) {
        return handleDatabaseError(res, error);
      }
    },
  };
}
