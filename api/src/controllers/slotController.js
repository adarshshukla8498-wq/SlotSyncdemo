import * as slotService from '../services/slotService.js';
import { registerSseClient } from '../utils/sse.js';

export async function createSlot(req, res) {
  const slot = await slotService.createSlot({
    ...req.body,
    actorId: req.user.id,
  });
  res.status(201).json({
    success: true,
    data: { slot },
  });
}

export async function updateSlot(req, res) {
  const slot = await slotService.updateSlot({
    slotId: req.params.id,
    ...req.body,
    actorId: req.user.id,
  });
  res.status(200).json({
    success: true,
    data: { slot },
  });
}

export async function listSlots(req, res) {
  const { items, nextCursor, hasMore } = await slotService.listSlots(req.query);
  res.status(200).json({
    success: true,
    data: { slots: items },
    meta: { nextCursor, hasMore },
  });
}

export async function getSlotRoster(req, res) {
  const roster = await slotService.getSlotRoster({
    slotId: req.params.id,
    actor: req.user,
  });
  res.status(200).json({
    success: true,
    data: roster,
  });
}

export function streamSlots(req, res) {
  registerSseClient(req, res);
}
