import "dotenv/config";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { textAuditRouter } from "./routes/text-audit.js";
import { passportRouter } from "./routes/passports.js";
import { brandsRouter } from "./routes/brands.js";
import { authRouter } from "./routes/auth.js";
import { submissionsRouter } from "./routes/submissions.js";
import { imageAuditRouter } from "./routes/image-audit.js";

// Importing the app never binds a port. Integration tests own their listener.
export const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: process.env.CLIENT_URL ?? "http://localhost:5173" }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "BrandFlight API", demo: process.env.DEMO_LOGIN_ENABLED === "true" });
});
app.use("/api/auth", authRouter);
app.use("/api/brands", brandsRouter);
app.use("/api/submissions/passport", passportRouter);
app.use("/api/submissions", submissionsRouter);
app.use("/api/audit/image", imageAuditRouter);
app.use("/api/audit", textAuditRouter);
app.use((_req, res) => res.status(404).json({ error: "Endpoint not found." }));

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === "entity.too.large")
    return res.status(413).json({ error: "The request exceeds the size limit." });
  if (error.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body." });
  res.status(500).json({ error: "Unable to complete this request." });
};
app.use(handleError);
