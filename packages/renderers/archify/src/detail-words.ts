// The words the detail panels share.
import {t} from './words.js'

/** A status in words, for a changed type, member, table or column. */
export const changeWords = (): Record<string, string> => ({
  added: t('新增', 'Added'),
  removed: t('移除', 'Removed'),
  modified: t('修改', 'Modified'),
})

/** The button that lists all of a long list or only its first few. */
export const listToggle = (all: boolean, count: number, first: number) =>
  all ? t(`只列前 ${first} 個`, `First ${first} only`) : t(`列出全部 ${count} 個`, `All ${count}`)
