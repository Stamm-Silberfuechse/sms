import { describe, expect, it } from 'vitest'
import { isNetworkError, returnPath } from './offline'

describe('isNetworkError', () => {
  it('knows what browsers say when the server is out of reach', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(true)
    expect(isNetworkError(new TypeError('Load failed'))).toBe(true)
    expect(isNetworkError({ message: 'TypeError: Failed to fetch', code: '' })).toBe(true)
  })

  it('does not take answers of the server for a missing connection', () => {
    expect(isNetworkError({ message: 'permission denied for table persons', code: '42501' })).toBe(false)
    expect(isNetworkError(new Error('Das hat nicht geklappt.'))).toBe(false)
    expect(isNetworkError(null)).toBe(false)
  })
})

describe('returnPath', () => {
  it('goes back to pages of the app only', () => {
    expect(returnPath('/termine/1?x=2')).toBe('/termine/1?x=2')
    expect(returnPath('https://evil.example')).toBe('/')
    expect(returnPath('//evil.example')).toBe('/')
    expect(returnPath('/offline')).toBe('/')
    expect(returnPath(undefined)).toBe('/')
  })
})
