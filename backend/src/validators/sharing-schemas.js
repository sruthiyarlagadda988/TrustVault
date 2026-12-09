import { z } from 'zod'

const requestBase = {
  query: z.object({}),
}

const uuid = z.string().uuid()

const emailSchema = z.string()
  .trim()
  .max(254, 'Email address must be 254 characters or fewer.')
  .email('Enter a valid email address.')
  .transform((email) => email.toLowerCase())

const permissionSchema = z.enum(['VIEW', 'DOWNLOAD'])

export const createShareRequestSchema = z.object({
  ...requestBase,
  params: z.object({ documentId: uuid }).strict(),
  body: z.object({
    recipientEmail: emailSchema,
    permission: permissionSchema,
  }).strict(),
}).strict()

export const documentSharesRequestSchema = z.object({
  ...requestBase,
  params: z.object({ documentId: uuid }).strict(),
  body: z.object({}).strict().optional(),
}).strict()

export const shareIdRequestSchema = z.object({
  ...requestBase,
  params: z.object({ shareId: uuid }).strict(),
  body: z.object({
    permission: permissionSchema,
  }).strict(),
}).strict()

export const revokeShareRequestSchema = z.object({
  ...requestBase,
  params: z.object({ shareId: uuid }).strict(),
  body: z.object({}).strict().optional(),
}).strict()
