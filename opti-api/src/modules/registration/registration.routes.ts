import { Router } from 'express';
import { z } from 'zod';

import { PASSWORD_MAX_LENGTH } from '../../common/auth/password.js';
import { SCHOOL_CODE_PATTERN } from '../../db/schema-names.js';
import { isCodeAvailable, registerSchool } from './registration.service.js';

const registerBody = z.object({
  schoolName: z.string().trim().min(2).max(200),
  code: z.string().regex(SCHOOL_CODE_PATTERN),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
const codeQuery = z.object({ code: z.string().min(1).max(40) });
const idempotencyKey = z.string().min(16).max(128).optional();

/** Public self-registration of a school (US-55), under /api/v1. */
export const registrationRouter = Router();

registrationRouter.get('/auth/register/code-available', async (req, res) => {
  const { code } = codeQuery.parse(req.query);
  res.json({ available: await isCodeAvailable(code.toUpperCase(), req.ip ?? 'unknown') });
});

registrationRouter.post('/auth/register', async (req, res) => {
  const result = await registerSchool(registerBody.parse(req.body), {
    ip: req.ip ?? 'unknown',
    correlationId: req.correlationId,
    idempotencyKey: idempotencyKey.parse(req.get('idempotency-key')) ?? null,
  });
  res.status(201).json(result);
});
