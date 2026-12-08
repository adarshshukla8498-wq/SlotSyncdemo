import * as waitlistService from '../services/waitlistService.js';

export async function joinWaitlist(req, res) {
  const entry = await waitlistService.joinWaitlist({
    slotId: req.body.slotId,
    studentId: req.user.id,
  });
  res.status(201).json({
    success: true,
    data: { waitlistEntry: entry },
  });
}
