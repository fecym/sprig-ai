import type { User } from '@/types/models'

import { requestData } from './http'

export interface UpdateProfilePayload {
  display_name: string
}

export const usersApi = {
  updateMe(payload: UpdateProfilePayload): Promise<User> {
    return requestData<User>('user', {
      method: 'PATCH',
      json: payload,
    })
  },
}
