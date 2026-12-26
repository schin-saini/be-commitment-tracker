import express from "express";

export function createCommitmentsRouter(commitmentsController) {
  const router = express.Router();

  router.post("/", commitmentsController.create);
  router.get("/", commitmentsController.list);
  router.get("/:id", commitmentsController.get);
  router.patch("/:id", commitmentsController.update);

  return router;
}
