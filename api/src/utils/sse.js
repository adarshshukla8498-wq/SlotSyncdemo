const clients = new Set();

export function registerSseClient(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`);
  clients.add(res);

  const keepAlive = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    clients.delete(res);
  });
}

export function broadcastSlotUpdate(slot) {
  if (clients.size === 0) return;
  const payload = JSON.stringify({
    slotId: slot._id.toString(),
    capacity: slot.capacity,
    bookedCount: slot.bookedCount,
    seatsLeft: Math.max(0, slot.capacity - slot.bookedCount),
    version: slot.version,
    updatedAt: new Date().toISOString(),
  });
  for (const res of clients) {
    res.write(`event: slot_updated\ndata: ${payload}\n\n`);
  }
}
