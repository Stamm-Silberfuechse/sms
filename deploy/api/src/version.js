// The server's version: <year>.<month>.<day>+<iteration of the day> (scripts/version.sh, handed in by the build as SMS_VERSION) and
// the commit. Outside the image (tests, development) there is none: "0.0.0".
const [base, build = ''] = (process.env.SMS_VERSION || '0.0.0').split('+')

export const serverVersion = {
  base,
  build,
  commit: process.env.SMS_COMMIT ?? '',
}
