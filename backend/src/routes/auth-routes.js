import { Router } from 'express'
import {
  createCsrfToken,
  getCurrentUser,
  login,
  loginAttemptLimit,
  logout,
  register,
} from '../controllers/auth-controller.js'
import { requireAuth } from '../middleware/require-auth.js'
import { requireCsrf } from '../middleware/require-csrf.js'
import { validateRequest } from '../middleware/validate-request.js'
import { loginRequestSchema, registrationRequestSchema } from '../validators/auth-schemas.js'

export const authRoutes = Router()

authRoutes.get('/csrf', createCsrfToken)
authRoutes.post(
  '/register',
  validateRequest(registrationRequestSchema),
  requireCsrf,
  register,
)
authRoutes.post(
  '/login',
  validateRequest(loginRequestSchema),
  requireCsrf,
  loginAttemptLimit,
  login,
)
authRoutes.post('/logout', requireAuth, requireCsrf, logout)
authRoutes.get('/me', requireAuth, getCurrentUser)
