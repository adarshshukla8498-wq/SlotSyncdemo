import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { Booking } from '../src/models/Booking.js';
import { seedDatabase } from './seed.js';

function summarizeExplain(explainResult) {
  const exec = explainResult.executionStats;
  const stage =
    exec.executionStages?.stage ||
    explainResult.queryPlanner?.winningPlan?.stage;
  const inputStage =
    exec.executionStages?.inputStage?.stage ||
    explainResult.queryPlanner?.winningPlan?.inputStage?.stage;

  return {
    winningStage: inputStage ? `${stage} -> ${inputStage}` : stage,
    nReturned: exec.nReturned,
    totalKeysExamined: exec.totalKeysExamined,
    totalDocsExamined: exec.totalDocsExamined,
    executionTimeMillis: exec.executionTimeMillis,
  };
}

async function run() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  try {
    await connectDb(replSet.getUri());
    const { students, slotDocs } = await seedDatabase({ silent: true });

    const targetStudent = students[0]._id;
    const futureSlot = slotDocs.find((s) => s.startsAt > new Date()) || slotDocs[0];
    const query = {
      student: targetStudent,
      status: 'booked',
      slotStart: { $lt: futureSlot.endsAt },
      slotEnd: { $gt: futureSlot.startsAt },
    };

    const overlapIndexName = 'student_1_status_1_slotStart_1_slotEnd_1';
    const indexes = await Booking.collection.indexes();
    if (indexes.some((idx) => idx.name === overlapIndexName)) {
      await Booking.collection.dropIndex(overlapIndexName);
    }

    const beforeExplain = await Booking.collection.find(query).explain('executionStats');
    const beforeSummary = summarizeExplain(beforeExplain);

    await Booking.collection.createIndex({ student: 1, status: 1, slotStart: 1, slotEnd: 1 });

    const afterExplain = await Booking.collection.find(query).explain('executionStats');
    const afterSummary = summarizeExplain(afterExplain);

    console.log(
      JSON.stringify(
        {
          totalBookingsInCollection: await Booking.countDocuments(),
          query,
          beforeIndex: beforeSummary,
          afterIndex: afterSummary,
        },
        null,
        2,
      ),
    );
  } finally {
    await disconnectDb();
    await replSet.stop();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
