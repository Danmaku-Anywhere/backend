import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const aiUsage = sqliteTable(
  'ai_usage',
  {
    bucket: text('bucket').notNull(),
    day: text('day').notNull(),
    units: integer('units').notNull(),
  },
  (table) => [primaryKey({ columns: [table.bucket, table.day] })]
)
