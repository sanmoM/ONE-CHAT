import mongoose from 'mongoose';

let mongoConnected = false;
let connectionAttempted = false;
let lastConnectionError: string | null = null;
let connectInFlight: Promise<boolean> | null = null;

function resolveDatabaseUri(): string {
  return (process.env.MONGODB_URI?.trim() || process.env.DATABASE_URL?.trim() || '').trim();
}

function sanitizeDbError(raw: string): string {
  return raw.replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, 'mongodb://[redacted]@');
}

export function isMongoConfigured(): boolean {
  const uri = resolveDatabaseUri();
  return uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://');
}

export function isMongoConnected(): boolean {
  return mongoConnected && mongoose.connection.readyState === 1;
}

export function isMongoRequired(): boolean {
  return process.env.REQUIRE_MONGODB?.trim().toLowerCase() === 'true';
}

export function getMongoStatus() {
  return {
    configured: isMongoConfigured(),
    connected: isMongoConnected(),
    required: isMongoRequired(),
    attempted: connectionAttempted,
    mode: isMongoConnected() ? ('mongodb' as const) : ('memory-preview' as const),
    error: lastConnectionError,
  };
}

export async function connectMongoDB(): Promise<boolean> {
  if (mongoose.connection.readyState === 1) {
    mongoConnected = true;
    lastConnectionError = null;
    return true;
  }

  if (connectInFlight) {
    return connectInFlight;
  }

  connectInFlight = (async () => {
    const uri = resolveDatabaseUri();
    connectionAttempted = true;

    if (!uri) {
      mongoConnected = false;
      lastConnectionError = null;
      if (isMongoRequired()) {
        lastConnectionError = 'MONGODB_URI (or DATABASE_URL) is required when REQUIRE_MONGODB=true';
        console.error(`[DB] ${lastConnectionError}`);
        return false;
      }
      console.warn(
        '[DB] MONGODB_URI is not set. Running with ephemeral in-memory store for preview/local dev. Set MONGODB_URI in .env to persist data in MongoDB.'
      );
      return false;
    }

    if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
      mongoConnected = false;
      lastConnectionError = 'Invalid MONGODB_URI scheme (expected mongodb:// or mongodb+srv://)';
      console.error(`[DB] ${lastConnectionError}`);
      return false;
    }

    try {
      mongoose.set('strictQuery', true);
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: Number(process.env.MONGO_TIMEOUT_MS) || 8000,
        maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE) || 10,
      });
      mongoConnected = true;
      lastConnectionError = null;

      mongoose.connection.removeAllListeners('disconnected');
      mongoose.connection.removeAllListeners('reconnected');
      mongoose.connection.on('disconnected', () => {
        mongoConnected = false;
      });
      mongoose.connection.on('reconnected', () => {
        mongoConnected = true;
        lastConnectionError = null;
      });

      console.log('[DB] Connected to MongoDB via Mongoose.');
      return true;
    } catch (err) {
      mongoConnected = false;
      const rawMsg = err instanceof Error ? err.message : 'MongoDB connection error';
      lastConnectionError = sanitizeDbError(rawMsg);
      console.error(
        isMongoRequired()
          ? `[DB] Failed to connect to MongoDB (${lastConnectionError}).`
          : `[DB] Failed to connect to MongoDB (${lastConnectionError}). Falling back to preview memory store.`
      );
      return false;
    }
  })();

  try {
    return await connectInFlight;
  } finally {
    connectInFlight = null;
  }
}

export async function disconnectMongoDB(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {});
  }
  mongoConnected = false;
}
