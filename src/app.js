import express from "express";
import { createAuthController, registerUser as registerUserInController } from "./controllers/authController.js";
import { createCategoriesController } from "./controllers/categoriesController.js";
import { createCommitmentsController } from "./controllers/commitmentsController.js";
import { createDashboardController } from "./controllers/dashboardController.js";
import { createPaymentsController } from "./controllers/paymentsController.js";
import { createAuthRouter } from "./routes/authRoutes.js";
import { createCategoriesRouter } from "./routes/categoriesRoutes.js";
import { createCommitmentsRouter } from "./routes/commitmentsRoutes.js";
import { createDashboardRouter } from "./routes/dashboardRoutes.js";
import { createPaymentsRouter } from "./routes/paymentsRoutes.js";

export function createApp({
  registerUser = registerUserInController,
  categoriesQuery,
  commitmentsPool,
  dashboardQuery,
  paymentsQuery,
} = {}) {
  const app = express();
  const authController = createAuthController({ register: registerUser });
  const categoriesController = createCategoriesController({ query: categoriesQuery });
  const commitmentsController = createCommitmentsController({ pool: commitmentsPool });
  const dashboardController = createDashboardController({ query: dashboardQuery });
  const paymentsController = createPaymentsController({ query: paymentsQuery });

  app.use(express.json());
  app.use("/auth", createAuthRouter(authController));
  app.use("/categories", createCategoriesRouter(categoriesController));
  app.use("/commitments", createCommitmentsRouter(commitmentsController));
  app.use("/dashboard", createDashboardRouter(dashboardController));
  app.use("/payments", createPaymentsRouter(paymentsController));

  app.get("/", (_req, res) => {
    res.json({ status: "nah" });
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "nah" });
  });

  return app;
}

const app = createApp();
export default app;
