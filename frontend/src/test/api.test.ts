import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { meQuery } from '@/src/api/auth'
import { ApiError } from '@/src/api/client'
import { errorMessage } from '@/src/lib/utils'
import { createQueryClient } from '@/src/router'
import { server } from './server'

test('failures that may pass are retried a few times, and refusals never', () => {
  const retry = createQueryClient().getDefaultOptions().queries!.retry as (failures: number, error: Error) => boolean
  expect(retry(0, new ApiError(404, 'Not found'))).toBe(false)
  expect(retry(0, new ApiError(503, 'Waking up'))).toBe(true)
  expect(retry(2, new TypeError('Failed to fetch'))).toBe(true)
  expect(retry(3, new TypeError('Failed to fetch'))).toBe(false)
})

test('only a 401 means signed out, so an outage never looks like a logout', async () => {
  const me = () => createQueryClient().fetchQuery({ ...meQuery, retry: false })
  server.use(http.get('/api/me', () => new HttpResponse(null, { status: 401 })))
  expect(await me()).toBeNull()
  server.use(http.get('/api/me', () => new HttpResponse('<h1>Bad gateway</h1>', { status: 502 })))
  await expect(me()).rejects.toThrow('Request failed (502)')
})

test('something thrown that is not an error still gets a message', () => {
  expect(errorMessage(new Error('No'))).toBe('No')
  expect(errorMessage('oops')).toBe('Something went wrong')
})
