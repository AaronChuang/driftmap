using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Operations;

namespace Projections.Dotnet;

/// <summary>What one member's code does, operation by operation.</summary>
internal static partial class CodeModel
{
    /// <summary>The EF Core calls that write an entity.</summary>
    private static readonly HashSet<string> Persisting = new(StringComparer.Ordinal)
    {
        "Add", "AddAsync", "AddRange", "AddRangeAsync", "Update", "UpdateRange", "Remove", "RemoveRange", "Attach", "AttachRange",
        "ExecuteUpdate", "ExecuteUpdateAsync", "ExecuteDelete", "ExecuteDeleteAsync",
    };

    /// <summary>
    /// One member's body, or one field's or property's initializer: the members it calls, reads, writes and assigns, the
    /// entities it persists, and the SQL it runs and the calls it makes that leave the process.
    /// </summary>
    private sealed partial class Scope
    {
        private readonly Builder builder;
        private readonly Dictionary<IMethodSymbol, (string Api, int Ordinal)> relays;
        private readonly HashSet<IMethodSymbol> called;
        private readonly Dictionary<ISymbol, List<string>> assigned;
        private readonly string ownerId;
        private readonly IMethodSymbol? method;
        private readonly List<IOperation> body;
        private readonly Dictionary<string, int> calls = new(StringComparer.Ordinal);
        private readonly Dictionary<string, int> contacts = new(StringComparer.Ordinal);
        private int order;
        private int statements;

        public Scope(
            Builder builder,
            Dictionary<IMethodSymbol, (string Api, int Ordinal)> relays,
            HashSet<IMethodSymbol> called,
            Dictionary<ISymbol, List<string>> assigned,
            string ownerId,
            IMethodSymbol? method,
            List<IOperation> body)
        {
            this.builder = builder;
            this.relays = relays;
            this.called = called;
            this.assigned = assigned;
            this.ownerId = ownerId;
            this.method = method;
            this.body = body;
        }

        /// <summary>Records what each operation of the body does, in order.</summary>
        public void Walk()
        {
            foreach (var operation in body)
            {
                if ((SqlSink(operation) ?? Relayed(relays, operation)) is { } sink) Sql(sink.Api, sink.Argument, sink.Via, operation);
                if ((Http(operation, Text) ?? Mail(operation) ?? Package(operation)) is { } contact) Contact(contact);
                switch (operation)
                {
                    case IInvocationOperation invocation:
                        Persist(invocation);
                        Call(invocation.TargetMethod, operation);
                        break;
                    case IObjectCreationOperation { Constructor: { } constructor }:
                        Call(constructor, operation);
                        break;
                    case IPropertyReferenceOperation property: Access(property.Property, operation); break;
                    case IFieldReferenceOperation field: Access(field.Field, operation); break;
                    case ISimpleAssignmentOperation assignment:
                        Assign(assignment);
                        break;
                }
            }
        }

        private void Call(IMethodSymbol target, IOperation site)
        {
            target = (target.ReducedFrom ?? target).OriginalDefinition;
            if (target.MethodKind is MethodKind.PropertyGet or MethodKind.PropertySet) return;
            if (builder.Target(target.AssociatedSymbol ?? target) is not { } calleeId) return;
            var nth = calls[calleeId] = calls.GetValueOrDefault(calleeId) + 1;
            builder.Link("calls", ownerId, calleeId, nth.ToString(System.Globalization.CultureInfo.InvariantCulture), new()
            {
                ["order"] = order++,
                ["line"] = site.Syntax.GetLocation().GetLineSpan().StartLinePosition.Line + 1,
            });
        }

        private void Access(ISymbol target, IOperation site)
        {
            if (builder.Target(target.OriginalDefinition) is not { } targetId) return;
            var written = site.Parent switch
            {
                ISimpleAssignmentOperation assignment => assignment.Target == site,
                ICompoundAssignmentOperation assignment => assignment.Target == site,
                IIncrementOrDecrementOperation => true,
                _ => false,
            };
            builder.Link(written ? "writes" : "reads", ownerId, targetId, "access");
        }

        // An EF Core write (DbSet.Add, ExecuteUpdate, ...) of one of the project's entity types.
        private void Persist(IInvocationOperation invocation)
        {
            var method = invocation.TargetMethod;
            var declared = method.ReducedFrom ?? method;
            if (!Persisting.Contains(declared.Name) || declared.ContainingNamespace?.ToDisplayString().StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal) != true) return;
            var entity = method.ContainingType is { Name: "DbSet", TypeArguments: [var set] } ? set
                : method.TypeArguments is [var generic] ? generic
                : invocation.Arguments.FirstOrDefault(argument => argument.Parameter?.Type.SpecialType == SpecialType.System_Object)?.Value is { } value ? Unwrap(value).Type
                : null;
            if (entity is not INamedTypeSymbol named || builder.Target(named.OriginalDefinition) is not { } entityId) return;
            builder.Link("persists", ownerId, entityId, declared.Name, new() { ["operation"] = declared.Name });
        }

        private void Assign(ISimpleAssignmentOperation assignment)
        {
            if (Assigned(assignment.Target) is not { } target || builder.Target(target) is not { } targetId) return;
            var value = Unwrap(assignment.Value);
            // A constant or enum member is a value set, not data moving from one member to another.
            if (value is IFieldReferenceOperation { Field: { HasConstantValue: true } constant })
            {
                var name = $"{constant.ContainingType.Name}.{constant.Name}";
                builder.Link("sets", ownerId, targetId, name, new() { ["value"] = name });
                return;
            }
            if (Assigned(value) is not { } source || builder.Target(source) is not { } sourceId) return;
            builder.Link("assigns", sourceId, targetId, ownerId, new() { ["in"] = ownerId });
        }
    }
}
