import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { ValidationError } from '../config/errors';
import { hasInjectionOperatorKeys } from '../utils/sanitize';

function formatZodIssues(err: z.ZodError) {
  return err.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    issue: issue.message,
  }));
}

export function rejectInjectionPayload(req: Request, _res: Response, next: NextFunction): void {
  if (hasInjectionOperatorKeys(req.body) || hasInjectionOperatorKeys(req.query)) {
    next(new ValidationError('Forbidden operator or prototype keys detected in request.'));
    return;
  }
  next();
}

export function validateBody<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(new ValidationError('Request body validation failed.', formatZodIssues(parsed.error)));
      return;
    }
    res.locals.validatedBody = parsed.data;
    req.body = parsed.data;
    next();
  };
}

export function validateQuery<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(new ValidationError('Query parameter validation failed.', formatZodIssues(parsed.error)));
      return;
    }
    res.locals.validatedQuery = parsed.data;
    next();
  };
}

export function validateParams<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      next(new ValidationError('Path parameter validation failed.', formatZodIssues(parsed.error)));
      return;
    }
    res.locals.validatedParams = parsed.data;
    next();
  };
}
