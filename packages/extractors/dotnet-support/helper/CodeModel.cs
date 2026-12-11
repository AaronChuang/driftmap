using System.Text.Json;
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
internal static partial class CodeModel
{
    public static Graph Collect(string root, JsonElement options, ProjectBuild build)
    {
        var builder = new Builder(root, PublicApi.Compile(build));
        var types = Types(builder.Compilation.Assembly.GlobalNamespace).Where(type => builder.Own(type) && !type.IsImplicitlyDeclared).ToList();
        foreach (var type in types) DeclareType(builder, type);
        foreach (var type in types) DeclareMembers(builder, type);

        var methods = types.SelectMany(type => type.GetMembers()).OfType<IMethodSymbol>().ToList();
        var relays = SqlRelays(methods, builder.Operations);
        // Relays some code here calls: their statements are recorded at those calls, where the text is.
        var called = new HashSet<IMethodSymbol>(SymbolEqualityComparer.Default);
        foreach (var method in methods)
            foreach (var invocation in builder.Operations(method).OfType<IInvocationOperation>())
                if (relays.ContainsKey(Key(invocation.TargetMethod))) called.Add(Key(invocation.TargetMethod));

        // An accessor's body belongs to its property or event; an initializer to its field or property.
        var scopes = methods
            .Select(method => (Owner: method.AssociatedSymbol ?? method, Method: (IMethodSymbol?)method, Body: builder.Operations(method).ToList()))
            .Concat(types.SelectMany(type => type.GetMembers())
                .Where(member => member is IFieldSymbol or IPropertySymbol)
                .Select(member => (Owner: member, Method: (IMethodSymbol?)null, Body: builder.Initializer(member).ToList())))
            .Where(scope => scope.Body.Count > 0)
            .ToList();
        var assigned = AssignedTexts(scopes.SelectMany(scope => scope.Body));
        foreach (var (owner, method, body) in scopes)
        {
            if (Id(owner) is not { } ownerId || !builder.Entities.Contains(ownerId)) continue;
            new Scope(builder, relays, called, assigned, ownerId, method, body).Walk();
        }

        var graph = builder.Graph;
        graph.Metadata["project"] = Option(options, "project");
        graph.Metadata["ecosystem"] = "dotnet";
        graph.Metadata["model"] = "code-model";
        return graph;
    }

    /// <summary>The graph being built, with the project's compilation and which assemblies are its own or a sibling project's.</summary>
    private sealed class Builder
    {
        private readonly IAssemblySymbol assembly;
        private readonly HashSet<string> links = new(StringComparer.Ordinal);
        private readonly Dictionary<SyntaxTree, SemanticModel> models = new();
        private readonly HashSet<IAssemblySymbol> siblings = new(SymbolEqualityComparer.Default);

        public Builder(string root, Compilation compilation)
        {
            Root = root;
            Compilation = compilation;
            assembly = compilation.Assembly;
            // Projects this one references are built into the same artifacts folder; their members are kept as stubs,
            // under the same IDs their own code model gives them, so the two models join.
            var artifacts = Environment.GetEnvironmentVariable("PROJECTIONS_DOTNET_ARTIFACTS");
            if (!string.IsNullOrEmpty(artifacts))
                foreach (var reference in compilation.References.OfType<PortableExecutableReference>())
                    if (reference.FilePath is { } path && Real(path).StartsWith(Real(artifacts), StringComparison.Ordinal)
                        && compilation.GetAssemblyOrModuleSymbol(reference) is IAssemblySymbol sibling)
                        siblings.Add(sibling);
        }

        public string Root { get; }

        public Compilation Compilation { get; }

        public Graph Graph { get; } = new("architecture/v0");

        /// <summary>The IDs of the entities recorded so far.</summary>
        public HashSet<string> Entities { get; } = new(StringComparer.Ordinal);

        // Generated trees (source generators, Razor views) have no path on disk; only the project's own files count.
        public bool Own(ISymbol? symbol) =>
            symbol is not null
            && SymbolEqualityComparer.Default.Equals(symbol.ContainingAssembly, assembly)
            && symbol.Locations.Any(location => location.IsInSource && Path.IsPathRooted(location.SourceTree!.FilePath));

        public bool Sibling(ISymbol? symbol) => symbol?.ContainingAssembly is { } owner && siblings.Contains(owner);

        public void Entity(ISymbol symbol, string id, string kind, Dictionary<string, object?> data, IEnumerable<Evidence>? more = null)
        {
            if (!Entities.Add(id)) return;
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
            var node = Graph.Add(id, kind, symbol.Name, data);
            node.Evidence = symbol.Locations.Where(location => location.IsInSource).Select(location =>
            {
                var span = location.GetLineSpan();
                return new Evidence("source", PublicApi.EvidencePath(Root, span.Path), new(span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1));
            }).Concat(more ?? []).ToArray();
        }

        public void Link(string kind, string from, string to, string discriminator, Dictionary<string, object?>? data = null)
        {
            if (from == to && kind is "calls" or "holds" or "uses") return;
            if (links.Add($"{kind}|{from}|{to}|{discriminator}")) Graph.Link(kind, from, to, discriminator, data ?? [], "authoritative");
        }

        // The ID of a member or type this project uses: its own, or a stub for a referenced project's.
        public string? Target(ISymbol symbol)
        {
            if (Id(symbol) is not { } id) return null;
            if (Own(symbol)) return Entities.Contains(id) ? id : null;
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

        public IEnumerable<IOperation> Operations(IMethodSymbol method)
        {
            foreach (var reference in method.DeclaringSyntaxReferences)
            {
                if (!models.TryGetValue(reference.SyntaxTree, out var model))
                    models[reference.SyntaxTree] = model = Compilation.GetSemanticModel(reference.SyntaxTree);
                if (model.GetOperation(reference.GetSyntax()) is { } body)
                    foreach (var operation in body.Descendants()) yield return operation;
            }
        }

        // A field's or property's initializer (`_loaded = new(() => Load(...))`) runs code too; it belongs to that member.
        public IEnumerable<IOperation> Initializer(ISymbol member)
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
                    models[reference.SyntaxTree] = model = Compilation.GetSemanticModel(reference.SyntaxTree);
                if (model.GetOperation(initializer) is { } body)
                    foreach (var operation in body.DescendantsAndSelf()) yield return operation;
            }
        }
    }
}
