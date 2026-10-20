import mongoose from 'mongoose';

/**
 * Connects to MongoDB Atlas using the connection URI from environment variables.
 * Exits the process with failure code (1) if the initial connection fails.
 */
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI);
    console.log(`[Database] MongoDB Atlas Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error(`[Database Error] ${error.message}`);
    process.exit(1);
  }
};

export default connectDB;
