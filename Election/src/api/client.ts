import axios from 'axios'
import { demoAdapter } from './demoBackend'

// Static showcase (Netlify): no backend, so serve the API from the browser.
export const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

export const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL?.toString() ??
  (import.meta.env.DEV ? '' : 'http://localhost:8080')

export const api = axios.create({
  baseURL: apiBaseUrl,
  headers: { 'Content-Type': 'application/json' },
  ...(isDemoMode ? { adapter: demoAdapter } : {}),
})

