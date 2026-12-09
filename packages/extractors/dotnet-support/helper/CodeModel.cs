using System.Collections.Immutable;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;
using static Projections.Dotnet.Program;

namespace Projections.Dotnet;

/// <summary>
/// A C# project's own types and members and how they use each other: inheritance, composition, calls in order,
/// property and field reads and writes, and member-to-member assignments. Read from the same replayed compilation
/// as <see cref="PublicApi"/>; nothing is loaded or run.
/// </summary>
internal static class CodeModel
{
    public static Graph Collect(string root, JsonElement options, ProjectBuild build)
    {
        var compilation = PublicApi.Compile(build);
        var assembly = compilation.Assembly;
        var graph = new Graph("architecture/v0");
        var entities = new HashSet<string>(StringComparer.Ordinal);
        var links = new HashSet<string>(StringComparer.Ordinal);
        var models = new Dictionary<SyntaxTree, SemanticModel>();

        // Generated trees (source generators, Razor views) have no path on disk; only the project's own files count.
        bool Own(ISymbol? symbol) =>
            symbol is not null
            && SymbolEqualityComparer.Default.Equals(symbol.ContainingAssembly, assembly)
            && symbol.Locations.Any(location => location.IsInSource && Path.IsPathRooted(location.SourceTree!.FilePath));

        // Projects this one references are built into the same artifacts folder; their members are kept as stubs,
        // under the same IDs their own code model gives them, so the two models join.
        var artifacts = Environment.GetEnvironmentVariable("PROJECTIONS_DOTNET_ARTIFACTS");
        var siblings = new HashSet<IAssemblySymbol>(SymbolEqualityComparer.Default);
        if (!string.IsNullOrEmpty(artifacts))
            foreach (var reference in compilation.References.OfType<PortableExecutableReference>())
                if (reference.FilePath is { } path && Real(path).StartsWith(Real(artifacts), StringComparison.Ordinal)
                    && compilation.GetAssemblyOrModuleSymbol(reference) is IAssemblySymbol sibling)
                    siblings.Add(sibling);
        bool Sibling(ISymbol? symbol) => symbol?.ContainingAssembly is { } owner && siblings.Contains(owner);

        void Entity(ISymbol symbol, string id, string kind, Dictionary<string, object?> data, IEnumerable<Evidence>? more = null)
        {
            if (!entities.Add(id)) return;
            data["accessibility"] = symbol.DeclaredAccessibility.ToString();
            if (symbol.IsStatic) data["static"] = true;
            // Its attributes' names (`Required` for RequiredAttribute): a renderer tells by them what a framework fills or calls.
            var attributes = symbol.GetAttributes()
                .Select(attribute => attribute.AttributeClass?.Name)
                .OfType<string>()
                .Select(name => name.EndsWith("Attribute", StringComparison.Ordinal) ? name[..^"Attribute".Length] : name)
                .Distinct()
                .ToArray();
            if (attributes.Length > 0) data["annotations"] = attributes;
            var node = graph.Add(id, kind, symbol.Name, data);
            node.Evidence = symbol.Locations.Where(location => location.IsInSource).Select(location =>
            {
                var span = location.GetLineSpan();
                return new Evidence("source", PublicApi.EvidencePath(root, span.Path), new(span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1));
            }).Concat(more ?? []).ToArray();
        }

        void Link(string kind, string from, string to, string discriminator, Dictionary<string, object?>? data = null)
        {
            if (from == to && kind is "calls" or "holds" or "uses") return;
            if (links.Add($"{kind}|{from}|{to}|{discriminator}")) graph.Link(kind, from, to, discriminator, data ?? [], "authoritative");
        }

        // The ID of a member or type this project uses: its own, or a stub for a referenced project's.
        string? Target(ISymbol symbol)
        {
            if (Id(symbol) is not { } id) return null;
            if (Own(symbol)) return entities.Contains(id) ? id : null;
            if (!Sibling(symbol)) return null;
            if (symbol is INamedTypeSymbol)
            {
                Entity(symbol, id, "type", new() { ["assembly"] = symbol.ContainingAssembly.Name, ["stub"] = true, ["signature"] = symbol.ToDisplayString() });
                return id;
            }
            Entity(symbol, id, "member", new() { ["assembly"] = symbol.ContainingAssembly.Name, ["stub"] = true, ["signature"] = symbol.ToDisplayString() });
            if (Target(symbol.ContainingType) is { } typeId) Link("contains", typeId, id, "member");
            return id;
        }

        var types = Types(compilation.Assembly.GlobalNamespace).Where(type => Own(type) && !type.IsImplicitlyDeclared).ToList();
        foreach (var type in types)
        {
            var typeId = Id(type)!;
            var data = new Dictionary<string, object?>
            {
                ["typeKind"] = type.IsRecord ? (type.IsValueType ? "record struct" : "record class") : type.TypeKind.ToString().ToLowerInvariant(),
                ["namespace"] = type.ContainingNamespace.IsGlobalNamespace ? null : type.ContainingNamespace.ToDisplayString(),
                ["signature"] = type.ToDisplayString(),
            };
            if (type.IsAbstract && type.TypeKind == TypeKind.Class) data["abstract"] = true;
            if (type.IsSealed && type.TypeKind == TypeKind.Class) data["sealed"] = true;
            var external = new List<string>();
            if (type.BaseType is { SpecialType: not (SpecialType.System_Object or SpecialType.System_ValueType or SpecialType.System_Enum) } baseType
                && !Own(baseType.OriginalDefinition) && !Sibling(baseType.OriginalDefinition))
                data["base"] = baseType.ToDisplayString();
            foreach (var face in type.Interfaces.Where(face => !Own(face.OriginalDefinition) && !Sibling(face.OriginalDefinition))) external.Add(face.ToDisplayString());
            if (external.Count > 0) data["interfaces"] = external;
            Entity(type, typeId, "type", data);
        }

        foreach (var type in types)
        {
            var typeId = Id(type)!;
            if (type.ContainingType is { } outer && Own(outer)) Link("contains", Id(outer)!, typeId, "type");
            if (type.BaseType?.OriginalDefinition is { } baseType && Target(baseType) is { } baseId) Link("inherits", typeId, baseId, "base");
            foreach (var face in type.Interfaces)
                if (Target(face.OriginalDefinition) is { } faceId) Link("implements", typeId, faceId, "interface");
            foreach (var member in type.GetMembers())
            {
                if (Kind(type, member) is not { } kind || Id(member) is not { } memberId) continue;
                var data = new Dictionary<string, object?> { ["memberKind"] = kind, ["signature"] = member.ToDisplayString(MemberFormat) };
                switch (member)
                {
                    case IFieldSymbol field: data["type"] = field.Type.ToDisplayString(); break;
                    case IPropertySymbol property: data["type"] = property.Type.ToDisplayString(); break;
                    case IEventSymbol @event: data["type"] = @event.Type.ToDisplayString(); break;
                    case IMethodSymbol method when method.MethodKind != MethodKind.Constructor: data["returns"] = method.ReturnType.ToDisplayString(); break;
                }
                // The declaration's text is read where it is shown; the model keeps a digest of it, so a change to the
                // text is still a change of the member, and where it is.
                if (Source(member) is { } source) data["sourceHash"] = Digest(source);
                if (member is IMethodSymbol action && Route(type, action) is { } route)
                {
                    data["route"] = route.Template;
                    if (route.Method is not null) data["httpMethod"] = route.Method;
                }
                Entity(member, memberId, "member", data, Declaration(root, member));
                Link("contains", typeId, memberId, "member");
                var held = member switch { IFieldSymbol field => field.Type, IPropertySymbol property => property.Type, _ => null };
                if (held is not null)
                    foreach (var target in Named(held))
                        if (Target(target) is { } heldId) Link("holds", typeId, heldId, member.Name, new() { ["member"] = memberId });
                if (member is IMethodSymbol { Parameters: var parameters })
                    foreach (var target in parameters.SelectMany(parameter => Named(parameter.Type)))
                        if (Target(target) is { } usedId) Link("uses", typeId, usedId, "parameter");
            }
        }

        IEnumerable<IOperation> Operations(IMethodSymbol method)
        {
            foreach (var reference in method.DeclaringSyntaxReferences)
            {
                if (!models.TryGetValue(reference.SyntaxTree, out var model))
                    models[reference.SyntaxTree] = model = compilation.GetSemanticModel(reference.SyntaxTree);
                if (model.GetOperation(reference.GetSyntax()) is { } body)
                    foreach (var operation in body.Descendants()) yield return operation;
            }
        }

        var methods = types.SelectMany(type => type.GetMembers()).OfType<IMethodSymbol>().ToList();
        var relays = SqlRelays(methods, Operations);
        // Relays some code here calls: their statements are recorded at those calls, where the text is.
        var called = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
        foreach (var method in methods)
            foreach (var invocation in Operations(method).OfType<IInvocationOperation>())
                if (relays.ContainsKey(Key(invocation.TargetMethod))) called.Add(Key(invocation.TargetMethod));

        // A field's or property's initializer (`_loaded = new(() => Load(...))`) runs code too; it belongs to that member.
        IEnumerable<IOperation> Initializer(ISymbol member)
        {
            foreach (var reference in member.DeclaringSyntaxReferences)
            {
                var initializer = reference.GetSyntax() switch
                {
                    VariableDeclaratorSyntax declarator => (Microsoft.CodeAnalysis.SyntaxNode?)declarator.Initializer,
                    PropertyDeclarationSyntax property => property.Initializer,
                    _ => null,
                };
                if (initializer is null) continue;
                if (!models.TryGetValue(reference.SyntaxTree, out var model))
                    models[reference.SyntaxTree] = model = compilation.GetSemanticModel(reference.SyntaxTree);
                if (model.GetOperation(initializer) is { } body)
                    foreach (var operation in body.DescendantsAndSelf()) yield return operation;
            }
        }

        // An accessor's body belongs to its property or event; an initializer to its field or property.
        var scopes = methods
            .Select(method => (Owner: method.AssociatedSymbol ?? method, Method: (IMethodSymbol?)method, Body: Operations(method).ToList()))
            .Concat(types.SelectMany(type => type.GetMembers())
                .Where(member => member is IFieldSymbol or IPropertySymbol)
                .Select(member => (Owner: member, Method: (IMethodSymbol?)null, Body: Initializer(member).ToList())))
            .Where(scope => scope.Body.Count > 0)
            .ToList();
        var assigned = AssignedTexts(scopes.SelectMany(scope => scope.Body));
        foreach (var (owner, method, body) in scopes)
        {
            if (Id(owner) is not { } ownerId || !entities.Contains(ownerId)) continue;
            var calls = new Dictionary<string, int>(StringComparer.Ordinal);
            var contacts = new Dictionary<string, int>(StringComparer.Ordinal);
            var order = 0;
            var statements = 0;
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

            void Call(IMethodSymbol target, IOperation site)
            {
                target = (target.ReducedFrom ?? target).OriginalDefinition;
                if (target.MethodKind is MethodKind.PropertyGet or MethodKind.PropertySet) return;
                if (Target(target.AssociatedSymbol ?? target) is not { } calleeId) return;
                var nth = calls[calleeId] = calls.GetValueOrDefault(calleeId) + 1;
                Link("calls", ownerId, calleeId, nth.ToString(System.Globalization.CultureInfo.InvariantCulture), new()
                {
                    ["order"] = order++,
                    ["line"] = site.Syntax.GetLocation().GetLineSpan().StartLinePosition.Line + 1,
                });
            }

            void Access(ISymbol target, IOperation site)
            {
                if (Target(target.OriginalDefinition) is not { } targetId) return;
                var written = site.Parent switch
                {
                    ISimpleAssignmentOperation assignment => assignment.Target == site,
                    ICompoundAssignmentOperation assignment => assignment.Target == site,
                    IIncrementOrDecrementOperation => true,
                    _ => false,
                };
                Link(written ? "writes" : "reads", ownerId, targetId, "access");
            }

            // An EF Core write (DbSet.Add, ExecuteUpdate, ...) of one of the project's entity types.
            void Persist(IInvocationOperation invocation)
            {
                var method = invocation.TargetMethod;
                var declared = method.ReducedFrom ?? method;
                if (!Persisting.Contains(declared.Name) || declared.ContainingNamespace?.ToDisplayString().StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal) != true) return;
                var entity = method.ContainingType is { Name: "DbSet", TypeArguments: [var set] } ? set
                    : method.TypeArguments is [var generic] ? generic
                    : invocation.Arguments.FirstOrDefault(argument => argument.Parameter?.Type.SpecialType == SpecialType.System_Object)?.Value is { } value ? Unwrap(value).Type
                    : null;
                if (entity is not INamedTypeSymbol named || Target(named.OriginalDefinition) is not { } entityId) return;
                Link("persists", ownerId, entityId, declared.Name, new() { ["operation"] = declared.Name });
            }

            // Text known at compile time, following a local variable to the value it is declared with.
            string? Text(IOperation? operation) => SqlText(operation, Initial);

            // The value a local is declared with, when nothing assigns it again; for `Uri.TryCreate(text, ..., out var
            // uri)`, the text.
            IOperation? Initial(ILocalSymbol local)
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
            void Contact(Outside contact)
            {
                var key = $"{contact.Category}|{contact.Label}";
                var nth = contacts[key] = contacts.GetValueOrDefault(key) + 1;
                var id = $"{ownerId}:external:{contact.Category}:{contact.Label}:{nth}";
                entities.Add(id);
                graph.Add(id, "external", contact.Label, new()
                {
                    ["category"] = contact.Category,
                    ["method"] = contact.Method,
                    ["target"] = contact.Target,
                    ["assembly"] = contact.Assembly,
                });
                Link("contacts", ownerId, id, "external");
            }

            // An awaited call into a referenced package that is neither the framework nor a project of this repository.
            Outside? Package(IOperation operation)
            {
                if (operation is not IInvocationOperation invocation) return null;
                var target = invocation.TargetMethod.ReducedFrom ?? invocation.TargetMethod;
                if (Own(target) || Sibling(target) || target.ContainingAssembly is not { } assembly || Framework(assembly.Name)) return null;
                if (target.ReturnType.OriginalDefinition.ToDisplayString() is not ("System.Threading.Tasks.Task" or "System.Threading.Tasks.Task<TResult>"
                    or "System.Threading.Tasks.ValueTask" or "System.Threading.Tasks.ValueTask<TResult>")) return null;
                return new("package", $"{assembly.Name}: {target.ContainingType.Name}.{target.Name}", null, null, assembly.Name);
            }

            // A raw SQL statement this member runs, with the tables its text names when the text is known here. A
            // statement this member only passes on from a parameter belongs to the callers that supply it.
            void Sql(string api, IOperation? argument, IMethodSymbol? via, IOperation site)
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
                    entities.Add(id);
                    graph.Add(id, "sql", statement is null ? "SQL" : Summary(statement), new()
                    {
                        ["api"] = api,
                        ["via"] = via is null ? null : Id(via),
                        ["text"] = statement,
                        ["tables"] = statement is null ? Array.Empty<string>() : Tables(statement),
                        ["candidate"] = candidate ? true : null,
                        ["line"] = site.Syntax.GetLocation().GetLineSpan().StartLinePosition.Line + 1,
                    });
                    Link("runs", ownerId, id, "sql");
                }
            }

            void Assign(ISimpleAssignmentOperation assignment)
            {
                if (Assigned(assignment.Target) is not { } target || Target(target) is not { } targetId) return;
                var value = Unwrap(assignment.Value);
                // A constant or enum member is a value set, not data moving from one member to another.
                if (value is IFieldReferenceOperation { Field: { HasConstantValue: true } constant })
                {
                    var name = $"{constant.ContainingType.Name}.{constant.Name}";
                    Link("sets", ownerId, targetId, name, new() { ["value"] = name });
                    return;
                }
                if (Assigned(value) is not { } source || Target(source) is not { } sourceId) return;
                Link("assigns", sourceId, targetId, ownerId, new() { ["in"] = ownerId });
            }
        }

        graph.Metadata["project"] = Option(options, "project");
        graph.Metadata["ecosystem"] = "dotnet";
        graph.Metadata["model"] = "code-model";
        return graph;
    }

    private static readonly HashSet<string> Persisting = new(StringComparer.Ordinal)
    {
        "Add", "AddAsync", "AddRange", "AddRangeAsync", "Update", "UpdateRange", "Remove", "RemoveRange", "Attach", "AttachRange",
        "ExecuteUpdate", "ExecuteUpdateAsync", "ExecuteDelete", "ExecuteDeleteAsync",
    };

    private static readonly HashSet<string> EfSql = new(StringComparer.Ordinal)
    {
        "ExecuteSql", "ExecuteSqlAsync", "ExecuteSqlRaw", "ExecuteSqlRawAsync", "ExecuteSqlInterpolated", "ExecuteSqlInterpolatedAsync",
        "FromSql", "FromSqlRaw", "FromSqlInterpolated", "SqlQuery", "SqlQueryRaw",
    };

    /// <summary>Which raw SQL API a call is: EF Core's, Dapper's, or none.</summary>
    private static string? SqlApi(IMethodSymbol method)
    {
        var declared = method.ReducedFrom ?? method;
        if (EfSql.Contains(declared.Name) && declared.ContainingNamespace?.ToDisplayString().StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal) == true) return "ef";
        if (declared.ContainingType?.ToDisplayString() == "Dapper.SqlMapper") return "dapper";
        return null;
    }

    private readonly record struct Sink(string Api, IOperation? Argument, IMethodSymbol? Via);

    /// <summary>The SQL an operation hands to a raw SQL API: an EF Core or Dapper call, a command's constructor or its CommandText.</summary>
    private static Sink? SqlSink(IOperation operation) => operation switch
    {
        IInvocationOperation invocation when SqlApi(invocation.TargetMethod) is { } api => new(api, invocation.Arguments.FirstOrDefault(SqlArgument)?.Value, null),
        IObjectCreationOperation { Constructor: { } constructor } creation when IsCommand(constructor.ContainingType) =>
            new("command", creation.Arguments.FirstOrDefault(SqlArgument)?.Value, null),
        ISimpleAssignmentOperation { Target: IPropertyReferenceOperation { Property: { Name: "CommandText" } text } } assignment when IsCommand(text.ContainingType) =>
            new("command", assignment.Value, null),
        _ => null,
    };

    private static IMethodSymbol Key(IMethodSymbol method) => (method.ReducedFrom ?? method).OriginalDefinition;

    /// <summary>A method and the interface members it implements.</summary>
    private static IEnumerable<IMethodSymbol> Counterparts(IMethodSymbol method)
    {
        yield return method;
        foreach (var face in method.ContainingType.AllInterfaces)
            foreach (var member in face.GetMembers().OfType<IMethodSymbol>())
                if (SymbolEqualityComparer.Default.Equals(method.ContainingType.FindImplementationForInterfaceMember(member), method))
                    yield return member.OriginalDefinition;
    }

    /// <summary>
    /// Methods that pass one of their parameters on as SQL, directly or through another such method, by the parameter's
    /// ordinal; an interface member counts when the method implementing it does.
    /// </summary>
    private static Dictionary<IMethodSymbol, (string Api, int Ordinal)> SqlRelays(
        List<IMethodSymbol> methods, Func<IMethodSymbol, IEnumerable<IOperation>> operations)
    {
        var relays = new Dictionary<IMethodSymbol, (string Api, int Ordinal)>(SymbolEqualityComparer.Default);
        var bodies = methods.Select(method => (Method: Key(method), Operations: operations(method).ToList())).ToList();
        for (var grew = true; grew;)
        {
            grew = false;
            foreach (var (method, body) in bodies)
            {
                if (relays.ContainsKey(method)) continue;
                foreach (var operation in body)
                {
                    if ((SqlSink(operation) ?? Relayed(relays, operation)) is not { Argument: { } argument } sink) continue;
                    if (Unwrap(argument) is not IParameterReferenceOperation { Parameter: var parameter }
                        || !SymbolEqualityComparer.Default.Equals(parameter.ContainingSymbol.OriginalDefinition, method)) continue;
                    foreach (var each in Counterparts(method)) relays.TryAdd(each, (sink.Api, parameter.Ordinal));
                    grew = true;
                    break;
                }
            }
        }
        return relays;
    }

    /// <summary>The SQL a call hands to a relay: the argument at the relay's SQL parameter.</summary>
    private static Sink? Relayed(Dictionary<IMethodSymbol, (string Api, int Ordinal)> relays, IOperation operation)
    {
        if (operation is not IInvocationOperation invocation || !relays.TryGetValue(Key(invocation.TargetMethod), out var relay)) return null;
        var argument = invocation.Arguments.FirstOrDefault(argument => argument.Parameter?.Ordinal == relay.Ordinal);
        return new(relay.Api, argument?.Value, Key(invocation.TargetMethod));
    }

    private static bool SqlArgument(IArgumentOperation argument) =>
        argument.Parameter?.Type is { SpecialType: SpecialType.System_String } or { Name: "FormattableString" };

    /// <summary>An ADO.NET command type: a DbCommand or an IDbCommand.</summary>
    private static bool IsCommand(ITypeSymbol? type)
    {
        for (var each = type; each is not null; each = each.BaseType)
            if (each.ToDisplayString() == "System.Data.Common.DbCommand") return true;
        return type?.AllInterfaces.Any(face => face.ToDisplayString() == "System.Data.IDbCommand") == true;
    }

    /// <summary>
    /// Text known at compile time: a constant, or an interpolated or concatenated string whose other parts show as
    /// `{expression}`; a local is followed to the value <paramref name="local"/> gives for it.
    /// </summary>
    private static string? SqlText(IOperation? operation, Func<ILocalSymbol, IOperation?>? local = null) => operation is null ? null : Unwrap(operation) switch
    {
        { ConstantValue: { HasValue: true, Value: string text } } => text,
        IInterpolatedStringOperation interpolated => string.Concat(interpolated.Parts.Select(part => part switch
        {
            IInterpolatedStringTextOperation { Text.ConstantValue: { HasValue: true, Value: string text } } => text,
            IInterpolationOperation hole => "{" + hole.Expression.Syntax + "}",
            _ => "{…}",
        })),
        IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } sum =>
            (SqlText(sum.LeftOperand, local) ?? "{" + sum.LeftOperand.Syntax + "}") + (SqlText(sum.RightOperand, local) ?? "{" + sum.RightOperand.Syntax + "}"),
        ILocalReferenceOperation reference when local?.Invoke(reference.Local) is { } value => SqlText(value, local),
        IObjectCreationOperation { Constructor: { } constructor } creation
            when constructor.ContainingType.ToDisplayString() == "System.Uri" && creation.Arguments.Length > 0 =>
            string.Concat(creation.Arguments.Where(argument => argument.Parameter?.Type.SpecialType == SpecialType.System_String
                    || argument.Parameter?.Type.ToDisplayString() == "System.Uri")
                .Select(argument => SqlText(argument.Value, local) ?? "{" + argument.Value.Syntax + "}")),
        _ => null,
    };

    /// <summary>
    /// The texts known at compile time that code sets each property or field to: by assigning it (an object initializer
    /// too) or by passing it to the positional parameter of a record's constructor, which becomes the property of that name.
    /// </summary>
    private static Dictionary<ISymbol, List<string>> AssignedTexts(IEnumerable<IOperation> operations)
    {
        var texts = new Dictionary<ISymbol, List<string>>(SymbolEqualityComparer.Default);
        void Add(ISymbol member, IOperation value)
        {
            if (SqlText(value) is not { } text) return;
            if (!texts.TryGetValue(member.OriginalDefinition, out var list)) texts[member.OriginalDefinition] = list = [];
            if (!list.Contains(text)) list.Add(text);
        }
        foreach (var operation in operations)
        {
            switch (operation)
            {
                case ISimpleAssignmentOperation { Target: IMemberReferenceOperation { Member: IPropertySymbol or IFieldSymbol } target } assignment:
                    Add(target.Member, assignment.Value);
                    break;
                case IObjectCreationOperation { Constructor: { ContainingType.IsRecord: true } constructor } creation:
                    foreach (var argument in creation.Arguments)
                        if (argument.Parameter is { } parameter
                            && constructor.ContainingType.GetMembers(parameter.Name).OfType<IPropertySymbol>().FirstOrDefault() is { } property)
                            Add(property, argument.Value);
                    break;
            }
        }
        return texts;
    }

    private readonly record struct Outside(string Category, string Label, string? Method, string? Target, string? Assembly);

    private static readonly Dictionary<string, string> HttpVerbs = new(StringComparer.Ordinal)
    {
        ["GetAsync"] = "GET", ["GetStringAsync"] = "GET", ["GetByteArrayAsync"] = "GET", ["GetStreamAsync"] = "GET", ["GetFromJsonAsync"] = "GET",
        ["PostAsync"] = "POST", ["PostAsJsonAsync"] = "POST", ["PutAsync"] = "PUT", ["PutAsJsonAsync"] = "PUT",
        ["PatchAsync"] = "PATCH", ["PatchAsJsonAsync"] = "PATCH", ["DeleteAsync"] = "DELETE", ["DeleteFromJsonAsync"] = "DELETE",
    };

    /// <summary>
    /// An HTTP request: a new <c>HttpRequestMessage</c> (what <c>SendAsync</c> sends) or an <c>HttpClient</c> shortcut
    /// such as <c>GetAsync</c>, with its method and the address when <paramref name="text"/> knows it.
    /// </summary>
    private static Outside? Http(IOperation operation, Func<IOperation?, string?> text)
    {
        IOperation? Argument(ImmutableArray<IArgumentOperation> arguments, string name) =>
            arguments.FirstOrDefault(argument => argument.Parameter?.Name == name)?.Value;
        Outside Request(string verb, IOperation? address)
        {
            // An address not known here still shows the expression it comes from, such as a setting.
            var target = text(address) ?? (address is null ? null : "{" + address.Syntax + "}");
            return new("http", $"{verb} {target ?? "（網址未知）"}", verb, target, null);
        }
        switch (operation)
        {
            case IObjectCreationOperation { Constructor: { } constructor } creation
                when constructor.ContainingType.ToDisplayString() == "System.Net.Http.HttpRequestMessage" && creation.Arguments.Length > 0:
                var verbArgument = Argument(creation.Arguments, "method") ?? creation.Arguments[0].Value;
                var method = Unwrap(verbArgument) switch
                {
                    IPropertyReferenceOperation { Property: var property } when property.ContainingType.ToDisplayString() == "System.Net.Http.HttpMethod" =>
                        property.Name.ToUpperInvariant(),
                    IObjectCreationOperation { Arguments: [var verb] } => text(verb.Value)?.ToUpperInvariant(),
                    _ => null,
                };
                // A method not known here (a copied request's) shows the expression it comes from.
                return Request(method ?? "{" + verbArgument.Syntax + "}", Argument(creation.Arguments, "requestUri"));
            case IInvocationOperation invocation:
                var target = invocation.TargetMethod.ReducedFrom ?? invocation.TargetMethod;
                if (target.ContainingType.ToDisplayString() is not ("System.Net.Http.HttpClient" or "System.Net.Http.Json.HttpClientJsonExtensions")
                    || !HttpVerbs.TryGetValue(target.Name, out var shortcut)) return null;
                return Request(shortcut, Argument(invocation.Arguments, "requestUri"));
            default:
                return null;
        }
    }

    /// <summary>Sending a mail with <c>System.Net.Mail</c> or MailKit.</summary>
    private static Outside? Mail(IOperation operation)
    {
        if (operation is not IInvocationOperation { TargetMethod: var method }) return null;
        var type = method.ContainingType.ToDisplayString();
        var sends = method.Name is "Send" or "SendAsync" or "SendMailAsync";
        return sends && type is "System.Net.Mail.SmtpClient" or "MailKit.Net.Smtp.SmtpClient" or "MailKit.MailTransport"
            ? new("mail", $"寄信（{method.ContainingType.Name}.{method.Name}）", null, null, method.ContainingAssembly.Name)
            : null;
    }

    /// <summary>Assemblies of the runtime, ASP.NET Core and the libraries other models already cover (EF Core, SQL).</summary>
    private static bool Framework(string assembly) =>
        assembly is "mscorlib" or "netstandard" or "Dapper"
        || new[] { "System", "Microsoft.AspNetCore", "Microsoft.Extensions", "Microsoft.EntityFrameworkCore", "Microsoft.Data", "Microsoft.IdentityModel",
            "Microsoft.CSharp", "Microsoft.Win32", "Microsoft.VisualBasic", "Microsoft.JSInterop", "Swashbuckle", "Newtonsoft", "MailKit", "MimeKit" }
            .Any(prefix => assembly == prefix || assembly.StartsWith(prefix + ".", StringComparison.Ordinal));

    private static readonly Regex TableName = new(
        @"\b(?:FROM|JOIN|INTO|UPDATE|MERGE(?:\s+INTO)?|DELETE\s+FROM)\s+((?:\[[^\]]+\]|[\w""]+)(?:\.(?:\[[^\]]+\]|[\w""]+))*)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>The tables a statement names after FROM, JOIN, INTO, UPDATE or MERGE, inferred from its text.</summary>
    private static string[] Tables(string text) =>
        TableName.Matches(text).Select(match => match.Groups[1].Value.Replace("[", "").Replace("]", "").Replace("\"", ""))
            .Where(name => !name.StartsWith('@') && !name.StartsWith('{'))
            .Distinct(StringComparer.OrdinalIgnoreCase).Order(StringComparer.Ordinal).ToArray();

    private static string Summary(string text)
    {
        var line = Regex.Replace(text, @"\s+", " ").Trim();
        return line.Length <= 60 ? line : line[..57] + "...";
    }

    /// <summary>macOS reaches its temporary folders through both `/var` and `/private/var`.</summary>
    private static string Real(string path)
    {
        var full = Path.GetFullPath(path);
        return full.StartsWith("/private/", StringComparison.Ordinal) ? full["/private".Length..] : full;
    }

    /// <summary>
    /// The route an ASP.NET Core controller action answers, as its attributes or the conventional
    /// <c>{controller}/{action}</c> route give it: the template, without constraints and with
    /// <c>[controller]</c> and <c>[action]</c> replaced, and the HTTP method when the action names one.
    /// The application's path base is deployment configuration and is not part of it.
    /// </summary>
    private static (string Template, string? Method)? Route(INamedTypeSymbol type, IMethodSymbol action)
    {
        if (action.MethodKind != MethodKind.Ordinary || action.IsStatic || action.DeclaredAccessibility != Accessibility.Public) return null;
        if (!IsController(type) || Attributes(action).Any(attribute => attribute.AttributeClass?.Name == "NonActionAttribute")) return null;
        var controller = Regex.Replace(type.Name, "Controller$", "");
        var name = Regex.Replace(action.Name, "Async$", "");
        var prefixes = Inherited(type)
            .SelectMany(each => Attributes(each))
            .Where(attribute => attribute.AttributeClass?.Name == "RouteAttribute")
            .Select(Template)
            .Take(1)
            .ToList();
        string? method = null;
        string? own = null;
        var routed = prefixes.Count > 0;
        foreach (var attribute in Attributes(action))
        {
            var attributeName = attribute.AttributeClass?.Name ?? "";
            if (attributeName == "RouteAttribute")
            {
                own = Template(attribute);
                routed = true;
            }
            else if (Regex.Match(attributeName, "^Http(Get|Post|Put|Delete|Patch|Head|Options)Attribute$") is { Success: true } verb)
            {
                method = verb.Groups[1].Value.ToUpperInvariant();
                if (Template(attribute) is { Length: > 0 } template) own = template;
                routed = true;
            }
        }
        string combined;
        if (!routed) combined = $"{controller}/{name}";
        else if (own is not null && (own.StartsWith('/') || own.StartsWith("~/"))) combined = own.TrimStart('~');
        else combined = string.Join("/", new[] { prefixes.FirstOrDefault(), own }.Where(part => !string.IsNullOrEmpty(part)));
        combined = combined.Replace("[controller]", controller, StringComparison.OrdinalIgnoreCase)
            .Replace("[action]", name, StringComparison.OrdinalIgnoreCase);
        // `{id:int}`, `{id?}` and `{*rest}` all stand for one parameter.
        combined = Regex.Replace(combined, @"\{\*{0,2}([A-Za-z_][\w]*)[^}]*\}", "{$1}").Trim('/');
        return (combined, method);
    }

    private static bool IsController(INamedTypeSymbol type) =>
        !type.IsAbstract && type.DeclaredAccessibility == Accessibility.Public
        && (Inherited(type).Any(each => each.Name is "ControllerBase" or "Controller" && each.ContainingNamespace?.ToDisplayString() == "Microsoft.AspNetCore.Mvc")
            || Attributes(type).Any(attribute => attribute.AttributeClass?.Name == "ApiControllerAttribute"));

    /// <summary>The type and its base types, nearest first.</summary>
    private static IEnumerable<INamedTypeSymbol> Inherited(INamedTypeSymbol type)
    {
        for (var current = type; current is not null; current = current.BaseType) yield return current;
    }

    private static IEnumerable<AttributeData> Attributes(ISymbol symbol) => symbol.GetAttributes();

    /// <summary>A route attribute's template: its first argument, a constant the compiler has already folded.</summary>
    private static string? Template(AttributeData attribute) =>
        attribute.ConstructorArguments.FirstOrDefault() is { Kind: TypedConstantKind.Primitive, Value: string text } ? text : null;

    /// <summary>A member as C# error messages spell it, with its parameters' names: <c>Ns.Type.Save(Order order, bool force)</c>.</summary>
    private static readonly SymbolDisplayFormat MemberFormat =
        SymbolDisplayFormat.CSharpErrorMessageFormat.AddParameterOptions(SymbolDisplayParameterOptions.IncludeName);

    private static string? Id(ISymbol symbol) => symbol.GetDocumentationCommentId() is { } id ? "code:" + id : null;

    private static IEnumerable<INamedTypeSymbol> Types(INamespaceSymbol ns)
    {
        foreach (var type in ns.GetTypeMembers())
            foreach (var each in Nested(type)) yield return each;
        foreach (var child in ns.GetNamespaceMembers())
            foreach (var type in Types(child)) yield return type;
    }

    private static IEnumerable<INamedTypeSymbol> Nested(INamedTypeSymbol type)
    {
        yield return type;
        foreach (var inner in type.GetTypeMembers())
            foreach (var each in Nested(inner)) yield return each;
    }

    /// <summary>The project's member kinds worth drawing; accessors, backing fields and compiler-added members are left out.</summary>
    private static string? Kind(INamedTypeSymbol type, ISymbol member)
    {
        if (PublicApi.CompilerRecordMember(type, member)) return null;
        // A positional record's properties come from its parameters and are part of its shape.
        if (member.IsImplicitlyDeclared && !(type.IsRecord && member is IPropertySymbol)) return null;
        return member switch
        {
            IFieldSymbol => "field",
            IPropertySymbol => "property",
            IEventSymbol => "event",
            IMethodSymbol { MethodKind: MethodKind.Constructor } => "constructor",
            IMethodSymbol { MethodKind: MethodKind.Ordinary or MethodKind.UserDefinedOperator or MethodKind.Conversion } => "method",
            _ => null,
        };
    }

    /// <summary>The named types a type mentions: itself, its type arguments and array elements, as declared.</summary>
    private static IEnumerable<INamedTypeSymbol> Named(ITypeSymbol type) => type switch
    {
        IArrayTypeSymbol array => Named(array.ElementType),
        INamedTypeSymbol named => named.TypeArguments.SelectMany(Named).Prepend(named.OriginalDefinition),
        _ => Enumerable.Empty<INamedTypeSymbol>(),
    };

    private static ISymbol? Assigned(IOperation operation) => operation switch
    {
        IPropertyReferenceOperation property => property.Property.OriginalDefinition,
        IFieldReferenceOperation field => field.Field.OriginalDefinition,
        _ => null,
    };

    /// <summary>
    /// A method's or property's declaration as written, each line without the indentation it has in its file; parts of
    /// a partial member are joined. Members a type declaration stands for (a primary constructor) have none.
    /// </summary>
    private static string? Source(ISymbol member)
    {
        if (member is not (IMethodSymbol or IPropertySymbol)) return null;
        var parts = new List<string>();
        foreach (var reference in member.DeclaringSyntaxReferences)
        {
            var node = reference.GetSyntax();
            if (node is BaseTypeDeclarationSyntax) continue;
            var indent = node.GetLocation().GetLineSpan().StartLinePosition.Character;
            var lines = node.ToString().Replace("\r\n", "\n").Split('\n');
            parts.Add(string.Join("\n", lines.Select((line, index) => index == 0 ? line : Dedent(line, indent))));
        }
        return parts.Count == 0 ? null : string.Join("\n\n", parts);
    }

    /// <summary>
    /// Where a method's or property's declaration is, for reading its text: <c>declaration</c> at its first line and
    /// column, <c>declaration-end</c> at its last line. Evidence, not data, so lines moving don't change the member.
    /// </summary>
    private static IEnumerable<Evidence> Declaration(string root, ISymbol member)
    {
        if (member is not (IMethodSymbol or IPropertySymbol)) yield break;
        foreach (var reference in member.DeclaringSyntaxReferences)
        {
            var node = reference.GetSyntax();
            if (node is BaseTypeDeclarationSyntax || !Path.IsPathRooted(node.SyntaxTree.FilePath)) continue;
            var span = node.GetLocation().GetLineSpan();
            var path = PublicApi.EvidencePath(root, span.Path);
            yield return new Evidence("declaration", path, new(span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1));
            yield return new Evidence("declaration-end", path, new(span.EndLinePosition.Line + 1, span.EndLinePosition.Character + 1));
            yield break;
        }
    }

    private static string Digest(string text) =>
        Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(text)))[..16].ToLowerInvariant();

    private static string Dedent(string line, int indent)
    {
        var start = 0;
        while (start < indent && start < line.Length && line[start] is ' ' or '\t') start++;
        return line[start..];
    }

    private static IOperation Unwrap(IOperation operation) => operation switch
    {
        IConversionOperation conversion => Unwrap(conversion.Operand),
        ICoalesceOperation coalesce => Unwrap(coalesce.Value),
        IAwaitOperation awaited => Unwrap(awaited.Operation),
        _ => operation,
    };
}
