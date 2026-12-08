---
description: "Architecture, class, sequence, ERD and data-flow diagrams of a code model, drawn with Archify (archify)"
---

# Archify renderer

Presents a code model (`code-model/v0`) as architecture, class, sequence, ERD
and data-flow diagrams drawn with [Archify](https://github.com/tt-a1i/archify)'s
layout and drawing.

## Class diagram

The list on the left holds the model's types (in a comparison, the changed ones
first); the right side draws the chosen type with the types most strongly
related to it:

- supertypes and the types that call or request it above it,
- the types it holds beside it,
- the types it uses and its subtypes below it.

The chosen type shows every member; the others show the members it touches. In a
comparison, added, modified and removed types, members and relationships carry
Archify's change marks. A click on a type in the diagram highlights its
relationships and offers to focus on it.

## Sequence diagram

The list holds the model's entries (web actions, hosted services and page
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
The list and the breadcrumb move between levels; a namespace's types lead to
their class diagram.

## ERD

Needs a joined model with a database (`feature-model` with an ORM context). The
list holds the tables (in a comparison, the changed ones first); a table is
drawn with every column, between the tables its foreign keys refer to (above)
and the tables that refer to it (below), five at most in a row. "全部資料表"
draws every table by context with only its key columns, the columns a drawn
foreign key refers to and, in a comparison, the changed ones; a table whose side
holds more relationship ends than its height has room for shows every column. A
foreign key is optional when all its columns accept null and identifying when
they are all part of the primary key (the dashed line is a non-identifying one).
Columns, tables and foreign keys carry Archify's change marks.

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
of an entity type mapped to its table.

## Moving between diagrams

The side navigation switches between the three diagrams and, in a comparison,
says how much of each changed. A type or table picked anywhere (a card in any
diagram, or a list) opens its detail beside the diagram and stays selected in
every diagram that draws it. The detail links to the type's class diagram, its
namespace in the architecture diagram and the entries whose flow passes through
it, and lists its members (changed ones first); a member's declaration is read
from the host at the revision shown, as a line diff where the versions differ,
with its file and line.

Every change of diagram, or of what one centres on (a list, a link from the
detail, drilling down, setting a focus), is a step the toolbar's back button
returns from, naming the diagram and what it centred on; picking a card is not a
step.

## Archify inside the renderer

`vendor/archify` holds the part of Archify the class renderer needs, unchanged
except as `VENDOR.md` lists. Archify is written for Node; in the browser its
Node built-ins become the modules in `src/archify/shims` (`map.js` says which),
both in the Vite build and in the tests (`test/browser-modules.mjs`), so the
tests run the same module graph the browser does.

## Licence

This package's own code is MIT. `vendor/archify` is Apache-2.0 (see its
`LICENSE` and `NOTICE`).
