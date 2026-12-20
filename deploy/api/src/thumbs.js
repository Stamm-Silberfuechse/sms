// Smaller copies of stored images, made on the server for what the browser didn't make: uploads from before the
// copies existed. The browser creates them for new uploads (src/utils/images.ts), with the same names and sizes:
//   avatars  <id>.jpg  ->  <id>-sm.jpg  (128 px square)
//   gallery  <id>.jpg  ->  <id>-md.jpg (1024 px), <id>-thumb.jpg (480 px)
import sharp from 'sharp'

export const VARIANTS = {
  avatars: [{ suffix: '-sm', size: 128, square: true, quality: 80 }],
  gallery: [{ suffix: '-md', size: 1024, quality: 80 }, { suffix: '-thumb', size: 480, quality: 75 }],
}

const COPY = /-(?:sm|md|thumb)\.jpg$/i

/** an original is a .jpg that is not itself a smaller copy */
export const isOriginal = name => /\.jpg$/i.test(name) && !COPY.test(name)

export const variantName = (name, suffix) => name.replace(/\.jpg$/i, `${suffix}.jpg`)

/** [{ name, variant }] for every original of the bucket that lacks one of its copies */
export function missingVariants (bucket, names) {
  const have = new Set(names)
  return (VARIANTS[bucket] ?? []).flatMap(variant => names
    .filter(name => isOriginal(name) && !have.has(variantName(name, variant.suffix)))
    .map(name => ({ name, variant })))
}

/** JPEG of the image at the size of the variant (orientation applied; avatars cropped to a square) */
export function makeVariant (buffer, { size, square, quality }) {
  const image = sharp(buffer).rotate()
  return (square
    ? image.resize(size, size, { fit: 'cover' })
    : image.resize(size, size, { fit: 'inside', withoutEnlargement: true })
  ).jpeg({ quality }).toBuffer()
}
