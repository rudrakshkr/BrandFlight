export const API = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '') || 'http://localhost:3000'
export const BRAND_ID = import.meta.env.VITE_BRAND_ID?.trim() || 'brandflight-demo'
export const SESSION_KEY = 'brandflight_token'
export type Role = 'CREATOR' | 'REVIEWER' | 'MANAGER'
export interface User {
  id: string
  name: string
  email: string
  role: Role
}
export interface Session {
  token: string
  user: User
}
export const roles: Record<Role, string> = { CREATOR: 'Creator', REVIEWER: 'Reviewer', MANAGER: 'Manager' }
export const home: Record<Role, string> = { CREATOR: '/audit/text', REVIEWER: '/review', MANAGER: '/manager' }
export const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.'

export class RequestError extends Error {
  status: number
  constructor(status: number, text: string) {
    super(text)
    this.status = status
  }
}

// Limit the lifetime of requests, including provider-backed audits. Keep multipart boundaries intact.
export async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 100_000)
  const abort = () => controller.abort()
  init.signal?.addEventListener('abort', abort, { once: true })
  if (init.signal?.aborted) abort()
  try {
    const response = await fetch(API + path, { ...init, headers, signal: controller.signal })
    const data = response.status === 204 ? null : await response.json().catch(() => null)
    if (!response.ok) {
      if (response.status === 401 && token && sessionStorage.getItem(SESSION_KEY) === token)
        window.dispatchEvent(new Event('bf:expired'))
      throw new RequestError(response.status, data?.error || 'Request failed (' + response.status + ').')
    }
    if (response.status !== 204 && !data)
      throw new Error('The server returned an empty or unexpected response.')
    return data
  } catch (err) {
    if (controller.signal.aborted)
      throw new Error('The request timed out. Check the campaign before retrying.', { cause: err })
    if (err instanceof TypeError)
      throw new Error('Cannot reach BrandFlight. Check your connection and try again.', { cause: err })
    throw err
  } finally {
    clearTimeout(timeout)
    init.signal?.removeEventListener('abort', abort)
  }
}
export function post<T>(path: string, data: unknown, token?: string) {
  return request<T>(
    path,
    { method: 'POST', body: data instanceof FormData ? data : JSON.stringify(data) },
    token,
  )
}
