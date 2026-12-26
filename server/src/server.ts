import { app } from "./index.js";
import { prisma } from "./lib/prisma.js";
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
const server = app.listen(port, (error?: Error) => {
  if (error) {
    console.error("Unable to start BrandFlight:", error.message);
    process.exitCode = 1;
    return;
  }
  console.log(`BrandFlight API running on port ${port}`);
});
function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
  });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
