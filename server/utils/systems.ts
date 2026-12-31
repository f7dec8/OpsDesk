import { eq } from 'drizzle-orm'
import { vendors } from '../database/schema'

/** 지정한 담당 업체가 있는지 확인한다. 확인하지 않으면 외래키 오류로 500이 된다. */
export function checkVendor(vendorId: number | null) {
  if (vendorId === null) return
  if (!useDb().select({ id: vendors.id }).from(vendors).where(eq(vendors.id, vendorId)).get()) {
    throw createError({ statusCode: 400, message: '담당 업체를 찾을 수 없습니다. 삭제되었을 수 있습니다.' })
  }
}
