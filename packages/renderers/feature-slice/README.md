---
description: "From an entry point through calls and data to the columns a change writes (feature-slice)"
---

# Feature slice — `feature-slice`

Draws a joined feature model
([`feature-model`](../../extractors/feature-model/README.md)) as slices. In a
comparison, each entry point (a controller action, a hosted service) that
reaches a change is one slice; changes no entry reaches form one more. Without a
comparison, each entry point is a slice of what it calls.

A slice is three columns, tied together by selection:

- **流程**: the calls from the entry, in call order, through the implementations
  the container picks, to what the changes call on. Changed members and calls
  are marked.
- **資料對應**: values copied between members (`source → target`) and constants
  set (`target = value`) in the slice.
- **資料庫**: per table, the columns the slice writes, the EF Core operations on
  it, and raw SQL statements with the tables their text names.
