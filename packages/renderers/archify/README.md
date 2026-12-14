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
diagram shown, except on the change summary and the analysis, which read the
whole model whatever the scope: a scope chosen on them opens in the architecture
diagram. The tabs under it say how many of what each diagram lists the scope
holds (in a comparison, how many of them changed): the class diagram its types,
the sequence and data-flow diagrams the entries its types declare, the ERD the
tables its types map to. A link to a type or an entry outside the scope moves
the scope to its namespace; picking something never does. Back and forward (‹ ›,
⌘[ and ⌘], or Alt with the arrows) step between the places visited.

The structure beside the diagrams lists the projects, open along the way to the
scope down to its namespace's types; choosing a project or namespace there makes
it the scope, and a type opens its class diagram. A project goes by a short
name, its C# project's or its build file's folder (`ClientApp`), tagged with its
language (C#, TS, Java, Python, Go); a namespace by what it adds to its project,
less what all its siblings share; each whole name is its title. In a comparison,
a project or namespace whose types changed says how many after its count, as the
tabs do (`∼2`), and all projects how many projects changed; the order stays the
model's, so a comparison never moves a row. The tree is one tab stop: ↑ and ↓
move between its rows, → opens a row or goes into it, ← closes it or goes to the
row holding it, Home and End go to the first and last, and Enter or Space
chooses the row. Below all projects, the lists can hold every project's items
instead of the scope's ("全部專案"). The details keep their column with nothing
picked, so picking never moves the diagram; those of a picked type say where it
is relative to its project, and each of their sections folds away, remembered
for the next visit.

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

It opens on what to look at first: the HTTP routes removed or re-signed (with
how many other entries call each), then the public API changed (the members of
pages' components and directives are the pages', not an API), the tables and
columns changed, the new cycles and the new dependencies between namespaces,
each kind by how many entries' flows pass it, the first eight, each opening
where it is shown (a route's sequence, a member in its class, a table in the
ERD, the rest in the analysis), with how many more wait in the analysis (that
link opens the finding the rest begin in, the public API's for routes and API).
A row opened turns muted and says 「已看」, and the heading counts them over the
whole queue (「已看 N／M · 按 n、p 逐項看」, with 「重設已看」 once any is
seen);
「列出其餘 N 項」 lists the rest in place. n and p, from anywhere outside a text
field, open the next and previous item through the whole queue, past the eight
shown first; away from the summary a bar at the diagram's foot says which it is
(「第 4／14 項」, 「最後一項」 at the end), announced as it changes and taking
the focus at each step, with the way to the previous and next and back to the
summary. Its place follows the view, going back and forward included; on a view
the queue doesn't hold it says so and p returns to the item last opened. A
method or public member whose signature changed is 「簽章改變」 everywhere, the
analysis's tables included. In a comparison the tabs start with the change
summary, which the renderer opens on (it is not offered for a single revision).
It counts what changed at each layer: projects and namespaces that hold a
changed type, then types, members, tables and columns added, modified and
removed (a type or table whose own row is unchanged but holds a change counts as
modified), each out of how many there are and opening the diagram that shows
them with its list on the changed ones. Two more cards count what the analysis
found the change did to the architecture: the dependency cycles it added,
modified and resolved, out of how many there are, and the dependencies between
namespaces it added and removed; both open the analysis tab, whose tab says too
how many of its cycles changed. Only the layers the change touched have a card;
those it left alone are named together on one line under them
("沒有變化：資料表、欄位…"). Below, the entries whose flow reaches a change are
listed by kind (web actions, background work, UI events), the riskiest first as
the entry list orders them, each opening its sequence diagram and saying what
happened to it (removed, re-signed, added, changed directly, or how many changes
its flow passes). When the extraction found no entries at all (a language or
project whose entries aren't extracted), the summary says so rather than that no
flow reaches the changes.

## Class diagram

The list on the left holds the scope's types by project, then namespace, folded
but for the way to the type chosen (all open while searching), one tab stop
moved through as a tree, as the entry list is. The diagram opens at a legible
size (90% at least, fitted to its width), centred on the type. With no type
chosen, a single revision starts at the working type most entries pass through
(not a static utility, a data object or an interface), and says so; a comparison
starts at its first change. The right side draws the chosen type with the types
most strongly related to it:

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

## Entries

The sequence diagram, the data flow and the feature slices are three views of
one entry, and their tabs stand together under the entries' count ("入口 667").
They share one list: the scope's entries by kind (Web APIs, background work, UI
events), then by the type they belong to, each with how many it holds and, in a
comparison, how many changed (`∼N`). The groups fold, all but the way to the
entry chosen; a search (by name, route or owner) opens every group it leaves
anything in. The list is one tab stop moved through as a tree: ↑ and ↓ step, ←
and → close and open, Enter chooses. Choosing an entry keeps the view shown, and
switching views keeps the entry.

Beside them the entry is the subject of the details: its kind, its route or
trigger, the tables its flow writes (each opening the ERD), how many
participants and messages its flow has, its three views (the one shown marked)
and its owner (opening the class diagram). A card picked in a view is inspected
under the entry: first its part in this flow (who calls it and what it calls),
then its own details and relationships; ✕ or Esc closes it, and a pick the
entry's flow doesn't reach is not shown there.

In a comparison the list reads the riskiest first: entries removed, then
re-signed, then added, then changed directly (the entry itself or its owner
type), then those whose flow only passes through a change, the more changes the
earlier; "只看直接改到的" leaves out the last. An entry whose signature changed
is one entry, re-signed, rather than one removed and one added (the same owner,
name and route), here, in the summary and in the analysis. Each row says what
happened to it before its route ("簽章改變", "直接改到", "經過 3 處變更"), and
the entry's details list "變了什麼": directly, and along its flow (as deep as a
sequence follows it), each change a row that inspects its member, its code
before and after; a changed signature shows word by word what it lost and
gained.

## Sequence diagram

The diagram opens fitted to its width but never below 90%, where Archify's
smallest text stays legible, and scrolls down its messages rather than shrinking
to show them all; "符合畫面" returns to that. A note under a message names the
first two data objects or utility calls and how many more ("… 等 5 項"). It
draws the flow from the entry chosen: each call from one type to another, a
request from a page to a web action, an outside service and a database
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
The structure tree (folded to its heading on the change summary and the
analysis, which read the whole model) and the scope bar move between levels (the
tree takes the whole column here, as no list repeats what it holds); a
namespace's types lead to their class diagram. The details column says what the
project or namespace picked is (a project with its language), else the scope
drawn: how many types it holds and, in a comparison, how many changed, and what
it holds one level down, the first twelve, each a way in.

## ERD

Needs a joined model with a database (`feature-model` with an ORM context). The
list holds the scope's tables by their ORM context, as a tree like the others. A
single revision opens on the table the most foreign keys run to or from (a
comparison on its first changed table), its neighbourhood at a legible size and
centred on it; a table is drawn with every column, between the tables its
foreign keys refer to (above) and the tables that refer to it (below), five at
most in a row. "全部資料表" (below all projects, "這個範圍的資料表") draws every
table of the scope by context with only its key columns, the columns a drawn
foreign key refers to and, in a comparison, the changed ones; a table whose side
holds more relationship ends than its height has room for shows every column. A
foreign key is optional when all its columns accept null and identifying when
they are all part of the primary key (the dashed line is a non-identifying one).
Columns, tables and foreign keys carry Archify's change marks.

## Data flow

Read up close, as the sequence is (fitted to its width at 90% at least), where
the values of the entry chosen go: from the types that only give values (request
and DTO types), through the types that process them, into the entity types
mapped to tables, and into those tables, with the ORM writes (`Add`, `Update`)
on them. A line carries the member or column it moves, or how many. Each stage
shows its busiest five boxes (the changed ones first) and folds the rest; values
that run back to an earlier stage, such as a response filled from an entity, are
counted rather than drawn. A line Archify cannot place clear of the boxes is
left out and counted.

A table's detail lists its columns as its card in the ERD does (primary keys,
then foreign keys, each marked, then the rest as declared; the changed ones
first in a comparison), all of them, and the entries whose flow writes each
column: they reach a member that writes a property mapped to it, or an ORM write
of an entity type mapped to its table. The entry list can be narrowed to the
entries that write one table ("寫入資料表"), which the table's detail also
opens. An entry whose flow writes no data has no data flow, and says so.

## Feature slices

The **功能切片** tab draws a joined feature model
([`feature-model`](../../extractors/feature-model/README.md)) as the slice of
the entry chosen in the entry list: what it calls, the data it fills and what it
writes, its changes marked in a comparison.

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

The flow gets twice the room of the other two columns; in a narrow window it
takes the width above, and the other two share the row below. Its tree is
indented at most eight levels, with a guide line per level, and keeps each step
on one line, a long name cut short with its whole name as its title.

A click on an item picks it where it was clicked, frames the same member where
the flow shows it again in dashes and what its data flows into or out of in a
thin line, and picks it in the view as well: a member's type with the member, a
table with the column. The details beside the diagram then show it, with its
code at the revision shown.

## Analysis

The analysis tab says where to look first, not how good the code is: it gives no
score. It is laid out like the diagrams: its findings are listed beside it, the
one chosen fills the area, and a type or method named there opens in the details
on the other side. ↑ and ↓ move through the list.

It has two views. A single revision shows how the project stands; a comparison
opens on what the change did, with a switch above the list to the project's
view. Each view starts with an **overview**: a few numbers as cards, each
opening the finding it counts, and the thresholds they are counted by.

**This change** (a comparison), in the order a review needs it:

- **Spread and reach**: the namespaces it touched, with the types and members it
  added, modified and removed in each, and the projects they are in; and the
  namespaces depending on those, directly or not, which it may reach, each with
  how many entries pass it, opening the entry list narrowed to them. These are
  what a line-by-line review misses most.
- **Structure**: the dependencies between namespaces it added and removed, and
  the cycles it added, changed (with the members a cycle took in and let go) and
  resolved, level by level.
- **Interfaces**: the public types it added or removed (one change each, their
  members with them, and where each is), the public members of types both
  revisions have that it added, removed or re-signed (a removed member and an
  added one of its name are one re-signed, its signature diffed word by word),
  and the tables it added, removed or changed, with each changed column's type.
  The members of pages' components and directives are folded apart from the
  public API, which the overview's card counts alone.
- **Complexity**: the methods that grew by 10 lines or 3 calls or more (new
  methods of 50 lines or more count too).

Its scale counts files, types and members by their declarations, not diff lines.

**The project**:

- **Cycles between modules**: between projects and between namespaces or
  folders, one row each, and later the **finer cycles** between types and
  methods. A cycle shows as its path (`A ⇄ B`, or `A → B → C → A`), a sentence
  saying what it is, and the step with the fewest type relationships behind it,
  where breaking the cycle starts (named only when the steps differ). A cycle of
  two to five nodes is drawn as a ring, its arrows numbered with their
  relationships. Every step is listed with its count as a bar; the step chosen
  (the thinnest at first) lists the relationships it comes from (a field or
  property, a use, inheritance or an implementation, the first 100). When more
  nodes depend on each other in the same set than the path passes, the detail
  says so and lists them (the first 60, and how many more).
- **Coupling**: the hub namespaces, both depended on and depending (by Ca × Ce);
  every namespace in a table sortable by any column: how many depend on it (Ca),
  how many it depends on (Ce), its instability `I = Ce ÷ (Ca + Ce)`, its reach
  (how many depend on it directly or not) and its types and members; and the
  types depending on the most types and most depended on.
- **Size**: the longest methods (with how many reach 50 lines), the methods
  calling the most, the types with the most members, and the types nothing in
  the model uses (possibly unused: reflection, injection or a framework may use
  them).
- **Entities**: types mapped to tables that refer to each other, such as EF Core
  navigation properties both ways, are usual for an ORM, so they are one row of
  their own and left out of the type cycles. A model without tables has none.

Only names that say so leave the analysis: a project or namespace opens in the
architecture diagram, marked "Architecture" on it or, in a table, in its
column's head. The view and the finding shown are kept with the place, so going
back returns to them. The numbers come from the model the extractors already
write — lines from a declaration's evidence, calls from the call flows — so a
method an extractor doesn't locate has no line count. History (hot spots, change
coupling), diff lines, packages and layering rules are not read.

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

In a window up to 1,200px wide, the details give their column to the diagram
while they have nothing to show (no entry view, nothing picked), and take it
back with the first pick.

Under a picked type's details, its relationships list the types that use it and
the types it uses, each with the kind of relationship and where it is, changed
relationships first, each list scrolling on its own. A click on one frames where
the diagram draws it (its own card, else the card of the namespace, project or
"other" box that holds it) and scrolls it into view, leaving the pick, the
details and the panel as they are; its arrow, or a double click, goes to it: it
is picked, or in the class diagram becomes the focus. They sit in the details
column, so the diagram keeps its height; they fold away and stay folded on later
visits.

Every change of diagram, or of what one centres on (a list, a link from the
detail, drilling down, setting a focus), is a step the toolbar's back button
returns from, naming the diagram and what it centred on; picking a card is not a
step.

In a comparison, a list (types, entries, tables) whose items it changed none of
says so above its search, rather than offering only its changed ones. In a
comparison only a change colors the diagrams: a box nothing changed draws its
kind (back end, database, a table's domain, a key's badge) in neutrals, so
green, amber and red there always mean added, modified and removed; a single
revision keeps the kinds' colors. ⌘K says 「有變更」 on a changed result in
words as well as by its edge, and Esc gives the focus back to what opened the
box.

## Finding by name

⌘K (Ctrl+K), or **搜尋** in the scope bar, opens a box to type a name in: it
finds the model's types, entries, tables, namespaces and projects, every word of
the query in the name or where the item is, whole names first, then names that
start with it, then names with a word that does. Enter goes there: a type to its
class diagram, an entry to its sequence diagram, a table to the ERD, a namespace
or project to its architecture. In a comparison the box opens on what changed.
With nothing typed it lists the places visited last, newest first, so going back
to one is a keystroke.

## Keys

**?** (or the **?** button beside the search) opens a sheet of every key, by
where it works; Esc or ? closes it. The tabs are one tab stop: ← and → move to
the previous or next tab, Home and End to the first or last. A diagram is one
tab stop too, its first card until the arrows move between its cards in the
order they are drawn; Enter picks the card focused. In a tree, keyboard focus is
a dashed ring, apart from the solid edge of the row chosen. In a comparison, n
and p step through the change summary's 「先看這些」.

## Reading a large diagram

A diagram opens whole while its text stays readable at that size (90% at least,
and more until the size most of its text is set at reaches 11px on screen), else
at that readable size (every project at once opens whole, the system's shape at
a glance), centred on its subject where it has one (one taller than the view
starting just under the zoom controls), the rest scrolling; only every table at
once (the ERD's overview) always opens whole. The toolbar says which: "可讀大小"
(that readable fit) and "整張圖" (all of it in the view, its text perhaps too
small), each pressed only while it is the zoom shown, and "部分在畫面外" while
part of the diagram lies outside the view. Each zooms from 10% to 300% with the
toolbar's buttons, the keys `+`, `-` and `0` (back to fitted), or ⌘/Ctrl with
the wheel or a pinch around the pointer, and moves with a mouse drag in any
direction. While less than 60% of it is in view, a minimap (off until the
toolbar's button shows it, so it covers nothing) shows where the view is and
moves it with a click or drag. A label never breaks inside itself; in a view too
narrow for the whole bar, the minimap and the export move behind
「…」, and in a window 1200px wide or less each side column the reader hasn't
resized starts narrower (224px and 288px), so at the 1024px floor the diagram
keeps half the window. A card's name cut short is shown whole beside the pointer
while it is over the card, and names in the lists and the detail wrap where
their words meet (`OrderService` after `Order`, a path after a `/`).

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
