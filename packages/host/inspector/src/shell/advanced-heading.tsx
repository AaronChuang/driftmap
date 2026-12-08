/** The "Advanced" heading a projection list shows above its first advanced item (`position` in `items`). */
export function AdvancedHeading({items, position}: {items: readonly {advanced?: boolean | undefined}[]; position: number}) {
  if (!items[position]?.advanced || items[position - 1]?.advanced) return null
  return (
    <div
      role="presentation"
      className="pj:mt-1 pj:border-t pj:px-2 pj:pt-2 pj:pb-1 pj:text-[11px] pj:font-semibold pj:text-muted-foreground"
    >
      Advanced
    </div>
  )
}
