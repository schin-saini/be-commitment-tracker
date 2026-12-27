import express from "express";

export function createDashboardRouter(dashboardController) {
  const router = express.Router();

  router.get("/", dashboardController.get);

  return router;
}
