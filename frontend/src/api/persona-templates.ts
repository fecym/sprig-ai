import type { Paginated, PersonaTemplate } from '@/types/models'

import { requestData } from './http'

export const personaTemplatesApi = {
  list(): Promise<Paginated<PersonaTemplate>> {
    return requestData<Paginated<PersonaTemplate>>('persona-templates')
  },
}
