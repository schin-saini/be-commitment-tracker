import "dotenv/config";
import app from "./app.js";
import { initializeDatabase } from "./database.js";

const port = Number(process.env.PORT) || 3000;

await initializeDatabase();

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
