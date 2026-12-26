import express from "express";

export function createAuthRouter(authController) {
  const router = express.Router();

  router.post("/register", authController.register);

  return router;
}
