import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { Booking } from '../src/models/Booking.js';
import { Slot } from '../src/models/Slot.js';
import { User } from '../src/models/User.js';
import { signAccessToken } from '../src/utils/tokens.js';

async function run() {
  const useMemory = process.argv.includes('--memory') || !process.env.MONGO_URI;
  let replSet = null;
  let mongoUri = process.env.MONGO_URI;

  if (useMemory) {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    mongoUri = replSet.getUri();
  }

  await connectDb(mongoUri);
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const hash = await bcrypt.hash('DemoPass123!', 12);
    const counsellor = await User.create({
      name: 'Demo Counsellor',
      email: `demo-counsellor-${Date.now()}@slotsync.local`,
      passwordHash: hash,
      role: 'counsellor',
    });

    const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 45 * 60 * 1000);
    const slot = await Slot.create({
      counsellor: counsellor._id,
      title: 'Live Defence Concurrency Slot',
      startsAt,
      endsAt,
      capacity: 5,
      bookedCount: 0,
      version: 1,
    });

    const students = await User.insertMany(
      Array.from({ length: 40 }, (_, i) => ({
        name: `Race Student ${i + 1}`,
        email: `race-${Date.now()}-${i}@slotsync.local`,
        passwordHash: hash,
        role: 'student',
      })),
    );

    const requests = students.map((student) => {
      const token = signAccessToken(student);
      return fetch(`${baseUrl}/bookings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ slotId: slot._id.toString() }),
      }).then(async (res) => ({ status: res.status, body: await res.json() }));
    });

    const responses = await Promise.all(requests);
    const created = responses.filter((r) => r.status === 201).length;
    const conflicts = responses.filter((r) => r.status === 409).length;
    const dbBookings = await Booking.countDocuments({ slot: slot._id, status: 'booked' });
    const updatedSlot = await Slot.findById(slot._id).lean();

    console.log(
      JSON.stringify(
        {
          totalRequests: responses.length,
          created201: created,
          conflict409: conflicts,
          bookingCountDocuments: dbBookings,
          slotBookedCount: updatedSlot.bookedCount,
          slotCapacity: updatedSlot.capacity,
        },
        null,
        2,
      ),
    );
  } finally {
    server.close();
    await disconnectDb();
    if (replSet) await replSet.stop();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
