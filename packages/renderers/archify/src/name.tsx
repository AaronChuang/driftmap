import {Fragment} from 'react'

/** Where a code name may wrap: before a capital that follows a lower-case letter or digit, and after `.` `_` `/` `:` `-`. */
const breaks = /(?<=[\p{Ll}\p{Nd}])(?=\p{Lu})|(?<=[._/:-])/u

/**
 * A code name that wraps at its word boundaries (`OrderHistory` / `BackgroundService`, `Shop.` / `Api.` / `Web`)
 * rather than being cut off, and only mid-word when a part alone is wider than the space.
 */
export function Name({text}: {text: string}) {
  let offset = 0
  const parts = text.split(breaks).map(part => {
    const at = offset
    offset += part.length
    return {part, at}
  })
  return (
    <>
      {parts.map(({part, at}) => (
        <Fragment key={at}>
          {at ? <wbr /> : null}
          {part}
        </Fragment>
      ))}
    </>
  )
}
