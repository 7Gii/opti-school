import { randomUUID } from 'node:crypto';

import { type RequestHandler } from 'express';

const HEADER = 'x-correlation-id';
const VALID = /^[A-Za-z0-9-]{8,64}$/;

/** Gives every request a correlation id, echoed in the response and written to the audit. */
export const correlationId: RequestHandler = (req, res, next) => {
  const incoming = req.get(HEADER);
  req.correlationId = incoming && VALID.test(incoming) ? incoming : randomUUID();
  res.setHeader(HEADER, req.correlationId);
  next();
};
