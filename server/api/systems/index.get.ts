import { systems } from '../../database/schema'

export default defineEventHandler(() => useDb().select().from(systems).orderBy(systems.name, systems.id).all())
