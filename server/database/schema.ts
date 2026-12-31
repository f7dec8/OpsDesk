import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// 입력하지 않은 값은 NULL 대신 빈 문자열로 저장한다.
export const members = sqliteTable('members', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  phone: text().notNull(),
  endDate: text('end_date').notNull(),
  note: text().notNull(),
})

export const vendors = sqliteTable('vendors', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  duties: text().notNull(),
  phone: text().notNull(),
  note: text().notNull(),
})

export const vendorContacts = sqliteTable('vendor_contacts', {
  id: integer().primaryKey({ autoIncrement: true }),
  vendorId: integer('vendor_id').notNull().references(() => vendors.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  phone: text().notNull(),
  note: text().notNull(),
})
