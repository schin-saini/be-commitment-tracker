import express from "express";

export function createCategoriesRouter(categoriesController) {
  const router = express.Router();

  router.get("/", categoriesController.list);
  router.post("/", categoriesController.create);
  router.get("/:id", categoriesController.get);
  router.patch("/:id", categoriesController.update);
  router.delete("/:id", categoriesController.remove);

  return router;
}
