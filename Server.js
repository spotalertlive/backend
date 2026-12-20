server.js — SpotAlert FULL backend (SQLite + AWS + Auth + Zones + Cost + S3 Snapshot Storage + Alerts Dashboard + Pin/Retention)
// ✅ S3 ONLY for images (alerts + known faces)
// ✅ Alerts API: list, image, delete, pin/unpin, retention (100 max, deletes oldest UNPINNED only)
// ✅ CCTV ingest: /api/cctv/:id/snapshot with X-Camera-Key
// ✅ Cameras: register/list/delete with JWT
// ✅ Locations/Zones/Zone Rules: active
// ✅ Usage summary (JWT) + Plans
// ✅ Stripe checkout session endpoint (JWT)
// ✅ Timezone/log-event persisted (NOT memory)
// ✅ SAFE DB migrations: adds missing tables/columns without crashing
// ✅ Does not crash server if AWS/SES/Stripe not configured (routes return clear errors)

import express from "express";
import cors from "cors";
import multer from "multer";
import dotenv from "dotenv";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import shiraRoutes from "./routes/shira.js";

// AWS SDK v3
import {
  RekognitionClient,
  SearchFacesByImageCommand,
  IndexFacesCommand,
  DeleteFacesCommand
} from "@aws-sdk/client-rekognition";

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand
} from "@aws-sdk/client-s3";

import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";

// Stripe (optional)
import Stripe from "stripe";

dotenv.config();

const app = express();
app.set("trust proxy", 1);

// body parsing
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true }));

// CORS
const allowedOrigins = [
  process.env.FRONTEND_URL,
  "https://spotalert.live",
  "http://localhost:3000"
].filter(Boolean);

app.use(
  cors({
    origin: function (origin, cb) {
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error("CORS blocked: " + origin));
    },
    credentials: true
  })
);
// 🤖 Shira AI Assistant
app.use("/api/shira", shiraRoutes);
// multer memory (images)
const upload = multer({ storage: multer.memoryStorage() });

// AWS clients (safe init)
const AWS_REGION = process.env.AWS_REGION || "us-east-1";
const rekognition = new RekognitionClient({ region: AWS_REGION });
const ses = new SESClient({ region: AWS_REGION });
const s3 = new S3Client({ region: AWS_REGION });

// Stripe (optional)
const stripe =
  process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY !== "REPLACE_ME"
    ? new Stripe(process.env.STRIPE_SECRET_KEY)
    : null;

// DB handle
let db;
