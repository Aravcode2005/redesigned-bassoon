const mongoose = require('mongoose');
require('dotenv').config();

const mongoOptions = {
  serverSelectionTimeoutMS: 30000,
  connectTimeoutMS: 30000,
  socketTimeoutMS: 45000,
  maxPoolSize: 10,
  minPoolSize: 2,
  retryWrites: true
};

mongoose.connection.on('disconnected', () => {
  console.log('Disconnected from the database');
});

mongoose.connection.on('reconnected', () => {
  console.log('Reconnected to the database');
});

async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGO_URI, mongoOptions);
    console.log('Connected to the database');
  } catch (error) {
    console.error('Database connection error:', error);
    process.exit(1);
  }
}

module.exports = connectDB;