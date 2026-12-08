import * as analyticsService from '../services/analyticsService.js';
import { AppError } from '../utils/AppError.js';

export async function getCounsellorAnalytics(req, res) {
  const requestedId = req.params.id;
  if (req.user.role === 'counsellor' && req.user.id !== requestedId) {
    throw new AppError(403, 'FORBIDDEN', 'Counsellors may only view their own analytics');
  }

  const analytics = await analyticsService.getCounsellorAnalytics(requestedId);
  res.status(200).json({
    success: true,
    data: analytics,
  });
}

export async function getInstituteAnalytics(_req, res) {
  const analytics = await analyticsService.getInstituteAnalytics();
  res.status(200).json({
    success: true,
    data: analytics,
  });
}
