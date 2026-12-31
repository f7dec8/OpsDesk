import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// 입력하지 않은 값은 NULL 대신 빈 문자열로 저장한다.
export const members = sqliteTable('members', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  phone: text().notNull(),
  endDate: text('end_date').notNull(),
  note: text().notNull(),
})
