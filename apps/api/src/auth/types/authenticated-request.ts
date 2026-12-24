import type { Request } from 'express';
import type { publicUser } from '../../users/users.service';

export interface AuthenticatedRequest extends Request {
  user: ReturnType<typeof publicUser>;
}
