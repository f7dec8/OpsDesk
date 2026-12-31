import { members } from '../../database/schema'

export default defineEventHandler(() =>
  useDb().select().from(members).orderBy(members.name, members.id).all(),
)
