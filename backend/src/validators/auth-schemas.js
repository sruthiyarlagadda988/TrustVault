import { z } from 'zod'

const emailSchema = z.string()
  .trim()
  .max(254, 'Email address must be 254 characters or fewer.')
  .email('Enter a valid email address.')
  .transform((email) => email.toLowerCase())

const baseRequest = {
  params: z.object({}),
  query: z.object({}),
}

export const registrationRequestSchema = z.object({
  ...baseRequest,
  body: z.object({
    fullName: z.string({ error: 'Full name is required.' })
      .trim()
      .min(1, 'Full name is required.')
      .max(120, 'Full name must be 120 characters or fewer.'),
    email: emailSchema,
    password: z.string({ error: 'Password is required.' })
      .min(6, 'Password must be at least 6 characters.')
      .max(128, 'Password must be 128 characters or fewer.'),
    confirmPassword: z.string({ error: 'Please confirm your password.' })
      .min(1, 'Please confirm your password.'),
  }),
}).superRefine(({ body }, context) => {
  if (body.password !== body.confirmPassword) {
    context.addIssue({
      code: 'custom',
      path: ['body', 'confirmPassword'],
      message: 'Passwords do not match.',
    })
  }
})

export const loginRequestSchema = z.object({
  ...baseRequest,
  body: z.object({
    email: emailSchema,
    password: z.string({ error: 'Password is required.' })
      .min(1, 'Password is required.')
      .max(128, 'Password must be 128 characters or fewer.'),
  }),
})
