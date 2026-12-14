import mongoose from 'mongoose';

let mongoConnected = false;
let connectionAttempted = false;
let lastConnectionError: string | null = null;

export function isMongoConfigured(): boolean {
  const uri = process.env.MONGODB_URI?.trim() || '';
  return uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://');
}

export function isMongoConnected(): boolean {
  return mongoConnected && mongoose.connection.readyState === 1;
}

export function getMongoStatus() {
  return {
    configured: isMongoConfigured(),
    connected: isMongoConnected(),
    attempted: connectionAttempted,
    mode: isMongoConnected() ? ('mongodb' as const) : ('memory-preview' as const),
    error: lastConnectionError,
  };
}

export async function connectMongoDB(): Promise<boolean> {
  const uri = process.env.MONGODB_URI?.trim() || '';
  connectionAttempted = true;

  if (!uri) {
    mongoConnected = false;
    lastConnectionError = null;
    console.warn(
      '[DB] MONGODB_URI is not set. Running with ephemeral in-memory store for preview. Set MONGODB_URI in environment variables to persist data in MongoDB.'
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
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 10,
    });
    mongoConnected = true;
    lastConnectionError = null;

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
    lastConnectionError = err instanceof Error ? err.message : 'MongoDB connection error';
    console.error(`[DB] Failed to connect to MongoDB (${lastConnectionError}). Falling back to preview memory store.`);
    return false;
  }
}
