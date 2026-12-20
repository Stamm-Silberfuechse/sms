import { describe, expect, it } from 'vitest'
import { deviceChallenges, errorsFor, fieldLabel, initialValues, isShown, otherErrors, otpSecret, promptAnswer, promptFields } from './flows'

const field = (key: string, over = {}) => ({ field_key: key, label: key, type: 'text', required: true, placeholder: '', initial_value: '', sub_text: '', choices: null, order: 0, ...over })

describe('flows', () => {
  it('translates Authentik\'s English default labels only', () => {
    expect(fieldLabel(field('email', { label: 'Email' }))).toBe('E-Mail-Adresse')
    expect(fieldLabel(field('password_repeat', { label: 'Password (repeat)' }))).toBe('Neues Passwort wiederholen')
    expect(fieldLabel(field('email', { label: 'E-Mail' }))).toBe('E-Mail')
  })

  it('orders prompt fields and hides the user name, the language and hidden ones', () => {
    const challenge = { component: 'ak-stage-prompt', fields: [field('email', { order: 2 }), field('username', { order: 0, type: 'username' }), field('l', { order: 3, type: 'ak-locale' }), field('name', { order: 1 })] }
    const fields = promptFields(challenge)
    expect(fields.map(f => f.field_key)).toEqual(['username', 'name', 'email', 'l'])
    expect(fields.filter(f => isShown(f)).map(f => f.field_key)).toEqual(['name', 'email'])
  })

  it('starts from the current values, German for the language', () => {
    const values = initialValues([field('name', { initial_value: 'Anna' }), field('loc', { type: 'ak-locale' }), field('note', { type: 'alert_info' }), field('ok', { type: 'checkbox', initial_value: null })])
    expect(values).toEqual({ name: 'Anna', loc: 'de', ok: false })
  })

  it('keeps the user name equal to the e-mail address', () => {
    const challenge = { component: 'ak-stage-prompt' }
    expect(promptAnswer(challenge, { username: 'old@x.org', name: 'A', email: ' new@x.org ' })).toEqual({ component: 'ak-stage-prompt', username: 'new@x.org', name: 'A', email: 'new@x.org' })
    expect(promptAnswer(challenge, { password: 'x' })).toEqual({ component: 'ak-stage-prompt', password: 'x' })
  })

  it('finds messages per field and the rest', () => {
    const challenge = { component: 'c', response_errors: { password: [{ string: 'zu kurz' }], non_field_errors: [{ string: 'nicht erlaubt' }] } }
    expect(errorsFor(challenge, 'password')).toEqual(['zu kurz'])
    expect(errorsFor(null, 'password')).toEqual([])
    expect(otherErrors(challenge, ['password'])).toEqual(['nicht erlaubt'])
  })

  it('reads the secret of an otpauth address', () => {
    expect(otpSecret('otpauth://totp/A%3Ax?secret=ABCD&issuer=A')).toBe('ABCD')
    expect(otpSecret('kaputt')).toBe('')
  })

  it('offers the second factors the app can handle', () => {
    const challenge = { component: 'x', device_challenges: [{ device_class: 'totp', device_uid: '1', challenge: {} }, { device_class: 'duo', device_uid: '2', challenge: {} }] }
    expect(deviceChallenges(challenge).map(d => d.device_class)).toEqual(['totp'])
    const both = { component: 'x', device_challenges: [{ device_class: 'static', device_uid: '2', challenge: {} }, { device_class: 'totp', device_uid: '1', challenge: {} }] }
    expect(deviceChallenges(both).map(d => d.device_class)).toEqual(['totp', 'static'])
  })
})
