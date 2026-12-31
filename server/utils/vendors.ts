import { asc, eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { Vendor, VendorInput } from '../../shared/utils/vendor.ts'
import { vendorContacts, vendors } from '../database/schema.ts'

export function listVendors(db: BetterSQLite3Database): Vendor[] {
  const contacts = Map.groupBy(
    db.select().from(vendorContacts).orderBy(asc(vendorContacts.id)).all(),
    contact => contact.vendorId,
  )
  return db.select().from(vendors).orderBy(vendors.name, vendors.id).all().map(vendor => ({
    ...vendor,
    contacts: (contacts.get(vendor.id) ?? []).map(({ name, phone, email, note }) => ({ name, phone, email, note })),
  }))
}

/** 업체와 담당자를 함께 저장한다. id가 없으면 등록하고, 수정할 업체가 없으면 undefined를 돌려준다. */
export function saveVendor(db: BetterSQLite3Database, { contacts, ...values }: VendorInput, id?: number): Vendor | undefined {
  return db.transaction((tx) => {
    const vendor = id === undefined
      ? tx.insert(vendors).values(values).returning().get()
      : tx.update(vendors).set(values).where(eq(vendors.id, id)).returning().get()
    if (!vendor) return

    // 담당자의 id를 참조하는 데이터가 없으므로 모두 지우고 입력한 순서대로 다시 등록한다.
    tx.delete(vendorContacts).where(eq(vendorContacts.vendorId, vendor.id)).run()
    if (contacts.length) {
      tx.insert(vendorContacts).values(contacts.map(contact => ({ ...contact, vendorId: vendor.id }))).run()
    }
    return { ...vendor, contacts }
  })
}
