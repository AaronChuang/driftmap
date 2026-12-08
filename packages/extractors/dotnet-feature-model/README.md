---
description: "C# code models, EF Core columns and DI implementations joined (dotnet-feature-model)"
---

# .NET feature model — `dotnet-feature-model`

A shortcut for [`feature-model`](../feature-model/README.md) with only its
`dotnet` group: the inputs are that group's, written at the top level, and the
join, parts and output are the same.

| Input                             | Part                | Extractor                                                         |
| --------------------------------- | ------------------- | ----------------------------------------------------------------- |
| `projects`                        | `dotnet-code-N`     | [`dotnet-code-model`](../dotnet-code-model/README.md) per project |
| `contexts` (`{project, context}`) | `dotnet-schema-N`   | [`efcore-schema`](../efcore-schema/README.md) per context         |
| `applications`                    | `dotnet-services-N` | [`dotnet-di`](../dotnet-di/README.md) per application             |

`dotnet`, `configuration`, `runtime` and `framework` pass to every part.
`projections explore` fills the inputs from the repository: every `.csproj` but
test projects, every `*DbContext.cs` with its nearest project, and every project
with a `Program.cs` or `Startup.cs` beside it.

A repository with code in more than one language uses `feature-model`, with a
group for each.
