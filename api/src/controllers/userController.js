import * as authService from '../services/authService.js';

export async function createCounsellor(req, res) {
  const counsellor = await authService.createCounsellor(req.body);
  res.status(201).json({
    success: true,
    data: { counsellor },
  });
}

export async function listCounsellors(_req, res) {
  const counsellors = await authService.listCounsellors();
  res.status(200).json({
    success: true,
    data: { counsellors },
  });
}
