import express from "express";

export function createPaymentsRouter(paymentsController) {
  const router = express.Router();

  router.get("/", paymentsController.list);

  return router;
}
