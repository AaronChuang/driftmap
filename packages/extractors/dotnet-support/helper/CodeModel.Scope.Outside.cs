using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Operations;

namespace Projections.Dotnet;

/// <summary>What one member's code runs or reaches outside the project: SQL statements, HTTP requests, mail and packages.</summary>
internal static partial class CodeModel
{
    private sealed partial class Scope
    {
        // Text known at compile time, following a local variable to the value it is declared with.
        private string? Text(IOperation? operation) => SqlText(operation, Initial);

        // The value a local is declared with, when nothing assigns it again; for `Uri.TryCreate(text, ..., out var
        // uri)`, the text.
        private IOperation? Initial(ILocalSymbol local)
        {
            IOperation? found = null;
            foreach (var operation in body)
            {
                switch (operation)
                {
                    case IVariableDeclaratorOperation declarator when SymbolEqualityComparer.Default.Equals(declarator.Symbol, local):
                        found = declarator.Initializer?.Value;
                        break;
                    case IInvocationOperation { TargetMethod: { Name: "TryCreate" } created } creating
                        when created.ContainingType.ToDisplayString() == "System.Uri"
                             && creating.Arguments.Any(argument => argument.Value is IDeclarationExpressionOperation { Expression: ILocalReferenceOperation declared }
                                 && SymbolEqualityComparer.Default.Equals(declared.Local, local)):
                        found = creating.Arguments[0].Value;
                        break;
                    case IAssignmentOperation { Target: ILocalReferenceOperation assigned } when SymbolEqualityComparer.Default.Equals(assigned.Local, local):
                        return null;
                }
            }
            return found;
        }

        // A call that leaves the process: an HTTP request, a sent mail, or an awaited call into a referenced
        // package (an SDK for another service). Repeats of the same call are told apart by their count.
        private void Contact(Outside contact)
        {
            var key = $"{contact.Category}|{contact.Label}";
            var nth = contacts[key] = contacts.GetValueOrDefault(key) + 1;
            var id = $"{ownerId}:external:{contact.Category}:{contact.Label}:{nth}";
            builder.Entities.Add(id);
            builder.Graph.Add(id, "external", contact.Label, new()
            {
                ["category"] = contact.Category,
                ["method"] = contact.Method,
                ["target"] = contact.Target,
                ["assembly"] = contact.Assembly,
            });
            builder.Link("contacts", ownerId, id, "external");
        }

        // An awaited call into a referenced package that is neither the framework nor a project of this repository.
        private Outside? Package(IOperation operation)
        {
            if (operation is not IInvocationOperation invocation) return null;
            var target = invocation.TargetMethod.ReducedFrom ?? invocation.TargetMethod;
            if (builder.Own(target) || builder.Sibling(target) || target.ContainingAssembly is not { } assembly || Framework(assembly.Name)) return null;
            if (target.ReturnType.OriginalDefinition.ToDisplayString() is not ("System.Threading.Tasks.Task" or "System.Threading.Tasks.Task<TResult>"
                or "System.Threading.Tasks.ValueTask" or "System.Threading.Tasks.ValueTask<TResult>")) return null;
            return new("package", $"{assembly.Name}: {target.ContainingType.Name}.{target.Name}", null, null, assembly.Name);
        }

        // A raw SQL statement this member runs, with the tables its text names when the text is known here. A
        // statement this member only passes on from a parameter belongs to the callers that supply it.
        private void Sql(string api, IOperation? argument, IMethodSymbol? via, IOperation site)
        {
            if (argument is not null && Unwrap(argument) is IParameterReferenceOperation { Parameter: var parameter }
                && method is not null && SymbolEqualityComparer.Default.Equals(parameter.ContainingSymbol, method)
                && Counterparts(Key(method)).Any(called.Contains))
                return;
            var text = Text(argument);
            // A statement read from a member (`target.Sql`) is one of the texts the code sets that member to.
            if (text is null && argument is not null && Unwrap(argument) is IMemberReferenceOperation { Member: var member }
                && assigned.TryGetValue(member.OriginalDefinition, out var texts))
            {
                foreach (var each in texts) Statement(each, true);
                return;
            }
            Statement(text, false);

            void Statement(string? statement, bool candidate)
            {
                var id = $"{ownerId}:sql:{++statements}";
                builder.Entities.Add(id);
                builder.Graph.Add(id, "sql", statement is null ? "SQL" : Summary(statement), new()
                {
                    ["api"] = api,
                    ["via"] = via is null ? null : Id(via),
                    ["text"] = statement,
                    ["tables"] = statement is null ? Array.Empty<string>() : Tables(statement),
                    ["candidate"] = candidate ? true : null,
                    ["line"] = site.Syntax.GetLocation().GetLineSpan().StartLinePosition.Line + 1,
                });
                builder.Link("runs", ownerId, id, "sql");
            }
        }
    }
}
