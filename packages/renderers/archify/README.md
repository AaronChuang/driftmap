---
description: "Architecture, class, sequence, ERD and data-flow diagrams and feature slices of a code model, drawn with Archify (archify)"
---

# Archify renderer

Presents a code model (`code-model/v0`) as architecture, class, sequence, ERD
and data-flow diagrams drawn with [Archify](https://github.com/tt-a1i/archify)'s
layout and drawing, and as feature slices.

## Scope and navigation

Every diagram looks at one scope: all projects, a project, or a namespace. The
bar over the diagrams shows it from all projects down; each level's ▾ lists the
others at that level, and the last one's ▾ what the scope holds (a namespace's
types open their class diagram). Choosing there changes the scope and keeps the
diagram shown. The tabs under it say how many of what each diagram lists the
scope holds (in a comparison, how many of them changed): the class diagram its
types, the sequence and data-flow diagrams the entries its types declare, the
ERD the tables its types map to. A link to a type or an entry outside the scope
moves the scope to its namespace; picking something never does. Back and forward
(‹ ›, ⌘[ and ⌘], or Alt with the arrows) step between the places visited.

The structure beside the diagrams lists the projects, open along the way to the
scope down to its namespace's types; choosing a project or namespace there makes
it the scope, and a type opens its class diagram. A project goes by a short
name, its C# project's or its build file's folder (`ClientApp`), tagged with its
language (C#, TS, Java, Python, Go); a namespace by what it adds to its project,
less what all its siblings share; each whole name is its title. Below all
projects, the lists can hold every project's items instead of the scope's
("全部專案"). The details keep their column with nothing picked, so picking
never moves the diagram; those of a picked type say where it is relative to its
project, and each of their sections folds away, remembered for the next visit.

## Driftmap's own page

`driftmap/` builds the same view as a page of its own (`npm run build` makes
`driftmap/dist`), which Driftmap's desktop app shows instead of the viewer's
page unless its File menu says otherwise. It asks the repository's viewer
server, through the app, to extract the projection at the working tree, shows
the last extraction meanwhile with how far the new one has got, and draws the
view with no host frame around it: the app's way back to the repositories and
the extraction's status sit in its scope bar. The menu at the bar's end compares
instead: the uncommitted changes, the branch's changes since the default branch,
a recent commit with the working tree, or any two branches, tags or commits
named in its form, from where they parted (their merge base, which the app finds
with Git) unless told otherwise. The server extracts both with the working
tree's definition and compares them, and the view opens on the change summary.
When the working tree, the definitions or the extractor change, the page
extracts or compares again on its own, the last result staying up meanwhile; a
pair of commits stays as it is. The corner where a running extraction says how
far it has got then says how long the last one took, opening to each part's
time: a part under a second most likely came from the cache.

## Change summary

In a comparison the tabs start with the change summary, which the renderer opens
on (it is not offered for a single revision). It counts what changed at each
layer: projects and namespaces that hold a changed type, then types, members,
tables and columns added, modified and removed (a type or table whose own row is
unchanged but holds a change counts as modified), each out of how many there are
and opening the diagram that shows them with its list on the changed ones.
Below, the entries whose flow reaches a change are listed by kind (web actions,
background work, UI events), each opening its sequence diagram; an entry that is
itself new or gone says so.

## Class diagram

The list on the left holds the scope's types (in a comparison, the changed ones
first); the right side draws the chosen type with the types most strongly
related to it:

- supertypes and the types that call or request it above it,
- the types it holds beside it,
- the types it uses and its subtypes below it.

The chosen type shows every member; the others show the members it touches. In a
comparison, added, modified and removed types, members and relationships carry
Archify's change marks. A click on a type in the diagram highlights its
relationships and offers to focus on it.

### Possibly unused code

The class diagram points out code nothing in the model reaches, as a hint to
check rather than a verdict: the model sees calls, reads and writes in the
project's own code, not reflection, configuration or callers outside it.

- **Members**: a private or internal member that no call, request, read, write
  or assignment reaches is drawn dimmed (the toolbar's switch turns it off and
  says how many are drawn). Constructors, entries, members a framework calls by
  name (Go's `init` and `main`, Java serialization hooks, Python's `__dunder__`
  methods, Angular's `ng…` hooks), members declared in a supertype, and members
  with an annotation or decorator other than the neutral ones (`Override`,
  `Deprecated` and the like) are never counted.
- **Types**: a type that no other type calls, reads, refers to in a member's
  signature or type, or implements an interface for, is tagged "未被引用？" in
  the list, which can show only those. Modules, decorators, annotated types,
  implementations of a referenced interface and types with entries or
  convention-named methods are left out.

## Sequence diagram

The list holds the scope's entries (web actions, hosted services and page
events; in a comparison, the ones whose flow reaches a change first). The
diagram draws the flow from the chosen one: each call from one type to another,
a request from a page to a web action, an outside service and a database
statement, in the order they happen. A call within one type draws no message of
its own, but its calls follow; an interface call goes on in its one
implementation; the same call made again straight after reads `×n`. Data objects
the flow creates (records, enums, classes of fields and properties) and utility
classes it calls (static classes) are noted under the message they happen in
rather than drawn as participants (`建立 AttachmentInfo · LogText.Clean() ×3`).
The participants filter in the toolbar chooses which participants are drawn, by
participant and across entries: an unchecked one is noted the same way, and its
own calls are drawn from the participant that called it. The entry's type and
the web actions its requests reach are always drawn.

A flow can also start from any method that calls something, not only an entry: a
member's code in the detail offers "從這裡畫循序圖", for code no framework marks
as an entry (a scheduled job, a message handler) or to follow a changed method
down without starting from a web action. The method is shown above the entries
until the reader returns to them.

## Architecture diagram

The projects, the namespaces of one project (a TypeScript project's folders), or
the types of one namespace, with the projects, namespaces, database and outside
services they reach or are reached from. Each line carries how many calls it
stands for (`HTTP · n` for requests from pages to web actions; in a comparison,
how many were added and removed). The renderer places the boxes itself, in bands
along the calls (what calls in above, what is called below, the database and
outside services last), so Archify only routes the lines; to keep that quick and
legible it draws the busiest twelve inner and six outer boxes (the rest as one
each) and the busiest 24 lines. A label Archify finds overlapping is dropped,
and a line it cannot route is tried with the boxes spread wider, then left out.
The list and the scope bar move between levels; a namespace's types lead to
their class diagram.

## ERD

Needs a joined model with a database (`feature-model` with an ORM context). The
list holds the scope's tables (in a comparison, the changed ones first); a table
is drawn with every column, between the tables its foreign keys refer to (above)
and the tables that refer to it (below), five at most in a row. "全部資料表"
(below all projects, "這個範圍的資料表") draws every table of the scope by
context with only its key columns, the columns a drawn foreign key refers to
and, in a comparison, the changed ones; a table whose side holds more
relationship ends than its height has room for shows every column. A foreign key
is optional when all its columns accept null and identifying when they are all
part of the primary key (the dashed line is a non-identifying one). Columns,
tables and foreign keys carry Archify's change marks.

## Data flow

The entries whose flow writes data, and for the chosen one where its values go:
from the types that only give values (request and DTO types), through the types
that process them, into the entity types mapped to tables, and into those
tables, with the ORM writes (`Add`, `Update`) on them. A line carries the member
or column it moves, or how many. Each stage shows its busiest five boxes (the
changed ones first) and folds the rest; values that run back to an earlier
stage, such as a response filled from an entity, are counted rather than drawn.
A line Archify cannot place clear of the boxes is left out and counted.

From the other side, a table's detail lists the entries whose flow writes each
column: they reach a member that writes a property mapped to it, or an ORM write
of an entity type mapped to its table. The sequence and data-flow lists can be
narrowed to the entries that write one table ("寫入資料表"), which the table's
detail also opens.

## Feature slices

The **功能切片** tab draws a joined feature model
([`feature-model`](../../extractors/feature-model/README.md)) as slices. In a
comparison, each entry point (a controller action, a hosted service) that
reaches a change is one slice; changes no entry reaches form one more. Without a
comparison, each entry point is a slice of what it calls. Below the projects,
the tab lists the slices the scope touches: an entry's when the entry or a
change on its way lies in the scope, one without an entry when a change of it
does; "全部專案" lists them all.

A slice is three columns, tied together by selection:

- **流程**: the calls from the entry, in call order, through the implementations
  the container picks, to what the changes call on. Changed members and calls
  are marked.
- **資料對應**: values copied between members (`source → target`) and constants
  set (`target = value`) in the slice.
- **資料庫**: per table, the columns the slice writes, the EF Core operations on
  it, and raw SQL statements with the tables their text names; an outside call
  once however many members make it, a request by its method and path with its
  host quieter.

The flow gets twice the room of the other two columns, and the entries fold to a
sliver. Its tree is indented at most eight levels, with a guide line per level,
and keeps each step on one line, a long name cut short with its whole name as
its title.

A click on an item picks it where it was clicked, frames the same member where
the flow shows it again in dashes and what its data flows into or out of in a
thin line, and picks it in the view as well: a member's type with the member, a
table with the column. The details beside the diagram then show it, with its
code at the revision shown.

## Analysis

The analysis tab lists what an engineer reviewing the code, or the work of an AI
agent, would want to know first:

- **Dependency cycles** at four levels: projects, namespaces or folders, types,
  and methods calling each other. Each cycle is written as a shortest way around
  it, `A ⇒ B ⇒ C ⇒ A`; when more nodes depend on each other in the same set,
  they are listed under it. Under each cycle, every step lists the type
  relationships it comes from (a field or property, a use, inheritance or an
  implementation), so a cycle between projects or namespaces can be traced to
  the code that makes it, or to a relationship an extractor resolved to the
  wrong type. Namespaces show the project they are in, since different projects'
  namespaces often share a name.
- **Navigations between entities**: types mapped to tables that refer to each
  other, such as EF Core navigation properties both ways, are usual for an ORM,
  so they are listed apart, folded, and left out of the type cycles.
- **Methods**: how many there are, how many reach 50 lines, the longest ones and
  the ones calling the most methods.
- **Types**: those with the most members, those depending on the most types
  (fan-out) and those most depended on (fan-in).
- **Namespace coupling**: for each namespace, how many outside it depend on it
  (Ca), how many it depends on (Ce), and its instability `I = Ce ÷ (Ca + Ce)`. A
  namespace with a high Ca and an instability near 1 spreads its changes
  furthest.

In a comparison the tab starts with what the change did: the cycles it added or
grew, the cycles it resolved, the methods that grew by 10 lines or 3 calls or
more (new methods of 50 lines or more count too), and the dependencies between
namespaces that weren't there before.

A type or method name picks it and shows its code; a namespace or project name
opens it in the architecture diagram. The numbers come from the model the
extractors already write — lines from a declaration's evidence, calls from the
call flows — so a method an extractor doesn't locate has no line count.

## Moving between diagrams

The side navigation switches between the three diagrams and, in a comparison,
says how much of each changed. A type or table picked anywhere (a card in any
diagram, or a list) opens its detail beside the diagram and stays selected in
every diagram that draws it. The detail links to the type's class diagram, its
namespace in the architecture diagram and the entries whose flow passes through
it, and lists its members (changed ones first); a member's declaration is read
from the host at the revision shown, as a line diff where the versions differ,
with its file and line. The detail also opens the whole file the type is
declared in, scrolled to its declaration, as the file's line diff in a
comparison (the first 2,000 lines, the most the host reads at once).

Under the diagram, a picked type's relationships list the types that use it and
the types it uses, each with the kind of relationship and where it is, changed
relationships first, each list scrolling on its own. A click on one frames where
the diagram draws it (its own card, else the card of the namespace, project or
"other" box that holds it) and scrolls it into view, leaving the pick, the
details and the panel as they are; its arrow, or a double click, goes to it: it
is picked, or in the class diagram becomes the focus. The panel keeps its height
while open, folds away, and stays folded on later visits.

Every change of diagram, or of what one centres on (a list, a link from the
detail, drilling down, setting a focus), is a step the toolbar's back button
returns from, naming the diagram and what it centred on; picking a card is not a
step.

## Finding by name

⌘K (Ctrl+K), or **搜尋** in the scope bar, opens a box to type a name in: it
finds the model's types, entries, tables, namespaces and projects, every word of
the query in the name or where the item is, whole names first, then names that
start with it, then names with a word that does. Enter goes there: a type to its
class diagram, an entry to its sequence diagram, a table to the ERD, a namespace
or project to its architecture. In a comparison the box opens on what changed.

## Reading a large diagram

Every diagram opens fitted to the pane and centred. It zooms from 10% to 300%
with the toolbar's buttons, the keys `+`, `-` and `0` (back to fitted), or
⌘/Ctrl with the wheel or a pinch around the pointer, and moves with a mouse drag
in any direction. While less than 60% of it is in view, a minimap (which a
toolbar button hides) shows where the view is and moves it with a click or drag.
A card's name cut short is shown whole beside the pointer while it is over the
card, and names in the lists and the detail wrap where their words meet
(`OrderService` after `Order`, a path after a `/`).

A picked card offers two more actions: zooming onto it and the cards it is
joined to, and tracing a route from it to another card picked next, along the
lines where it can, against them where it can't, and either way as a last
resort; the route's cards are named in a line above the diagram until it is
cleared (`Esc`).

The list and the detail beside the diagram can each be hidden and dragged wider
or narrower; their widths and whether they are hidden are remembered per
browser.

## Archify inside the renderer

`vendor/archify` holds the part of Archify the class renderer needs, unchanged
except as `VENDOR.md` lists. Archify is written for Node; in the browser its
Node built-ins become the modules in `src/archify/shims` (`map.js` says which),
both in the Vite build and in the tests (`test/browser-modules.mjs`), so the
tests run the same module graph the browser does.

## Licence

This package's own code is MIT. `vendor/archify` is Apache-2.0 (see its
`LICENSE` and `NOTICE`).
