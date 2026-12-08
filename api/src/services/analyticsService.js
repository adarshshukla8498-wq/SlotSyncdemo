import mongoose from 'mongoose';
import { Slot } from '../models/Slot.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';

function buildAnalyticsPipeline(matchStage, fourteenDaysAgoUtc) {
  return [
    ...(matchStage ? [{ $match: matchStage }] : []),
    {
      $facet: {
        slotsOverview: [
          {
            $group: {
              _id: null,
              totalSlots: { $sum: 1 },
              offeredSeats: { $sum: '$capacity' },
            },
          },
        ],
        bookingMetrics: [
          {
            $lookup: {
              from: 'bookings',
              localField: '_id',
              foreignField: 'slot',
              as: 'bookings',
            },
          },
          { $unwind: '$bookings' },
          {
            $addFields: {
              leadMinutes: {
                $max: [
                  0,
                  {
                    $dateDiff: {
                      startDate: '$bookings.createdAt',
                      endDate: '$startsAt',
                      unit: 'minute',
                    },
                  },
                ],
              },
              isConfirmed: {
                $in: ['$bookings.status', ['booked', 'attended', 'no_show']],
              },
            },
          },
          {
            $group: {
              _id: null,
              totalBookings: { $sum: 1 },
              totalConfirmedBookings: {
                $sum: { $cond: ['$isConfirmed', 1, 0] },
              },
              attendedCount: {
                $sum: { $cond: [{ $eq: ['$bookings.status', 'attended'] }, 1, 0] },
              },
              noShowCount: {
                $sum: { $cond: [{ $eq: ['$bookings.status', 'no_show'] }, 1, 0] },
              },
              cancelledCount: {
                $sum: { $cond: [{ $eq: ['$bookings.status', 'cancelled'] }, 1, 0] },
              },
              confirmedLeadMinutesSum: {
                $sum: { $cond: ['$isConfirmed', '$leadMinutes', 0] },
              },
              bucket_0_59: {
                $sum: {
                  $cond: [{ $and: ['$isConfirmed', { $lt: ['$leadMinutes', 60] }] }, 1, 0],
                },
              },
              bucket_60_239: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        '$isConfirmed',
                        { $gte: ['$leadMinutes', 60] },
                        { $lt: ['$leadMinutes', 240] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              bucket_240_1439: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        '$isConfirmed',
                        { $gte: ['$leadMinutes', 240] },
                        { $lt: ['$leadMinutes', 1440] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              bucket_1440_plus: {
                $sum: {
                  $cond: [{ $and: ['$isConfirmed', { $gte: ['$leadMinutes', 1440] }] }, 1, 0],
                },
              },
            },
          },
        ],
        busiestSlots: [
          {
            $lookup: {
              from: 'bookings',
              let: { slotId: '$_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$slot', '$$slotId'] },
                        { $in: ['$status', ['booked', 'attended', 'no_show']] },
                      ],
                    },
                  },
                },
                { $count: 'count' },
              ],
              as: 'confirmedAgg',
            },
          },
          {
            $project: {
              _id: 1,
              title: 1,
              startsAt: 1,
              endsAt: 1,
              capacity: 1,
              confirmedBookings: {
                $ifNull: [{ $arrayElemAt: ['$confirmedAgg.count', 0] }, 0],
              },
            },
          },
          { $sort: { confirmedBookings: -1, startsAt: 1 } },
          { $limit: 5 },
        ],
        dailySeriesIST: [
          { $match: { startsAt: { $gte: fourteenDaysAgoUtc } } },
          {
            $lookup: {
              from: 'bookings',
              localField: '_id',
              foreignField: 'slot',
              as: 'bookings',
            },
          },
          {
            $project: {
              istDay: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$startsAt',
                  timezone: 'Asia/Kolkata',
                },
              },
              confirmedInSlot: {
                $size: {
                  $filter: {
                    input: '$bookings',
                    as: 'b',
                    cond: { $in: ['$$b.status', ['booked', 'attended', 'no_show']] },
                  },
                },
              },
              cancelledInSlot: {
                $size: {
                  $filter: {
                    input: '$bookings',
                    as: 'b',
                    cond: { $eq: ['$$b.status', 'cancelled'] },
                  },
                },
              },
            },
          },
          {
            $group: {
              _id: '$istDay',
              slots: { $sum: 1 },
              confirmedBookings: { $sum: '$confirmedInSlot' },
              cancellations: { $sum: '$cancelledInSlot' },
            },
          },
          {
            $project: {
              _id: 0,
              dateIST: '$_id',
              slots: 1,
              confirmedBookings: 1,
              cancellations: 1,
            },
          },
          { $sort: { dateIST: 1 } },
        ],
      },
    },
    {
      $project: {
        slotSummary: { $ifNull: [{ $arrayElemAt: ['$slotsOverview', 0] }, { totalSlots: 0, offeredSeats: 0 }] },
        bookingSummary: {
          $ifNull: [
            { $arrayElemAt: ['$bookingMetrics', 0] },
            {
              totalBookings: 0,
              totalConfirmedBookings: 0,
              attendedCount: 0,
              noShowCount: 0,
              cancelledCount: 0,
              confirmedLeadMinutesSum: 0,
              bucket_0_59: 0,
              bucket_60_239: 0,
              bucket_240_1439: 0,
              bucket_1440_plus: 0,
            },
          ],
        },
        busiestSlots: 1,
        dailySeriesIST: 1,
      },
    },
    {
      $project: {
        totalSlots: '$slotSummary.totalSlots',
        offeredSeats: '$slotSummary.offeredSeats',
        totalBookings: '$bookingSummary.totalBookings',
        totalConfirmedBookings: '$bookingSummary.totalConfirmedBookings',
        utilisationPct: {
          $cond: [
            { $gt: ['$slotSummary.offeredSeats', 0] },
            {
              $round: [
                {
                  $multiply: [
                    { $divide: ['$bookingSummary.totalConfirmedBookings', '$slotSummary.offeredSeats'] },
                    100,
                  ],
                },
                2,
              ],
            },
            0,
          ],
        },
        noShowPct: {
          $cond: [
            { $gt: ['$bookingSummary.totalBookings', 0] },
            {
              $round: [
                {
                  $multiply: [
                    { $divide: ['$bookingSummary.noShowCount', '$bookingSummary.totalBookings'] },
                    100,
                  ],
                },
                2,
              ],
            },
            0,
          ],
        },
        cancellationPct: {
          $cond: [
            { $gt: ['$bookingSummary.totalBookings', 0] },
            {
              $round: [
                {
                  $multiply: [
                    { $divide: ['$bookingSummary.cancelledCount', '$bookingSummary.totalBookings'] },
                    100,
                  ],
                },
                2,
              ],
            },
            0,
          ],
        },
        avgLeadTimeMinutes: {
          $cond: [
            { $gt: ['$bookingSummary.totalConfirmedBookings', 0] },
            {
              $round: [
                {
                  $divide: [
                    '$bookingSummary.confirmedLeadMinutesSum',
                    '$bookingSummary.totalConfirmedBookings',
                  ],
                },
                2,
              ],
            },
            0,
          ],
        },
        leadTimeBuckets: [
          { range: '0-59', count: '$bookingSummary.bucket_0_59' },
          { range: '60-239', count: '$bookingSummary.bucket_60_239' },
          { range: '240-1439', count: '$bookingSummary.bucket_240_1439' },
          { range: '1440+', count: '$bookingSummary.bucket_1440_plus' },
        ],
        busiestSlots: 1,
        dailySeriesIST: 1,
      },
    },
  ];
}

export async function getCounsellorAnalytics(counsellorId) {
  const counsellor = await User.findOne({ _id: counsellorId, role: 'counsellor' })
    .select('name email specialty')
    .lean();

  if (!counsellor) {
    throw new AppError(404, 'COUNSELLOR_NOT_FOUND', 'Counsellor not found');
  }

  const fourteenDaysAgoUtc = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const pipeline = buildAnalyticsPipeline(
    { counsellor: new mongoose.Types.ObjectId(counsellorId) },
    fourteenDaysAgoUtc,
  );

  const [metrics] = await Slot.aggregate(pipeline);
  return {
    counsellor,
    ...(metrics || {
      totalSlots: 0,
      offeredSeats: 0,
      totalBookings: 0,
      totalConfirmedBookings: 0,
      utilisationPct: 0,
      noShowPct: 0,
      cancellationPct: 0,
      avgLeadTimeMinutes: 0,
      leadTimeBuckets: [
        { range: '0-59', count: 0 },
        { range: '60-239', count: 0 },
        { range: '240-1439', count: 0 },
        { range: '1440+', count: 0 },
      ],
      busiestSlots: [],
      dailySeriesIST: [],
    }),
  };
}

export async function getInstituteAnalytics() {
  const fourteenDaysAgoUtc = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const pipeline = buildAnalyticsPipeline(null, fourteenDaysAgoUtc);
  const [metrics] = await Slot.aggregate(pipeline);
  return metrics;
}
