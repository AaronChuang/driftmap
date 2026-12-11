using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Projections.Dotnet;

/// <summary>A project's symbols as the model names and shows them: IDs, kinds, declarations and their text.</summary>
internal static partial class CodeModel
{
    /// <summary>macOS reaches its temporary folders through both `/var` and `/private/var`.</summary>
    private static string Real(string path)
    {
        var full = Path.GetFullPath(path);
        return full.StartsWith("/private/", StringComparison.Ordinal) ? full["/private".Length..] : full;
    }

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
