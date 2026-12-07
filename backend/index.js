require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const authRoutes = require("./routes/auth");
const eventRoutes = require("./routes/events");

const app = express();

app.use(cors());
app.use(express.json());

const uri = process.env.MONGO_URI;

const clientOptions = {
  serverApi: { version: "1", strict: true, deprecationErrors: true },
};

// Reuse the MongoDB connection across Vercel function invocations.
let connectionPromise;

async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  if (!uri) {
    throw new Error("MONGO_URI is not configured in the environment variables.");
  }

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(uri, clientOptions)
      .then(async () => {
        await mongoose.connection.db.admin().command({ ping: 1 });
        console.log("✅ Pinged the db. You successfully connected to MongoDB!");
      })
      .catch((err) => {
        // Allow a later request to retry if the connection fails.
        connectionPromise = null;
        throw err;
      });
  }

  return connectionPromise;
}

app.post("/api/geocode", async (req, res) => {
  try {
    const { address } = req.body;

    if (!address || address.trim() === "") {
      return res.status(400).json({ error: "Address is required" });
    }

    const fullAddress = `${address}, Vancouver, BC`;
    const apiKey = process.env.GOOGLE_MAPS_BACKEND_API_KEY;

    if (!apiKey) {
      console.error("Missing Google Maps backend API key");
      return res.status(500).json({ error: "Server configuration error" });
    }

    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.searchParams.append("address", fullAddress);
    url.searchParams.append("key", apiKey);

    const response = await fetch(url.toString());
    const data = await response.json();

    if (data.status === "OK" && data.results[0]) {
      const location = data.results[0].geometry.location;
      const formattedAddress = data.results[0].formatted_address;

      return res.json({
        success: true,
        lat: location.lat,
        lng: location.lng,
        formattedAddress,
      });
    }

    return res.status(404).json({
      error: "Could not find coordinates for this address",
      status: data.status,
    });
  } catch (err) {
    console.error("Geocoding error:", err.message);
    return res.status(500).json({ error: "Geocoding service error" });
  }
});

app.get("/", (req, res) => {
  res.json({ message: "VendorHub backend is running" });
});

// Ensure MongoDB is connected before routes that query the database.
app.use(["/api/auth", "/api/events"], async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    console.error("❌ MongoDB connection failed:", err);
    res.status(503).json({
      error: "Database connection failed",
      details: err.message,
    });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);

module.exports = app;
