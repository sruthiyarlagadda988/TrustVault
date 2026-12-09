import { z } from 'zod'

export const deleteDocumentRequestSchema = z.object({
  params: z.object({ documentId: z.string().uuid() }).strict(),
  query: z.object({}).strict(),
  body: z.object({}).strict().optional(),
}).strict()
