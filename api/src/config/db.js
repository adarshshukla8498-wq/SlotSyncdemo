import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

mongoose.set('strictQuery', true);

export async function connectDb(uri) {
  await mongoose.connect(uri, {
    autoIndex: true,
    serverSelectionTimeoutMS: 10000,
  });
  logger.info('MongoDB connected', {
    host: mongoose.connection.host,
    db: mongoose.connection.name,
  });
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
